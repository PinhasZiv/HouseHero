// Tasks taken in turns (0028_turns.sql). The server moves the turn when a task
// is done; this only says whose it is, and - for the weekly board - whose the
// next repeats will be. Mirrors next_in_turn() there.

import type { Strings } from './i18n/he'
import type { Profile, Task } from './types'

type Person = Pick<Profile, 'display_name' | 'email'>

/** The member after `after`, in the order given, back to the first after the
 *  last. `order` leaves out whoever is on vacation. */
export function nextInTurn(order: string[], after: string): string {
  if (order.length === 0) return after
  return order[(order.indexOf(after) + 1) % order.length]
}

/** Who a task falls to `turns` repeats from now, if each is done by the one
 *  whose turn it is. Only a task taken in turns ever changes hands. */
export function assigneeAfter(task: Pick<Task, 'assigned_to' | 'rotates'>, turns: number, order: string[]): string | null {
  if (!task.rotates || task.assigned_to === null) return task.assigned_to
  let current = task.assigned_to
  for (let i = 0; i < turns; i++) current = nextInTurn(order, current)
  return current
}

/** "Assigned to Dana" or "Dana's turn"; null when it is everyone's. */
export function assigneeLabel(
  task: Pick<Task, 'assigned_to' | 'rotates'>,
  people: ReadonlyMap<string, Person>,
  selfId: string | null,
  t: Strings,
): string | null {
  if (!task.assigned_to) return null
  if (task.assigned_to === selfId) return task.rotates ? t.task.turnYours : t.task.assignedToYou
  const person = people.get(task.assigned_to)
  const name = person?.display_name || person?.email || t.task.someoneElse
  return task.rotates ? t.task.turnOf(name) : t.task.assignedTo(name)
}
