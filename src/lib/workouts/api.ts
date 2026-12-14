// The queries the workout screens issue. Every table is owner-only under RLS
// (0017_workouts.sql), so none of these filter by user - the database already
// returns nothing but the signed-in person's own rows.

import { supabase } from '../supabase'
import type { DayRecord } from './schedule'
import type { ExerciseLog, WorkoutSession, WorkoutSettings } from './today'

export type SettingsInput = Omit<WorkoutSettings, 'user_id'>

export async function fetchWorkoutSettings(): Promise<WorkoutSettings | null> {
  const { data, error } = await supabase.from('workout_settings').select('*').limit(1)
  if (error) throw error
  return ((data ?? [])[0] as WorkoutSettings | undefined) ?? null
}

export async function saveWorkoutSettings(userId: string, input: SettingsInput): Promise<WorkoutSettings> {
  const { data, error } = await supabase
    .from('workout_settings')
    .upsert({ ...input, user_id: userId, updated_at: new Date().toISOString() })
    .select()
    .single()
  if (error) throw error
  return data as WorkoutSettings
}

export async function fetchClimbs(from: string, to: string): Promise<string[]> {
  const { data, error } = await supabase
    .from('workout_climbs')
    .select('climbed_on')
    .gte('climbed_on', from)
    .lte('climbed_on', to)
  if (error) throw error
  return (data ?? []).map((row: { climbed_on: string }) => row.climbed_on)
}

export async function setClimb(userId: string, date: string, climbing: boolean): Promise<void> {
  const { error } = climbing
    ? await supabase.from('workout_climbs').upsert({ user_id: userId, climbed_on: date })
    : await supabase.from('workout_climbs').delete().eq('climbed_on', date)
  if (error) throw error
}

export interface LoggedSession {
  session: WorkoutSession
  logs: ExerciseLog[]
}

export async function fetchSession(date: string): Promise<LoggedSession | null> {
  const { data, error } = await supabase.from('workout_sessions').select('*').eq('session_on', date).limit(1)
  if (error) throw error
  const session = (data ?? [])[0] as WorkoutSession | undefined
  if (!session) return null
  const logs = await supabase
    .from('workout_exercise_logs')
    .select('exercise_id, sets_done, load_kg, reps_in_reserve')
    .eq('session_id', session.id)
  if (logs.error) throw logs.error
  return { session, logs: (logs.data ?? []) as ExerciseLog[] }
}

/** What was logged on each day from `from` up to, not including, `before`. */
export async function fetchDayRecords(from: string, before: string): Promise<DayRecord[]> {
  if (from >= before) return []
  const { data, error } = await supabase
    .from('workout_sessions')
    .select('session_on, status')
    .gte('session_on', from)
    .lt('session_on', before)
  if (error) throw error
  return (data ?? []).map((row: { session_on: string; status: DayRecord['status'] }) => ({
    date: row.session_on,
    status: row.status,
  }))
}

export type SessionInput = Omit<WorkoutSession, 'id'>

/**
 * Records the day's session - once per day, so a second save replaces the
 * first (a partial session finished later, a skip turned into a workout) -
 * and replaces its exercise rows with `logs`.
 */
export async function saveSession(userId: string, input: SessionInput, logs: ExerciseLog[]): Promise<WorkoutSession> {
  const { data, error } = await supabase
    .from('workout_sessions')
    .upsert({ ...input, user_id: userId }, { onConflict: 'user_id,session_on' })
    .select()
    .single()
  if (error) throw error
  const session = data as WorkoutSession

  const cleared = await supabase.from('workout_exercise_logs').delete().eq('session_id', session.id)
  if (cleared.error) throw cleared.error
  if (logs.length > 0) {
    const inserted = await supabase
      .from('workout_exercise_logs')
      .insert(logs.map((log) => ({ ...log, session_id: session.id, user_id: userId })))
    if (inserted.error) throw inserted.error
  }
  return session
}

/** The person's own demo videos, by exercise. */
export async function fetchVideoLinks(): Promise<Record<string, string>> {
  const { data, error } = await supabase.from('workout_video_links').select('exercise_id, url')
  if (error) throw error
  return Object.fromEntries((data ?? []).map((row: { exercise_id: string; url: string }) => [row.exercise_id, row.url]))
}

export async function setVideoLink(userId: string, exerciseId: string, url: string): Promise<void> {
  const { error } = await supabase
    .from('workout_video_links')
    .upsert({ user_id: userId, exercise_id: exerciseId, url: url.trim() }, { onConflict: 'user_id,exercise_id' })
  if (error) throw error
}

export async function removeVideoLink(exerciseId: string): Promise<void> {
  const { error } = await supabase.from('workout_video_links').delete().eq('exercise_id', exerciseId)
  if (error) throw error
}
