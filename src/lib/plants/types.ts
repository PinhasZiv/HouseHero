// The plants tables (0019_plants.sql), as the app reads them. Moved from
// PlantShare; the only difference is that a plant belongs to a HouseHero home.

export interface Plant {
  id: string
  space_id: string
  name: string
  period_days: number
  next_due_date: string
  last_watered_date: string | null
  last_watered_by: string | null
  notes: string | null
  created_by: string
  created_at: string
}

export interface PlantWatering {
  id: string
  plant_id: string
  space_id: string
  user_id: string
  watered_on: string
}

/**
 * One row in a plant's permanent watering log. Unlike `plants` (which only
 * ever holds the latest watering), this survives the day passing - undoing a
 * watering removes its row here too.
 */
export interface PlantHistoryEntry {
  id: string
  user_id: string
  watered_on: string
  created_at: string
  /** The due date this watering settled - what tells early, on time and late apart. */
  prev_next_due_date: string | null
}
