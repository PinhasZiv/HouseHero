import { addDays } from '../../lib/plants/due'
import * as plantApi from '../../lib/plants/api'
import type { Plant } from '../../lib/plants/types'
import { useI18n } from '../../lib/i18n'
import { useToast } from '../../components/Toast'
import { useApp } from '../AppState'
import { usePlants } from './PlantState'

/**
 * Watering and un-watering, shared between every screen that shows a plant
 * card (moved from PlantShare's useWatering).
 */
export function usePlantWatering() {
  const { today, session } = useApp()
  const { patchPlant, reload } = usePlants()
  const { t } = useI18n()
  const toast = useToast()
  const selfId = session?.user.id ?? null

  /**
   * Marks a plant watered today. No due-date check: watering early restarts
   * the period from today.
   */
  async function water(plant: Plant) {
    const previous = { ...plant }
    patchPlant({
      ...plant,
      last_watered_date: today,
      last_watered_by: selfId,
      next_due_date: addDays(today, plant.period_days),
    })
    try {
      await plantApi.markWatered(plant.id, today)
      toast.show(t.plants.tonight.watered(plant.name), {
        action: { label: t.common.undo, run: () => unwater(plant, { silent: true }) },
      })
    } catch (cause) {
      patchPlant(previous)
      toast.showError(cause)
      void reload()
    }
  }

  /**
   * Reverses a plant's most recent watering. The server guards who may (only
   * whoever watered it) and says what the plant looks like afterwards.
   */
  async function unwater(plant: Plant, options?: { silent?: boolean }) {
    try {
      const restored = await plantApi.unwaterPlant(plant.id)
      patchPlant(restored)
      if (!options?.silent) toast.show(t.plants.plant.wateringUndone(plant.name))
    } catch (cause) {
      toast.showError(cause)
      void reload()
    }
  }

  /** "Checked, the soil is still moist": two more days, no watering logged. */
  async function stillMoist(plant: Plant) {
    try {
      patchPlant(await plantApi.markStillMoist(plant.id, today))
      toast.show(t.plants.plant.stillMoistDone(plant.name), {
        action: {
          label: t.common.undo,
          run: async () => {
            try {
              patchPlant(await plantApi.undoStillMoist(plant.id))
            } catch (cause) {
              toast.showError(cause)
              void reload()
            }
          },
        },
      })
    } catch (cause) {
      toast.showError(cause)
      void reload()
    }
  }

  return { water, unwater, stillMoist }
}
