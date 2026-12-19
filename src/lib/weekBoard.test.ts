import { describe, expect, it } from 'vitest'
import { buildWeek, DAY_CAP_MINUTES, isHeavy, occurrencesInRange } from './weekBoard'
import { addDays, classify } from './taskDue'

const TODAY = '2026-12-19'
const TZ = 'Asia/Jerusalem'
const NOW = new Date('2026-12-19T08:00:00Z')

function task(overrides: Record<string, unknown> = {}) {
  return {
    id: 't', title: 't', task_type: 'recurring', recurrence_mode: 'interval', interval_days: 3, weekly_days: null,
    end_condition: 'never', end_after_count: null, end_date: null, occurrences_completed: 0, due_date: TODAY,
    last_completed_date: null, last_skipped_date: null, is_done: false, starts_at: null, expires_at: null,
    cancelled_at: null, expired_at: null, duration_minutes: null,
    ...overrides,
  } as Parameters<typeof occurrencesInRange>[0] & { id: string; duration_minutes: number | null }
}

const dates = (t: ReturnType<typeof task>) => occurrencesInRange(t, TODAY, 7, TZ, NOW).map((o) => o.date)

describe('occurrencesInRange', () => {
  it('repeats an interval task through the week from its due date', () => {
    expect(dates(task())).toEqual([TODAY, addDays(TODAY, 3), addDays(TODAY, 6)])
  })

  it('shows a late task today and carries on from today', () => {
    expect(dates(task({ due_date: addDays(TODAY, -4), interval_days: 2 }))).toEqual([TODAY, addDays(TODAY, 2), addDays(TODAY, 4), addDays(TODAY, 6)])
  })

  it('starts a not-yet-due task on its date', () => {
    expect(dates(task({ due_date: addDays(TODAY, 5), interval_days: 7 }))).toEqual([addDays(TODAY, 5)])
  })

  it('follows set weekdays', () => {
    // 2026-12-19 is a Saturday (6); Mondays (1) and Thursdays (4) follow.
    expect(dates(task({ recurrence_mode: 'weekly_days', weekly_days: [1, 4], due_date: '2026-12-21' }))).toEqual(['2026-12-21', '2026-12-24'])
  })

  it('stops at an end after a number of times', () => {
    expect(dates(task({ interval_days: 1, end_condition: 'after_count', end_after_count: 5, occurrences_completed: 3 }))).toEqual([TODAY, addDays(TODAY, 1)])
  })

  it('stops at an end date', () => {
    expect(dates(task({ interval_days: 1, end_condition: 'on_date', end_date: addDays(TODAY, 2) }))).toEqual([TODAY, addDays(TODAY, 1), addDays(TODAY, 2)])
  })

  it('shows a one-time task once, and nothing once it is done', () => {
    expect(dates(task({ task_type: 'one_time', recurrence_mode: null, due_date: addDays(TODAY, 2) }))).toEqual([addDays(TODAY, 2)])
    expect(dates(task({ task_type: 'one_time', recurrence_mode: null, is_done: true }))).toEqual([])
  })

  it('leaves today off for a task already done or skipped today', () => {
    expect(dates(task({ due_date: addDays(TODAY, 3), last_completed_date: TODAY }))).toEqual([addDays(TODAY, 3), addDays(TODAY, 6)])
    expect(dates(task({ due_date: addDays(TODAY, 3), last_skipped_date: TODAY }))).toEqual([addDays(TODAY, 3), addDays(TODAY, 6)])
  })

  it('puts a time-limited task on the day its window opens, or today while open', () => {
    expect(dates(task({ task_type: 'time_limited', recurrence_mode: null, starts_at: '2026-12-21T07:00:00Z', expires_at: '2026-12-21T20:00:00Z' }))).toEqual(['2026-12-21'])
    expect(dates(task({ task_type: 'time_limited', recurrence_mode: null, starts_at: '2026-12-19T06:00:00Z', expires_at: '2026-12-19T20:00:00Z' }))).toEqual([TODAY])
    expect(dates(task({ task_type: 'time_limited', recurrence_mode: null, starts_at: '2027-02-01T06:00:00Z', expires_at: '2027-02-01T20:00:00Z' }))).toEqual([])
  })

  it('lets only the current occurrence move', () => {
    expect(occurrencesInRange(task(), TODAY, 7, TZ, NOW).map((o) => o.movable)).toEqual([true, false, false])
  })

  it('agrees with Today: a task is on the board today exactly when Today shows it waiting', () => {
    const cases = [
      task(), task({ due_date: addDays(TODAY, -2) }), task({ due_date: addDays(TODAY, 1) }),
      task({ last_completed_date: TODAY, due_date: addDays(TODAY, 3) }), task({ is_done: true }),
      task({ recurrence_mode: 'weekly_days', weekly_days: [6], due_date: TODAY }),
    ]
    for (const t of cases) {
      const status = classify(t, TODAY, NOW).status
      expect(dates(t).includes(TODAY), JSON.stringify(t)).toBe(status === 'due' || status === 'late')
    }
  })
})

describe('buildWeek', () => {
  it('makes seven days with each task where it falls, and adds up the minutes', () => {
    const week = buildWeek([task({ id: 'a', duration_minutes: 30 }), task({ id: 'b', interval_days: 7 })], TODAY, TZ, (t) => t.duration_minutes ?? 15, NOW)
    expect(week).toHaveLength(7)
    expect(week[0].items.map((i) => i.task.id)).toEqual(['a', 'b'])
    expect(week[0].minutes).toBe(45)
    expect(week[3].items.map((i) => i.task.id)).toEqual(['a'])
    expect(week[1].items).toEqual([])
  })
})

describe('isHeavy', () => {
  it('is over the cap per person', () => {
    expect(isHeavy(DAY_CAP_MINUTES, 1)).toBe(false)
    expect(isHeavy(DAY_CAP_MINUTES + 1, 1)).toBe(true)
    expect(isHeavy(100, 2)).toBe(false)
    expect(isHeavy(10, 0)).toBe(false)
  })
})
