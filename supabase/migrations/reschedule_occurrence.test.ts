import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// 0023 adds one function and changes no row by itself. These checks hold it
// to what the weekly board promises: only a member moves a task, never into
// the past, and only due_date is written - the rhythm carries on as before.

const sql = readFileSync(join(import.meta.dirname ?? __dirname, '0023_reschedule_occurrence.sql'), 'utf8')
const code = sql.replace(/--.*$/gm, '')

describe('0023_reschedule_occurrence.sql', () => {
  it('only creates the function - no table change, no row touched outside it', () => {
    expect(code).not.toMatch(/alter table|create table|drop table/i)
    const outsideFunction = code.replace(/\$\$[\s\S]*?\$\$/g, '')
    expect(outsideFunction).not.toMatch(/\bupdate\s+public\./i)
    expect(outsideFunction).not.toMatch(/\bdelete\s+from\b/i)
  })

  it('checks the caller is signed in and a member of the space', () => {
    expect(code).toMatch(/auth\.uid\(\) is null/)
    expect(code).toMatch(/if not public\.is_member\(target\.space_id\)/)
  })

  it('refuses the past, a far future, a finished or time-limited task, and a day after the end date', () => {
    expect(code).toMatch(/p_due < p_today/)
    expect(code).toMatch(/p_today < current_date - 1 or p_today > current_date \+ 1/)
    expect(code).toMatch(/p_due > p_today \+ 365/)
    expect(code).toMatch(/target\.is_done or target\.task_type = 'time_limited'/)
    expect(code).toMatch(/p_due > target\.end_date/)
  })

  it('writes due_date and nothing else, so the interval and weekdays stay as they were', () => {
    const updates = [...code.matchAll(/update public\.tasks set ([^;]*?) where/g)].map((m) => m[1].trim())
    expect(updates).toEqual(['due_date = p_due'])
    expect(code).not.toMatch(/interval_days\s*=|weekly_days\s*=|occurrences_completed\s*=|last_completed/)
  })

  it('is only callable when signed in', () => {
    expect(code).toMatch(/revoke execute on function public\.reschedule_occurrence\(uuid, date, date\) from public, anon/)
    expect(code).toMatch(/grant execute on function public\.reschedule_occurrence\(uuid, date, date\) to authenticated/)
  })
})
