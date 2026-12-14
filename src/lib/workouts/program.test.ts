import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  EXERCISES,
  FLEXION,
  GATES,
  POWER,
  PROGRAM,
  WARM_UP,
  canAdvance,
  gateItems,
  sessionPlan,
  type ExerciseId,
  type Localized,
} from './program'
import type { Phase, SessionKind } from './schedule'

const PHASES: Phase[] = [1, 2, 3, 4, 5]
const KINDS: SessionKind[] = ['A', 'B', 'C', 'D']

function everyPrescribedId(): ExerciseId[] {
  const ids = [...WARM_UP, ...FLEXION].map((p) => p.exercise)
  for (const phase of PHASES) {
    for (const kind of KINDS) {
      for (const p of PROGRAM[phase][kind]?.main ?? []) ids.push(p.exercise)
    }
  }
  return ids
}

function everyText(): Localized[] {
  const texts: Localized[] = []
  for (const e of Object.values(EXERCISES)) {
    texts.push(e.name, e.how, ...e.cues)
    if (e.limit) texts.push(e.limit)
  }
  for (const items of Object.values(GATES)) texts.push(...items.map((i) => i.text))
  return texts
}

describe('the exercise library', () => {
  it('keys every exercise by its own id', () => {
    for (const [key, exercise] of Object.entries(EXERCISES)) expect(exercise.id).toBe(key)
  })

  it('uses ids the database accepts', () => {
    // workout_exercise_logs.exercise_id and workout_video_links.exercise_id
    // are checked against this pattern in 0017_workouts.sql.
    for (const id of Object.keys(EXERCISES)) expect(id).toMatch(/^[a-z0-9_]{1,40}$/)
  })

  it('prescribes only exercises that exist', () => {
    for (const id of everyPrescribedId()) expect(EXERCISES[id], id).toBeDefined()
  })

  it('has Hebrew and English for every text', () => {
    for (const text of everyText()) {
      expect(text.he.trim(), JSON.stringify(text)).not.toBe('')
      expect(text.en.trim(), JSON.stringify(text)).not.toBe('')
      expect(text.he, `no Hebrew in: ${text.he}`).toMatch(/[֐-׿]/)
    }
  })

  it('gives every jump a jump-free alternative that is not itself a jump', () => {
    for (const exercise of Object.values(EXERCISES)) {
      if (!exercise.needsJumpClearance) continue
      expect(exercise.alternative, exercise.id).toBeDefined()
      expect(EXERCISES[exercise.alternative!].needsJumpClearance, exercise.id).toBe(false)
    }
  })
})

describe('the knee limits in the program', () => {
  it('has no deep or isolated knee-bending exercises', () => {
    // Left out on purpose: Nordic curls, Bulgarian split squats with the back
    // foot raised, deep squats, sitting back on the heels.
    const ids = Object.keys(EXERCISES).join(' ')
    expect(ids).not.toMatch(/nordic|bulgarian|deep_squat|pistol|kneel/)
  })

  it('writes a depth limit on every loaded squat and lunge', () => {
    const needLimit: ExerciseId[] = [
      'box_squat', 'goblet_box_squat', 'supported_lunge', 'split_squat',
      'lateral_lunge', 'wall_sit', 'squat_jump_stick',
    ]
    for (const id of needLimit) expect(EXERCISES[id].limit, id).toBeDefined()
  })

  it('keeps every hop and jump out of phases 1, 2 and 5', () => {
    for (const phase of [1, 2, 5] as Phase[]) {
      for (const kind of KINDS) {
        for (const p of PROGRAM[phase][kind]?.main ?? []) {
          expect(EXERCISES[p.exercise].needsJumpClearance, `phase ${phase} ${kind}: ${p.exercise}`).toBe(false)
        }
      }
    }
  })
})

describe('sessionPlan', () => {
  it('has all four sessions in phases 1-4 and only A and B in the taper', () => {
    for (const phase of [1, 2, 3, 4] as Phase[]) {
      for (const kind of KINDS) expect(sessionPlan(phase, kind, true), `${phase}${kind}`).not.toBeNull()
    }
    expect(sessionPlan(5, 'A', true)).not.toBeNull()
    expect(sessionPlan(5, 'B', true)).not.toBeNull()
    expect(sessionPlan(5, 'C', true)).toBeNull()
    expect(sessionPlan(5, 'D', true)).toBeNull()
  })

  it('shows no jump at all until jumps are cleared', () => {
    for (const phase of PHASES) {
      for (const kind of KINDS) {
        for (const p of sessionPlan(phase, kind, false)?.main ?? []) {
          expect(EXERCISES[p.exercise].needsJumpClearance, `phase ${phase} ${kind}: ${p.exercise}`).toBe(false)
        }
      }
    }
  })

  it('keeps only the lateral lunge and direction drill from the power block without clearance', () => {
    const main = sessionPlan(3, 'A', false)!.main
    expect(main.filter((p) => p.power).map((p) => p.exercise)).toEqual(['lateral_lunge', 'cod_drill'])
  })

  it('keeps the whole power block once cleared', () => {
    const main = sessionPlan(3, 'A', true)!.main
    expect(main.filter((p) => p.power)).toHaveLength(POWER.length)
  })

  it('swaps the skater hop in the ski circuit for a skater step', () => {
    const ids = sessionPlan(4, 'C', false)!.main.map((p) => p.exercise)
    expect(ids).toContain('skater_step')
    expect(ids).not.toContain('skater_hop')
    expect(sessionPlan(4, 'C', true)!.main.map((p) => p.exercise)).toContain('skater_hop')
  })
})

describe('phase gates', () => {
  it('asks the hop items only once jumps are cleared', () => {
    expect(gateItems(3, false)).toHaveLength(1)
    expect(gateItems(3, true)).toHaveLength(3)
  })

  it('needs every applicable item ticked to move on', () => {
    expect(canAdvance(1, false, [true, false])).toBe(false)
    expect(canAdvance(1, false, [true, true])).toBe(true)
    expect(canAdvance(3, false, [true])).toBe(true)
    expect(canAdvance(3, true, [true])).toBe(false)
  })

  it('has nowhere to go from the last phase', () => {
    expect(gateItems(5, true)).toEqual([])
    expect(canAdvance(5, true, [])).toBe(false)
  })

  it('makes the orthopedic visit part of the last gate before flying', () => {
    expect(GATES[4][0].text.en).toMatch(/orthopedic/i)
  })
})

describe('privacy', () => {
  it('keeps personal medical detail and private links out of the public repo', () => {
    // The repo is public. A person's own findings and the links to their own
    // videos belong in their workout_* rows, never in this file.
    const source = readFileSync(join(import.meta.dirname ?? __dirname, 'program.ts'), 'utf8')
    expect(source).not.toMatch(/\bMRI\b|\bACL\b|\bPCL\b|\bMCL\b|menisc|מניסקוס/i)
    expect(source).not.toMatch(/https?:\/\//)
  })
})
