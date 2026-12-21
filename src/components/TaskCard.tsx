import { useEffect, useRef, useState } from 'react'
import { celebrateAt, failAt } from '../lib/celebrate'
import { createLongPress } from '../lib/longPress'
import { classify, daysBetween, withPause } from '../lib/taskDue'
import {
  formatSnoozeUntil,
  formatTime,
  personLabel,
  relativeDay,
  type PersonLabel,
} from '../lib/format'
import { useI18n, type Language } from '../lib/i18n'
import type { Task } from '../lib/types'
import { useApp } from '../state/AppState'
import { CheckIcon, ClockIcon, CopyIcon, DotsIcon, PencilIcon, SkipIcon, StarIcon, UndoIcon, XIcon } from './Icons'
import { splitCardActions, type CardActionId } from '../lib/cardActions'
import { CardActionsSheet } from './CardActionsSheet'
import { needsLateHelp } from '../lib/lateHelp'

/** Who completed it: you, someone else by name, or nobody yet. */
export type CompletedBy = PersonLabel

interface TaskCardProps {
  task: Task
  today: string
  spaceName?: string
  /** Leaves out the "today" badge - for a list whose own heading already
   *  says every card in it is due today. */
  hideDueBadge?: boolean
  /** The one task Today suggests doing next. */
  nextUp?: boolean
  completedBy?: CompletedBy
  assignedName?: string | null
  /** Resolves to false (rather than throwing) when the completion failed - the
   *  card celebrates only on true, and shows a failure mark otherwise. */
  onComplete?: () => Promise<boolean | void>
  /** Holding the checkbox instead of tapping it: complete it some other way
   *  (someone else did it, or several people did). Same result contract as
   *  onComplete. */
  onCompleteWith?: () => Promise<boolean | void>
  /**
   * The caller decides whether to offer this - based on whether the task was
   * actually completed by whoever is looking at the screen right now. The
   * server enforces the same check regardless, so this only affects when the
   * action is offered, not who is allowed to use it.
   */
  onUndo?: () => Promise<void>
  /** Tapping the card body - opens its completion history. */
  onOpen?: () => void
  /** A small separate edit button - only shown in the full "Tasks" list. */
  onEdit?: () => void
  /** ISO instant this person's own snooze on this task runs out. */
  snoozedUntil?: string
  onSnooze?: () => void
  onCancelSnooze?: () => Promise<void>
  /** Calls off a time-limited task before its window closes on its own. */
  onCancel?: () => Promise<void>
  /** Opens a new-task form pre-filled from this one - only offered once a
   *  time-limited task is over, to do it again. */
  onDuplicate?: () => void
  /** Calls off just this occurrence of a recurring task - not late, not
   *  done, just not needed this time. Only ever offered for an open
   *  recurring task (see TodayScreen/TasksScreen's wiring). */
  onSkip?: () => Promise<void>
  /** The caller decides whether to offer this the same way onUndo does for
   *  a completion - based on whether this viewer is the one who skipped it. */
  onUndoSkip?: () => Promise<void>
  /** Moves a task that has been late for days to tomorrow - offered, with
   *  skipping and changing how often, once a reminder alone stops helping. */
  onPostpone?: () => Promise<void>
  /** Opens the task's form to change how often it repeats. */
  onChangeCadence?: () => void
  /** Briefly called out - the card a notification was about. */
  highlighted?: boolean
  /** Its completion was marked today, even if backdated to an earlier day -
   *  it reads as done today, and can be undone like one. */
  markedToday?: boolean
}

/**
 * One task, in whichever of its states it is in. The visual weight is
 * deliberately uneven: an overdue task should be impossible to miss, and one
 * already completed today should look closed rather than like another chore.
 *
 * The done/not-done toggle lives as a single leading checkbox - the same
 * shape as Todoist, Reminders and Google Tasks - rather than a pair of wide
 * trailing buttons. That was taking up to half the card's width on its own,
 * which is why long titles used to truncate so eagerly: the majority of a
 * list row belongs to its primary content, not its controls.
 */
