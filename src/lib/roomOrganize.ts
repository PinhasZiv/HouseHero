// "Organize by room": give the tasks that have no room one in a single pass,
// and group the task list by room.

import { ROOMS, guessRoom, type Room } from './rooms'

interface RoomTask {
  id: string
  title: string
  room?: Room | null
  is_done: boolean
}

/** Open tasks with no room yet, in name order. */
export function tasksWithoutRoom<T extends RoomTask>(tasks: T[]): T[] {
  return tasks
    .filter((task) => !task.is_done && !task.room)
    .sort((a, b) => a.title.localeCompare(b.title))
}

/** A guess for each task, from its name - shown pre-selected, saved only
 *  when the person presses save. */
export function guessedRooms(tasks: RoomTask[]): Record<string, Room | null> {
  return Object.fromEntries(tasks.map((task) => [task.id, guessRoom(task.title)]))
}

/** Only the tasks whose room would actually change. A task left on "no
 *  room" stays untouched. */
export function roomChanges(tasks: RoomTask[], choices: Record<string, Room | null>): { id: string; room: Room }[] {
  const changes: { id: string; room: Room }[] = []
  for (const task of tasks) {
    const choice = choices[task.id]
    if (choice && choice !== (task.room ?? null)) changes.push({ id: task.id, room: choice })
  }
  return changes
}

/** Groups in the fixed room order, then the tasks with no room. Order
 *  inside a group is kept as given. */
export function groupByRoom<T extends { room?: Room | null }>(tasks: T[]): { room: Room | null; tasks: T[] }[] {
  const groups: { room: Room | null; tasks: T[] }[] = []
  for (const room of [...ROOMS, null] as (Room | null)[]) {
    const inRoom = tasks.filter((task) => (task.room ?? null) === room)
    if (inRoom.length > 0) groups.push({ room, tasks: inRoom })
  }
  return groups
}
