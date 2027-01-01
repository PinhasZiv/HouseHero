-- Behaviour check for 0031_invite_codes.sql. Tries codes as a real account,
-- then raises ROLLBACK_RESULTS so nothing it did is kept. Every value printed
-- must be true.
do $$
declare
  guesser uuid;
  home    public.spaces;
  joined  public.spaces;
  results text := '';
  n       int;
begin
  select * into home from public.spaces order by created_at limit 1;
  -- Someone outside that home if there is anyone, as the one who guesses.
  select p.id into guesser from public.profiles p
  order by exists (select 1 from public.space_members m where m.space_id = home.id and m.user_id = p.id) limit 1;
  delete from public.space_members where space_id = home.id and user_id = guesser;
  delete from public.invite_code_guesses where user_id = guesser;

  results := results || format('all_codes_long:%s ', not exists (select 1 from public.spaces where invite_code !~ '^[A-HJKMNP-Z2-9]{8}$'));

  perform set_config('request.jwt.claims', json_build_object('sub', guesser, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);

  -- 1. nine wrong codes, then the right one typed with a dash and small letters
  for i in 1..9 loop
    joined := public.join_space_by_code('WRONG' || i);
    if joined.id is not null then results := results || 'wrong_code_joined:WRONG '; end if;
  end loop;
  joined := public.join_space_by_code(lower(left(home.invite_code, 4)) || '-' || right(home.invite_code, 4));
  results := results || format('joins_after_nine_wrong:%s ', joined.id = home.id);

  -- 2. the right code did not clear the count: one more wrong one is the tenth
  joined := public.join_space_by_code('WRONG10');
  begin
    joined := public.join_space_by_code(home.invite_code);
    results := results || 'eleventh:WRONG ';
  exception when others then
    results := results || format('refused_after_ten:%s ', sqlerrm = 'too_many_guesses');
  end;

  -- 3. the count can't be read or cleared from the app, nor a code made
  begin
    delete from public.invite_code_guesses;
    results := results || 'clear_count:WRONG ';
  exception when insufficient_privilege then
    results := results || 'count_out_of_reach:true ';
  end;
  begin
    perform public.generate_invite_code();
    results := results || 'generate:WRONG ';
  exception when insufficient_privilege then
    results := results || 'generate_out_of_reach:true ';
  end;
  perform set_config('role', 'postgres', true);

  -- 4. an hour later it works again, from zero
  update public.invite_code_guesses set hour_started_at = now() - interval '61 minutes' where user_id = guesser;
  perform set_config('role', 'authenticated', true);
  joined := public.join_space_by_code(home.invite_code);
  perform set_config('role', 'postgres', true);
  select wrong_count into n from public.invite_code_guesses where user_id = guesser;
  results := results || format('works_an_hour_later:%s ', joined.id = home.id and n = 0);

  raise exception 'ROLLBACK_RESULTS %', results;
end;
$$;
