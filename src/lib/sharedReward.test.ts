import { describe, expect, it } from 'vitest'
import { poolLeft, reservedPoints, splitShares, type SharedBalance } from './sharedReward'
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

describe('poolLeft', () => {
  it('is everyone\'s spendable points together, less what pending shared requests hold', () => {
    const balance: SharedBalance = { members: [{ user_id: A, points: 708 }, { user_id: B, points: 370 }], held: 500 }
    expect(poolLeft(balance)).toBe(578)
  })

  it('counts points whenever they were earned, and never goes below zero', () => {
    expect(poolLeft({ members: [{ user_id: A, points: 10 }], held: 50 })).toBe(0)
    expect(poolLeft(null)).toBe(0)
  })
})

describe('splitShares', () => {
  it('splits in proportion to what each can spend, like the database', () => {
    // Checked against approve_redemption() on a copy of the real data:
    // 708 and 370 points, a 500-point reward -> 329 and 171.
    const shares = splitShares(500, [{ user_id: B, points: 370 }, { user_id: A, points: 708 }])
    expect(Object.fromEntries(shares)).toEqual({ [A]: 329, [B]: 171 })
  })

  it('works when one person alone has enough, and the other little', () => {
    const shares = splitShares(100, [{ user_id: A, points: 300 }, { user_id: B, points: 0 }])
    expect(Object.fromEntries(shares)).toEqual({ [A]: 100 })
  })

  it('takes everything when together they have exactly enough, and nobody gives more than they have', () => {
    const shares = splitShares(7, [{ user_id: A, points: 4 }, { user_id: B, points: 3 }])
    expect(Object.fromEntries(shares)).toEqual({ [A]: 4, [B]: 3 })
    const three = splitShares(10, [{ user_id: A, points: 5 }, { user_id: B, points: 4 }, { user_id: 'c', points: 2 }])
    expect([...three.values()].reduce((a, b) => a + b)).toBe(10)
    expect(three.get('c')).toBeLessThanOrEqual(2)
    expect(three.get(B)).toBeLessThanOrEqual(4)
  })

  it('is empty when together there isn\'t enough', () => {
    expect(splitShares(20, [{ user_id: A, points: 5 }]).size).toBe(0)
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
