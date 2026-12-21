import * as api from '../lib/api'
import { addDays } from '../lib/taskDue'
import { useI18n } from '../lib/i18n'
import { useToast } from '../components/Toast'
import { useApp } from './AppState'
import type { Task } from '../lib/types'

/** A task late for days, moved to tomorrow from its card - shared by Today
 *  and Tasks. Only this occurrence moves; the rhythm carries on from when it
 *  gets done. */
export function usePostpone() {
  const { today, patchTask } = useApp()
  const { t } = useI18n()
  const toast = useToast()

  return async function postpone(task: Task): Promise<void> {
    try {
      patchTask(await api.rescheduleOccurrence(task.id, addDays(today, 1), today))
      toast.show(t.task.movedToTomorrow(task.title))
    } catch (cause) {
      toast.showError(cause)
    }
  }
}
