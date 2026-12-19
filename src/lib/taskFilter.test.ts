import { describe, expect, it } from 'vitest'
import { isFiltering, matchesFilter, NO_FILTER } from './taskFilter'

const dishes = { title: 'לשטוף כלים', description: 'גם את הסירים' }
const shower = { title: 'Clean the Shower', description: null }

describe('matchesFilter', () => {
  it('keeps everything with no filter', () => {
    for (const task of [dishes, shower]) expect(matchesFilter(task, NO_FILTER)).toBe(true)
  })

  it('finds a word in the name or the description', () => {
    expect(matchesFilter(dishes, { query: 'כלים' })).toBe(true)
    expect(matchesFilter(dishes, { query: 'סירים' })).toBe(true)
    expect(matchesFilter(dishes, { query: 'מקלחת' })).toBe(false)
  })

  it('ignores case and Hebrew vowel marks, and surrounding spaces', () => {
    expect(matchesFilter(shower, { query: '  shower ' })).toBe(true)
    expect(matchesFilter(dishes, { query: 'כֵּלִים' })).toBe(true)
  })
})

describe('isFiltering', () => {
  it('is off for blank text', () => {
    expect(isFiltering({ query: '   ' })).toBe(false)
    expect(isFiltering({ query: 'x' })).toBe(true)
  })
})
