-- "בדקתי, האדמה עוד לחה" (stage 7b): checking a plant and finding the soil
-- still moist puts it off by two days without logging a watering.
--
-- This adds one table and two functions, and changes no existing row.
--
-- plant_checks: each "still moist", with the due date it moved, so an undo
-- puts it back. Members read their home's checks (for the "needs water less
-- often" suggestion); rows are written only through the functions below.

create table if not exists public.plant_checks (
  id                 uuid primary key default gen_random_uuid(),
  plant_id           uuid not null references public.plants(id) on delete cascade,
  space_id           uuid not null references public.spaces(id) on delete cascade,
  user_id            uuid not null references auth.users(id) on delete cascade,
  checked_on         date not null,
  prev_next_due_date date not null,
  created_at         timestamptz not null default now()
);

create index if not exists plant_checks_plant_idx on public.plant_checks(plant_id, created_at desc);
create index if not exists plant_checks_space_idx on public.plant_checks(space_id);

alter table public.plant_checks enable row level security;
drop policy if exists plant_checks_select on public.plant_checks;
create policy plant_checks_select on public.plant_checks for select
  using (public.is_member(space_id));
revoke all on public.plant_checks from anon;
revoke insert, update, delete on public.plant_checks from authenticated;

-- How long "still moist" puts a plant off.
create or replace function public.plant_check_delay_days()
returns smallint language sql immutable as $$ select 2::smallint $$;

-- Puts a plant off by two days from today. Only a plant that is due or late
-- (nothing to check on a plant not yet due), only by a member, and p_today
-- must be within a day of the server's date.
create or replace function public.mark_plant_still_moist(p_plant uuid, p_today date)
returns public.plants language plpgsql security definer set search_path = public as $$
declare
  target public.plants;
  result public.plants;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  select * into target from public.plants where id = p_plant for update;
  if target.id is null then
    raise exception 'no_such_plant' using errcode = 'P0002';
  end if;
  if not public.is_member(target.space_id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  if p_today < current_date - 1 or p_today > current_date + 1 then
    raise exception 'bad_today' using errcode = '22007';
  end if;
  if target.next_due_date > p_today then
    raise exception 'not_due' using errcode = 'P0002';
  end if;

  insert into public.plant_checks (plant_id, space_id, user_id, checked_on, prev_next_due_date)
  values (target.id, target.space_id, auth.uid(), p_today, target.next_due_date);

  update public.plants
  set next_due_date = p_today + public.plant_check_delay_days()
  where id = target.id
  returning * into result;
  return result;
end;
$$;

-- Undoes the caller's own most recent check, as long as nothing happened to
-- the plant since (no watering, no later check): its due date goes back.
create or replace function public.undo_plant_check(p_plant uuid)
returns public.plants language plpgsql security definer set search_path = public as $$
declare
  target public.plants;
  checked public.plant_checks;
  result public.plants;
begin
  select * into target from public.plants where id = p_plant for update;
  if target.id is null then
    raise exception 'no_such_plant' using errcode = 'P0002';
  end if;
  if not public.is_member(target.space_id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;

  select * into checked from public.plant_checks
  where plant_id = p_plant order by created_at desc limit 1;
  if checked.id is null then
    raise exception 'nothing_to_undo' using errcode = 'P0002';
  end if;
  if checked.user_id <> auth.uid() then
    raise exception 'not_your_check' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.plant_waterings w where w.plant_id = p_plant and w.created_at > checked.created_at
  ) then
    raise exception 'watered_since' using errcode = 'P0002';
  end if;

  update public.plants set next_due_date = checked.prev_next_due_date
  where id = p_plant returning * into result;
  delete from public.plant_checks where id = checked.id;
  return result;
end;
$$;

revoke execute on function public.mark_plant_still_moist(uuid, date) from public, anon;
revoke execute on function public.undo_plant_check(uuid) from public, anon;
grant execute on function public.mark_plant_still_moist(uuid, date) to authenticated;
grant execute on function public.undo_plant_check(uuid) to authenticated;
