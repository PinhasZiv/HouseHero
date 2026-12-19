import { useEffect, useMemo, useState } from 'react'
import * as api from '../lib/api'
import { SUGGESTION_WINDOW_DAYS, summarizeCadence, suggestInterval, type CadenceSuggestion } from '../lib/cadence'
import { pickDailySuggestion, readLock, writeLock } from '../lib/dailySuggestion'
import { formatTime } from '../lib/format'
import { useI18n } from '../lib/i18n'
import { suggestReminderTime, type ReminderSuggestion } from '../lib/reminderSuggest'
import { addDays, daysBetween } from '../lib/taskDue'
import type { Task } from '../lib/types'
import { useApp } from '../state/AppState'
import { CadenceSuggestionItem, DISMISS_DAYS, readDismissed, writeDismissed } from './CadenceSuggestionItem'
import { useToast } from './Toast'

const REMINDER_DISMISSED_KEY = 'househero.reminderSuggestion.dismissed'

function readReminderDismissed(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(REMINDER_DISMISSED_KEY) ?? '{}') as Record<string, string>
  } catch {
    return {}
  }
}

type Offer =
  | { id: string; kind: 'cadence'; task: Task; suggestion: CadenceSuggestion }
  | { id: string; kind: 'reminder'; task: Task; suggestion: ReminderSuggestion }

/**
 * One suggestion a day on Today, at most: a change of interval for a task
 * that keeps running late (or early), or a reminder time closer to when it
 * actually gets done. "Not now" keeps it away for DISMISS_DAYS; either
 * answer ends suggestions for the day. Nothing changes without a yes.
 */
export function TodaySuggestion() {
  const { currentSpace, tasks, today, profile, isPaused, patchTask } = useApp()
  const { t } = useI18n()
  const toast = useToast()
  const timezone = profile?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
  const [completions, setCompletions] = useState<api.StatsCompletion[] | null>(null)
  const [skips, setSkips] = useState<{ task_id: string; skipped_on: string; prev_due_date: string }[]>([])
  const [dismissed, setDismissed] = useState(readDismissed)
  const [reminderDismissed, setReminderDismissed] = useState(readReminderDismissed)
  const [lock, setLock] = useState(readLock)

  useEffect(() => {
    if (!currentSpace) return
    let cancelled = false
    Promise.all([api.fetchStatsCompletions(currentSpace.id), api.fetchStatsSkips(currentSpace.id)])
      .then(([rows, skipRows]) => {
        if (cancelled) return
        setCompletions(rows)
        setSkips(skipRows)
      })
      .catch(() => {
        // A suggestion is a nicety: without the history, there just isn't one.
      })
    return () => {
      cancelled = true
    }
  }, [currentSpace])

  const offers = useMemo<Offer[]>(() => {
    if (!completions || !currentSpace) return []
    const spaceTasks = tasks.filter((task) => task.space_id === currentSpace.id)
    const fresh = (map: Record<string, string>, id: string) => !map[id] || daysBetween(map[id], today) >= DISMISS_DAYS
    const { byTask } = summarizeCadence(spaceTasks, completions, skips, today, addDays(today, -SUGGESTION_WINDOW_DAYS), isPaused)
    const cadence: Offer[] = spaceTasks
      .map((task) => ({ task, suggestion: suggestInterval(task, byTask.get(task.id)) }))
      .filter((item): item is { task: Task; suggestion: CadenceSuggestion } => item.suggestion !== null && fresh(dismissed, item.task.id))
      .map(({ task, suggestion }) => ({ id: `cadence:${task.id}`, kind: 'cadence', task, suggestion }))
    const reminder: Offer[] = spaceTasks
      .map((task) => {
        if (task.task_type !== 'recurring' || task.is_done) return { task, suggestion: null }
        const logged = completions.filter((c) => c.task_id === task.id).map((c) => c.logged_at ?? c.created_at)
        return { task, suggestion: suggestReminderTime(logged, timezone, { hour: task.reminder_hour, minute: task.reminder_minute }) }
      })
      .filter((item): item is { task: Task; suggestion: ReminderSuggestion } => item.suggestion !== null && fresh(reminderDismissed, item.task.id))
      .map(({ task, suggestion }) => ({ id: `reminder:${task.id}`, kind: 'reminder', task, suggestion }))
    return [...cadence, ...reminder]
  }, [completions, skips, currentSpace, tasks, today, timezone, isPaused, dismissed, reminderDismissed])

  const picked = pickDailySuggestion(offers.map((offer) => offer.id), lock, today)
  useEffect(() => {
    if (picked.lock && (picked.lock.date !== lock?.date || picked.lock.id !== lock?.id)) {
      setLock(picked.lock)
      writeLock(picked.lock)
    }
  }, [picked.lock, lock])

  const offer = offers.find((item) => item.id === picked.show)
  if (!offer) return null

  function answered() {
    const next = { date: today, id: offer!.id, handled: true }
    setLock(next)
    writeLock(next)
  }

  function notNow() {
    if (offer!.kind === 'cadence') {
      const next = { ...dismissed, [offer!.task.id]: today }
      setDismissed(next)
      writeDismissed(next)
    } else {
      const next = { ...reminderDismissed, [offer!.task.id]: today }
      setReminderDismissed(next)
      try {
        localStorage.setItem(REMINDER_DISMISSED_KEY, JSON.stringify(next))
      } catch {
        // Storage blocked; the lock still keeps it away today.
      }
    }
    answered()
  }

  async function moveReminder(task: Task, suggestion: ReminderSuggestion) {
    try {
      patchTask(await api.updateTaskReminderTime(task.id, suggestion.suggested.hour, suggestion.suggested.minute))
      toast.show(t.today.reminderMoved(task.title, formatTime(suggestion.suggested.hour, suggestion.suggested.minute)))
      answered()
    } catch (cause) {
      toast.showError(cause)
    }
  }

  return (
    <section className="card today-suggestion" aria-label={t.today.suggestionAria}>
      <h2 className="today-suggestion-title">{t.today.suggestionTitle}</h2>
      {offer.kind === 'cadence' ? (
        <ul className="suggestion-list">
          <CadenceSuggestionItem task={offer.task} suggestion={offer.suggestion} onDismiss={notNow} onApplied={answered} />
        </ul>
      ) : (
        <div className="suggestion">
          <strong>{offer.task.title}</strong>
          <p className="muted small">
            {t.today.reminderUsual(
              formatTime(offer.suggestion.usual.hour, offer.suggestion.usual.minute),
              formatTime(offer.task.reminder_hour, offer.task.reminder_minute),
            )}
          </p>
          <div className="suggestion-actions">
            <button type="button" className="btn btn-primary btn-small" onClick={() => void moveReminder(offer.task, offer.suggestion)}>
              {t.today.reminderMove(formatTime(offer.suggestion.suggested.hour, offer.suggestion.suggested.minute))}
            </button>
            <button type="button" className="btn btn-ghost btn-small" onClick={notNow}>
              {t.stats.notNow}
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
