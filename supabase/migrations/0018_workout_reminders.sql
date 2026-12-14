-- Reminders for the personal workout tab (send-reminders). One row per
-- person, day and slot ('fixed' at 09:15 on every training day, 'start' at
-- the time they picked, 'evening' at 20:00 if nothing is logged yet) is the
-- whole duplicate guard: two overlapping
-- cron runs both try to insert it, and only the one that succeeds sends -
-- the same claim-by-insert pattern as notification_log.

create table if not exists public.workout_reminder_log (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  -- The person's own local date the reminder was for.
  local_date date not null,
  slot       text not null check (slot in ('fixed', 'start', 'evening')),
  sent_at    timestamptz not null default now(),
  primary key (user_id, local_date, slot)
);

-- No policy: only the service role (the Edge Function) ever touches it.
alter table public.workout_reminder_log enable row level security;
revoke all on public.workout_reminder_log from anon, authenticated;
