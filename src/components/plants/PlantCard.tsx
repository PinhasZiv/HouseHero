import { useState } from 'react'
import { classify, daysBetween } from '../../lib/plants/due'
import type { Plant } from '../../lib/plants/types'
import { waterLevel } from '../../lib/plants/waterLevel'
import { formatSnoozeUntil, personLabel, relativeDay, type PersonLabel } from '../../lib/format'
import { useI18n, type Language } from '../../lib/i18n'
import { CheckIcon, ClockIcon, DropIcon, PencilIcon, UndoIcon } from '../Icons'

interface PlantCardProps {
  plant: Plant
  today: string
  spaceName?: string
  /** Leaves out the "tonight" badge - for a list whose own heading already
   *  says every card in it is due. */
  hideDueBadge?: boolean
  wateredBy?: PersonLabel
  onWater?: () => Promise<void>
  /** Offered only to whoever watered it; the server enforces the same rule. */
  onUnwater?: () => Promise<void>
  /** Tapping the card's body opens its watering history. */
  onOpen?: () => void
  /** A separate small edit button - only on the all-plants list. */
  onEdit?: () => void
  /** ISO instant this person's own snooze on this plant runs out. */
  snoozedUntil?: string
  onSnooze?: () => void
  onCancelSnooze?: () => Promise<void>
  /** "Checked, the soil is still moist" - offered on a plant due or late. */
  onStillMoist?: () => Promise<void>
}

/**
 * One plant, in whichever of its four states (moved from PlantShare). A late
 * plant is hard to miss, and one watered tonight looks closed.
 */
export function PlantCard({
  plant,
  today,
  spaceName,
  hideDueBadge = false,
  wateredBy,
  onWater,
  onUnwater,
  onOpen,
  onEdit,
  snoozedUntil,
  onSnooze,
  onCancelSnooze,
  onStillMoist,
}: PlantCardProps) {
  const { t, language } = useI18n()
  const [busy, setBusy] = useState(false)
  const info = classify(plant, today)
  const level = Math.round(waterLevel(plant, today) * 100)

  async function run(action?: () => Promise<void>) {
    if (!action || busy) return
    setBusy(true)
    try {
      await action()
    } finally {
      setBusy(false)
    }
  }

  const isChecked = info.status === 'watered_today'
  const canCheck = !isChecked && Boolean(onWater)
  const canUncheck = isChecked && Boolean(onUnwater)

  function toggle() {
    if (canCheck) return void run(onWater)
    if (canUncheck) return void run(onUnwater)
  }

  return (
    <article className={`plant-card plant-${info.status}`}>
      {(onWater || onUnwater) && (
        <button
          type="button"
          className={`plant-checkbox ${isChecked ? 'plant-checkbox-checked' : ''}`}
          onClick={toggle}
          disabled={busy || (!canCheck && !canUncheck)}
          aria-pressed={isChecked}
          aria-label={isChecked ? t.plants.plant.unwaterAria(plant.name) : t.plants.plant.waterAria(plant.name)}
        >
          <span className="plant-checkbox-circle">{isChecked && <CheckIcon size={15} />}</span>
        </button>
      )}

      <button type="button" className="plant-main" onClick={onOpen} disabled={!onOpen}>
        <div className="plant-headline">
          <h3 className="plant-name">{plant.name}</h3>
          {info.status === 'late' && <span className="badge badge-late">{t.plants.plant.badgeLate(info.daysLate)}</span>}
          {info.status === 'due' && !hideDueBadge && <span className="badge badge-due">{t.plants.plant.badgeDue}</span>}
        </div>

        <div
          className={`water-meter ${level <= 25 ? 'water-meter-low' : ''}`}
          role="meter"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={level}
          aria-label={t.plants.plant.waterLevelAria(plant.name, level)}
        >
          <div className="water-meter-fill" style={{ width: `${level}%` }} />
        </div>

        <p className="plant-meta">
          {spaceName && <span className="chip">{spaceName}</span>}
          {snoozedUntil ? (
            <span>{t.plants.plant.snoozedUntil(formatSnoozeUntil(snoozedUntil, today, language))}</span>
          ) : info.status === 'watered_today' ? (
            <span>
              {!wateredBy || wateredBy.kind === 'you'
                ? t.plants.plant.wateredByYou
                : t.plants.plant.wateredBy(
                    (wateredBy.kind === 'other' ? wateredBy.name : null) ?? t.plants.plant.someoneElse,
                  )}
              {' · '}
              {t.plants.plant.nextIn(relativeDay(plant.next_due_date, today, language))}
            </span>
          ) : info.status === 'upcoming' ? (
            <span className="plant-countdown">{t.plants.plant.countdown(daysBetween(today, plant.next_due_date))}</span>
          ) : null}
        </p>
      </button>

      {onStillMoist && (info.status === 'due' || info.status === 'late') && !snoozedUntil && (
        <button
          type="button"
          className="water-button water-button-muted"
          onClick={() => void run(onStillMoist)}
          disabled={busy}
          aria-label={t.plants.plant.stillMoistAria(plant.name)}
        >
          <DropIcon size={20} />
          <span>{t.plants.plant.stillMoist}</span>
        </button>
      )}

      {onSnooze && (
        <button
          type="button"
          className="water-button water-button-muted"
          onClick={onSnooze}
          disabled={busy}
          aria-label={t.plants.plant.snoozeAria(plant.name)}
        >
          <ClockIcon size={20} />
          <span>{t.plants.plant.snooze}</span>
        </button>
      )}

      {onCancelSnooze && (
        <button
          type="button"
          className="water-button water-button-muted"
          onClick={() => void run(onCancelSnooze)}
          disabled={busy}
          aria-label={t.plants.plant.cancelSnoozeAria(plant.name)}
        >
          <UndoIcon size={20} />
          <span>{busy ? '...' : t.plants.plant.cancelSnooze}</span>
        </button>
      )}

      {onEdit && (
        <button type="button" className="icon-button" onClick={onEdit} aria-label={t.plants.plant.editAria(plant.name)}>
          <PencilIcon size={17} />
        </button>
      )}
    </article>
  )
}

export function wateredByLabel(
  plant: Plant,
  people: Map<string, { display_name: string | null; email: string | null }>,
  selfId: string | null,
  language: Language,
): PersonLabel {
  return personLabel(plant.last_watered_by, people, selfId, language)
}
