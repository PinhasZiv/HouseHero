import { describe, expect, it } from 'vitest'
import { activeSnooze } from './snoozeStatus'
import type { DueInfo } from './taskDue'

const NOW = new Date('2026-08-01T10:00:00Z')
const LATER = '2026-08-01T11:00:00Z'
const EARLIER = '2026-08-01T09:00:00Z'

const late: DueInfo = { status: 'late', daysLate: 3, notifiable: true }
const due: DueInfo = { status: 'due', daysLate: 0, notifiable: true }
const upcoming: DueInfo = { status: 'upcoming', daysLate: -2, notifiable: false }

describe('activeSnooze', () => {
  it('a late task snoozed into the future is held back, not late', () => {
    expect(activeSnooze(late, LATER, NOW)).toBe(LATER)
  })

  it('a task due today can be snoozed the same way', () => {
    expect(activeSnooze(due, LATER, NOW)).toBe(LATER)
  })

  it('once the snooze runs out the task is late again', () => {
    expect(activeSnooze(late, EARLIER, NOW)).toBeNull()
  })

  it('no snooze, no hold', () => {
    expect(activeSnooze(late, undefined, NOW)).toBeNull()
    expect(activeSnooze(late, null, NOW)).toBeNull()
  })

  it('a task that is not waiting on anyone ignores a leftover snooze', () => {
    expect(activeSnooze(upcoming, LATER, NOW)).toBeNull()
  })
})
