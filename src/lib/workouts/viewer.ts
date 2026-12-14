// What the program holds for any day, and for the program as a whole: the
// read-only views next to today's workout. Pure functions over `YYYY-MM-DD`
// strings, so they can be tested without a browser.

import { addDays } from '../taskDue'
import { PROGRAM } from './program'
import {
  PHASE_START_OFFSETS,
  WEEK_SHAPES,
  expectedPhase,
  planWeek,
  weekStart,
  type Phase,
  type SessionKind,
} from './schedule'
import type { WorkoutSettings } from './today'

const PHASES: Phase[] = [1, 2, 3, 4, 5]

export interface PhaseOnDate {
  phase: Phase
  /**
   * The phase comes from the program's calendar, not from the person's own
   * progress: a later day whose phase they have not reached yet, or an earlier
   * day before the current phase began.
   */
  estimated: boolean
}

/**
 * The phase a day falls in. Days from the start of the current phase up to
 * today are in it. A later day is in the phase the calendar expects by then,
 * or the current one if that is further along. A day before the current phase
 * began is in the phase the calendar gives it, at most the current one.
 */
export function phaseOn(settings: WorkoutSettings, date: string, today: string): PhaseOnDate {
  const calendar = expectedPhase(settings.program_start, date)
  let phase: Phase = settings.phase
  if (date < settings.phase_started_on) phase = Math.min(settings.phase, calendar) as Phase
  else if (date > today) phase = Math.max(settings.phase, calendar) as Phase
  return { phase, estimated: phase !== settings.phase }
}

/** True for a day in a week after the current one: its plan can still change. */
export function isLaterWeek(date: string, today: string): boolean {
  return weekStart(date) > weekStart(today)
}

export interface PhaseSpan {
  phase: Phase
  /** First day by the program's calendar. */
  from: string
  /** Last day by the calendar: the day before the next phase, or before the goal date. */
  to: string
  current: boolean
}

/**
 * Each phase's days by the program's calendar, counted from the program
 * start and cut at the goal date. A phase that would start on or after the
 * goal date is left out. The real change of phase follows the person's own
 * progress, so these are the planned dates.
 */
export function phaseCalendar(settings: WorkoutSettings): PhaseSpan[] {
  const spans: PhaseSpan[] = []
  for (const phase of PHASES) {
    const from = addDays(settings.program_start, PHASE_START_OFFSETS[phase])
    if (from >= settings.goal_date) break
    const next = phase < 5 ? addDays(settings.program_start, PHASE_START_OFFSETS[(phase + 1) as Phase]) : settings.goal_date
    const end = next < settings.goal_date ? next : settings.goal_date
    spans.push({ phase, from, to: addDays(end, -1), current: phase === settings.phase })
  }
  return spans
}

/** The sessions a phase uses, in the order a week brings them. */
export function phaseSessions(phase: Phase): SessionKind[] {
  const shape = WEEK_SHAPES[phase]
  const kinds: SessionKind[] = [...shape.strength]
  if (shape.balance > 0 && PROGRAM[phase].D) kinds.push('D')
  return kinds
}

/**
 * A typical week of the phase on the person's own training days, with no
 * climbing and nothing missed: one entry per weekday, Sunday first.
 */
export function typicalWeek(phase: Phase, trainingDays: readonly number[]): (SessionKind | null)[] {
  return planWeek({ date: '2026-01-04', shape: WEEK_SHAPES[phase], trainingDays, climbDates: [] }).days.map(
    (day) => day.session,
  )
}
