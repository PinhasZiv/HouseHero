// Which workout falls on which day, for the personal workout tab.
//
// Shared by the app (to show today's workout) and, later, by the reminder
// Edge Function (to know whether today is a training day at all), so the
// screen and the notification cannot disagree. Pure functions over
// `YYYY-MM-DD` strings, like taskDue.ts.
//
// The weekly rules come from the ski-prep plan:
//   - strength sessions A, B, C and up to two balance/mobility sessions D;
//   - never two leg-strength sessions on consecutive days;
//   - an evening at the climbing wall turns that day's workout into D, and
//     the strength session moves to the next day it fits;
//   - only the person's own training days are used.
// With the default Sunday-Thursday week this gives A D B D C.

import { addDays, dayOfWeek, daysBetween } from './taskDue.ts'

export type SessionKind = 'A' | 'B' | 'C' | 'D'
export type StrengthKind = Exclude<SessionKind, 'D'>
export type Phase = 1 | 2 | 3 | 4 | 5

export interface WeekShape {
  /** Strength sessions to place this week, in order. */
  strength: StrengthKind[]
  /** How many balance/mobility sessions to place on the remaining days. */
  balance: number
}

/** The week each phase asks for. Phase 5 is the taper: two light sessions. */
export const WEEK_SHAPES: Record<Phase, WeekShape> = {
  1: { strength: ['A', 'B', 'C'], balance: 2 },
  2: { strength: ['A', 'B', 'C'], balance: 2 },
  3: { strength: ['A', 'B', 'C'], balance: 2 },
  4: { strength: ['A', 'B', 'C'], balance: 2 },
  5: { strength: ['A', 'B'], balance: 0 },
}

export interface WeekPlanInput {
  /** Any day of the week; the week runs Sunday to Saturday. */
  date: string
  shape: WeekShape
  /** 0 = Sunday ... 6 = Saturday. */
  trainingDays: readonly number[]
  /** Days with a climbing session that evening. */
  climbDates: readonly string[]
}

export interface PlannedDay {
  date: string
  /** null is a rest day. */
  session: SessionKind | null
  climbing: boolean
}

export interface WeekPlan {
  days: PlannedDay[]
  /** Strength sessions that found no day this week. */
  unplaced: StrengthKind[]
}

/** The Sunday that starts the week holding `date`. */
export function weekStart(date: string): string {
  return addDays(date, -dayOfWeek(date))
}

/**
 * Lays out one week. Walks Sunday to Saturday and gives each training day the
 * next strength session if it can take one (no climb that evening, and the
 * day before was not strength); otherwise a balance session while any are
 * left. A climbing day gets a balance session even beyond the weekly count,
 * because the plan turns that day's workout into balance rather than dropping
 * it - except in a week with no balance sessions at all (the taper), where it
 * rests. Non-training days rest. Each week is planned on its own, so a
 * Saturday strength session does not block the Sunday after it.
 */
export function planWeek(input: WeekPlanInput): WeekPlan {
  const start = weekStart(input.date)
  const trainingDays = new Set(input.trainingDays)
  const climbs = new Set(input.climbDates)
  const strength = [...input.shape.strength]
  let balance = input.shape.balance
  const days: PlannedDay[] = []

  for (let i = 0; i < 7; i += 1) {
    const date = addDays(start, i)
    const climbing = climbs.has(date)
    const previous = days[i - 1]?.session ?? null
    let session: SessionKind | null = null

    if (trainingDays.has(i)) {
      const strengthFits = !climbing && (previous === null || previous === 'D')
      if (strengthFits && strength.length > 0) {
        session = strength.shift() ?? null
      } else if (climbing && input.shape.balance > 0) {
        session = 'D'
        balance = Math.max(0, balance - 1)
      } else if (balance > 0) {
        session = 'D'
        balance -= 1
      }
    }

    days.push({ date, session, climbing })
  }

  return { days, unplaced: strength }
}

/** The session planned for one day. */
export function sessionOn(input: WeekPlanInput): SessionKind | null {
  return planWeek(input).days.find((day) => day.date === input.date)?.session ?? null
}

// ---------------------------------------------------------------------------
// The check-in after a workout.

export interface CheckIn {
  /** 0-10. */
  pain: number
  newSwelling: boolean
  gaveWay: boolean
}

export type CheckInVerdict = 'ok' | 'stop'

/**
 * The plan's warning signs. Mild pain up to 3 out of 10 is accepted; the knee
 * giving way, new swelling or pain above 3 means stop and see the physio or
 * orthopedist before going on. The app only says so - it decides nothing.
 */
export function assessCheckIn(checkIn: CheckIn): CheckInVerdict {
  if (checkIn.gaveWay || checkIn.newSwelling || checkIn.pain > 3) return 'stop'
  return 'ok'
}

/** The "+2" rule: two or more good reps left on the last set means more weight next time. */
export function shouldAddLoad(repsInReserve: number | null): boolean {
  return repsInReserve !== null && repsInReserve >= 2
}

// ---------------------------------------------------------------------------
// The calendar of phases. Phases move forward only when the person confirms
// the gate; these dates are only what the plan expects, for comparison.

/** Days after the program start that each phase is expected to begin. */
export const PHASE_START_OFFSETS: Record<Phase, number> = {
  1: 0,
  2: 7,
  3: 35,
  4: 56,
  5: 70,
}

/** Days after the program start by which phase 4 should have begun. Past it,
 *  the plan says to talk to the doctor before flying. */
export const LATE_CHECK_OFFSET = 64

export function expectedPhase(programStart: string, today: string): Phase {
  const elapsed = daysBetween(programStart, today)
  let phase: Phase = 1
  for (const candidate of [1, 2, 3, 4, 5] as Phase[]) {
    if (elapsed >= PHASE_START_OFFSETS[candidate]) phase = candidate
  }
  return phase
}

/** True once the late-check day has come and phase 4 has not started. */
export function shouldTalkToDoctor(programStart: string, today: string, phase: Phase): boolean {
  return daysBetween(programStart, today) >= LATE_CHECK_OFFSET && phase < 4
}

/** Days left until the goal (the flight); 0 on the day and after. */
export function daysToGoal(today: string, goalDate: string): number {
  return Math.max(0, daysBetween(today, goalDate))
}
