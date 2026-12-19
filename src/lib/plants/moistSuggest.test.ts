import { describe, expect, it } from 'vitest'
import { suggestPeriodFromChecks } from './moistSuggest'

// Every 3 days, but each time checked on the due day, still moist, and
// watered two days later.
const waterings = [
  { watered_on: '2026-12-01', prev_next_due_date: '2026-12-01' },
  { watered_on: '2026-12-06', prev_next_due_date: '2026-12-06' },
  { watered_on: '2026-12-11', prev_next_due_date: '2026-12-11' },
  { watered_on: '2026-12-16', prev_next_due_date: '2026-12-16' },
]
const checks = [
  { checked_on: '2026-12-04', prev_next_due_date: '2026-12-04' },
  { checked_on: '2026-12-09', prev_next_due_date: '2026-12-09' },
  { checked_on: '2026-12-14', prev_next_due_date: '2026-12-14' },
]

describe('suggestPeriodFromChecks', () => {
  it('suggests watering less often after three waterings in a row that waited for "still moist"', () => {
    expect(suggestPeriodFromChecks(3, waterings, checks)).toBe(5)
  })

  it('goes away once the period is the usual gap', () => {
    expect(suggestPeriodFromChecks(5, waterings, checks)).toBeNull()
    expect(suggestPeriodFromChecks(6, waterings, checks)).toBeNull()
  })

  it('counts a cycle once, even with two checks in it', () => {
    const twice = [...checks, { checked_on: '2026-12-06', prev_next_due_date: '2026-12-06' }]
    expect(suggestPeriodFromChecks(3, waterings, twice)).toBe(5)
  })

  it('suggests nothing when one of the last three waterings had no check', () => {
    expect(suggestPeriodFromChecks(3, waterings, checks.slice(1))).toBeNull()
    expect(suggestPeriodFromChecks(3, waterings, [checks[0], checks[2]])).toBeNull()
    // Older waterings with no check don't matter: only the last three count.
    const earlier = [{ watered_on: '2026-11-20', prev_next_due_date: '2026-11-20' }, ...waterings]
    expect(suggestPeriodFromChecks(3, earlier, checks)).toBe(5)
  })

  it('needs three waterings', () => {
    expect(suggestPeriodFromChecks(3, waterings.slice(0, 2), checks)).toBeNull()
  })

  it('needs the gap to be longer than the period', () => {
    expect(suggestPeriodFromChecks(1, waterings, checks)).toBe(5)
  })
})
