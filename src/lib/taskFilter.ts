// Search for the task list.

export interface TaskFilter {
  query: string
}

export const NO_FILTER: TaskFilter = { query: '' }

/** Whether the search is narrowing the list at all. */
export function isFiltering(filter: TaskFilter): boolean {
  return filter.query.trim() !== ''
}

/** Matches the name or the description, ignoring case and Hebrew vowel marks. */
export function matchesFilter(task: { title: string; description: string | null }, filter: TaskFilter): boolean {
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
