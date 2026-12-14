import { describe, expect, it } from 'vitest'
import { composePlantReminder } from './plantMessages.ts'

// PlantShare's own wording tests (its src/lib/i18n.test.ts), case for case,
// so the reminder reads exactly as it did there.

describe('composePlantReminder', () => {
  it('names the plants and how late they are, in Hebrew', () => {
    const { title, body } = composePlantReminder(
      [
        { name: 'בזיליקום', daysLate: 2 },
        { name: 'מונסטרה', daysLate: 0 },
      ],
      'he',
    )
    expect(title).toBe('איחור של יומיים · 2 צמחים')
    expect(body).toBe('בזיליקום (יומיים איחור), מונסטרה')
  })

  it('says the same thing in English', () => {
    const { title, body } = composePlantReminder(
      [
        { name: 'Basil', daysLate: 2 },
        { name: 'Monstera', daysLate: 0 },
      ],
      'en',
    )
    expect(title).toBe('2 days late · 2 plants')
    expect(body).toBe('Basil (2 days late), Monstera')
  })

  it('drops the lateness clause when nothing is overdue', () => {
    expect(composePlantReminder([{ name: 'Aloe', daysLate: 0 }], 'en')).toEqual({
      title: 'Time to water · 1 plant',
      body: 'Aloe',
    })
    expect(composePlantReminder([{ name: 'אלוורה', daysLate: 0 }], 'he').title).toBe('הגיע הזמן להשקות · צמח אחד')
  })

  it('counts days in Hebrew the way PlantShare did', () => {
    expect(composePlantReminder([{ name: 'א', daysLate: 1 }], 'he').title).toBe('איחור של יום · צמח אחד')
    expect(composePlantReminder([{ name: 'א', daysLate: 3 }], 'he').body).toBe('א (3 ימים איחור)')
  })

  it('prefixes the home name only when given one', () => {
    expect(composePlantReminder([{ name: 'Basil', spaceName: 'Office', daysLate: 1 }], 'en').body).toBe(
      'Office: Basil (1 day late)',
    )
  })

  it('truncates a long list rather than filling the notification tray', () => {
    const many = Array.from({ length: 7 }, (_, i) => ({ name: `Plant ${i}`, daysLate: 0 }))
    expect(composePlantReminder(many, 'en').body).toBe('Plant 0, Plant 1, Plant 2, Plant 3 +3 more')
    expect(composePlantReminder(many, 'he').body).toContain('ועוד 3')
  })
})
