import { describe, expect, it } from 'vitest'
import { ANIMATIONS, animationFor } from './animations'
import { BONES, FLOOR, VIEW_H, VIEW_W, distance, figureOf, poseAt, type Pose } from './figure'
import { EXERCISES, FLEXION, PROGRAM, WARM_UP, type ExerciseId } from './program'
import { sceneOf, stillPoint } from './scene'

const SAMPLES = 240
const moments = Array.from({ length: SAMPLES }, (_, i) => i / SAMPLES)

/** Warm-up, flexion work, and every exercise of phases 1 and 2. */
const firstPhases: ExerciseId[] = [
  ...new Set([
    ...WARM_UP, ...FLEXION,
    ...[PROGRAM[1], PROGRAM[2]].flatMap((phase) => Object.values(phase).flatMap((plan) => plan?.main ?? [])),
  ].map((p) => p.exercise)),
]

const drawn = Object.entries(ANIMATIONS).map(([id, animation]) => ({ id: id as ExerciseId, animation: animation! }))

/** The degrees named in an exercise's knee limit, if it names any. */
function limitDegrees(id: ExerciseId): number | undefined {
  const match = EXERCISES[id].limit?.en.match(/(\d+) degrees/)
  return match ? Number(match[1]) : undefined
}

describe('exercise drawings', () => {
  it('cover the warm-up, the flexion work and every exercise of phases 1 and 2', () => {
    expect(firstPhases.length).toBeGreaterThanOrEqual(20)
    for (const id of firstPhases) expect(animationFor(id), id).toBeDefined()
  })

  it('exist only for exercises in the program', () => {
    for (const { id } of drawn) expect(EXERCISES[id], id).toBeDefined()
  })

  it.each(drawn)('$id loops in 2 to 3 seconds, keyframes in order from 0', ({ animation }) => {
    expect(animation.durationMs).toBeGreaterThanOrEqual(2000)
    expect(animation.durationMs).toBeLessThanOrEqual(3000)
    expect(animation.frames.length).toBeGreaterThanOrEqual(2)
    expect(animation.frames[0].at).toBe(0)
    for (let i = 1; i < animation.frames.length; i++) {
      expect(animation.frames[i].at).toBeGreaterThan(animation.frames[i - 1].at)
    }
    expect(animation.frames[animation.frames.length - 1].at).toBeLessThan(1)
  })

  it.each(drawn)('$id keeps every limb whole, inside the picture and above the floor', ({ animation }) => {
    for (const t of moments) {
      const figure = figureOf(poseAt(animation.frames, t), animation.front ? 3 : BONES.foot)
      expect(figure.reachable, `t=${t}`).toBe(true)
      for (const [joint, [x, y]] of Object.entries(figure.joints)) {
        expect(x, `${joint} at t=${t}`).toBeGreaterThanOrEqual(0)
        expect(x, `${joint} at t=${t}`).toBeLessThanOrEqual(VIEW_W)
        expect(y, `${joint} at t=${t}`).toBeGreaterThanOrEqual(0)
        expect(y, `${joint} at t=${t}`).toBeLessThanOrEqual(Math.min(FLOOR + 0.5, VIEW_H))
      }
    }
  })

  it.each(drawn)('$id shows the knee limit its exercise names, and never bends past it', ({ id, animation }) => {
    const limit = limitDegrees(id)
    expect(animation.kneeLimit).toBe(limit)
    if (limit === undefined) return
    const bends = moments.map((t) => figureOf(poseAt(animation.frames, t)).nearKnee)
    expect(Math.max(...bends)).toBeLessThanOrEqual(limit)
    // Deep enough to show what the limit means.
    expect(Math.max(...bends)).toBeGreaterThanOrEqual(limit - 6)
  })

  it('limits match the plan: about 70 degrees for squats to a bench, 90 for lunges, 60 for the wall sit', () => {
    expect(animationFor('box_squat')?.kneeLimit).toBe(70)
    expect(animationFor('goblet_box_squat')?.kneeLimit).toBe(70)
    expect(animationFor('supported_lunge')?.kneeLimit).toBe(90)
    expect(animationFor('split_squat')?.kneeLimit).toBe(90)
    expect(animationFor('wall_sit')?.kneeLimit).toBe(60)
  })

  it.each(drawn)('$id loops without a jump', ({ animation }) => {
    const first = figureOf(poseAt(animation.frames, 0)).joints
    const last = figureOf(poseAt(animation.frames, 1 - 1e-6)).joints
    for (const joint of Object.keys(first) as Array<keyof typeof first>) {
      expect(distance(first[joint], last[joint]), joint).toBeLessThan(0.05)
    }
  })

  it.each(drawn)('$id moves between no two moments in one jump', ({ animation }) => {
    for (let i = 1; i < SAMPLES; i++) {
      const a = figureOf(poseAt(animation.frames, moments[i - 1])).joints
      const b = figureOf(poseAt(animation.frames, moments[i])).joints
      for (const joint of Object.keys(a) as Array<keyof typeof a>) {
        expect(distance(a[joint], b[joint]), `${joint} at t=${moments[i]}`).toBeLessThan(4)
      }
    }
  })

  it('keeps a planted foot in place while the hips move', () => {
    const squat = animationFor('box_squat')!
    const ankles = moments.map((t) => figureOf(poseAt(squat.frames, t)).joints.nearAnkle)
    for (const ankle of ankles) expect(distance(ankle, ankles[0])).toBeLessThan(0.01)
    const hips = moments.map((t) => figureOf(poseAt(squat.frames, t)).joints.hip[1])
    expect(Math.max(...hips) - Math.min(...hips)).toBeGreaterThan(8)
  })

  it('draws the exercise\'s band, weight and bench', () => {
    const goblet = sceneOf(animationFor('goblet_box_squat')!, 0).marks
    expect(goblet.some((mark) => mark.kind === 'circle' && mark.role === 'weight')).toBe(true)
    expect(goblet.some((mark) => mark.kind === 'rect' && mark.role === 'prop')).toBe(true)
    const bandWalk = sceneOf(animationFor('lateral_band_walk')!, 0).marks
    expect(bandWalk.filter((mark) => mark.role === 'band')).toHaveLength(1)
  })

  it('stops, with motion off, at the end of the movement', () => {
    const squat = animationFor('box_squat')!
    const bend = figureOf(poseAt(squat.frames, stillPoint(squat))).nearKnee
    expect(bend).toBeGreaterThan(60)
    const top = figureOf(poseAt(squat.frames, 0)).nearKnee
    expect(top).toBeLessThan(20)
  })
})

