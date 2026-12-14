import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// 0019_plants.sql brings PlantShare's tables into HouseHero. A missing policy
// fails silently (Postgres serves a table without RLS to every signed-in
// user), so the rules are asserted on the migration itself. The same rules
// are checked against the live database by supabase/data/plants_access_check.sql.

const sql = readFileSync(join(import.meta.dirname ?? __dirname, '0019_plants.sql'), 'utf8')
const code = sql.replace(/--.*$/gm, '')

const TABLES = ['plants', 'plant_waterings', 'plant_snoozes', 'plant_notification_log']

describe('0019_plants.sql', () => {
  it('creates exactly the four plant tables', () => {
    const created = [...code.matchAll(/create table if not exists public\.(\w+)/g)].map((m) => m[1])
    expect(created.sort()).toEqual([...TABLES].sort())
  })

  it('keeps every PlantShare column, so rows can be copied and compared one for one', () => {
    const plants = code.match(/create table if not exists public\.plants \(([\s\S]*?)\n\);/)?.[1] ?? ''
    for (const col of ['id', 'space_id', 'name', 'period_days', 'next_due_date', 'last_watered_date', 'last_watered_by', 'notes', 'created_by', 'created_at']) {
      expect(plants, col).toMatch(new RegExp(`^\\s+${col}\\s`, 'm'))
    }
    const waterings = code.match(/create table if not exists public\.plant_waterings \(([\s\S]*?)\n\);/)?.[1] ?? ''
    for (const col of ['id', 'plant_id', 'space_id', 'user_id', 'watered_on', 'prev_next_due_date', 'prev_last_watered_date', 'prev_last_watered_by', 'created_at']) {
      expect(waterings, col).toMatch(new RegExp(`^\\s+${col}\\s`, 'm'))
    }
  })

  it('switches on RLS for every table', () => {
    for (const table of TABLES) {
      expect(code, table).toMatch(new RegExp(`alter table public\\.${table}\\s+enable row level security`))
    }
  })

  it('lets only members of the home see and change its plants', () => {
    expect(code).toMatch(/plants_select on public\.plants for select\s+using \(public\.is_member\(space_id\)\)/)
    expect(code).toMatch(/plants_update on public\.plants for update\s+using \(public\.is_member\(space_id\)\) with check \(public\.is_member\(space_id\)\)/)
    expect(code).toMatch(/plants_delete on public\.plants for delete\s+using \(public\.is_member\(space_id\)\)/)
    expect(code).toMatch(/plants_insert[\s\S]+?is_member\(space_id\) and created_by = \(select auth\.uid\(\)\)/)
  })

  it('writes waterings only through the two functions, never directly', () => {
    expect(code).not.toMatch(/on public\.plant_waterings for (insert|update|delete)/)
    expect(code).toContain('revoke insert, update, delete on public.plant_waterings from authenticated')
  })

  it('lets only whoever watered undo it', () => {
    expect(code).toMatch(/if event\.user_id <> auth\.uid\(\) then\s+raise exception 'not_your_watering'/)
  })

  it('checks membership inside both functions', () => {
    const fns = code.split('create or replace function').slice(1)
    for (const name of ['mark_plant_watered', 'undo_last_plant_watering']) {
      const fn = fns.find((f) => f.includes(`public.${name}(`)) ?? ''
      expect(fn, name).toContain("raise exception 'not_a_member'")
    }
  })

  it('counts the next watering from the day it was actually watered', () => {
    expect(code).toContain('next_due_date     = p_today + target.period_days')
  })

  it('keeps snoozes personal', () => {
    for (const op of ['select', 'insert', 'update', 'delete']) {
      expect(code, op).toMatch(new RegExp(`plant_snoozes_${op} on public\\.plant_snoozes for ${op}[\\s\\S]+?user_id = \\(select auth\\.uid\\(\\)\\)`))
    }
  })

  it('clears a departed member\'s snoozes, so a snooze cannot remind them later', () => {
    expect(code).toMatch(/after delete on public\.space_members\s+for each row execute function public\.clear_departed_member_plant_snoozes\(\)/)
  })

  it('keeps the notification log server-only', () => {
    expect(code).not.toMatch(/on public\.plant_notification_log for/)
    expect(code).toContain('revoke all on public.plant_notification_log from authenticated')
  })

  it('keeps anonymous visitors out', () => {
    expect(code).toMatch(/revoke all on public\.plants, public\.plant_waterings, public\.plant_snoozes,\s+public\.plant_notification_log from anon/)
    expect(code).toContain('revoke execute on function public.mark_plant_watered(uuid, date) from public, anon')
    expect(code).toContain('revoke execute on function public.undo_last_plant_watering(uuid) from public, anon')
  })

  it('has no policy that opens rows to everyone', () => {
    expect(code).not.toMatch(/using \(true\)|with check \(true\)/)
  })

  it('touches no existing HouseHero table except adding the reminder time to profiles', () => {
    const altered = [...code.matchAll(/alter table public\.(\w+)/g)].map((m) => m[1])
    expect(new Set(altered)).toEqual(new Set(['profiles', ...TABLES]))
    expect(code).not.toMatch(/drop (table|column)/)
  })
})
