import { useState } from 'react'
import type { CompletionChoice } from '../lib/api'
import type { Task } from '../lib/types'
import { CompletionSheet } from '../components/CompletionSheet'
import { useApp } from './AppState'
import { useCompletion } from './useCompletion'

/**
 * How a task card's checkbox completes a task, shared by Today and Tasks.
 *
 * A tap marks it done for whoever tapped, at once - most chores are done by
 * the person holding the phone, and asking "who did this?" every time made
 * the most common action in the app three taps long. Holding the checkbox,
 * or "Who else?" on the toast that follows a tap, opens the picker for the
 * other cases: someone else did it, or several people did it together.
 */
export function useQuickCompletion() {
  const { session } = useApp()
  const { complete, undo } = useCompletion()
  const selfId = session?.user.id ?? null
  const [picking, setPicking] = useState<{
    task: Task
    /** Re-crediting a completion that just happened from a tap: the tap's
     *  completion is undone first, then the picked one is recorded. */
    replacing: boolean
    resolve: (result: boolean | void) => void
  } | null>(null)

  /** The tap: done, by me, now. */
  function quickComplete(task: Task): Promise<boolean> {
    return complete(task, {}, { onWhoElse: () => void pickFor(task, true) })
  }

  /** The hold: open "who did this?" first. Resolves once a choice is made,
   *  or to undefined when the sheet is closed without one. */
  function pickFor(task: Task, replacing = false): Promise<boolean | void> {
    return new Promise((resolve) => setPicking({ task, replacing, resolve }))
  }

  async function choose(choice: CompletionChoice) {
    if (!picking) return
    if (picking.replacing) await undo(picking.task, { silent: true })
    // picking.task is the task as it was before the tap - the same state the
    // undo just restored - so the new completion is planned from it.
    const ok = await complete(picking.task, choice)
    picking.resolve(ok)
    setPicking(null)
  }

  const sheet =
    picking && selfId ? (
      <CompletionSheet
        task={picking.task}
        selfId={selfId}
        onChoose={choose}
        onClose={() => {
          picking.resolve(undefined)
          setPicking(null)
        }}
      />
    ) : null

  return { quickComplete, pickFor: (task: Task) => pickFor(task), sheet }
}
