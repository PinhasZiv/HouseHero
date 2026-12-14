-- The evening plant reminder moves into HouseHero (stage 3 of the PlantShare
-- merge plan). It runs in its own Edge Function, send-plant-reminders, so the
-- task and workout reminders in send-reminders are never redeployed for it.
--
-- One switch decides what the function does (see its header):
--   off    -> nothing; this is also the rollback
--   shadow -> a trial run beside PlantShare: decide, write the decision down,
--             push nothing
--   live   -> send, after the cutover (stage 4)
-- It starts at off. The switch is flipped by hand, one UPDATE.
--
-- Everything here is server-only: RLS on, no policies, no grants to the app.
--
-- Safe to re-run.

create table if not exists public.plant_reminder_control (
  id         boolean primary key default true check (id),
  mode       text not null default 'off' check (mode in ('off', 'shadow', 'live')),
  updated_at timestamptz not null default now()
);
insert into public.plant_reminder_control (id) values (true) on conflict (id) do nothing;

-- What the trial run would have sent: one row per person per local day, the
-- first decision of the evening, like plantshare.notification_log.
create table if not exists public.plant_reminder_shadow (
  user_id     uuid not null references auth.users(id) on delete cascade,
  local_date  date not null,
  kind        text not null check (kind in ('due', 'none')),
  plant_count smallint not null,
  plant_ids   uuid[] not null default '{}',
  title       text,
  body        text,
  decided_at  timestamptz not null default now(),
  primary key (user_id, local_date)
);

-- What the trial run would have done with a snooze that ran out. No foreign
-- key to plants: the copy is refreshed before every run, and the record has
-- to outlive that.
create table if not exists public.plant_snooze_shadow (
  plant_id      uuid not null,
  user_id       uuid not null,
  snoozed_until timestamptz not null,
  outcome       text not null check (outcome in ('resend', 'stale')),
  decided_at    timestamptz not null default now(),
  primary key (plant_id, user_id, snoozed_until)
);

alter table public.plant_reminder_control enable row level security;
alter table public.plant_reminder_shadow  enable row level security;
alter table public.plant_snooze_shadow    enable row level security;

revoke all on public.plant_reminder_control, public.plant_reminder_shadow,
  public.plant_snooze_shadow from anon, authenticated;

-- The trial run refreshes HouseHero's copy of the plant data from PlantShare
-- before every decision. The body is supabase/data/plantshare_import.sql's,
-- word for word (plant_reminders.test.ts checks that), so it keeps the same
-- guard: it refuses once HouseHero holds a plant or watering PlantShare does
-- not, which means the tab is already in use. Every delete carries
-- "where true": called through the API, Supabase's safeupdate refuses a
-- DELETE without a WHERE clause.
create or replace function public.plants_resync_from_plantshare()
returns void language plpgsql security definer set search_path = public as $$
declare
  unmapped int;
  doubled  int;
  extra    int;
