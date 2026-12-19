import { describe, expect, it } from 'vitest'
import { applyCadence, cadenceOf, CADENCE_CHOICES, FORM_DEFAULTS, hasAdvancedValues, type CadenceFields } from './taskFormModel'

const weekly: CadenceFields = { taskType: 'recurring', recurrenceMode: 'interval', intervalDays: 7 }

describe('cadenceOf', () => {
  it.each([
    [{ taskType: 'one_time', recurrenceMode: 'interval', intervalDays: 7 }, 'once'],
    [{ taskType: 'recurring', recurrenceMode: 'interval', intervalDays: 1 }, 'daily'],
    [weekly, 'weekly'],
    [{ taskType: 'recurring', recurrenceMode: 'interval', intervalDays: 14 }, 'biweekly'],
    [{ taskType: 'recurring', recurrenceMode: 'interval', intervalDays: 30 }, 'monthly'],
    [{ taskType: 'recurring', recurrenceMode: 'interval', intervalDays: 3 }, 'custom'],
    [{ taskType: 'recurring', recurrenceMode: 'weekly_days', intervalDays: 7 }, 'custom'],
    [{ taskType: 'time_limited', recurrenceMode: 'interval', intervalDays: 7 }, 'custom'],
  ] as [CadenceFields, string][])('%o reads as %s', (fields, choice) => {
    expect(cadenceOf(fields)).toBe(choice)
  })
})

describe('applyCadence', () => {
  it('turns each rhythm chip into an interval', () => {
    expect(applyCadence('daily', weekly)).toEqual({ taskType: 'recurring', recurrenceMode: 'interval', intervalDays: 1 })
    expect(applyCadence('biweekly', weekly).intervalDays).toBe(14)
    expect(applyCadence('monthly', weekly).intervalDays).toBe(30)
  })

  it('makes "once" a one-time task and keeps the interval for going back', () => {
    expect(applyCadence('once', weekly)).toEqual({ ...weekly, taskType: 'one_time' })
  })

  it('leaves everything as it is for "custom"', () => {
    const weekdays: CadenceFields = { taskType: 'recurring', recurrenceMode: 'weekly_days', intervalDays: 3 }
    expect(applyCadence('custom', weekdays)).toBe(weekdays)
  })

  it('round-trips: every chip but custom reads back as itself', () => {
    for (const choice of CADENCE_CHOICES.filter((c) => c !== 'custom')) {
      expect(cadenceOf(applyCadence(choice, weekly))).toBe(choice)
    }
  })

  it('a rhythm chip pulls a weekday or time-limited task back to a plain interval', () => {
    const timeLimited: CadenceFields = { taskType: 'time_limited', recurrenceMode: 'weekly_days', intervalDays: 3 }
    expect(applyCadence('weekly', timeLimited)).toEqual(weekly)
  })
})

describe('hasAdvancedValues', () => {
  const plain = {
    description: null,
    end_condition: 'never',
    points: FORM_DEFAULTS.points,
    reminder_hour: FORM_DEFAULTS.reminderHour,
    reminder_minute: FORM_DEFAULTS.reminderMinute,
    assigned_to: null,
    duration_minutes: null,
  }

  it('is false for a task with only defaults', () => {
    expect(hasAdvancedValues(plain)).toBe(false)
    expect(hasAdvancedValues({ ...plain, description: '   ' })).toBe(false)
  })

  it.each([
    ['a description', { description: 'עם הנקיון' }],
    ['an end condition', { end_condition: 'after_count' }],
    ['other points', { points: 20 }],
    ['another reminder hour', { reminder_hour: 19 }],
    ['another reminder minute', { reminder_minute: 30 }],
    ['an assignee', { assigned_to: 'u1' }],
    ['a duration', { duration_minutes: 15 }],
  ])('is true with %s', (_label, patch) => {
    expect(hasAdvancedValues({ ...plain, ...patch })).toBe(true)
  })
})
