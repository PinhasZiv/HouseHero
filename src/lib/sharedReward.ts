import type { RewardRedemption } from './types'

/** This week's points in the home, per person, and what shared requests
 *  (pending or approved) already took - as shared_pot() returns it. */
export interface SharedPot {
  week_start: string
  earned: { user_id: string; points: number }[]
  used: number
}

/** Points still free for a shared reward this week. */
export function potLeft(pot: SharedPot | null): number {
  if (!pot) return 0
  const total = pot.earned.reduce((sum, row) => sum + Math.max(0, row.points), 0)
  return Math.max(0, total - pot.used)
}

/**
 * How approve_redemption() splits a shared cost: everyone who earned points
 * that week gives up round(cost * theirs / total), and the top earner (last,
 * after sorting from smallest) takes the remainder, so the parts always add
 * up to the cost. Ties sort the same way the database does.
 */
export function splitShares(cost: number, earned: SharedPot['earned']): Map<string, number> {
  const rows = earned
    .filter((row) => row.points > 0)
    .sort((a, b) => a.points - b.points || (a.user_id < b.user_id ? 1 : a.user_id > b.user_id ? -1 : 0))
  const total = rows.reduce((sum, row) => sum + row.points, 0)
  const shares = new Map<string, number>()
  if (total <= 0) return shares
  let given = 0
  rows.forEach((row, index) => {
    const share = index < rows.length - 1 ? Math.round((cost * row.points) / total) : cost - given
    given += share
    if (share > 0) shares.set(row.user_id, share)
  })
  return shares
}

/** Points held back by this person's own pending personal requests. A shared
 *  request holds back nobody's own points. */
export function reservedPoints(redemptions: RewardRedemption[], selfId: string | null): number {
  return redemptions
    .filter((r) => r.status === 'pending' && r.requested_by === selfId && (r.kind ?? 'personal') === 'personal')
    .reduce((sum, r) => sum + r.cost, 0)
}
