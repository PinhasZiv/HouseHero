-- HouseHero - invite codes that can't be guessed. A code was 6 characters
-- from random(), which is predictable, and join_space_by_code() could be
-- tried without end. Now a code is 8 characters from a cryptographic source,
-- and an account gets 10 wrong codes an hour.

-- One row per account that ever tried a code: how many wrong ones since the
-- hour started. No policies and no grants: only join_space_by_code() uses it.
create table if not exists public.invite_code_guesses (
  user_id         uuid primary key references public.profiles(id) on delete cascade,
  hour_started_at timestamptz not null default now(),
  wrong_count     integer not null default 0
);
alter table public.invite_code_guesses enable row level security;
revoke all on public.invite_code_guesses from public, anon, authenticated;

-- Same letters as before (no 0/O or 1/I/L). A byte of 248 or more is thrown
-- away: 248 is 8 x 31, so every character stays equally likely.
create or replace function public.generate_invite_code()
returns text language plpgsql set search_path = public as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  candidate text;
  byte int;
begin
  loop
    candidate := '';
    while length(candidate) < 8 loop
      byte := get_byte(extensions.gen_random_bytes(1), 0);
      if byte < 248 then
        candidate := candidate || substr(alphabet, 1 + byte % 31, 1);
      end if;
    end loop;
    exit when not exists (select 1 from public.spaces where invite_code = candidate);
  end loop;
  return candidate;
end;
$$;
revoke execute on function public.generate_invite_code() from public, anon, authenticated;

-- A wrong code returns an empty row instead of raising: raising would roll
-- back the count along with everything else, and nothing would be limited.
create or replace function public.join_space_by_code(p_code text)
returns public.spaces language plpgsql security definer set search_path = public as $$
declare
  target  public.spaces;
  guesses public.invite_code_guesses;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;

  -- Locking the row makes tries sent at the same moment count one by one.
  insert into public.invite_code_guesses (user_id) values (auth.uid())
  on conflict (user_id) do nothing;
  select * into guesses from public.invite_code_guesses
  where user_id = auth.uid() for update;

  if guesses.hour_started_at <= now() - interval '1 hour' then
    update public.invite_code_guesses set hour_started_at = now(), wrong_count = 0
    where user_id = auth.uid();
  elsif guesses.wrong_count >= 10 then
    -- Refused before looking, so a right guess is not given away either.
    raise exception 'too_many_guesses' using errcode = 'P0001';
  end if;

  select * into target from public.spaces
  where invite_code = upper(regexp_replace(p_code, '[^A-Za-z0-9]', '', 'g'));

  if target.id is null then
    update public.invite_code_guesses set wrong_count = wrong_count + 1
    where user_id = auth.uid();
    return null;
  end if;

  -- The count stays after a right code. Otherwise entering the code of your
  -- own home would buy ten more guesses at someone else's.
  insert into public.space_members (space_id, user_id, role)
  values (target.id, auth.uid(), 'member')
  on conflict (space_id, user_id) do nothing;

  return target;
end;
$$;
revoke execute on function public.join_space_by_code(text) from public, anon;
grant execute on function public.join_space_by_code(text) to authenticated;

-- Codes made before this are as weak as they were, so each is replaced. Who
-- is in a home does not change; only an old code already sent stops working.
update public.spaces set invite_code = public.generate_invite_code()
where length(invite_code) < 8;
