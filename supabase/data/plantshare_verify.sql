-- Checks that HouseHero's plant tables hold exactly what PlantShare holds.
-- Read-only. Returns one row per check; every row must say ok = true.
-- Run after plantshare_import.sql, and daily during the transition.
--
-- Row checks compare the whole row (every column, as JSON) by its original
-- key. The one column allowed to differ is space_id, which must equal the
-- home that has the same members as the PlantShare space.

with space_map as (
  select ps.id as ps_space, hh.id as hh_space
  from plantshare.spaces ps
  join public.spaces hh
    on (select array_agg(user_id order by user_id) from plantshare.space_members where space_id = ps.id)
     = (select array_agg(user_id order by user_id) from public.space_members where space_id = hh.id)
),
plants_src as (
  select p.id, to_jsonb(p) || jsonb_build_object('space_id', m.hh_space) as j
  from plantshare.plants p left join space_map m on m.ps_space = p.space_id
),
plants_dst as (select id, to_jsonb(p) as j from public.plants p),
water_src as (
  select w.id, to_jsonb(w) || jsonb_build_object('space_id', m.hh_space) as j
  from plantshare.watering_events w left join space_map m on m.ps_space = w.space_id
),
water_dst as (select id, to_jsonb(w) as j from public.plant_waterings w),
snooze_src as (select plant_id, user_id, to_jsonb(s) as j from plantshare.plant_snoozes s),
snooze_dst as (select plant_id, user_id, to_jsonb(s) as j from public.plant_snoozes s),
log_src as (select user_id, local_date, to_jsonb(l) as j from plantshare.notification_log l),
log_dst as (select user_id, local_date, to_jsonb(l) as j from public.plant_notification_log l)
select 'space map: every PlantShare space has one home' as check_name,
       (select count(*) from plantshare.spaces)::text || ' spaces, ' ||
       (select count(*) from space_map)::text || ' mapped' as detail,
       (select count(*) from plantshare.spaces) = (select count(*) from space_map)
       and (select count(distinct hh_space) from space_map) = (select count(*) from space_map) as ok
union all
select 'plants: same count',
       (select count(*) from plantshare.plants) || ' / ' || (select count(*) from public.plants),
       (select count(*) from plantshare.plants) = (select count(*) from public.plants)
union all
select 'plants: every row identical (space mapped)',
       count(*) || ' rows differ or are missing', count(*) = 0
from plants_src s full join plants_dst d on d.id = s.id where s.j is distinct from d.j
union all
select 'waterings: same count',
       (select count(*) from plantshare.watering_events) || ' / ' || (select count(*) from public.plant_waterings),
       (select count(*) from plantshare.watering_events) = (select count(*) from public.plant_waterings)
union all
select 'waterings: every row identical (space mapped)',
       count(*) || ' rows differ or are missing', count(*) = 0
from water_src s full join water_dst d on d.id = s.id where s.j is distinct from d.j
union all
select 'snoozes: every row identical',
       count(*) || ' rows differ or are missing', count(*) = 0
from snooze_src s full join snooze_dst d on d.plant_id = s.plant_id and d.user_id = s.user_id
where s.j is distinct from d.j
union all
select 'notification log: every row identical',
       count(*) || ' rows differ or are missing', count(*) = 0
from log_src s full join log_dst d on d.user_id = s.user_id and d.local_date = s.local_date
where s.j is distinct from d.j
union all
select 'reminder time: every PlantShare person has the same hour and minute',
       count(*) || ' people differ or are missing', count(*) = 0
from plantshare.profiles pp left join public.profiles hp on hp.id = pp.id
where hp.id is null or hp.plant_reminder_hour <> pp.reminder_hour or hp.plant_reminder_minute <> pp.reminder_minute
union all
select 'relations: every watering is in the same home as its plant',
       count(*) || ' waterings disagree', count(*) = 0
from public.plant_waterings w join public.plants p on p.id = w.plant_id where w.space_id <> p.space_id
union all
select 'relations: every plant, watering and snooze points at real rows',
       ((select count(*) from public.plants p where not exists (select 1 from public.spaces s where s.id = p.space_id))
        + (select count(*) from public.plant_waterings w where not exists (select 1 from public.plants p where p.id = w.plant_id))
        + (select count(*) from public.plant_snoozes s where not exists (select 1 from public.plants p where p.id = s.plant_id)))
       || ' orphans',
       ((select count(*) from public.plants p where not exists (select 1 from public.spaces s where s.id = p.space_id))
        + (select count(*) from public.plant_waterings w where not exists (select 1 from public.plants p where p.id = w.plant_id))
        + (select count(*) from public.plant_snoozes s where not exists (select 1 from public.plants p where p.id = s.plant_id))) = 0;
