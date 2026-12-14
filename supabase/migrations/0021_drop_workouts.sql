-- Ski training moved out of HouseHero into its own app, SkiHero, on its own
-- Supabase project. Its data was copied there and checked row for row, its
-- reminders are sent from there, and a final backup of what was left here was
-- taken before this ran. This removes the seven tables that 0017_workouts.sql
-- and 0018_workout_reminders.sql created. Nothing else in HouseHero refers to
-- them: no view, function, trigger or cron job.
--
-- Run only after the send-reminders Edge Function has been redeployed without
-- the workout code, so a reminder run never reads a table that is gone.
--
-- Safe to re-run.

drop table if exists
  public.workout_exercise_logs,
  public.workout_sessions,
  public.workout_climbs,
  public.workout_measurements,
  public.workout_video_links,
  public.workout_reminder_log,
  public.workout_settings
  cascade;
