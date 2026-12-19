import { daysBetween, type DuePlant } from './due'

/**
 * How full a plant's water meter is, 0 to 1: full right after watering,
 * emptying evenly over its period, empty on the day it is due and after.
 */
export function waterLevel(plant: DuePlant, today: string): number {
  if (plant.last_watered_date === today) return 1
  const period = Math.max(1, plant.period_days)
  const daysLeft = daysBetween(today, plant.next_due_date)
  return Math.min(1, Math.max(0, daysLeft / period))
}
