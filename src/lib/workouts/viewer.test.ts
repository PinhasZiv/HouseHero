import { describe, expect, it } from 'vitest'
import type { WorkoutSettings } from './today'
import { isLaterWeek, phaseCalendar, phaseOn, phaseSessions, typicalWeek } from './viewer'

// 2026-12-13 is a Sunday.
const settings = (overrides: Partial<WorkoutSettings> = {}): WorkoutSettings => ({
  user_id: 'u1',
  enabled: true,
  program_start: '2026-12-13',
  goal_date: '2027-03-07',
  phase: 1,
  phase_started_on: '2026-12-13',
  jumps_cleared: false,
  reminder_hour: null,
  reminder_minute: 0,
  training_days: [0, 1, 2, 3, 4],
  ...overrides,
})

describe('phaseOn', () => {
  const today = '2026-12-16'

  it('keeps the current phase from its start up to today, and for later days before the calendar moves on', () => {
    expect(phaseOn(settings(), today, today)).toEqual({ phase: 1, estimated: false })
    expect(phaseOn(settings(), '2026-12-19', today)).toEqual({ phase: 1, estimated: false })
  })

  it('gives a later day the phase the calendar expects by then, marked as an estimate', () => {
    expect(phaseOn(settings(), '2026-12-20', today)).toEqual({ phase: 2, estimated: true })
    expect(phaseOn(settings(), '2027-01-17', today)).toEqual({ phase: 3, estimated: true })
    expect(phaseOn(settings(), '2027-02-21', today)).toEqual({ phase: 5, estimated: true })
  })

  it('never puts a later day behind the phase the person already reached', () => {
    const ahead = settings({ phase: 3, phase_started_on: '2026-12-15' })
    expect(phaseOn(ahead, '2026-12-28', today)).toEqual({ phase: 3, estimated: false })
  })

  it('gives a day before the current phase began the phase the calendar had then', () => {
    const later = settings({ phase: 2, phase_started_on: '2026-12-20' })
    expect(phaseOn(later, '2026-12-14', '2026-12-22')).toEqual({ phase: 1, estimated: true })
    expect(phaseOn(later, '2026-12-21', '2026-12-22')).toEqual({ phase: 2, estimated: false })
  })
})

describe('isLaterWeek', () => {
  it('is true only from the next Sunday on', () => {
    expect(isLaterWeek('2026-12-19', '2026-12-16')).toBe(false)
    expect(isLaterWeek('2026-12-20', '2026-12-16')).toBe(true)
    expect(isLaterWeek('2026-12-10', '2026-12-16')).toBe(false)
  })
})

describe('phaseCalendar', () => {
  it('lays out the five phases from the program start, the last one ending the day before the goal', () => {
    expect(phaseCalendar(settings())).toEqual([
      { phase: 1, from: '2026-12-13', to: '2026-12-19', current: true },
      { phase: 2, from: '2026-12-20', to: '2027-01-16', current: false },
      { phase: 3, from: '2027-01-17', to: '2027-02-06', current: false },
      { phase: 4, from: '2027-02-07', to: '2027-02-20', current: false },
      { phase: 5, from: '2027-02-21', to: '2027-03-06', current: false },
    ])
  })

  it('cuts at an early goal date and leaves out phases that would start on or after it', () => {
    const short = phaseCalendar(settings({ goal_date: '2027-01-20', phase: 2 }))
    expect(short.map((span) => span.phase)).toEqual([1, 2, 3])
    expect(short[2]).toEqual({ phase: 3, from: '2027-01-17', to: '2027-01-19', current: false })
    expect(short[1].current).toBe(true)
  })
})

describe('phaseSessions and typicalWeek', () => {
  it('lists the sessions each phase uses', () => {
    expect(phaseSessions(1)).toEqual(['A', 'B', 'C', 'D'])
    expect(phaseSessions(5)).toEqual(['A', 'B'])
  })

  it('shows a usual week on the person\'s own training days', () => {
    expect(typicalWeek(2, [0, 1, 2, 3, 4])).toEqual(['A', 'D', 'B', 'D', 'C', null, null])
    expect(typicalWeek(5, [0, 1, 2, 3, 4])).toEqual(['A', null, 'B', null, null, null, null])
    expect(typicalWeek(2, [0, 2, 4])).toEqual(['A', null, 'B', null, 'C', null, null])
  })
})
