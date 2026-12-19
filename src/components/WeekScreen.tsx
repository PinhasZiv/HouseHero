import { useMemo, useState } from 'react'
import * as api from '../lib/api'
import { errorMessage } from '../lib/errors'
import { formatDate, relativeDay } from '../lib/format'
import { useI18n } from '../lib/i18n'
import { minutesOf } from '../lib/nextUp'
import { useDialog } from '../lib/useDialog'
import { buildWeek, isHeavy, type BoardDay } from '../lib/weekBoard'
import { compareBySchedule } from '../lib/taskDue'
import type { Task } from '../lib/types'
import { useApp } from '../state/AppState'
import { useToast } from './Toast'

/** Today's own choice to show or hide others' tasks - the board follows it,
 *  so the two screens always agree on what "today" holds. */
const SHOW_OTHERS_KEY = 'househero.today.showOthers'

function readShowOthers(): boolean {
  try {
    return localStorage.getItem(SHOW_OTHERS_KEY) === '1'
  } catch {
    return false
  }
}

/**
 * The next seven days: what comes up each day, how much time that adds up
 * to, and a heavy day marked. A task's current occurrence can move to
 * another day - dragged on a wide screen, or through "Move" anywhere - and
 * only that one moves; the rhythm carries on from when it is done.
 */
export function WeekScreen() {
  const { tasks, today, session, people, profile, isPaused, patchTask } = useApp()
  const { t, language } = useI18n()
  const toast = useToast()
  const selfId = session?.user.id ?? null
  const timezone = profile?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
  const [moving, setMoving] = useState<Task | null>(null)
  const [dragged, setDragged] = useState<string | null>(null)
  const showOthers = readShowOthers()

  const week = useMemo(() => {
    const visible = tasks.filter(
      (task) => !isPaused(task) && (showOthers || !task.assigned_to || task.assigned_to === selfId),
    )
    // Inside a day: what was due first comes first, then by name.
    return buildWeek(visible, today, timezone, minutesOf).map((day) => ({
      ...day,
      items: [...day.items].sort((a, b) => compareBySchedule(a.task, b.task) || a.task.title.localeCompare(b.task.title)),
    }))
  }, [tasks, today, timezone, isPaused, showOthers, selfId])
  const peopleCount = Math.max(1, people.size)

  async function move(task: Task, date: string) {
    if (date === task.due_date) return
    const updated = await api.rescheduleOccurrence(task.id, date, today)
    patchTask(updated)
    toast.show(t.week.moved(task.title, dayLabel(date)))
  }

  function dayLabel(date: string): string {
    const relative = relativeDay(date, today, language)
    return date === today || relative === 'מחר' || relative === 'tomorrow' ? relative : formatDate(date, language)
  }

  return (
    <div className="screen fade-in">
      <header className="screen-header">
        <h1>{t.week.title}</h1>
        <p className="screen-subtitle">{t.week.subtitle}</p>
      </header>

      <div className="week-board">
        {week.map((day: BoardDay<Task>) => {
          const heavy = isHeavy(day.minutes, peopleCount)
          return (
            <section
              key={day.date}
              className={`week-day${heavy ? ' week-day-heavy' : ''}${dragged ? ' week-day-droppable' : ''}`}
              aria-label={t.week.dayAria(dayLabel(day.date), day.items.length)}
              data-date={day.date}
              onDragOver={(event) => {
                if (dragged) event.preventDefault()
              }}
              onDrop={(event) => {
                event.preventDefault()
                const task = tasks.find((row) => row.id === event.dataTransfer.getData('text/plain'))
                setDragged(null)
                if (task) void move(task, day.date).catch((cause) => toast.show(errorMessage(cause), { tone: 'error' }))
              }}
            >
              <h2 className="week-day-title">
                <span>{dayLabel(day.date)}</span>
                {day.minutes > 0 && (
                  <span className={heavy ? 'week-load week-load-heavy' : 'week-load'}>
                    {heavy ? t.week.heavy(day.minutes) : t.week.load(day.minutes)}
                  </span>
                )}
              </h2>
              {day.items.length === 0 ? (
                <p className="muted week-empty">{t.week.free}</p>
              ) : (
                <ul className="week-items">
                  {day.items.map(({ task, movable }) => (
                    <li
                      key={`${task.id}-${day.date}`}
                      className={movable ? 'week-item week-item-movable' : 'week-item'}
                      draggable={movable}
                      onDragStart={(event) => {
                        event.dataTransfer.setData('text/plain', task.id)
                        event.dataTransfer.effectAllowed = 'move'
                        setDragged(task.id)
                      }}
                      onDragEnd={() => setDragged(null)}
                    >
                      <span className="week-item-name">{task.title}</span>
                      {movable ? (
                        <button
                          type="button"
                          className="link-button week-move"
                          aria-label={t.week.moveAria(task.title)}
                          onClick={() => setMoving(task)}
                        >
                          {t.week.move}
                        </button>
                      ) : (
                        <span className="muted week-repeat">{t.week.repeat}</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )
        })}
      </div>

      {moving && (
        <MoveSheet
          task={moving}
          days={week.map((day) => day.date)}
          label={dayLabel}
          onPick={(date) => move(moving, date).then(() => setMoving(null))}
          onCancel={() => setMoving(null)}
        />
      )}
    </div>
  )
}

/** "Move to…": every other day of the board, as plain buttons. */
function MoveSheet({
  task,
  days,
  label,
  onPick,
  onCancel,
}: {
  task: Task
  days: string[]
  label: (date: string) => string
  onPick: (date: string) => Promise<void>
  onCancel: () => void
}) {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { titleId, dialogProps } = useDialog<HTMLDivElement>(() => {
    if (!busy) onCancel()
  })

  async function pick(date: string) {
    setBusy(true)
    setError(null)
    try {
      await onPick(date)
    } catch (cause) {
      setError(errorMessage(cause))
      setBusy(false)
    }
  }

  return (
    <div className="sheet-backdrop" onClick={busy ? undefined : onCancel} role="presentation">
      <div className="sheet" {...dialogProps} onClick={(event) => event.stopPropagation()}>
        <h2 id={titleId}>{t.week.moveTitle(task.title)}</h2>
        <p className="screen-subtitle">{t.week.moveBody}</p>
        <div className="week-move-days">
          {days
            .filter((date) => date !== task.due_date)
            .map((date) => (
              <button key={date} type="button" className="btn btn-ghost" disabled={busy} onClick={() => void pick(date)}>
                {label(date)}
              </button>
            ))}
        </div>
        {error && <p className="error-text">{error}</p>}
        <div className="sheet-actions">
          <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>
            {t.common.cancel}
          </button>
        </div>
      </div>
    </div>
  )
}
