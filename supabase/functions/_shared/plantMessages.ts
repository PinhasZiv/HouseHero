// The wording of the evening plant reminder, in both languages.
//
// Moved from PlantShare (supabase/functions/_shared/messages.ts, its
// composeReminder) unchanged, so the notification reads exactly as it did in
// PlantShare. plantMessages.test.ts pins the wording with PlantShare's own
// cases.

import type { Language } from './messages.ts'

/** "יום" / "יומיים" / "3 ימים", or "1 day" / "3 days". */
function days(count: number, language: Language): string {
  const n = Math.abs(count)
  if (language === 'en') return n === 1 ? '1 day' : `${n} days`
  if (n === 1) return 'יום'
  if (n === 2) return 'יומיים'
  return `${n} ימים`
}

function plants(count: number, language: Language): string {
  if (language === 'en') return count === 1 ? '1 plant' : `${count} plants`
  return count === 1 ? 'צמח אחד' : `${count} צמחים`
}

export interface PlantDueEntry {
  name: string
  spaceName?: string
  daysLate: number
}

const MAX_NAMES_IN_BODY = 4

/** Turns a person's overdue plants into the two lines of a notification. */
export function composePlantReminder(
  entries: PlantDueEntry[],
  language: Language,
): { title: string; body: string } {
  const worstLate = Math.max(...entries.map((entry) => entry.daysLate))
  const count = entries.length

  const title =
    language === 'he'
      ? worstLate > 0
        ? `איחור של ${days(worstLate, 'he')} · ${plants(count, 'he')}`
        : `הגיע הזמן להשקות · ${plants(count, 'he')}`
      : worstLate > 0
        ? `${days(worstLate, 'en')} late · ${plants(count, 'en')}`
        : `Time to water · ${plants(count, 'en')}`

  const described = entries.slice(0, MAX_NAMES_IN_BODY).map((entry) => {
    const where = entry.spaceName ? `${entry.spaceName}: ` : ''
    const lateness =
      entry.daysLate > 0
        ? language === 'he'
          ? ` (${days(entry.daysLate, 'he')} איחור)`
          : ` (${days(entry.daysLate, 'en')} late)`
        : ''
    return `${where}${entry.name}${lateness}`
  })

  const remaining = count - described.length
  const more = language === 'he' ? `ועוד ${remaining}` : `+${remaining} more`
  const body = remaining > 0 ? `${described.join(', ')} ${more}` : described.join(', ')

  return { title, body }
}
