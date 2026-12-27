import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react'
import type { Session } from '@supabase/supabase-js'
import { errorMessage } from '../lib/errors'
import { getLanguage, isLanguage, setLanguage } from '../lib/i18n'
import { applyCompletion, applyPending, outbox, type CompleteOp } from '../lib/outbox'
import { checkPush, type PushState } from '../lib/push'
import { reconcileReloadedTasks } from '../lib/reconcileTasks'
import { COLD_START_RETRY_DELAYS_MS, withRetry } from '../lib/retry'
import { clearSnapshots, readSnapshot, saveSnapshot, storedSession } from '../lib/snapshot'
import { supabase } from '../lib/supabase'
import { todayIn } from '../lib/taskDue'
import { isTaskPaused, type Pause } from '../lib/pauses'
import * as api from '../lib/api'
import type { Profile, Space, Task } from '../lib/types'

type Person = Pick<
  Profile,
  'id' | 'display_name' | 'avatar_url' | 'email' | 'lifetime_points' | 'spendable_points'
>

/** One person's own reminder time for one task, overriding the task's own. */
export interface ReminderOverride {
  hour: number
  minute: number
}

interface AppContextValue {
  session: Session | null
  profile: Profile | null
  spaces: Space[]
  tasks: Task[]
  /** Everyone the user shares a space with, by user id - names and points. */
  people: Map<string, Person>
  /** Today's date in the signed-in person's timezone, as `YYYY-MM-DD`. */
  today: string
  currentSpaceId: string | null
  setCurrentSpaceId: (id: string) => void
  currentSpace: Space | null
  loading: boolean
  /** The initial load failed - there is nothing to show at all. */
  error: string | null
  /** A refresh after the initial load failed: what is on screen still
   *  stands, it just may not be current. */
  stale: boolean
  reload: () => Promise<void>
  setProfile: (profile: Profile) => void
  /** Where reminders stand on this device; null until the first check is back. */
  pushState: PushState | null
  setPushState: Dispatch<SetStateAction<PushState | null>>
  /** Applies a task change locally so the UI does not wait for a round trip. */
  patchTask: (task: Task) => void
  removeTask: (taskId: string) => void
  /**
   * This person's own snoozes, by task id, mapping to `snoozed_until`. A task
   * with no entry here is not snoozed.
   */
  snoozes: Map<string, string>
  /** Applies a snooze (or its cancellation, with `until: null`) locally. */
  patchSnooze: (taskId: string, until: string | null) => void
  /**
   * This person's own reminder-time overrides, by task id. A task with no
   * entry here is reminded at its own reminder_hour/minute, like everyone
   * else in the space.
   */
  reminderOverrides: Map<string, ReminderOverride>
  /** Applies an override (or clears it, with `override: null`) locally. */
  patchReminderOverride: (taskId: string, override: ReminderOverride | null) => void
  /** Vacation mode: every pause in the user's spaces, switched on or off. */
  pauses: Pause[]
  /** Applies a started or ended pause locally. */
  patchPause: (pause: Pause) => void
  /** Whether a task is frozen right now - see isTaskPaused(). */
  isPaused: (task: Pick<Task, 'space_id' | 'assigned_to'>) => boolean
  /** Tasks whose completion was marked today - even one backdated to an
   *  earlier day - so they stay in "done today", and undoable. */
  markedToday: Set<string>
  /** Records a completion just marked, or forgets an undone one. */
  noteMarked: (taskId: string, marked: boolean) => void
  /** Done on this phone and not on the server yet - already shown as done. */
  pending: CompleteOp[]
  /** Something could not be sent on the last try. */
  unsent: boolean
}

/** Everything reload() fetches, as kept on the phone for opening offline. */
interface Snapshot {
  profile: Profile
  spaces: Space[]
  tasks: Task[]
  people: Person[]
  snoozes: [string, string][]
  reminderOverrides: [string, ReminderOverride][]
  pauses: Pause[]
  recentMarks: { task_id: string; logged_at: string }[]
}

/** How long a start may take before the saved copy is shown meanwhile. */
const SLOW_START_MS = 6000

