// Who gets the evening plant reminder, about which plants, and what the
// notification says - PlantShare's send-reminders decisions, moved into
// HouseHero for stage 3 of the merge plan.
//
// Pure functions only: send-plant-reminders/index.ts does the database reads
// and writes and the pushes, so every decision here is unit tested
// (plantReminders.test.ts) without a database or the Deno runtime.
//
// The rules are PlantShare's, one for one:
// - a person is checked only if they have somewhere to push to;
// - only inside the window that opens at their chosen time;
// - every notifiable plant in every home they belong to, worst-late first;
// - a day with nothing due is still recorded ('none'), so it is not re-checked;
// - home names are shown only when the person has more than one home.

import { classify, minutesOfDayIn, todayIn, type DuePlant } from './plantDue.ts'
import { isLanguage, type Language } from './messages.ts'
import { composePlantReminder } from './plantMessages.ts'

export type PlantReminderMode = 'off' | 'shadow' | 'live'

export function isPlantReminderMode(value: unknown): value is PlantReminderMode {
  return value === 'off' || value === 'shadow' || value === 'live'
}

export interface ReminderProfile {
  id: string
  timezone: string
  language: Language | string | null
  plant_reminder_hour: number
  plant_reminder_minute: number
}

export interface ReminderPlant extends DuePlant {
  id: string
  space_id: string
  name: string
}

export interface PlantReminderInput {
  profiles: ReminderProfile[]
  /** People with at least one push subscription. */
  reachable: Set<string>
  spacesByUser: Map<string, string[]>
  plantsBySpace: Map<string, ReminderPlant[]>
  spaceNames: Map<string, string>
  now: Date
  windowMinutes: number
}

export interface DuePlantEntry {
  id: string
  name: string
  spaceId: string
  daysLate: number
}

export interface PlantReminderDecision {
  userId: string
  localDate: string
  localMinutes: number
  kind: 'due' | 'none'
  plants: DuePlantEntry[]
  language: Language
  /** Only when kind is 'due'. */
  message: { title: string; body: string } | null
}

export function languageOf(profile: { language: unknown } | undefined): Language {
  // Hebrew only if the profile somehow has no language, as in PlantShare.
  return profile && isLanguage(profile.language) ? profile.language : 'he'
}

/** Whether `now` is inside the window that opens at the person's chosen time. */
export function inReminderWindow(profile: ReminderProfile, now: Date, windowMinutes: number): boolean {
  const sinceDue =
    minutesOfDayIn(profile.timezone, now) - (profile.plant_reminder_hour * 60 + profile.plant_reminder_minute)
  return sinceDue >= 0 && sinceDue < windowMinutes
}

export function planPlantReminders(input: PlantReminderInput): PlantReminderDecision[] {
  const decisions: PlantReminderDecision[] = []
  for (const profile of input.profiles) {
    if (!input.reachable.has(profile.id)) continue // nothing to push to
    if (!inReminderWindow(profile, input.now, input.windowMinutes)) continue // not their moment

    const localDate = todayIn(profile.timezone, input.now)
    const userSpaces = input.spacesByUser.get(profile.id) ?? []
    const due = userSpaces
      .flatMap((spaceId) => input.plantsBySpace.get(spaceId) ?? [])
      .map((plant) => ({ plant, info: classify(plant, localDate) }))
      .filter(({ info }) => info.notifiable)
      .map(({ plant, info }) => ({ id: plant.id, name: plant.name, spaceId: plant.space_id, daysLate: info.daysLate }))
      .sort((a, b) => b.daysLate - a.daysLate)

    const language = languageOf(profile)
    const showSpaceNames = userSpaces.length > 1
    decisions.push({
      userId: profile.id,
      localDate,
      localMinutes: minutesOfDayIn(profile.timezone, input.now),
      kind: due.length ? 'due' : 'none',
      plants: due,
      language,
      message: due.length
        ? composePlantReminder(
            due.map((entry) => ({
              name: entry.name,
              spaceName: showSpaceNames ? (input.spaceNames.get(entry.spaceId) ?? '?') : undefined,
              daysLate: entry.daysLate,
            })),
            language,
          )
        : null,
    })
  }
  return decisions
}

/**
 * The push for a 'due' decision. `tab: 'plants'` makes the service worker
 * open the plants tab (Tonight), and its Snooze action adds snooze=1, which
 * opens the snooze picker there.
 */
export function plantReminderPayload(decision: PlantReminderDecision) {
  if (!decision.message || !decision.plants.length) return null
  return {
    title: decision.message.title,
    body: decision.message.body,
    lang: decision.language,
    dir: decision.language === 'he' ? 'rtl' : 'ltr',
    // One tag a day: a re-delivery replaces the earlier one in the tray.
    tag: `househero-plants-${decision.localDate}`,
    spaceId: decision.plants[0].spaceId,
    tab: 'plants',
    plantCount: decision.plants.length,
  }
}
