import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// 0017_workouts.sql is personal data: how someone's knee felt, what they
// lifted. The rule is that only its owner can ever read or write a row, and
// that nothing ties it to a space, so the people someone shares a space with
// cannot reach it. These checks read the migration itself, because a missing
// policy fails silently - Postgres happily serves a table with RLS switched
// off to every signed-in user.

const sql = readFileSync(join(import.meta.dirname ?? __dirname, '0017_workouts.sql'), 'utf8')
const code = sql.replace(/--.*$/gm, '')

const TABLES = [
  'workout_settings',
  'workout_climbs',
  'workout_sessions',
  'workout_exercise_logs',
  'workout_measurements',
  'workout_video_links',
]

describe('0017_workouts.sql', () => {
  it('creates exactly the six workout tables', () => {
    const created = [...code.matchAll(/create table if not exists public\.(\w+)/g)].map((m) => m[1])
    expect(created.sort()).toEqual([...TABLES].sort())
  })

  it('switches on RLS for every table', () => {
    const looped = code.match(/foreach tbl in array array\[([^\]]+)\]/)?.[1] ?? ''
    for (const table of TABLES) {
      const direct = code.includes(`alter table public.${table} enable row level security`)
      expect(direct || looped.includes(`'${table}'`), table).toBe(true)
    }
    expect(code).toContain("execute format('alter table public.%I enable row level security', tbl)")
  })

  it('limits every policy to the row owner, for reading and for writing', () => {
    expect(code).toMatch(/using \(user_id = \(select auth\.uid\(\)\)\)\s+with check \(user_id = \(select auth\.uid\(\)\)\)/)
    expect(code).toMatch(/workout_exercise_logs_own[\s\S]+using \(user_id = \(select auth\.uid\(\)\)\)[\s\S]+with check \(\s*user_id = \(select auth\.uid\(\)\)/)
  })

  it('checks that an exercise row hangs off one of the owner own sessions', () => {
    expect(code).toMatch(/s\.id = session_id and s\.user_id = \(select auth\.uid\(\)\)/)
  })

  it('never ties workout data to a space or to the household helpers', () => {
    expect(code).not.toMatch(/space_id|is_member|shares_space_with|points/)
  })

  it('keeps anonymous visitors out of every table', () => {
    expect(code).toContain("execute format('revoke all on public.%I from anon', tbl)")
    expect(code).toContain('revoke all on public.workout_exercise_logs from anon')
  })

  it('has no policy that opens rows to everyone', () => {
    expect(code).not.toMatch(/using \(true\)|with check \(true\)/)
  })

  it('never sends a reminder at a guessed hour', () => {
    expect(code).toMatch(/reminder_hour\s+smallint check/)
    expect(code).not.toMatch(/reminder_hour\s+smallint[^,]*default/)
  })

  it('is safe to run again', () => {
    expect(code).not.toMatch(/create table (?!if not exists)/)
    expect(code).not.toMatch(/create index (?!if not exists)/)
    const policies = code.match(/create policy/g) ?? []
    const guards = code.match(/if not exists \(\s*select 1 from pg_policies/g) ?? []
    expect(guards.length).toBe(policies.length)
  })
})

// Ski training moved to SkiHero, so 0021 takes the tables away again. It has
// to remove every workout table that 0017 and 0018 made, and nothing else.
describe('0021_drop_workouts.sql', () => {
  const dir = import.meta.dirname ?? __dirname
  const strip = (s: string) => s.replace(/--.*$/gm, '')
  const made = ['0017_workouts.sql', '0018_workout_reminders.sql'].flatMap((f) =>
    [...strip(readFileSync(join(dir, f), 'utf8')).matchAll(/create table if not exists public\.(\w+)/g)].map((m) => m[1]),
  )
  const drop = strip(readFileSync(join(dir, '0021_drop_workouts.sql'), 'utf8'))
  const dropped = [...(drop.match(/drop table if exists([\s\S]*?);/)?.[1] ?? '').matchAll(/public\.(\w+)/g)].map((m) => m[1])

  it('drops every table that 0017 and 0018 created, and no other', () => {
    expect(made).toHaveLength(7)
    expect([...dropped].sort()).toEqual([...made].sort())
  })

  it('only ever drops workout tables', () => {
    for (const table of dropped) expect(table.startsWith('workout_'), table).toBe(true)
    expect(drop.match(/drop /g)).toHaveLength(1)
    expect(drop).not.toMatch(/delete from|truncate|drop schema|drop function|alter table/)
  })

  it('is safe to run again', () => {
    expect(drop).toMatch(/drop table if exists/)
  })
})
