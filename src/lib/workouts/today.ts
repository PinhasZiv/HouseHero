// What one day of the ski-prep program asks for, and the small rules the
// workout screens apply - kept out of the components so they can be tested
// without a browser.

import { addDays } from '../taskDue'
import { EXERCISES, FLEXION, WARM_UP, sessionPlan, type Localized, type Prescription } from './program'
import { WEEK_SHAPES, planWeekWithHistory, weekStart, type DayRecord, type Phase, type SessionKind } from './schedule'

/** A row of workout_settings (0017_workouts.sql). */
export interface WorkoutSettings {
  user_id: string
  enabled: boolean
  program_start: string
  goal_date: string
  phase: Phase
  phase_started_on: string
  jumps_cleared: boolean
  reminder_hour: number | null
  reminder_minute: number
  training_days: number[]
}

export type WorkoutStatus = 'done' | 'partial' | 'skipped'

/** A row of workout_sessions. */
export interface WorkoutSession {
  id: string
  session_on: string
  session_kind: SessionKind
  phase: Phase
  status: WorkoutStatus
  pain: number | null
  new_swelling: boolean | null
  gave_way: boolean | null
  note: string | null
}

/** A row of workout_exercise_logs, without the ids the server fills in. */
export interface ExerciseLog {
  exercise_id: string
  sets_done: number
  load_kg: number | null
  reps_in_reserve: number | null
}

export type WorkoutSection = 'warmUp' | 'flexion' | 'main'

export interface WorkoutItem {
  section: WorkoutSection
  prescription: Prescription
}

export interface DayWorkout {
  date: string
  /** null is a rest day. */
  kind: SessionKind | null
  climbing: boolean
  items: WorkoutItem[]
  note?: Localized
}

/**
 * What this week's log says, for moving a missed session to the next free
 * day. `today` is the person's own today: only days before it can be missed.
 */
export interface LoggedWeek {
  today: string
  records: readonly DayRecord[]
}

/** Where the program stands on `today`: not begun, running, or over. */
export function programState(settings: Pick<WorkoutSettings, 'program_start' | 'goal_date'>, today: string): 'before' | 'active' | 'after' {
  if (today < settings.program_start) return 'before'
  if (today >= settings.goal_date) return 'after'
  return 'active'
}

/**
 * The session for `date`, with every exercise in the order it is done:
 * warm-up, flexion work, then the session's own list. A rest day, or a day
 * outside the program, has no items. `loggedKind` is the kind of a session
 * already logged that day, if there is one. With `history`, a session missed
 * earlier this week moves to the next free day (see trainingDaysAfterMisses).
 */
export function workoutFor(
  settings: WorkoutSettings,
  climbDates: readonly string[],
  date: string,
  loggedKind: SessionKind | null = null,
  history: LoggedWeek | null = null,
): DayWorkout {
  const climbing = climbDates.includes(date)
  if (programState(settings, date) !== 'active') return { date, kind: null, climbing, items: [] }

  // A session already logged for the day keeps its own list: a climb marked
  // afterwards (say, at the wall that evening) changes the plan for the rest
  // of the week, not what was already done.
  const week = planWeekWithHistory(
    {
      date,
      shape: WEEK_SHAPES[settings.phase],
      trainingDays: settings.training_days,
      climbDates,
    },
    // With no log to go by, no day counts as missed.
    history
      ? { today: history.today, programStart: settings.program_start, records: history.records }
      : { today: weekStart(date), programStart: settings.program_start, records: [] },
  )
  const kind = loggedKind ?? week.days.find((day) => day.date === date)?.session ?? null
  const plan = kind ? sessionPlan(settings.phase, kind, settings.jumps_cleared) : null
  if (!kind || !plan) return { date, kind: null, climbing, items: [] }

  const items: WorkoutItem[] = [
    ...WARM_UP.map((prescription) => ({ section: 'warmUp' as const, prescription })),
    ...FLEXION.map((prescription) => ({ section: 'flexion' as const, prescription })),
    ...plan.main.map((prescription) => ({ section: 'main' as const, prescription })),
  ]
  return { date, kind, climbing, items, note: plan.note }
}

/** The next day after `today`, within two weeks, that has a session. */
export function nextWorkout(
  settings: WorkoutSettings,
  climbDates: readonly string[],
  today: string,
  records: readonly DayRecord[] | null = null,
): DayWorkout | null {
  const history = records ? { today, records } : null
  for (let i = 1; i <= 14; i += 1) {
    const day = workoutFor(settings, climbDates, addDays(today, i), null, history)
    if (day.kind) return day
  }
  return null
}

/** How many sets a dose asks for: "3 × 10" is 3; a time or a count is 1. */
export function setsOf(dose: Localized): number {
  const match = /^(\d+)\s*×/.exec(dose.en.trim())
  return match ? Number(match[1]) : 1
}

/**
 * What finishing a session records. Everything ticked is a full session;
 * anything less is partial. Ticking nothing is not a finish - that is a skip.
 */
export function finishStatus(ticked: number, total: number): Exclude<WorkoutStatus, 'skipped'> | null {
  if (ticked <= 0 || total <= 0) return null
  return ticked >= total ? 'done' : 'partial'
}

/** The log rows for the ticked exercises: all of each one's sets. */
export function logsFor(items: readonly WorkoutItem[], ticked: ReadonlySet<string>): ExerciseLog[] {
  return items
    .filter((item) => ticked.has(item.prescription.exercise))
    .map((item) => ({
      exercise_id: item.prescription.exercise,
      sets_done: setsOf(item.prescription.dose),
      load_kg: null,
      reps_in_reserve: null,
    }))
}

/** Whether any of the day's exercises has a stand-in for a day away from the gym. */
export function hasAtHomeOption(items: readonly WorkoutItem[]): boolean {
  return items.some((item) => EXERCISES[item.prescription.exercise].atHome !== undefined)
}

/** A settings form's reminder field ("07:30", or "" for none) from the stored hour and minute. */
export function reminderField(hour: number | null, minute: number): string {
  if (hour === null) return ''
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

/** The stored hour and minute from a reminder field; an empty field is no reminder. */
export function parseReminderField(value: string): { reminder_hour: number | null; reminder_minute: number } {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim())
  if (!match) return { reminder_hour: null, reminder_minute: 0 }
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (hour > 23 || minute > 59) return { reminder_hour: null, reminder_minute: 0 }
  return { reminder_hour: hour, reminder_minute: minute }
}

export type SettingsProblem = 'goalMissing' | 'goalBeforeStart' | 'noDays' | null

/** Why a settings form cannot be saved yet, or null when it can. */
export function settingsProblem(input: { program_start: string; goal_date: string; training_days: readonly number[] }): SettingsProblem {
  if (!input.goal_date) return 'goalMissing'
  if (!input.program_start || input.goal_date <= input.program_start) return 'goalBeforeStart'
  if (input.training_days.length === 0) return 'noDays'
  return null
}

/** A link the video column accepts (see workout_video_links in 0017). */
export function isVideoUrl(value: string): boolean {
  const text = value.trim()
  if (!text.startsWith('https://') || text.length > 1000) return false
  try {
    return new URL(text).protocol === 'https:'
  } catch {
    return false
  }
}
