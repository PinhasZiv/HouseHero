import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ROOMS } from '../../src/lib/rooms'

// 0022 only adds two optional columns. These checks keep it that way: no
// default that would quietly fill every existing task, no NOT NULL, no row
// updated, and the same list of rooms the app offers.

const sql = readFileSync(join(import.meta.dirname ?? __dirname, '0022_task_room_duration.sql'), 'utf8')
const code = sql.replace(/--.*$/gm, '')

describe('0022_task_room_duration.sql', () => {
  it('adds room and duration_minutes as nullable columns without defaults', () => {
    expect(code).toMatch(/add column if not exists room text;/)
    expect(code).toMatch(/add column if not exists duration_minutes smallint;/)
    expect(code).not.toMatch(/not null/i)
    expect(code).not.toMatch(/\bdefault\b/i)
  })

  it('changes no existing row', () => {
    expect(code).not.toMatch(/\bupdate\s+public\./i)
    expect(code).not.toMatch(/\bdelete\s+from\b/i)
  })

  it('accepts exactly the rooms the app offers', () => {
    const listed = code.match(/room in \(([^)]*)\)/)?.[1] ?? ''
    const inSql = [...listed.matchAll(/'(\w+)'/g)].map((m) => m[1])
    expect(inSql.sort()).toEqual([...ROOMS].sort())
  })

  it('keeps a duration between 1 minute and 8 hours', () => {
    expect(code).toMatch(/duration_minutes between 1 and 480/)
  })
})
