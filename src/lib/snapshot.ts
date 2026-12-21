// The last data that loaded, kept on the phone for one purpose: opening the
// app with no connection. It is never shown while the server answers.

import { AUTH_STORAGE_KEY } from './supabase'
import type { Session } from '@supabase/supabase-js'

const KEY = 'househero.snapshot.'

export function saveSnapshot(part: string, userId: string, data: unknown) {
  try {
    localStorage.setItem(KEY + part, JSON.stringify({ userId, data }))
  } catch {
    // Storage blocked or full: opening offline just will not work.
  }
}

/** Only ever the same person's: a phone can change hands. */
export function readSnapshot<T>(part: string, userId: string): T | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY + part) ?? 'null') as { userId: string; data: T } | null
    return saved?.userId === userId ? saved.data : null
  } catch {
    return null
  }
}

/** On signing out, nothing of the home stays behind. */
export function clearSnapshots() {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(KEY)) localStorage.removeItem(key)
  } catch {
    // Storage blocked: there was nothing to clear.
  }
}

/** The sign-in supabase-js keeps. Its own getSession() has nothing to give
 *  when the hourly token ran out and there is no connection to renew it,
 *  though the person is still signed in - see AppState. */
export function storedSession(): Session | null {
  try {
    const saved = JSON.parse(localStorage.getItem(AUTH_STORAGE_KEY) ?? 'null') as Session | null
    return saved?.user?.id && saved.refresh_token ? saved : null
  } catch {
    return null
  }
}
