import { useEffect, useMemo, useState } from 'react'
import * as api from '../lib/api'
import { classify, compareByCompletion, compareBySchedule, daysBetween, todayIn, withPause } from '../lib/taskDue'
import { activeSnooze } from '../lib/snoozeStatus'
import { useApp } from '../state/AppState'
import { useSnooze } from '../state/useSnooze'
import { useCompletion } from '../state/useCompletion'
import { useQuickCompletion } from '../state/useQuickCompletion'
import { useSkip } from '../state/useSkip'
import { draftToNewTask, useAddTask } from '../state/useAddTask'
import { isFiltering, matchesFilter, NO_FILTER, SEARCH_FROM_TASKS, type TaskFilter } from '../lib/taskFilter'
import { ROOMS } from '../lib/rooms'
import { groupByRoom, tasksWithoutRoom } from '../lib/roomOrganize'
import { OrganizeRoomsSheet } from './OrganizeRoomsSheet'
import { TaskCard, completedByLabel } from './TaskCard'
import { TaskForm, type TaskDraft } from './TaskForm'
import { TaskHistory } from './TaskHistory'
import { PlusIcon } from './Icons'
import { useToast } from './Toast'
import { useI18n } from '../lib/i18n'
import type { Member, Task } from '../lib/types'

type OwnerFilter = 'all' | 'mine' | 'everyone' | 'others'

/** How far back the done section reaches before the rest folds away. */
const RECENT_DONE_DAYS = 7

/** Whether the list was last grouped by room on this device. */
const GROUP_BY_ROOM_KEY = 'househero.groupByRoom'

function readGroupByRoom(): boolean {
  try {
    return localStorage.getItem(GROUP_BY_ROOM_KEY) === '1'
  } catch {
    return false
  }
}

