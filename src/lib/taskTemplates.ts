// Common household chores offered while a new task's name is still empty,
// so starting one is a tap instead of typing and choosing a rhythm.

import type { Room } from './rooms'

export interface TaskTemplate {
  id: string
  he: string
  en: string
  room: Room
  /** Days between repeats; every template is a recurring chore. */
  intervalDays: number
  durationMinutes: number
}

export const TASK_TEMPLATES: readonly TaskTemplate[] = [
  { id: 'dishwasher', he: 'להכניס מדיח', en: 'Load the dishwasher', room: 'kitchen', intervalDays: 1, durationMinutes: 5 },
  { id: 'trash', he: 'להוציא זבל', en: 'Take out the trash', room: 'outside', intervalDays: 2, durationMinutes: 5 },
  { id: 'laundry', he: 'להכניס מכונת כביסה', en: 'Run a load of laundry', room: 'laundry', intervalDays: 3, durationMinutes: 15 },
  { id: 'fold', he: 'לקפל כביסה', en: 'Fold the laundry', room: 'laundry', intervalDays: 3, durationMinutes: 15 },
  { id: 'floors', he: 'לשטוף רצפה', en: 'Mop the floors', room: 'general', intervalDays: 7, durationMinutes: 30 },
  { id: 'toilet', he: 'לנקות שירותים', en: 'Clean the toilet', room: 'bathroom', intervalDays: 7, durationMinutes: 15 },
  { id: 'shower', he: 'לנקות מקלחת', en: 'Clean the shower', room: 'bathroom', intervalDays: 7, durationMinutes: 15 },
  { id: 'stove', he: 'לנקות כיריים', en: 'Clean the stove', room: 'kitchen', intervalDays: 7, durationMinutes: 15 },
  { id: 'sheets', he: 'להחליף מצעים', en: 'Change the sheets', room: 'bedroom', intervalDays: 14, durationMinutes: 15 },
  { id: 'dust', he: 'לנגב אבק', en: 'Dust the shelves', room: 'living', intervalDays: 14, durationMinutes: 15 },
  { id: 'fridge', he: 'לנקות את המקרר', en: 'Clean out the fridge', room: 'kitchen', intervalDays: 30, durationMinutes: 30 },
  { id: 'balcony', he: 'לשטוף מרפסת', en: 'Wash the balcony', room: 'outside', intervalDays: 30, durationMinutes: 30 },
]

export function templateTitle(template: TaskTemplate, language: 'he' | 'en'): string {
  return language === 'he' ? template.he : template.en
}
