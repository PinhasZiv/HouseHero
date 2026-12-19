import { useEffect, useMemo, useState } from 'react'
import { classify } from '../../lib/plants/due'
import type { Plant } from '../../lib/plants/types'
import { formatDate } from '../../lib/format'
import { useI18n, type Language, type Strings } from '../../lib/i18n'
import { readParam, stripParam } from '../../lib/urlParams'
import { useApp } from '../../state/AppState'
import { usePlants } from '../../state/plants/PlantState'
import { usePlantSnooze } from '../../state/plants/usePlantSnooze'
import { usePlantStreak } from '../../state/plants/usePlantStreak'
import { usePlantWatering } from '../../state/plants/usePlantWatering'
import { SnoozeSheet } from '../SnoozeSheet'
import { PlantCard, wateredByLabel } from './PlantCard'
import { PlantHistory } from './PlantHistory'
import { PlantProgress } from './PlantProgress'
import { HappyPlant } from '../Illustrations'

/** How often to re-check whether a snooze has run out while the screen is open. */
const SNOOZE_TICK_MS = 30_000

/**
 * What needs water tonight, across every home the person belongs to - the
 * screen the evening reminder opens (moved from PlantShare's Tonight). Not
 * limited to one home on purpose: the reminder counts them all together.
 */
