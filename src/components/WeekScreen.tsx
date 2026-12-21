import { useCallback, useEffect, useMemo, useState } from 'react'
import * as api from '../lib/api'
import { celebrateAt } from '../lib/celebrate'
import { errorMessage } from '../lib/errors'
import { formatDate, relativeDay } from '../lib/format'
import { useI18n } from '../lib/i18n'
import { minutesOf } from '../lib/nextUp'
import { useDialog } from '../lib/useDialog'
import { buildWeek, DAY_CAP_MINUTES, isHeavy, type BoardDay } from '../lib/weekBoard'
import { rebalance, type Move } from '../lib/planner'
import { personalPause } from '../lib/pauses'
import { classify, compareBySchedule } from '../lib/taskDue'
import { assigneeAfter, assigneeLabel } from '../lib/turns'
import type { Member, Task } from '../lib/types'
import { useApp } from '../state/AppState'
import { useAddTask } from '../state/useAddTask'
import { useEditTask } from '../state/useEditTask'
import { useQuickCompletion } from '../state/useQuickCompletion'
import { DurationPrompt } from './DurationPrompt'
import { PlusIcon } from './Icons'
import { TaskForm } from './TaskForm'
import { TaskHistory } from './TaskHistory'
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
 *
 * Tapping a task opens it, today's can be marked done on the spot, and every
 * day has its own "add".
 */
