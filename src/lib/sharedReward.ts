import type { RewardRedemption } from './types'

/** What each member of the home can spend now (their points, less their own
 *  pending personal requests), and what pending shared requests already
 *  hold - as shared_balance() returns it. */
export interface SharedBalance {
  members: { user_id: string; points: number }[]
  held: number
}

/** Points the home can still put toward a shared reward, whenever they were
 *  earned. */
export function poolLeft(balance: SharedBalance | null): number {
  if (!balance) return 0
  const total = balance.members.reduce((sum, row) => sum + Math.max(0, row.points), 0)
  return Math.max(0, total - balance.held)
}

/**
 * How approve_redemption() splits a shared cost: in proportion to what each
 * person can spend. Each gets the whole-number part of their share, and the
 * points left over go one at a time, from whoever can spend the most, to
 * those with room. Nobody gives more than they can spend, and the parts add
 * up to the cost. Ties sort the same way the database does.
 */
export function splitShares(cost: number, members: SharedBalance['members']): Map<string, number> {
  const rows = members
    .filter((row) => row.points > 0)
    .sort((a, b) => b.points - a.points || (a.user_id < b.user_id ? -1 : a.user_id > b.user_id ? 1 : 0))
  const total = rows.reduce((sum, row) => sum + row.points, 0)
  const shares = new Map<string, number>()
  if (total < cost || rows.length === 0) return shares
  const parts = rows.map((row) => Math.floor((cost * row.points) / total))
  let left = cost - parts.reduce((sum, part) => sum + part, 0)
  for (let k = 0; left > 0; k = (k + 1) % rows.length) {
    if (parts[k] < rows[k].points) {
      parts[k] += 1
      left -= 1
    }
  }
  rows.forEach((row, k) => {
    if (parts[k] > 0) shares.set(row.user_id, parts[k])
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
