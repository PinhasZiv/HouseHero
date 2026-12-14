import { describe, expect, it } from 'vitest'
import { PROGRAM } from './program'
import type { Phase, SessionKind } from './schedule'
import {
  finishStatus,
  hasAtHomeOption,
  isVideoUrl,
  logsFor,
  parseReminderField,
  reminderField,
  nextWorkout,
  programState,
  setsOf,
  settingsProblem,
  workoutFor,
  type WorkoutSettings,
} from './today'

// 2026-12-13 is a Sunday.
const settings = (overrides: Partial<WorkoutSettings> = {}): WorkoutSettings => ({
  user_id: 'u1',
  enabled: true,
  program_start: '2026-12-13',
  goal_date: '2027-02-28',
  phase: 1,
  phase_started_on: '2026-12-13',
  jumps_cleared: false,
  reminder_hour: null,
  reminder_minute: 0,
  training_days: [0, 1, 2, 3, 4],
  ...overrides,
})

describe('workoutFor', () => {
  it('gives strength on Sunday, with warm-up and flexion work first', () => {
    const day = workoutFor(settings(), [], '2026-12-13')
    expect(day.kind).toBe('A')
    expect(day.items.slice(0, 4).map((item) => item.section)).toEqual(['warmUp', 'warmUp', 'flexion', 'flexion'])
    expect(day.items[0].prescription.exercise).toBe('bike_warmup')
    expect(day.items.at(-1)?.section).toBe('main')
  })

  it('gives balance on Monday and a rest day on Friday', () => {
    expect(workoutFor(settings(), [], '2026-12-14').kind).toBe('D')
    const friday = workoutFor(settings(), [], '2026-12-18')
    expect(friday.kind).toBeNull()
    expect(friday.items).toEqual([])
  })

  it('turns a strength day with a climb into a balance day', () => {
    const day = workoutFor(settings(), ['2026-12-15'], '2026-12-15')
    expect(day.climbing).toBe(true)
    expect(day.kind).toBe('D')
  })

  it('keeps a logged strength session when a climb is marked later that day', () => {
    // Trained in the morning, climbed in the evening: what was done stays.
    const day = workoutFor(settings(), ['2026-12-15'], '2026-12-15', 'B')
    expect(day.climbing).toBe(true)
    expect(day.kind).toBe('B')
    expect(day.items.some((item) => item.section === 'main')).toBe(true)
  })

  it('still plans balance on a climbing day when nothing is logged yet', () => {
    expect(workoutFor(settings(), ['2026-12-15'], '2026-12-15', null).kind).toBe('D')
  })

  it('keeps nothing for a logged kind outside the program dates', () => {
    expect(workoutFor(settings(), [], '2026-12-01', 'A').kind).toBeNull()
  })

  it('has nothing before the program starts or from the target date on', () => {
    expect(workoutFor(settings(), [], '2026-12-12').kind).toBeNull()
    expect(workoutFor(settings(), [], '2027-02-28').kind).toBeNull()
  })

  it('never lists one exercise twice in a session - the log is keyed by exercise', () => {
    const phases: Phase[] = [1, 2, 3, 4, 5]
    const kinds: SessionKind[] = ['A', 'B', 'C', 'D']
    let checked = 0
    for (const phase of phases) {
      for (const kind of kinds) {
        if (!PROGRAM[phase][kind]) continue
        for (const jumps_cleared of [false, true]) {
          // Find a day in a week that gets this kind: the default week is A D B D C.
          const date = { A: '2027-01-17', D: '2027-01-18', B: '2027-01-19', C: '2027-01-21' }[kind]
          const day = workoutFor(settings({ phase, jumps_cleared }), [], date)
          if (day.kind !== kind) continue
          const ids = day.items.map((item) => item.prescription.exercise)
          expect(new Set(ids).size, `phase ${phase} ${kind}`).toBe(ids.length)
          checked += 1
        }
      }
    }
    // Four sessions in phases 1-4 and two in phase 5, each with and without clearance.
    expect(checked).toBe(36)
  })
})

describe('a missed session on the screen', () => {
  it('moves a missed Sunday to Monday, and leaves the week alone without a log to go by', () => {
    expect(workoutFor(settings(), [], '2026-12-14', null, { today: '2026-12-14', records: [] }).kind).toBe('A')
    expect(workoutFor(settings(), [], '2026-12-14').kind).toBe('D')
  })

  it('keeps the week when Sunday was done or partly done', () => {
    const history = (status: 'done' | 'partial' | 'skipped') => ({
      today: '2026-12-14',
      records: [{ date: '2026-12-13', status }],
    })
    expect(workoutFor(settings(), [], '2026-12-14', null, history('done')).kind).toBe('D')
    expect(workoutFor(settings(), [], '2026-12-14', null, history('partial')).kind).toBe('D')
    expect(workoutFor(settings(), [], '2026-12-14', null, history('skipped')).kind).toBe('A')
  })

  it('turns Friday into a training day when Thursday was missed', () => {
    const records = ['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16'].map((date) => ({
      date,
      status: 'done' as const,
    }))
    expect(workoutFor(settings(), [], '2026-12-18', null, { today: '2026-12-18', records }).kind).toBe('C')
  })

  it('does not move today\'s session before the day is over', () => {
    const records = ['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16'].map((date) => ({
      date,
      status: 'done' as const,
    }))
    expect(workoutFor(settings(), [], '2026-12-17', null, { today: '2026-12-17', records }).kind).toBe('C')
    expect(nextWorkout(settings(), [], '2026-12-17', records)?.date).toBe('2026-12-20')
  })
})

