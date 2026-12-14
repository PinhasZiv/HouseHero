import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as plantApi from '../../lib/plants/api'
import { plantsEnabled } from '../../lib/plants/flag'
import { reconcileReloadedPlants } from '../../lib/plants/reconcile'
import type { Plant } from '../../lib/plants/types'
import { supabase } from '../../lib/supabase'
import { useApp } from '../AppState'

interface PlantContextValue {
  /** Whether the plants tab shows at all - see lib/plants/flag.ts. */
  enabled: boolean
  /** Every plant in every home the person belongs to. */
  plants: Plant[]
  /** True until the first load of plants has finished (or failed). */
  loading: boolean
  /** The last load failed; what is on screen may be out of date. */
  error: unknown
  reload: () => Promise<void>
  /** Applies a plant change locally so the UI does not wait for a round trip. */
  patchPlant: (plant: Plant) => void
  addPlant: (plant: Plant) => void
  removePlant: (plantId: string) => void
  /**
   * This person's own snoozes, by plant id, mapping to `snoozed_until`. A
   * plant with no entry here is not snoozed.
   */
  snoozes: Map<string, string>
  /** Applies a snooze (or its cancellation, with `until: null`) locally. */
  patchSnooze: (plantId: string, until: string | null) => void
}

const PlantContext = createContext<PlantContextValue | null>(null)

/**
 * The plants that moved here from PlantShare. Self-contained like workouts:
 * while the tab is off (lib/plants/flag.ts) it fetches nothing and opens no
 * realtime channel, so the rest of HouseHero behaves exactly as before.
 */
export function PlantProvider({ children, enabled = plantsEnabled() }: { children: ReactNode; enabled?: boolean }) {
  const { session } = useApp()
  const userId = enabled ? (session?.user.id ?? null) : null
  const [plants, setPlants] = useState<Plant[]>([])
  const [snoozes, setSnoozes] = useState<Map<string, string>>(new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)

  // Plant ids realtime has patched in since the current reload() started -
  // see reconcileReloadedPlants for why reload() needs this.
  const touchedRef = useRef<Set<string>>(new Set())

  const reload = useCallback(async () => {
    if (!userId) return
    touchedRef.current = new Set()
    try {
      const [nextPlants, nextSnoozes] = await Promise.all([
        plantApi.fetchAllPlants(),
        plantApi.fetchPlantSnoozes(userId),
      ])
      setPlants((current) => reconcileReloadedPlants(current, nextPlants, touchedRef.current))
      setSnoozes(new Map(nextSnoozes.map((row) => [row.plant_id, row.snoozed_until])))
      setError(null)
    } catch (cause) {
      setError(cause)
    } finally {
      setLoading(false)
    }
  }, [userId])

  useEffect(() => {
    if (!userId) {
      setPlants([])
      setSnoozes(new Map())
      setLoading(!enabled ? false : true)
      return
    }
    setLoading(true)
    void reload()
  }, [userId, enabled, reload])

  // Live updates: when someone else waters the basil, it greys out here too.
  useEffect(() => {
    if (!userId) return
    const channel = supabase
      .channel('plants-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'plants' }, (payload) => {
        if (payload.eventType === 'DELETE') {
          const removedId = (payload.old as Plant).id
          touchedRef.current.add(removedId)
          setPlants((current) => current.filter((plant) => plant.id !== removedId))
        } else {
          const incoming = payload.new as Plant
          touchedRef.current.add(incoming.id)
          setPlants((current) => [...current.filter((plant) => plant.id !== incoming.id), incoming])
        }
      })
      .subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [userId])

  // Snoozes and membership are not on realtime; returning to the app refreshes.
  const lastRefresh = useRef(Date.now())
  useEffect(() => {
    if (!userId) return
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      if (Date.now() - lastRefresh.current < 30_000) return
      lastRefresh.current = Date.now()
      void reload()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [userId, reload])

  const patchPlant = useCallback((plant: Plant) => {
    setPlants((current) => current.map((item) => (item.id === plant.id ? plant : item)))
  }, [])
  const addPlant = useCallback((plant: Plant) => {
    setPlants((current) => [...current.filter((item) => item.id !== plant.id), plant])
  }, [])
  const removePlant = useCallback((plantId: string) => {
    setPlants((current) => current.filter((item) => item.id !== plantId))
  }, [])
  const patchSnooze = useCallback((plantId: string, until: string | null) => {
    setSnoozes((current) => {
      const next = new Map(current)
      if (until) next.set(plantId, until)
      else next.delete(plantId)
      return next
    })
  }, [])

  const value = useMemo<PlantContextValue>(
    () => ({ enabled, plants, loading, error, reload, patchPlant, addPlant, removePlant, snoozes, patchSnooze }),
    [enabled, plants, loading, error, reload, patchPlant, addPlant, removePlant, snoozes, patchSnooze],
  )
  return <PlantContext.Provider value={value}>{children}</PlantContext.Provider>
}

export function usePlants(): PlantContextValue {
  const value = useContext(PlantContext)
  if (!value) throw new Error('usePlants must be used inside PlantProvider')
  return value
}
