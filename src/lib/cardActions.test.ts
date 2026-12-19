import { describe, expect, it } from 'vitest'
import { splitCardActions } from './cardActions'

describe('splitCardActions', () => {
  it('keeps a lone action on the card', () => {
    expect(splitCardActions(['edit'])).toEqual({ inline: ['edit'], menu: [] })
    expect(splitCardActions(['snooze'])).toEqual({ inline: ['snooze'], menu: [] })
  })

  it('puts two or more occasional actions behind one menu, in a fixed order', () => {
    expect(splitCardActions(['edit', 'skip', 'snooze'])).toEqual({ inline: [], menu: ['snooze', 'skip', 'edit'] })
  })

  it('always keeps putting-back actions in sight', () => {
    expect(splitCardActions(['resume', 'snooze', 'skip'])).toEqual({ inline: ['resume'], menu: ['snooze', 'skip'] })
    expect(splitCardActions(['undoSkip', 'edit'])).toEqual({ inline: ['undoSkip', 'edit'], menu: [] })
  })

  it('shows nothing when there is nothing to do', () => {
    expect(splitCardActions([])).toEqual({ inline: [], menu: [] })
  })
})
