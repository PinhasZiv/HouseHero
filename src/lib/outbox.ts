// What was done on this phone and has not reached the server yet.
//
// Kept in localStorage, so closing the app with no signal loses nothing. The
// screens draw the server's data with these on top (applyPending
// below), so an entry shows as done from the moment it is added and taking it
// back is just removing it. Sending is state/OutboxSync.tsx.

import { planCompletion } from './taskDue'
import type { Task } from './types'

export interface CompleteOp {
  id: string
  /** Whose it is: another account on this phone never sends it. */
  userId: string
  /** When it was done, by this phone's clock. */
  at: string
  taskId: string
  title: string
  completedOn: string
  completedAt: string
  userIds: string[]
}
const KEY = 'househero.outbox'

let memory: CompleteOp[] = read()
let stalled = false
const listeners = new Set<() => void>()
const sentListeners = new Set<(op: CompleteOp) => void>()

function read(): CompleteOp[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(saved) ? (saved as CompleteOp[]) : []
  } catch {
    return []
  }
}

function write(next: CompleteOp[]) {
  memory = next
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // Storage blocked or full: it still goes out if the app stays open.
  }
  listeners.forEach((listener) => listener())
}

if (typeof window !== 'undefined') {
  // Another tab added or sent something.
  window.addEventListener('storage', (event) => {
    if (event.key !== KEY) return
    memory = read()
    listeners.forEach((listener) => listener())
  })
}

export const outbox = {
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  },
  list: () => memory,
  /** Something could not be sent on the last try. */
  isStalled: () => stalled,
  setStalled(next: boolean) {
    if (stalled === next) return
    stalled = next
    listeners.forEach((listener) => listener())
  },
  add(op: CompleteOp) {
    write([...memory, op])
  },
  remove(id: string) {
    write(memory.filter((op) => op.id !== id))
  },
  /** Told right before a sent entry leaves the queue, so the screen's own
   *  copy of the data can take it over without a flicker. */
  onSent(listener: (op: CompleteOp) => void) {
    sentListeners.add(listener)
    return () => void sentListeners.delete(listener)
  },
  sent(op: CompleteOp) {
    sentListeners.forEach((listener) => listener(op))
    outbox.remove(op.id)
  },
}

export function newId(): string {
  return crypto.randomUUID()
}

/** The request never got an answer, as opposed to being turned down. */
export function isNetworkError(cause: unknown): boolean {
  if (typeof cause !== 'object' || cause === null) return false
  const { message, name } = cause as { message?: unknown; name?: unknown }
  // Chrome, Safari and Firefox each say it their own way.
  return (
    name === 'AuthRetryableFetchError' ||
    (typeof message === 'string' && /failed to fetch|load failed|networkerror|network request failed/i.test(message))
  )
}

export type SendFailure = 'later' | 'already' | 'rejected'

/** Whether to keep a failed entry. Anything not clearly the database's own
 *  "no" is worth another try: dropping it would lose what someone did. */
export function sendFailure(cause: unknown): SendFailure {
  const { code, message } = (cause ?? {}) as { code?: unknown; message?: unknown }
  const text = typeof message === 'string' ? message : ''
  if (/already_completed|already_done/.test(text)) return 'already'
  if (typeof code !== 'string') return 'later'
  // 42501 is also what a request with an expired sign-in gets; only these
  // two mean the person is really not allowed.
  if (code === '42501') return /not_a_member|row-level security/.test(text) ? 'rejected' : 'later'
  return /^(P0|22|23)/.test(code) ? 'rejected' : 'later'
}

/** A task as it is once a waiting completion counts. */
export function applyCompletion(task: Task, op: CompleteOp): Task {
  // The server already has it (or something newer): nothing to add.
  if (task.is_done || (task.last_completed_date !== null && task.last_completed_date >= op.completedOn)) return task
  const outcome = planCompletion(task, op.completedOn)
  return {
    ...task,
    due_date: outcome.nextDueDate ?? task.due_date,
    last_completed_date: op.completedOn,
    last_completed_at: op.completedAt,
    last_completed_by: op.userIds,
    last_completed_actor: op.userId,
    occurrences_completed: outcome.occurrencesCompleted,
    is_done: outcome.finished,
  }
}

export function applyPending(tasks: Task[], ops: CompleteOp[]): Task[] {
  if (ops.length === 0) return tasks
  return tasks.map((task) => ops.filter((op) => op.taskId === task.id).reduce(applyCompletion, task))
}
