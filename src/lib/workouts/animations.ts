// Short looping drawings of the exercises: a stick figure seen from the side
// (or from the front, for side-to-side moves), drawn in code, that shows the
// movement and how far the knee may bend. No images, videos or outside
// services. ExerciseAnimation.tsx draws them; figure.ts does the posing.
//
// For now these cover the warm-up, the flexion work and every exercise of
// phases 1 and 2; the rest follow. Each one loops in 2 to 3 seconds, and an
// exercise with a knee limit never bends the knee past it.

import type { ExerciseId } from './program'
import { FLOOR, type Arm, type JointName, type Keyframe, type Leg, type Pose, type Pt } from './figure'

/** A fixed shape behind the figure: a bench, a wall, a step, a bike. */
export type Prop =
  | { kind: 'rect'; x: number; y: number; w: number; h: number }
  | { kind: 'line'; from: Pt; to: Pt }
  | { kind: 'circle'; at: Pt; r: number }

export interface ExerciseAnimation {
  /** One loop, in milliseconds (2000 to 3000). */
  durationMs: number
  frames: Keyframe[]
  props?: Prop[]
  /** An elastic band or a towel, stretched between two points of the figure or a fixed point. */
  bands?: Array<{ from: JointName; to: JointName | Pt }>
  /** A weight held in this hand. */
  weight?: JointName
  /** The most the near knee may bend, in degrees: drawn as a dashed mark at the knee. */
  kneeLimit?: number
  /** Seen from the front: feet drawn short, as they point at the viewer. */
  front?: boolean
  /** The moment (0 to 1) drawn when motion is off. Defaults to the second keyframe. */
  still?: number
}

// ---------------------------------------------------------------- helpers ---

const GROUND = FLOOR - 1
const at = (x: number, y = GROUND): Pt => [x, y]
const planted = (x: number, foot = 0, y = GROUND): Leg => ({ ankle: [x, y], foot })
const hanging: Arm = { upper: 92, elbow: 12 }
const frame = (time: number, pose: Pose): Keyframe => ({ at: time, pose })

/** The same pose with some fields changed. */
const pose = (base: Pose, change: Partial<Pose>): Pose => ({ ...base, ...change })

// ------------------------------------------------------------------ props ---

const wall = (x: number): Prop => ({ kind: 'rect', x, y: 8, w: 4, h: FLOOR - 8 })
const bench = (x: number, top: number, w = 18): Prop => ({ kind: 'rect', x, y: top, w, h: FLOOR - top })
const post = (x: number, top: number): Prop => ({ kind: 'line', from: [x, top], to: [x, FLOOR] })

const CHAIR: Prop[] = [
  { kind: 'rect', x: 34, y: 73, w: 20, h: 2.5 },
  { kind: 'line', from: [36, 75], to: [36, FLOOR] },
  { kind: 'line', from: [52, 75], to: [52, FLOOR] },
  { kind: 'line', from: [34.5, 73], to: [34.5, 44] },
]

const CRANK: Pt = [62, 76]
const BIKE: Prop[] = [
  { kind: 'line', from: [36, FLOOR], to: [88, FLOOR] },
  { kind: 'line', from: [47, 54], to: [CRANK[0], CRANK[1]] },
  { kind: 'line', from: [CRANK[0], CRANK[1]], to: [80, 50] },
  { kind: 'line', from: [CRANK[0], CRANK[1]], to: [52, FLOOR] },
  { kind: 'line', from: [CRANK[0], CRANK[1]], to: [74, FLOOR] },
  { kind: 'rect', x: 40, y: 51, w: 12, h: 2.5 },
  { kind: 'line', from: [77, 46], to: [83, 46] },
  { kind: 'circle', at: CRANK, r: 8 },
]

// ----------------------------------------------------------------- bike ---

/** Pedalling: each foot goes round the crank, the two half a turn apart. */
function pedalling(turns: number, durationMs: number): ExerciseAnimation {
  const steps = 8 * turns
  const radius = 8
  const pedal = (deg: number): Leg => {
    const rad = (deg * Math.PI) / 180
    return { ankle: [CRANK[0] + radius * Math.cos(rad), CRANK[1] + radius * Math.sin(rad) - 1], foot: 8 }
  }
  const frames: Keyframe[] = []
  for (let i = 0; i < steps; i++) {
    const deg = (360 * i * turns) / steps
    frames.push(frame(i / steps, {
      hip: [47, 50],
      trunk: 32,
      near: pedal(deg),
      far: pedal(deg + 180),
      armNear: { hand: [79, 46] },
      armFar: { hand: [78, 47] },
    }))
  }
  return { durationMs, frames, props: BIKE }
}

// ------------------------------------------------------------- standing ---

