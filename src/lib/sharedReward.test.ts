import { describe, expect, it } from 'vitest'
import { potLeft, reservedPoints, splitShares, type SharedPot } from './sharedReward'
import type { RewardRedemption } from './types'

const A = '4789291d-d1d4-4ddf-863f-ce60214f712d'
const B = '7cffb855-3fbb-4395-a6c1-abbfe41383c3'

function redemption(patch: Partial<RewardRedemption>): RewardRedemption {
  return {
    id: 'r', space_id: 's', reward_id: null, reward_title: 'x', cost: 10, requested_by: A, approved_by: null,
    status: 'pending', requested_at: '2026-12-19T10:00:00Z', decided_at: null, kind: 'personal', week_start: null, shares: null,
    ...patch,
  }
}

describe('potLeft', () => {
  it('is this week\'s points minus what shared requests took', () => {
    const pot: SharedPot = { week_start: '2026-12-13', earned: [{ user_id: A, points: 60 }, { user_id: B, points: 40 }], used: 30 }
    expect(potLeft(pot)).toBe(70)
  })

  it('never goes below zero, even after a completion is undone', () => {
    expect(potLeft({ week_start: '2026-12-13', earned: [{ user_id: A, points: 10 }], used: 50 })).toBe(0)
    expect(potLeft(null)).toBe(0)
  })
})

describe('splitShares', () => {
  it('splits in proportion to this week\'s points, like the database', () => {
    // Checked against approve_redemption() on a copy of the real data:
    // 60 and 40 points, a 50-point reward -> 30 and 20.
    const shares = splitShares(50, [{ user_id: B, points: 40 }, { user_id: A, points: 60 }])
    expect(Object.fromEntries(shares)).toEqual({ [A]: 30, [B]: 20 })
  })

  it('always adds up to the cost exactly', () => {
    const shares = splitShares(7, [{ user_id: A, points: 1 }, { user_id: B, points: 1 }, { user_id: 'c', points: 1 }])
    expect([...shares.values()].reduce((a, b) => a + b)).toBe(7)
  })

  it('leaves out anyone who earned nothing this week', () => {
    const shares = splitShares(20, [{ user_id: A, points: 15 }, { user_id: B, points: 0 }])
    expect(Object.fromEntries(shares)).toEqual({ [A]: 20 })
  })

  it('is empty when nobody earned anything', () => {
    expect(splitShares(20, []).size).toBe(0)
  })
})

describe('reservedPoints', () => {
  it('counts only your own pending personal requests', () => {
    const list = [
      redemption({ cost: 15 }),
      redemption({ cost: 40, kind: 'shared', week_start: '2026-12-13' }),
      redemption({ cost: 5, requested_by: B }),
      redemption({ cost: 8, status: 'approved' }),
    ]
    expect(reservedPoints(list, A)).toBe(15)
  })
})
