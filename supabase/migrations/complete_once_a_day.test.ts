import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// 0027 replaces complete_task() to stop two people being credited for the
// same completion. These checks hold it to that, and to changing nothing else.

const read = (name: string) => readFileSync(join(import.meta.dirname ?? __dirname, name), 'utf8')
const functionIn = (sql: string) => /create or replace function public\.complete_task\([\s\S]*?\$\$;/.exec(sql)![0]
const before = functionIn(read('0007_completion_backdate.sql'))
const sql = read('0027_complete_once_a_day.sql')
const after = functionIn(sql)

describe('0027_complete_once_a_day.sql', () => {
  it('only replaces the function, with the same signature', () => {
    const outside = sql.replace(after, '').replace(/--.*$/gm, '').trim()
    expect(outside).toBe('')
    const signature = (fn: string) => fn.slice(0, fn.indexOf('returns'))
    expect(signature(after)).toBe(signature(before))
  })

  it('locks the task before looking at it', () => {
    expect(after).toMatch(/from public\.tasks where id = p_task for update;/)
  })

  it("refuses a second completion only for the caller's own today, before any points", () => {
    expect(after).toMatch(/target\.last_completed_date = p_today and p_today = local_today/)
    expect(after.indexOf('already_completed')).toBeLessThan(after.indexOf('insert into public.task_completions'))
  })

  it('keeps every other line of 0007', () => {
    const lines = new Set(after.split('\n').map((line) => line.trim()))
    const missing = before.split('\n').map((line) => line.trim()).filter((line) => !lines.has(line))
    expect(missing).toEqual(['select * into target from public.tasks where id = p_task;'])
  })
})
