import { describe, expect, it } from 'vitest'
import { he } from './i18n/he'
import { assigneeAfter, assigneeLabel, nextInTurn } from './turns'

const people = new Map([['b', { display_name: 'דנה', email: null }]])

describe('turns', () => {
  it('goes round in order and starts again', () => {
    expect(nextInTurn(['a', 'b', 'c'], 'a')).toBe('b')
    expect(nextInTurn(['a', 'b', 'c'], 'c')).toBe('a')
  })

  it('goes to whoever is there when the current one is away, and stays when nobody is', () => {
    expect(nextInTurn(['b', 'c'], 'a')).toBe('b')
    expect(nextInTurn([], 'a')).toBe('a')
  })

  it('only moves a task taken in turns', () => {
    expect(assigneeAfter({ assigned_to: 'a', rotates: true }, 3, ['a', 'b'])).toBe('b')
    expect(assigneeAfter({ assigned_to: 'a', rotates: false }, 3, ['a', 'b'])).toBe('a')
    expect(assigneeAfter({ assigned_to: 'a' }, 3, ['a', 'b'])).toBe('a')
    expect(assigneeAfter({ assigned_to: null, rotates: true }, 1, ['a', 'b'])).toBeNull()
  })

  it('names the holder of the turn', () => {
    expect(assigneeLabel({ assigned_to: 'b', rotates: true }, people, 'a', he)).toBe('התור של דנה')
    expect(assigneeLabel({ assigned_to: 'a', rotates: true }, people, 'a', he)).toBe('התור שלך')
    expect(assigneeLabel({ assigned_to: 'b' }, people, 'a', he)).toBe('שייכת לדנה')
    expect(assigneeLabel({ assigned_to: null }, people, 'a', he)).toBeNull()
  })
})
