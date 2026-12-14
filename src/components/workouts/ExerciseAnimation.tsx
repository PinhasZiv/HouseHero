import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../../lib/i18n'
import type { ExerciseAnimation as Animation } from '../../lib/workouts/animations'
import { VIEW_H, VIEW_W } from '../../lib/workouts/figure'
import { sceneOf, stillPoint, type Mark } from '../../lib/workouts/scene'

interface ExerciseAnimationProps {
  animation: Animation
  /** The exercise's name, for the drawing's accessible label. */
  name: string
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
}

function MarkView({ mark }: { mark: Mark }) {
  const className = `anim-${mark.role}`
  switch (mark.kind) {
    case 'line':
      return <line className={className} x1={mark.from[0]} y1={mark.from[1]} x2={mark.to[0]} y2={mark.to[1]} />
    case 'circle':
      return <circle className={className} cx={mark.at[0]} cy={mark.at[1]} r={mark.r} />
    case 'rect':
      return <rect className={className} x={mark.x} y={mark.y} width={mark.w} height={mark.h} rx={1} />
    case 'path':
      return <path className={className} d={mark.d} />
    case 'text':
      return <text className={className} x={mark.at[0]} y={mark.at[1]} textAnchor="middle" dominantBaseline="middle">{mark.text}</text>
  }
}

/**
 * A short looping drawing of an exercise: a stick figure that shows the
 * movement, and where the knee has a limit, how far it may bend. It can be
 * paused; with reduced motion on, it starts paused at the end of the
 * movement.
 */
export function ExerciseAnimation({ animation, name }: ExerciseAnimationProps) {
  const { t } = useI18n()
  const [playing, setPlaying] = useState(() => !prefersReducedMotion())
  const [phase, setPhase] = useState(() => (prefersReducedMotion() ? stillPoint(animation) : 0))
  const phaseRef = useRef(phase)
  phaseRef.current = phase

  useEffect(() => {
    if (!playing) return
    const start = performance.now() - phaseRef.current * animation.durationMs
    let frameId = 0
    const tick = (now: number) => {
      setPhase((((now - start) / animation.durationMs) % 1 + 1) % 1)
      frameId = requestAnimationFrame(tick)
    }
    frameId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frameId)
  }, [playing, animation])

  const { marks } = sceneOf(animation, phase)
  const label = animation.kneeLimit === undefined
    ? t.workouts.exercise.drawing(name)
    : t.workouts.exercise.drawingWithLimit(name, animation.kneeLimit)

  return (
    <figure className="exercise-animation">
      <svg viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} role="img" aria-label={label} direction="ltr">
        {marks.map((mark, i) => <MarkView key={i} mark={mark} />)}
      </svg>
      <figcaption>
        {animation.kneeLimit !== undefined && <span className="muted small">{t.workouts.exercise.limitMark}</span>}
        <button type="button" className="btn btn-ghost exercise-animation-toggle" onClick={() => setPlaying((on) => !on)}>
          {playing ? t.workouts.exercise.pauseDrawing : t.workouts.exercise.playDrawing}
        </button>
      </figcaption>
    </figure>
  )
}
