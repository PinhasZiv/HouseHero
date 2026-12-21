import * as api from '../lib/api'
import type { Task } from '../lib/types'
import type { TaskDraft } from '../components/TaskForm'
import { draftToNewTask } from './useAddTask'
import { useApp } from './AppState'

/** Saving an edit to a task - shared by the Tasks screen and Today, so both
 *  keep a finished recurring task closed and notify a new assignee alike. */
export function useEditTask() {
  const { session, patchTask } = useApp()

  return async function saveEdit(existing: Task, draft: TaskDraft): Promise<Task> {
    const previousAssignee = existing.assigned_to
    // Converting an already-completed recurring task to one_time/time_limited
    // must not silently reopen it - those types have only a single
    // completion to give, and it already happened under the recurring
    // identity, even though completing it never touched is_done (a
    // recurring task's own completion just advances due_date instead).
    const wasRecurring = existing.task_type === 'recurring'
    const alreadyFinished = wasRecurring && draft.taskType !== 'recurring' && existing.occurrences_completed > 0
    const updated = await api.updateTask(existing.id, {
      // The task's own space, not the selected one: Today lists every space
      // together, and an edit there must not move the task between them.
      ...draftToNewTask(draft, existing.space_id),
      alreadyFinished,
    })
    patchTask(updated)
    // Only a genuinely new assignment to someone else notifies - not every
    // edit of an already-assigned task, and never for assigning it to
    // yourself.
    if (updated.assigned_to && updated.assigned_to !== previousAssignee && updated.assigned_to !== session?.user.id) {
      void api.notifyAssignment(updated.id)
    }
    return updated
  }
}
