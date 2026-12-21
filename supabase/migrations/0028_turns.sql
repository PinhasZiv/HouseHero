-- Taking turns: a recurring task can pass from one member to the next each
-- time it is done ("once me, once you").
--
-- The turn is simply tasks.assigned_to, so everything that already follows it
-- - reminders, "mine" and "others'", vacation - works for turns unchanged.
-- `rotates` only says that completing the task moves it on.
--
-- Safe to run before the app that uses it: `rotates` starts false everywhere,
-- and for a task that does not rotate every function below does exactly what
-- it did before.

alter table public.tasks add column if not exists rotates boolean not null default false;
-- Whose turn it was, so undoing a completion can hand it back.
alter table public.task_completions add column if not exists prev_assigned_to uuid;

-- The member after p_after, in the order people joined, back to the first
-- after the last. Someone on vacation is passed over. Null when there is
-- nobody to give it to.
create or replace function public.next_in_turn(p_space uuid, p_after uuid)
returns uuid language sql security definer stable set search_path = public as $$
  select m.user_id
  from public.space_members m
  left join public.space_members cur on cur.space_id = p_space and cur.user_id = p_after
  where m.space_id = p_space
    and not exists (
      select 1 from public.pauses p
      where p.space_id = p_space and p.user_id = m.user_id and p.ended_on is null
    )
  order by coalesce((m.joined_at, m.user_id) > (cur.joined_at, cur.user_id), false) desc,
           m.joined_at, m.user_id
  limit 1;
$$;

revoke execute on function public.next_in_turn(uuid, uuid) from public, anon, authenticated;

-- complete_task() from 0027, plus the turn moving on.
create or replace function public.complete_task(
  p_task uuid,
  p_today date,
  p_completed_by uuid[] default null,
  p_completed_at timestamptz default now()
)
returns public.task_completions language plpgsql security definer set search_path = public as $$
declare
  target        public.tasks;
  next_due      date;
  finished      boolean := false;
  occurrences   smallint;
  credited      uuid[];
  group_id      uuid;
  member_id     uuid;
  event         public.task_completions;
  first_event   public.task_completions;
  local_today   date;
  next_assignee uuid;
