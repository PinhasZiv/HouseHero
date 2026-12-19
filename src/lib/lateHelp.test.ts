import { describe, expect, it } from 'vitest'
import { needsLateHelp, STALE_LATE_DAYS } from './lateHelp'

describe('needsLateHelp', () => {
  it('starts at three days late', () => {
    expect(STALE_LATE_DAYS).toBe(3)
    expect(needsLateHelp({ status: 'late', daysLate: 2 }, false)).toBe(false)
    expect(needsLateHelp({ status: 'late', daysLate: 3 }, false)).toBe(true)
    expect(needsLateHelp({ status: 'late', daysLate: 9 }, false)).toBe(true)
  })

  it('never for a snoozed task', () => {
    expect(needsLateHelp({ status: 'late', daysLate: 5 }, true)).toBe(false)
  })

  it('never for a task that is not late right now', () => {
    for (const status of ['due', 'upcoming', 'paused', 'completed_today', 'skipped_today', 'done']) {
      expect(needsLateHelp({ status, daysLate: 5 }, false)).toBe(false)
    }
  })
})
