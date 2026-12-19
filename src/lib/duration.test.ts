import { describe, expect, it } from 'vitest'
import { DURATION_PRESETS, pointsForDuration } from './duration'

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

  it('gives more points for every longer preset', () => {
    const points = DURATION_PRESETS.map(pointsForDuration)
    expect([...points].sort((a, b) => a - b)).toEqual(points)
    expect(new Set(points).size).toBe(points.length)
  })
})
