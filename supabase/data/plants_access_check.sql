-- Signs in as every person in HouseHero, one at a time, inside the database,
-- and checks what the plant tables let them see. Read-only: the role switch
-- is local to this transaction and nothing is written but a temp table.
--
-- Expected: a person sees exactly the plants and waterings of the homes they
-- belong to (all of them), only their own snoozes, and no notification log (-1 = refused outright).

create temp table if not exists plants_access_result (
  user_id uuid, plants_seen int, plants_expected int,
  waterings_seen int, waterings_expected int,
  snoozes_seen int, snoozes_expected int, log_seen int
) on commit drop;

do $$
declare
  u record;
  p_seen int; p_exp int; w_seen int; w_exp int; s_seen int; s_exp int; l_seen int;
begin
  for u in select id from public.profiles loop
    select count(*) into p_exp from public.plants p
      where exists (select 1 from public.space_members m where m.space_id = p.space_id and m.user_id = u.id);
    select count(*) into w_exp from public.plant_waterings w
      where exists (select 1 from public.space_members m where m.space_id = w.space_id and m.user_id = u.id);
    select count(*) into s_exp from public.plant_snoozes s where s.user_id = u.id;

    perform set_config('request.jwt.claims', json_build_object('sub', u.id, 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
    select count(*) into p_seen from public.plants;
    select count(*) into w_seen from public.plant_waterings;
    select count(*) into s_seen from public.plant_snoozes;
    -- No grant at all, so a refusal (-1) is the expected answer; 0 is fine too.
    begin
      select count(*) into l_seen from public.plant_notification_log;
    exception when insufficient_privilege then
      l_seen := -1;
    end;
    perform set_config('role', 'postgres', true);

    insert into plants_access_result values (u.id, p_seen, p_exp, w_seen, w_exp, s_seen, s_exp, l_seen);
  end loop;
end $$;

select user_id, plants_seen, plants_expected, waterings_seen, waterings_expected,
       snoozes_seen, snoozes_expected, log_seen,
       plants_seen = plants_expected and waterings_seen = waterings_expected
       and snoozes_seen = snoozes_expected and log_seen <= 0 as ok
from plants_access_result order by user_id;
