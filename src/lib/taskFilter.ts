// Search and room filter for the task list.

import type { Room } from './rooms'

export interface TaskFilter {
  query: string
  room: Room | null
}

export const NO_FILTER: TaskFilter = { query: '', room: null }

/** Whether any filter is narrowing the list at all. */
export function isFiltering(filter: TaskFilter): boolean {
  return filter.query.trim() !== '' || filter.room !== null
}

/** Matches the name or the description, ignoring case and Hebrew vowel marks;
 *  a room filter keeps only tasks in that room. */
export function matchesFilter(
  task: { title: string; description: string | null; room?: Room | null },
  filter: TaskFilter,
): boolean {
  if (filter.room && task.room !== filter.room) return false
  const query = normalize(filter.query)
  if (!query) return true
  return normalize(task.title).includes(query) || normalize(task.description ?? '').includes(query)
}

function normalize(text: string): string {
  // U+0591-U+05C7: Hebrew cantillation and vowel points.
  return text.replace(/[\u0591-\u05C7]/g, '').toLowerCase().trim()
}

/** The search box appears once a list is long enough to need it. */
export const SEARCH_FROM_TASKS = 6