export function PlantsTonight({ onManagePlants }: { onManagePlants: () => void }) {
  const { spaces, people, today, session } = useApp()
  const { plants, snoozes } = usePlants()
  const { t, language } = useI18n()
  const { water, unwater, stillMoist } = usePlantWatering()
  const { snooze, cancelSnooze } = usePlantSnooze()
  const pastStreak = usePlantStreak()
  const selfId = session?.user.id ?? null

  const [sheetTargets, setSheetTargets] = useState<Plant[] | null>(null)
  const [viewingHistory, setViewingHistory] = useState<Plant | null>(null)

  // A snoozed plant comes back on its own the moment its snooze runs out.
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const interval = window.setInterval(() => setTick((n) => n + 1), SNOOZE_TICK_MS)
    return () => window.clearInterval(interval)
  }, [])

  const groups = useMemo(() => {
    const late: Plant[] = []
    const due: Plant[] = []
    const done: Plant[] = []
    const snoozed: { plant: Plant; until: string }[] = []
    for (const plant of plants) {
      const { status } = classify(plant, today)
      const until = snoozes.get(plant.id)
      const stillSnoozed = (status === 'late' || status === 'due') && until && new Date(until) > new Date()
      if (stillSnoozed) snoozed.push({ plant, until: until as string })
      else if (status === 'late') late.push(plant)
      else if (status === 'due') due.push(plant)
      else if (status === 'watered_today') done.push(plant)
    }
    late.sort((a, b) => classify(b, today).daysLate - classify(a, today).daysLate)
    snoozed.sort((a, b) => a.until.localeCompare(b.until))
    return { late, due, done, snoozed }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plants, today, snoozes, tick])

  // The notification's Snooze action opens ?tab=plants&snooze=1: it can cover
  // several plants, so the picker opens on everything waiting right now.
  useEffect(() => {
    if (readParam('snooze') !== '1') return
    stripParam('snooze')
    const targets = [...groups.late, ...groups.due]
    if (targets.length > 0) setSheetTargets(targets)
    // Mount-only: re-running would reopen the sheet after it was closed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const spaceNames = useMemo(() => new Map(spaces.map((space) => [space.id, space.name])), [spaces])
  const showSpaceNames = spaces.length > 1

  const remaining = groups.late.length + groups.due.length
  const wateredTonight = groups.done.length
  const totalTonight = wateredTonight + remaining + groups.snoozed.length
  const streak =
    pastStreak === null ? null : pastStreak + (totalTonight > 0 && wateredTonight === totalTonight ? 1 : 0)

  if (plants.length === 0) {
    return (
      <div className="empty-state">
        <HappyPlant />
        <h2>{t.plants.tonight.emptyTitle}</h2>
        <p>{t.plants.tonight.emptyBody}</p>
        <button type="button" className="btn btn-primary" onClick={onManagePlants}>
          {t.plants.tonight.addPlant}
        </button>
      </div>
    )
  }

  const cardProps = (plant: Plant) => ({
    plant,
    today,
    spaceName: showSpaceNames ? spaceNames.get(plant.space_id) : undefined,
    onOpen: () => setViewingHistory(plant),
  })

  return (
    <>
      <header className="screen-header">
        <h1>{remaining > 0 ? t.plants.tonight.titleActive : t.plants.tonight.titleDone}</h1>
        <p className="screen-subtitle">
          {remaining > 0
            ? t.plants.tonight.needWater(remaining)
            : groups.snoozed.length > 0
              ? t.plants.tonight.someSnoozed(groups.snoozed.length)
              : groups.done.length > 0
                ? t.plants.tonight.allWatered
                : t.plants.tonight.nothingDue}
        </p>
      </header>

      {totalTonight > 0 && <PlantProgress watered={wateredTonight} total={totalTonight} streak={streak} />}

      {groups.late.length > 0 && (
        <section className="plant-group">
          <h3 className="group-title group-title-late">{t.plants.tonight.groupLate}</h3>
          {groups.late.map((plant) => (
            <PlantCard
              key={plant.id}
              {...cardProps(plant)}
              onWater={() => water(plant)}
              onStillMoist={() => stillMoist(plant)}
              onSnooze={() => setSheetTargets([plant])}
            />
          ))}
        </section>
      )}

      {groups.due.length > 0 && (
        <section className="plant-group">
          <h3 className="group-title">{t.plants.tonight.groupDue}</h3>
          {groups.due.map((plant) => (
            <PlantCard
              key={plant.id}
              {...cardProps(plant)}
              hideDueBadge
              onWater={() => water(plant)}
              onStillMoist={() => stillMoist(plant)}
              onSnooze={() => setSheetTargets([plant])}
            />
          ))}
        </section>
      )}

      {groups.snoozed.length > 0 && (
        <section className="plant-group">
          <h3 className="group-title">{t.plants.tonight.groupSnoozed}</h3>
          {groups.snoozed.map(({ plant, until }) => (
            <PlantCard
              key={plant.id}
              {...cardProps(plant)}
              snoozedUntil={until}
              onWater={() => water(plant)}
              onCancelSnooze={() => cancelSnooze(plant)}
            />
          ))}
        </section>
      )}

      {groups.done.length > 0 && (
        // Stays until tomorrow, so the next person to open the app sees it
        // was handled - collapsed, since what still needs water matters more.
        <details className="plant-group completed-group">
          <summary className="group-title completed-summary">
            {t.plants.tonight.groupDone} ({groups.done.length})
          </summary>
          {groups.done.map((plant) => (
            <PlantCard
              key={plant.id}
              {...cardProps(plant)}
              wateredBy={wateredByLabel(plant, people, selfId, language)}
              onUnwater={plant.last_watered_by === selfId ? () => unwater(plant) : undefined}
            />
          ))}
        </details>
      )}

      {remaining === 0 && groups.done.length === 0 && groups.snoozed.length === 0 && (
        <div className="quiet-note">
          <p>{t.plants.tonight.nextUp(describeNext(plants, today, language, t))}</p>
        </div>
      )}

      {sheetTargets && (
        <SnoozeSheet
          tasks={sheetTargets.map((plant) => ({ title: plant.name }))}
          fixedTimes={false}
          onClose={() => setSheetTargets(null)}
          onConfirm={async (until) => {
            await snooze(sheetTargets, until)
            setSheetTargets(null)
          }}
        />
      )}

      {viewingHistory && <PlantHistory plant={viewingHistory} onClose={() => setViewingHistory(null)} />}
    </>
  )
}

function describeNext(plants: Plant[], today: string, language: Language, t: Strings): string {
  const upcoming = [...plants]
    .filter((plant) => classify(plant, today).status === 'upcoming')
    .sort((a, b) => a.next_due_date.localeCompare(b.next_due_date))
  if (upcoming.length === 0) return t.plants.tonight.nothingScheduled
  const soonest = upcoming[0]
  const sameDay = upcoming.filter((plant) => plant.next_due_date === soonest.next_due_date)
  const names = sameDay
    .slice(0, 3)
    .map((plant) => plant.name)
    .join(', ')
  const extra = sameDay.length > 3 ? ` +${sameDay.length - 3}` : ''
  const on = language === 'he' ? 'ב-' : 'on '
  return `${names}${extra} ${on}${formatDate(soonest.next_due_date, language)}`
}
