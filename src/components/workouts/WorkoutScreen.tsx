import { useCallback, useEffect, useMemo, useState } from 'react'
import { formatDate, relativeDay } from '../../lib/format'
import { useI18n } from '../../lib/i18n'
import { addDays } from '../../lib/taskDue'
import * as workoutApi from '../../lib/workouts/api'
import { EXERCISES, type Prescription } from '../../lib/workouts/program'
import { assessCheckIn, daysToGoal, weekStart, type DayRecord } from '../../lib/workouts/schedule'
import {
  finishStatus,
  hasAtHomeOption,
  logsFor,
  nextWorkout,
  programState,
  workoutFor,
  type WorkoutSection,
  type WorkoutSession,
  type WorkoutSettings,
} from '../../lib/workouts/today'
import { useApp } from '../../state/AppState'
import { CheckIcon } from '../Icons'
import { useToast } from '../Toast'
import { CheckInSheet, type CheckInAnswers } from './CheckInSheet'
import { ExerciseSheet } from './ExerciseSheet'
import { DayView, ProgramOverview } from './ProgramView'

const SECTIONS: WorkoutSection[] = ['warmUp', 'flexion', 'main']

type View = 'today' | 'date' | 'program'
const VIEWS: View[] = ['today', 'date', 'program']

/** The day the person said they are away from the gym, kept on this device. */
const AWAY_KEY = 'househero.workouts.awayFromGym'

function readAway(today: string): boolean {
  try {
    return localStorage.getItem(AWAY_KEY) === today
  } catch {
    return false
  }
}

interface Loaded {
  climbs: string[]
  session: WorkoutSession | null
  videos: Record<string, string>
  /** What was logged earlier this week, to move a missed session along. */
  records: DayRecord[]
}

/**
 * Today's session from the ski-prep plan: the list of exercises to tick off,
 * each one a tap away from how it is done, then a knee check that records
 * the session. Everything here is the signed-in person's own - nothing is
 * shared with their space.
 */