export function WeekScreen() {
  const { tasks, today, session, people, profile, pauses, currentSpace, isPaused, patchTask, removeTask } = useApp()
  const { t, language } = useI18n()
  const toast = useToast()
  const selfId = session?.user.id ?? null
  const timezone = profile?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
  const [moving, setMoving] = useState<Task | null>(null)
  const [dragged, setDragged] = useState<string | null>(null)
  const [showOthers, setShowOthers] = useState(readShowOthers)
  const { quickComplete, sheet: completionSheet } = useQuickCompletion()
  const addTask = useAddTask()
  const saveEdit = useEditTask()
  const [viewing, setViewing] = useState<Task | null>(null)
  const [editing, setEditing] = useState<Task | null>(null)
  const [addingOn, setAddingOn] = useState<string | null>(null)
  const [members, setMembers] = useState<Member[]>([])
  const [completing, setCompleting] = useState<string | null>(null)

  function chooseOwners(all: boolean) {
    setShowOthers(all)
    try {
      localStorage.setItem(SHOW_OTHERS_KEY, all ? '1' : '0')
    } catch {
      // Storage blocked; the choice just will not persist.
    }
  }

  // Who the form can assign to: the members of the task's own space.
  function loadMembers(spaceId: string) {
    setMembers((current) => (current.every((member) => member.space_id === spaceId) ? current : []))
    api
      .fetchMembers(spaceId)
      .then(setMembers)
      .catch(() => {})
  }

  async function completeNow(task: Task, event: React.MouseEvent<HTMLButtonElement>) {
    if (completing) return
    const rect = event.currentTarget.getBoundingClientRect()
    setCompleting(task.id)
    try {
      if (await quickComplete(task)) celebrateAt(rect.left + rect.width / 2, rect.top + rect.height / 2, task.points)
    } finally {
      setCompleting(null)
    }
  }


  // Whose turn the later repeats of a task taken in turns will be.
  const turnSpaces = useMemo(
    () => [...new Set(tasks.filter((task) => task.rotates && !task.is_done).map((task) => task.space_id))].sort().join(),
    [tasks],
  )
  const [turnOrder, setTurnOrder] = useState<ReadonlyMap<string, string[]>>(new Map())
  useEffect(() => {
    if (!turnSpaces) return
    let cancelled = false
    Promise.all(
      turnSpaces.split(',').map(async (id) => [id, (await api.fetchMembers(id)).map((member) => member.user_id)] as const),
    )
      .then((rows) => {
        if (!cancelled) setTurnOrder(new Map(rows))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [turnSpaces])
  const ownerOf = useCallback(
    (task: Task, turn: number) =>
      assigneeAfter(
        task,
        turn,
        (turnOrder.get(task.space_id) ?? []).filter((id) => !personalPause(pauses, task.space_id, id)),
      ),
    [turnOrder, pauses],
  )

  const open = useMemo(() => tasks.filter((task) => !isPaused(task)), [tasks, isPaused])
  const shown = useCallback(
    (task: Task, turn: number) => {
      const owner = ownerOf(task, turn)
      return showOthers || owner === null || owner === selfId
    },
    [ownerOf, showOthers, selfId],
  )
  // What the planner may move: the same tasks, by whose turn it is now.
  const visible = useMemo(() => open.filter((task) => shown(task, 0)), [open, shown])
  const week = useMemo(() => {
    // Inside a day: what was due first comes first, then by name.
    return buildWeek(open, today, timezone, minutesOf, new Date(), shown).map((day) => ({
      ...day,
      items: [...day.items].sort((a, b) => compareBySchedule(a.task, b.task) || a.task.title.localeCompare(b.task.title)),
    }))
  }, [open, today, timezone, shown])
  const peopleCount = Math.max(1, people.size)
  const anyHeavy = week.some((day) => isHeavy(day.minutes, peopleCount))
  const [proposal, setProposal] = useState<Move[] | null>(null)

  function proposeSpread() {
    setProposal(rebalance(visible, today, timezone, DAY_CAP_MINUTES * peopleCount, minutesOf))
  }

  async function applySpread(moves: Move[]) {
    for (const step of moves) {
      patchTask(await api.rescheduleOccurrence(step.taskId, step.to, today))
    }
    setProposal(null)
    toast.show(t.week.spreadDone(moves.length))
  }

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

  /** Under a task's name: that it is late, and whose it is that day. */
  function details(task: Task, turn: number, date: string) {
    const late = date === today && classify(task, today).status === 'late'
    const owner = assigneeLabel({ ...task, assigned_to: ownerOf(task, turn) }, people, selfId, t)
    if (!late && !owner) return null
    return (
      <span className="week-item-meta">
        {late && <span className="week-item-late">{t.week.late}</span>}
        {owner && <span>{owner}</span>}
      </span>
    )
  }

  return (
    <div className="screen fade-in">
      <header className="screen-header">
        <h1>{t.week.title}</h1>
        <p className="screen-subtitle">{t.week.subtitle}</p>
        {anyHeavy && (
          <button type="button" className="btn btn-primary btn-small week-spread" onClick={proposeSpread}>
            {t.week.spread}
          </button>
        )}
        {people.size > 1 && (
          <div className="segmented week-owner" role="group" aria-label={t.week.ownerAria}>
            {[false, true].map((all) => (
              <button
                key={String(all)}
                type="button"
                aria-pressed={showOthers === all}
                className={showOthers === all ? 'segment segment-active' : 'segment'}
                onClick={() => chooseOwners(all)}
              >
                {all ? t.week.ownerAll : t.week.ownerMine}
              </button>
            ))}
          </div>
        )}
        <DurationPrompt />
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
              <div className="week-day-head">
              <h2 className="week-day-title">
                <span>{dayLabel(day.date)}</span>
                {day.minutes > 0 && (
                  <span className={heavy ? 'week-load week-load-heavy' : 'week-load'}>
                    {heavy ? t.week.heavy(day.minutes) : t.week.load(day.minutes)}
                  </span>
                )}
              </h2>
              {currentSpace && (
                <button
                  type="button"
                  className="icon-button week-add"
                  aria-label={t.week.addAria(dayLabel(day.date))}
                  onClick={() => {
                    loadMembers(currentSpace.id)
                    setAddingOn(day.date)
                  }}
                >
                  <PlusIcon size={18} />
                </button>
              )}
              </div>
              {day.items.length === 0 ? (
                <p className="muted week-empty">{t.week.free}</p>
              ) : (
                <ul className="week-items">
                  {day.items.map(({ task, movable, turn }) => (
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
                      {day.date === today && (
                        <button
                          type="button"
                          className="task-checkbox"
                          disabled={completing !== null}
                          aria-label={t.task.completeAria(task.title)}
                          onClick={(event) => void completeNow(task, event)}
                        >
                          <span className="task-checkbox-circle" />
                        </button>
                      )}
                      <button
                        type="button"
                        className="week-item-main"
                        onClick={() => setViewing(task)}
                      >
                        <span className="week-item-name">{task.title}</span>
                        {details(task, turn, day.date)}
                      </button>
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

      {proposal && (
        <SpreadSheet
          moves={proposal}
          titleOf={(id) => tasks.find((task) => task.id === id)?.title ?? ''}
          label={dayLabel}
          onConfirm={() => applySpread(proposal)}
          onCancel={() => setProposal(null)}
        />
      )}

      {moving && (
        <MoveSheet
          task={moving}
          days={week.map((day) => day.date)}
          label={dayLabel}
          onPick={(date) => move(moving, date).then(() => setMoving(null))}
          onCancel={() => setMoving(null)}
        />
      )}

      {viewing && (
        <TaskHistory
          task={viewing}
          onClose={() => setViewing(null)}
          onEdit={() => {
            loadMembers(viewing.space_id)
            setEditing(viewing)
            setViewing(null)
          }}
        />
      )}
      {editing && (
        <TaskForm
          today={today}
          existing={editing}
          members={members}
          onCancel={() => setEditing(null)}
          onSave={async (draft) => {
            await saveEdit(editing, draft)
            setEditing(null)
          }}
          onDelete={async () => {
            await api.deleteTask(editing.id)
            removeTask(editing.id)
            setEditing(null)
            toast.show(t.tasks.deleted)
          }}
        />
      )}
      {addingOn && (
        <TaskForm
          today={today}
          initialDue={addingOn}
          members={members}
          onCancel={() => setAddingOn(null)}
          onSave={async (draft) => {
            await addTask(draft)
            setAddingOn(null)
          }}
        />
      )}
      {completionSheet}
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

/** "Spread it out": the moves the planner suggests, each from day to day,
 *  and nothing changes until "Confirm". */
function SpreadSheet({
  moves,
  titleOf,
  label,
  onConfirm,
  onCancel,
}: {
  moves: Move[]
  titleOf: (taskId: string) => string
  label: (date: string) => string
  onConfirm: () => Promise<void>
  onCancel: () => void
}) {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { titleId, dialogProps } = useDialog<HTMLDivElement>(() => {
    if (!busy) onCancel()
  })

  async function confirm() {
    setBusy(true)
    setError(null)
    try {
      await onConfirm()
    } catch (cause) {
      setError(errorMessage(cause))
      setBusy(false)
    }
  }

  return (
    <div className="sheet-backdrop" onClick={busy ? undefined : onCancel} role="presentation">
      <div className="sheet" {...dialogProps} onClick={(event) => event.stopPropagation()}>
        <h2 id={titleId}>{t.week.spreadTitle}</h2>
        {moves.length === 0 ? (
          <p className="screen-subtitle">{t.week.spreadNone}</p>
        ) : (
          <>
            <p className="screen-subtitle">{t.week.spreadBody}</p>
            <ul className="spread-list">
              {moves.map((step) => (
                <li key={step.taskId} className="spread-row">
                  <span className="spread-name">{titleOf(step.taskId)}</span>
                  <span className="muted">{t.week.spreadMove(label(step.from), label(step.to))}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {error && <p className="error-text">{error}</p>}
        <div className="sheet-actions">
          <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>
            {moves.length === 0 ? t.common.close : t.common.cancel}
          </button>
          {moves.length > 0 && (
            <button type="button" className="btn btn-primary" onClick={() => void confirm()} disabled={busy}>
              {busy ? t.common.saving : t.week.spreadConfirm(moves.length)}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
