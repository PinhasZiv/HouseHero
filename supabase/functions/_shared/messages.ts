// The wording of task reminders, in both languages.
//
// This is the only part of the app someone sees without opening it, so it
// follows the language they picked in Settings rather than defaulting to one.
// The app records that choice on the profile precisely so this file can read
// it hours later, with no browser involved.

export type Language = 'he' | 'en'

export function isLanguage(value: unknown): value is Language {
  return value === 'he' || value === 'en'
}

/** "יום" / "יומיים" / "3 ימים", or "1 day" / "3 days". */
function days(count: number, language: Language): string {
  const n = Math.abs(count)
  if (language === 'en') return n === 1 ? '1 day' : `${n} days`
  if (n === 1) return 'יום'
  if (n === 2) return 'יומיים'
  return `${n} ימים`
}

function tasksWord(count: number, language: Language): string {
  if (language === 'en') return count === 1 ? '1 task' : `${count} tasks`
  return count === 1 ? 'משימה אחת' : `${count} משימות`
}

export interface DueEntry {
  name: string
  spaceName?: string
  daysLate: number
}

const MAX_NAMES_IN_BODY = 4

/** Turns a person's due/overdue list into the two lines of a notification. */
export function composeReminder(
  entries: DueEntry[],
  language: Language,
): { title: string; body: string } {
  const worstLate = Math.max(...entries.map((entry) => entry.daysLate))
  const count = entries.length

  const title =
    language === 'he'
      ? worstLate > 0
        ? `איחור של ${days(worstLate, 'he')} · ${tasksWord(count, 'he')}`
        : `הגיע הזמן למשימה · ${tasksWord(count, 'he')}`
      : worstLate > 0
        ? `${days(worstLate, 'en')} late · ${tasksWord(count, 'en')}`
        : `Time for a task · ${tasksWord(count, 'en')}`

  // The title already states the group's worst lateness ("2 days late · 3
  // tasks"). Repeating that same number on every line - or the only line,
  // for a single task - adds nothing; a per-task "(N days late)" only earns
  // its place in the body when the tasks are not all equally late, so each
  // line can be told apart from the others.
  const needsPerEntryLateness = count > 1 && entries.some((entry) => entry.daysLate !== worstLate)

  const described = entries.slice(0, MAX_NAMES_IN_BODY).map((entry) => {
    const where = entry.spaceName ? `${entry.spaceName}: ` : ''
    const lateness =
      needsPerEntryLateness && entry.daysLate > 0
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

/** A time-limited task's own reminder, inside its window - `untilTime` is
 *  already formatted in the recipient's own timezone ("20:00"), since this
 *  file stays pure and leaves timezone conversion to the caller. */
export function composeTimeLimitedReminder(
  taskName: string,
  untilTime: string,
  language: Language,
): { title: string; body: string } {
  if (language === 'en') {
    return { title: taskName, body: `Still open - valid until ${untilTime}` }
  }
  return { title: taskName, body: `עדיין פתוחה · בתוקף עד ${untilTime}` }
}

export const TEST_NOTIFICATION: Record<Language, { title: string; body: string }> = {
  he: {
    title: 'HouseHero מוכן',
    body: 'ההתראות עובדות. בדיוק כזאת תגיע כשמשימה שלך תגיע לזמן שהוגדר לה.',
  },
  en: {
    title: 'HouseHero is set up',
    body: 'Notifications work. You will get one like this when a task of yours is due.',
  },
}

/** To everyone else in the space when someone asks to redeem a reward - one of
 *  them has to approve it, and until now nobody found out unless they happened
 *  to open the Rewards tab. */
export function composeRedemptionRequest(
  rewardTitle: string,
  cost: number,
  byName: string | null,
  language: Language,
): { title: string; body: string } {
  if (language === 'en') {
    return {
      title: 'A reward is waiting for approval',
      body: `${byName ?? 'Someone'} asked for "${rewardTitle}" (${cost} points).`,
    }
  }
  return {
    title: 'בקשה לתגמול מחכה לאישור',
    body: `${byName ?? 'מישהו'} ביקש/ה את "${rewardTitle}" (${cost} נק').`,
  }
}

/** To the requester once someone else approves or rejects their request. */
export function composeRedemptionDecision(
  rewardTitle: string,
  approved: boolean,
  byName: string | null,
  language: Language,
): { title: string; body: string } {
  if (language === 'en') {
    return approved
      ? { title: 'Reward approved!', body: `${byName ?? 'Someone'} approved "${rewardTitle}". Enjoy!` }
      : { title: 'Reward request declined', body: `${byName ?? 'Someone'} declined "${rewardTitle}".` }
  }
  return approved
    ? { title: 'התגמול אושר!', body: `${byName ?? 'מישהו'} אישר/ה את "${rewardTitle}". תהנה/י!` }
    : { title: 'הבקשה לתגמול נדחתה', body: `${byName ?? 'מישהו'} דחה/תה את "${rewardTitle}".` }
}

/**
 * The one-shot push sent the moment a task is assigned to someone specific -
 * separate from composeReminder, which only fires later, at the task's own
 * due time. `byName` is best-effort (the person who did the assigning may
 * have no display name or email on file) and simply drops from the sentence
 * when unknown, rather than falling back to a placeholder like "Someone".
 */
export function composeAssignment(
  taskName: string,
  byName: string | null,
  language: Language,
): { title: string; body: string } {
  if (language === 'en') {
    return {
      title: 'A task was assigned to you',
      body: byName ? `${byName} assigned you "${taskName}".` : `You were assigned "${taskName}".`,
    }
  }
  return {
    title: 'שויכה לך משימה',
    body: byName ? `${byName} שייך/ה לך את "${taskName}".` : `שויכה לך המשימה "${taskName}".`,
  }
}

/** The quiet notification that replaces a reminder after its "Done" button:
 *  what happened, so nobody wonders whether the tap counted. */
export function composeDoneFromPush(
  outcome: { status: 'done'; title: string; points: number } | { status: 'already_handled' } | { status: 'failed' },
  language: Language,
): { title: string; body: string } {
  if (outcome.status === 'done') {
    return language === 'en'
      ? { title: `${outcome.title} - done`, body: `+${outcome.points} points` }
      : { title: `${outcome.title} סומנה`, body: `+${outcome.points} נקודות` }
  }
  if (outcome.status === 'already_handled') {
    return language === 'en'
      ? { title: 'Already taken care of', body: 'This task was done or moved since the reminder. Nothing changed.' }
      : { title: 'כבר טופל', body: 'המשימה בוצעה או הוזזה מאז התזכורת. שום דבר לא השתנה.' }
  }
  return language === 'en'
    ? { title: 'Could not mark it done', body: 'Open the app to mark it there.' }
    : { title: 'לא הצלחתי לסמן', body: 'אפשר לפתוח את האפליקציה ולסמן שם.' }
}
