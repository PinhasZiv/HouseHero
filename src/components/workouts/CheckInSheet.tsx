import { useState, type FormEvent } from 'react'
import { errorMessage } from '../../lib/errors'
import { useI18n } from '../../lib/i18n'
import { useDialog } from '../../lib/useDialog'

export interface CheckInAnswers {
  pain: number
  newSwelling: boolean
  gaveWay: boolean
  note: string
}

interface CheckInSheetProps {
  onSave: (answers: CheckInAnswers) => Promise<void>
  onCancel: () => void
}

/**
 * The knee check after a session: pain, new swelling, giving way. The plan's
 * stop rule reads these (assessCheckIn), so they are asked every time, and
 * each answer starts at "fine" rather than unset.
 */
export function CheckInSheet({ onSave, onCancel }: CheckInSheetProps) {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)
  const { titleId, dialogProps } = useDialog<HTMLDivElement>(() => {
    if (!busy) onCancel()
  })
  const [pain, setPain] = useState(0)
  const [newSwelling, setNewSwelling] = useState(false)
  const [gaveWay, setGaveWay] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await onSave({ pain, newSwelling, gaveWay, note: note.trim() })
    } catch (cause) {
      setError(errorMessage(cause))
      setBusy(false)
    }
  }

  return (
    <div className="sheet-backdrop" onClick={busy ? undefined : onCancel} role="presentation">
      <div className="sheet" {...dialogProps} onClick={(event) => event.stopPropagation()}>
        <form className="sheet-form" onSubmit={(event) => void submit(event)}>
          <h2 id={titleId}>{t.workouts.checkIn.title}</h2>

          <label className="field">
            <span>{t.workouts.checkIn.pain}</span>
            <input
              type="range"
              min={0}
              max={10}
              step={1}
              value={pain}
              onChange={(event) => setPain(Number(event.target.value))}
              aria-valuetext={t.workouts.checkIn.painValue(pain)}
            />
            <output className="pain-value" aria-hidden="true">
              {t.workouts.checkIn.painValue(pain)}
            </output>
          </label>

          <button
            type="button"
            className={newSwelling ? 'toggle-row toggle-row-on' : 'toggle-row'}
            aria-pressed={newSwelling}
            onClick={() => setNewSwelling((on) => !on)}
          >
            <span className="toggle-row-box" aria-hidden="true" />
            <span>{t.workouts.checkIn.swelling}</span>
          </button>

          <button
            type="button"
            className={gaveWay ? 'toggle-row toggle-row-on' : 'toggle-row'}
            aria-pressed={gaveWay}
            onClick={() => setGaveWay((on) => !on)}
          >
            <span className="toggle-row-box" aria-hidden="true" />
            <span>{t.workouts.checkIn.gaveWay}</span>
          </button>

          <label className="field">
            <span>{t.workouts.checkIn.note}</span>
            <textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} />
          </label>

          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}

          <div className="sheet-actions">
            <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>
              {t.common.cancel}
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? t.common.working : t.workouts.checkIn.save}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
