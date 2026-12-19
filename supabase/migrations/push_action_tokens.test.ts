import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// 0024 lets a notification's "Done" button mark a task done. These checks
// hold it to what stage 5 promises: a token works once, only the service role
// can call it, nothing changes when the task moved on since the push, and the
// completion goes through complete_task like any other.

const sql = readFileSync(join(import.meta.dirname ?? __dirname, '0024_push_action_tokens.sql'), 'utf8')
const code = sql.replace(/--.*$/gm, '')
const body = code.match(/\$\$([\s\S]*?)\$\$/)?.[1] ?? ''

describe('0024_push_action_tokens.sql', () => {
  it('adds one table and changes no existing row', () => {
    expect([...code.matchAll(/create table/gi)]).toHaveLength(1)
    expect(code).not.toMatch(/alter table public\.(tasks|task_completions|profiles)/i)
    expect(code).not.toMatch(/drop /i)
    const outsideFunction = code.replace(/\$\$[\s\S]*?\$\$/g, '')
    expect(outsideFunction).not.toMatch(/\b(update|insert into|delete from)\s+public\./i)
  })

  it('makes each token single use by its primary key, before anything else happens', () => {
    expect(code).toMatch(/jti text primary key/)
    const insertAt = body.indexOf('insert into public.push_action_tokens')
    expect(insertAt).toBeGreaterThan(-1)
    expect(insertAt).toBeLessThan(body.indexOf('select * into target'))
    expect(insertAt).toBeLessThan(body.indexOf('complete_task('))
  })

  it('keeps the token table away from the app', () => {
    expect(code).toMatch(/alter table public\.push_action_tokens enable row level security/)
    expect(code).not.toMatch(/create policy/i)
    expect(code).toMatch(/revoke all on table public\.push_action_tokens from public, anon, authenticated/)
  })

  it('is callable only by the service role', () => {
    expect(code).toMatch(/revoke execute on function public\.complete_task_from_push\(text, uuid, uuid, date\) from public, anon, authenticated/)
    expect(code).toMatch(/grant execute on function public\.complete_task_from_push\(text, uuid, uuid, date\) to service_role/)
  })

  it('changes nothing when the task was done, moved or is not due yet', () => {
    expect(body).toMatch(/target\.is_done or target\.due_date is distinct from p_due/)
    expect(body).toMatch(/target\.due_date > local_today/)
    expect([...body.matchAll(/'already_handled'/g)]).toHaveLength(2)
  })

  it("completes through complete_task, as the token's person and only for this transaction", () => {
    expect(body).toMatch(/set_config\('request\.jwt\.claim\.sub', p_user::text, true\)/)
    expect(body).toMatch(/perform public\.complete_task\(p_task, local_today\)/)
    expect(body).not.toMatch(/\bupdate public\./)
    expect(body).not.toMatch(/insert into public\.task_completions/)
  })
})
