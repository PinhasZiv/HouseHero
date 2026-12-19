import { describe, expect, it } from 'vitest'
import { DEFAULT_MINUTES, weekStartOf, weeklyMinutesByPerson, type BalanceCompletion } from './balance'

const row = (task_id: string, user_id: string, completed_on: string, completion_group: string | null = null): BalanceCompletion => ({
  task_id,
  user_id,
  completed_on,
  completion_group,
})

const durations: Record<string, number | null> = { floor: 30, dishes: 10, mystery: null }
const durationOf = (id: string) => durations[id]

describe('weeklyMinutesByPerson', () => {
  it('adds up each person\'s minutes in the week', () => {
    const { total, byPerson } = weeklyMinutesByPerson(
      [row('floor', 'a', '2026-12-14'), row('dishes', 'a', '2026-12-15'), row('dishes', 'b', '2026-12-16')],
      durationOf,
      '2026-12-13',
      '2026-12-19',
    )
    expect(byPerson.get('a')).toBe(40)
    expect(byPerson.get('b')).toBe(10)
    expect(total).toBe(50)
  })

  it('counts a task with no estimate as 15 minutes, and a deleted task too', () => {
    const { byPerson } = weeklyMinutesByPerson(
      [row('mystery', 'a', '2026-12-14'), row('gone', 'a', '2026-12-14')],
      durationOf,
      '2026-12-13',
      '2026-12-19',
    )
    expect(DEFAULT_MINUTES).toBe(15)
    expect(byPerson.get('a')).toBe(30)
  })

  it('splits a completion done together between the people credited', () => {
    const { total, byPerson } = weeklyMinutesByPerson(
      [row('floor', 'a', '2026-12-14', 'g1'), row('floor', 'b', '2026-12-14', 'g1')],
      durationOf,
      '2026-12-13',
      '2026-12-19',
    )
    expect(byPerson.get('a')).toBe(15)
    expect(byPerson.get('b')).toBe(15)
    expect(total).toBe(30)
  })

  it('leaves out anything outside the week', () => {
    const { total } = weeklyMinutesByPerson(
      [row('floor', 'a', '2026-12-12'), row('floor', 'a', '2026-12-20'), row('floor', 'a', '2026-12-13')],
      durationOf,
      '2026-12-13',
      '2026-12-19',
    )
    expect(total).toBe(30)
  })
})

describe('weekStartOf', () => {
  it('is the Sunday on or before the day', () => {
    expect(weekStartOf('2026-12-19')).toBe('2026-12-13') // Saturday
    expect(weekStartOf('2026-12-13')).toBe('2026-12-13') // Sunday
    expect(weekStartOf('2026-12-14')).toBe('2026-12-13')
  })
})
