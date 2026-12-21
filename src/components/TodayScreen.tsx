import { useEffect, useMemo, useRef, useState } from 'react'
import { addDays, classify, compareByCompletion, compareBySchedule, minutesOfDayIn, todayIn, withPause } from '../lib/taskDue'
import { activeSnooze } from '../lib/snoozeStatus'
import { personalPause, spacePause, type Pause } from '../lib/pauses'
import { useApp } from '../state/AppState'
import { useSnooze } from '../state/useSnooze'
import { useCompletion } from '../state/useCompletion'
import { useQuickCompletion } from '../state/useQuickCompletion'
import { useSkip } from '../state/useSkip'
import { TaskCard, completedByLabel } from './TaskCard'
import { TaskHistory } from './TaskHistory'
import { SnoozeSheet } from './SnoozeSheet'
import { useI18n } from '../lib/i18n'
import * as api from '../lib/api'
import { readParam, stripParam } from '../lib/urlParams'
import type { Member, Task } from '../lib/types'
import { useAddTask } from '../state/useAddTask'
import { useEditTask } from '../state/useEditTask'
import { useToast } from './Toast'
import { usePause } from '../state/usePause'
import { PlusIcon } from './Icons'
import { TaskForm } from './TaskForm'
import { TodayProgress } from './TodayProgress'
import { TodaySuggestion } from './TodaySuggestion'
import { useHouseStreak } from '../state/useHouseStreak'
import { DAY_CLOSED_KEY, dayPhase, shouldCelebrateDay } from '../lib/todayMoment'
import { firstName } from '../lib/format'
import { DayClosed } from './DayClosed'
import { CleanHouse } from './Illustrations'
import { MINUTE_BUDGETS, minutesOf, pickForMinutes, pickNext, totalMinutes, urgencyScore, type Candidate, type Tier } from '../lib/nextUp'
import { useFirstDueSuggester } from '../state/useFirstDue'

/** How often to re-check whether a snooze has run out while the screen is open. */
const SNOOZE_TICK_MS = 30_000

const SHOW_OTHERS_KEY = 'househero.today.showOthers'

function readShowOthers(): boolean {
  try {
    return localStorage.getItem(SHOW_OTHERS_KEY) === '1'
  } catch {
    return false
  }
}

/** How long the card a notification was about stays called out. */
const HIGHLIGHT_MS = 2500

/**
 * The screen a notification opens: what needs doing today, across every space
 * the person belongs to.
 *
 * Deliberately not limited to one space - a task's reminder counts every
 * space together, so a list scoped to only the selected space would
 * contradict the notification that led here.
 */
