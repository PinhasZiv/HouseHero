import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import * as workoutApi from '../lib/workouts/api'
import type { WorkoutSettings } from '../lib/workouts/today'
import { useApp } from './AppState'

interface WorkoutContextValue {
  /** null until loaded, and for someone who never set the program up. */
  settings: WorkoutSettings | null
  /** The workout tab shows only for someone who switched it on. */
  enabled: boolean
  save: (input: workoutApi.SettingsInput) => Promise<WorkoutSettings>
}

const WorkoutContext = createContext<WorkoutContextValue | null>(null)

/**
 * The signed-in person's workout settings. Workouts are an opt-in extra: if
 * they cannot be loaded (offline, or a server without the tables yet), the
 * rest of the app carries on as if the tab were off.
 */
export function WorkoutProvider({ children }: { children: ReactNode }) {
  const { session } = useApp()
  const userId = session?.user.id ?? null
  const [settings, setSettings] = useState<WorkoutSettings | null>(null)

  useEffect(() => {
    if (!userId) {
      setSettings(null)
      return
    }
    let cancelled = false
    workoutApi
      .fetchWorkoutSettings()
      .then((row) => {
        if (!cancelled) setSettings(row)
      })
      .catch(() => {
        if (!cancelled) setSettings(null)
      })
    return () => {
      cancelled = true
    }
  }, [userId])

  const save = useCallback(
    async (input: workoutApi.SettingsInput) => {
      if (!userId) throw new Error('not signed in')
      const row = await workoutApi.saveWorkoutSettings(userId, input)
      setSettings(row)
      return row
    },
    [userId],
  )

  const value = useMemo(() => ({ settings, enabled: settings?.enabled === true, save }), [settings, save])
  return <WorkoutContext.Provider value={value}>{children}</WorkoutContext.Provider>
}

export function useWorkouts(): WorkoutContextValue {
  const value = useContext(WorkoutContext)
  if (!value) throw new Error('useWorkouts must be used inside WorkoutProvider')
  return value
}
