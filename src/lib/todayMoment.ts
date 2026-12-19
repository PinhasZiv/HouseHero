// The small human touches on the Today screen: a greeting that fits the
// hour, and the one moment a day worth marking - the last task of the day
// taken care of.

export type DayPhase = 'morning' | 'noon' | 'evening' | 'night'

/** 05:00-11:59 morning, 12:00-16:59 afternoon, 17:00-20:59 evening, the
 *  rest night - by the clock of whoever is looking. */
export function dayPhase(hour: number): DayPhase {
  if (hour >= 5 && hour < 12) return 'morning'
  if (hour >= 12 && hour < 17) return 'noon'
  if (hour >= 17 && hour < 21) return 'evening'
  return 'night'
}

export const DAY_CLOSED_KEY = 'househero.dayClosed'

/**
 * Whether finishing just now closed the day: something was waiting a moment
 * ago, nothing is now, something actually got handled, and today has not
 * been celebrated already (a reload, or undo-and-redo, does not replay it).
 */
export function shouldCelebrateDay(input: {
  waitingBefore: number
  waitingNow: number
  handledToday: number
  today: string
  lastCelebrated: string | null
}): boolean {
  return (
    input.waitingBefore > 0 &&
    input.waitingNow === 0 &&
    input.handledToday > 0 &&
    input.lastCelebrated !== input.today
  )
}