export function WorkoutScreen({ settings }: { settings: WorkoutSettings }) {
  const { t, language } = useI18n()
  const { today, session: auth } = useApp()
  const toast = useToast()
  const userId = auth?.user.id ?? ''

  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [view, setView] = useState<View>('today')
  const [loadError, setLoadError] = useState(false)
  const [ticked, setTicked] = useState<Set<string>>(new Set())
  const [open, setOpen] = useState<Prescription | null>(null)
  const [checkingIn, setCheckingIn] = useState(false)
  const [busy, setBusy] = useState(false)
  const [away, setAway] = useState(() => readAway(today))

  useEffect(() => {
    setAway(readAway(today))
  }, [today])

  function toggleAway() {
    const next = !away
    setAway(next)
    try {
      if (next) localStorage.setItem(AWAY_KEY, today)
      else localStorage.removeItem(AWAY_KEY)
    } catch {
      // Private browsing can refuse storage; the switch still works for this visit.
    }
  }

  const load = useCallback(async () => {
    setLoadError(false)
    try {
      const [climbs, logged, videos, records] = await Promise.all([
        workoutApi.fetchClimbs(weekStart(today), addDays(today, 14)),
        workoutApi.fetchSession(today),
        workoutApi.fetchVideoLinks(),
        workoutApi.fetchDayRecords(weekStart(today), today),
      ])
      setLoaded({ climbs, session: logged?.session ?? null, videos, records })
      setTicked(new Set((logged?.logs ?? []).filter((log) => log.sets_done > 0).map((log) => log.exercise_id)))
    } catch {
      setLoadError(true)
    }
  }, [today])

  useEffect(() => {
    void load()
  }, [load])

  const day = useMemo(
    () =>
      workoutFor(settings, loaded?.climbs ?? [], today, loaded?.session?.session_kind ?? null, {
        today,
        records: loaded?.records ?? [],
      }),
    [settings, loaded, today],
  )
  const next = useMemo(
    () => (day.kind ? null : nextWorkout(settings, loaded?.climbs ?? [], today, loaded?.records ?? [])),
    [day.kind, settings, loaded, today],
  )
  const state = programState(settings, today)

  if (loadError) {
    return (
      <div className="screen fade-in">
        <Header settings={settings} today={today} />
        <section className="card">
          <p className="error-text">{t.common.somethingWrong}</p>
          <button type="button" className="btn btn-ghost" onClick={() => void load()}>
            {t.common.tryAgain}
          </button>
        </section>
      </div>
    )
  }

  if (!loaded) {
    return (
      <div className="screen fade-in">
        <Header settings={settings} today={today} />
        <p className="muted">{t.common.loading}</p>
      </div>
    )
  }

  const logged = loaded.session
  const stop =
    logged !== null &&
    logged.status !== 'skipped' &&
    assessCheckIn({ pain: logged.pain ?? 0, newSwelling: logged.new_swelling === true, gaveWay: logged.gave_way === true }) === 'stop'
  const total = day.items.length
  const doneCount = day.items.filter((item) => ticked.has(item.prescription.exercise)).length

  function toggle(exerciseId: string) {
    setTicked((current) => {
      const nextSet = new Set(current)
      if (nextSet.has(exerciseId)) nextSet.delete(exerciseId)
      else nextSet.add(exerciseId)
      return nextSet
    })
  }

  async function toggleClimb() {
    const climbing = !day.climbing
    setBusy(true)
    try {
      await workoutApi.setClimb(userId, today, climbing)
      setLoaded((current) =>
        current
          ? { ...current, climbs: climbing ? [...current.climbs, today] : current.climbs.filter((date) => date !== today) }
          : current,
      )
    } catch (cause) {
      toast.showError(cause)
    } finally {
      setBusy(false)
    }
  }

  async function record(status: WorkoutSession['status'], answers: CheckInAnswers | null) {
    if (!day.kind) return
    const saved = await workoutApi.saveSession(
      userId,
      {
        session_on: today,
        session_kind: day.kind,
        phase: settings.phase,
        status,
        pain: answers?.pain ?? null,
        new_swelling: answers?.newSwelling ?? null,
        gave_way: answers?.gaveWay ?? null,
        note: answers?.note ? answers.note : null,
      },
      status === 'skipped' ? [] : logsFor(day.items, ticked),
    )
    setLoaded((current) => (current ? { ...current, session: saved } : current))
  }

  function startFinish() {
    if (!finishStatus(doneCount, total)) {
      toast.show(t.workouts.tickFirst, { tone: 'error' })
      return
    }
    setCheckingIn(true)
  }

  async function finish(answers: CheckInAnswers) {
    const status = finishStatus(doneCount, total)
    if (!status) return
    await record(status, answers)
    setCheckingIn(false)
    toast.show(t.workouts.saved)
  }

  async function skip() {
    setBusy(true)
    try {
      await record('skipped', null)
      setTicked(new Set())
      toast.show(t.workouts.skippedToast)
    } catch (cause) {
      toast.showError(cause)
    } finally {
      setBusy(false)
    }
  }

  async function saveVideo(exerciseId: string, url: string) {
    await workoutApi.setVideoLink(userId, exerciseId, url)
    setLoaded((current) => (current ? { ...current, videos: { ...current.videos, [exerciseId]: url } } : current))
    toast.show(t.workouts.exercise.linkSaved)
  }

  async function removeVideo(exerciseId: string) {
    await workoutApi.removeVideoLink(exerciseId)
    setLoaded((current) => {
      if (!current) return current
      const videos = { ...current.videos }
      delete videos[exerciseId]
      return { ...current, videos }
    })
  }

  const viewPicker = (
    <div className="segmented workout-views" role="group" aria-label={t.workouts.viewsLabel}>
      {VIEWS.map((option) => (
        <button
          key={option}
          type="button"
          className={option === view ? 'segment segment-active' : 'segment'}
          aria-pressed={option === view}
          onClick={() => setView(option)}
        >
          {t.workouts.views[option]}
        </button>
      ))}
    </div>
  )

  if (view !== 'today') {
    const video = { videos: loaded.videos, onSaveVideo: saveVideo, onRemoveVideo: removeVideo }
    return (
      <div className="screen fade-in workout-screen">
        <Header settings={settings} today={today} />
        {viewPicker}
        {view === 'date' ? (
          <DayView settings={settings} today={today} {...video} />
        ) : (
          <ProgramOverview settings={settings} {...video} />
        )}
      </div>
    )
  }

  return (
    <div className="screen fade-in workout-screen">
      <Header settings={settings} today={today} />
      {viewPicker}

      {stop && (
        <section className="card card-warning" role="alert">
          <h3>{t.workouts.stopTitle}</h3>
          <p className="muted">{t.workouts.stopBody}</p>
        </section>
      )}

      {state === 'before' && (
        <section className="card">
          <h3>{t.workouts.before(formatDate(settings.program_start, language))}</h3>
        </section>
      )}

      {state === 'after' && (
        <section className="card">
          <h3>{t.workouts.after}</h3>
        </section>
      )}

      {state === 'active' && (
        <button
          type="button"
          className={day.climbing ? 'toggle-row toggle-row-on' : 'toggle-row'}
          aria-pressed={day.climbing}
          disabled={busy}
          onClick={() => void toggleClimb()}
        >
          <span className="toggle-row-box" aria-hidden="true" />
          <span>{t.workouts.climbedToday}</span>
        </button>
      )}
      {state === 'active' && day.climbing && (
        <p className="muted small workout-climb-note">
          {logged && logged.session_kind !== 'D' ? t.workouts.climbAfterLogged : t.workouts.climbingNote}
        </p>
      )}

      {day.kind && hasAtHomeOption(day.items) && (
        <>
          <button
            type="button"
            className={away ? 'toggle-row toggle-row-on' : 'toggle-row'}
            aria-pressed={away}
            onClick={toggleAway}
          >
            <span className="toggle-row-box" aria-hidden="true" />
            <span>{t.workouts.awayFromGym}</span>
          </button>
          {away && <p className="muted small workout-climb-note">{t.workouts.awayFromGymNote}</p>}
        </>
      )}

      {state === 'active' && !day.kind && (
        <section className="card">
          <h3>{t.workouts.restDay}</h3>
          <p className="muted">{t.workouts.restDayBody}</p>
          {next?.kind && (
            <p>{t.workouts.nextWorkout(t.workouts.kindName[next.kind], relativeDay(next.date, today, language))}</p>
          )}
        </section>
      )}

      {day.kind && (
        <>
          <h2 className="workout-title">{t.workouts.kindName[day.kind]}</h2>
          {logged && <p className="status status-ok">{t.workouts.status[logged.status]}</p>}
          <p className="muted small">{t.workouts.progress(doneCount, total)}</p>

          {SECTIONS.map((section) => {
            const items = day.items.filter((item) => item.section === section)
            if (items.length === 0) return null
            return (
              <section key={section} className="workout-section">
                <h3 className="workout-section-title">{t.workouts.sections[section]}</h3>
                {section === 'main' && day.note && <p className="muted small">{day.note[language]}</p>}
                <ul className="workout-list">
                  {items.map(({ prescription }) => {
                    const exercise = EXERCISES[prescription.exercise]
                    const atHome = away ? exercise.atHome : undefined
                    const name = (atHome ?? exercise).name[language]
                    const dose = prescription.dose[language]
                    const done = ticked.has(prescription.exercise)
                    return (
                      <li key={prescription.exercise} className={done ? 'workout-item workout-item-done' : 'workout-item'}>
                        <button
                          type="button"
                          className="workout-tick"
                          role="checkbox"
                          aria-checked={done}
                          aria-label={t.workouts.tickAria(name, dose)}
                          onClick={() => toggle(prescription.exercise)}
                        >
                          <span className="workout-tick-circle" aria-hidden="true">
                            {done && <CheckIcon size={16} />}
                          </span>
                          <span className="workout-item-text">
                            <span className="workout-item-name">{name}</span>
                            {atHome && <span className="workout-item-tag">{t.workouts.atHomeTag}</span>}
                            <span className="workout-item-dose">{dose}</span>
                          </span>
                        </button>
                        <button
                          type="button"
                          className="workout-info"
                          aria-label={t.workouts.detailsAria(name)}
                          onClick={() => setOpen(prescription)}
                        >
                          {t.workouts.details}
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </section>
            )
          })}

          <div className="workout-actions">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={startFinish}>
              {t.workouts.finish}
            </button>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void skip()}>
              {t.workouts.skip}
            </button>
          </div>
        </>
      )}

      {open && (
        <ExerciseSheet
          prescription={open}
          videoUrl={loaded.videos[open.exercise] ?? null}
          awayFromGym={away}
          onSaveVideo={(url) => saveVideo(open.exercise, url)}
          onRemoveVideo={() => removeVideo(open.exercise)}
          onClose={() => setOpen(null)}
        />
      )}

      {checkingIn && <CheckInSheet onSave={finish} onCancel={() => setCheckingIn(false)} />}
    </div>
  )
}

function Header({ settings, today }: { settings: WorkoutSettings; today: string }) {
  const { t } = useI18n()
  const left = daysToGoal(today, settings.goal_date)
  return (
    <header className="screen-header">
      <h1>{t.workouts.title}</h1>
      <p className="screen-subtitle">
        {t.workouts.phase(settings.phase)}
        {left > 0 && ` · ${t.workouts.daysToGoal(left)}`}
      </p>
    </header>
  )
}
