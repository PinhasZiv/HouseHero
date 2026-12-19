// The queries the plants tab issues. Access is the database's job (0019_plants
// RLS: members of the home only), so none of these filter by user themselves.
// Waterings are written only through mark_plant_watered() and
// undo_last_plant_watering(), which the database also guards.

import { t } from '../i18n'
import { supabase } from '../supabase'
import type { Plant, PlantHistoryEntry, PlantWatering } from './types'

/** Every plant in every home the person belongs to - the Tonight list covers them all. */
export async function fetchAllPlants(): Promise<Plant[]> {
  const { data, error } = await supabase.from('plants').select('*').order('next_due_date')
  if (error) throw error
  return (data ?? []) as Plant[]
}

export interface NewPlant {
  spaceId: string
  name: string
  periodDays: number
  firstDueDate: string
  notes?: string
}

export async function createPlant(plant: NewPlant, userId: string): Promise<Plant> {
  const { data, error } = await supabase
    .from('plants')
    .insert({
      space_id: plant.spaceId,
      name: plant.name.trim(),
      period_days: plant.periodDays,
      next_due_date: plant.firstDueDate,
      notes: plant.notes?.trim() || null,
      created_by: userId,
    })
    .select()
    .single()
  if (error) throw error
  return data as Plant
}

export async function updatePlant(plantId: string, patch: Partial<Plant>): Promise<Plant> {
  const { data, error } = await supabase.from('plants').update(patch).eq('id', plantId).select().single()
  if (error) throw error
  return data as Plant
}

export async function deletePlant(plantId: string): Promise<void> {
  const { error } = await supabase.from('plants').delete().eq('id', plantId)
  if (error) throw error
}

/**
 * Marks a plant watered today and starts its next period from today. No
 * due-date check on purpose: anyone in the home can water a plant early.
 */
export async function markWatered(plantId: string, today: string): Promise<PlantWatering> {
  const { data, error } = await supabase.rpc('mark_plant_watered', { p_plant: plantId, p_today: today }).single()
  if (error) throw error
  return data as PlantWatering
}

/**
 * Reverses a plant's most recent watering and returns the restored plant. The
 * database is what enforces that only the person who watered it may undo it.
 */
export async function unwaterPlant(plantId: string): Promise<Plant> {
  const { data, error } = await supabase.rpc('undo_last_plant_watering', { p_plant: plantId }).single()
  if (error) {
    throw new Error(error.message.includes('not_your_watering') ? t().plants.errors.notYourWatering : error.message)
  }
  return data as Plant
}

/** Every plant this person has snoozed for themselves. */
export async function fetchPlantSnoozes(userId: string): Promise<{ plant_id: string; snoozed_until: string }[]> {
  const { data, error } = await supabase.from('plant_snoozes').select('plant_id, snoozed_until').eq('user_id', userId)
  if (error) throw error
  return data ?? []
}

/** Personal: it never touches the plant, so everyone else still sees it due. */
export async function snoozePlant(plantId: string, userId: string, until: string): Promise<void> {
  const { error } = await supabase
    .from('plant_snoozes')
    .upsert({ plant_id: plantId, user_id: userId, snoozed_until: until }, { onConflict: 'plant_id,user_id' })
  if (error) throw error
}

export async function cancelPlantSnooze(plantId: string, userId: string): Promise<void> {
  const { error } = await supabase.from('plant_snoozes').delete().eq('plant_id', plantId).eq('user_id', userId)
  if (error) throw error
}

/** Every watering in a home with the due date it settled, newest first - what
 *  the household's streak is counted from (see streak.ts). */
export async function fetchSpaceWaterings(
  spaceId: string,
): Promise<{ plant_id: string; watered_on: string; prev_next_due_date: string }[]> {
  const { data, error } = await supabase
    .from('plant_waterings')
    .select('plant_id, watered_on, prev_next_due_date')
    .eq('space_id', spaceId)
    .order('watered_on', { ascending: false })
    .limit(1000)
  if (error) throw error
  return data ?? []
}

/** Enough waterings for a daily plant's last sixty days (see history.ts). */
export async function fetchPlantHistory(plantId: string, limit = 100): Promise<PlantHistoryEntry[]> {
  const { data, error } = await supabase
    .from('plant_waterings')
    .select('id, watered_on, user_id, created_at, prev_next_due_date')
    .eq('plant_id', plantId)
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw error
  return (data ?? []) as PlantHistoryEntry[]
}

/**
 * "Checked, the soil is still moist": puts a due plant off by two days
 * without logging a watering, and returns the plant as it is now.
 */
export async function markStillMoist(plantId: string, today: string): Promise<Plant> {
  const { data, error } = await supabase.rpc('mark_plant_still_moist', { p_plant: plantId, p_today: today }).single()
  if (error) throw error
  return data as Plant
}

/** Undoes this person's own latest "still moist" on a plant. */
export async function undoStillMoist(plantId: string): Promise<Plant> {
  const { data, error } = await supabase.rpc('undo_plant_check', { p_plant: plantId }).single()
  if (error) throw error
  return data as Plant
}

/** Every "still moist" in a home, newest first - for the period suggestion. */
export async function fetchSpaceChecks(
  spaceId: string,
): Promise<{ plant_id: string; checked_on: string; prev_next_due_date: string }[]> {
  const { data, error } = await supabase
    .from('plant_checks')
    .select('plant_id, checked_on, prev_next_due_date')
    .eq('space_id', spaceId)
    .order('created_at', { ascending: false })
    .limit(1000)
  if (error) throw error
  return data ?? []
}
