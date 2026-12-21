// The weekly board: for each of the next seven days, the tasks that will
// ask for attention that day - worked out with the same rules Today uses
// (classify and planCompletion in taskDue), assuming each occurrence is done
// on the day it comes up. Nothing here reaches the server.

import { addDays, classify, planCompletion, todayIn, type DueTask } from './taskDue'

export const BOARD_DAYS = 7

/** Minutes a day can hold per person before the board calls it heavy. */
export const DAY_CAP_MINUTES = 60

export interface Occurrence {
  date: string
  /** The task's current occurrence - the only one that can be moved, since
   *  moving changes due_date and the rest follow from it. */
  movable: boolean
  /** How many times it will have been done before this one. */
  turn: number
}

type BoardTask = DueTask & { starts_at: string | null }

/**
 * The days in [from, from + days) on which a task would be on Today.
 * Late on `from` counts as `from`. A recurring task is advanced as if done
 * on each day it comes up, so its end condition is respected; a time-limited
 * task shows on the day its window opens (or today, while it is open).
 */
export function occurrencesInRange(task: BoardTask, from: string, days: number, timezone: string, now: Date = new Date()): Occurrence[] {
  const last = addDays(from, days - 1)

  if (task.task_type === 'time_limited') {
    const status = classify(task, from, now).status
    if (status === 'active') return [{ date: from, movable: false, turn: 0 }]
    if (status !== 'scheduled' || !task.starts_at) return []
    const day = todayIn(timezone, new Date(task.starts_at))
    return day >= from && day <= last ? [{ date: day, movable: false, turn: 0 }] : []
  }

  const result: Occurrence[] = []
  let current: DueTask = task
  for (let i = 0; i < days; i++) {
    const day = addDays(from, i)
    if (current.is_done) break
    const status = classify(current, day, now).status
    if (status !== 'due' && status !== 'late') continue
    result.push({ date: day, movable: result.length === 0, turn: result.length })
    const outcome = planCompletion(current, day)
    if (outcome.finished || !outcome.nextDueDate) break
    current = {
      ...current,
      due_date: outcome.nextDueDate,
      occurrences_completed: outcome.occurrencesCompleted,
      last_completed_date: day,
      last_skipped_date: null,
    }
  }
  return result
}

export interface BoardItem<T> {
  task: T
  movable: boolean
  turn: number
}

export interface BoardDay<T> {
  date: string
  items: BoardItem<T>[]
  minutes: number
}

/** The seven columns, each with its tasks in the order given and its load. */
export function buildWeek<T extends BoardTask>(
  tasks: T[],
  from: string,
  timezone: string,
  minutesOf: (task: T) => number,
  now: Date = new Date(),
  /** Leaves out some repeats - another person's turn, say. */
  include: (task: T, turn: number) => boolean = () => true,
): BoardDay<T>[] {
  const days: BoardDay<T>[] = Array.from({ length: BOARD_DAYS }, (_, i) => ({ date: addDays(from, i), items: [], minutes: 0 }))
  for (const task of tasks) {
    for (const occurrence of occurrencesInRange(task, from, BOARD_DAYS, timezone, now)) {
      const day = days.find((d) => d.date === occurrence.date)
      if (!day || !include(task, occurrence.turn)) continue
      day.items.push({ task, movable: occurrence.movable, turn: occurrence.turn })
      day.minutes += minutesOf(task)
    }
  }
  return days
}

/** Whether a day holds more than the people sharing it can do. */
export function isHeavy(minutes: number, people: number): boolean {
  return minutes > DAY_CAP_MINUTES * Math.max(people, 1)
}