describe('the knee mark', () => {
  it('draws the bend and a dashed limit with its degrees, only where the exercise has a limit', () => {
    const squat = sceneOf(animationFor('box_squat')!, 0.5).marks
    expect(squat.some((mark) => mark.kind === 'path' && mark.role === 'bend')).toBe(true)
    expect(squat.some((mark) => mark.kind === 'line' && mark.role === 'limit')).toBe(true)
    expect(squat.find((mark) => mark.kind === 'text')).toMatchObject({ text: '70°' })

    const bridge = sceneOf(animationFor('bridge')!, 0.5).marks
    expect(bridge.some((mark) => mark.role === 'limit' || mark.role === 'bend')).toBe(false)
  })

  it('puts the dashed limit on the bending side of the thigh, the limit\'s degrees away', () => {
    const squat = animationFor('box_squat')!
    const { marks, figure } = sceneOf(squat, stillPoint(squat))
    const limit = marks.find((mark) => mark.kind === 'line' && mark.role === 'limit')
    if (limit?.kind !== 'line') throw new Error('no limit mark')
    const angle = (Math.atan2(limit.to[1] - limit.from[1], limit.to[0] - limit.from[0]) * 180) / Math.PI
    const fromThigh = ((angle - figure.nearThigh + 540) % 360) - 180
    expect(fromThigh).toBeCloseTo(70, 5)
    // The shin sits just inside it.
    const shinFromThigh = ((figure.nearShin - figure.nearThigh + 540) % 360) - 180
    expect(shinFromThigh).toBeGreaterThan(0)
    expect(shinFromThigh).toBeLessThanOrEqual(70)
  })
})

