import { addDays } from './taskDue'

/** A task with no time estimate counts as this many minutes. */
export const DEFAULT_MINUTES = 15

export interface BalanceCompletion {
  task_id: string
  user_id: string
  completed_on: string
  completion_group: string | null
}

/** Sunday of the week `today` falls in - the same week the weekly summary
 *  closes on Saturday evening. */
export function weekStartOf(today: string): string {
  const [y, m, d] = today.split('-').map(Number)
  return addDays(today, -new Date(Date.UTC(y, m - 1, d)).getUTCDay())
}

/**
 * Minutes of housework each person did from `from` to `to` (inclusive), from
 * the completions logged. A completion credited to several people is one
 * piece of work, split between them; a skip is no work and isn't counted.
 */
export function weeklyMinutesByPerson(
  completions: BalanceCompletion[],
  durationOf: (taskId: string) => number | null | undefined,
  from: string,
  to: string,
): { total: number; byPerson: Map<string, number> } {
  const inRange = completions.filter((row) => row.completed_on >= from && row.completed_on <= to)
  const groupSize = new Map<string, number>()
  for (const row of inRange) {
    if (row.completion_group) groupSize.set(row.completion_group, (groupSize.get(row.completion_group) ?? 0) + 1)
  }
  const byPerson = new Map<string, number>()
  let total = 0
  for (const row of inRange) {
    const minutes = durationOf(row.task_id) ?? DEFAULT_MINUTES
    const share = row.completion_group ? minutes / (groupSize.get(row.completion_group) ?? 1) : minutes
    byPerson.set(row.user_id, (byPerson.get(row.user_id) ?? 0) + share)
    total += share
  }
  for (const [id, minutes] of byPerson) byPerson.set(id, Math.round(minutes))
  return { total: Math.round(total), byPerson }
}