const STAND: Pose = {
  hip: [56, 50.5],
  trunk: 0,
  near: planted(58),
  far: planted(55),
  armNear: hanging,
  armFar: { upper: 95, elbow: 10 },
}

// ---------------------------------------------------------------- squats ---

function boxSquat(holdWeight: boolean): ExerciseAnimation {
  const arms = (lean: number): Pick<Pose, 'armNear' | 'armFar'> => holdWeight
    ? { armNear: { upper: 66 - lean / 2, elbow: 118 }, armFar: { upper: 68 - lean / 2, elbow: 118 } }
    : { armNear: { upper: 90 - lean * 1.6, elbow: 8 }, armFar: { upper: 92 - lean * 1.6, elbow: 8 } }
  const top = pose(STAND, { hip: [55, 50.5], trunk: 4, near: planted(60), far: planted(57), ...arms(4) })
  const bottom = pose(STAND, { hip: [45.5, 60.5], trunk: 32, near: planted(60), far: planted(57), ...arms(32) })
  return {
    durationMs: 2800,
    frames: [frame(0, top), frame(0.12, top), frame(0.5, bottom), frame(0.6, bottom)],
    still: 0.5,
    props: [bench(28, 64)],
    weight: holdWeight ? 'nearHand' : undefined,
    kneeLimit: 70,
  }
}

// ------------------------------------------------------------- lying down ---

const LYING_Y = FLOOR - 5

function bridge(singleLeg: boolean): ExerciseAnimation {
  const arms = { armNear: { upper: 3, elbow: 0 }, armFar: { upper: 2, elbow: 0 } }
  const down: Pose = {
    hip: [52, LYING_Y],
    trunk: -90,
    near: planted(75),
    far: singleLeg ? { thigh: -28, knee: 0 } : planted(73),
    ...arms,
  }
  const up: Pose = {
    ...down,
    hip: [48.5, 75],
    trunk: -121,
    far: singleLeg ? { thigh: -31, knee: 0 } : planted(73),
  }
  return { durationMs: 2600, frames: [frame(0, down), frame(0.4, up), frame(0.62, up)] }
}

// ----------------------------------------------------------- the library ---

