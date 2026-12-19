import { useMemo, useState } from 'react'
import * as plantApi from '../../lib/plants/api'
import { classify } from '../../lib/plants/due'
import type { Plant } from '../../lib/plants/types'
import { useI18n } from '../../lib/i18n'
import { useApp } from '../../state/AppState'
import { usePlants } from '../../state/plants/PlantState'
import { usePlantWatering } from '../../state/plants/usePlantWatering'
import { PlusIcon } from '../Icons'
import { useToast } from '../Toast'
import { PlantCard, wateredByLabel } from './PlantCard'
import { PlantForm, type PlantDraft } from './PlantForm'
import { PlantHistory } from './PlantHistory'
import { HappyPlant } from '../Illustrations'

/** Every plant in the chosen home, due or not (moved from PlantShare's Plants screen). */
export function PlantList({ adding, setAdding }: { adding: boolean; setAdding: (open: boolean) => void }) {
  const { currentSpace, today, session, people } = useApp()
  const { plants, addPlant: addLocal, patchPlant, removePlant: removeLocal } = usePlants()
  const { t, language } = useI18n()
  const { water, unwater } = usePlantWatering()
  const toast = useToast()
  const [editing, setEditing] = useState<Plant | null>(null)
  const [viewingHistory, setViewingHistory] = useState<Plant | null>(null)
  const selfId = session?.user.id ?? null

  const spacePlants = useMemo(
    () => plants.filter((plant) => plant.space_id === currentSpace?.id),
    [plants, currentSpace],
  )

  const { openPlants, wateredTodayPlants } = useMemo(() => {
    const open: Plant[] = []
    const wateredToday: Plant[] = []
    for (const plant of spacePlants) {
      if (classify(plant, today).status === 'watered_today') wateredToday.push(plant)
      else open.push(plant)
    }
    open.sort((a, b) => {
      // Whatever needs attention first; the rest by their next due date.
      const aActive = classify(a, today).status !== 'upcoming'
      const bActive = classify(b, today).status !== 'upcoming'
      if (aActive !== bActive) return aActive ? -1 : 1
      return a.next_due_date.localeCompare(b.next_due_date)
    })
    return { openPlants: open, wateredTodayPlants: wateredToday }
  }, [spacePlants, today])

  if (!currentSpace) return null

  async function addPlant(draft: PlantDraft) {
    if (!session || !currentSpace) return
    const created = await plantApi.createPlant(
      {
        spaceId: currentSpace.id,
        name: draft.name,
        periodDays: draft.periodDays,
        firstDueDate: draft.firstDueDate,
        notes: draft.notes,
      },
      session.user.id,
    )
    addLocal(created)
    setAdding(false)
    toast.show(t.plants.list.added(draft.name.trim()))
  }

  async function savePlant(draft: PlantDraft) {
    if (!editing) return
    const updated = await plantApi.updatePlant(editing.id, {
      name: draft.name.trim(),
      period_days: draft.periodDays,
      next_due_date: draft.firstDueDate,
      notes: draft.notes.trim() || null,
    })
    patchPlant(updated)
    setEditing(null)
  }

  async function deletePlant() {
    if (!editing) return
    await plantApi.deletePlant(editing.id)
    removeLocal(editing.id)
    setEditing(null)
    toast.show(t.plants.list.deleted)
  }

  function renderCard(plant: Plant) {
    return (
      <PlantCard
        key={plant.id}
        plant={plant}
        today={today}
        wateredBy={wateredByLabel(plant, people, selfId, language)}
        onWater={() => water(plant)}
        onUnwater={plant.last_watered_by === selfId ? () => unwater(plant) : undefined}
        onOpen={() => setViewingHistory(plant)}
        onEdit={() => setEditing(plant)}
      />
    )
  }

  return (
    <>
      <header className="screen-header">
        <h1>{currentSpace.name}</h1>
        <p className="screen-subtitle">
          {spacePlants.length === 0 ? t.plants.list.empty : t.plants.list.count(spacePlants.length)}
        </p>
      </header>

      {spacePlants.length === 0 ? (
        <div className="empty-state">
          <HappyPlant />
          <p>{t.plants.list.emptyBody}</p>
          <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>
            {t.plants.list.addFirst}
          </button>
        </div>
      ) : (
        <>
          {openPlants.length > 0 && <section className="plant-group">{openPlants.map(renderCard)}</section>}
          {wateredTodayPlants.length > 0 && (
            <details className="plant-group completed-group">
              <summary className="group-title completed-summary">
                {t.plants.tonight.groupDone} ({wateredTodayPlants.length})
              </summary>
              {wateredTodayPlants.map(renderCard)}
            </details>
          )}
        </>
      )}

      <button type="button" className="fab" onClick={() => setAdding(true)} aria-label={t.plants.list.addAria}>
        <PlusIcon size={24} />
      </button>

      {adding && <PlantForm today={today} onCancel={() => setAdding(false)} onSave={addPlant} />}
      {editing && (
        <PlantForm
          today={today}
          existing={editing}
          onCancel={() => setEditing(null)}
          onSave={savePlant}
          onDelete={deletePlant}
        />
      )}
      {viewingHistory && <PlantHistory plant={viewingHistory} onClose={() => setViewingHistory(null)} />}
    </>
  )
}
