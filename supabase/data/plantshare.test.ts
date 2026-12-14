import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// The one-off scripts that move PlantShare's data into HouseHero. They run
// against the live database by hand, so their safety rails are asserted here.

const here = import.meta.dirname ?? __dirname
const strip = (s: string) => s.replace(/--.*$/gm, '')
const importSql = strip(readFileSync(join(here, 'plantshare_import.sql'), 'utf8'))
const verifySql = strip(readFileSync(join(here, 'plantshare_verify.sql'), 'utf8'))
const accessSql = strip(readFileSync(join(here, 'plants_access_check.sql'), 'utf8'))
const behaviourSql = strip(readFileSync(join(here, 'plants_behaviour_check.sql'), 'utf8'))

describe('plantshare_import.sql', () => {
  it('is one DO block, so it lands whole or not at all', () => {
    expect(importSql.trim().startsWith('do $$')).toBe(true)
    expect(importSql.trim().endsWith('end $$;')).toBe(true)
    expect(importSql.match(/do \$\$/g)).toHaveLength(1)
  })

  it('refuses to run once HouseHero holds plants or waterings PlantShare does not', () => {
    const guard = importSql.indexOf("raise exception 'plants_live")
    const firstDelete = importSql.indexOf('delete from public.plant')
    expect(guard).toBeGreaterThan(-1)
    expect(guard).toBeLessThan(firstDelete)
  })

  it('maps spaces by identical members and stops on any space without exactly one home', () => {
    expect(importSql).toMatch(/array_agg\(user_id order by user_id\) from plantshare\.space_members[\s\S]+=\s+\(select array_agg\(user_id order by user_id\) from public\.space_members/)
    expect(importSql).toContain("raise exception 'space_map")
    expect(importSql.indexOf("raise exception 'space_map")).toBeLessThan(importSql.indexOf('delete from public.plant'))
  })

  it('keeps the original ids', () => {
    expect(importSql).toMatch(/insert into public\.plants \(id,[\s\S]+select p\.id,/)
    expect(importSql).toMatch(/insert into public\.plant_waterings \(id,[\s\S]+select w\.id,/)
  })

  it('copies every PlantShare table that holds user data', () => {
    for (const src of ['plantshare.plants', 'plantshare.watering_events', 'plantshare.plant_snoozes', 'plantshare.notification_log', 'plantshare.profiles']) {
      expect(importSql, src).toContain(`from ${src}`)
    }
  })

  it('never writes to the plantshare schema', () => {
    expect(importSql).not.toMatch(/(insert into|update|delete from) plantshare\./)
  })
})

describe('plantshare_verify.sql', () => {
  it('compares whole rows by key, with only space_id remapped', () => {
    expect(verifySql).toMatch(/to_jsonb\(p\) \|\| jsonb_build_object\('space_id', m\.hh_space\)/)
    expect(verifySql).toMatch(/to_jsonb\(w\) \|\| jsonb_build_object\('space_id', m\.hh_space\)/)
    expect((verifySql.match(/full join/g) ?? []).length).toBe(4)
  })

  it('is read-only', () => {
    expect(verifySql).not.toMatch(/\b(insert|update|delete|truncate|drop|alter)\b/)
  })
})

describe('plants_access_check.sql', () => {
  it('signs in as each person and switches back before writing the result', () => {
    expect(accessSql).toContain("set_config('role', 'authenticated', true)")
    expect(accessSql.indexOf("set_config('role', 'postgres', true)")).toBeLessThan(accessSql.indexOf('insert into plants_access_result'))
  })

  it('touches no real table', () => {
    expect(accessSql).not.toMatch(/(insert into|update|delete from) public\./)
  })
})

describe('plants_behaviour_check.sql', () => {
  it('always ends by raising, so every change it makes is rolled back', () => {
    const body = behaviourSql.trim()
    expect(body.startsWith('do $$')).toBe(true)
    expect(body).toMatch(/raise exception 'ROLLBACK_RESULTS %', results;\s*end \$\$;$/)
    expect(body).not.toMatch(/\bcommit\b/)
  })

  it('goes through the app functions as signed-in people', () => {
    expect(behaviourSql).toContain('public.mark_plant_watered(')
    expect(behaviourSql).toContain('public.undo_last_plant_watering(')
    expect(behaviourSql).toContain("set_config('role','authenticated',true)")
  })

  it('checks every rule the plants tables promise', () => {
    for (const check of ['water:', 'undo_by_other_refused:', 'direct_delete_', 'undo_restores:', 'outsider_refused:', 'departure_clears_snooze:']) {
      expect(behaviourSql).toContain(check)
    }
  })

  it('never touches PlantShare', () => {
    expect(behaviourSql).not.toMatch(/plantshare\./)
  })
})
