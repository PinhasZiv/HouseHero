import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// 0030: a shared reward uses everyone's points together, whenever they were
// earned - not only this week's. These checks hold it to that: no row or
// table changes, a request fits in what everyone can spend less pending
// shared requests, approval is still someone else's, and approval takes the
// cost in proportion to what each can spend, never more than that.

const sql = readFileSync(join(import.meta.dirname ?? __dirname, '0030_shared_reward_balance.sql'), 'utf8')
const code = sql.replace(/--.*$/gm, '')
const functions = [...code.matchAll(/\$\$([\s\S]*?)\$\$/g)].map((m) => m[1])
const outside = code.replace(/\$\$[\s\S]*?\$\$/g, '')
const fn = (marker: string) => functions.find((f) => f.includes(marker))!

describe('0030_shared_reward_balance.sql', () => {
  it('changes no table or row, and replaces functions only', () => {
    expect(code).not.toMatch(/create table|alter table|\bdrop /i)
    expect(outside).not.toMatch(/\b(update|insert into|delete from)\s+public\./i)
  })

  it('counts what each member can spend now, after their own pending personal requests', () => {
    const spendable = fn('greatest(0, p.spendable_points')
    expect(spendable).toMatch(/r\.status = 'pending' and r\.kind = 'personal'/)
    expect(spendable).not.toMatch(/completed_on|week_start/)
    // Only the other functions use it, never a client directly.
    expect(code).toMatch(/revoke execute on function public\.member_spendable\(uuid\) from public, anon, authenticated/)
  })

  it('accepts a shared request when everyone\'s points together, less pending shared requests, cover it', () => {
    const request = fn("'not_shared'")
    expect(request).toMatch(/sum\(points\), 0\) into pool from public\.member_spendable\(target\.space_id\)/)
    expect(request).toMatch(/kind = 'shared' and status = 'pending'/)
    expect(request).toMatch(/if pool - held < target\.cost then\s+raise exception 'insufficient_points'/)
    expect(request).not.toMatch(/task_completions/)
    expect(request).toMatch(/from public\.spaces where id = target\.space_id for update/)
  })

  it('approval is still only for someone other than the requester', () => {
    const approve = fn('cannot_approve_own_request')
    expect(approve).toMatch(/if target\.requested_by = auth\.uid\(\) then\s+raise exception 'cannot_approve_own_request'/)
  })

  it('takes a shared cost in proportion to what each can spend, never more than they have', () => {
    const approve = fn('cannot_approve_own_request')
    expect(approve).toMatch(/from public\.member_spendable\(target\.space_id\) m\s+where m\.points > 0/)
    expect(approve).toMatch(/if total < target\.cost then\s+raise exception 'insufficient_points'/)
    expect(approve).toMatch(/shares\[k\] := \(target\.cost::bigint \* avail\[k\] \/ total\)::int/)
    expect(approve).toMatch(/if shares\[k\] < avail\[k\] then/)
    expect(approve).toMatch(/set spendable_points = spendable_points - shares\[k\] where id = ids\[k\]/)
    expect(approve).toMatch(/shares = v_shares/)
    expect(approve).not.toMatch(/task_completions/)
  })

  it('is callable only when signed in', () => {
    for (const signature of ['shared_balance\\(uuid\\)', 'request_shared_redemption\\(uuid, date\\)', 'approve_redemption\\(uuid\\)']) {
      expect(code).toMatch(new RegExp(`revoke execute on function public\\.${signature} from public, anon`))
      expect(code).toMatch(new RegExp(`grant execute on function public\\.${signature} to authenticated`))
    }
  })
})
