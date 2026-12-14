-- Plants: the watering reminders that used to be the separate PlantShare app
-- (schema plantshare in this same project) now live in HouseHero, in a
-- "plants" tab of the same homes. Same people, same homes: a plant belongs to
-- a space and every member of that space can see and water it, exactly as in
-- PlantShare.
--
-- The tables keep PlantShare's columns one for one, and the rows are copied
-- with their original ids (supabase/data/plantshare_import.sql), so every old
-- row can be compared with its new copy. Only space_id changes, through the
-- space map the import script builds.
--
-- One deliberate tightening: in PlantShare any member could delete a watering
-- row directly, which skipped the "only whoever watered can undo it" rule the
-- undo function enforces. Here waterings are written only by the two
-- SECURITY DEFINER functions below, like task_completions since 0009.
--
-- Safe to re-run: every create is "if not exists" or guarded.

-- Each person's own evening hour for the plant reminder (PlantShare's
-- reminder_hour/reminder_minute). 19:00 is PlantShare's default.
alter table public.profiles
  add column if not exists plant_reminder_hour smallint not null default 19
    check (plant_reminder_hour between 0 and 23),
  add column if not exists plant_reminder_minute smallint not null default 0
    check (plant_reminder_minute between 0 and 59);

create table if not exists public.plants (
  id                uuid primary key default gen_random_uuid(),
  space_id          uuid not null references public.spaces(id) on delete cascade,
  name              text not null check (length(trim(name)) between 1 and 80),
  period_days       smallint not null check (period_days between 1 and 365),
  next_due_date     date not null,
  last_watered_date date,
  last_watered_by   uuid references auth.users(id) on delete set null,
  notes             text,
  created_by        uuid not null references auth.users(id) on delete cascade,
  created_at        timestamptz not null default now()
);

create index if not exists plants_space_idx on public.plants(space_id);
create index if not exists plants_due_idx on public.plants(next_due_date);

-- PlantShare's watering_events. The prev_* columns are what an undo restores.
create table if not exists public.plant_waterings (
  id                     uuid primary key default gen_random_uuid(),
  plant_id               uuid not null references public.plants(id) on delete cascade,
  space_id               uuid not null references public.spaces(id) on delete cascade,
  user_id                uuid not null references auth.users(id) on delete cascade,
  watered_on             date not null,
  prev_next_due_date     date not null,
  prev_last_watered_date date,
  prev_last_watered_by   uuid,
  created_at             timestamptz not null default now()
);

create index if not exists plant_waterings_plant_idx on public.plant_waterings(plant_id, created_at desc);
create index if not exists plant_waterings_space_idx on public.plant_waterings(space_id);
create index if not exists plant_waterings_user_idx on public.plant_waterings(user_id);

-- Personal: one person's snooze never moves anyone else's reminder.
create table if not exists public.plant_snoozes (
  plant_id      uuid not null references public.plants(id) on delete cascade,
  user_id       uuid not null references auth.users(id) on delete cascade,
  snoozed_until timestamptz not null,
  created_at    timestamptz not null default now(),
  primary key (plant_id, user_id)
);

create index if not exists plant_snoozes_due_idx on public.plant_snoozes(snoozed_until);
create index if not exists plant_snoozes_user_idx on public.plant_snoozes(user_id);

-- One evening plant reminder per person per local day: the primary key is
-- the duplicate guard (claim-by-insert, as notification_log).
create table if not exists public.plant_notification_log (
  user_id     uuid not null references auth.users(id) on delete cascade,
  local_date  date not null,
  kind        text not null,
  plant_count smallint not null default 0,
  sent_at     timestamptz not null default now(),
  primary key (user_id, local_date)
);

-- RLS --

alter table public.plants                 enable row level security;
alter table public.plant_waterings        enable row level security;
alter table public.plant_snoozes          enable row level security;
alter table public.plant_notification_log enable row level security;

do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies
    where schemaname = 'public'
      and tablename in ('plants', 'plant_waterings', 'plant_snoozes', 'plant_notification_log')
  loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

create policy plants_select on public.plants for select
  using (public.is_member(space_id));
create policy plants_insert on public.plants for insert
  with check (public.is_member(space_id) and created_by = (select auth.uid()));
create policy plants_update on public.plants for update
  using (public.is_member(space_id)) with check (public.is_member(space_id));
