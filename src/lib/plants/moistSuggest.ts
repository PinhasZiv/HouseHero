import { daysBetween } from './due'

/** How many waterings in a row had to wait for "still moist" before the
 *  app suggests watering less often. */
export const MOIST_STREAK = 3

export interface CycleWatering {
  watered_on: string
  /** When it was due once the last check had moved it - not used here. */
  prev_next_due_date: string
}

export interface MoistCheck {
  checked_on: string
  /** When the plant was due before this check moved it. */
  prev_next_due_date: string
}

/**
 * The period a plant seems to want, from its last waterings: when each of the
 * last three waited for at least one "still moist", it is the usual gap
 * between those waterings. Null when the soil hasn't said so three times in a
 * row, or when that gap is no longer than the period it already has - so once
 * the period is changed, the suggestion goes away.
 */
export function suggestPeriodFromChecks(periodDays: number, waterings: CycleWatering[], checks: MoistCheck[]): number | null {
  const sorted = [...waterings].sort((a, b) => a.watered_on.localeCompare(b.watered_on))
  if (sorted.length < MOIST_STREAK) return null
  const gaps: number[] = []
  for (let i = sorted.length - MOIST_STREAK; i < sorted.length; i++) {
    const after = i > 0 ? sorted[i - 1].watered_on : ''
    const until = sorted[i].watered_on
    if (!checks.some((check) => check.checked_on > after && check.checked_on <= until)) return null
    if (after) gaps.push(daysBetween(after, until))
  }
  if (gaps.length < MOIST_STREAK - 1) return null
  gaps.sort((a, b) => a - b)
  const mid = Math.floor(gaps.length / 2)
  const usual = Math.round(gaps.length % 2 ? gaps[mid] : (gaps[mid - 1] + gaps[mid]) / 2)
  return usual > periodDays ? Math.min(365, usual) : null
}
