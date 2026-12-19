import { useCallback } from 'react'
import { minutesOf } from '../lib/nextUp'
import { suggestFirstDue } from '../lib/planner'
import { useApp } from './AppState'

/** For the add form: the lightest first day for a new every-X-days task in
 *  the space it goes into, by what is already planned there. */
export function useFirstDueSuggester(): (intervalDays: number) => string {
  const { tasks, today, currentSpace, profile, isPaused } = useApp()
  const timezone = profile?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
  return useCallback(
    (intervalDays: number) => {
      const others = tasks.filter((task) => task.space_id === currentSpace?.id && !isPaused(task))
      return suggestFirstDue(intervalDays, others, today, timezone, minutesOf)
    },
    [tasks, today, currentSpace, timezone, isPaused],
  )
}
