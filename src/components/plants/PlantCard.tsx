import { useState } from 'react'
import { classify, daysBetween } from '../../lib/plants/due'
import type { Plant } from '../../lib/plants/types'
import { waterLevel } from '../../lib/plants/waterLevel'
import { formatSnoozeUntil, personLabel, relativeDay, type PersonLabel } from '../../lib/format'
import { useI18n, type Language } from '../../lib/i18n'
import { CheckIcon, ClockIcon, DotsIcon, DropIcon, PencilIcon, UndoIcon } from '../Icons'
import { CardActionsSheet } from '../CardActionsSheet'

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
  const [menuOpen, setMenuOpen] = useState(false)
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

  // The same rule as a task card: "resume" stays on the card, and the other
  // occasional actions sit on it only when there is just one of them -
  // otherwise they go behind one "more" button, so the name keeps its room.
  type PlantAction = { id: string; aria: string; label: string; icon: JSX.Element; run: () => void | Promise<void> }
  const pinned: PlantAction[] = []
  const occasional: PlantAction[] = []
  if (onCancelSnooze) {
    pinned.push({ id: 'resume', aria: t.plants.plant.cancelSnoozeAria(plant.name), label: t.plants.plant.cancelSnooze, icon: <UndoIcon size={18} />, run: () => run(onCancelSnooze) })
  }
  if (onStillMoist && (info.status === 'due' || info.status === 'late') && !snoozedUntil) {
    occasional.push({ id: 'moist', aria: t.plants.plant.stillMoistAria(plant.name), label: t.plants.plant.stillMoist, icon: <DropIcon size={18} />, run: () => run(onStillMoist) })
  }
  if (onSnooze) {
    occasional.push({ id: 'snooze', aria: t.plants.plant.snoozeAria(plant.name), label: t.plants.plant.snooze, icon: <ClockIcon size={18} />, run: onSnooze })
  }
  if (onEdit) {
    occasional.push({ id: 'edit', aria: t.plants.plant.editAria(plant.name), label: t.task.actionEdit, icon: <PencilIcon size={17} />, run: onEdit })
  }
  const inline = occasional.length <= 1 ? [...pinned, ...occasional] : pinned
  const menu = occasional.length <= 1 ? [] : occasional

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

      {inline.map((action) => (
        <button
          key={action.id}
          type="button"
          className="icon-button card-action"
          onClick={() => void action.run()}
          disabled={busy && action.id !== 'edit'}
          aria-label={action.aria}
        >
          {action.icon}
          <span className="card-action-label" aria-hidden="true">{action.label}</span>
        </button>
      ))}

      {menu.length > 0 && (
        <button
          type="button"
          className="icon-button card-action"
          onClick={() => setMenuOpen(true)}
          disabled={busy}
          aria-label={t.task.moreActionsAria(plant.name)}
          aria-haspopup="dialog"
        >
          <DotsIcon size={18} />
          <span className="card-action-label" aria-hidden="true">{t.task.actionMore}</span>
        </button>
      )}

      {menuOpen && <CardActionsSheet title={plant.name} items={menu} onClose={() => setMenuOpen(false)} />}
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