const AppContext = createContext<AppContextValue | null>(null)

const SPACE_KEY = 'househero.currentSpace'

function readStoredSpace(): string | null {
  // A notification carries the space it is about; honour that over whatever
  // was last open, so tapping a reminder lands on the right list.
  const fromUrl = new URLSearchParams(window.location.search).get('space')
  if (fromUrl) return fromUrl
  try {
    return localStorage.getItem(SPACE_KEY)
  } catch {
    return null
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [authReady, setAuthReady] = useState(false)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [pushState, setPushState] = useState<PushState | null>(null)
  const [spaces, setSpaces] = useState<Space[]>([])
  const [serverTasks, setTasks] = useState<Task[]>([])
  const [people, setPeople] = useState<Map<string, Person>>(new Map())
  const [snoozes, setSnoozes] = useState<Map<string, string>>(new Map())
  const [reminderOverrides, setReminderOverrides] = useState<Map<string, ReminderOverride>>(new Map())
  const [pauses, setPauses] = useState<Pause[]>([])
  const [recentMarks, setRecentMarks] = useState<{ task_id: string; logged_at: string }[]>([])
  const [currentSpaceId, setCurrentSpaceIdState] = useState<string | null>(readStoredSpace)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [stale, setStale] = useState(false)
  const loadedOnceRef = useRef(false)
  const [today, setToday] = useState(() => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone))

  // Task ids the realtime channel has patched in since the current reload()
  // started - see reconcileReloadedTasks for why reload() needs this.
  const touchedTaskIdsRef = useRef<Set<string>>(new Set())

  const timezone = profile?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
  const userId = session?.user.id ?? null

  useEffect(() => {
    // With no connection the hourly token cannot be renewed, and supabase-js
    // reports nobody signed in - after half a minute of trying. The sign-in is
    // still on the phone, so that is who this is until the server says no.
    const adoptStored = () => {
      const stored = storedSession()
      if (stored) setSession((current) => current ?? stored)
      return stored !== null
    }
    let settled = false
    if (!navigator.onLine && adoptStored()) setAuthReady(true)
    const slow = window.setTimeout(() => {
      if (!settled && adoptStored()) setAuthReady(true)
    }, SLOW_START_MS)

    supabase.auth.getSession().then(({ data, error: cause }) => {
      settled = true
      if (data.session || !cause || !adoptStored()) setSession(data.session)
      setAuthReady(true)
    })
    const { data: listener } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === 'SIGNED_OUT') clearSnapshots()
      // The first event is null both for "signed out" and "could not tell".
      if (event === 'INITIAL_SESSION' && !next && storedSession()) return
      setSession(next)
      setAuthReady(true)
    })
    return () => {
      window.clearTimeout(slow)
      listener.subscription.unsubscribe()
    }
  }, [])

  const adoptLanguage = useCallback((loaded: Profile) => {
    if (isLanguage(loaded.language)) {
      setLanguage(loaded.language)
      return
    }
    const local = getLanguage()
    void supabase
      .from('profiles')
      .update({ language: local })
      .eq('id', loaded.id)
      .then(({ error: cause }) => {
        if (cause) console.error('could not record the language preference', cause)
      })
  }, [])

  /** Shows the saved copy, if this person has one. */
  const showSnapshot = useCallback((): boolean => {
    const saved = userId ? readSnapshot<Snapshot>('home', userId) : null
    if (!saved) return false
    setProfile(saved.profile)
    setSpaces(saved.spaces)
    setTasks(saved.tasks)
    setPeople(new Map(saved.people.map((person) => [person.id, person])))
    setSnoozes(new Map(saved.snoozes))
    setReminderOverrides(new Map(saved.reminderOverrides))
    setPauses(saved.pauses)
    setRecentMarks(saved.recentMarks)
    setCurrentSpaceIdState((current) =>
      saved.spaces.some((space) => space.id === current) ? current : (saved.spaces[0]?.id ?? null),
    )
    loadedOnceRef.current = true
    setStale(true)
    setLoading(false)
    return true
  }, [userId])

  const reload = useCallback(async () => {
    if (!userId) return
    setError(null)
    // Nothing on screen yet: the saved copy at once when there is surely no
    // connection, or soon if the server is slow to answer.
    let slow: number | undefined
    if (!loadedOnceRef.current) {
      if (!navigator.onLine) showSnapshot()
      else slow = window.setTimeout(() => void (loadedOnceRef.current || showSnapshot()), SLOW_START_MS)
    }
    touchedTaskIdsRef.current = new Set()
    const fetchEverything = () =>
      Promise.all([
        api.fetchProfile(userId),
        api.fetchSpaces(),
        api.fetchAllTasks(),
        api.fetchPeople(),
        api.fetchSnoozes(userId),
        api.fetchReminderOverrides(userId),
        api.fetchPauses(),
        // Two days back covers "today" in any timezone; filtered below.
        api.fetchCompletionsMarkedSince(new Date(Date.now() - 2 * 86_400_000).toISOString()),
      ])
    try {
      // A cold start (opening the PWA after it sat backgrounded, or from
      // fully closed) can race the very first request against a session
      // token that is still being refreshed, or a network interface that has
      // not woken up yet - a WiFi/LTE handoff, or a spotty connection still
      // recovering, can take several seconds, not just one. That clears up
      // on its own, which is all "press try again" ever did, so this retries
      // silently rather than making it a manual step.
      const result = await withRetry(fetchEverything, COLD_START_RETRY_DELAYS_MS)
      const [nextProfile, nextSpaces, nextTasks, nextPeople, nextSnoozes, nextReminderOverrides, nextPauses, nextMarks] =
        result
      setProfile(nextProfile)
      adoptLanguage(nextProfile)
      setSpaces(nextSpaces)
      setTasks((current) => reconcileReloadedTasks(current, nextTasks, touchedTaskIdsRef.current))
      setPeople(new Map(nextPeople.map((person) => [person.id, person])))
      setSnoozes(new Map(nextSnoozes.map((row) => [row.task_id, row.snoozed_until])))
      setReminderOverrides(
        new Map(nextReminderOverrides.map((row) => [row.task_id, { hour: row.reminder_hour, minute: row.reminder_minute }])),
      )
      setPauses(nextPauses)
      setRecentMarks(nextMarks)
      setCurrentSpaceIdState((current) => {
        const stillValid = current && nextSpaces.some((space) => space.id === current)
        return stillValid ? current : (nextSpaces[0]?.id ?? null)
      })
      loadedOnceRef.current = true
      setStale(false)
    } catch (cause) {
      // Reopening the app with no signal used to replace a perfectly good,
      // already-loaded list with a full-screen error. Only the very first load
      // has nothing to fall back on.
      if (loadedOnceRef.current) setStale(true)
      else if (!showSnapshot()) setError(errorMessage(cause))
    } finally {
      window.clearTimeout(slow)
      setLoading(false)
    }
  }, [userId, adoptLanguage, showSnapshot])

  // Kept while what is on screen is the server's own, so a copy is never made
  // of a copy. Slightly delayed: several of these change together.
  useEffect(() => {
    if (!userId || !profile || stale || !loadedOnceRef.current) return
    const timer = window.setTimeout(() => {
      const snapshot: Snapshot = {
        profile,
        spaces,
        tasks: serverTasks,
        people: [...people.values()],
        snoozes: [...snoozes],
        reminderOverrides: [...reminderOverrides],
        pauses,
        recentMarks,
      }
      saveSnapshot('home', userId, snapshot)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [userId, profile, spaces, serverTasks, people, snoozes, reminderOverrides, pauses, recentMarks, stale])

  // The server's tasks, with what this phone did and has not sent yet on top.
  const queued = useSyncExternalStore(outbox.subscribe, outbox.list)
  const unsent = useSyncExternalStore(outbox.subscribe, outbox.isStalled)
  const pending = useMemo(() => queued.filter((op) => op.userId === userId), [queued, userId])
  const tasks = useMemo(() => applyPending(serverTasks, pending), [serverTasks, pending])
  useEffect(
    () =>
      outbox.onSent((op) => {
        // A reload already on its way may predate this.
        touchedTaskIdsRef.current.add(op.taskId)
        setTasks((current) => current.map((task) => (task.id === op.taskId ? applyCompletion(task, op) : task)))
        setRecentMarks((current) => [
          ...current.filter((mark) => mark.task_id !== op.taskId),
          { task_id: op.taskId, logged_at: op.at },
        ])
      }),
    [],
  )

  // The date has to be re-derived rather than captured once: the app is meant
  // to stay open, and a list that still says "today" after midnight would be
  // lying.
  useEffect(() => {
    const tick = () => setToday(todayIn(timezone))
    tick()
    const interval = window.setInterval(tick, 60_000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [timezone])

  useEffect(() => {
    if (!authReady) return
    if (!userId) {
      loadedOnceRef.current = false
      setStale(false)
      setLoading(false)
      setProfile(null)
      setSpaces([])
      setTasks([])
      setPeople(new Map())
      setSnoozes(new Map())
      setReminderOverrides(new Map())
      setPauses([])
      setRecentMarks([])
      return
    }
    setLoading(true)
    void reload()
  }, [authReady, userId, reload])

  // Live updates: the point of a shared space is that when someone else
  // completes a task, it updates on your screen without you doing anything.
  useEffect(() => {
    if (!userId) return
    const channel = supabase
      .channel('tasks-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, (payload) => {
        if (payload.eventType === 'DELETE') {
          const removedId = (payload.old as Task).id
          touchedTaskIdsRef.current.add(removedId)
          setTasks((current) => current.filter((task) => task.id !== removedId))
        } else {
          const incoming = payload.new as Task
          touchedTaskIdsRef.current.add(incoming.id)
          setTasks((current) => {
            const without = current.filter((task) => task.id !== incoming.id)
            return [...without, incoming]
          })
        }
      })
      .subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [userId])

  // Same idea for points: an approved redemption (or a completion) changes a
  // profiles row that is not necessarily this device's own fetch.
  useEffect(() => {
    if (!userId) return
    const channel = supabase
      .channel('profiles-sync')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles' }, (payload) => {
        const incoming = payload.new as Profile
        setPeople((current) => {
          const existing = current.get(incoming.id)
          if (!existing) return current
          const next = new Map(current)
          next.set(incoming.id, {
            ...existing,
            lifetime_points: incoming.lifetime_points,
            spendable_points: incoming.spendable_points,
          })
          return next
        })
        if (incoming.id === userId) setProfile((current) => (current ? { ...current, ...incoming } : current))
      })
      .subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [userId])

  // Someone else going on (or coming back from) vacation changes what is
  // late on this screen too.
  useEffect(() => {
    if (!userId) return
    const channel = supabase
      .channel('pauses-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pauses' }, (payload) => {
        if (payload.eventType === 'DELETE') return
        const incoming = payload.new as Pause
        setPauses((current) => [incoming, ...current.filter((pause) => pause.id !== incoming.id)])
      })
      .subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [userId])

  // Membership changes are rarer and not worth a second realtime channel, but a
  // refresh on returning to the app catches "someone added me to a space".
  const lastRefresh = useRef(Date.now())
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || !userId) return
      if (Date.now() - lastRefresh.current < 30_000) return
      lastRefresh.current = Date.now()
      void reload()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [userId, reload])

  // Whatever went stale while offline catches up the moment the connection
  // is back, without waiting for the next visibility change.
  useEffect(() => {
    if (!userId || !stale) return
    const onOnline = () => void reload()
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [userId, stale, reload])

  // Reminders are timed against the stored timezone, so it follows the
  // device on every load - this used to happen only once the Settings
  // section was opened, which someone abroad might never do.
  const storedTimezone = profile?.timezone
  useEffect(() => {
    if (!userId || !storedTimezone) return
    const deviceTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone
    if (storedTimezone === deviceTimezone) return
    api
      .updateProfile(userId, { timezone: deviceTimezone })
      .then(setProfile)
      .catch((cause) => console.error('could not sync the timezone', cause))
  }, [userId, storedTimezone])

  // A device can wipe the push subscription along with the sign-in session
  // while leaving the OS notification permission granted. If so, this
  // silently re-subscribes - no prompt, since permission is already decided -
  // the moment a session comes back. The same check runs on every return to
  // the app: a phone keeps it open in the background for days, and reminders
  // can stop at any point in between. When they cannot be put back silently,
  // Today says so (ReminderWarning).
  useEffect(() => {
    if (!userId) {
      setPushState(null)
      return
    }
    let cancelled = false
    const check = () => {
      if (document.visibilityState !== 'visible') return
      checkPush()
        .then((state) => {
          if (!cancelled) setPushState(state)
        })
        .catch((cause) => console.error('could not check the push subscription', cause))
    }
    check()
    document.addEventListener('visibilitychange', check)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', check)
    }
  }, [userId])

  const setCurrentSpaceId = useCallback((id: string) => {
    setCurrentSpaceIdState(id)
    try {
      localStorage.setItem(SPACE_KEY, id)
    } catch {
      // Private browsing with storage blocked; the choice just will not persist.
    }
  }, [])

  const patchTask = useCallback((task: Task) => {
    setTasks((current) => current.map((item) => (item.id === task.id ? task : item)))
  }, [])

  const removeTask = useCallback((taskId: string) => {
    setTasks((current) => current.filter((item) => item.id !== taskId))
  }, [])

  const patchSnooze = useCallback((taskId: string, until: string | null) => {
    setSnoozes((current) => {
      const next = new Map(current)
      if (until) next.set(taskId, until)
      else next.delete(taskId)
      return next
    })
  }, [])

  const patchReminderOverride = useCallback((taskId: string, override: ReminderOverride | null) => {
    setReminderOverrides((current) => {
      const next = new Map(current)
      if (override) next.set(taskId, override)
      else next.delete(taskId)
      return next
    })
  }, [])

  const patchPause = useCallback((pause: Pause) => {
    setPauses((current) => [pause, ...current.filter((item) => item.id !== pause.id)])
  }, [])

  const markedToday = useMemo(
    () =>
      new Set(
        [
          ...recentMarks,
          ...pending.map((op) => ({ task_id: op.taskId, logged_at: op.at })),
        ]
          .filter((mark) => todayIn(timezone, new Date(mark.logged_at)) === today)
          .map((mark) => mark.task_id),
      ),
    [recentMarks, pending, timezone, today],
  )

  const noteMarked = useCallback((taskId: string, marked: boolean) => {
    setRecentMarks((current) => {
      const others = current.filter((mark) => mark.task_id !== taskId)
      return marked ? [...others, { task_id: taskId, logged_at: new Date().toISOString() }] : others
    })
  }, [])

  const isPaused = useCallback(
    (task: Pick<Task, 'space_id' | 'assigned_to'>) => isTaskPaused(pauses, task),
    [pauses],
  )

  const value = useMemo<AppContextValue>(
    () => ({
      session,
      profile,
      spaces,
      tasks,
      people,
      today,
      currentSpaceId,
      setCurrentSpaceId,
      currentSpace: spaces.find((space) => space.id === currentSpaceId) ?? null,
      loading: loading || !authReady,
      error,
      stale,
      reload,
      setProfile,
      pushState,
      setPushState,
      patchTask,
      removeTask,
      snoozes,
      patchSnooze,
      reminderOverrides,
      patchReminderOverride,
      pauses,
      patchPause,
      isPaused,
      markedToday,
      noteMarked,
      pending,
      unsent,
    }),
    [
      session, profile, spaces, tasks, people, today, currentSpaceId,
      setCurrentSpaceId, loading, authReady, error, stale, reload, patchTask, removeTask,
      snoozes, patchSnooze, reminderOverrides, patchReminderOverride, pauses, patchPause, isPaused,
      markedToday, noteMarked, pending, unsent, pushState,
    ],
  )

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp(): AppContextValue {
  const value = useContext(AppContext)
  if (!value) throw new Error('useApp must be used inside AppProvider')
  return value
}