create policy plants_delete on public.plants for delete
  using (public.is_member(space_id));

-- Read only: rows come from mark_plant_watered and leave through
-- undo_last_plant_watering.
create policy plant_waterings_select on public.plant_waterings for select
  using (public.is_member(space_id));

create policy plant_snoozes_select on public.plant_snoozes for select
  using (user_id = (select auth.uid()));
create policy plant_snoozes_insert on public.plant_snoozes for insert
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.plants p where p.id = plant_id and public.is_member(p.space_id))
  );
create policy plant_snoozes_update on public.plant_snoozes for update
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.plants p where p.id = plant_id and public.is_member(p.space_id))
  );
create policy plant_snoozes_delete on public.plant_snoozes for delete
  using (user_id = (select auth.uid()));

-- No policy: only the service role (the Edge Function) touches it.

revoke all on public.plants, public.plant_waterings, public.plant_snoozes,
  public.plant_notification_log from anon;
revoke insert, update, delete on public.plant_waterings from authenticated;
revoke all on public.plant_notification_log from authenticated;

-- RPCs --

-- From the day it was actually watered, so a late plant does not stay behind.
-- No due-date check: anyone in the home may water early.
create or replace function public.mark_plant_watered(p_plant uuid, p_today date)
returns public.plant_waterings language plpgsql security definer set search_path = public as $$
declare
  target public.plants;
  event  public.plant_waterings;
begin
  select * into target from public.plants where id = p_plant;
  if target.id is null then
    raise exception 'no_such_plant' using errcode = 'P0002';
  end if;
  if not public.is_member(target.space_id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;

  insert into public.plant_waterings (
    plant_id, space_id, user_id, watered_on,
    prev_next_due_date, prev_last_watered_date, prev_last_watered_by
  )
  values (
    target.id, target.space_id, auth.uid(), p_today,
    target.next_due_date, target.last_watered_date, target.last_watered_by
  )
  returning * into event;

  update public.plants
  set next_due_date     = p_today + target.period_days,
      last_watered_date = p_today,
      last_watered_by   = auth.uid()
  where id = target.id;

  return event;
end;
$$;

-- Only whoever watered can undo it; this guards identity, not timing.
create or replace function public.undo_last_plant_watering(p_plant uuid)
returns public.plants language plpgsql security definer set search_path = public as $$
declare
  target public.plants;
  event  public.plant_waterings;
  result public.plants;
begin
  select * into target from public.plants where id = p_plant;
  if target.id is null then
    raise exception 'no_such_plant' using errcode = 'P0002';
  end if;
  if not public.is_member(target.space_id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;

  select * into event from public.plant_waterings
  where plant_id = p_plant order by created_at desc limit 1;
  if event.id is null then
    raise exception 'nothing_to_undo' using errcode = 'P0002';
  end if;
  if event.user_id <> auth.uid() then
    raise exception 'not_your_watering' using errcode = '42501';
  end if;

  update public.plants
  set next_due_date     = event.prev_next_due_date,
      last_watered_date = event.prev_last_watered_date,
      last_watered_by   = event.prev_last_watered_by
  where id = event.plant_id
  returning * into result;

  delete from public.plant_waterings where id = event.id;
  return result;
end;
$$;

revoke execute on function public.mark_plant_watered(uuid, date) from public, anon;
revoke execute on function public.undo_last_plant_watering(uuid) from public, anon;
grant execute on function public.mark_plant_watered(uuid, date) to authenticated;
grant execute on function public.undo_last_plant_watering(uuid) to authenticated;

-- Whoever leaves a home, or is removed from it, gets no more plant reminders
-- from it: a snooze left behind would still re-send one when it ends.
create or replace function public.clear_departed_member_plant_snoozes()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.plant_snoozes s
  using public.plants p
  where s.plant_id = p.id
    and p.space_id = old.space_id
    and s.user_id = old.user_id;
  return old;
end;
$$;

revoke execute on function public.clear_departed_member_plant_snoozes() from public, anon, authenticated;

create or replace trigger space_members_clear_plant_snoozes_on_leave
  after delete on public.space_members
  for each row execute function public.clear_departed_member_plant_snoozes();

-- Another member's watering shows up live, as in PlantShare.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'plants'
  ) then
    alter publication supabase_realtime add table public.plants;
  end if;
end $$;
