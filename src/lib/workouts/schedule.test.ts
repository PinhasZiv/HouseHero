import { describe, expect, it } from 'vitest'
import {
  WEEK_SHAPES,
  assessCheckIn,
  daysToGoal,
  expectedPhase,
  planWeek,
  sessionOn,
  shouldAddLoad,
  shouldTalkToDoctor,
  weekStart,
  type WeekPlanInput,
} from './schedule'

// 2026-12-13 is a Sunday.
const SUN = '2026-12-13'
const MON = '2026-12-14'
const TUE = '2026-12-15'
const WED = '2026-12-16'
const THU = '2026-12-17'
const FRI = '2026-12-18'
const SAT = '2026-12-19'
const SUN_TO_THU = [0, 1, 2, 3, 4]

function week(overrides: Partial<WeekPlanInput> = {}): (string | null)[] {
  const plan = planWeek({
    date: WED,
    shape: WEEK_SHAPES[2],
    trainingDays: SUN_TO_THU,
    climbDates: [],
    ...overrides,
  })
  return plan.days.map((day) => day.session)
}

describe('weekStart', () => {
  it('goes back to the Sunday of the same week', () => {
    expect(weekStart(SUN)).toBe(SUN)
    expect(weekStart(WED)).toBe(SUN)
    expect(weekStart(SAT)).toBe(SUN)
  })
})

describe('planWeek', () => {
  it('lays out A D B D C over Sunday to Thursday, resting on the weekend', () => {
    expect(week()).toEqual(['A', 'D', 'B', 'D', 'C', null, null])
  })

  it('never puts strength on two days in a row', () => {
    for (const climb of [[], [SUN], [TUE], [THU], [SUN, TUE]]) {
      const days = week({ climbDates: climb })
      for (let i = 1; i < days.length; i += 1) {
        const strength = (s: string | null) => s === 'A' || s === 'B' || s === 'C'
        expect(strength(days[i - 1]) && strength(days[i]), `climbs ${climb.join(',')}`).toBe(false)
      }
    }
  })

  it('turns a climbing strength day into balance and moves strength on', () => {
    // Tuesday's B moves to Wednesday; Thursday follows strength, so it is
    // balance, and C finds no day left in the week.
    const plan = planWeek({ date: WED, shape: WEEK_SHAPES[2], trainingDays: SUN_TO_THU, climbDates: [TUE] })
    expect(plan.days.map((d) => d.session)).toEqual(['A', 'D', 'D', 'B', null, null, null])
    expect(plan.unplaced).toEqual(['C'])
    expect(plan.days[2].climbing).toBe(true)
  })

  it('gives a climbing day balance even beyond the weekly count', () => {
    const days = week({ climbDates: [SUN, THU] })
    expect(days[0]).toBe('D')
    expect(days[4]).toBe('D')
  })

  it('uses Friday when it is a training day and a session is left over', () => {
    const plan = planWeek({
      date: WED,
      shape: WEEK_SHAPES[2],
      trainingDays: [0, 1, 2, 3, 4, 5],
      climbDates: [TUE],
    })
    expect(plan.days.map((d) => d.session)).toEqual(['A', 'D', 'D', 'B', null, 'C', null])
    expect(plan.unplaced).toEqual([])
  })

  it('only trains on the chosen days', () => {
    expect(week({ trainingDays: [0, 2, 4] })).toEqual(['A', null, 'B', null, 'C', null, null])
  })

  it('has two light sessions and no balance in the taper week, even on a climbing day', () => {
    expect(week({ shape: WEEK_SHAPES[5] })).toEqual(['A', null, 'B', null, null, null, null])
    expect(week({ shape: WEEK_SHAPES[5], climbDates: [SUN] })).toEqual([null, 'A', null, 'B', null, null, null])
  })

  it('plans the same week whichever day of it is asked about', () => {
    const fromSun = planWeek({ date: SUN, shape: WEEK_SHAPES[1], trainingDays: SUN_TO_THU, climbDates: [] })
    const fromSat = planWeek({ date: SAT, shape: WEEK_SHAPES[1], trainingDays: SUN_TO_THU, climbDates: [] })
    expect(fromSat).toEqual(fromSun)
  })

  it('ignores climbs from other weeks', () => {
    expect(week({ climbDates: ['2026-12-08', '2026-12-22'] })).toEqual(['A', 'D', 'B', 'D', 'C', null, null])
  })
})

describe('sessionOn', () => {
  const base = { shape: WEEK_SHAPES[1], trainingDays: SUN_TO_THU, climbDates: [] as string[] }
  it('returns the session for that one day', () => {
    expect(sessionOn({ ...base, date: SUN })).toBe('A')
    expect(sessionOn({ ...base, date: MON })).toBe('D')
    expect(sessionOn({ ...base, date: THU })).toBe('C')
    expect(sessionOn({ ...base, date: FRI })).toBeNull()
  })
})

describe('assessCheckIn', () => {
  it('accepts mild pain up to 3 out of 10', () => {
    expect(assessCheckIn({ pain: 0, newSwelling: false, gaveWay: false })).toBe('ok')
    expect(assessCheckIn({ pain: 3, newSwelling: false, gaveWay: false })).toBe('ok')
  })

  it('says stop for pain above 3, new swelling or the knee giving way', () => {
    expect(assessCheckIn({ pain: 4, newSwelling: false, gaveWay: false })).toBe('stop')
    expect(assessCheckIn({ pain: 0, newSwelling: true, gaveWay: false })).toBe('stop')
    expect(assessCheckIn({ pain: 0, newSwelling: false, gaveWay: true })).toBe('stop')
  })
})

describe('shouldAddLoad', () => {
  it('adds weight only with two or more reps left', () => {
    expect(shouldAddLoad(null)).toBe(false)
    expect(shouldAddLoad(1)).toBe(false)
    expect(shouldAddLoad(2)).toBe(true)
    expect(shouldAddLoad(4)).toBe(true)
  })
})

describe('the phase calendar', () => {
  const start = '2026-12-14'

  it('expects the phases on the plan dates', () => {
    expect(expectedPhase(start, '2026-12-14')).toBe(1)
    expect(expectedPhase(start, '2026-12-20')).toBe(1)
    expect(expectedPhase(start, '2026-12-21')).toBe(2)
    expect(expectedPhase(start, '2027-01-17')).toBe(2)
    expect(expectedPhase(start, '2027-01-18')).toBe(3)
    expect(expectedPhase(start, '2027-02-08')).toBe(4)
    expect(expectedPhase(start, '2027-02-22')).toBe(5)
  })

  it('flags a doctor talk from 16 February if phase 4 has not started', () => {
    expect(shouldTalkToDoctor(start, '2027-02-15', 3)).toBe(false)
    expect(shouldTalkToDoctor(start, '2027-02-16', 3)).toBe(true)
    expect(shouldTalkToDoctor(start, '2027-02-16', 4)).toBe(false)
  })

  it('counts days to the target date and stops at zero', () => {
    expect(daysToGoal('2026-12-14', '2027-02-28')).toBe(76)
    expect(daysToGoal('2027-02-28', '2027-02-28')).toBe(0)
    expect(daysToGoal('2027-03-02', '2027-02-28')).toBe(0)
  })
})
