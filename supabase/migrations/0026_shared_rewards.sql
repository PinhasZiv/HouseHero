-- HouseHero - shared rewards (stage 6c). A shared reward ("movie night") is
-- filled by everyone in the home together, from the points they earned this
-- week (Sunday to Saturday). Its cost is the weekly goal. Asking for it still
-- needs someone else to approve, and only approval moves points: each person
-- gives up a part of the cost in proportion to what they earned that week.
-- Existing rewards and requests stay personal and work exactly as before.

alter table public.rewards add column if not exists kind text not null default 'personal';
alter table public.rewards drop constraint if exists rewards_kind_check;
alter table public.rewards add constraint rewards_kind_check check (kind in ('personal', 'shared'));

alter table public.reward_redemptions add column if not exists kind text not null default 'personal';
alter table public.reward_redemptions drop constraint if exists reward_redemptions_kind_check;
alter table public.reward_redemptions add constraint reward_redemptions_kind_check check (kind in ('personal', 'shared'));
-- The week a shared request draws on, and on approval who gave up how much.
alter table public.reward_redemptions add column if not exists week_start date;
alter table public.reward_redemptions add column if not exists shares jsonb;

create or replace function public.week_start_of(d date)
returns date language sql immutable set search_path = public as $$
  select d - extract(dow from d)::int
$$;

-- This week's points, per person, and what shared requests already took.
create or replace function public.shared_pot(p_space uuid, p_today date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  ws     date := public.week_start_of(p_today);
  earned jsonb;
  used   integer;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  if not public.is_member(p_space) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  if p_today < current_date - 1 or p_today > current_date + 1 then
    raise exception 'bad_date' using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('user_id', m.user_id, 'points', m.points)), '[]'::jsonb)
  into earned
  from (
    select c.user_id, sum(c.points_awarded)::int as points
    from public.task_completions c
    where c.space_id = p_space and c.completed_on between ws and ws + 6
    group by c.user_id
  ) m;

  select coalesce(sum(cost), 0) into used from public.reward_redemptions
  where space_id = p_space and kind = 'shared' and week_start = ws and status in ('pending', 'approved');

  return jsonb_build_object('week_start', ws, 'earned', earned, 'used', used);
end;
$$;

-- Personal requests as before, except that a shared reward goes through
-- request_shared_redemption, and shared requests reserve nobody's points.
create or replace function public.request_redemption(p_reward uuid)
returns public.reward_redemptions language plpgsql security definer set search_path = public as $$
declare
  target    public.rewards;
  balance   integer;
  reserved  integer;
  result    public.reward_redemptions;
begin
  select * into target from public.rewards where id = p_reward;
  if target.id is null then
    raise exception 'no_such_reward' using errcode = 'P0002';
  end if;
  if not public.is_member(target.space_id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  if target.kind = 'shared' then
    raise exception 'shared_reward' using errcode = '22023';
  end if;

  select spendable_points into balance from public.profiles where id = auth.uid();
  select coalesce(sum(cost), 0) into reserved from public.reward_redemptions
  where requested_by = auth.uid() and status = 'pending' and kind = 'personal';
  if coalesce(balance, 0) - reserved < target.cost then
    raise exception 'insufficient_points' using errcode = 'P0001';
  end if;

  insert into public.reward_redemptions (space_id, reward_id, reward_title, cost, requested_by)
  values (target.space_id, target.id, target.title, target.cost, auth.uid())
  returning * into result;

  return result;
end;
$$;

create or replace function public.request_shared_redemption(p_reward uuid, p_today date)
returns public.reward_redemptions language plpgsql security definer set search_path = public as $$
declare
  target  public.rewards;
  ws      date := public.week_start_of(p_today);
  earned  integer;
  used    integer;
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

  -- One shared request at a time per home, so two can't spend the same week.
  perform 1 from public.spaces where id = target.space_id for update;

  select coalesce(sum(points_awarded), 0) into earned from public.task_completions
  where space_id = target.space_id and completed_on between ws and ws + 6;
  select coalesce(sum(cost), 0) into used from public.reward_redemptions
  where space_id = target.space_id and kind = 'shared' and week_start = ws and status in ('pending', 'approved');
  if earned - used < target.cost then
    raise exception 'insufficient_points' using errcode = 'P0001';
  end if;

  insert into public.reward_redemptions (space_id, reward_id, reward_title, cost, requested_by, kind, week_start)
  values (target.space_id, target.id, target.title, target.cost, auth.uid(), 'shared', ws)
  returning * into result;

  return result;
end;
$$;

-- Only someone other than the requester approves. A personal request takes
-- the cost from the requester, as before. A shared one takes it from every
-- member who earned points that week, in proportion: everyone but the top
-- earner gives up round(cost * theirs / total), and the top earner the rest.
create or replace function public.approve_redemption(p_redemption uuid)
returns public.reward_redemptions language plpgsql security definer set search_path = public as $$
declare
  target  public.reward_redemptions;
  balance integer;
  total   integer;
  given   integer := 0;
  share   integer;
  n       integer;
  i       integer := 0;
  v_shares jsonb := '{}'::jsonb;
  m       record;
  result  public.reward_redemptions;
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
    select coalesce(sum(w.points), 0), count(*) into total, n
    from (
      select sum(c.points_awarded)::int as points
      from public.task_completions c
      join public.space_members sm on sm.space_id = c.space_id and sm.user_id = c.user_id
      where c.space_id = target.space_id and c.completed_on between target.week_start and target.week_start + 6
      group by c.user_id
      having sum(c.points_awarded) > 0
    ) w;
    if total <= 0 then
      raise exception 'insufficient_points' using errcode = 'P0001';
    end if;

    for m in
      select c.user_id, sum(c.points_awarded)::int as points
      from public.task_completions c
      join public.space_members sm on sm.space_id = c.space_id and sm.user_id = c.user_id
      where c.space_id = target.space_id and c.completed_on between target.week_start and target.week_start + 6
      group by c.user_id
      having sum(c.points_awarded) > 0
      order by sum(c.points_awarded) asc, c.user_id desc
    loop
      i := i + 1;
      if i < n then
        share := round(target.cost::numeric * m.points / total)::int;
      else
        share := target.cost - given;
      end if;
      given := given + share;
      if share > 0 then
        select spendable_points into balance from public.profiles where id = m.user_id for update;
        if coalesce(balance, 0) < share then
          raise exception 'insufficient_points' using errcode = 'P0001';
        end if;
        update public.profiles set spendable_points = spendable_points - share where id = m.user_id;
        v_shares := v_shares || jsonb_build_object(m.user_id::text, share);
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

revoke execute on function public.week_start_of(date) from public, anon;
grant execute on function public.week_start_of(date) to authenticated;
revoke execute on function public.shared_pot(uuid, date) from public, anon;
grant execute on function public.shared_pot(uuid, date) to authenticated;
revoke execute on function public.request_redemption(uuid) from public, anon;
grant execute on function public.request_redemption(uuid) to authenticated;
revoke execute on function public.request_shared_redemption(uuid, date) from public, anon;
grant execute on function public.request_shared_redemption(uuid, date) to authenticated;
revoke execute on function public.approve_redemption(uuid) from public, anon;
grant execute on function public.approve_redemption(uuid) to authenticated;
