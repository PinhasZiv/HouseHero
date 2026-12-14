import { useEffect, useState } from 'react'
import * as plantApi from '../../lib/plants/api'
import { summarizeWatering } from '../../lib/plants/history'
import type { Plant, PlantHistoryEntry } from '../../lib/plants/types'
import { describeInterval, formatDate, personLabel, relativeDay } from '../../lib/format'
import { useI18n } from '../../lib/i18n'
import { useDialog } from '../../lib/useDialog'
import { useApp } from '../../state/AppState'
import { useToast } from '../Toast'

/** How many of the loaded waterings the list shows - the rest only count
 *  towards the summary line above it. */
const LIST_LENGTH = 20

/**
 * Who watered this plant and when, including earlier days the card no longer
 * shows (moved from PlantShare). Undoing a watering removes its row here too.
 */
export function PlantHistory({ plant, onClose }: { plant: Plant; onClose: () => void }) {
  const { people, session, today } = useApp()
  const { t, language } = useI18n()
  const toast = useToast()
  const { titleId, dialogProps } = useDialog<HTMLDivElement>(onClose)
  const selfId = session?.user.id ?? null
  const [entries, setEntries] = useState<PlantHistoryEntry[] | null>(null)

  useEffect(() => {
    let cancelled = false
    plantApi
      .fetchPlantHistory(plant.id)
      .then((rows) => {
        if (!cancelled) setEntries(rows)
      })
      .catch((cause) => {
        toast.showError(cause)
        if (!cancelled) setEntries([])
      })
    return () => {
      cancelled = true
    }
  }, [plant.id, toast])

  const rhythm = entries ? summarizeWatering(entries, today) : null
  const rhythmLine = rhythm
    ? [
        rhythm.early && t.plants.history.rhythm.early(rhythm.early),
        rhythm.onTime && t.plants.history.rhythm.onTime(rhythm.onTime),
        rhythm.late && t.plants.history.rhythm.late(rhythm.late),
        rhythm.actualEvery !== null &&
          t.plants.history.rhythm.actual(describeInterval(rhythm.actualEvery, language)),
      ].filter(Boolean)
    : []

  return (
    <div className="sheet-backdrop" onClick={onClose} role="presentation">
      <div className="sheet" {...dialogProps} onClick={(event) => event.stopPropagation()}>
        <h2 id={titleId}>{t.plants.history.title(plant.name)}</h2>

        <dl className="plant-details">
          <dt>{t.plants.history.period}</dt>
          <dd>{describeInterval(plant.period_days, language)}</dd>
          <dt>{t.plants.history.next}</dt>
          <dd>
            {formatDate(plant.next_due_date, language)} · {relativeDay(plant.next_due_date, today, language)}
          </dd>
          {plant.notes && (
            <>
              <dt>{t.plants.history.notes}</dt>
              <dd className="plant-details-notes">{plant.notes}</dd>
            </>
          )}
        </dl>

        {entries === null ? (
          <p className="muted">{t.common.loading}</p>
        ) : entries.length === 0 ? (
          <p className="muted">{t.plants.history.empty}</p>
        ) : (
          <>
            {rhythmLine.length > 0 && (
              <p className="muted small history-summary">
                {t.plants.history.rhythm.prefix} {rhythmLine.join(' · ')}
              </p>
            )}
            <ul className="history-list">
              {entries.slice(0, LIST_LENGTH).map((entry) => {
                const who = personLabel(entry.user_id, people, selfId, language)
                const whoText =
                  who?.kind === 'other'
                    ? t.plants.plant.wateredBy(who.name ?? t.plants.plant.someoneElse)
                    : t.plants.plant.wateredByYou
                return (
                  <li key={entry.id} className="history-row">
                    <span className="history-date">{formatDate(entry.watered_on, language)}</span>
                    <span className="history-who">{whoText}</span>
                  </li>
                )
              })}
            </ul>
          </>
        )}

        <div className="sheet-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t.common.close}
          </button>
        </div>
      </div>
    </div>
  )
}
