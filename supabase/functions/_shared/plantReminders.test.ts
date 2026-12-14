import { describe, expect, it } from 'vitest'
import {
  inReminderWindow,
  isPlantReminderMode,
  planPlantReminders,
  plantReminderPayload,
  type PlantReminderInput,
  type ReminderPlant,
  type ReminderProfile,
} from './plantReminders.ts'

// The evening plant reminder's decisions, PlantShare's rules one for one.
// 17:00 UTC is 19:00 in Jerusalem in winter.

const AT_SEVEN = new Date('2026-01-10T17:00:00Z')

const DANA: ReminderProfile = {
  id: 'dana',
  timezone: 'Asia/Jerusalem',
  language: 'he',
  plant_reminder_hour: 19,
  plant_reminder_minute: 0,
}

function plant(id: string, overrides: Partial<ReminderPlant> = {}): ReminderPlant {
  return {
    id,
    space_id: 'home',
    name: id,
    period_days: 3,
    next_due_date: '2026-01-10',
    last_watered_date: null,
    ...overrides,
  }
}

function input(overrides: Partial<PlantReminderInput> = {}, plants: ReminderPlant[] = [plant('basil')]): PlantReminderInput {
  const plantsBySpace = new Map<string, ReminderPlant[]>()
  for (const p of plants) plantsBySpace.set(p.space_id, [...(plantsBySpace.get(p.space_id) ?? []), p])
  return {
    profiles: [DANA],
    reachable: new Set(['dana']),
    spacesByUser: new Map([['dana', ['home']]]),
    plantsBySpace,
    spaceNames: new Map([
      ['home', 'בית'],
      ['office', 'משרד'],
    ]),
    now: AT_SEVEN,
    windowMinutes: 60,
    ...overrides,
  }
}

describe('inReminderWindow', () => {
  it('opens at the chosen time and stays open for the window', () => {
    expect(inReminderWindow(DANA, new Date('2026-01-10T16:59:00Z'), 60)).toBe(false)
    expect(inReminderWindow(DANA, new Date('2026-01-10T17:00:00Z'), 60)).toBe(true)
    expect(inReminderWindow(DANA, new Date('2026-01-10T17:59:00Z'), 60)).toBe(true)
    expect(inReminderWindow(DANA, new Date('2026-01-10T18:00:00Z'), 60)).toBe(false)
  })

  it("follows the person's own time and time zone", () => {
    const late = { ...DANA, plant_reminder_hour: 20, plant_reminder_minute: 30 }
    expect(inReminderWindow(late, new Date('2026-01-10T18:15:00Z'), 60)).toBe(false)
    expect(inReminderWindow(late, new Date('2026-01-10T18:30:00Z'), 60)).toBe(true)
    const london = { ...DANA, timezone: 'Europe/London' }
    expect(inReminderWindow(london, AT_SEVEN, 60)).toBe(false)
    expect(inReminderWindow(london, new Date('2026-01-10T19:00:00Z'), 60)).toBe(true)
  })
})

describe('planPlantReminders', () => {
  it('decides once in the window, about every due plant', () => {
    const [decision] = planPlantReminders(input())
    expect(decision).toMatchObject({ userId: 'dana', localDate: '2026-01-10', localMinutes: 19 * 60, kind: 'due' })
    expect(decision.plants.map((p) => p.id)).toEqual(['basil'])
    expect(decision.message).toEqual({ title: 'הגיע הזמן להשקות · צמח אחד', body: 'basil' })
  })

  it('checks nobody outside their window', () => {
    expect(planPlantReminders(input({ now: new Date('2026-01-10T16:45:00Z') }))).toEqual([])
    expect(planPlantReminders(input({ now: new Date('2026-01-10T18:00:00Z') }))).toEqual([])
  })

  it('skips anyone with nowhere to push to, as PlantShare did', () => {
    expect(planPlantReminders(input({ reachable: new Set() }))).toEqual([])
  })

  it("records a 'none' day when nothing is due, so it is not checked again", () => {
    const [decision] = planPlantReminders(input({}, [plant('basil', { next_due_date: '2026-01-12' })]))
    expect(decision).toMatchObject({ kind: 'none', plants: [], message: null })
    expect(plantReminderPayload(decision)).toBeNull()
  })

  it('leaves out a plant already watered tonight, by anyone', () => {
    const [decision] = planPlantReminders(
      input({}, [plant('basil', { last_watered_date: '2026-01-10' }), plant('mint')]),
    )
    expect(decision.plants.map((p) => p.id)).toEqual(['mint'])
  })

  it('warns on late days 1 to 3, then goes quiet about that plant', () => {
    const late = (days: number) => plant(`late${days}`, { next_due_date: `2026-01-${String(10 - days).padStart(2, '0')}` })
    const [decision] = planPlantReminders(input({}, [late(1), late(3), late(4), late(2)]))
    expect(decision.plants.map((p) => [p.id, p.daysLate])).toEqual([
      ['late3', 3],
      ['late2', 2],
      ['late1', 1],
    ])
    expect(decision.message?.title).toBe('איחור של 3 ימים · 3 צמחים')
  })

  it('covers every home, naming each only when there is more than one', () => {
    const plants = [plant('basil'), plant('fern', { space_id: 'office' })]
    const one = planPlantReminders(input({}, plants))[0]
    expect(one.plants.map((p) => p.id)).toEqual(['basil'])
    expect(one.message?.body).toBe('basil')

    const both = planPlantReminders(input({ spacesByUser: new Map([['dana', ['home', 'office']]]) }, plants))[0]
    expect(both.plants.map((p) => p.id)).toEqual(['basil', 'fern'])
    expect(both.message?.body).toBe('בית: basil, משרד: fern')
  })

  it("writes in the person's own language, Hebrew when none is set", () => {
    const english = planPlantReminders(input({ profiles: [{ ...DANA, language: 'en' }] }))[0]
    expect(english.message?.title).toBe('Time to water · 1 plant')
    const unset = planPlantReminders(input({ profiles: [{ ...DANA, language: null }] }))[0]
    expect(unset.language).toBe('he')
  })
})

describe('plantReminderPayload', () => {
  it('opens the plants tab in the home of the first plant, one tag a day', () => {
    const [decision] = planPlantReminders(input({}, [plant('basil'), plant('mint', { next_due_date: '2026-01-09' })]))
    expect(plantReminderPayload(decision)).toEqual({
      title: 'איחור של יום · 2 צמחים',
      body: 'mint (יום איחור), basil',
      lang: 'he',
      dir: 'rtl',
      tag: 'househero-plants-2026-01-10',
      spaceId: 'home',
      tab: 'plants',
      plantCount: 2,
    })
  })

  it('lays English out left to right', () => {
    const [decision] = planPlantReminders(input({ profiles: [{ ...DANA, language: 'en' }] }))
    expect(plantReminderPayload(decision)).toMatchObject({ lang: 'en', dir: 'ltr' })
  })
})

describe('isPlantReminderMode', () => {
  it('knows only off, shadow and live', () => {
    expect(['off', 'shadow', 'live'].every(isPlantReminderMode)).toBe(true)
    expect(isPlantReminderMode('on')).toBe(false)
    expect(isPlantReminderMode(null)).toBe(false)
  })
})
