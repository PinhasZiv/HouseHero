import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PLANT_FEATURES } from './features'

const ROOT = resolve(__dirname, '../../..')

/** Every test title declared in a file, whatever quote it was written with. */
function testTitles(file: string): Set<string> {
  const source = readFileSync(resolve(ROOT, file), 'utf8')
  const titles = new Set<string>()
  const pattern = /\b(?:it|test)\(\s*(['"`])((?:\\.|(?!\1).)*)\1/g
  for (const match of source.matchAll(pattern)) titles.add(match[2].replace(/\\(['"`\\])/g, '$1'))
  return titles
}

describe('the PlantShare feature checklist', () => {
  it('lists all thirteen features, once each', () => {
    expect(PLANT_FEATURES.map((feature) => feature.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13])
  })

  it('gives every feature at least one test', () => {
    for (const feature of PLANT_FEATURES) expect(feature.checks.length, feature.what).toBeGreaterThan(0)
  })

  it('names only tests that exist', () => {
    const cache = new Map<string, Set<string>>()
    const missing: string[] = []
    for (const feature of PLANT_FEATURES) {
      for (const check of feature.checks) {
        if (!cache.has(check.file)) cache.set(check.file, testTitles(check.file))
        if (!cache.get(check.file)!.has(check.test)) missing.push(`#${feature.id} ${check.file}: ${check.test}`)
      }
    }
    expect(missing).toEqual([])
  })

  it('leaves only reminder parts for stage 3', () => {
    const later = PLANT_FEATURES.filter((feature) => feature.later).map((feature) => feature.id)
    expect(later).toEqual([6, 7, 8, 9, 11])
    for (const feature of PLANT_FEATURES.filter((f) => f.later)) expect(feature.later).toMatch(/^stage 3: /)
  })
})
