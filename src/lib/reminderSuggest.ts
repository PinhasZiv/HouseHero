// A reminder time that learns (plan S7): when the last six completions of a
// task were marked at a time of day well away from its reminder, suggest
// moving the reminder to a little before that time.

/** How many recent completions it takes to say anything. */
export const MIN_COMPLETIONS = 6
/** How far the usual time must be from the reminder before it is worth a word. */
export const THRESHOLD_MINUTES = 180
/** The suggestion lands this much before the usual time, on a half hour. */
export const LEAD_MINUTES = 30

export interface TimeOfDay {
  hour: number
  minute: number
}

export interface ReminderSuggestion {
  /** Around when it is usually marked done. */
  usual: TimeOfDay
  /** The reminder time to offer. */
  suggested: TimeOfDay
}

function minutesInZone(iso: string, timezone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: timezone }).formatToParts(new Date(iso))
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0)
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? 0)
  return hour * 60 + minute
}

const toTime = (minutes: number): TimeOfDay => {
  const wrapped = ((Math.round(minutes) % 1440) + 1440) % 1440
  return { hour: Math.floor(wrapped / 60), minute: wrapped % 60 }
}

/**
 * `loggedAt` is when each completion was marked, newest first or in any
 * order; only the latest six count. Times are read in the person's zone, so
 * a change of clocks moves nothing. Late at night and just after midnight
 * count as close together: each time is taken as the nearest way round the
 * clock from the current reminder.
 */
export function suggestReminderTime(loggedAt: string[], timezone: string, current: TimeOfDay): ReminderSuggestion | null {
  if (loggedAt.length < MIN_COMPLETIONS) return null
  const latest = [...loggedAt].sort((a, b) => b.localeCompare(a)).slice(0, MIN_COMPLETIONS)
  const reminder = current.hour * 60 + current.minute
  // Signed distance from the reminder, -720..719 minutes.
  const offsets = latest
    .map((iso) => ((minutesInZone(iso, timezone) - reminder + 720 + 1440) % 1440) - 720)
    .sort((a, b) => a - b)
  const middle = offsets.length / 2
  const median = offsets.length % 2 === 0 ? (offsets[middle - 1] + offsets[middle]) / 2 : offsets[Math.floor(middle)]
  if (Math.abs(median) <= THRESHOLD_MINUTES) return null
  const usual = reminder + median
  const suggested = Math.round((usual - LEAD_MINUTES) / 30) * 30
  return { usual: toTime(Math.round(usual / 30) * 30), suggested: toTime(suggested) }
}