describe('nextWorkout', () => {
  it('finds Sunday after a Friday rest day', () => {
    expect(nextWorkout(settings(), [], '2026-12-18')?.date).toBe('2026-12-20')
  })

  it('finds the first day when the program has not started', () => {
    expect(nextWorkout(settings({ program_start: '2026-12-20', phase_started_on: '2026-12-20' }), [], '2026-12-15')?.date).toBe('2026-12-20')
  })

  it('finds nothing after the target date', () => {
    expect(nextWorkout(settings(), [], '2027-02-28')).toBeNull()
  })
})

describe('programState', () => {
  it('is before, active, then after', () => {
    expect(programState(settings(), '2026-12-12')).toBe('before')
    expect(programState(settings(), '2026-12-13')).toBe('active')
    expect(programState(settings(), '2027-02-27')).toBe('active')
    expect(programState(settings(), '2027-02-28')).toBe('after')
  })
})

describe('setsOf', () => {
  it('reads the sets from "sets × reps" and counts anything else as one', () => {
    expect(setsOf({ he: '3 × 10', en: '3 × 10' })).toBe(3)
    expect(setsOf({ he: '2 × 10, החזקה 5 שנ׳', en: '2 × 10, 5 s hold' })).toBe(2)
    expect(setsOf({ he: '6 דק׳', en: '6 min' })).toBe(1)
    expect(setsOf({ he: '10 לכל כיוון', en: '10 each way' })).toBe(1)
  })
})

describe('finishing a session', () => {
  it('is done when everything is ticked and partial otherwise', () => {
    expect(finishStatus(11, 11)).toBe('done')
    expect(finishStatus(4, 11)).toBe('partial')
  })

  it('cannot finish with nothing ticked', () => {
    expect(finishStatus(0, 11)).toBeNull()
    expect(finishStatus(0, 0)).toBeNull()
  })

  it('logs only the ticked exercises, with all their sets', () => {
    const day = workoutFor(settings(), [], '2026-12-13')
    const logs = logsFor(day.items, new Set(['bike_warmup', 'wall_tke']))
    expect(logs).toEqual([
      { exercise_id: 'bike_warmup', sets_done: 1, load_kg: null, reps_in_reserve: null },
      { exercise_id: 'wall_tke', sets_done: 3, load_kg: null, reps_in_reserve: null },
    ])
  })
})

describe('settingsProblem', () => {
  const ok = { program_start: '2026-12-14', goal_date: '2027-02-28', training_days: [0, 1, 2, 3, 4] }

  it('accepts a complete form', () => {
    expect(settingsProblem(ok)).toBeNull()
  })

  it('needs a target date after the start, and at least one day', () => {
    expect(settingsProblem({ ...ok, goal_date: '' })).toBe('goalMissing')
    expect(settingsProblem({ ...ok, goal_date: '2026-12-14' })).toBe('goalBeforeStart')
    expect(settingsProblem({ ...ok, training_days: [] })).toBe('noDays')
  })
})

describe('isVideoUrl', () => {
  it('takes https links only, as the database does', () => {
    expect(isVideoUrl('https://drive.google.com/file/d/abc/view')).toBe(true)
    expect(isVideoUrl('  https://example.com/v  ')).toBe(true)
    expect(isVideoUrl('http://example.com/v')).toBe(false)
    expect(isVideoUrl('javascript:alert(1)')).toBe(false)
    expect(isVideoUrl('https://')).toBe(false)
    expect(isVideoUrl(`https://example.com/${'a'.repeat(1000)}`)).toBe(false)
  })
})

describe('hasAtHomeOption', () => {
  it('is true for a strength day, which starts on the bike', () => {
    expect(hasAtHomeOption(workoutFor(settings(), [], '2026-12-13').items)).toBe(true)
  })

  it('is false for a rest day', () => {
    expect(hasAtHomeOption(workoutFor(settings(), [], '2026-12-18').items)).toBe(false)
  })
})

describe('the reminder time field', () => {
  it('shows a stored time as HH:MM, and nothing when no time was picked', () => {
    expect(reminderField(7, 5)).toBe('07:05')
    expect(reminderField(19, 30)).toBe('19:30')
    expect(reminderField(null, 0)).toBe('')
  })

  it('reads the field back, and an empty or broken field is no reminder', () => {
    expect(parseReminderField('07:05')).toEqual({ reminder_hour: 7, reminder_minute: 5 })
    expect(parseReminderField('00:00')).toEqual({ reminder_hour: 0, reminder_minute: 0 })
    expect(parseReminderField('')).toEqual({ reminder_hour: null, reminder_minute: 0 })
    expect(parseReminderField('25:00')).toEqual({ reminder_hour: null, reminder_minute: 0 })
    expect(parseReminderField('7')).toEqual({ reminder_hour: null, reminder_minute: 0 })
  })

  it('round-trips every minute of the day', () => {
    for (let hour = 0; hour < 24; hour += 1) {
      for (const minute of [0, 15, 59]) {
        expect(parseReminderField(reminderField(hour, minute))).toEqual({ reminder_hour: hour, reminder_minute: minute })
      }
    }
  })
})
