import { useState } from 'react'
import { errorMessage } from '../lib/errors'
import { useI18n } from '../lib/i18n'
import { useDialog } from '../lib/useDialog'
import { ROOMS, isRoom, type Room } from '../lib/rooms'
import { guessedRooms, roomChanges } from '../lib/roomOrganize'
import type { Task } from '../lib/types'

interface OrganizeRoomsSheetProps {
  /** The open tasks that have no room yet. */
  tasks: Task[]
  /** Saves one room; called once for each task whose room changes. */
  onSaveRoom: (taskId: string, room: Room) => Promise<void>
  onDone: (saved: number) => void
  onCancel: () => void
}

/** Every task without a room, each with a guess from its name already
 *  picked. Nothing is saved until the person presses save, and a task left
 *  on "no room" stays as it was. */
export function OrganizeRoomsSheet({ tasks, onSaveRoom, onDone, onCancel }: OrganizeRoomsSheetProps) {
  const { t } = useI18n()
  const [choices, setChoices] = useState<Record<string, Room | null>>(() => guessedRooms(tasks))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { titleId, dialogProps } = useDialog<HTMLDivElement>(() => {
    if (!busy) onCancel()
  })

  const changes = roomChanges(tasks, choices)

  async function save() {
    setBusy(true)
    setError(null)
    let saved = 0
    try {
      for (const change of changes) {
        await onSaveRoom(change.id, change.room)
        saved += 1
      }
      onDone(saved)
    } catch (cause) {
      // What was saved stays saved; the message says the rest did not.
      setError(errorMessage(cause))
      setBusy(false)
    }
  }

  return (
    <div className="sheet-backdrop" onClick={busy ? undefined : onCancel} role="presentation">
      <div className="sheet" {...dialogProps} onClick={(event) => event.stopPropagation()}>
        <h2 id={titleId}>{t.organizeRooms.title}</h2>
        <p className="screen-subtitle">{t.organizeRooms.body}</p>

        <ul className="organize-list">
          {tasks.map((task) => (
            <li key={task.id} className="organize-row">
              <label className="field">
                <span>{task.title}</span>
                <select
                  value={choices[task.id] ?? ''}
                  aria-label={t.organizeRooms.roomFor(task.title)}
                  onChange={(event) => {
                    const value = event.target.value
                    setChoices({ ...choices, [task.id]: isRoom(value) ? value : null })
                  }}
                >
                  <option value="">{t.organizeRooms.noRoom}</option>
                  {ROOMS.map((id) => (
                    <option key={id} value={id}>
                      {t.rooms[id]}
                    </option>
                  ))}
                </select>
              </label>
            </li>
          ))}
        </ul>

        {error && <p className="error-text">{error}</p>}

        <div className="sheet-actions">
          <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>
            {t.common.cancel}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void save()}
            disabled={busy || changes.length === 0}
          >
            {busy ? t.common.saving : t.organizeRooms.save(changes.length)}
          </button>
        </div>
      </div>
    </div>
  )
}
