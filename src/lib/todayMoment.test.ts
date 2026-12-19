import { describe, expect, it } from 'vitest'
import { dayPhase, shouldCelebrateDay } from './todayMoment'

describe('dayPhase', () => {
  it.each([
    [4, 'night'],
    [5, 'morning'],
    [11, 'morning'],
    [12, 'noon'],
    [16, 'noon'],
    [17, 'evening'],
    [20, 'evening'],
    [21, 'night'],
    [0, 'night'],
  ] as const)('hour %i is %s', (hour, phase) => {
    expect(dayPhase(hour)).toBe(phase)
  })
})

describe('shouldCelebrateDay', () => {
  const base = { waitingBefore: 1, waitingNow: 0, handledToday: 3, today: '2026-12-19', lastCelebrated: null }

  it('celebrates the last task of the day', () => {
    expect(shouldCelebrateDay(base)).toBe(true)
  })

  it('not while something is still waiting', () => {
    expect(shouldCelebrateDay({ ...base, waitingNow: 1 })).toBe(false)
  })

  it('not when nothing was waiting a moment ago - opening an already-finished day', () => {
    expect(shouldCelebrateDay({ ...base, waitingBefore: 0 })).toBe(false)
  })

  it('not when the list only emptied because nothing got done (all snoozed)', () => {
    expect(shouldCelebrateDay({ ...base, handledToday: 0 })).toBe(false)
  })

  it('once a day', () => {
    expect(shouldCelebrateDay({ ...base, lastCelebrated: '2026-12-19' })).toBe(false)
    expect(shouldCelebrateDay({ ...base, lastCelebrated: '2026-12-18' })).toBe(true)
  })
})
