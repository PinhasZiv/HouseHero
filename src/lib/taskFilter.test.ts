import { describe, expect, it } from 'vitest'
import { isFiltering, matchesFilter, NO_FILTER } from './taskFilter'

const dishes = { title: 'לשטוף כלים', description: 'גם את הסירים', room: 'kitchen' as const }
const shower = { title: 'Clean the Shower', description: null, room: 'bathroom' as const }
const noRoom = { title: 'לשלם חשבון', description: null }

describe('matchesFilter', () => {
  it('keeps everything with no filter', () => {
    for (const task of [dishes, shower, noRoom]) expect(matchesFilter(task, NO_FILTER)).toBe(true)
  })

  it('finds a word in the name or the description', () => {
    expect(matchesFilter(dishes, { query: 'כלים', room: null })).toBe(true)
    expect(matchesFilter(dishes, { query: 'סירים', room: null })).toBe(true)
    expect(matchesFilter(dishes, { query: 'מקלחת', room: null })).toBe(false)
  })

  it('ignores case and Hebrew vowel marks, and surrounding spaces', () => {
    expect(matchesFilter(shower, { query: '  shower ', room: null })).toBe(true)
    expect(matchesFilter(dishes, { query: 'כֵּלִים', room: null })).toBe(true)
  })

  it('keeps only the chosen room, and a task with no room never matches one', () => {
    expect(matchesFilter(dishes, { query: '', room: 'kitchen' })).toBe(true)
    expect(matchesFilter(shower, { query: '', room: 'kitchen' })).toBe(false)
    expect(matchesFilter(noRoom, { query: '', room: 'kitchen' })).toBe(false)
  })

  it('needs both when both are set', () => {
    expect(matchesFilter(dishes, { query: 'כלים', room: 'bathroom' })).toBe(false)
  })
})

describe('isFiltering', () => {
  it('is off for blank text and no room', () => {
    expect(isFiltering({ query: '   ', room: null })).toBe(false)
    expect(isFiltering({ query: 'x', room: null })).toBe(true)
    expect(isFiltering({ query: '', room: 'kitchen' })).toBe(true)
  })
})
