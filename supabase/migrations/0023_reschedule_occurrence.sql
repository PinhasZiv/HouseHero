-- Moves one occurrence of a task to another day, from the weekly board.
--
-- Only due_date changes. The rhythm is untouched: once that occurrence is
-- done, the next one is worked out from the completion as always (interval
-- or weekdays), so moving Tuesday's laundry to Thursday moves only this
-- week's. Nothing else on the task - points, reminder time, who it is for,
-- end condition, counts - is written.
--
-- Rules: the caller is a member of the task's space; the task is still open
-- and not time-limited (a window has its own start and end); the new day is
-- not in the past (p_today is the caller's own date, held within a day of
-- the server's so it can't be used to slip past that), not more than a year
-- out, and not after a task's own end date.

create or replace function public.reschedule_occurrence(p_task uuid, p_due date, p_today date)
returns public.tasks language plpgsql security definer set search_path = public as $$
declare
  target public.tasks;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;

  select * into target from public.tasks where id = p_task for update;
  if target.id is null then
    raise exception 'no_such_task' using errcode = 'P0002';
  end if;
  if not public.is_member(target.space_id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  if target.is_done or target.task_type = 'time_limited' then
    raise exception 'not_movable' using errcode = 'P0002';
  end if;
  if p_today < current_date - 1 or p_today > current_date + 1 then
    raise exception 'bad_today' using errcode = '22007';
  end if;
  if p_due < p_today then
    raise exception 'past_date' using errcode = '22007';
  end if;
  if p_due > p_today + 365 then
    raise exception 'too_far' using errcode = '22007';
  end if;
  if target.end_condition = 'on_date' and target.end_date is not null and p_due > target.end_date then
    raise exception 'after_end' using errcode = '22007';
  end if;

  update public.tasks set due_date = p_due where id = p_task returning * into target;
  return target;
end;
$$;

revoke execute on function public.reschedule_occurrence(uuid, date, date) from public, anon;
grant execute on function public.reschedule_occurrence(uuid, date, date) to authenticated;
