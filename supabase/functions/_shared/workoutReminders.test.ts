import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  composeWorkoutReminder,
  plannedSession,
  workoutReminderDue,
  type WorkoutReminderInput,
  type WorkoutReminderSettings,
} from './workoutReminders'

// 2026-12-13 is a Sunday. The default week is A D B D C, Sunday to Thursday.
const settings = (overrides: Partial<WorkoutReminderSettings> = {}): WorkoutReminderSettings => ({
  enabled: true,
  program_start: '2026-12-13',
  goal_date: '2027-02-28',
  phase: 1,
  reminder_hour: 7,
  reminder_minute: 30,
  training_days: [0, 1, 2, 3, 4],
  ...overrides,
})

const at = (hour: number, minute = 0) => hour * 60 + minute

const input = (overrides: Partial<WorkoutReminderInput> = {}): WorkoutReminderInput => ({
  settings: settings(),
  climbDates: [],
  logged: false,
  localDate: '2026-12-13',
  localMinutes: at(7, 30),
  windowMinutes: 60,
  ...overrides,
})

describe('workoutReminderDue', () => {
  it('sends the start reminder at the time they picked, with the day session', () => {
    expect(workoutReminderDue(input())).toEqual({ slot: 'start', session: 'A' })
    expect(workoutReminderDue(input({ localMinutes: at(8, 29) }))).toEqual({ slot: 'start', session: 'A' })
  })

  it('sends nothing before that time or once the window has passed', () => {
    expect(workoutReminderDue(input({ localMinutes: at(7, 29) }))).toBeNull()
    expect(workoutReminderDue(input({ localMinutes: at(8, 30) }))).toBeNull()
    expect(workoutReminderDue(input({ localMinutes: at(12) }))).toBeNull()
  })

  it('sends the evening reminder at 20:00 when nothing is logged yet', () => {
    expect(workoutReminderDue(input({ localMinutes: at(20) }))).toEqual({ slot: 'evening', session: 'A' })
    expect(workoutReminderDue(input({ localMinutes: at(20, 59) }))).toEqual({ slot: 'evening', session: 'A' })
    expect(workoutReminderDue(input({ localMinutes: at(21) }))).toBeNull()
  })

  it('sends nothing once the day is logged, whether done, partial or skipped', () => {
    expect(workoutReminderDue(input({ logged: true }))).toBeNull()
    expect(workoutReminderDue(input({ logged: true, localMinutes: at(20) }))).toBeNull()
  })

  it('skips the evening one when their own time is close to it, but keeps their own', () => {
    const late = settings({ reminder_hour: 18, reminder_minute: 30 })
    expect(workoutReminderDue(input({ settings: late, localMinutes: at(18, 30) }))).toEqual({ slot: 'start', session: 'A' })
    expect(workoutReminderDue(input({ settings: late, localMinutes: at(20) }))).toBeNull()
    const sixPm = settings({ reminder_hour: 18, reminder_minute: 0 })
    expect(workoutReminderDue(input({ settings: sixPm, localMinutes: at(20) }))).toEqual({ slot: 'evening', session: 'A' })
  })

  it('never sends at a guessed hour: no time picked, no reminder', () => {
    const none = settings({ reminder_hour: null })
    expect(workoutReminderDue(input({ settings: none, localMinutes: at(7, 30) }))).toBeNull()
    expect(workoutReminderDue(input({ settings: none, localMinutes: at(20) }))).toBeNull()
  })

  it('sends nothing on a rest day: Friday and Saturday by default', () => {
    expect(workoutReminderDue(input({ localDate: '2026-12-18' }))).toBeNull()
    expect(workoutReminderDue(input({ localDate: '2026-12-19', localMinutes: at(20) }))).toBeNull()
  })

  it('names the balance session on a climbing day', () => {
    expect(workoutReminderDue(input({ localDate: '2026-12-15', climbDates: ['2026-12-15'] }))).toEqual({
      slot: 'start',
      session: 'D',
    })
  })

  it('sends nothing with the tab switched off, or outside the program dates', () => {
    expect(workoutReminderDue(input({ settings: settings({ enabled: false }) }))).toBeNull()
    expect(workoutReminderDue(input({ localDate: '2026-12-06' }))).toBeNull()
    expect(workoutReminderDue(input({ localDate: '2027-02-28' }))).toBeNull()
  })
})

describe('plannedSession', () => {
  it('follows the same week as the training screen', () => {
    const week = ['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19']
    expect(week.map((date) => plannedSession(settings(), [], date))).toEqual(['A', 'D', 'B', 'D', 'C', null, null])
  })

  it('ignores a phase outside 1 to 5', () => {
    expect(plannedSession(settings({ phase: 9 }), [], '2026-12-13')).toBeNull()
  })
})

describe('composeWorkoutReminder', () => {
  it('names the session in both languages', () => {
    expect(composeWorkoutReminder({ slot: 'start', session: 'A' }, 'he').title).toBe('האימון של היום: אימון כוח A')
    expect(composeWorkoutReminder({ slot: 'start', session: 'D' }, 'en').title).toBe("Today's session: Balance and mobility")
    expect(composeWorkoutReminder({ slot: 'evening', session: 'B' }, 'he')).toEqual({
      title: 'האימון של היום עוד לא סומן',
      body: 'אימון כוח B. אם עשית אותו או דילגת, אפשר לסמן את זה עכשיו.',
    })
  })

  it('carries no medical detail and no link', () => {
    for (const slot of ['start', 'evening'] as const) {
      for (const language of ['he', 'en'] as const) {
        const { title, body } = composeWorkoutReminder({ slot, session: 'C' }, language)
        expect(`${title} ${body}`).not.toMatch(/https?:|MRI|ACL|menisc|כאב|pain/i)
      }
    }
  })
})

describe('send-reminders wiring', () => {
  const source = readFileSync(join(import.meta.dirname ?? __dirname, '..', 'send-reminders', 'index.ts'), 'utf8')

  it('claims each workout reminder in its own log before sending', () => {
    const claim = source.indexOf(".from('workout_reminder_log')")
    expect(claim).toBeGreaterThan(-1)
    expect(source.indexOf('workoutReminderDue(')).toBeLessThan(claim)
    // The push for the workout comes after the claim, never before it.
    expect(source.indexOf("tab: 'workouts'")).toBeGreaterThan(claim)
  })

  it('only looks at people who switched the tab on and picked a time', () => {
    expect(source).toMatch(/from\('workout_settings'\)[\s\S]{0,200}\.eq\('enabled', true\)[\s\S]{0,80}\.not\('reminder_hour', 'is', null\)/)
  })
})
