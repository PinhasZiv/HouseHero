import { describe, expect, it } from 'vitest'
import {
  planPlantSnoozeOutcomes,
  plantSnoozePayload,
  type ExpiredPlantSnooze,
  type SnoozePlant,
} from './plantSnoozeResend.ts'

// PlantShare's snoozeResend tests, moved with the code.

const BASIL: SnoozePlant = {
  id: 'plant-1',
  space_id: 'space-1',
  name: 'Basil',
  period_days: 7,
  next_due_date: '2026-01-10',
  last_watered_date: null,
}

const byId = (...plants: SnoozePlant[]) => new Map(plants.map((p) => [p.id, p]))
const alwaysToday = () => '2026-01-10'
const alwaysHebrew = () => 'he' as const
const one: ExpiredPlantSnooze[] = [{ plantId: 'plant-1', userId: 'user-1' }]

describe('planPlantSnoozeOutcomes', () => {
  it('resends for a plant that is still due', () => {
    const [outcome] = planPlantSnoozeOutcomes(one, byId(BASIL), alwaysToday, alwaysHebrew)
    expect(outcome).toMatchObject({ kind: 'resend', plantId: 'plant-1', userId: 'user-1', daysLate: 0 })
    if (outcome.kind !== 'resend') throw new Error('unreachable')
    expect(outcome.title).toBe('הגיע הזמן להשקות · צמח אחד')
    expect(outcome.body).toBe('Basil')
  })

  it('is stale once the plant was watered in the meantime', () => {
    const [outcome] = planPlantSnoozeOutcomes(one, byId({ ...BASIL, last_watered_date: '2026-01-10' }), alwaysToday, alwaysHebrew)
    expect(outcome).toEqual({ kind: 'stale', plantId: 'plant-1', userId: 'user-1' })
  })

  it('is stale once the plant is past the late-warning cutoff', () => {
    expect(planPlantSnoozeOutcomes(one, byId({ ...BASIL, next_due_date: '2026-01-06' }), alwaysToday, alwaysHebrew)[0].kind).toBe('stale')
    expect(planPlantSnoozeOutcomes(one, byId({ ...BASIL, next_due_date: '2026-01-07' }), alwaysToday, alwaysHebrew)[0].kind).toBe('resend')
  })

  it('is stale once the plant has been deleted', () => {
    const [outcome] = planPlantSnoozeOutcomes([{ plantId: 'gone', userId: 'user-1' }], byId(BASIL), alwaysToday, alwaysHebrew)
    expect(outcome).toEqual({ kind: 'stale', plantId: 'gone', userId: 'user-1' })
  })

  it('is stale when the user has no profile to read a local date from', () => {
    expect(planPlantSnoozeOutcomes(one, byId(BASIL), () => null, alwaysHebrew)[0].kind).toBe('stale')
  })

  it("composes each resend in the resending user's own language", () => {
    const [outcome] = planPlantSnoozeOutcomes(one, byId(BASIL), alwaysToday, () => 'en')
    expect(outcome).toMatchObject({ kind: 'resend', language: 'en', title: 'Time to water · 1 plant' })
  })

  it('decides every snooze independently, in the same order given', () => {
    const mint: SnoozePlant = { ...BASIL, id: 'plant-2', name: 'Mint', last_watered_date: '2026-01-10' }
    const outcomes = planPlantSnoozeOutcomes(
      [
        { plantId: 'plant-1', userId: 'user-1' },
        { plantId: 'plant-2', userId: 'user-2' },
      ],
      byId(BASIL, mint),
      alwaysToday,
      alwaysHebrew,
    )
    expect(outcomes.map((o) => [o.kind, o.plantId])).toEqual([
      ['resend', 'plant-1'],
      ['stale', 'plant-2'],
    ])
  })

  it('returns nothing for an empty list', () => {
    expect(planPlantSnoozeOutcomes([], byId(BASIL), alwaysToday, alwaysHebrew)).toEqual([])
  })
})

describe('plantSnoozePayload', () => {
  it('opens the plants tab, with one tag per plant', () => {
    const [outcome] = planPlantSnoozeOutcomes(one, byId(BASIL), alwaysToday, alwaysHebrew)
    if (outcome.kind !== 'resend') throw new Error('unreachable')
    expect(plantSnoozePayload(outcome, 'space-1')).toEqual({
      title: 'הגיע הזמן להשקות · צמח אחד',
      body: 'Basil',
      lang: 'he',
      dir: 'rtl',
      tag: 'househero-plants-snooze-plant-1',
      spaceId: 'space-1',
      tab: 'plants',
      plantCount: 1,
    })
  })
})
