// "What's next" on Today, and "I have X minutes".
//
// Both rank what is open by one urgency score (plan S5):
//
//   score = 3 * daysLate / max(interval, 1)   - late, relative to how often
//         + 1   if it is assigned to me         it comes round
//         + 0.5 if its reminder time has passed today
//         - 0.01 * minutes                     - a little lighter wins a tie
//
// A one-time task counts as weekly. Ties fall back to the schedule order the
// lists already use.

import { compareBySchedule } from './taskDue'
import type { Task } from './types'

/** Minutes assumed for a task with no estimate. */
export const DEFAULT_MINUTES = 15

/** The choices Today offers for "I have X minutes". */
export const MINUTE_BUDGETS = [5, 15, 30] as const

export function minutesOf(task: Pick<Task, 'duration_minutes'>): number {
  return task.duration_minutes ?? DEFAULT_MINUTES
}

export interface UrgencyInput {
  daysLate: number
  /** Days between repeats; null for a one-time or time-limited task. */
  intervalDays: number | null
  assignedToMe: boolean
  reminderPassed: boolean
  minutes: number
}

export function urgencyScore(input: UrgencyInput): number {
  const interval = Math.max(input.intervalDays ?? 7, 1)
  return (
    (3 * Math.max(input.daysLate, 0)) / interval +
    (input.assignedToMe ? 1 : 0) +
    (input.reminderPassed ? 0.5 : 0) -
    0.01 * input.minutes
  )
}

/** Where a candidate stands today: in a time window open right now, late, due
 *  today, or coming up in the next couple of days (done now, it counts as
 *  early). The same order as the groups on Today, so what is called "next"
 *  is never below something the screen itself puts first. */
export type Tier = 'now' | 'late' | 'today' | 'soon'
const TIER_ORDER: Record<Tier, number> = { now: 0, late: 1, today: 2, soon: 3 }

export interface Candidate {
  task: Task
  tier: Tier
  score: number
}

/** Highest score first; ties by schedule. */
export function byUrgency(a: Candidate, b: Candidate): number {
  return b.score - a.score || compareBySchedule(a.task, b.task)
}

/** By tier, then by urgency inside it. */
function byTier(a: Candidate, b: Candidate): number {
  return TIER_ORDER[a.tier] - TIER_ORDER[b.tier] || byUrgency(a, b)
}

/** The one thing to do next: the most urgent of the first group on Today. */
export function pickNext(candidates: Candidate[]): Candidate | null {
  const now = candidates.filter((c) => c.tier !== 'soon').sort(byTier)
  return now[0] ?? null
}

/**
 * What fits in a few free minutes, greedily: open windows and late first, then today's, then
 * the next days', each by urgency - a task goes in only if it still fits in
 * what is left. Never more than the budget.
 */
export function pickForMinutes(candidates: Candidate[], budget: number): Candidate[] {
  const ordered = [...candidates].sort(byTier)
  const picked: Candidate[] = []
  let left = budget
  for (const candidate of ordered) {
    const minutes = minutesOf(candidate.task)
    if (minutes <= left) {
      picked.push(candidate)
      left -= minutes
    }
  }
  return picked
}

/** Total minutes of a pick. */
export function totalMinutes(picked: Candidate[]): number {
  return picked.reduce((sum, c) => sum + minutesOf(c.task), 0)
}
