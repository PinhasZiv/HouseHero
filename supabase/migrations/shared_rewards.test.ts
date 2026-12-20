import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// 0026 adds shared rewards. These checks hold it to its promises: existing
// rewards and requests stay personal and behave as before, a shared request
// has to fit in this week's points left after other shared requests, only
// someone else approves, and approval takes the cost from everyone in
// proportion to what they earned that week.

const sql = readFileSync(join(import.meta.dirname ?? __dirname, '0026_shared_rewards.sql'), 'utf8')
const code = sql.replace(/--.*$/gm, '')
const functions = [...code.matchAll(/\$\$([\s\S]*?)\$\$/g)].map((m) => m[1])
const outside = code.replace(/\$\$[\s\S]*?\$\$/g, '')
const fn = (marker: string) => functions.find((f) => f.includes(marker))!

describe('0026_shared_rewards.sql', () => {
  it('adds columns whose defaults keep every existing row personal, and drops nothing', () => {
    expect(code).toMatch(/alter table public\.rewards add column if not exists kind text not null default 'personal'/)
    expect(code).toMatch(/alter table public\.reward_redemptions add column if not exists kind text not null default 'personal'/)
    expect(code).toMatch(/check \(kind in \('personal', 'shared'\)\)/)
    expect(code).not.toMatch(/create table/i)
    expect(code).not.toMatch(/\bdrop (table|column|function)/i)
    expect(outside).not.toMatch(/\b(update|insert into|delete from)\s+public\./i)
  })

  it('weeks start on Sunday, like the house balance on the stats screen', () => {
    expect(code).toMatch(/select d - extract\(dow from d\)::int/)
  })

  it('keeps personal requests as they were, apart from turning shared rewards away', () => {
    const personal = fn("'shared_reward'")
    expect(personal).toMatch(/if target\.kind = 'shared' then\s+raise exception 'shared_reward'/)
    // A pending shared request holds back nobody's own points.
    expect(personal).toMatch(/status = 'pending' and kind = 'personal'/)
    expect(personal).toMatch(/if coalesce\(balance, 0\) - reserved < target\.cost then\s+raise exception 'insufficient_points'/)
  })

  it('accepts a shared request only from a member, for this week, when the points left cover it', () => {
    const shared = fn("'not_shared'")
    expect(shared).toMatch(/if auth\.uid\(\) is null/)
    expect(shared).toMatch(/if not public\.is_member\(target\.space_id\)/)
    expect(shared).toMatch(/p_today < current_date - 1 or p_today > current_date \+ 1/)
    expect(shared).toMatch(/completed_on between ws and ws \+ 6/)
    expect(shared).toMatch(/kind = 'shared' and week_start = ws and status in \('pending', 'approved'\)/)
    expect(shared).toMatch(/if earned - used < target\.cost then\s+raise exception 'insufficient_points'/)
    // Two requests at once can't both spend the same week.
    expect(shared).toMatch(/from public\.spaces where id = target\.space_id for update/)
    expect(shared).toMatch(/'shared', ws\)/)
  })

  it('approval is still only for someone other than the requester', () => {
    const approve = fn('cannot_approve_own_request')
    expect(approve).toMatch(/if target\.requested_by = auth\.uid\(\) then\s+raise exception 'cannot_approve_own_request'/)
    expect(approve).toMatch(/if target\.status <> 'pending'/)
  })

  it('takes a shared cost from everyone in proportion, and records who gave how much', () => {
    const approve = fn('cannot_approve_own_request')
    expect(approve).toMatch(/share := round\(target\.cost::numeric \* m\.points \/ total\)::int/)
    // The top earner, last in the loop, takes the remainder, so the shares
    // always add up to the cost exactly.
    expect(approve).toMatch(/order by sum\(c\.points_awarded\) asc/)
    expect(approve).toMatch(/share := target\.cost - given/)
    expect(approve).toMatch(/if coalesce\(balance, 0\) < share then\s+raise exception 'insufficient_points'/)
    expect(approve).toMatch(/set spendable_points = spendable_points - share where id = m\.user_id/)
    expect(approve).toMatch(/shares = v_shares/)
    // Only people still in the home count.
    expect(approve).toMatch(/join public\.space_members sm/)
  })

  it('splits as the plan says: 60 and 40 points this week give 30 and 20 of a 50-point reward', () => {
    // The same arithmetic the function does, so the rule is readable here.
    const split = (cost: number, earned: number[]) => {
      const sorted = [...earned].sort((a, b) => a - b)
      const total = sorted.reduce((sum, p) => sum + p, 0)
      let given = 0
      return sorted.map((points, i) => {
        const share = i < sorted.length - 1 ? Math.round((cost * points) / total) : cost - given
        given += share
        return share
      })
    }
    expect(split(50, [60, 40])).toEqual([20, 30])
    expect(split(7, [1, 1, 1]).reduce((a, b) => a + b)).toBe(7)
  })

  it('is callable only when signed in', () => {
    for (const signature of [
      'week_start_of\\(date\\)',
      'shared_pot\\(uuid, date\\)',
      'request_redemption\\(uuid\\)',
      'request_shared_redemption\\(uuid, date\\)',
      'approve_redemption\\(uuid\\)',
    ]) {
      expect(code).toMatch(new RegExp(`revoke execute on function public\\.${signature} from public, anon`))
      expect(code).toMatch(new RegExp(`grant execute on function public\\.${signature} to authenticated`))
    }
  })
})
