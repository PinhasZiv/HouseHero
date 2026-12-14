import { useEffect, useRef, useState } from 'react'
import * as plantApi from '../../lib/plants/api'
import { todayIn } from '../../lib/plants/due'
import { houseStreak, type WateringRow } from '../../lib/plants/streak'
import { useApp } from '../AppState'
import { usePlants } from './PlantState'

/** What fetchSpaceWaterings() returns at most - a full page means older
 *  history was cut off, and the streak cannot see past it. */
const HISTORY_LIMIT = 1000

/**
 * The household's plant streak up to yesterday (see lib/plants/streak.ts),
 * across every home with plants - or null until it has loaded, or if it
 * could not. Moved from PlantShare's useHouseStreak.
 */
export function usePlantStreak(): number | null {
  const { today, profile } = useApp()
  const { plants } = usePlants()
  const timezone = profile?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
  const [streak, setStreak] = useState<number | null>(null)

  const latest = useRef({ plants, today, timezone })
  latest.current = { plants, today, timezone }

  // Only homes that have plants: a home without any has no plant history.
  const spaceKey = [...new Set(plants.map((plant) => plant.space_id))].sort().join(',')
  const historyKey = plants
    .map((plant) => `${plant.id}:${plant.next_due_date}:${plant.last_watered_date}`)
    .sort()
    .join('|')

  useEffect(() => {
    if (!spaceKey) {
      setStreak(null)
      return
    }
    let cancelled = false
    Promise.all(spaceKey.split(',').map((id) => plantApi.fetchSpaceWaterings(id)))
      .then((perSpace) => {
        if (cancelled) return
        const { plants, today, timezone } = latest.current
        const waterings: WateringRow[] = perSpace.flat()
        let floor = ''
        for (const rows of perSpace) {
          if (rows.length >= HISTORY_LIMIT) floor = maxDate(floor, rows[rows.length - 1].watered_on)
        }
        const firstPlant = plants.map((plant) => todayIn(timezone, new Date(plant.created_at))).sort()[0]
        if (!firstPlant) {
          setStreak(0)
          return
        }
        setStreak(houseStreak({ plants, waterings, today, since: maxDate(floor, firstPlant), todayClosed: false }))
      })
      .catch(() => {
        if (!cancelled) setStreak(null)
      })
    return () => {
      cancelled = true
    }
  }, [spaceKey, historyKey, today])

  return streak
}

function maxDate(a: string, b: string): string {
  return a > b ? a : b
}