begin
  -- 1. Refuse to overwrite anything made in HouseHero itself.
  select count(*) into extra from (
    select id from public.plants except select id from plantshare.plants
    union all
    select id from public.plant_waterings except select id from plantshare.watering_events
  ) x;
  if extra > 0 then
    raise exception 'plants_live: % plant or watering rows exist only in HouseHero; not copying over them', extra;
  end if;

  -- 2. Space map: same set of members on both sides.
  create temp table if not exists plantshare_space_map (ps_space uuid primary key, hh_space uuid not null)
    on commit drop;
  delete from plantshare_space_map where true;
  insert into plantshare_space_map (ps_space, hh_space)
  select ps.id, hh.id
  from plantshare.spaces ps
  join public.spaces hh
    on (select array_agg(user_id order by user_id) from plantshare.space_members where space_id = ps.id)
     = (select array_agg(user_id order by user_id) from public.space_members where space_id = hh.id);

  select count(*) into unmapped from plantshare.spaces ps
  where not exists (select 1 from plantshare_space_map m where m.ps_space = ps.id);
  -- A space matched to two homes would have hit the primary key above; check
  -- the other direction, two spaces landing in one home, here.
  select count(*) - count(distinct hh_space) into doubled from plantshare_space_map;
  if unmapped > 0 or doubled > 0 then
    raise exception 'space_map: % PlantShare spaces have no home with the same members, % share one', unmapped, doubled;
  end if;

  -- 3. Replace the copy.
  delete from public.plant_snoozes where true;
  delete from public.plant_notification_log where true;
  delete from public.plant_waterings where true;
  delete from public.plants where true;

  insert into public.plants (id, space_id, name, period_days, next_due_date,
    last_watered_date, last_watered_by, notes, created_by, created_at)
  select p.id, m.hh_space, p.name, p.period_days, p.next_due_date,
    p.last_watered_date, p.last_watered_by, p.notes, p.created_by, p.created_at
  from plantshare.plants p join plantshare_space_map m on m.ps_space = p.space_id;

  insert into public.plant_waterings (id, plant_id, space_id, user_id, watered_on,
    prev_next_due_date, prev_last_watered_date, prev_last_watered_by, created_at)
  select w.id, w.plant_id, m.hh_space, w.user_id, w.watered_on,
    w.prev_next_due_date, w.prev_last_watered_date, w.prev_last_watered_by, w.created_at
  from plantshare.watering_events w join plantshare_space_map m on m.ps_space = w.space_id;

  insert into public.plant_snoozes (plant_id, user_id, snoozed_until, created_at)
  select plant_id, user_id, snoozed_until, created_at from plantshare.plant_snoozes;

  insert into public.plant_notification_log (user_id, local_date, kind, plant_count, sent_at)
  select user_id, local_date, kind, plant_count, sent_at from plantshare.notification_log;

  update public.profiles hp
  set plant_reminder_hour = pp.reminder_hour,
      plant_reminder_minute = pp.reminder_minute
  from plantshare.profiles pp
  where pp.id = hp.id;
end $$;

-- The comparison: for one local date, each person's PlantShare reminder beside
-- the trial run's decision. matches is true only when both exist and agree on
-- the kind and the number of plants. waterings_between counts waterings in
-- the person's homes after PlantShare decided and before the trial run did,
-- which would explain a smaller count.
create or replace function public.plant_shadow_report(p_date date)
returns table (
  user_id            uuid,
  plantshare_kind    text,
  plantshare_count   int,
  plantshare_at      timestamptz,
  househero_kind     text,
  househero_count    int,
  househero_at       timestamptz,
  matches            boolean,
  waterings_between  int
) language sql stable security definer set search_path = public as $$
  select
    coalesce(ps.user_id, hh.user_id),
    ps.kind, ps.plant_count, ps.sent_at,
    hh.kind, hh.plant_count, hh.decided_at,
    coalesce(ps.kind = hh.kind and ps.plant_count = hh.plant_count, false),
    (select count(*)::int
       from plantshare.watering_events w
       join plantshare.space_members m on m.space_id = w.space_id
      where m.user_id = coalesce(ps.user_id, hh.user_id)
        and w.created_at > ps.sent_at
        and w.created_at <= hh.decided_at)
  from (select * from plantshare.notification_log where local_date = p_date) ps
  full join (select * from public.plant_reminder_shadow where local_date = p_date) hh
    on hh.user_id = ps.user_id
  order by 1
$$;

revoke execute on function public.plants_resync_from_plantshare() from public, anon, authenticated;
revoke execute on function public.plant_shadow_report(date) from public, anon, authenticated;
grant execute on function public.plants_resync_from_plantshare() to service_role;
grant execute on function public.plant_shadow_report(date) to service_role;

-- The schedule: one minute after each quarter hour, so on the evening run the
-- trial reads the plants just after PlantShare decided, not before.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'househero-plant-reminders') then
    perform cron.unschedule('househero-plant-reminders');
  end if;
end $$;

select cron.schedule(
  'househero-plant-reminders',
  '1,16,31,46 * * * *',
  $job$
    select net.http_post(
      url := (select replace(functions_url, '/send-reminders', '/send-plant-reminders') from public.app_config),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', (select cron_secret from public.app_config)
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 30000
    );
  $job$
);
