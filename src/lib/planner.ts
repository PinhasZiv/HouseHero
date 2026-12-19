// Spreading the load (plan S1, S2). Pure: it only proposes; nothing moves
// until the person confirms, and then only through reschedule_occurrence.

import { addDays } from './taskDue'
import { buildWeek, BOARD_DAYS, occurrencesInRange } from './weekBoard'

type PlanTask = Parameters<typeof buildWeek>[0][number] & {
  id: string
  title: string
  points: number
}

export interface Move {
  taskId: string
  from: string
  to: string
}

/** How far an every-X-days task may move: a quarter of its interval, so the
 *  rhythm still reads the same (every 8 days moves at most 2). */
export function moveRange(intervalDays: number): number {
  return Math.floor(intervalDays / 4)
}

function canMove(task: PlanTask, today: string): boolean {
  return (
    !task.is_done &&
    task.task_type === 'recurring' &&
    task.recurrence_mode === 'interval' &&
    (task.interval_days ?? 0) >= 3 &&
    moveRange(task.interval_days ?? 0) > 0 &&
    // A late task is never pushed further away.
    task.due_date >= today &&
    task.last_completed_date !== today &&
    task.last_skipped_date !== today
  )
}

/**
 * Moves that bring each day over the cap down, while there is a way to: a
 * day's movable every-X-days tasks (X >= 3, never late, never set weekdays)
 * go, fewest points and widest room first, to the lightest day within
 * floor(X/4) of where they are - only when the week then has less time over
 * the cap and no more heavy days than before. Each task moves at most once; the board is worked out
 * again after every move, so later repeats follow.
 */
export function rebalance<T extends PlanTask>(
  tasks: T[],
  today: string,
  timezone: string,
  capMinutes: number,
  minutesOf: (task: T) => number,
  now: Date = new Date(),
): Move[] {
  const current = new Map(tasks.map((task) => [task.id, task]))
  const moved = new Set<string>()
  const moves: Move[] = []
  const last = addDays(today, BOARD_DAYS - 1)
  const board = () => buildWeek([...current.values()], today, timezone, minutesOf, now)

  const score = (week: ReturnType<typeof board>) => ({
    heavy: week.filter((day) => day.minutes > capMinutes).length,
    over: week.reduce((sum, day) => sum + Math.max(0, day.minutes - capMinutes), 0),
  })

  for (let guard = 0; guard < tasks.length; guard++) {
    const week = board()
    const before = score(week)
    if (before.over === 0) break
    const heavy = week.filter((day) => day.minutes > capMinutes).sort((a, b) => b.minutes - a.minutes)
    let step: { task: T; to: string } | null = null

    for (const day of heavy) {
      const candidates = day.items
        .filter((item) => item.movable && !moved.has(item.task.id) && canMove(item.task, today) && item.task.due_date === day.date)
        .map((item) => item.task)
        .sort((a, b) => a.points - b.points || moveRange(b.interval_days ?? 0) - moveRange(a.interval_days ?? 0) || a.title.localeCompare(b.title))
      for (const task of candidates) {
        const range = moveRange(task.interval_days ?? 0)
        let best: { to: string; over: number; distance: number } | null = null
        for (let offset = -range; offset <= range; offset++) {
          const to = addDays(day.date, offset)
          if (offset === 0 || to < today || to > last) continue
          // Try it: the board again with this one moved, later repeats too.
          current.set(task.id, { ...task, due_date: to })
          const after = score(board())
          current.set(task.id, task)
          // Only a move that leaves less over the cap, and no more heavy days.
          if (after.over >= before.over || after.heavy > before.heavy) continue
          if (!best || after.over < best.over || (after.over === best.over && Math.abs(offset) < best.distance)) {
            best = { to, over: after.over, distance: Math.abs(offset) }
          }
        }
        if (best) {
          step = { task, to: best.to }
          break
        }
      }
      if (step) break
    }

    if (!step) break
    moves.push({ taskId: step.task.id, from: step.task.due_date, to: step.to })
    moved.add(step.task.id)
    current.set(step.task.id, { ...step.task, due_date: step.to })
  }
  return moves
}

/**
 * The first date for a new every-X-days task: the day in
 * [today, today + min(X, 7) - 1] whose repeats over the next `horizon`
 * days land on the least time already planned; the nearest on a tie.
 * Only a suggestion the form offers.
 */
export function suggestFirstDue<T extends PlanTask>(
  intervalDays: number,
  others: T[],
  today: string,
  timezone: string,
  minutesOf: (task: T) => number,
  horizon = 28,
  now: Date = new Date(),
): string {
  const loads = new Map<string, number>()
  for (const task of others) {
    for (const occurrence of occurrencesInRange(task, today, horizon, timezone, now)) {
      loads.set(occurrence.date, (loads.get(occurrence.date) ?? 0) + minutesOf(task))
    }
  }
  const interval = Math.max(1, intervalDays)
  const span = Math.min(interval, 7)
  let best = today
  let bestLoad = Infinity
  for (let offset = 0; offset < span; offset++) {
    let total = 0
    for (let day = offset; day < horizon; day += interval) total += loads.get(addDays(today, day)) ?? 0
    if (total < bestLoad) {
      best = addDays(today, offset)
      bestLoad = total
    }
  }
  return best
}