export function TodayScreen({ onManageTasks }: { onManageTasks: () => void }) {
  const { tasks, spaces, people, today, session, snoozes, profile, currentSpace, pauses, isPaused, markedToday, patchTask } = useApp()
  const { t, language } = useI18n()
  const { undo } = useCompletion()
  const { snooze, cancelSnooze } = useSnooze()
  const { skip, undo: undoSkip } = useSkip()
  const selfId = session?.user.id ?? null
  const timezone = profile?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone

  const [sheetTargets, setSheetTargets] = useState<Task[] | null>(null)
  const [viewingHistory, setViewingHistory] = useState<Task | null>(null)
  const [adding, setAdding] = useState(false)
  const [members, setMembers] = useState<Member[]>([])
  const addTask = useAddTask()
  const saveEdit = useEditTask()
  const toast = useToast()
  const [editing, setEditing] = useState<Task | null>(null)

  /** A task late for days, moved to tomorrow from its card. Only this
   *  occurrence moves; the rhythm carries on from when it gets done. */
  async function postpone(task: Task) {
    try {
      patchTask(await api.rescheduleOccurrence(task.id, addDays(today, 1), today))
      toast.show(t.task.movedToTomorrow(task.title))
    } catch (cause) {
      toast.showError(cause)
    }
  }
  const suggestDue = useFirstDueSuggester()
  const { end: endPause } = usePause()
  const pastStreak = useHouseStreak()
  // A notification about a single task carries its id - that card gets
  // scrolled to and briefly called out, instead of leaving the person to
  // hunt for it in the list.
  const [highlightId, setHighlightId] = useState(() => readParam('task'))
  useEffect(() => stripParam('task'), [])
  const { quickComplete, pickFor, sheet: completionSheet } = useQuickCompletion()

  // A snoozed task should come back on its own the moment the timer runs out,
  // without waiting for a navigation or a reload to force a re-render.
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const interval = window.setInterval(() => setTick((n) => n + 1), SNOOZE_TICK_MS)
    return () => window.clearInterval(interval)
  }, [])

  const [budget, setBudget] = useState<number | null>(null)
  const [showOthers, setShowOthers] = useState(readShowOthers)
  function toggleShowOthers() {
    const next = !showOthers
    setShowOthers(next)
    try {
      localStorage.setItem(SHOW_OTHERS_KEY, next ? '1' : '0')
    } catch {
      // Storage blocked; the choice just will not persist.
    }
  }

  const groups = useMemo(() => {
    const active: Task[] = []
    const late: Task[] = []
    const due: Task[] = []
    const done: Task[] = []
    const startingToday: Task[] = []
    const snoozed: { task: Task; until: string }[] = []
    const paused: Task[] = []
    let hiddenOthers = 0
    // What waits on this viewer themselves - theirs, or nobody's - whatever
    // the show-others toggle says. The app icon's badge counts this.
    let mineWaiting = 0

    for (const task of tasks) {
      const info = withPause(classify(task, today), isPaused(task))
      const { status } = info
      const until = snoozes.get(task.id)
      const stillSnoozed = activeSnooze(info, until) !== null

      // Marked today but dated earlier (a backdated completion): it was
      // handled today, so it belongs with today's - and stays undoable there.
      // Unless it is due again already; then the due list is where it goes.
      const markedEarlier =
        markedToday.has(task.id) &&
        task.last_completed_date !== null &&
        task.last_completed_date !== today &&
        (status === 'upcoming' || status === 'done' || status === 'scheduled')

      const onToday =
        markedEarlier ||
        status === 'active' ||
        (status === 'scheduled' && !!task.starts_at && todayIn(timezone, new Date(task.starts_at)) === today) ||
        status === 'late' ||
        status === 'due' ||
        status === 'completed_today' ||
        status === 'skipped_today' ||
        status === 'paused'
      if (!onToday) continue

      // Someone else's assigned task: they get its reminder, not this
      // viewer - so by default it stays off this list too, matching the
      // notification that brought them here.
      if (!showOthers && task.assigned_to && task.assigned_to !== selfId) {
        hiddenOthers++
        continue
      }

      // Frozen for a vacation: still visible, so nothing seems to vanish,
      // but out of the way and never counted as waiting.
      const waiting = !markedEarlier && !stillSnoozed && (status === 'active' || status === 'late' || status === 'due')
      if (waiting && (!task.assigned_to || task.assigned_to === selfId)) mineWaiting++

      if (markedEarlier) done.push(task)
      else if (status === 'paused') paused.push(task)
      else if (status === 'active') active.push(task)
      // A window opening in a few days does not belong on "today" - only one
      // whose window starts before this day is out (checked in onToday).
      else if (status === 'scheduled') startingToday.push(task)
      else if (stillSnoozed) snoozed.push({ task, until: until as string })
      else if (status === 'late') late.push(task)
      else if (status === 'due') due.push(task)
      // A skip settles the day the same way a completion does - off today's
      // active list, shown in the same "done" section with its own label
      // rather than a count that would overstate what actually got done.
      else done.push(task)
    }

    // Oldest due date (and, within a date, earliest reminder time) first -
    // worst overdue first within the late group, soonest first within due.
    active.sort(compareBySchedule)
    late.sort(compareBySchedule)
    due.sort(compareBySchedule)
    done.sort(compareByCompletion)
    startingToday.sort((a, b) => (a.starts_at ?? '').localeCompare(b.starts_at ?? ''))
    snoozed.sort((a, b) => a.until.localeCompare(b.until))
    paused.sort(compareBySchedule)
    const skippedCount = done.filter((task) => classify(task, today).status === 'skipped_today').length
    return { active, late, due, done, startingToday, snoozed, paused, hiddenOthers, skippedCount, mineWaiting }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, today, snoozes, tick, timezone, showOthers, selfId, isPaused, markedToday])

  // Everything open, scored for "what's next" and "I have X minutes": late
  // and today's from the lists above, and - for the minutes only - what
  // comes due in the next two days, which done now counts as early.
  const candidates = useMemo(() => {
    const nowMinutes = minutesOfDayIn(timezone)
    const toCandidate = (task: Task, tier: Tier): Candidate => ({
      task,
      tier,
      score: urgencyScore({
        daysLate: classify(task, today).daysLate,
        intervalDays: task.task_type === 'recurring' && task.recurrence_mode === 'interval' ? task.interval_days : null,
        assignedToMe: !!selfId && task.assigned_to === selfId,
        reminderPassed: due(task) && nowMinutes >= task.reminder_hour * 60 + task.reminder_minute,
        minutes: minutesOf(task),
      }),
    })
    const due = (task: Task) => task.due_date <= today
    const soonUntil = addDays(today, 2)
    const soon = tasks.filter((task) => {
      if (task.is_done || task.task_type === 'time_limited' || isPaused(task)) return false
      if (!showOthers && task.assigned_to && task.assigned_to !== selfId) return false
      const status = classify(task, today).status
      return status === 'upcoming' && task.due_date > today && task.due_date <= soonUntil
    })
    return [
      ...groups.late.map((task) => toCandidate(task, 'late')),
      ...[...groups.active, ...groups.due].map((task) => toCandidate(task, 'today')),
      ...soon.map((task) => toCandidate(task, 'soon')),
    ]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groups, tasks, today, timezone, selfId, showOthers, isPaused, tick])
  const next = pickNext(candidates)
  const picked = budget === null ? [] : pickForMinutes(candidates, budget)

  // The Snooze action on a notification opens here with ?snooze=1: there is
  // no single task to point at (the notification can cover several), so it
  // opens the picker on everything actually due right now.
  useEffect(() => {
    if (readParam('snooze') !== '1') return
    stripParam('snooze')
    const targets = [...groups.late, ...groups.due]
    if (targets.length > 0) setSheetTargets(targets)
    // Deliberately mount-only: re-running whenever groups change would
    // reopen the sheet after the person closes it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const spaceNames = useMemo(() => new Map(spaces.map((space) => [space.id, space.name])), [spaces])

  // Every space this viewer is on vacation in - their own pause, or the
  // whole space's. The button ends whichever one they are allowed to end.
  const vacations = useMemo(() => {
    const result: { spaceName: string; pause: Pause; self: boolean; canEnd: boolean }[] = []
    for (const space of spaces) {
      const whole = spacePause(pauses, space.id)
      const mine = selfId ? personalPause(pauses, space.id, selfId) : null
      if (whole) {
        // The creator is the owner - joining never makes anyone one - and
        // only the owner can end a whole-space vacation (end_pause() checks).
        result.push({ spaceName: space.name, pause: whole, self: false, canEnd: space.created_by === selfId })
      } else if (mine) {
        result.push({ spaceName: space.name, pause: mine, self: true, canEnd: true })
      }
    }
    return result
  }, [spaces, pauses, selfId])
  const showSpaceNames = spaces.length > 1

  // Whoever was credited can undo, same as always; so can whoever actually
  // tapped Done, even when they credited someone else - and if it was
  // completed together, everyone was credited, so everyone can undo it.
  function canUndo(task: Task): boolean {
    return (selfId !== null && (task.last_completed_by ?? []).includes(selfId)) || task.last_completed_actor === selfId
  }

  /** Only whoever actually skipped it can undo that - there is no group
   *  credit to share the way a completion has. */
  function canUndoSkip(task: Task): boolean {
    return selfId !== null && task.last_skipped_by === selfId
  }

  function assignedName(task: Task): string | null {
    if (!task.assigned_to) return null
    if (task.assigned_to === selfId) return t.task.assignedToYou
    const person = people.get(task.assigned_to)
    return t.task.assignedTo(person?.display_name || person?.email || t.task.someoneElse)
  }

  // Quick add, without a detour through the Tasks tab - it goes into the
  // space currently selected there, the same one that tab would use.
  function openAdd() {
    setAdding(true)
    loadMembers()
  }

  function openEdit(task: Task) {
    setEditing(task)
    loadMembers()
  }

  function loadMembers() {
    if (!currentSpace) return
    api
      .fetchMembers(currentSpace.id)
      .then(setMembers)
      .catch(() => {})
  }

  // The home-screen shortcut "New task" opens here with ?add=1.
  useEffect(() => {
    if (readParam('add') !== '1') return
    stripParam('add')
    if (currentSpace) openAdd()
    // Mount-only, like the ?snooze=1 link above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!highlightId) return
    const card = document.querySelector(`[data-task-id="${CSS.escape(highlightId)}"]`)
    if (!card) return // not rendered yet - runs again once the tasks load
    card.scrollIntoView({ block: 'center', behavior: 'smooth' })
    const timer = window.setTimeout(() => setHighlightId(null), HIGHLIGHT_MS)
    return () => window.clearTimeout(timer)
  }, [highlightId, tasks])

  const remaining = groups.active.length + groups.late.length + groups.due.length
  // Today's whole list: what is settled, what is waiting, and what was put
  // off for a while but is still today's - not the vacation-frozen ones.
  const handledToday = groups.done.length
  const totalToday = handledToday + remaining + groups.snoozed.length
  const streak = pastStreak === null ? null : pastStreak + (totalToday > 0 && handledToday === totalToday ? 1 : 0)

  // The app icon's badge: how many things wait on this person right now,
  // where the platform supports one (an installed app on Android and desktop).
  useEffect(() => {
    const nav = navigator as Navigator & { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> }
    if (groups.mineWaiting > 0) void nav.setAppBadge?.(groups.mineWaiting).catch(() => {})
    else void nav.clearAppBadge?.().catch(() => {})
  }, [groups.mineWaiting])

  // The last task of the day taken care of gets its moment - once a day.
  const [dayClosed, setDayClosed] = useState(false)
  const waitingBefore = useRef(remaining)
  useEffect(() => {
    let lastCelebrated: string | null = null
    try {
      lastCelebrated = localStorage.getItem(DAY_CLOSED_KEY)
    } catch {
      // Storage blocked: it may show again after a reload, which is harmless.
    }
    if (shouldCelebrateDay({ waitingBefore: waitingBefore.current, waitingNow: remaining, handledToday, today, lastCelebrated })) {
      setDayClosed(true)
      try {
        localStorage.setItem(DAY_CLOSED_KEY, today)
      } catch {
        // As above.
      }
    }
    waitingBefore.current = remaining
  }, [remaining, handledToday, today])

  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: timezone }).format(new Date()))
  const phase = dayPhase(hour)
  const greetingWord = t.today.greeting[phase]
  const greeting = profile?.display_name
    ? t.today.greetingNamed(greetingWord, firstName(profile.display_name, profile.email, language))
    : greetingWord
  const mostUrgent = next?.task ?? null

  if (tasks.length === 0) {
    return (
      <div className="empty-state fade-in">
        <CleanHouse />
        <h2>{t.today.emptyTitle}</h2>
        <p>{t.today.emptyBody}</p>
        <button type="button" className="btn btn-primary" onClick={onManageTasks}>
          {t.today.addTask}
        </button>
      </div>
    )
  }

  return (
    <div className="screen fade-in">
      <header className={`screen-header today-hero phase-${phase}`}>
        <p className="today-greeting">{greeting}</p>
        <h1>{remaining > 0 ? t.today.titleActive : t.today.titleDone}</h1>
        <p className="screen-subtitle">
          {remaining > 0
            ? t.today.needsAction(remaining)
            : groups.snoozed.length > 0
              ? t.today.someSnoozed(groups.snoozed.length)
              : groups.done.length > 0
                ? t.today.allDone
                : t.today.nothingDue}
        </p>
        {remaining > 1 && mostUrgent && <p className="today-urgent">{t.today.mostUrgent(mostUrgent.title)}</p>}
        {(groups.hiddenOthers > 0 || showOthers) && (
          <button type="button" className="link-button" onClick={toggleShowOthers}>
            {showOthers ? t.today.hideOthers : t.today.othersHidden(groups.hiddenOthers)}
          </button>
        )}
      </header>

      {totalToday > 0 && <TodayProgress handled={handledToday} total={totalToday} streak={streak} />}
      <TodaySuggestion />

      {candidates.length > 0 && (
        <section className="minutes-picker" aria-label={t.today.minutesAria}>
          <div className="chip-row" role="group" aria-label={t.today.minutesAria}>
            <span className="minutes-label">{t.today.minutesLabel}</span>
            {MINUTE_BUDGETS.map((minutes) => (
              <button
                key={minutes}
                type="button"
                aria-pressed={budget === minutes}
                className={budget === minutes ? 'filter-chip filter-chip-active' : 'filter-chip'}
                onClick={() => setBudget(budget === minutes ? null : minutes)}
              >
                {t.today.minutesOption(minutes)}
              </button>
            ))}
          </div>
          {budget !== null &&
            (picked.length === 0 ? (
              <p className="muted minutes-empty">{t.today.minutesNone(budget)}</p>
            ) : (
              <div className="minutes-plan">
                <p className="minutes-summary">{t.today.minutesSummary(picked.length, totalMinutes(picked))}</p>
                <ul className="minutes-list">
                  {picked.map(({ task, tier }) => (
                    <li key={task.id} className="minutes-row">
                      <span className="minutes-name">{task.title}</span>
                      <span className="muted">
                        {task.duration_minutes != null
                          ? t.taskForm.durationLabel(task.duration_minutes)
                          : t.today.minutesGuess}
                        {tier === 'soon' ? ` · ${t.today.minutesEarly}` : ''}
                      </span>
                      <button
                        type="button"
                        className="btn btn-primary btn-small"
                        aria-label={t.today.minutesDoneAria(task.title)}
                        onClick={() => quickComplete(task)}
                      >
                        {t.today.minutesDone}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
        </section>
      )}

      {vacations.map(({ spaceName, pause, self, canEnd }) => (
        <div key={pause.id} className="vacation-banner" role="status">
          <span>{self ? t.vacation.bannerSelf(spaceName) : t.vacation.bannerSpace(spaceName)}</span>
          {canEnd && (
            <button type="button" className="btn btn-ghost btn-small" onClick={() => void endPause(pause)}>
              {self ? t.vacation.back : t.vacation.backSpace}
            </button>
          )}
        </div>
      ))}

      {groups.active.length > 0 && (
        <section className="task-group">
          <h3 className="group-title group-title-active">{t.today.groupActive}</h3>
          {groups.active.map((task) => (
            <TaskCard
              key={task.id}
              highlighted={task.id === highlightId}
              nextUp={remaining > 1 && task.id === next?.task.id}
              task={task}
              today={today}
              spaceName={showSpaceNames ? spaceNames.get(task.space_id) : undefined}
              assignedName={assignedName(task)}
              onComplete={() => quickComplete(task)}
              onCompleteWith={() => pickFor(task)}
              onOpen={() => setViewingHistory(task)}
            />
          ))}
        </section>
      )}

      {groups.startingToday.length > 0 && (
        <section className="task-group">
          <h3 className="group-title">{t.today.groupStartingToday}</h3>
          {groups.startingToday.map((task) => (
            <TaskCard
              key={task.id}
              highlighted={task.id === highlightId}
              task={task}
              today={today}
              spaceName={showSpaceNames ? spaceNames.get(task.space_id) : undefined}
              assignedName={assignedName(task)}
              onComplete={() => quickComplete(task)}
              onCompleteWith={() => pickFor(task)}
              onOpen={() => setViewingHistory(task)}
            />
          ))}
        </section>
      )}

      {groups.late.length > 0 && (
        <section className="task-group">
          <h3 className="group-title group-title-late">{t.today.groupLate}</h3>
          {groups.late.map((task) => (
            <TaskCard
              key={task.id}
              highlighted={task.id === highlightId}
              nextUp={remaining > 1 && task.id === next?.task.id}
              task={task}
              today={today}
              spaceName={showSpaceNames ? spaceNames.get(task.space_id) : undefined}
              assignedName={assignedName(task)}
              onComplete={() => quickComplete(task)}
              onCompleteWith={() => pickFor(task)}
              onSnooze={() => setSheetTargets([task])}
              onSkip={task.task_type === 'recurring' ? async () => { await skip(task) } : undefined}
              onPostpone={() => postpone(task)}
              onChangeCadence={() => openEdit(task)}
              onOpen={() => setViewingHistory(task)}
            />
          ))}
        </section>
      )}

      {groups.due.length > 0 && (
        <section className="task-group">
          <h3 className="group-title">{t.today.groupDue}</h3>
          {groups.due.map((task) => (
            <TaskCard
              key={task.id}
              highlighted={task.id === highlightId}
              nextUp={remaining > 1 && task.id === next?.task.id}
              task={task}
              today={today}
              hideDueBadge
              spaceName={showSpaceNames ? spaceNames.get(task.space_id) : undefined}
              assignedName={assignedName(task)}
              onComplete={() => quickComplete(task)}
              onCompleteWith={() => pickFor(task)}
              onSnooze={() => setSheetTargets([task])}
              onSkip={task.task_type === 'recurring' ? async () => { await skip(task) } : undefined}
              onOpen={() => setViewingHistory(task)}
            />
          ))}
        </section>
      )}

      {groups.snoozed.length > 0 && (
        <section className="task-group">
          <h3 className="group-title">{t.today.groupSnoozed}</h3>
          {groups.snoozed.map(({ task, until }) => (
            <TaskCard
              key={task.id}
              highlighted={task.id === highlightId}
              task={task}
              today={today}
              spaceName={showSpaceNames ? spaceNames.get(task.space_id) : undefined}
              assignedName={assignedName(task)}
              snoozedUntil={until}
              onComplete={() => quickComplete(task)}
              onCompleteWith={() => pickFor(task)}
              onCancelSnooze={() => cancelSnooze(task)}
              onOpen={() => setViewingHistory(task)}
            />
          ))}
        </section>
      )}

      {groups.paused.length > 0 && (
        <details className="task-group paused-group">
          <summary className="group-title completed-summary">
            {t.vacation.groupPaused} ({groups.paused.length})
          </summary>
          {groups.paused.map((task) => (
            <TaskCard
              key={task.id}
              highlighted={task.id === highlightId}
              task={task}
              today={today}
              spaceName={showSpaceNames ? spaceNames.get(task.space_id) : undefined}
              assignedName={assignedName(task)}
              onComplete={() => quickComplete(task)}
              onCompleteWith={() => pickFor(task)}
              onOpen={() => setViewingHistory(task)}
            />
          ))}
        </details>
      )}

      {groups.done.length > 0 && (
        <details className="task-group completed-group">
          {/* Stays on screen for the rest of the day, so a second person
              opening the app sees it was handled, not an unexplained gap.
              Collapsed by default: what still needs doing matters more than
              what is already behind you. */}
          <summary className="group-title completed-summary">
            {t.today.groupDone} ({groups.done.length - groups.skippedCount})
            {groups.skippedCount > 0 && ` · ${t.today.skippedCount(groups.skippedCount)}`}
          </summary>
          {groups.done.map((task) => {
            const skippedToday = task.last_skipped_date === today && task.last_completed_date !== today
            return (
              <TaskCard
                key={task.id}
                highlighted={task.id === highlightId}
                task={task}
                today={today}
                spaceName={showSpaceNames ? spaceNames.get(task.space_id) : undefined}
                completedBy={completedByLabel(task, people, selfId, language)}
                markedToday={markedToday.has(task.id)}
                onComplete={skippedToday ? () => quickComplete(task) : undefined}
                onCompleteWith={skippedToday ? () => pickFor(task) : undefined}
                onUndo={!skippedToday && canUndo(task) ? () => undo(task) : undefined}
                onUndoSkip={skippedToday && canUndoSkip(task) ? () => undoSkip(task) : undefined}
                onOpen={() => setViewingHistory(task)}
              />
            )
          })}
        </details>
      )}

      {sheetTargets && (
        <SnoozeSheet
          tasks={sheetTargets}
          onClose={() => setSheetTargets(null)}
          onConfirm={async (until) => {
            await snooze(sheetTargets, until)
            setSheetTargets(null)
          }}
        />
      )}

      {/* Today only marks tasks done; changing one happens under Home. */}
      <p className="edit-hint muted small">
        <span>{t.today.editHint}</span>
        <button type="button" className="btn btn-ghost edit-hint-button" onClick={onManageTasks}>
          {t.today.editHintButton}
        </button>
      </p>

      {viewingHistory && <TaskHistory task={viewingHistory} onClose={() => setViewingHistory(null)} />}

      {currentSpace && (
        <button type="button" className="fab" onClick={openAdd} aria-label={t.tasks.addAria}>
          <PlusIcon size={24} />
        </button>
      )}
      {adding && (
        <TaskForm
          today={today}
          members={members}
          onCancel={() => setAdding(false)}
          onSave={async (draft) => {
            await addTask(draft)
            setAdding(false)
          }}
          suggestFirstDue={suggestDue}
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
        />
      )}

      {completionSheet}
      {dayClosed && <DayClosed streak={streak} onClose={() => setDayClosed(false)} />}
    </div>
  )
}
