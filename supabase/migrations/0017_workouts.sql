-- Personal workout tracking. Everything here belongs to one person, never to a
-- space: there is no space_id anywhere, and every policy is
-- "user_id = auth.uid()". The people someone shares a space with cannot see
-- whether they train, what they logged or how their knee felt - not through
-- shares_space_with(), not through a join. Workouts earn no points and touch
-- no household table.
--
-- The program itself (phases, sessions, exercises) is static data in the app
-- (src/lib/workouts/program.ts); these tables hold only what a person sets
-- and logs. No medical detail lives in the repo - which is public - only in
-- these rows, which only their owner can read.
--
-- Safe to re-run: every create is "if not exists" or guarded.

-- One row per person who switched the workout tab on.
create table if not exists public.workout_settings (
  user_id          uuid primary key default auth.uid()
                   references public.profiles(id) on delete cascade,
  enabled          boolean not null default false,
  program_start    date not null,
  -- The day they fly; the plan counts down to it.
  goal_date        date not null,
  -- 1..5. Moved forward only by the person, after they confirm the gate -
  -- never automatically by date.
  phase            smallint not null default 1 check (phase between 1 and 5),
  phase_started_on date not null,
  -- A clinician cleared hops and jumps. Until then the app shows the
  -- jump-free alternatives in phases 3 and 4.
  jumps_cleared    boolean not null default false,
  -- Null until they pick a time: no reminder is ever sent at a guessed hour.
  reminder_hour    smallint check (reminder_hour between 0 and 23),
  reminder_minute  smallint not null default 0 check (reminder_minute between 0 and 59),
  -- 0 = Sunday ... 6 = Saturday; the days their gym is open to them.
  training_days    smallint[] not null default '{0,1,2,3,4}'
                   check (cardinality(training_days) between 1 and 7
                          and training_days <@ '{0,1,2,3,4,5,6}'::smallint[]),
  updated_at       timestamptz not null default now(),
  check (goal_date > program_start),
  check (phase_started_on >= program_start)
);

-- An evening at the climbing wall. A strength day with a climb turns into a
-- balance day (see planWeek in _shared/workoutSchedule.ts).
create table if not exists public.workout_climbs (
  user_id    uuid not null default auth.uid()
             references public.profiles(id) on delete cascade,
  climbed_on date not null,
  primary key (user_id, climbed_on)
);

-- One logged session per day.
create table if not exists public.workout_sessions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid()
               references public.profiles(id) on delete cascade,
  session_on   date not null,
  session_kind text not null check (session_kind in ('A', 'B', 'C', 'D')),
  phase        smallint not null check (phase between 1 and 5),
  status       text not null check (status in ('done', 'partial', 'skipped')),
  -- The check-in after the workout. Null for a skipped session.
  pain         smallint check (pain between 0 and 10),
  new_swelling boolean,
  gave_way     boolean,
  note         text check (char_length(note) <= 500),
  created_at   timestamptz not null default now(),
  unique (user_id, session_on)
);

create index if not exists workout_sessions_user_day_idx
  on public.workout_sessions (user_id, session_on desc);

-- Per-exercise detail inside a session: what was done and how hard it felt,
-- for the "+2" rule (two reps left in the tank -> add weight next time).
create table if not exists public.workout_exercise_logs (
  session_id      uuid not null references public.workout_sessions(id) on delete cascade,
  user_id         uuid not null default auth.uid()
                  references public.profiles(id) on delete cascade,
  exercise_id     text not null check (exercise_id ~ '^[a-z0-9_]{1,40}$'),
  sets_done       smallint not null default 0 check (sets_done between 0 and 10),
  load_kg         numeric(5,1) check (load_kg >= 0),
  reps_in_reserve smallint check (reps_in_reserve between 0 and 10),
  primary key (session_id, exercise_id)
);

create index if not exists workout_exercise_logs_user_idx
  on public.workout_exercise_logs (user_id);

-- The weekly measures: heel-to-buttock distance in full flexion and
-- single-leg stance time, both legs, so the left can be compared to the right.
create table if not exists public.workout_measurements (
  user_id        uuid not null default auth.uid()
                 references public.profiles(id) on delete cascade,
  measured_on    date not null,
  heel_gap_left  numeric(4,1) check (heel_gap_left >= 0),
  heel_gap_right numeric(4,1) check (heel_gap_right >= 0),
  stance_left_s  smallint check (stance_left_s between 0 and 600),
  stance_right_s smallint check (stance_right_s between 0 and 600),
  primary key (user_id, measured_on)
);

-- A person's own demo video for an exercise (e.g. one their physio sent).
-- Kept here, never in the repo, because the link is theirs.
create table if not exists public.workout_video_links (
  user_id     uuid not null default auth.uid()
              references public.profiles(id) on delete cascade,
  exercise_id text not null check (exercise_id ~ '^[a-z0-9_]{1,40}$'),
  url         text not null check (url ~ '^https://' and char_length(url) <= 1000),
  primary key (user_id, exercise_id)
);

-- Row Level Security: owner only, for every verb. One loop so no table can
-- end up with a policy missing.
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'workout_settings', 'workout_climbs', 'workout_sessions',
    'workout_measurements', 'workout_video_links'
  ] loop
    execute format('alter table public.%I enable row level security', tbl);
    if not exists (
      select 1 from pg_policies
      where schemaname = 'public' and tablename = tbl and policyname = tbl || '_own'
    ) then
      execute format(
        'create policy %I on public.%I for all to authenticated
           using (user_id = (select auth.uid()))
           with check (user_id = (select auth.uid()))',
        tbl || '_own', tbl
      );
    end if;
    execute format('revoke all on public.%I from anon', tbl);
    execute format('grant select, insert, update, delete on public.%I to authenticated', tbl);
  end loop;
end;
$$;

-- Exercise rows also have to hang off one of the owner's own sessions, or a
-- row could claim someone else's session id.
alter table public.workout_exercise_logs enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'workout_exercise_logs'
      and policyname = 'workout_exercise_logs_own'
  ) then
    create policy workout_exercise_logs_own on public.workout_exercise_logs
      for all to authenticated
      using (user_id = (select auth.uid()))
      with check (
        user_id = (select auth.uid())
        and exists (
          select 1 from public.workout_sessions s
          where s.id = session_id and s.user_id = (select auth.uid())
        )
      );
  end if;
end;
$$;

revoke all on public.workout_exercise_logs from anon;
grant select, insert, update, delete on public.workout_exercise_logs to authenticated;
