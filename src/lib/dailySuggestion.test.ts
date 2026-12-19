import { describe, expect, it } from 'vitest'
import { pickDailySuggestion } from './dailySuggestion'

const TODAY = '2026-12-19'

describe('pickDailySuggestion', () => {
  it('picks the first candidate and locks it for the day', () => {
    expect(pickDailySuggestion(['cadence:a', 'reminder:b'], null, TODAY)).toEqual({
      show: 'cadence:a',
      lock: { date: TODAY, id: 'cadence:a', handled: false },
    })
  })

  it('keeps showing the same one all day, even if another now ranks first', () => {
    const lock = { date: TODAY, id: 'reminder:b', handled: false }
    expect(pickDailySuggestion(['cadence:a', 'reminder:b'], lock, TODAY).show).toBe('reminder:b')
  })

  it('shows nothing more once today\'s was answered or went away', () => {
    expect(pickDailySuggestion(['cadence:a'], { date: TODAY, id: 'cadence:a', handled: true }, TODAY).show).toBeNull()
    expect(pickDailySuggestion(['reminder:c'], { date: TODAY, id: 'cadence:a', handled: false }, TODAY).show).toBeNull()
  })

  it('starts fresh the next day', () => {
    const yesterday = { date: '2026-12-18', id: 'cadence:a', handled: true }
    expect(pickDailySuggestion(['reminder:b'], yesterday, TODAY).show).toBe('reminder:b')
  })

  it('shows nothing with nothing to suggest', () => {
    expect(pickDailySuggestion([], null, TODAY)).toEqual({ show: null, lock: null })
  })
})
