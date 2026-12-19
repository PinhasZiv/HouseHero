// About how long a task takes (0022_task_room_duration.sql), in minutes.
// Today can use it for "I have a few minutes", and it suggests the points.
//
// The same migration added a `room` column. Rooms were taken out of the app
// on 2026-12-19 at the user's ask; the column stays, unused and empty, until
// they decide whether to drop it.

/** The choices the form offers. Anything else is still allowed (1-480). */
export const DURATION_PRESETS = [5, 15, 30, 60] as const

/** Points that fit a duration: a few minutes earn a little, an hour earns
 *  a lot. Only a starting value - the form keeps whatever the person types. */
export function pointsForDuration(minutes: number): number {
  if (minutes <= 5) return 5
  if (minutes <= 15) return 10
  if (minutes <= 30) return 20
  if (minutes <= 60) return 40
  return 60
}
