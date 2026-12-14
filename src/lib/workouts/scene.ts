// What to draw for one moment of an exercise animation: the props, the
// floor, the figure as lines and a head, any band or weight, and the near
// knee's bend against its limit. Plain data, so ExerciseAnimation.tsx only
// maps it to SVG, and tests can check it.

import type { ExerciseAnimation } from './animations'
import { BONES, FLOOR, VIEW_W, figureOf, normalize, poseAt, type Figure, type JointName, type Pt } from './figure'

export type Mark =
  | { kind: 'line'; from: Pt; to: Pt; role: 'floor' | 'prop' | 'band' | 'far' | 'body' | 'near' | 'limit' }
  | { kind: 'circle'; at: Pt; r: number; role: 'prop' | 'head' | 'weight' }
  | { kind: 'rect'; x: number; y: number; w: number; h: number; role: 'prop' }
  | { kind: 'path'; d: string; role: 'bend' }
  | { kind: 'text'; at: Pt; text: string; role: 'limit' }

export interface Scene {
  marks: Mark[]
  figure: Figure
}

const RAD = Math.PI / 180
const along = (p: Pt, deg: number, len: number): Pt => [p[0] + Math.cos(deg * RAD) * len, p[1] + Math.sin(deg * RAD) * len]
const round = (n: number): number => Math.round(n * 100) / 100
const fmt = (p: Pt): string => `${round(p[0])} ${round(p[1])}`

const limb = (j: Figure['joints'], names: JointName[], role: 'far' | 'near' | 'body'): Mark[] =>
  names.slice(1).map((name, i) => ({ kind: 'line' as const, from: j[names[i]], to: j[name], role }))

/** The near knee's bend, as an arc, and the most it may bend, as a dashed mark. */
function kneeMarks(figure: Figure, limit: number | undefined): Mark[] {
  if (limit === undefined) return []
  const knee = figure.joints.nearKnee
  const turn = normalize(figure.nearShin - figure.nearThigh)
  const sign = turn < 0 ? -1 : 1
  const radius = 6
  const marks: Mark[] = []
  if (Math.abs(turn) > 4) {
    const start = along(knee, figure.nearThigh, radius)
    const end = along(knee, figure.nearShin, radius)
    marks.push({ kind: 'path', d: `M ${fmt(knee)} L ${fmt(start)} A ${radius} ${radius} 0 0 ${sign > 0 ? 1 : 0} ${fmt(end)} Z`, role: 'bend' })
  }
  const limitAngle = figure.nearThigh + sign * limit
  marks.push({ kind: 'line', from: knee, to: along(knee, limitAngle, BONES.shin * 0.7), role: 'limit' })
  marks.push({ kind: 'text', at: along(knee, limitAngle, BONES.shin * 0.7 + 5), text: `${limit}°`, role: 'limit' })
  return marks
}

/** Everything to draw `t` of the way through the loop (0 to 1). */
export function sceneOf(animation: ExerciseAnimation, t: number): Scene {
  const figure = figureOf(poseAt(animation.frames, t), animation.front ? 3 : BONES.foot)
  const j = figure.joints
  const marks: Mark[] = []

  for (const prop of animation.props ?? []) {
    if (prop.kind === 'rect') marks.push({ ...prop, role: 'prop' })
    else if (prop.kind === 'line') marks.push({ ...prop, role: 'prop' })
    else marks.push({ ...prop, role: 'prop' })
  }
  marks.push({ kind: 'line', from: [4, FLOOR], to: [VIEW_W - 4, FLOOR], role: 'floor' })

  marks.push(...limb(j, ['hip', 'farKnee', 'farAnkle', 'farToe'], 'far'))
  marks.push(...limb(j, ['shoulder', 'farElbow', 'farHand'], 'far'))
  marks.push(...limb(j, ['hip', 'shoulder'], 'body'))
  marks.push({ kind: 'circle', at: j.head, r: BONES.head, role: 'head' })
  marks.push(...limb(j, ['hip', 'nearKnee', 'nearAnkle', 'nearToe'], 'near'))
  marks.push(...limb(j, ['shoulder', 'nearElbow', 'nearHand'], 'near'))

  for (const band of animation.bands ?? []) {
    marks.push({ kind: 'line', from: j[band.from], to: typeof band.to === 'string' ? j[band.to] : band.to, role: 'band' })
  }
  if (animation.weight) marks.push({ kind: 'circle', at: j[animation.weight], r: 3.2, role: 'weight' })
  marks.push(...kneeMarks(figure, animation.kneeLimit))

  return { marks, figure }
}

/** The moment shown when motion is off: the end of the movement, unless the animation names another. */
export const stillPoint = (animation: ExerciseAnimation): number => animation.still ?? animation.frames[1]?.at ?? 0
