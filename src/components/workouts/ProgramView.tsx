import { useEffect, useState } from 'react'
import { formatDate, weekdayName } from '../../lib/format'
import { useI18n } from '../../lib/i18n'
import { addDays } from '../../lib/taskDue'
import * as workoutApi from '../../lib/workouts/api'
import { EXERCISES, FLEXION, WARM_UP, sessionPlan, type Prescription } from '../../lib/workouts/program'
import { WEEK_SHAPES, weekStart, type DayRecord } from '../../lib/workouts/schedule'
import { programState, workoutFor, type WorkoutSession, type WorkoutSettings } from '../../lib/workouts/today'
import { isLaterWeek, phaseCalendar, phaseOn, phaseSessions, typicalWeek } from '../../lib/workouts/viewer'
import { ExerciseSheet } from './ExerciseSheet'

interface VideoProps {
  videos: Record<string, string>
  onSaveVideo: (exerciseId: string, url: string) => Promise<void>
  onRemoveVideo: (exerciseId: string) => Promise<void>
}

/** A read-only list of exercises, each a tap away from its details. */
function ExerciseRows({ items, onOpen }: { items: readonly Prescription[]; onOpen: (item: Prescription) => void }) {
  const { t, language } = useI18n()
  return (
    <ul className="workout-list">
      {items.map((prescription) => {
        const name = EXERCISES[prescription.exercise].name[language]
        return (
          <li key={prescription.exercise} className="workout-item">
            <span className="workout-item-text workout-row-text">
              <span className="workout-item-name">{name}</span>
              <span className="workout-item-dose">{prescription.dose[language]}</span>
            </span>
            <button
              type="button"
              className="workout-info"
              aria-label={t.workouts.detailsAria(name)}
              onClick={() => onOpen(prescription)}
            >
              {t.workouts.details}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

function Sheet({ open, onClose, videos, onSaveVideo, onRemoveVideo }: VideoProps & { open: Prescription | null; onClose: () => void }) {
  if (!open) return null
  return (
    <ExerciseSheet
      prescription={open}
      videoUrl={videos[open.exercise] ?? null}
      onSaveVideo={(url) => onSaveVideo(open.exercise, url)}
      onRemoveVideo={() => onRemoveVideo(open.exercise)}
      onClose={onClose}
    />
  )
}

interface DayData {
  date: string
  climbs: string[]
  records: DayRecord[]
  logged: WorkoutSession | null
}

/**
 * Any day of the program: pick a date and see its session. A day already past
 * shows what was logged; a later day follows the plan as it stands, in the
 * phase the program's calendar expects by then.
 */
export function DayView({ settings, today, ...video }: VideoProps & { settings: WorkoutSettings; today: string }) {
  const { t, language } = useI18n()
  const [date, setDate] = useState(() => addDays(today, 1))
  const [data, setData] = useState<DayData | null>(null)
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState<Prescription | null>(null)

  useEffect(() => {
    let live = true
    setFailed(false)
    const start = weekStart(date)
    const end = addDays(start, 7)
    Promise.all([
      workoutApi.fetchClimbs(start, addDays(start, 6)),
      workoutApi.fetchDayRecords(start, end < today ? end : today),
      date <= today ? workoutApi.fetchSession(date) : Promise.resolve(null),
    ])
      .then(([climbs, records, logged]) => {
        if (live) setData({ date, climbs, records, logged: logged?.session ?? null })
      })
      .catch(() => {
        if (live) setFailed(true)
      })
    return () => {
      live = false
    }
  }, [date, today])

  const ready = data !== null && data.date === date
  const logged = ready ? data.logged : null
  const where = phaseOn(settings, date, today)
  const phase = logged ? logged.phase : where.phase
  const estimated = !logged && where.estimated
  const day = ready
    ? workoutFor({ ...settings, phase }, data.climbs, date, logged?.session_kind ?? null, { today, records: data.records })
    : null
  const state = programState(settings, date)
  const past = date < today

  return (
    <div className="workout-day-view">
      <label className="field">
        <span>{t.workouts.dayView.pick}</span>
        <input
          type="date"
          value={date}
          min={settings.program_start}
          max={addDays(settings.goal_date, -1)}
          onChange={(event) => {
            if (event.target.value) setDate(event.target.value)
          }}
        />
      </label>

      {failed && (
        <p className="error-text" role="alert">
          {t.common.somethingWrong}
        </p>
      )}

      {!failed && !day && <p className="muted">{t.common.loading}</p>}

      {day && (
        <section className="workout-day-preview" aria-live="polite">
          <h2 className="workout-title">
            {formatDate(date, language)}
            {' · '}
            {day.kind ? t.workouts.kindName[day.kind] : t.workouts.dayView.restDay}
          </h2>

          {state === 'before' && <p className="muted">{t.workouts.dayView.before(formatDate(settings.program_start, language))}</p>}
          {state === 'after' && <p className="muted">{t.workouts.dayView.after}</p>}

          {state === 'active' && (
            <p className="muted small">{estimated ? t.workouts.dayView.phaseEstimated(phase) : t.workouts.phase(phase)}</p>
          )}
          {state === 'active' && isLaterWeek(date, today) && <p className="muted small">{t.workouts.dayView.laterWeek}</p>}
          {state === 'active' && day.climbing && day.kind === 'D' && !logged && (
            <p className="muted small">{t.workouts.dayView.climbing}</p>
          )}
          {logged && <p className="status status-ok">{t.workouts.dayView.logged[logged.status]}</p>}
          {state === 'active' && past && !logged && day.kind && <p className="muted small">{t.workouts.dayView.notLogged}</p>}

          {day.kind && (
            <>
              {(['warmUp', 'flexion', 'main'] as const).map((section) => {
                const items = day.items.filter((item) => item.section === section).map((item) => item.prescription)
                if (items.length === 0) return null
                return (
                  <section key={section} className="workout-section">
                    <h3 className="workout-section-title">{t.workouts.sections[section]}</h3>
                    {section === 'main' && day.note && <p className="muted small">{day.note[language]}</p>}
                    <ExerciseRows items={items} onOpen={setOpen} />
                  </section>
                )
              })}
            </>
          )}
        </section>
      )}

      <Sheet open={open} onClose={() => setOpen(null)} {...video} />
    </div>
  )
}

/** The whole program: what every session shares, then each phase in turn. */
export function ProgramOverview({ settings, ...video }: VideoProps & { settings: WorkoutSettings }) {
  const { t, language } = useI18n()
  const [open, setOpen] = useState<Prescription | null>(null)
  const spans = phaseCalendar(settings)

  return (
    <div className="workout-overview">
      <section className="workout-section">
        <h2 className="workout-title">{t.workouts.overview.everySession}</h2>
        <ExerciseRows items={[...WARM_UP, ...FLEXION]} onOpen={setOpen} />
      </section>

      <p className="muted small">{t.workouts.overview.calendarNote}</p>

      {spans.map((span) => {
        const shape = WEEK_SHAPES[span.phase]
        const week = typicalWeek(span.phase, settings.training_days)
        const jumpsHeld = !settings.jumps_cleared && (span.phase === 3 || span.phase === 4)
        return (
          <section key={span.phase} className={span.current ? 'card workout-phase workout-phase-current' : 'card workout-phase'}>
            <h2 className="workout-phase-title">
              {t.workouts.phase(span.phase)}
              {span.current && <span className="workout-item-tag"> · {t.workouts.overview.current}</span>}
            </h2>
            <p className="muted small">
              {t.workouts.overview.dates(formatDate(span.from, language), formatDate(span.to, language))}
            </p>
            <p>{t.workouts.overview.week(shape.strength.length, shape.balance)}</p>

            <h3 className="workout-section-title">{t.workouts.overview.typicalWeek}</h3>
            <ul className="workout-week">
              {week.map((kind, index) => (
                <li key={index}>
                  <span className="workout-week-day">{weekdayName(index, language)}</span>
                  <span>{kind ? t.workouts.kindName[kind] : t.workouts.overview.rest}</span>
                </li>
              ))}
            </ul>

            {jumpsHeld && <p className="muted small">{t.workouts.overview.jumpsNote}</p>}

            {phaseSessions(span.phase).map((kind) => {
              const plan = sessionPlan(span.phase, kind, settings.jumps_cleared)
              if (!plan) return null
              return (
                <details key={kind} className="workout-session-details">
                  <summary>{t.workouts.kindName[kind]}</summary>
                  {plan.note && <p className="muted small">{plan.note[language]}</p>}
                  <ExerciseRows items={plan.main} onOpen={setOpen} />
                </details>
              )
            })}
          </section>
        )
      })}

      <Sheet open={open} onClose={() => setOpen(null)} {...video} />
    </div>
  )
}
