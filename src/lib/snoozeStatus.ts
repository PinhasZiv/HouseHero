import type { DueInfo } from './taskDue'

/**
 * The snooze that is holding this task back right now, if any.
 *
 * Someone who snoozed a late or due task has put it off on purpose, so while
 * the snooze runs the task reads as snoozed - never as late. Once the time
 * passes (or for a task that is not waiting on anyone anyway) it is null and
 * the task shows its ordinary status again.
 */
export function activeSnooze(info: DueInfo, until: string | null | undefined, now: Date = new Date()): string | null {
  if (!until) return null
  if (info.status !== 'late' && info.status !== 'due') return null
  return new Date(until).getTime() > now.getTime() ? until : null
}
