import { firstName } from '../lib/format'
import { planCompletion, todayIn } from '../lib/taskDue'
import * as api from '../lib/api'
import type { CompletionChoice } from '../lib/api'
import { useI18n } from '../lib/i18n'
import { useToast } from '../components/Toast'
import { isNetworkError, newId, outbox } from '../lib/outbox'
import { useApp } from './AppState'
import { withdrawCompletion } from './OutboxSync'
import type { Task } from '../lib/types'

/**
 * Completing and un-completing a task, shared between every screen that shows
 * a task card, so "mark it done from Today" and "mark it done early from the
 * Tasks list" cannot drift into two different implementations.
 */
export function useCompletion() {
  const { today, session, profile, people, setProfile, patchTask, reload, noteMarked } = useApp()
  const { t, language } = useI18n()
  const toast = useToast()
  const selfId = session?.user.id ?? null

  /**
   * Marks a task done right now. There is no due-date check - a task someone
   * notices needs doing can be completed even if the schedule says it is not
   * due for days yet, which restarts a recurring task's schedule from today.
   *
   * `choice` defaults to crediting whoever calls this. It can instead credit
   * someone else, or several people at once - see CompletionChoice and
   * complete_task() for what each does server-side.
   */
  async function complete(
    task: Task,
    choice: CompletionChoice = {},
    options?: {
      /** Offered on the toast after a one-tap completion: credit someone
       *  else, or more people, instead. */
      onWhoElse?: () => void
    },
  ): Promise<boolean> {
    if (!selfId) return false
    // A backdated completion was chosen against this device's own clock, so
    // the calendar-day it lands on is read in this device's own timezone too
    // - the same precedent formatSnoozeUntil already follows for the same
    // reason. Left out entirely, this is just today, same as always.
    const completedOn = choice.completedAt
      ? todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, new Date(choice.completedAt))
      : today

    // Optimistic: the tap should feel instant even on a slow connection. If
    // the write fails, reload() brings back the real state.
    const previousTask = { ...task }
    const previousProfile = profile ? { ...profile } : null
    const outcome = planCompletion(task, completedOn)
    const credited = choice.userIds && choice.userIds.length > 0 ? choice.userIds : [selfId]
    const creditsSelf = credited.includes(selfId)

    const undoAction = {
      label: t.common.undo,
      // The toast's Undo calls the same undo action the persistent button
      // calls, just without its own confirmation - the toast itself is
      // confirmation enough that the action registered.
      run: () => undo(task, { silent: true }),
    }
    /** No connection: it waits on the phone (lib/outbox.ts), shown as done. */
    const keepForLater = () => {
      const at = new Date().toISOString()
      outbox.add({
        id: newId(),
        userId: selfId,
        at,
        taskId: task.id,
        title: task.title,
        completedOn,
        completedAt: choice.completedAt ?? at,
        userIds: credited,
      })
      const whoElse = options?.onWhoElse
      toast.show(t.offline.queued(task.title), {
        actions: whoElse ? [undoAction, { label: t.task.whoElse, run: whoElse }] : [undoAction],
      })
      return true
    }
    if (!navigator.onLine) return keepForLater()

    patchTask({
      ...task,
      due_date: outcome.nextDueDate ?? task.due_date,
      last_completed_date: completedOn,
      // The done section sorts by this, so leaving the old value in place
      // made the card jump once the server's row arrived.
      last_completed_at: choice.completedAt ?? new Date().toISOString(),
      last_completed_by: credited,
      last_completed_actor: selfId,
      occurrences_completed: outcome.occurrencesCompleted,
      is_done: outcome.finished,
    })
    // Marked today, whatever day it happened - stays in "done today".
    noteMarked(task.id, true)
    if (creditsSelf && profile) {
      setProfile({
        ...profile,
        lifetime_points: profile.lifetime_points + task.points,
        spendable_points: profile.spendable_points + task.points,
      })
    }

    try {
      await api.completeTask(task.id, completedOn, choice)
      if (credited.length > 1) {
        toast.show(t.task.completedByGroupToast(task.title, task.points, credited.length))
      } else if (credited[0] !== selfId) {
        const person = people.get(credited[0])
        const who = person ? firstName(person.display_name, person.email, language) : t.task.someoneElse
        toast.show(t.task.completedForToast(task.title, who, task.points))
      } else {
        const onWhoElse = options?.onWhoElse
        toast.show(t.task.completed(task.title, task.points), {
          actions: onWhoElse ? [undoAction, { label: t.task.whoElse, run: onWhoElse }] : [undoAction],
        })
      }
      // Crediting anyone besides whoever tapped Done changes points and
      // completed-today state for people this hook has no optimistic patch
      // for - a plain reload picks up their fresh balances instead.
      // So does the turn of a task that rotates: the server decides whose is next.
      if (credited.length > 1 || !creditsSelf || task.rotates) void reload()
      return true
    } catch (cause) {
      patchTask(previousTask)
      noteMarked(task.id, false)
      if (creditsSelf && previousProfile) setProfile(previousProfile)
      if (isNetworkError(cause)) return keepForLater()
      toast.showError(cause)
      void reload()
      return false
    }
  }

  /**
   * Reverses a task's most recent completion. The server is the real guard on
   * who may do this - see undo_last_completion() - so this never has a
   * client-held "previous state" to fall back on: it always patches with
   * whatever the server says the task now looks like.
   */
  async function undo(task: Task, options?: { silent?: boolean }) {
    // Never left the phone: there is nothing on the server to reverse.
    if (withdrawCompletion(task.id)) {
      if (!options?.silent) toast.show(t.task.completionUndone(task.title))
      return
    }
    try {
      const restored = await api.undoTaskCompletion(task.id)
      patchTask(restored)
      noteMarked(task.id, false)
      void reload() // the points that came off are on the profile, not the task
      if (!options?.silent) toast.show(t.task.completionUndone(task.title))
    } catch (cause) {
      toast.showError(cause)
      void reload()
    }
  }

  return { complete, undo }
}
