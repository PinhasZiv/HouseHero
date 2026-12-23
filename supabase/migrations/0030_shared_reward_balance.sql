-- HouseHero - shared rewards from everyone's points (replaces 0026's week rule). A shared
-- reward was filled only from the points earned this week. Now it can be
-- used as soon as the home's points together cover it, whenever they were
-- earned: what each person can still spend (their points, less their own
-- pending personal requests), added up, less other pending shared requests.
-- Approval still needs someone else, and takes the cost from each person in
-- proportion to what they can spend. Changes no row; replaces functions only.

-- What each member can spend now, after their own pending personal requests.
create or replace function public.member_spendable(p_space uuid)
returns table (user_id uuid, points integer)
language sql stable security definer set search_path = public as $$
  select sm.user_id,
         greatest(0, p.spendable_points - coalesce((
           select sum(r.cost) from public.reward_redemptions r
           where r.requested_by = sm.user_id and r.status = 'pending' and r.kind = 'personal'
         ), 0))::int
  from public.space_members sm
  join public.profiles p on p.id = sm.user_id
  where sm.space_id = p_space
$$;
revoke execute on function public.member_spendable(uuid) from public, anon, authenticated;

-- Each person's spendable points and what pending shared requests hold.
create or replace function public.shared_balance(p_space uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  members jsonb;
  held    integer;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  if not public.is_member(p_space) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('user_id', m.user_id, 'points', m.points)), '[]'::jsonb)
  into members from public.member_spendable(p_space) m;
  select coalesce(sum(cost), 0) into held from public.reward_redemptions
  where space_id = p_space and kind = 'shared' and status = 'pending';
  return jsonb_build_object('members', members, 'held', held);
end;
$$;

create or replace function public.request_shared_redemption(p_reward uuid, p_today date)
returns public.reward_redemptions language plpgsql security definer set search_path = public as $$
declare
  target  public.rewards;
  pool    integer;
  held    integer;
  result  public.reward_redemptions;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  select * into target from public.rewards where id = p_reward;
  if target.id is null then
    raise exception 'no_such_reward' using errcode = 'P0002';
  end if;
  if not public.is_member(target.space_id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  if target.kind <> 'shared' then
    raise exception 'not_shared' using errcode = '22023';
  end if;
  if p_today < current_date - 1 or p_today > current_date + 1 then
    raise exception 'bad_date' using errcode = '22023';
  end if;

  -- One shared request at a time per home, so two can't spend the same points.
  perform 1 from public.spaces where id = target.space_id for update;

  select coalesce(sum(points), 0) into pool from public.member_spendable(target.space_id);
  select coalesce(sum(cost), 0) into held from public.reward_redemptions
  where space_id = target.space_id and kind = 'shared' and status = 'pending';
  if pool - held < target.cost then
    raise exception 'insufficient_points' using errcode = 'P0001';
  end if;

  insert into public.reward_redemptions (space_id, reward_id, reward_title, cost, requested_by, kind, week_start)
  values (target.space_id, target.id, target.title, target.cost, auth.uid(), 'shared', public.week_start_of(p_today))
  returning * into result;

  return result;
end;
$$;

-- Only someone other than the requester approves. A personal request takes
-- the cost from the requester, as before. A shared one takes it from every
-- member in proportion to what they can spend: each gets the whole-number
-- part of their share, and the points left over go one at a time to those
-- who can spend the most and still have room. Nobody gives more than they
-- can spend, and the parts always add up to the cost.
create or replace function public.approve_redemption(p_redemption uuid)
returns public.reward_redemptions language plpgsql security definer set search_path = public as $$
declare
  target   public.reward_redemptions;
  balance  integer;
  total    integer;
  ids      uuid[];
  avail    integer[];
  shares   integer[];
  n        integer;
  k        integer;
  left_over integer;
  v_shares jsonb := '{}'::jsonb;
  result   public.reward_redemptions;
begin
  select * into target from public.reward_redemptions where id = p_redemption for update;
  if target.id is null then
    raise exception 'no_such_redemption' using errcode = 'P0002';
  end if;
  if not public.is_member(target.space_id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  if target.status <> 'pending' then
    raise exception 'not_pending' using errcode = 'P0002';
  end if;
  if target.requested_by = auth.uid() then
    raise exception 'cannot_approve_own_request' using errcode = '42501';
  end if;

  if target.kind = 'shared' then
    perform 1 from public.profiles p
    join public.space_members sm on sm.user_id = p.id and sm.space_id = target.space_id
    for update of p;

    select array_agg(m.user_id order by m.points desc, m.user_id),
           array_agg(m.points order by m.points desc, m.user_id),
           coalesce(sum(m.points), 0)
    into ids, avail, total
    from public.member_spendable(target.space_id) m
    where m.points > 0;
    if total < target.cost then
      raise exception 'insufficient_points' using errcode = 'P0001';
    end if;

    n := array_length(ids, 1);
    shares := array_fill(0, array[n]);
    left_over := target.cost;
    for k in 1..n loop
      shares[k] := (target.cost::bigint * avail[k] / total)::int;
      left_over := left_over - shares[k];
    end loop;
    k := 1;
    while left_over > 0 loop
      if shares[k] < avail[k] then
        shares[k] := shares[k] + 1;
        left_over := left_over - 1;
      end if;
      k := k % n + 1;
    end loop;

    for k in 1..n loop
      if shares[k] > 0 then
        update public.profiles set spendable_points = spendable_points - shares[k] where id = ids[k];
        v_shares := v_shares || jsonb_build_object(ids[k]::text, shares[k]);
      end if;
    end loop;

    update public.reward_redemptions
    set status = 'approved', approved_by = auth.uid(), decided_at = now(), shares = v_shares
    where id = p_redemption
    returning * into result;
    return result;
  end if;

  select spendable_points into balance from public.profiles where id = target.requested_by;
  if balance < target.cost then
    raise exception 'insufficient_points' using errcode = 'P0001';
  end if;

  update public.profiles set spendable_points = spendable_points - target.cost
  where id = target.requested_by;

  update public.reward_redemptions
  set status = 'approved', approved_by = auth.uid(), decided_at = now()
  where id = p_redemption
  returning * into result;

  return result;
end;
$$;

revoke execute on function public.shared_balance(uuid) from public, anon;
grant execute on function public.shared_balance(uuid) to authenticated;
revoke execute on function public.request_shared_redemption(uuid, date) from public, anon;
grant execute on function public.request_shared_redemption(uuid, date) to authenticated;
revoke execute on function public.approve_redemption(uuid) from public, anon;
grant execute on function public.approve_redemption(uuid) to authenticated;
