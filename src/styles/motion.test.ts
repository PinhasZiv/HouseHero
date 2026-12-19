import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Every move in the app is short - 400ms at most - and none happens at all
// for someone whose device asks for less motion.

const css = readFileSync(join(import.meta.dirname ?? __dirname, '..', 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const tokens = readFileSync(join(import.meta.dirname ?? __dirname, 'tokens.css'), 'utf8')

// The add button's slow glow while the list is empty is a hint, not a move,
// and repeats on purpose.
const ALLOWED_LONG = ['fab-pulse']

function ms(value: string): number {
  const named = value.match(/var\((--motion-[a-z]+)\)/)
  if (named) {
    const defined = tokens.match(new RegExp(`${named[1]}:\\s*([0-9.]+m?s)`))
    return defined ? ms(defined[1]) : NaN
  }
  const match = value.match(/([0-9.]+)(ms|s)\b/)
  if (!match) return 0
  return match[2] === 's' ? Number(match[1]) * 1000 : Number(match[1])
}

describe('motion', () => {
  const animations = [...css.matchAll(/animation:\s*([^;]+);/g)].map((m) => m[1].trim()).filter((v) => v !== 'none !important' && v !== 'none')
  const transitions = [...css.matchAll(/transition:\s*([^;]+);/g)].map((m) => m[1].trim()).filter((v) => !v.startsWith('none'))

  it('finds the animations and transitions it checks', () => {
    expect(animations.length).toBeGreaterThan(10)
    expect(transitions.length).toBeGreaterThan(5)
  })

  it('keeps every animation at 400ms or less', () => {
    const long = animations.filter((value) => !ALLOWED_LONG.some((name) => value.startsWith(name)) && ms(value) > 400)
    expect(long).toEqual([])
  })

  it('keeps every transition at 400ms or less', () => {
    const long = transitions.filter((value) => value.split(',').some((part) => ms(part) > 400))
    expect(long).toEqual([])
  })

  it('turns everything off when less motion is asked for', () => {
    const reduce = css.match(/@media \(prefers-reduced-motion: reduce\) \{\s*\*, \*::before, \*::after \{([^}]*)\}/)
    expect(reduce?.[1]).toMatch(/animation: none !important/)
    expect(reduce?.[1]).toMatch(/transition: none !important/)
  })
})
