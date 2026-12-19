// Today offers at most one suggestion a day (plan S3/S7): once one has been
// shown, the same one stays for the rest of the day, and after it is
// answered - yes or not now - nothing else comes up until tomorrow.

export interface SuggestionLock {
  date: string
  id: string
  handled: boolean
}

export const LOCK_KEY = 'househero.today.suggestion'

/**
 * `candidates` are suggestion ids in the order they should be offered.
 * Returns the one to show (or none) and the lock to keep.
 */
export function pickDailySuggestion(
  candidates: string[],
  lock: SuggestionLock | null,
  today: string,
): { show: string | null; lock: SuggestionLock | null } {
  if (lock && lock.date === today) {
    if (lock.handled) return { show: null, lock }
    // The one picked this morning is gone (taken care of elsewhere, or no
    // longer true): that was today's.
    return { show: candidates.includes(lock.id) ? lock.id : null, lock }
  }
  const first = candidates[0]
  if (!first) return { show: null, lock: null }
  return { show: first, lock: { date: today, id: first, handled: false } }
}

export function readLock(): SuggestionLock | null {
  try {
    const raw = localStorage.getItem(LOCK_KEY)
    return raw ? (JSON.parse(raw) as SuggestionLock) : null
  } catch {
    return null
  }
}

export function writeLock(lock: SuggestionLock | null) {
  try {
    if (lock) localStorage.setItem(LOCK_KEY, JSON.stringify(lock))
    else localStorage.removeItem(LOCK_KEY)
  } catch {
    // Storage blocked: the card may simply come back on the next visit.
  }
}
