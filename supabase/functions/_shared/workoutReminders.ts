// When the personal workout tab sends a reminder, and what it says.
//
// Up to three reminders on a day with a session planned:
//   - 'fixed' at 09:15, every training day;
//   - 'start' at the time the person picked in the tab's settings, if any.
//     When that time is within an hour of 09:15, the fixed one is left out so
//     the two don't arrive back to back;
//   - 'evening' at 20:00, only if nothing is logged for the day yet (done,
//     partial or skipped all count), and only when their own time, if they
//     picked one, is early enough to leave the evening one room to mean
//     something.
// Once anything is logged for the day, nothing more goes out. A rest day or a
// day outside the program gets nothing. A session missed earlier in the week
// moves to the next free day, the same way the screen shows it. Pure
// functions over `YYYY-MM-DD` strings, shared by the send-reminders Edge
// Function and the app's unit tests.

import type { Language } from './messages.ts'
import { WEEK_SHAPES, planWeekWithHistory, type DayRecord, type Phase, type SessionKind } from './workoutSchedule.ts'

export type WorkoutReminderSlot = 'fixed' | 'start' | 'evening'

/** 09:15 on the person's own clock. */
export const FIXED_MINUTES = 9 * 60 + 15
/** The fixed reminder is left out when their own time is closer to it than this. */
export const FIXED_GAP_MINUTES = 60
/** 20:00 on the person's own clock. */
export const EVENING_MINUTES = 20 * 60
/** The evening reminder is skipped when their own time is less than this before it. */
export const EVENING_GAP_MINUTES = 2 * 60

export interface WorkoutReminderSettings {
  enabled: boolean
  program_start: string
  goal_date: string
  phase: number
  reminder_hour: number | null
  reminder_minute: number
  training_days: readonly number[]
}

export interface WorkoutReminderInput {
  settings: WorkoutReminderSettings
  /** Their climbing days around `localDate` (the whole week is enough). */
  climbDates: readonly string[]
  /** A session is already logged for `localDate`, in any status. */
  logged: boolean
  /** What was logged on the days of this week before `localDate`. */
  records: readonly DayRecord[]
  localDate: string
  /** Minutes since midnight on their own clock. */
  localMinutes: number
  /** How long after a slot's time it may still go out (cron jitter). */
  windowMinutes: number
}

export interface WorkoutReminder {
  slot: WorkoutReminderSlot
  session: SessionKind
}

function inWindow(localMinutes: number, at: number, windowMinutes: number): boolean {
  const since = localMinutes - at
  return since >= 0 && since < windowMinutes
}

function isPhase(value: number): value is Phase {
  return value === 1 || value === 2 || value === 3 || value === 4 || value === 5
}

/**
 * The session planned for the day, or null for a rest day or a day outside
 * the program. `records` is what was logged earlier this week, so a missed
 * session moves to the next free day just as it does on the screen.
 */
export function plannedSession(
  settings: WorkoutReminderSettings,
  climbDates: readonly string[],
  localDate: string,
  records: readonly DayRecord[] = [],
): SessionKind | null {
  if (!settings.enabled) return null
  if (localDate < settings.program_start || localDate >= settings.goal_date) return null
  if (!isPhase(settings.phase)) return null
  const week = planWeekWithHistory(
    {
      date: localDate,
      shape: WEEK_SHAPES[settings.phase],
      trainingDays: settings.training_days,
      climbDates,
    },
    { today: localDate, programStart: settings.program_start, records },
  )
  return week.days.find((day) => day.date === localDate)?.session ?? null
}

/** Which reminder, if any, is due for this person right now. One at most per run. */
export function workoutReminderDue(input: WorkoutReminderInput): WorkoutReminder | null {
  const { settings } = input
  if (input.logged) return null
  const session = plannedSession(settings, input.climbDates, input.localDate, input.records)
  if (!session) return null

  const start = settings.reminder_hour === null ? null : settings.reminder_hour * 60 + settings.reminder_minute
  if (start !== null && inWindow(input.localMinutes, start, input.windowMinutes)) return { slot: 'start', session }
  const fixedClash = start !== null && Math.abs(start - FIXED_MINUTES) < FIXED_GAP_MINUTES
  if (!fixedClash && inWindow(input.localMinutes, FIXED_MINUTES, input.windowMinutes)) return { slot: 'fixed', session }
  const eveningRoom = start === null || start <= EVENING_MINUTES - EVENING_GAP_MINUTES
  if (eveningRoom && inWindow(input.localMinutes, EVENING_MINUTES, input.windowMinutes)) {
    return { slot: 'evening', session }
  }
  return null
}

const KIND_NAMES: Record<Language, Record<SessionKind, string>> = {
  he: { A: 'אימון כוח A', B: 'אימון כוח B', C: 'אימון כוח C', D: 'איזון וגמישות' },
  en: { A: 'Strength A', B: 'Strength B', C: 'Strength C', D: 'Balance and mobility' },
}

/** The two lines of a workout reminder. */
export function composeWorkoutReminder(reminder: WorkoutReminder, language: Language): { title: string; body: string } {
  const kind = KIND_NAMES[language][reminder.session]
  if (reminder.slot === 'start' || reminder.slot === 'fixed') {
    return language === 'he'
      ? { title: `האימון של היום: ${kind}`, body: 'כחצי שעה. לחיצה פותחת את רשימת התרגילים.' }
      : { title: `Today's session: ${kind}`, body: 'About half an hour. Tap to open the exercise list.' }
  }
  return language === 'he'
    ? { title: 'האימון של היום עוד לא סומן', body: `${kind}. אם עשית אותו או דילגת, אפשר לסמן את זה עכשיו.` }
    : { title: "Today's session isn't marked yet", body: `${kind}. If you did it or skipped it, you can mark it now.` }
}
