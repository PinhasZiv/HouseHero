// The plants tab is built ahead of the move from PlantShare and stays hidden
// until the move itself (stage 4 of the migration plan), when PLANTS_LIVE
// turns true. Until then one device can switch it on for itself by setting
// localStorage 'househero.plants' to 'on' - which is how the end-to-end tests
// see it, and changes nothing for anyone else: the data behind it is guarded
// by the database's own access rules either way.

export const PLANTS_LIVE = false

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
