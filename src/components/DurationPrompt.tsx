import { useState } from 'react'
import * as api from '../lib/api'
import { DURATION_PRESETS } from '../lib/duration'
import { useI18n } from '../lib/i18n'
import type { Task } from '../lib/types'
import { useDialog } from '../lib/useDialog'
import { useApp } from '../state/AppState'
import { useToast } from './Toast'

/**
 * "11 tasks have no time estimate - Fill in". Shown where the estimates are
 * used, and gone once every open task has one: opening each task's form just
 * to pick a duration is what kept them empty.
 */
export function DurationPrompt() {
  const { tasks } = useApp()
  const { t } = useI18n()
  // The list as it was on opening, so a row does not vanish under the finger
  // the moment it is answered.
  const [listed, setListed] = useState<Task[] | null>(null)
  const missing = tasks.filter((task) => !task.is_done && task.duration_minutes == null)

  return (
    <>
      {missing.length > 0 && (
        <p className="duration-prompt">
          <span>{t.durations.prompt(missing.length)}</span>
          <button type="button" className="link-button" onClick={() => setListed(missing)}>
            {t.durations.action}
          </button>
        </p>
      )}
      {listed && <DurationSheet listed={listed} onClose={() => setListed(null)} />}
    </>
  )
}

/** Every task without an estimate, one tap each; saved as it is tapped. */
function DurationSheet({ listed, onClose }: { listed: Task[]; onClose: () => void }) {
  const { tasks, patchTask } = useApp()
  const { t } = useI18n()
  const toast = useToast()
  const { titleId, dialogProps } = useDialog<HTMLDivElement>(onClose)
  const [saving, setSaving] = useState<string | null>(null)
  const minutesNow = (id: string) => tasks.find((task) => task.id === id)?.duration_minutes ?? null
  const filled = listed.filter((task) => minutesNow(task.id) !== null).length

  async function pick(task: Task, minutes: number) {
    if (saving) return
    setSaving(task.id)
    try {
      // Tapping the chosen one again takes it back, as in the task form.
      patchTask(await api.updateTaskDuration(task.id, minutesNow(task.id) === minutes ? null : minutes))
    } catch (cause) {
      toast.showError(cause)
    } finally {
      setSaving(null)
    }
  }

  return (
    <div className="sheet-backdrop" onClick={onClose} role="presentation">
      <div className="sheet" {...dialogProps} onClick={(event) => event.stopPropagation()}>
        <h2 id={titleId}>{t.durations.title}</h2>
        <p className="screen-subtitle">{t.durations.body}</p>
        <ul className="duration-list">
          {listed.map((task) => (
            <li key={task.id}>
              <span className="duration-name">{task.title}</span>
              <div className="segmented" role="group" aria-label={task.title}>
                {DURATION_PRESETS.map((minutes) => {
                  const active = minutesNow(task.id) === minutes
                  return (
                    <button
                      key={minutes}
                      type="button"
                      aria-pressed={active}
                      aria-label={t.durations.optionAria(task.title, t.taskForm.durationOption(minutes))}
                      className={active ? 'segment segment-active' : 'segment'}
                      onClick={() => void pick(task, minutes)}
                    >
                      {t.taskForm.durationOption(minutes)}
                    </button>
                  )
                })}
              </div>
            </li>
          ))}
        </ul>
        <div className="sheet-actions">
          <span className="muted duration-progress" role="status">
            {t.durations.progress(filled, listed.length)}
          </span>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            {t.durations.done}
          </button>
        </div>
      </div>
    </div>
  )
}
