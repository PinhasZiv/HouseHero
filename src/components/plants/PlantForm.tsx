import { useEffect, useState } from 'react'
import { addDays } from '../../lib/plants/due'
import type { Plant } from '../../lib/plants/types'
import { errorMessage } from '../../lib/errors'
import { formatDate } from '../../lib/format'
import { useI18n } from '../../lib/i18n'
import { useDialog } from '../../lib/useDialog'
import { ConfirmSheet } from '../ConfirmSheet'

export interface PlantDraft {
  name: string
  periodDays: number
  firstDueDate: string
  notes: string
}

interface PlantFormProps {
  today: string
  existing?: Plant
  onCancel: () => void
  onSave: (draft: PlantDraft) => Promise<void>
  onDelete?: () => Promise<void>
}

/** Add or edit a plant: name, how often, the next watering and notes (moved from PlantShare). */
export function PlantForm({ today, existing, onCancel, onSave, onDelete }: PlantFormProps) {
  const { t, language } = useI18n()
  const { titleId, dialogProps } = useDialog<HTMLFormElement>(onCancel)

  const presets = [
    { days: 1, label: t.plants.form.presets.daily },
    { days: 3, label: t.plants.form.presets.threeDays },
    { days: 7, label: t.plants.form.presets.weekly },
    { days: 14, label: t.plants.form.presets.twoWeeks },
    { days: 30, label: t.plants.form.presets.monthly },
  ]

  const [name, setName] = useState(existing?.name ?? '')
  const [periodDays, setPeriodDays] = useState(existing?.period_days ?? 7)
  // A new plant defaults to "water it tonight" - almost always what is meant.
  const [firstDueDate, setFirstDueDate] = useState(existing?.next_due_date ?? today)
  const [notes, setNotes] = useState(existing?.notes ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmingDelete, setConfirmingDelete] = useState(false)

  useEffect(() => {
    document.getElementById('plant-name')?.focus()
  }, [])

  async function save(event: React.FormEvent) {
    event.preventDefault()
    if (!name.trim()) {
      setError(t.plants.form.errorNoName)
      return
    }
    if (!Number.isInteger(periodDays) || periodDays < 1 || periodDays > 365) {
      setError(t.plants.form.errorPeriod)
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onSave({ name, periodDays, firstDueDate, notes })
    } catch (cause) {
      setError(errorMessage(cause))
      setBusy(false)
    }
  }

  const title = existing ? t.plants.form.titleEdit : t.plants.form.titleNew

  return (
    <>
      <div className="sheet-backdrop" onClick={onCancel} role="presentation">
        {/* noValidate: the form explains its own limits in the app's language,
            rather than the browser's bubble. */}
        <form className="sheet" noValidate {...dialogProps} onClick={(event) => event.stopPropagation()} onSubmit={save}>
          <h2 id={titleId}>{title}</h2>

          <label className="field">
            <span>{t.plants.form.name}</span>
            <input
              id="plant-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={t.plants.form.namePlaceholder}
              maxLength={80}
              autoComplete="off"
            />
          </label>

          <fieldset className="field">
            <legend>{t.plants.form.waterEvery}</legend>
            <div className="preset-row">
              {presets.map((preset) => (
                <button
                  key={preset.days}
                  type="button"
                  className={`preset ${periodDays === preset.days ? 'preset-active' : ''}`}
                  onClick={() => setPeriodDays(preset.days)}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <div className="inline-field">
              <input
                type="number"
                min={1}
                max={365}
                value={periodDays}
                onChange={(event) => setPeriodDays(Number(event.target.value))}
                aria-label={t.plants.form.daysAria}
              />
              <span>{t.plants.form.daysUnit}</span>
            </div>
          </fieldset>

          <label className="field">
            <span>{existing ? t.plants.form.nextWatering : t.plants.form.firstWatering}</span>
            <input
              type="date"
              value={firstDueDate}
              min={addDays(today, -365)}
              onChange={(event) => setFirstDueDate(event.target.value || today)}
            />
            <small>{formatDate(firstDueDate, language)}</small>
          </label>

          <label className="field">
            <span>{t.plants.form.notes}</span>
            <textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder={t.plants.form.notesPlaceholder}
              maxLength={2000}
              rows={4}
            />
          </label>

          {error && <p className="error-text">{error}</p>}

          <div className="sheet-actions">
            <button type="button" className="btn btn-ghost" onClick={onCancel}>
              {t.common.cancel}
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? t.common.saving : existing ? t.common.save : t.plants.form.add}
            </button>
          </div>

          {onDelete && (
            <button type="button" className="btn btn-danger-text" onClick={() => setConfirmingDelete(true)}>
              {t.plants.form.delete}
            </button>
          )}
        </form>
      </div>

      {onDelete && confirmingDelete && (
        <ConfirmSheet
          title={t.plants.form.delete}
          message={t.plants.form.confirmDelete(existing?.name ?? '')}
          confirmLabel={t.plants.form.delete}
          onConfirm={onDelete}
          onCancel={() => setConfirmingDelete(false)}
        />
      )}
    </>
  )
}
