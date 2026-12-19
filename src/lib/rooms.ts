// Rooms and durations for tasks (0022_task_room_duration.sql).
//
// A room is where a chore happens: it colours the card and groups the list.
// A duration is a rough guess of the time it takes, in minutes: Today uses
// it for "I have a few minutes", and it suggests the task's points.

export const ROOMS = ['kitchen', 'bathroom', 'living', 'bedroom', 'laundry', 'outside', 'general'] as const
export type Room = (typeof ROOMS)[number]

export function isRoom(value: unknown): value is Room {
  return typeof value === 'string' && (ROOMS as readonly string[]).includes(value)
}

/** The choices the form offers. Anything else is still allowed (1-480). */
export const DURATION_PRESETS = [5, 15, 30, 60] as const

// Words that point to a room, in Hebrew and English. Matched against whole
// words and word starts, so "כלים" finds "לשטוף כלים" and "dish" finds
// "dishes". The first room with a match wins, in this order - "laundry" is
// checked before "bathroom", so "כביסה" goes to laundry even in a bathroom.
const KEYWORDS: [Room, string[]][] = [
  ['laundry', ['כביסה', 'כביסות', 'מכונת כביסה', 'מייבש', 'לקפל', 'גיהוץ', 'laundry', 'washing', 'dryer', 'fold', 'iron']],
  ['kitchen', ['כלים', 'מדיח', 'מטבח', 'כיריים', 'תנור', 'מקרר', 'בישול', 'לבשל', 'ארוחה', 'dish', 'kitchen', 'stove', 'oven', 'fridge', 'cook', 'dinner']],
  ['bathroom', ['מקלחת', 'אמבטיה', 'שירותים', 'אסלה', 'כיור', 'bathroom', 'shower', 'toilet', 'bath', 'sink']],
  ['bedroom', ['מצעים', 'מיטה', 'חדר שינה', 'ארון בגדים', 'sheets', 'bed', 'bedroom', 'wardrobe']],
  ['living', ['סלון', 'ספה', 'שטיח', 'living', 'sofa', 'couch', 'rug']],
  ['outside', ['זבל', 'פח', 'מרפסת', 'חצר', 'גינה', 'רכב', 'אוטו', 'מחזור', 'trash', 'garbage', 'bin', 'balcony', 'yard', 'garden', 'car', 'recycl']],
]

/** A first guess at a task's room from its name - only ever a suggestion the
 *  form shows pre-selected, never saved without the person keeping it. */
export function guessRoom(title: string): Room | null {
  const text = ` ${title.toLowerCase()} `
  for (const [room, words] of KEYWORDS) {
    // A Hebrew word often carries a one-letter prefix (ה, ל, ב, ו), so it
    // may start one letter into a word.
    if (words.some((word) => new RegExp(`[\\s(]([הלבומשכ])?${escape(word)}`).test(text))) return room
  }
  return null
}

function escape(word: string): string {
  return word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Points that fit a duration: a few minutes earn a little, an hour earns
 *  a lot. Only a starting value - the form keeps whatever the person types. */
export function pointsForDuration(minutes: number): number {
  if (minutes <= 5) return 5
  if (minutes <= 15) return 10
  if (minutes <= 30) return 20
  if (minutes <= 60) return 40
  return 60
}
