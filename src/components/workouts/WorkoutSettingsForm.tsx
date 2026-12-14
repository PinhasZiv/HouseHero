import { useState, type FormEvent } from 'react'
import { weekdayShort } from '../../lib/format'
import { useI18n } from '../../lib/i18n'
import { parseReminderField, reminderField, settingsProblem } from '../../lib/workouts/today'
import { useApp } from '../../state/AppState'
import { useWorkouts } from '../../state/WorkoutState'
import { useToast } from '../Toast'

const DEFAULT_DAYS = [0, 1, 2, 3, 4]

/**
 * Switching the training tab on, and the few facts the plan needs: when it
 * starts, the target date it counts down to, which days the gym is open, the
 * reminder time (none until one is picked), and whether a clinician has
 * cleared jumps. The phase is not set here - it
 * starts at 1 and moves on only when the person confirms a gate.
 */
export function WorkoutSettingsForm() {
  const { t, language } = useI18n()
  const { today } = useApp()
  const { settings, save } = useWorkouts()
  const toast = useToast()

  const [enabled, setEnabled] = useState(settings?.enabled ?? true)
  const [programStart, setProgramStart] = useState(settings?.program_start ?? today)
  const [goalDate, setGoalDate] = useState(settings?.goal_date ?? '')
  const [trainingDays, setTrainingDays] = useState<number[]>(settings?.training_days ?? DEFAULT_DAYS)
  const [jumpsCleared, setJumpsCleared] = useState(settings?.jumps_cleared ?? false)
  const [reminder, setReminder] = useState(reminderField(settings?.reminder_hour ?? null, settings?.reminder_minute ?? 0))
  const [busy, setBusy] = useState(false)
  const [tried, setTried] = useState(false)

  const problem = settingsProblem({ program_start: programStart, goal_date: goalDate, training_days: trainingDays })

  function toggleDay(day: number) {
    setTrainingDays((days) => (days.includes(day) ? days.filter((d) => d !== day) : [...days, day].sort((a, b) => a - b)))
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    setTried(true)
    if (problem) return
    setBusy(true)
    try {
      // A changed start date moves phase 1's start with it; a later phase
      // keeps the day it began.
      const phase = settings?.phase ?? 1
      const phaseStartedOn = phase === 1 ? programStart : (settings?.phase_started_on ?? programStart)
      await save({
        enabled,
        program_start: programStart,
        goal_date: goalDate,
        phase,
        phase_started_on: phaseStartedOn < programStart ? programStart : phaseStartedOn,
        jumps_cleared: jumpsCleared,
        ...parseReminderField(reminder),
        training_days: trainingDays,
      })
      toast.show(t.workouts.settings.saved)
    } catch (cause) {
      toast.showError(cause)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="card workout-settings" noValidate onSubmit={(event) => void submit(event)}>
      <p className="muted">{t.workouts.settings.intro}</p>

      <button
        type="button"
        className={enabled ? 'toggle-row toggle-row-on' : 'toggle-row'}
        aria-pressed={enabled}
        onClick={() => setEnabled((on) => !on)}
      >
        <span className="toggle-row-box" aria-hidden="true" />
        <span>{t.workouts.settings.enabled}</span>
      </button>

      <label className="field">
        <span>{t.workouts.settings.start}</span>
        <input type="date" value={programStart} onChange={(event) => setProgramStart(event.target.value)} required />
      </label>

      <label className="field">
        <span>{t.workouts.settings.goal}</span>
        <input type="date" value={goalDate} min={programStart} onChange={(event) => setGoalDate(event.target.value)} required />
      </label>

      <fieldset className="field">
        <legend>{t.workouts.settings.days}</legend>
        <div className="weekday-row">
          {[0, 1, 2, 3, 4, 5, 6].map((day) => (
            <button
              key={day}
              type="button"
              className={trainingDays.includes(day) ? 'weekday weekday-active workout-weekday' : 'weekday workout-weekday'}
              aria-pressed={trainingDays.includes(day)}
              onClick={() => toggleDay(day)}
            >
              {weekdayShort(day, language)}
            </button>
          ))}
        </div>
      </fieldset>

      <label className="field">
        <span>{t.workouts.settings.reminder}</span>
        <input type="time" value={reminder} onChange={(event) => setReminder(event.target.value)} />
      </label>
      <p className="muted small">{reminder ? t.workouts.settings.reminderHint : t.workouts.settings.noReminder}</p>

      <button
        type="button"
        className={jumpsCleared ? 'toggle-row toggle-row-on' : 'toggle-row'}
        aria-pressed={jumpsCleared}
        onClick={() => setJumpsCleared((on) => !on)}
      >
        <span className="toggle-row-box" aria-hidden="true" />
        <span>{t.workouts.settings.jumps}</span>
      </button>
      <p className="muted small">{t.workouts.settings.jumpsHint}</p>

      {tried && problem && (
        <p className="error-text" role="alert">
          {t.workouts.settings.problems[problem]}
        </p>
      )}

      <button type="submit" className="btn btn-primary" disabled={busy}>
        {busy ? t.common.working : t.workouts.settings.save}
      </button>
    </form>
  )
}