export function TaskCard({
  task,
  today,
  spaceName,
  hideDueBadge = false,
  nextUp = false,
  completedBy,
  assignedName,
  onComplete,
  onCompleteWith,
  onUndo,
  onOpen,
  onEdit,
  snoozedUntil,
  onSnooze,
  onCancelSnooze,
  onCancel,
  onDuplicate,
  onSkip,
  onUndoSkip,
  onPostpone,
  onChangeCadence,
  highlighted = false,
  markedToday = false,
}: TaskCardProps) {
  const { t, language } = useI18n()
  const { reminderOverrides, isPaused } = useApp()
  const [busy, setBusy] = useState(false)
  const [justCompleted, setJustCompleted] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const info = withPause(classify(task, today), isPaused(task))

  // Marked today but dated earlier: shown exactly like a completion today.
  const markedEarlier = markedToday && info.status !== 'completed_today' && task.last_completed_date !== null
  // A snoozed task was put off on purpose - it never reads as late (no red
  // stripe, no "late by" badge) while the snooze runs.
  const snoozed = Boolean(snoozedUntil) && (info.status === 'late' || info.status === 'due')
  const shownStatus = markedEarlier ? 'completed_today' : snoozed ? 'snoozed' : info.status
  const isChecked = shownStatus === 'completed_today' || shownStatus === 'done'
  // Undoing only ever applies the same day it happened - an older completion
  // stays checked, but settled, with nothing left to tap.
  const canCheck = !isChecked && Boolean(onComplete)
  const canUncheck = isChecked && shownStatus === 'completed_today' && Boolean(onUndo)

  async function runCompletion(action: () => Promise<boolean | void>, x: number, y: number) {
    if (busy) return
    setBusy(true)
    try {
      const ok = await action()
      if (ok === true) {
        setJustCompleted(true)
        celebrateAt(x, y, task.points)
      } else if (ok === false) {
        failAt(x, y)
      }
      // ok === undefined: the "who did this?" picker was opened and then
      // cancelled - nothing happened, so no celebration and no failure mark.
    } finally {
      setBusy(false)
    }
  }

  // Where the effect plays: the tap itself, or - for a keyboard-triggered
  // click, which carries clientX/clientY of 0 - the checkbox's own center.
  const pressPoint = useRef({ x: 0, y: 0 })
  function pointFrom(event: { clientX: number; clientY: number; currentTarget: Element }) {
    const rect = event.currentTarget.getBoundingClientRect()
    return { x: event.clientX || rect.left + rect.width / 2, y: event.clientY || rect.top + rect.height / 2 }
  }

  const onCompleteWithRef = useRef(onCompleteWith)
  onCompleteWithRef.current = onCompleteWith
  const longPress = useRef(
    createLongPress(() => {
      const action = onCompleteWithRef.current
      if (action) void runCompletion(action, pressPoint.current.x, pressPoint.current.y)
    }),
  )
  useEffect(() => () => longPress.current.cancel(), [])

  function complete(event: React.MouseEvent<HTMLButtonElement>) {
    if (!onComplete) return
    const { x, y } = pointFrom(event)
    return runCompletion(onComplete, x, y)
  }

  async function undo() {
    if (!onUndo || busy) return
    setBusy(true)
    try {
      await onUndo()
    } finally {
      setBusy(false)
    }
  }

  async function toggle(event: React.MouseEvent<HTMLButtonElement>) {
    // The click that ends a press-and-hold is part of that gesture.
    if (longPress.current.consumeFired()) return
    if (canCheck) return complete(event)
    if (canUncheck) return undo()
  }

  async function cancelSnooze() {
    if (!onCancelSnooze || busy) return
    setBusy(true)
    try {
      await onCancelSnooze()
    } finally {
      setBusy(false)
    }
  }

  async function cancelTask() {
    if (!onCancel || busy) return
    setBusy(true)
    try {
      await onCancel()
    } finally {
      setBusy(false)
    }
  }

  async function skipTask() {
    if (!onSkip || busy) return
    setBusy(true)
    try {
      await onSkip()
    } finally {
      setBusy(false)
    }
  }

  async function postpone() {
    if (!onPostpone || busy) return
    setBusy(true)
    try {
      await onPostpone()
    } finally {
      setBusy(false)
    }
  }

  async function undoSkip() {
    if (!onUndoSkip || busy) return
    setBusy(true)
    try {
      await onUndoSkip()
    } finally {
      setBusy(false)
    }
  }

  // At a glance only one thing about the schedule matters: how long until
  // this comes around again. The date itself and the repeat pattern are one
  // tap away, in the task's details sheet.
  const daysUntilNext = task.is_done ? null : daysBetween(today, task.due_date)
  const countdownLabel = daysUntilNext !== null && daysUntilNext > 0 ? t.task.countdown(daysUntilNext) : null
  // Only a task not yet due shows it, leading the line - done or skipped
  // today is settled, and due or late says so in its badge.
  const leadingCountdown = !snoozedUntil && info.status === 'upcoming' ? countdownLabel : null

  // Tells apart copies of the same chore at different times of day (morning
  // and evening drops). This viewer's own override wins, so it matches the
  // time their notification actually arrives.
  const override = reminderOverrides.get(task.id)
  const reminderLabel =
    task.task_type === 'recurring'
      ? formatTime(override?.hour ?? task.reminder_hour, override?.minute ?? task.reminder_minute)
      : null

  // Every secondary action this card can offer right now; splitCardActions
  // decides which sit on the card and which go behind "more".
  const actions: Record<CardActionId, { run: () => void | Promise<void>; aria: string; label: string; icon: JSX.Element }> = {
    resume: { run: cancelSnooze, aria: t.task.cancelSnoozeAria(task.title), label: t.task.actionResume, icon: <UndoIcon size={18} /> },
    undoSkip: { run: undoSkip, aria: t.task.undoSkipAria(task.title), label: t.task.actionRestore, icon: <UndoIcon size={18} /> },
    snooze: { run: () => onSnooze?.(), aria: t.task.snoozeAria(task.title), label: t.task.actionSnooze, icon: <ClockIcon size={18} /> },
    skip: { run: skipTask, aria: t.task.skipAria(task.title), label: t.task.actionSkip, icon: <SkipIcon size={18} /> },
    cancel: { run: cancelTask, aria: t.task.cancelAria(task.title), label: t.task.actionCancel, icon: <XIcon size={17} /> },
    duplicate: { run: () => onDuplicate?.(), aria: t.task.duplicateAria(task.title), label: t.task.actionDuplicate, icon: <CopyIcon size={17} /> },
    edit: { run: () => onEdit?.(), aria: t.task.editAria(task.title), label: t.task.actionEdit, icon: <PencilIcon size={17} /> },
  }
  const available: CardActionId[] = []
  if (onCancelSnooze) available.push('resume')
  if (onUndoSkip) available.push('undoSkip')
  if (onSnooze) available.push('snooze')
  if (onSkip) available.push('skip')
  if (onCancel) available.push('cancel')
  if (onDuplicate) available.push('duplicate')
  if (onEdit) available.push('edit')
  const { inline, menu } = splitCardActions(available)
  const lateHelp = needsLateHelp(info, snoozed) && Boolean(onPostpone || onSkip || onChangeCadence)

  return (
    <article
      className={`task-card task-${shownStatus} ${justCompleted ? 'task-just-completed' : ''} ${highlighted ? 'task-highlight' : ''} ${nextUp ? 'task-next' : ''} ${lateHelp ? 'task-card-help' : ''}`}
      data-task-id={task.id}
    >
      {/* A completed task always shows its checkmark, even when this viewer
          has no way to act on it (didn't do it and isn't the one who tapped
          Done) - the same checked-but-disabled state already used for an
          old completion nobody can undo anymore. Without isChecked here,
          whether the checkbox appears at all quietly depended on who
          completed it, so two tasks finished the same way could look
          inconsistent side by side. */}
      {(onComplete || onUndo || isChecked) && (
        <button
          type="button"
          className={`task-checkbox ${isChecked ? 'task-checkbox-checked' : ''}`}
          onClick={toggle}
          onPointerDown={(event) => {
            if (!canCheck || !onCompleteWith || event.button !== 0) return
            pressPoint.current = pointFrom(event)
            longPress.current.start()
          }}
          onPointerUp={() => longPress.current.cancel()}
          onPointerLeave={() => longPress.current.cancel()}
          onPointerCancel={() => longPress.current.cancel()}
          // A held finger opens the phone's own menu otherwise.
          onContextMenu={(event) => {
            if (onCompleteWith) event.preventDefault()
          }}
          disabled={busy || (!canCheck && !canUncheck)}
          aria-pressed={isChecked}
          aria-label={isChecked ? t.task.unwaterAria(task.title) : t.task.completeAria(task.title)}
        >
          <span className="task-checkbox-circle">{isChecked && <CheckIcon size={15} />}</span>
        </button>
      )}

      <button type="button" className="task-main" onClick={onOpen} disabled={!onOpen}>
        <div className="task-headline">
          {/* A task's title can be Hebrew or English; plaintext lets each name
              read in its own natural direction inside an RTL interface. */}
          <h3 className="task-name">{task.title}</h3>
          {nextUp && <span className="badge badge-next">{t.task.badgeNext}</span>}
        </div>

        {/* Name on one line, everything about it on the next: the badges used
            to share the name's line and push each other onto a third. */}
        <p className="task-meta">
          {info.status === 'late' && !snoozed && (
            <span className="badge badge-late">{t.task.badgeLate(info.daysLate)}</span>
          )}
          {info.status === 'due' && !hideDueBadge && <span className="badge badge-due">{t.task.badgeDue}</span>}
          {info.status === 'active' && <span className="badge badge-active">{t.task.badgeActive}</span>}
          {info.status === 'paused' && <span className="badge badge-paused">{t.vacation.badge}</span>}
          <span className="task-points">
            <StarIcon size={12} /> {t.task.pointsBadge(task.points)}
          </span>
          {leadingCountdown && <span className="task-countdown">{leadingCountdown}</span>}
          {spaceName && <span className="chip">{spaceName}</span>}
          {task.duration_minutes != null && (
            <span className="task-duration">{t.taskForm.durationLabel(task.duration_minutes)}</span>
          )}
          {reminderLabel && <span className="task-meta-time">{reminderLabel}</span>}
          {assignedName && <span className="chip chip-assign">{assignedName}</span>}
          {snoozedUntil ? (
            <span>{t.task.snoozedUntil(formatSnoozeUntil(snoozedUntil, today, language))}</span>
          ) : shownStatus === 'completed_today' ? (
            <>
              <span>
                {!completedBy || completedBy.kind === 'you'
                  ? t.task.completedByYou
                  : completedBy.kind === 'group'
                    ? t.task.completedByGroup(completedBy.count)
                    : t.task.completedBy(completedBy.name ?? t.task.someoneElse)}
              </span>
              {/* Backdated: when it was actually done ("yesterday"). */}
              {task.last_completed_date && task.last_completed_date !== today && (
                <span>{relativeDay(task.last_completed_date, today, language)}</span>
              )}
            </>
          ) : info.status === 'skipped_today' ? (
            // Done or skipped is settled for today: when it comes around again
            // only muddles that, and the details sheet still says.
            <span>{t.task.skippedLabel}</span>
          ) : info.status === 'active' && task.expires_at ? (
            <span>{t.task.activeUntil(formatSnoozeUntil(task.expires_at, today, language))}</span>
          ) : info.status === 'scheduled' && task.starts_at ? (
            <span>{t.task.scheduledFor(formatSnoozeUntil(task.starts_at, today, language))}</span>
          ) : info.status === 'expired' ? (
            <span>
              {t.task.expiredAt(formatSnoozeUntil(task.expired_at ?? task.expires_at ?? today, today, language))}
            </span>
          ) : info.status === 'cancelled' ? (
            <span>{t.task.cancelledLabel}</span>
          ) : info.status === 'paused' ? (
            <span>{t.vacation.pausedLabel}</span>
          ) : null
          // Not yet due leads with its countdown (above); due today or late
          // already says so in its badge; a finished task has no next time.
          }
        </p>
      </button>

      {inline.map((id) => (
        <button
          key={id}
          type="button"
          className="icon-button card-action"
          onClick={() => void actions[id].run()}
          disabled={busy && id !== 'duplicate' && id !== 'edit'}
          aria-label={actions[id].aria}
        >
          {actions[id].icon}
          <span className="card-action-label" aria-hidden="true">{actions[id].label}</span>
        </button>
      ))}

      {menu.length > 0 && (
        <button
          type="button"
          className="icon-button card-action"
          onClick={() => setMenuOpen(true)}
          disabled={busy}
          aria-label={t.task.moreActionsAria(task.title)}
          aria-haspopup="dialog"
        >
          <DotsIcon size={18} />
          <span className="card-action-label" aria-hidden="true">{t.task.actionMore}</span>
        </button>
      )}

      {lateHelp && (
        <div className="late-help" role="group" aria-label={t.task.lateHelpAria(task.title)}>
          <p className="late-help-text">{t.task.lateHelp(info.daysLate)}</p>
          <div className="late-help-actions">
            {onPostpone && (
              <button type="button" className="btn btn-ghost btn-small" disabled={busy} onClick={() => void postpone()}>
                {t.task.lateHelpTomorrow}
              </button>
            )}
            {onSkip && (
              <button type="button" className="btn btn-ghost btn-small" disabled={busy} onClick={() => void skipTask()}>
                {t.task.lateHelpSkip}
              </button>
            )}
            {onChangeCadence && task.task_type === 'recurring' && (
              <button type="button" className="btn btn-ghost btn-small" disabled={busy} onClick={onChangeCadence}>
                {t.task.lateHelpCadence}
              </button>
            )}
          </div>
        </div>
      )}

      {menuOpen && (
        <CardActionsSheet
          title={task.title}
          items={menu.map((id) => ({ id, ...actions[id] }))}
          onClose={() => setMenuOpen(false)}
        />
      )}
    </article>
  )
}

export function completedByLabel(
  task: Task,
  people: Map<string, { display_name: string | null; email: string | null }>,
  selfId: string | null,
  language: Language,
): CompletedBy {
  const ids = task.last_completed_by ?? []
  if (ids.length === 0) return null
  if (ids.length > 1) return { kind: 'group', count: ids.length }
  return personLabel(ids[0], people, selfId, language)
}
