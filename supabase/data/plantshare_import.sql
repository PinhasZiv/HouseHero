-- Copies PlantShare (schema plantshare) into HouseHero's plant tables
-- (0019_plants.sql). Run by hand through the Supabase SQL editor or MCP, never
-- by a workflow: once for the trial copy (stage 1 of the merge plan) and once
-- more at the cutover, after PlantShare was made read-only.
--
-- Every row keeps its original id. space_id is the only value that changes:
-- each PlantShare space is matched to the HouseHero home that has exactly the
-- same members, and the script stops if any space has no such home, or more
-- than one.
--
-- It replaces whatever the plant tables hold, so it refuses to run once the
-- plants tab is live: if HouseHero has any plant or watering that PlantShare
-- does not, someone has already used the new tab and the copy would erase it.
--
-- All of it is one DO block, so it lands whole or not at all.

do $$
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
