import { describe, expect, it } from 'vitest'
import { PLANTS_DEVICE_KEY, PLANTS_LIVE, plantsEnabled } from './flag'

const store = (value: string | null) => ({ getItem: (key: string) => (key === PLANTS_DEVICE_KEY ? value : null) })

describe('plantsEnabled', () => {
  it('is on for everyone since the move (stage 4 turned PLANTS_LIVE on)', () => {
    expect(PLANTS_LIVE).toBe(true)
    expect(plantsEnabled(PLANTS_LIVE, store(null))).toBe(true)
    expect(plantsEnabled(PLANTS_LIVE, store('off'))).toBe(true)
  })

  it('is off when switched back to hidden (rollback), unless the device opts in', () => {
    expect(plantsEnabled(false, store(null))).toBe(false)
  })

  it('one device can switch it on for itself', () => {
    expect(plantsEnabled(false, store('on'))).toBe(true)
    expect(plantsEnabled(false, store('off'))).toBe(false)
  })

  it('is on for everyone once live', () => {
    expect(plantsEnabled(true, store(null))).toBe(true)
  })

  it('a blocked storage reads as off, not as an error', () => {
    const blocked = { getItem: () => { throw new Error('denied') } }
    expect(plantsEnabled(false, blocked)).toBe(false)
    expect(plantsEnabled(false, null)).toBe(false)
  })
})
