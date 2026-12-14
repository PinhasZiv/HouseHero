import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// 0020_plant_reminders.sql: the switch, the trial-run records and the
// comparison for stage 3 of the PlantShare merge. All of it is server-only,
// and the refresh must stay exactly the import script that was verified in
// stage 1, so both are asserted on the files.

const here = import.meta.dirname ?? __dirname
const strip = (s: string) => s.replace(/--.*$/gm, '')
const sql = readFileSync(join(here, '0020_plant_reminders.sql'), 'utf8')
const code = strip(sql)
const importSql = readFileSync(join(here, '..', 'data', 'plantshare_import.sql'), 'utf8')

const TABLES = ['plant_reminder_control', 'plant_reminder_shadow', 'plant_snooze_shadow']
const FUNCTIONS = ['plants_resync_from_plantshare()', 'plant_shadow_report(date)']

/** The text between a `$$` opener and its closer, comments and blank space flattened. */
const normalise = (s: string) => strip(s).replace(/\s+/g, ' ').trim()

describe('0020_plant_reminders.sql', () => {
  it('creates the switch and the two trial-run tables', () => {
    const created = [...code.matchAll(/create table if not exists public\.(\w+)/g)].map((m) => m[1])
    expect(created.sort()).toEqual([...TABLES].sort())
  })

  it('starts with the switch off, and allows only off, shadow and live', () => {
    expect(code).toMatch(/mode\s+text not null default 'off' check \(mode in \('off', 'shadow', 'live'\)\)/)
    expect(code).toMatch(/insert into public\.plant_reminder_control \(id\) values \(true\) on conflict \(id\) do nothing/)
    // A single row: the primary key is a boolean that must be true.
    expect(code).toMatch(/id\s+boolean primary key default true check \(id\)/)
  })

  it('keeps every new table server-only', () => {
    for (const table of TABLES) {
      expect(code, table).toMatch(new RegExp(`alter table public\\.${table}\\s+enable row level security`))
    }
    expect(code).not.toMatch(/create policy/)
    expect(code).toMatch(/revoke all on public\.plant_reminder_control, public\.plant_reminder_shadow,\s+public\.plant_snooze_shadow from anon, authenticated/)
  })

  it('lets only the server run the refresh and the comparison', () => {
    for (const fn of FUNCTIONS) {
      expect(code, fn).toContain(`revoke execute on function public.${fn} from public, anon, authenticated`)
      expect(code, fn).toContain(`grant execute on function public.${fn} to service_role`)
    }
  })

  it('refreshes the copy with exactly the stage 1 import script, guard included', () => {
    const fn = sql.match(/create or replace function public\.plants_resync_from_plantshare\(\)[\s\S]*?as \$\$\n([\s\S]*?)\nend \$\$;/)?.[1]
    const block = importSql.match(/^do \$\$\n([\s\S]*?)\nend \$\$;/m)?.[1]
    expect(fn).toBeTruthy()
    expect(block).toBeTruthy()
    expect(normalise(fn ?? '')).toBe(normalise(block ?? ''))
    expect(fn).toContain("raise exception 'plants_live")
  })

  it('gives every delete in the refresh a WHERE clause, which the API requires', () => {
    // Called through the API (rpc), Supabase's safeupdate refuses a DELETE
    // with no WHERE clause - the first trial run failed exactly so.
    const fn = sql.match(/create or replace function public\.plants_resync_from_plantshare\(\)[\s\S]*?\nend \$\$;/)?.[0] ?? ''
    const deletes = strip(fn).match(/delete from [^;]+;/g) ?? []
    expect(deletes.length).toBe(5)
    for (const statement of deletes) expect(statement, statement).toMatch(/ where /)
  })

  it('records one trial decision per person per day, like notification_log', () => {
    const shadow = code.match(/create table if not exists public\.plant_reminder_shadow \(([\s\S]*?)\n\);/)?.[1] ?? ''
    expect(shadow).toMatch(/primary key \(user_id, local_date\)/)
    expect(shadow).toMatch(/kind\s+text not null check \(kind in \('due', 'none'\)\)/)
  })

  it('matches a person only when both sides agree on the kind and the count', () => {
    expect(code).toMatch(/coalesce\(ps\.kind = hh\.kind and ps\.plant_count = hh\.plant_count, false\)/)
    // A full join, so a reminder only one side would send still shows up.
    expect(code).toMatch(/full join \(select \* from public\.plant_reminder_shadow where local_date = p_date\) hh/)
  })

  it('runs a minute after each quarter hour, against send-plant-reminders', () => {
    expect(code).toMatch(/cron\.schedule\(\s+'househero-plant-reminders',\s+'1,16,31,46 \* \* \* \*'/)
    expect(code).toContain("replace(functions_url, '/send-reminders', '/send-plant-reminders')")
    expect(code).toContain("perform cron.unschedule('househero-plant-reminders')")
  })
})
