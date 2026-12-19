import { describe, expect, it } from 'vitest'
import { moveRange, rebalance, suggestFirstDue } from './planner'
import { addDays, daysBetween } from './taskDue'
import { buildWeek, DAY_CAP_MINUTES } from './weekBoard'

const TODAY = '2026-12-19'
const TZ = 'Asia/Jerusalem'
const NOW = new Date('2026-12-19T08:00:00Z')

type T = ReturnType<typeof task>
function task(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id, title: id, points: 10, task_type: 'recurring', recurrence_mode: 'interval', interval_days: 7, weekly_days: null,
    end_condition: 'never', end_after_count: null, end_date: null, occurrences_completed: 0, due_date: TODAY,
    last_completed_date: null, last_skipped_date: null, is_done: false, starts_at: null, expires_at: null,
    cancelled_at: null, expired_at: null, duration_minutes: 15 as number | null,
    ...overrides,
  } as Parameters<typeof rebalance>[0][number] & { duration_minutes: number | null }
}
const minutes = (t: T) => t.duration_minutes ?? 15
const heavyDays = (tasks: T[], cap: number) => buildWeek(tasks, TODAY, TZ, minutes, NOW).filter((d) => d.minutes > cap).length
const apply = (tasks: T[], moves: { taskId: string; to: string }[]) =>
  tasks.map((t) => ({ ...t, due_date: moves.find((m) => m.taskId === t.id)?.to ?? t.due_date }))

describe('moveRange', () => {
  it('is a quarter of the interval, rounded down', () => {
    expect([3, 4, 7, 8, 14, 30].map(moveRange)).toEqual([0, 1, 1, 2, 3, 7])
  })
})

describe('rebalance', () => {
  it('brings a week like the real one (five due on one day) under the cap', () => {
    const week = [
      task('laundry', { interval_days: 3, duration_minutes: 15 }),
      task('robot', { interval_days: 7, duration_minutes: 15 }),
      task('fridge', { interval_days: 7, duration_minutes: 30 }),
      task('toilet', { interval_days: 7, duration_minutes: 15 }),
      task('cook', { interval_days: 7, duration_minutes: 60, points: 20 }),
    ]
    const cap = 2 * DAY_CAP_MINUTES
    expect(heavyDays(week, cap)).toBe(1)
    const moves = rebalance(week, TODAY, TZ, cap, minutes, NOW)
    expect(moves.length).toBeGreaterThan(0)
    expect(heavyDays(apply(week, moves), cap)).toBe(0)
  })

  it('moves the fewest points first', () => {
    const week = [task('cheap', { points: 5, duration_minutes: 40 }), task('dear', { points: 30, duration_minutes: 40 })]
    const moves = rebalance(week, TODAY, TZ, 60, minutes, NOW)
    expect(moves.map((m) => m.taskId)).toEqual(['cheap'])
    expect(moves[0].to).toBe(addDays(TODAY, 1))
  })

  it('never moves a late, weekday, one-time or short-interval task', () => {
    const week = [
      task('late', { due_date: addDays(TODAY, -2), duration_minutes: 50 }),
      task('weekday', { recurrence_mode: 'weekly_days', weekly_days: [6], duration_minutes: 50 }),
      task('once', { task_type: 'one_time', recurrence_mode: null, duration_minutes: 50 }),
      task('short', { interval_days: 3, duration_minutes: 50 }),
    ]
    expect(rebalance(week, TODAY, TZ, 60, minutes, NOW)).toEqual([])
  })

  it('does nothing when no day is over the cap', () => {
    expect(rebalance([task('a'), task('b', { due_date: addDays(TODAY, 1) })], TODAY, TZ, 60, minutes, NOW)).toEqual([])
  })

  it('holds on 500 random boards', () => {
    let seed = 42
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31)
    const pick = <V,>(list: V[]) => list[Math.floor(rand() * list.length)]
    for (let run = 0; run < 500; run++) {
      const tasks = Array.from({ length: 2 + Math.floor(rand() * 9) }, (_, i) => {
        const kind = pick(['interval', 'interval', 'interval', 'weekly', 'once'])
        return task(`t${i}`, {
          points: pick([5, 10, 20, 30]),
          duration_minutes: pick([5, 15, 30, 60]),
          due_date: addDays(TODAY, pick([-3, -1, 0, 0, 0, 1, 2, 4])),
          ...(kind === 'weekly' ? { recurrence_mode: 'weekly_days', weekly_days: [pick([0, 1, 2, 3, 4, 5, 6])] } : {}),
          ...(kind === 'once' ? { task_type: 'one_time', recurrence_mode: null } : {}),
          ...(kind === 'interval' ? { interval_days: pick([2, 3, 4, 7, 8, 14, 30]) } : {}),
        })
      })
      const cap = pick([30, 60, 120])
      const moves = rebalance(tasks, TODAY, TZ, cap, minutes, NOW)
      const byId = new Map(tasks.map((t) => [t.id, t]))
      expect(new Set(moves.map((m) => m.taskId)).size).toBe(moves.length)
      for (const move of moves) {
        const t = byId.get(move.taskId)!
        expect(t.recurrence_mode).toBe('interval')
        expect(t.due_date >= TODAY).toBe(true)
        expect(move.to >= TODAY).toBe(true)
        expect(Math.abs(daysBetween(move.from, move.to))).toBeLessThanOrEqual(moveRange(t.interval_days ?? 0))
        expect(move.from).toBe(t.due_date)
      }
      expect(heavyDays(apply(tasks, moves), cap)).toBeLessThanOrEqual(heavyDays(tasks, cap))
    }
  })
})

describe('suggestFirstDue', () => {
  it('picks the lightest start within the interval, nearest on a tie', () => {
    const busyToday = [task('a', { duration_minutes: 60 })]
    expect(suggestFirstDue(7, busyToday, TODAY, TZ, minutes, 28, NOW)).toBe(addDays(TODAY, 1))
    expect(suggestFirstDue(7, [], TODAY, TZ, minutes, 28, NOW)).toBe(TODAY)
  })

  it('stays within the interval, and within a week', () => {
    const allBusy = Array.from({ length: 7 }, (_, i) => task(`d${i}`, { due_date: addDays(TODAY, i), duration_minutes: 60 }))
    expect(suggestFirstDue(2, allBusy.slice(0, 2), TODAY, TZ, minutes, 28, NOW) <= addDays(TODAY, 1)).toBe(true)
    expect(daysBetween(TODAY, suggestFirstDue(30, allBusy.slice(0, 6), TODAY, TZ, minutes, 28, NOW))).toBe(6)
  })

  it('counts where the repeats land, not just the first day', () => {
    // An every-2-days task starting today lands on 0, 2, 4...; one on the
    // odd days is heavy, so today wins over tomorrow.
    const odd = [task('odd', { due_date: addDays(TODAY, 1), interval_days: 2, duration_minutes: 30 })]
    expect(suggestFirstDue(2, odd, TODAY, TZ, minutes, 28, NOW)).toBe(TODAY)
  })
})