begin
  select * into target from public.tasks where id = p_task for update;
  if target.id is null then
    raise exception 'no_such_task' using errcode = 'P0002';
  end if;
  if not public.is_member(target.space_id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  if target.is_done then
    raise exception 'already_done' using errcode = 'P0002';
  end if;
  select (now() at time zone coalesce(timezone, 'UTC'))::date into local_today
    from public.profiles where id = auth.uid();
  if target.last_completed_date = p_today and p_today = local_today then
    raise exception 'already_completed' using errcode = 'P0002';
  end if;
  if p_completed_at > now() then
    raise exception 'future_completion' using errcode = '22007';
  end if;

  credited := (select array_agg(distinct id) from unnest(coalesce(p_completed_by, array[]::uuid[])) as id);
  if credited is null or array_length(credited, 1) is null then
    credited := array[auth.uid()];
  end if;
  if exists (
    select 1 from unnest(credited) as id
    where not exists (select 1 from public.space_members where space_id = target.space_id and user_id = id)
  ) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;

  occurrences := target.occurrences_completed + 1;

  if target.task_type in ('one_time', 'time_limited') then
    finished := true;
    next_due := target.due_date;
  elsif target.recurrence_mode = 'weekly_days' then
    for i in 1..7 loop
      if (extract(dow from (p_today + i))::int = any(target.weekly_days)) then
        next_due := p_today + i;
        exit;
      end if;
    end loop;
  else
    next_due := p_today + target.interval_days;
  end if;

  if target.task_type = 'recurring' then
    if target.end_condition = 'after_count' and occurrences >= target.end_after_count then
      finished := true;
    elsif target.end_condition = 'on_date' and next_due > target.end_date then
      finished := true;
    end if;
  end if;

  -- Turns: it moves on once the one whose turn it is has done it, alone or
  -- with others. Someone else covering for them leaves the turn with them.
  next_assignee := target.assigned_to;
  if target.rotates and not finished
     and (target.assigned_to is null or target.assigned_to = any(credited)) then
    next_assignee := coalesce(
      public.next_in_turn(target.space_id, coalesce(target.assigned_to, credited[1])),
      target.assigned_to
    );
  end if;

  group_id := case when array_length(credited, 1) > 1 then gen_random_uuid() else null end;

  foreach member_id in array credited loop
    insert into public.task_completions (
      task_id, space_id, user_id, actor_id, points_awarded, completed_on, completion_group, created_at,
      prev_due_date, prev_last_completed_date, prev_last_completed_by,
      prev_is_done, prev_occurrences_completed, prev_last_completed_at, prev_assigned_to
    )
    values (
      target.id, target.space_id, member_id, auth.uid(), target.points, p_today, group_id, p_completed_at,
      target.due_date, target.last_completed_date, target.last_completed_by,
      target.is_done, target.occurrences_completed, target.last_completed_at, target.assigned_to
    )
    returning * into event;

    if first_event.id is null then
      first_event := event;
    end if;

    update public.profiles
    set lifetime_points  = lifetime_points + target.points,
        spendable_points = spendable_points + target.points
    where id = member_id;
  end loop;

  update public.tasks
  set due_date              = case when finished then target.due_date else next_due end,
      last_completed_date   = p_today,
      last_completed_at     = p_completed_at,
      last_completed_by     = credited,
      last_completed_actor  = auth.uid(),
      occurrences_completed = occurrences,
      is_done               = finished,
      assigned_to           = next_assignee
  where id = target.id;

  return first_event;
end;
$$;

-- undo_last_completion() from 0004, plus the turn going back.
create or replace function public.undo_last_completion(p_task uuid)
returns public.tasks language plpgsql security definer set search_path = public as $$
declare
  target public.tasks;
  event  public.task_completions;
  member public.task_completions;
  result public.tasks;
  allowed boolean;
begin
  select * into target from public.tasks where id = p_task;
  if target.id is null then
    raise exception 'no_such_task' using errcode = 'P0002';
  end if;
  if not public.is_member(target.space_id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;

  select * into event from public.task_completions
  where task_id = p_task order by created_at desc limit 1;
  if event.id is null then
    raise exception 'nothing_to_undo' using errcode = 'P0002';
  end if;

  if event.completion_group is not null then
    select exists (
      select 1 from public.task_completions
      where completion_group = event.completion_group and (user_id = auth.uid() or actor_id = auth.uid())
    ) into allowed;
  else
    allowed := auth.uid() = event.user_id or auth.uid() = event.actor_id;
  end if;
  if not allowed then
    raise exception 'not_your_completion' using errcode = '42501';
  end if;

  update public.tasks
  set due_date              = event.prev_due_date,
      last_completed_date   = event.prev_last_completed_date,
      last_completed_at     = event.prev_last_completed_at,
      last_completed_by     = event.prev_last_completed_by,
      last_completed_actor  = null,
      is_done               = event.prev_is_done,
      occurrences_completed = event.prev_occurrences_completed,
      -- Hand the turn back, unless its holder has left the space since.
      assigned_to           = case
        when target.rotates and exists (
          select 1 from public.space_members
          where space_id = target.space_id and user_id = event.prev_assigned_to
        ) then event.prev_assigned_to
        else target.assigned_to
      end
  where id = event.task_id
  returning * into result;

  if event.completion_group is not null then
    for member in select * from public.task_completions where completion_group = event.completion_group loop
      update public.profiles
      set lifetime_points  = greatest(0, lifetime_points - member.points_awarded),
          spendable_points = greatest(0, spendable_points - member.points_awarded)
      where id = member.user_id;
    end loop;
    delete from public.task_completions where completion_group = event.completion_group;
  else
    update public.profiles
    set lifetime_points  = greatest(0, lifetime_points - event.points_awarded),
        spendable_points = greatest(0, spendable_points - event.points_awarded)
    where id = event.user_id;
    delete from public.task_completions where id = event.id;
  end if;

  return result;
end;
$$;

-- Leaving a space (0011): a task taken in turns goes to the next member
-- rather than to nobody.
create or replace function public.unassign_departed_member()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.tasks
  set assigned_to = case when rotates then public.next_in_turn(space_id, old.user_id) else null end
  where space_id = old.space_id and assigned_to = old.user_id;
  return old;
end;
$$;

-- Going on vacation freezes the tasks assigned to that person (0013). With
-- turns there is someone else to take it, so it moves on instead of waiting.
create or replace function public.pass_turns_on_pause()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.user_id is not null and new.ended_on is null then
    update public.tasks
    set assigned_to = coalesce(public.next_in_turn(space_id, new.user_id), assigned_to)
    where space_id = new.space_id and assigned_to = new.user_id and rotates and not is_done;
  end if;
  return new;
end;
$$;

revoke execute on function public.pass_turns_on_pause() from public, anon, authenticated;

create or replace trigger pauses_pass_turns
  after insert on public.pauses
  for each row execute function public.pass_turns_on_pause();
