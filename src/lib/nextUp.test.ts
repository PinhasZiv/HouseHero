import { describe, expect, it } from 'vitest'
import { byUrgency, DEFAULT_MINUTES, minutesOf, pickForMinutes, pickNext, totalMinutes, urgencyScore, type Candidate, type Tier } from './nextUp'
import type { Task } from './types'

const base = { daysLate: 0, intervalDays: 7, assignedToMe: false, reminderPassed: false, minutes: 15 }

describe('urgencyScore', () => {
  it('follows the formula', () => {
    expect(urgencyScore({ daysLate: 2, intervalDays: 3, assignedToMe: true, reminderPassed: true, minutes: 30 })).toBeCloseTo(2 + 1 + 0.5 - 0.3)
  })

  it('weighs lateness by how often the task comes round', () => {
    const dailyTwoLate = urgencyScore({ ...base, daysLate: 2, intervalDays: 1 })
    const monthlyTwoLate = urgencyScore({ ...base, daysLate: 2, intervalDays: 30 })
    expect(dailyTwoLate).toBeGreaterThan(monthlyTwoLate)
  })

  it('treats a one-time task as weekly', () => {
    expect(urgencyScore({ ...base, daysLate: 7, intervalDays: null })).toBeCloseTo(urgencyScore({ ...base, daysLate: 7, intervalDays: 7 }))
  })

  it('never divides by zero and ignores negative lateness', () => {
    expect(Number.isFinite(urgencyScore({ ...base, daysLate: 3, intervalDays: 0 }))).toBe(true)
    expect(urgencyScore({ ...base, daysLate: -4 })).toBeCloseTo(urgencyScore(base))
  })

  it('lets mine and a passed reminder move a task up, and a shorter one win a tie', () => {
    expect(urgencyScore({ ...base, assignedToMe: true })).toBeGreaterThan(urgencyScore(base))
    expect(urgencyScore({ ...base, reminderPassed: true })).toBeGreaterThan(urgencyScore(base))
    expect(urgencyScore({ ...base, minutes: 5 })).toBeGreaterThan(urgencyScore({ ...base, minutes: 60 }))
  })
})

function task(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id, space_id: 's', title: id, description: null, task_type: 'recurring', recurrence_mode: 'interval', interval_days: 7,
    weekly_days: null, end_condition: 'never', end_after_count: null, end_date: null, occurrences_completed: 0, points: 10,
    reminder_hour: 9, reminder_minute: 0, due_date: '2026-12-19', last_completed_date: null, last_completed_by: null,
    is_done: false, assigned_to: null, created_by: 'u', created_at: '2026-01-01T00:00:00Z', duration_minutes: null,
    ...overrides,
  } as Task
}

const c = (id: string, tier: Tier, score: number, minutes: number | null = null, extra: Partial<Task> = {}): Candidate => ({
  task: task(id, { duration_minutes: minutes, ...extra }),
  tier,
  score,
})

describe('minutesOf', () => {
  it('uses the estimate, or the default without one', () => {
    expect(minutesOf({ duration_minutes: 5 })).toBe(5)
    expect(minutesOf({ duration_minutes: null })).toBe(DEFAULT_MINUTES)
  })
})

describe('pickNext', () => {
  it('takes the highest score among late and today, never a coming one', () => {
    expect(pickNext([c('soon', 'soon', 9), c('a', 'today', 1), c('b', 'late', 2)])?.task.id).toBe('b')
  })

  it('follows the order of the groups on Today, whatever the score', () => {
    // A daily task that is mine used to outrank one late for days, so the
    // screen called one task urgent and listed another first.
    expect(pickNext([c('mine', 'today', 9), c('oven', 'late', 0.6)])?.task.id).toBe('oven')
    expect(pickNext([c('oven', 'late', 9), c('window', 'now', 0)])?.task.id).toBe('window')
  })

  it('breaks a tie by schedule', () => {
    const early = c('early', 'today', 1, null, { reminder_hour: 8 })
    const later = c('later', 'today', 1, null, { reminder_hour: 20 })
    expect(pickNext([later, early])?.task.id).toBe('early')
    expect(byUrgency(early, later)).toBeLessThan(0)
  })

  it('is empty with nothing open now', () => {
    expect(pickNext([])).toBeNull()
    expect(pickNext([c('x', 'soon', 5)])).toBeNull()
  })
})

describe('pickForMinutes', () => {
  it('never goes over the budget', () => {
    const all = [c('a', 'late', 1, 10), c('b', 'today', 2, 10), c('c', 'today', 3, 5), c('d', 'soon', 1, 5)]
    for (const budget of [5, 15, 30]) {
      const picked = pickForMinutes(all, budget)
      expect(totalMinutes(picked)).toBeLessThanOrEqual(budget)
    }
  })

  it('takes late first, then today, then coming days', () => {
    const picked = pickForMinutes([c('soon', 'soon', 9, 5), c('today', 'today', 5, 5), c('late', 'late', 1, 5)], 15)
    expect(picked.map((p) => p.task.id)).toEqual(['late', 'today', 'soon'])
  })

  it('skips what does not fit and keeps looking for what does', () => {
    const picked = pickForMinutes([c('big', 'late', 9, 30), c('small', 'today', 1, 5)], 15)
    expect(picked.map((p) => p.task.id)).toEqual(['small'])
  })

  it('counts a task with no estimate as 15 minutes', () => {
    expect(pickForMinutes([c('unknown', 'late', 9)], 5)).toEqual([])
    expect(pickForMinutes([c('unknown', 'late', 9)], 15).map((p) => p.task.id)).toEqual(['unknown'])
  })

  it('orders by score inside a tier', () => {
    const picked = pickForMinutes([c('low', 'today', 1, 5), c('high', 'today', 4, 5)], 5)
    expect(picked.map((p) => p.task.id)).toEqual(['high'])
  })

  it('holds for many random lists: within budget, nothing left out that would still fit', () => {
    let seed = 7
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31)
    const tiers: Tier[] = ['late', 'today', 'soon']
    for (let run = 0; run < 500; run++) {
      const list = Array.from({ length: 1 + Math.floor(rand() * 8) }, (_, i) =>
        c(`t${i}`, tiers[Math.floor(rand() * 3)], rand() * 5, rand() < 0.2 ? null : [5, 15, 30, 60][Math.floor(rand() * 4)]),
      )
      const budget = [5, 15, 30][run % 3]
      const picked = pickForMinutes(list, budget)
      const left = budget - totalMinutes(picked)
      expect(left).toBeGreaterThanOrEqual(0)
      const rest = list.filter((x) => !picked.includes(x))
      expect(rest.every((x) => minutesOf(x.task) > left)).toBe(true)
    }
  })
})
