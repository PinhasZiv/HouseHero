// A stick figure seen from the side, posed by a few numbers, and the
// keyframe interpolation that turns a handful of poses into a looping
// animation (ExerciseAnimation.tsx draws it).
//
// Coordinates are SVG units in a 120 × 100 box, y pointing down, the floor
// at FLOOR. A standing figure faces right (+x). Angles are in degrees,
// measured like atan2 on screen: 0 points right, 90 points down.
//
// A leg is either placed by its ankle (the knee is solved for, bending
// forward like a real knee) or by its thigh angle and knee bend. An arm is
// either placed by its hand or by its upper-arm angle and elbow bend. That
// way a planted foot stays put while the hips move, and a swinging leg can
// still swing.

export type Pt = readonly [number, number]

export const VIEW_W = 120
export const VIEW_H = 100
export const FLOOR = 94

export const BONES = {
  trunk: 26,
  neck: 3,
  head: 5.5,
  thigh: 22,
  shin: 21,
  foot: 7,
  upperArm: 14,
  forearm: 13,
} as const

/**
 * Leg placed by its ankle; `foot` is the foot's angle, 0 = flat pointing
 * right, + = toes down. The knee bends forward, or the other way with
 * `outward` (the far leg seen from the front, so both knees point out).
 */
export interface LegByAnkle { ankle: Pt; foot?: number; outward?: boolean }
/** Leg placed by angles; `thigh` is the hip-to-knee direction, `knee` the bend (0 = straight). */
export interface LegByAngle { thigh: number; knee: number; foot?: number }
export type Leg = LegByAnkle | LegByAngle

export interface ArmByHand { hand: Pt }
/** `upper` is the shoulder-to-elbow direction, `elbow` the bend (0 = straight). */
export interface ArmByAngle { upper: number; elbow: number }
export type Arm = ArmByHand | ArmByAngle

export interface Pose {
  hip: Pt
  /** Hip-to-shoulder direction, in degrees from straight up; + leans toward +x. */
  trunk: number
  /** The near leg (drawn in front, the one whose knee limit is shown). */
  near: Leg
  far: Leg
  armNear: Arm
  armFar: Arm
}

export type JointName =
  | 'head' | 'shoulder' | 'hip'
  | 'nearKnee' | 'nearAnkle' | 'nearToe' | 'farKnee' | 'farAnkle' | 'farToe'
  | 'nearElbow' | 'nearHand' | 'farElbow' | 'farHand'

export type Joints = Record<JointName, Pt>

export interface Figure {
  joints: Joints
  /** Knee bend of each leg, in degrees (0 = straight). */
  nearKnee: number
  farKnee: number
  /** Direction of the near thigh (hip to knee) and shin (knee to ankle), for drawing the knee bend. */
  nearThigh: number
  nearShin: number
  /** False when a placed ankle or hand was out of reach of its limb. */
  reachable: boolean
}

const RAD = Math.PI / 180
const dir = (deg: number): Pt => [Math.cos(deg * RAD), Math.sin(deg * RAD)]
const add = (p: Pt, deg: number, len: number): Pt => {
  const [dx, dy] = dir(deg)
  return [p[0] + dx * len, p[1] + dy * len]
}
const angleOf = (from: Pt, to: Pt): number => Math.atan2(to[1] - from[1], to[0] - from[0]) / RAD

/** An angle folded into (-180, 180]. */
export function normalize(deg: number): number {
  let a = deg % 360
  if (a <= -180) a += 360
  if (a > 180) a -= 360
  return a
}

export const distance = (a: Pt, b: Pt): number => Math.hypot(b[0] - a[0], b[1] - a[1])

/**
 * Two-bone reach: the middle joint between `root` and `target`, on the side
 * where lower − upper turns by `sign` (+1 for a knee, −1 for an elbow).
 */
function solve(root: Pt, target: Pt, upper: number, lower: number, sign: 1 | -1) {
  const d = distance(root, target)
  const reachable = d <= upper + lower + 0.01 && d >= Math.abs(upper - lower) - 0.01
  const clamped = Math.min(Math.max(d, Math.abs(upper - lower) + 1e-6), upper + lower - 1e-6)
  const base = angleOf(root, target)
  const spread = Math.acos((upper * upper + clamped * clamped - lower * lower) / (2 * upper * clamped)) / RAD
  for (const s of [1, -1]) {
    const upperAngle = base + s * spread
    const mid = add(root, upperAngle, upper)
    const end = add(root, base, clamped)
    const lowerAngle = angleOf(mid, end)
    const bend = normalize(lowerAngle - upperAngle)
    if (Math.sign(bend) === sign || Math.abs(bend) < 1e-6) {
      return { mid, end, upperAngle, lowerAngle, bend: Math.abs(bend), reachable }
    }
  }
  /* c8 ignore next */
  throw new Error('no solution')
}

