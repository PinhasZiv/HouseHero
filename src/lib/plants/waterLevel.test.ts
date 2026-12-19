import { describe, expect, it } from 'vitest'
import { waterLevel } from './waterLevel'

const plant = (next_due_date: string, period_days = 4, last_watered_date: string | null = null) => ({
  next_due_date,
  period_days,
  last_watered_date,
})

describe('waterLevel', () => {
  it('is full on the day it was watered', () => {
    expect(waterLevel(plant('2026-12-23', 4, '2026-12-19'), '2026-12-19')).toBe(1)
  })

  it('empties evenly over the period', () => {
    expect(waterLevel(plant('2026-12-23'), '2026-12-20')).toBe(0.75)
    expect(waterLevel(plant('2026-12-23'), '2026-12-21')).toBe(0.5)
    expect(waterLevel(plant('2026-12-23'), '2026-12-22')).toBe(0.25)
  })

  it('is empty on the due day and stays empty when late', () => {
    expect(waterLevel(plant('2026-12-23'), '2026-12-23')).toBe(0)
    expect(waterLevel(plant('2026-12-23'), '2026-12-27')).toBe(0)
  })

  it('never goes above full, even if the next date is further than one period away', () => {
    expect(waterLevel(plant('2027-01-30', 4), '2026-12-19')).toBe(1)
  })

  it('treats a period under one day as one day', () => {
    expect(waterLevel(plant('2026-12-20', 0), '2026-12-19')).toBe(1)
  })
})
