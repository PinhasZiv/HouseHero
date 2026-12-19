import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// 0025 adds "the soil is still moist". These checks hold it to its promise:
// one new table, nothing existing touched, rows only through the functions,
// a two-day delay that logs no watering, and an undo that is the checker's
// own and only while nothing happened since.

const sql = readFileSync(join(import.meta.dirname ?? __dirname, '0025_plant_checks.sql'), 'utf8')
const code = sql.replace(/--.*$/gm, '')
const functions = [...code.matchAll(/\$\$([\s\S]*?)\$\$/g)].map((m) => m[1])
const outside = code.replace(/\$\$[\s\S]*?\$\$/g, '')

describe('0025_plant_checks.sql', () => {
  it('adds one table and changes no existing row or table', () => {
    expect([...code.matchAll(/create table/gi)]).toHaveLength(1)
    expect(code).not.toMatch(/alter table public\.(plants|plant_waterings|tasks)\b/i)
    expect(code).not.toMatch(/\bdrop (table|column)/i)
    expect(outside).not.toMatch(/\b(update|insert into|delete from)\s+public\./i)
  })

  it('lets members read their home\'s checks and nobody write them directly', () => {
    expect(code).toMatch(/alter table public\.plant_checks enable row level security/)
    expect(code).toMatch(/create policy plant_checks_select on public\.plant_checks for select\s+using \(public\.is_member\(space_id\)\)/)
    expect(code).not.toMatch(/create policy \w+ on public\.plant_checks for (insert|update|delete|all)/)
    expect(code).toMatch(/revoke insert, update, delete on public\.plant_checks from authenticated/)
    expect(code).toMatch(/revoke all on public\.plant_checks from anon/)
  })

  it('puts a due plant off by two days from today, and logs no watering', () => {
    const mark = functions.find((f) => f.includes('insert into public.plant_checks'))!
    expect(code).toMatch(/select 2::smallint/)
    expect(mark).toMatch(/set next_due_date = p_today \+ public\.plant_check_delay_days\(\)/)
    expect(mark).toMatch(/if target\.next_due_date > p_today then\s+raise exception 'not_due'/)
    expect(mark).toMatch(/p_today < current_date - 1 or p_today > current_date \+ 1/)
    expect(mark).toMatch(/if not public\.is_member\(target\.space_id\)/)
    expect(mark).not.toMatch(/plant_waterings|last_watered/)
  })

  it('undoes only the caller\'s own latest check, and not after a watering', () => {
    const undo = functions.find((f) => f.includes('nothing_to_undo'))!
    expect(undo).toMatch(/checked\.user_id <> auth\.uid\(\)/)
    expect(undo).toMatch(/w\.created_at > checked\.created_at/)
    expect(undo).toMatch(/set next_due_date = checked\.prev_next_due_date/)
  })

  it('is callable only when signed in', () => {
    expect(code).toMatch(/revoke execute on function public\.mark_plant_still_moist\(uuid, date\) from public, anon/)
    expect(code).toMatch(/grant execute on function public\.mark_plant_still_moist\(uuid, date\) to authenticated/)
    expect(code).toMatch(/revoke execute on function public\.undo_plant_check\(uuid\) from public, anon/)
  })
})
