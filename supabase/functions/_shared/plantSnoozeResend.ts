// Deciding which expired plant snoozes deserve a fresh push. Moved from
// PlantShare (supabase/functions/_shared/snoozeResend.ts) unchanged apart from
// the names, beside HouseHero's own task version (snoozeResend.ts).

import { classify, type DuePlant } from './plantDue.ts'
import type { Language } from './messages.ts'
import { composePlantReminder } from './plantMessages.ts'

export interface ExpiredPlantSnooze {
  plantId: string
  userId: string
}

export interface SnoozePlant extends DuePlant {
  id: string
  name: string
  space_id: string
}

export type PlantSnoozeOutcome =
  | {
      kind: 'resend'
      plantId: string
      userId: string
      language: Language
      daysLate: number
      title: string
      body: string
    }
  // The plant was watered, deleted, or is past the late-warning cutoff since
  // it was snoozed - nothing to send, the snooze row is just stale.
  | { kind: 'stale'; plantId: string; userId: string }

export function planPlantSnoozeOutcomes(
  expired: ExpiredPlantSnooze[],
  plantsById: Map<string, SnoozePlant>,
  localDateForUser: (userId: string) => string | null,
  languageForUser: (userId: string) => Language,
): PlantSnoozeOutcome[] {
  return expired.map((snooze) => {
    const plant = plantsById.get(snooze.plantId)
    const localDate = plant ? localDateForUser(snooze.userId) : null
    const info = plant && localDate ? classify(plant, localDate) : null

    if (!plant || !localDate || !info?.notifiable) {
      return { kind: 'stale', plantId: snooze.plantId, userId: snooze.userId }
    }

    const language = languageForUser(snooze.userId)
    const { title, body } = composePlantReminder([{ name: plant.name, daysLate: info.daysLate }], language)
    return {
      kind: 'resend',
      plantId: snooze.plantId,
      userId: snooze.userId,
      language,
      daysLate: info.daysLate,
      title,
      body,
    }
  })
}

/** The push for a snooze that ran out, opening the plants tab like the evening one. */
export function plantSnoozePayload(outcome: Extract<PlantSnoozeOutcome, { kind: 'resend' }>, spaceId: string | null) {
  return {
    title: outcome.title,
    body: outcome.body,
    lang: outcome.language,
    dir: outcome.language === 'he' ? 'rtl' : 'ltr',
    tag: `househero-plants-snooze-${outcome.plantId}`,
    spaceId,
    tab: 'plants',
    plantCount: 1,
  }
}
