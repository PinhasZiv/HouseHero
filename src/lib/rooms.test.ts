import { describe, expect, it } from 'vitest'
import { guessRoom, isRoom, pointsForDuration } from './rooms'

describe('guessRoom', () => {
  it.each([
    ['לשטוף כלים', 'kitchen'],
    ['לפרוק את המדיח', 'kitchen'],
    ['לנקות את המקלחת', 'bathroom'],
    ['ניקוי שירותים', 'bathroom'],
    ['להחליף מצעים', 'bedroom'],
    ['לשאוב את הסלון', 'living'],
    ['להוציא את הזבל', 'outside'],
    ['לנקות את המרפסת', 'outside'],
    ['לתלות כביסה', 'laundry'],
    ['לקפל כביסה', 'laundry'],
    ['Do the dishes', 'kitchen'],
    ['Clean the shower', 'bathroom'],
    ['Take out the trash', 'outside'],
    ['Fold laundry', 'laundry'],
  ] as const)('%s -> %s', (title, room) => {
    expect(guessRoom(title)).toBe(room)
  })

  it('puts laundry before bathroom when both are named', () => {
    expect(guessRoom('כביסה של מגבות מהמקלחת')).toBe('laundry')
  })

  it.each(['להזמין תור לרופא', 'לשלם חשבון חשמל', 'Call mom'])('has no guess for %s', (title) => {
    expect(guessRoom(title)).toBeNull()
  })

  it('does not match inside an unrelated word', () => {
    // "פח" (bin) must not match "פחית" mid-word after a non-prefix letter.
    expect(guessRoom('לקנות תפוחים')).toBeNull()
  })
})

describe('pointsForDuration', () => {
  it.each([
    [5, 5],
    [15, 10],
    [30, 20],
    [60, 40],
    [120, 60],
  ])('%i minutes -> %i points', (minutes, points) => {
    expect(pointsForDuration(minutes)).toBe(points)
  })
})

describe('isRoom', () => {
  it('accepts only the known rooms', () => {
    expect(isRoom('kitchen')).toBe(true)
    expect(isRoom('garage')).toBe(false)
    expect(isRoom(null)).toBe(false)
  })
})
