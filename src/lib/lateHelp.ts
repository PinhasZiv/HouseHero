/** After this many days late, a reminder alone stops helping: the card
 *  offers a way out instead (tomorrow, skip this time, change how often). */
export const STALE_LATE_DAYS = 3

/** Whether a task's card should offer the way out. Only a task that is still
 *  late right now - not snoozed, paused or already handled today. */
export function needsLateHelp(info: { status: string; daysLate: number }, snoozed: boolean): boolean {
  return info.status === 'late' && info.daysLate >= STALE_LATE_DAYS && !snoozed
}