/** Every task in the selected space, whether or not it needs anything today. */
export function TasksScreen() {
  const { tasks, currentSpace, today, session, people, profile, patchTask, removeTask, isPaused, markedToday, snoozes } = useApp()
  const { cancelSnooze } = useSnooze()
  const { t, language } = useI18n()
  const { undo } = useCompletion()
  const { skip, undo: undoSkip } = useSkip()
  const toast = useToast()
  const createTask = useAddTask()
  const [members, setMembers] = useState<Member[]>([])
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<Task | null>(null)
  const [duplicating, setDuplicating] = useState<Task | null>(null)
  const [viewingHistory, setViewingHistory] = useState<Task | null>(null)
  const [ownerFilter, setOwnerFilter] = useState<OwnerFilter>('all')
  const [showOlderDone, setShowOlderDone] = useState(false)
  const [filter, setFilter] = useState<TaskFilter>(NO_FILTER)
  const [organizing, setOrganizing] = useState(false)
  const [byRoom, setByRoom] = useState(readGroupByRoom)

  function toggleByRoom() {
    const next = !byRoom
    setByRoom(next)
    try {
      localStorage.setItem(GROUP_BY_ROOM_KEY, next ? '1' : '0')
    } catch {
      // Private mode: the choice just lasts until the screen closes.
    }
  }
  const { quickComplete, pickFor, sheet: completionSheet } = useQuickCompletion()

  // A time-limited task's status turns on the clock, not just the calendar
  // day - without this, "scheduled" would only ever become "active" (or
  // "active" become "expired") after some unrelated re-render happened to
  // fire.
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const interval = window.setInterval(() => setTick((n) => n + 1), 60_000)
    return () => window.clearInterval(interval)
  }, [])

  useEffect(() => {
    if (!currentSpace) return
    let cancelled = false
    api
      .fetchMembers(currentSpace.id)
      .then((rows) => {
        if (!cancelled) setMembers(rows)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [currentSpace])

  // A time-limited task inside its window right now outranks everything else
  // open - it is relevant for a bounded stretch of time, not just "sometime
  // today" - then late/due, then whatever is not due yet.
  function priorityTier(task: Task): number {
    const info = withPause(classify(task, today), isPaused(task))
    const status = info.status
    if (status === 'active') return 0
    // Snoozed on purpose: not late, so it waits below what still needs doing.
    if (activeSnooze(info, snoozes.get(task.id))) return 2
    // A skipped occurrence's due_date already moved to its real next date -
    // it ranks the same as any other not-due-yet task, not with late/due.
    // A task frozen for a vacation waits with them too.
    if (status === 'upcoming' || status === 'scheduled' || status === 'skipped_today' || status === 'paused') return 2
    return 1
  }

  // Completed tasks (finished for good, or a recurring task just done today)
  // sink below every open task - late and due alike - into their own section
  // at the bottom, since what still needs doing matters more than a record
  // of what's already handled.
  const { openTasks, completedTasks } = useMemo(() => {
    const open: Task[] = []
    const completed: Task[] = []
    for (const task of tasks) {
      if (task.space_id !== currentSpace?.id) continue
      const status = classify(task, today).status
      // A time-limited task can read as expired client-side well before the
      // periodic sweep sets is_done - it belongs in the record the moment
      // its window closes, not up to 15 minutes later.
      // Marked done today, even if dated earlier, sits with the done ones -
      // where it can still be undone - until tomorrow.
      const markedEarlier = markedToday.has(task.id) && task.last_completed_date !== null && status === 'upcoming'
      if (task.is_done || markedEarlier || status === 'completed_today' || status === 'expired' || status === 'cancelled') {
        completed.push(task)
      } else {
        open.push(task)
      }
    }
    open.sort((a, b) => {
      const byTier = priorityTier(a) - priorityTier(b)
      return byTier !== 0 ? byTier : compareBySchedule(a, b)
    })
    completed.sort(compareByCompletion)
    return { openTasks: open, completedTasks: completed }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, currentSpace, today, tick, isPaused, markedToday, snoozes])

  const spaceTasks = useMemo(() => [...openTasks, ...completedTasks], [openTasks, completedTasks])

  const ownerGroups = useMemo(() => {
    const mine: Task[] = []
    const everyone: Task[] = []
    const others: Task[] = []
    for (const task of openTasks) {
      if (!matchesFilter(task, filter)) continue
      if (!task.assigned_to) everyone.push(task)
      else if (task.assigned_to === session?.user.id) mine.push(task)
      else others.push(task)
    }
    return { mine, everyone, others }
  }, [openTasks, session, filter])


  if (!currentSpace) return null

  async function addTask(draft: TaskDraft) {
    await createTask(draft)
    setAdding(false)
  }

  async function saveTask(draft: TaskDraft) {
    if (!editing) return
    const previousAssignee = editing.assigned_to
    // Converting an already-completed recurring task to one_time/time_limited
    // must not silently reopen it - those types have only a single
    // completion to give, and it already happened under the recurring
    // identity, even though completing it never touched is_done (a
    // recurring task's own completion just advances due_date instead).
    const wasRecurring = editing.task_type === 'recurring'
    const alreadyFinished =
      wasRecurring && draft.taskType !== 'recurring' && editing.occurrences_completed > 0
    const updated = await api.updateTask(editing.id, {
      ...draftToNewTask(draft, currentSpace!.id),
      alreadyFinished,
    })
    patchTask(updated)
    setEditing(null)
    // Only a genuinely new assignment to someone else notifies - not every
    // edit of an already-assigned task, and never for assigning it to
    // yourself.
    if (
      updated.assigned_to &&
      updated.assigned_to !== previousAssignee &&
      updated.assigned_to !== session?.user.id
    ) {
      void api.notifyAssignment(updated.id)
    }
  }

  async function removeTaskAction() {
    if (!editing) return
    await api.deleteTask(editing.id)
    removeTask(editing.id)
    setEditing(null)
    toast.show(t.tasks.deleted)
  }

  async function cancelTaskAction(task: Task) {
    const updated = await api.cancelTask(task.id)
    patchTask(updated)
  }

  function assignedName(task: Task): string | null {
    if (!task.assigned_to) return null
    if (task.assigned_to === session?.user.id) return t.task.assignedToYou
    const person = people.get(task.assigned_to)
    return t.task.assignedTo(person?.display_name || person?.email || t.task.someoneElse)
  }

  // Whoever was credited can undo, same as always; so can whoever actually
  // tapped Done, even when they credited someone else instead.
  function canUndo(task: Task): boolean {
    const selfId = session?.user.id ?? null
    return (selfId !== null && (task.last_completed_by ?? []).includes(selfId)) || task.last_completed_actor === selfId
  }

  /** Only whoever actually skipped it can undo that - there is no group
   *  credit to share the way a completion has. */
  function canUndoSkip(task: Task): boolean {
    const selfId = session?.user.id ?? null
    return selfId !== null && task.last_skipped_by === selfId
  }

  function renderCard(task: Task) {
    const info = withPause(classify(task, today), isPaused(task))
    const status = info.status
    // This person's own snooze still running: the card says "snoozed until",
    // never "late".
    const snoozedUntil = activeSnooze(info, snoozes.get(task.id)) ?? undefined
    return (
      <TaskCard
        key={task.id}
        task={task}
        today={today}
        assignedName={assignedName(task)}
        completedBy={completedByLabel(task, people, session?.user.id ?? null, language)}
        markedToday={markedToday.has(task.id)}
        snoozedUntil={snoozedUntil}
        onCancelSnooze={snoozedUntil ? () => cancelSnooze(task) : undefined}
        onComplete={!task.is_done ? () => quickComplete(task) : undefined}
        onCompleteWith={!task.is_done ? () => pickFor(task) : undefined}
        onUndo={canUndo(task) ? () => undo(task) : undefined}
        onCancel={
          task.task_type === 'time_limited' && !task.is_done ? () => cancelTaskAction(task) : undefined
        }
        onDuplicate={
          task.task_type === 'time_limited' && task.is_done ? () => setDuplicating(task) : undefined
        }
        onSkip={
          task.task_type === 'recurring' && (status === 'late' || status === 'due')
            ? async () => { await skip(task) }
            : undefined
        }
        onUndoSkip={status === 'skipped_today' && canUndoSkip(task) ? () => undoSkip(task) : undefined}
        onOpen={() => setViewingHistory(task)}
        onEdit={() => setEditing(task)}
      />
    )
  }

  // The "others" filter only earns its own tab once it can ever hold
  // something - in a two-person space every task is either mine or
  // everyone's, so a permanently-empty tab would just be clutter.
  const hasOthers = ownerGroups.others.length > 0
  const showMine = ownerFilter === 'all' || ownerFilter === 'mine'
  const showEveryone = ownerFilter === 'all' || ownerFilter === 'everyone'
  const showOthers = ownerFilter === 'all' || ownerFilter === 'others'
  const visibleCount =
    (showMine ? ownerGroups.mine.length : 0) +
    (showEveryone ? ownerGroups.everyone.length : 0) +
    (showOthers ? ownerGroups.others.length : 0)

  const completedVisible = completedTasks.filter((task) => {
    if (!matchesFilter(task, filter)) return false
    if (ownerFilter === 'all') return true
    if (ownerFilter === 'mine') return task.assigned_to === session?.user.id
    if (ownerFilter === 'everyone') return !task.assigned_to
    return !!task.assigned_to && task.assigned_to !== session?.user.id
  })

  // The done section is about the last week. A one-time task finished a
  // month ago is still on record, just out of the way, behind one tap.
  const timezone = profile?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
  function finishedOn(task: Task): string {
    if (task.cancelled_at) return todayIn(timezone, new Date(task.cancelled_at))
    if (task.expired_at) return todayIn(timezone, new Date(task.expired_at))
    if (task.last_completed_date) return task.last_completed_date
    return task.expires_at ? todayIn(timezone, new Date(task.expires_at)) : task.due_date
  }
  const recentDone = completedVisible.filter(
    (task) => markedToday.has(task.id) || daysBetween(finishedOn(task), today) < RECENT_DONE_DAYS,
  )
  const olderDone = completedVisible.filter((task) => !recentDone.includes(task))

  // Only rooms some task here is actually in are worth a filter chip.
  const roomsInUse = ROOMS.filter((id) => spaceTasks.some((task) => task.room === id))
  const nothingMatches = isFiltering(filter) && visibleCount === 0 && completedVisible.length === 0
  const withoutRoom = tasksWithoutRoom(openTasks)
  // Grouped by room, the owner tabs still decide which tasks are in view.
  const roomGroups = byRoom
    ? groupByRoom([
        ...(showMine ? ownerGroups.mine : []),
        ...(showEveryone ? ownerGroups.everyone : []),
        ...(showOthers ? ownerGroups.others : []),
      ])
    : []

  return (
    <div className="screen fade-in">
      <header className="screen-header">
        <h1>{currentSpace.name}</h1>
        <p className="screen-subtitle">
          {spaceTasks.length === 0 ? t.tasks.empty : t.tasks.count(spaceTasks.length)}
        </p>
      </header>

      {spaceTasks.length === 0 ? (
        <div className="empty-state">
          <p>{t.tasks.emptyBody}</p>
          <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>
            {t.tasks.addFirst}
          </button>
        </div>
      ) : (
        <>
          {spaceTasks.length >= SEARCH_FROM_TASKS && (
            <div className="task-filter">
              <input
                type="search"
                className="task-search"
                value={filter.query}
                onChange={(event) => setFilter({ ...filter, query: event.target.value })}
                placeholder={t.tasks.searchPlaceholder}
                aria-label={t.tasks.searchAria}
              />
              {roomsInUse.length > 1 && (
                <div className="chip-row" role="group" aria-label={t.tasks.roomFilterAria}>
                  {roomsInUse.map((id) => (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={filter.room === id}
                      className={filter.room === id ? `filter-chip filter-chip-active task-room room-${id}` : `filter-chip task-room room-${id}`}
                      onClick={() => setFilter({ ...filter, room: filter.room === id ? null : id })}
                    >
                      {t.rooms[id]}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {(withoutRoom.length > 0 || roomsInUse.length > 0) && (
            <div className="room-tools">
              {roomsInUse.length > 0 && (
                <button
                  type="button"
                  aria-pressed={byRoom}
                  className={byRoom ? 'filter-chip filter-chip-active' : 'filter-chip'}
                  onClick={toggleByRoom}
                >
                  {t.tasks.groupByRoom}
                </button>
              )}
              {withoutRoom.length > 0 && (
                <button
                  type="button"
                  className="link-button"
                  aria-label={t.organizeRooms.openAria(withoutRoom.length)}
                  onClick={() => setOrganizing(true)}
                >
                  {t.organizeRooms.open}
                </button>
              )}
            </div>
          )}
          <div className="segmented owner-filter" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={ownerFilter === 'all'}
              className={ownerFilter === 'all' ? 'segment segment-active' : 'segment'}
              onClick={() => setOwnerFilter('all')}
            >
              {t.tasks.filterAll}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={ownerFilter === 'mine'}
              className={ownerFilter === 'mine' ? 'segment segment-active' : 'segment'}
              onClick={() => setOwnerFilter('mine')}
            >
              {t.tasks.filterMine}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={ownerFilter === 'everyone'}
              className={ownerFilter === 'everyone' ? 'segment segment-active' : 'segment'}
              onClick={() => setOwnerFilter('everyone')}
            >
              {t.tasks.filterEveryone}
            </button>
            {hasOthers && (
              <button
                type="button"
                role="tab"
                aria-selected={ownerFilter === 'others'}
                className={ownerFilter === 'others' ? 'segment segment-active' : 'segment'}
                onClick={() => setOwnerFilter('others')}
              >
                {t.tasks.filterOthers}
              </button>
            )}
          </div>

          {nothingMatches && <p className="muted task-filter-empty">{t.tasks.noMatches}</p>}

          {byRoom &&
            roomGroups.map((group) => (
              <section key={group.room ?? 'none'} className="task-group room-group">
                <h3 className="group-title">{group.room ? t.rooms[group.room] : t.tasks.noRoomGroup}</h3>
                {group.tasks.map(renderCard)}
              </section>
            ))}

          {!byRoom && showMine && ownerGroups.mine.length > 0 && (
            <section className="task-group">
              {ownerFilter === 'all' && <h3 className="group-title">{t.tasks.groupMine}</h3>}
              {ownerGroups.mine.map(renderCard)}
            </section>
          )}

          {!byRoom && showEveryone && ownerGroups.everyone.length > 0 && (
            <section className="task-group">
              {ownerFilter === 'all' && <h3 className="group-title">{t.tasks.groupEveryone}</h3>}
              {ownerGroups.everyone.map(renderCard)}
            </section>
          )}

          {!byRoom && showOthers && ownerGroups.others.length > 0 && (
            <section className="task-group">
              {ownerFilter === 'all' && <h3 className="group-title">{t.tasks.groupOthers}</h3>}
              {ownerGroups.others.map(renderCard)}
            </section>
          )}

          {completedVisible.length > 0 && (
            <details className="task-group completed-group">
              <summary className="group-title completed-summary">
                {t.tasks.groupCompleted(recentDone.length)}
              </summary>
              {recentDone.map(renderCard)}
              {olderDone.length > 0 &&
                (showOlderDone ? (
                  olderDone.map(renderCard)
                ) : (
                  <button type="button" className="link-button" onClick={() => setShowOlderDone(true)}>
                    {t.tasks.showOlderDone(olderDone.length)}
                  </button>
                ))}
            </details>
          )}

          {visibleCount === 0 && completedVisible.length === 0 && (
            <div className="empty-state">
              <p>{t.tasks.empty}</p>
            </div>
          )}
        </>
      )}

      <button type="button" className="fab" onClick={() => setAdding(true)} aria-label={t.tasks.addAria}>
        <PlusIcon size={24} />
      </button>

      {adding && (
        <TaskForm today={today} members={members} onCancel={() => setAdding(false)} onSave={addTask} />
      )}
      {editing && (
        <TaskForm
          today={today}
          existing={editing}
          members={members}
          onCancel={() => setEditing(null)}
          onSave={saveTask}
          onDelete={removeTaskAction}
          onDuplicate={() => {
            setDuplicating(editing)
            setEditing(null)
          }}
        />
      )}
      {duplicating && (
        <TaskForm
          today={today}
          duplicateFrom={duplicating}
          members={members}
          onCancel={() => setDuplicating(null)}
          onSave={async (draft) => {
            await addTask(draft)
            setDuplicating(null)
          }}
        />
      )}
      {organizing && (
        <OrganizeRoomsSheet
          tasks={withoutRoom}
          onSaveRoom={async (taskId, room) => {
            patchTask(await api.setTaskRoom(taskId, room))
          }}
          onDone={(saved) => {
            setOrganizing(false)
            if (saved > 0) toast.show(t.organizeRooms.saved(saved))
          }}
          onCancel={() => setOrganizing(false)}
        />
      )}
      {viewingHistory && <TaskHistory task={viewingHistory} onClose={() => setViewingHistory(null)} />}

      {completionSheet}
    </div>
  )
}
