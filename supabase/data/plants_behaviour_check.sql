-- Live behaviour check for the plants tables (stage 1 of the PlantShare merge).
-- Runs as real users through the app's own functions, then raises
-- ROLLBACK_RESULTS so nothing it did is kept. Every value printed must be true.
do $$
declare
  owner_id uuid := '4789291d-d1d4-4ddf-863f-ce60214f712d';
  member_id uuid := '7cffb855-3fbb-4395-a6c1-abbfe41383c3';
  outsider uuid := '481fa6e2-157e-4a7a-9c3d-3d0b99d171b6';
  pl public.plants; after_w public.plants; ev public.plant_waterings; restored public.plants;
  results text := '';
  n int;
begin
  select * into pl from public.plants order by name limit 1;

  -- 1. member waters: due date counted from today, watering recorded
  perform set_config('request.jwt.claims', json_build_object('sub', member_id, 'role','authenticated')::text, true);
  perform set_config('role','authenticated',true);
  ev := public.mark_plant_watered(pl.id, date '2026-12-14');
  perform set_config('role','postgres',true);
  select * into after_w from public.plants where id = pl.id;
  results := results || format('water:%s ', after_w.next_due_date = date '2026-12-14' + pl.period_days and after_w.last_watered_by = member_id);

  -- 2. another member cannot undo it
  perform set_config('request.jwt.claims', json_build_object('sub', owner_id, 'role','authenticated')::text, true);
  perform set_config('role','authenticated',true);
  begin
    perform public.undo_last_plant_watering(pl.id);
    results := results || 'undo_by_other:WRONG ';
  exception when others then
    results := results || format('undo_by_other_refused:%s ', sqlerrm = 'not_your_watering');
  end;
  -- 3. nor delete a watering row directly
  begin
    delete from public.plant_waterings where id = ev.id;
    get diagnostics n = row_count;
    results := results || format('direct_delete_rows:%s ', n);
  exception when insufficient_privilege then
    results := results || 'direct_delete_refused:true ';
  end;
  perform set_config('role','postgres',true);

  -- 4. the member's undo puts the plant back exactly as it was
  perform set_config('request.jwt.claims', json_build_object('sub', member_id, 'role','authenticated')::text, true);
  perform set_config('role','authenticated',true);
  restored := public.undo_last_plant_watering(pl.id);
  perform set_config('role','postgres',true);
  results := results || format('undo_restores:%s ', to_jsonb(restored) = to_jsonb(pl));

  -- 5. someone outside the home cannot water
  perform set_config('request.jwt.claims', json_build_object('sub', outsider, 'role','authenticated')::text, true);
  perform set_config('role','authenticated',true);
  begin
    perform public.mark_plant_watered(pl.id, date '2026-12-14');
    results := results || 'outsider_water:WRONG ';
  exception when others then
    results := results || format('outsider_refused:%s ', sqlerrm in ('not_a_member','no_such_plant'));
  end;
  perform set_config('role','postgres',true);

  -- 6. snoozes are personal and leaving the home clears them
  insert into public.plant_snoozes(plant_id,user_id,snoozed_until) values (pl.id, member_id, now()+interval '1 hour');
  delete from public.space_members where user_id = member_id and space_id = pl.space_id;
  select count(*) into n from public.plant_snoozes where user_id = member_id;
  results := results || format('departure_clears_snooze:%s', n = 0);

  raise exception 'ROLLBACK_RESULTS %', results;
end $$;