function placeLeg(hip: Pt, leg: Leg) {
  if ('ankle' in leg) {
    const { mid, end, upperAngle, lowerAngle, bend, reachable } =
      solve(hip, leg.ankle, BONES.thigh, BONES.shin, leg.outward ? -1 : 1)
    return { knee: mid, ankle: end, thigh: upperAngle, shin: lowerAngle, bend, reachable, foot: leg.foot ?? 0 }
  }
  const knee = add(hip, leg.thigh, BONES.thigh)
  const shin = leg.thigh + leg.knee
  const ankle = add(knee, shin, BONES.shin)
  return { knee, ankle, thigh: leg.thigh, shin, bend: Math.abs(leg.knee), reachable: true, foot: leg.foot ?? shin - 90 }
}

function placeArm(shoulder: Pt, arm: Arm) {
  if ('hand' in arm) {
    const { mid, end, reachable } = solve(shoulder, arm.hand, BONES.upperArm, BONES.forearm, -1)
    return { elbow: mid, hand: end, reachable }
  }
  const elbow = add(shoulder, arm.upper, BONES.upperArm)
  return { elbow, hand: add(elbow, arm.upper - arm.elbow, BONES.forearm), reachable: true }
}

/** Where every joint is in a pose. `footLength` is shorter for a figure seen from the front. */
export function figureOf(pose: Pose, footLength: number = BONES.foot): Figure {
  const shoulderAngle = pose.trunk - 90
  const shoulder = add(pose.hip, shoulderAngle, BONES.trunk)
  const head = add(shoulder, shoulderAngle, BONES.neck + BONES.head)
  const near = placeLeg(pose.hip, pose.near)
  const far = placeLeg(pose.hip, pose.far)
  const armNear = placeArm(shoulder, pose.armNear)
  const armFar = placeArm(shoulder, pose.armFar)
  return {
    joints: {
      head, shoulder, hip: pose.hip,
      nearKnee: near.knee, nearAnkle: near.ankle, nearToe: add(near.ankle, near.foot, footLength),
      farKnee: far.knee, farAnkle: far.ankle, farToe: add(far.ankle, far.foot, footLength),
      nearElbow: armNear.elbow, nearHand: armNear.hand,
      farElbow: armFar.elbow, farHand: armFar.hand,
    },
    nearKnee: near.bend,
    farKnee: far.bend,
    nearThigh: near.thigh,
    nearShin: near.shin,
    reachable: near.reachable && far.reachable && armNear.reachable && armFar.reachable,
  }
}

// --------------------------------------------------------------- motion ---

export interface Keyframe {
  /** Where in the loop this pose falls, from 0 (the first keyframe) to below 1. */
  at: number
  pose: Pose
}

const ease = (t: number): number => t * t * (3 - 2 * t)

type Shape = number | boolean | readonly Shape[] | { readonly [key: string]: Shape }

function lerp<T extends Shape>(a: T, b: T, t: number): T {
  if (typeof a === 'number' && typeof b === 'number') return (a + (b - a) * t) as T
  if (typeof a === 'boolean' && a === b) return a
  if (Array.isArray(a) && Array.isArray(b)) return a.map((x: Shape, i: number) => lerp(x, b[i] as Shape, t)) as unknown as T
  if (typeof a === 'object' && typeof b === 'object') {
    const out: Record<string, Shape> = {}
    for (const key of Object.keys(a)) {
      if (!(key in b)) throw new Error(`keyframes differ in shape at "${key}"`)
      out[key] = lerp((a as Record<string, Shape>)[key], (b as Record<string, Shape>)[key], t)
    }
    if (Object.keys(b).length !== Object.keys(a).length) throw new Error('keyframes differ in shape')
    return out as T
  }
  throw new Error('keyframes differ in shape')
}

/**
 * The pose `t` of the way through the loop (0 to 1, wrapping), eased between
 * keyframes. The first keyframe sits at 0 and the last one eases back to it.
 */
export function poseAt(frames: readonly Keyframe[], t: number): Pose {
  const phase = ((t % 1) + 1) % 1
  let i = frames.length - 1
  while (i > 0 && frames[i].at > phase) i--
  const from = frames[i]
  const to = frames[(i + 1) % frames.length]
  const end = i + 1 < frames.length ? to.at : 1
  const span = end - from.at
  const k = span > 0 ? Math.min(Math.max((phase - from.at) / span, 0), 1) : 0
  return lerp(from.pose as unknown as Shape, to.pose as unknown as Shape, ease(k)) as unknown as Pose
}