export const ANIMATIONS: Partial<Record<ExerciseId, ExerciseAnimation>> = {
  bike_warmup: pedalling(2, 2800),
  bike_intervals: pedalling(3, 2400),

  leg_swings: (() => {
    const base: Pose = {
      hip: [52, 50.5],
      trunk: 0,
      near: { thigh: 90, knee: 18, foot: 0 },
      far: planted(53),
      armNear: { hand: [66, 44] },
      armFar: { upper: 98, elbow: 10 },
    }
    return {
      durationMs: 2400,
      frames: [
        frame(0, base),
        frame(0.25, pose(base, { near: { thigh: 52, knee: 12, foot: -25 } })),
        frame(0.5, base),
        frame(0.75, pose(base, { near: { thigh: 122, knee: 22, foot: 25 } })),
      ],
      props: [post(68, 42)],
    }
  })(),

  chair_flexion: (() => {
    const base: Pose = {
      hip: [46, 70],
      trunk: 2,
      near: planted(70),
      far: planted(68),
      armNear: { hand: [60, 66] },
      armFar: { hand: [58, 67] },
    }
    const bent = pose(base, { near: planted(58, 0, GROUND - 0.5) })
    return {
      durationMs: 3000,
      frames: [frame(0, base), frame(0.35, bent), frame(0.75, bent)],
      props: CHAIR,
    }
  })(),

  heel_slide: (() => {
    const straight: Pose = {
      hip: [55, LYING_Y],
      trunk: -90,
      near: planted(96.5, -80),
      far: { thigh: 0, knee: 0, foot: -80 },
      armNear: { hand: [50, 80] },
      armFar: { hand: [49, 81] },
    }
    const bent = pose(straight, { near: planted(78, -60), armNear: { hand: [46, 77] }, armFar: { hand: [45, 78] } })
    return {
      durationMs: 3000,
      frames: [frame(0, straight), frame(0.45, bent), frame(0.6, bent)],
      bands: [{ from: 'nearHand', to: 'nearToe' }],
    }
  })(),

  wall_tke: (() => {
    const bent: Pose = {
      hip: [56, 51],
      trunk: 4,
      near: planted(58),
      far: planted(56),
      armNear: { hand: [79, 36] },
      armFar: { hand: [79, 38] },
    }
    const straight = pose(bent, { hip: [57.6, 50.05], trunk: 2 })
    return {
      durationMs: 2400,
      frames: [frame(0, bent), frame(0.35, straight), frame(0.65, straight)],
      props: [wall(82)],
      bands: [{ from: 'nearKnee', to: [82, 70] }],
    }
  })(),

  supported_lunge: (() => {
    const top: Pose = {
      hip: [52, 53],
      trunk: 6,
      near: planted(66),
      far: planted(37, 38, GROUND - 4),
      armNear: { hand: [70, 47] },
      armFar: { upper: 98, elbow: 10 },
    }
    const bottom = pose(top, { hip: [51, 64.8], trunk: 4 })
    return {
      durationMs: 2800,
      frames: [frame(0, top), frame(0.45, bottom), frame(0.55, bottom)],
      props: [post(72, 44)],
      kneeLimit: 90,
    }
  })(),

  box_squat: boxSquat(false),
  goblet_box_squat: boxSquat(true),

  bridge: bridge(false),
  sl_bridge: bridge(true),

  calf_raise: (() => {
    const down = pose(STAND, { hip: [55, 50.4], near: planted(57), far: planted(54) })
    const up = pose(down, { hip: [55, 46.4], near: planted(57, 35, GROUND - 4), far: planted(54, 35, GROUND - 4) })
    return { durationMs: 2800, frames: [frame(0, down), frame(0.22, up), frame(0.36, up)] }
  })(),

  sl_calf_raise: (() => {
    const down: Pose = {
      hip: [55, 50.4],
      trunk: 5,
      near: planted(57),
      far: { thigh: 100, knee: 75, foot: 60 },
      armNear: { hand: [76, 38] },
      armFar: { upper: 100, elbow: 10 },
    }
    const up = pose(down, { hip: [55, 46.4], near: planted(57, 35, GROUND - 4) })
    return {
      durationMs: 2800,
      frames: [frame(0, down), frame(0.22, up), frame(0.36, up)],
      props: [wall(78)],
    }
  })(),

  lateral_band_walk: (() => {
    const step = (hipX: number, near: Pt, far: Pt): Pose => ({
      hip: [hipX, 51],
      trunk: 0,
      near: { ankle: near, foot: 0 },
      far: { ankle: far, foot: 180, outward: true },
      armNear: { upper: 78, elbow: 0 },
      armFar: { upper: 102, elbow: 0 },
    })
    const lifted = (x: number): Pt => [x, GROUND - 3]
    return {
      durationMs: 3000,
      front: true,
      still: 0.25,
      frames: [
        frame(0, step(60, at(65), at(55))),
        frame(0.15, step(62, lifted(70), at(55))),
        frame(0.25, step(64, at(72), at(55))),
        frame(0.4, step(66, at(72), lifted(60))),
        frame(0.5, step(67, at(72), at(62))),
        frame(0.65, step(65, at(72), lifted(57))),
        frame(0.75, step(63.5, at(72), at(55))),
        frame(0.9, step(61.5, lifted(67), at(55))),
      ],
      bands: [{ from: 'nearAnkle', to: 'farAnkle' }],
    }
  })(),

  plank: (() => {
    const hold: Pose = {
      hip: [55, 81.3],
      trunk: 85,
      near: { thigh: 175, knee: 0, foot: 100 },
      far: { thigh: 175.5, knee: 0, foot: 100 },
      armNear: { upper: 90, elbow: 90 },
      armFar: { upper: 91, elbow: 90 },
    }
    const breathe = pose(hold, { hip: [55, 80.6], trunk: 86.5, near: { thigh: 174, knee: 0, foot: 101 }, far: { thigh: 174.5, knee: 0, foot: 101 } })
    return { durationMs: 2600, frames: [frame(0, hold), frame(0.5, breathe)] }
  })(),

  side_plank: (() => {
    const lifted: Pose = {
      hip: [57.2, 83.9],
      trunk: 79.1,
      near: { thigh: 169.1, knee: 0, foot: 0 },
      far: { thigh: 168.3, knee: 0, foot: 0 },
      armNear: { hand: [93, GROUND] },
      armFar: { upper: 168, elbow: 0 },
    }
    const down = pose(lifted, {
      hip: [55, 89],
      trunk: 70,
      near: { thigh: 176, knee: 0, foot: 0 },
      far: { thigh: 175.3, knee: 0, foot: 0 },
      armFar: { upper: 162, elbow: 0 },
    })
    return { durationMs: 3000, front: true, frames: [frame(0, down), frame(0.3, lifted), frame(0.8, lifted)] }
  })(),

  single_leg_stance: (() => {
    const base: Pose = {
      hip: [55, 50.5],
      trunk: 0,
      near: planted(56.5),
      far: { thigh: 95, knee: 90, foot: 0 },
      armNear: { upper: 80, elbow: 10 },
      armFar: { upper: 100, elbow: 10 },
    }
    return {
      durationMs: 3000,
      frames: [
        frame(0, base),
        frame(0.33, pose(base, { hip: [56.2, 50.6], trunk: 2, armNear: { upper: 72, elbow: 10 } })),
        frame(0.66, pose(base, { hip: [54, 50.6], trunk: -2, armFar: { upper: 108, elbow: 10 } })),
      ],
    }
  })(),

  unstable_stance: (() => {
    const CUSHION_TOP = FLOOR - 5
    const base: Pose = {
      hip: [55, CUSHION_TOP - 43.5],
      trunk: 0,
      near: planted(56.5, 0, CUSHION_TOP - 1),
      far: { thigh: 95, knee: 90, foot: 0 },
      armNear: { upper: 76, elbow: 10 },
      armFar: { upper: 104, elbow: 10 },
    }
    return {
      durationMs: 2600,
      frames: [
        frame(0, base),
        frame(0.25, pose(base, { hip: [57, CUSHION_TOP - 43.3], trunk: 3, near: planted(57, 4, CUSHION_TOP - 1), armNear: { upper: 64, elbow: 10 } })),
        frame(0.5, base),
        frame(0.75, pose(base, { hip: [53.5, CUSHION_TOP - 43.3], trunk: -3, near: planted(56, -4, CUSHION_TOP - 1), armFar: { upper: 116, elbow: 10 } })),
      ],
      props: [{ kind: 'rect', x: 48, y: CUSHION_TOP, w: 20, h: 5 }],
    }
  })(),

  pallof_press: (() => {
    const chest: Pose = {
      hip: [55, 51],
      trunk: 0,
      near: planted(59),
      far: planted(51),
      armNear: { hand: [62, 33] },
      armFar: { hand: [61, 34] },
    }
    const pressed = pose(chest, { armNear: { hand: [80, 30] }, armFar: { hand: [79, 31] } })
    return {
      durationMs: 2600,
      frames: [frame(0, chest), frame(0.3, pressed), frame(0.65, pressed)],
      props: [post(12, 20)],
      bands: [{ from: 'nearHand', to: [12, 31] }],
    }
  })(),

  step_down: (() => {
    const STEP_TOP = FLOOR - 8
    const top: Pose = {
      hip: [58, STEP_TOP - 43.5],
      trunk: 3,
      near: planted(60, 0, STEP_TOP - 1),
      far: { ankle: [68, STEP_TOP - 4], foot: 20 },
      armNear: { upper: 80, elbow: 10 },
      armFar: { upper: 100, elbow: 10 },
    }
    const bottom = pose(top, {
      hip: [55, 50],
      trunk: 20,
      far: { ankle: [69, GROUND - 4.5], foot: 45 },
      armNear: { upper: 60, elbow: 10 },
      armFar: { upper: 66, elbow: 10 },
    })
    return {
      durationMs: 3000,
      frames: [frame(0, top), frame(0.5, bottom), frame(0.6, bottom)],
      props: [bench(46, STEP_TOP, 22)],
    }
  })(),

  split_squat: (() => {
    const top: Pose = {
      hip: [53, 53],
      trunk: 2,
      near: planted(66),
      far: planted(36, 40, GROUND - 4),
      armNear: hanging,
      armFar: { upper: 95, elbow: 10 },
    }
    const bottom = pose(top, { hip: [52, 65] })
    return { durationMs: 2800, frames: [frame(0, top), frame(0.45, bottom), frame(0.55, bottom)], kneeLimit: 90 }
  })(),

  sl_rdl: (() => {
    const top: Pose = {
      hip: [56, 50.5],
      trunk: 0,
      near: planted(58),
      far: { thigh: 96, knee: 6, foot: 6 },
      armNear: { upper: 90, elbow: 0 },
      armFar: { upper: 92, elbow: 0 },
    }
    const bottom = pose(top, { hip: [52, 51], trunk: 80, far: { thigh: 170, knee: 0, foot: 80 } })
    return { durationMs: 3000, frames: [frame(0, top), frame(0.45, bottom), frame(0.55, bottom)] }
  })(),

  wall_sit: (() => {
    const high: Pose = {
      hip: [37, 56.6],
      trunk: 0,
      near: planted(59),
      far: planted(57),
      armNear: { upper: 80, elbow: 10 },
      armFar: { upper: 82, elbow: 10 },
    }
    const low = pose(high, { hip: [37, 62.5] })
    return {
      durationMs: 3000,
      frames: [frame(0, high), frame(0.35, low), frame(0.8, low)],
      props: [wall(29)],
      kneeLimit: 60,
    }
  })(),
}

/** The drawing for an exercise, if it has one yet. */
export const animationFor = (id: ExerciseId): ExerciseAnimation | undefined => ANIMATIONS[id]
