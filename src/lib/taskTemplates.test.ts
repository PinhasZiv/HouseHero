import { describe, expect, it } from 'vitest'
import { TASK_TEMPLATES, templateTitle } from './taskTemplates'
import { pointsForDuration } from './duration'

describe('TASK_TEMPLATES', () => {
  it('offers twelve chores with unique ids and names in both languages', () => {
    expect(TASK_TEMPLATES).toHaveLength(12)
    expect(new Set(TASK_TEMPLATES.map((t) => t.id)).size).toBe(12)
    expect(new Set(TASK_TEMPLATES.map((t) => t.he)).size).toBe(12)
    expect(new Set(TASK_TEMPLATES.map((t) => t.en)).size).toBe(12)
    for (const template of TASK_TEMPLATES) {
      expect(template.he).toMatch(/[\u0590-\u05FF]/)
      expect(template.en).toMatch(/^[A-Z][a-z ]+$/)
    }
  })

  it('keeps every value inside what the database accepts', () => {
    for (const template of TASK_TEMPLATES) {
      expect(template.intervalDays).toBeGreaterThanOrEqual(1)
      expect(template.intervalDays).toBeLessThanOrEqual(365)
      expect(template.durationMinutes).toBeGreaterThanOrEqual(1)
      expect(template.durationMinutes).toBeLessThanOrEqual(480)
      expect(pointsForDuration(template.durationMinutes)).toBeGreaterThan(0)
    }
  })

  it('names each template in the language asked for', () => {
    const [first] = TASK_TEMPLATES
    expect(templateTitle(first, 'he')).toBe(first.he)
    expect(templateTitle(first, 'en')).toBe(first.en)
  })
})
