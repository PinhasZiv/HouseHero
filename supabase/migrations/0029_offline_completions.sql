-- Completions marked with no signal wait on the phone and are sent later,
-- sometimes the next day, and sometimes twice - when the first try arrived
-- but its answer did not. complete_task() refuses a second completion only
-- for the caller's own today, because logging an earlier day by hand is
-- allowed. A late, automatic send needs the stricter rule: a task already
-- completed on that day or since is left alone.
--
-- Everything else - points, turns, the schedule - is complete_task()'s own.

create or replace function public.complete_task_queued(
  p_task uuid,
  p_today date,
  p_completed_by uuid[],
  p_completed_at timestamptz
)
returns public.task_completions language plpgsql security definer set search_path = public as $$
declare
  target public.tasks;
begin
  -- Locked first, so two sends of the same completion wait for each other.
  select * into target from public.tasks where id = p_task for update;
  if target.id is null then
    raise exception 'no_such_task' using errcode = 'P0002';
  end if;
  if not public.is_member(target.space_id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.task_completions
    where task_id = p_task and completed_on >= p_today
  ) then
    raise exception 'already_completed' using errcode = 'P0002';
  end if;

  -- A phone whose clock runs a little ahead is not completing in the future.
  return public.complete_task(p_task, p_today, p_completed_by, least(p_completed_at, now()));
end;
$$;

revoke execute on function public.complete_task_queued(uuid, date, uuid[], timestamptz) from public, anon;
grant execute on function public.complete_task_queued(uuid, date, uuid[], timestamptz) to authenticated;
