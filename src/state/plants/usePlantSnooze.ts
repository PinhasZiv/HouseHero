import * as plantApi from '../../lib/plants/api'
import type { Plant } from '../../lib/plants/types'
import { formatSnoozeUntil } from '../../lib/format'
import { useI18n } from '../../lib/i18n'
import { useToast } from '../../components/Toast'
import { useApp } from '../AppState'
import { usePlants } from './PlantState'

/** Personal plant snoozes (moved from PlantShare's useSnooze). */
export function usePlantSnooze() {
  const { session, today } = useApp()
  const { snoozes, patchSnooze, reload } = usePlants()
  const { t, language } = useI18n()
  const toast = useToast()
  const selfId = session?.user.id ?? null

  /** Snoozes every plant given until the same instant. */
  async function snooze(plants: Plant[], until: string) {
    if (!selfId || plants.length === 0) return
    const previous = plants.map((plant) => ({ id: plant.id, until: snoozes.get(plant.id) ?? null }))
    plants.forEach((plant) => patchSnooze(plant.id, until))
    try {
      await Promise.all(plants.map((plant) => plantApi.snoozePlant(plant.id, selfId, until)))
      toast.show(t.snooze.confirmed(formatSnoozeUntil(until, today, language)))
    } catch (cause) {
      previous.forEach(({ id, until: was }) => patchSnooze(id, was))
      toast.showError(cause)
      void reload()
    }
  }

  async function cancelSnooze(plant: Plant) {
    if (!selfId) return
    const previous = snoozes.get(plant.id) ?? null
    patchSnooze(plant.id, null)
    try {
      await plantApi.cancelPlantSnooze(plant.id, selfId)
      toast.show(t.snooze.cancelled)
    } catch (cause) {
      patchSnooze(plant.id, previous)
      toast.showError(cause)
      void reload()
    }
  }

  return { snooze, cancelSnooze }
}
