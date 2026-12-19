-- Where a task happens and about how long it takes.
--
-- Both are optional and nothing reads them on the server yet: the room gives
-- each card its colour and lets the task list be grouped and filtered; the
-- minutes let Today offer "I have 15 minutes" and, later, let the weekly
-- planner spread the load. Existing tasks keep null in both until someone
-- picks a value - this migration changes no row.

alter table public.tasks add column if not exists room text;
alter table public.tasks add column if not exists duration_minutes smallint;

alter table public.tasks drop constraint if exists tasks_room_check;
alter table public.tasks add constraint tasks_room_check
  check (room is null or room in ('kitchen', 'bathroom', 'living', 'bedroom', 'laundry', 'outside', 'general'));

alter table public.tasks drop constraint if exists tasks_duration_minutes_check;
alter table public.tasks add constraint tasks_duration_minutes_check
  check (duration_minutes is null or duration_minutes between 1 and 480);
