// The plants tab was built ahead of the move from PlantShare and stayed hidden
// until the move itself (stage 4 of the migration plan, 2026-12-15), when
// PLANTS_LIVE turned true: it is on for everyone now. Setting it back to false
// hides the tab again (rollback); then one device can still switch it on for
// itself with localStorage 'househero.plants' = 'on'.

export const PLANTS_LIVE = true

export const PLANTS_DEVICE_KEY = 'househero.plants'

export function plantsEnabled(live: boolean = PLANTS_LIVE, storage: Pick<Storage, 'getItem'> | null = safeStorage()): boolean {
  if (live) return true
  try {
    return storage?.getItem(PLANTS_DEVICE_KEY) === 'on'
  } catch {
    return false
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}