describe('the figure', () => {
  const standing: Pose = {
    hip: [50, 51],
    trunk: 0,
    near: { ankle: [52, 93] },
    far: { thigh: 90, knee: 30 },
    armNear: { upper: 90, elbow: 0 },
    armFar: { hand: [60, 40] },
  }

  it('keeps every bone its own length', () => {
    const j = figureOf(standing).joints
    expect(distance(j.hip, j.shoulder)).toBeCloseTo(BONES.trunk, 6)
    expect(distance(j.hip, j.nearKnee)).toBeCloseTo(BONES.thigh, 6)
    expect(distance(j.nearKnee, j.nearAnkle)).toBeCloseTo(BONES.shin, 6)
    expect(distance(j.hip, j.farKnee)).toBeCloseTo(BONES.thigh, 6)
    expect(distance(j.farKnee, j.farAnkle)).toBeCloseTo(BONES.shin, 6)
    expect(distance(j.shoulder, j.farElbow)).toBeCloseTo(BONES.upperArm, 6)
    expect(distance(j.farElbow, j.farHand)).toBeCloseTo(BONES.forearm, 6)
    expect(distance(j.nearAnkle, j.nearToe)).toBeCloseTo(BONES.foot, 6)
  })

  it('reaches a placed ankle and hand exactly', () => {
    const j = figureOf(standing).joints
    expect(distance(j.nearAnkle, [52, 93])).toBeLessThan(1e-6)
    expect(distance(j.farHand, [60, 40])).toBeLessThan(1e-6)
  })

  it('bends a knee forward and an elbow forward-up, like a body facing right', () => {
    const bent = figureOf({ ...standing, hip: [48, 60] })
    expect(bent.joints.nearKnee[0]).toBeGreaterThan(Math.max(bent.joints.hip[0], bent.joints.nearAnkle[0]))
    expect(bent.nearKnee).toBeGreaterThan(40)
    const arm = figureOf({ ...standing, armNear: { upper: 90, elbow: 90 } }).joints
    expect(arm.nearHand[0]).toBeGreaterThan(arm.nearElbow[0])
  })

  it('bends the far knee the other way when told to point it outward', () => {
    const front = figureOf({ ...standing, hip: [60, 55], near: { ankle: [66, 93] }, far: { ankle: [54, 93], outward: true } })
    expect(front.joints.nearKnee[0]).toBeGreaterThan(63)
    expect(front.joints.farKnee[0]).toBeLessThan(57)
  })

  it('reports a placed ankle that is out of reach', () => {
    expect(figureOf({ ...standing, near: { ankle: [52, 99] } }).reachable).toBe(false)
  })

  it('eases between keyframes and wraps around the loop', () => {
    const frames = [{ at: 0, pose: standing }, { at: 0.5, pose: { ...standing, hip: [50, 61] as const } }]
    expect(poseAt(frames, 0).hip[1]).toBe(51)
    expect(poseAt(frames, 0.25).hip[1]).toBeCloseTo(56, 6)
    expect(poseAt(frames, 0.5).hip[1]).toBe(61)
    expect(poseAt(frames, 0.75).hip[1]).toBeCloseTo(56, 6)
    expect(poseAt(frames, 1.25).hip[1]).toBeCloseTo(56, 6)
    // Eased: slow at the ends.
    expect(poseAt(frames, 0.05).hip[1] - 51).toBeLessThan(1)
  })

  it('refuses keyframes of different shapes', () => {
    const frames = [{ at: 0, pose: standing }, { at: 0.5, pose: { ...standing, near: { thigh: 90, knee: 0 } } }]
    expect(() => poseAt(frames, 0.25)).toThrow(/shape/)
  })
})
