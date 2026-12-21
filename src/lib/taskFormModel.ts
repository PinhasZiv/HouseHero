// The quick choices on the first screen of the task form, and when the form
// should open its "more options" part by itself.
//
// Most chores repeat on one of a handful of rhythms. A chip for each turns
// "how often" into one tap; "custom" still reaches every setting the form
// had before (weekly days, any interval, a time-limited window).

import { addDays } from './taskDue'
import type { RecurrenceMode, TaskType } from './taskDue'

export const CADENCE_CHOICES = ['once', 'daily', 'weekly', 'biweekly', 'monthly', 'custom'] as const
export type CadenceChoice = (typeof CADENCE_CHOICES)[number]

const INTERVAL_OF: Record<Exclude<CadenceChoice, 'once' | 'custom'>, number> = {
  daily: 1,
  weekly: 7,
  biweekly: 14,
  monthly: 30,
}

export interface CadenceFields {
  taskType: TaskType
  recurrenceMode: RecurrenceMode
  intervalDays: number
  /** Only read for weekly_days: one fixed day is still "every week". */
  weeklyDays?: number[]
}

/** Which chip a task's schedule reads as. Anything a chip can't say - set
 *  weekdays, an unusual interval, a time window - is "custom". */
export function cadenceOf(fields: CadenceFields): CadenceChoice {
  if (fields.taskType === 'one_time') return 'once'
  if (weeklyDayOf(fields) !== null) return 'weekly'
  if (fields.taskType !== 'recurring' || fields.recurrenceMode !== 'interval') return 'custom'
  const match = (Object.keys(INTERVAL_OF) as (keyof typeof INTERVAL_OF)[]).find(
    (choice) => INTERVAL_OF[choice] === fields.intervalDays,
  )
  return match ?? 'custom'
}

/** The schedule a chip stands for. "custom" keeps what is there, so opening
 *  it never throws away a choice already made. */
export function applyCadence(choice: CadenceChoice, current: CadenceFields): CadenceFields {
  if (choice === 'custom') return current
  if (choice === 'once') return { ...current, taskType: 'one_time' }
  return { taskType: 'recurring', recurrenceMode: 'interval', intervalDays: INTERVAL_OF[choice] }
}

/** The values a brand-new task starts with; anything else on a task being
 *  edited means its "more options" part has something worth seeing. */
export const FORM_DEFAULTS = { points: 10, reminderHour: 9, reminderMinute: 0 } as const

export interface AdvancedSource {
  description: string | null
  end_condition: string
  points: number
  reminder_hour: number
  reminder_minute: number
  assigned_to: string | null
  duration_minutes?: number | null
}

export function hasAdvancedValues(task: AdvancedSource): boolean {
  return (
    Boolean(task.description?.trim()) ||
    task.end_condition !== 'never' ||
    task.points !== FORM_DEFAULTS.points ||
    task.reminder_hour !== FORM_DEFAULTS.reminderHour ||
    task.reminder_minute !== FORM_DEFAULTS.reminderMinute ||
    Boolean(task.assigned_to) ||
    task.duration_minutes != null
  )
}

/** The one fixed weekday (0 = Sunday) of a weekly task, or null when it has
 *  none (any day, an interval, or several weekdays - which stays "custom"). */
export function weeklyDayOf(fields: CadenceFields): number | null {
  if (fields.taskType !== 'recurring' || fields.recurrenceMode !== 'weekly_days') return null
  return fields.weeklyDays?.length === 1 ? fields.weeklyDays[0] : null
}

function weekdayOf(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

/**
 * The due date after a weekly task is pinned to `day`: the nearest such day
 * from today, today included. A due date already on that day and not in the
 * past stays as it is, so re-picking the same day moves nothing.
 */
export function dueForWeekday(today: string, currentDue: string, day: number): string {
  if (currentDue >= today && weekdayOf(currentDue) === day) return currentDue
  return addDays(today, (day - weekdayOf(today) + 7) % 7)
}
