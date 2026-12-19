// Which of a task card's secondary actions sit on the card and which go
// behind its "more" button.
//
// Putting back something that was put off (resume a snooze, undo a skip) is
// what that card is about, so it stays in sight. Everything else (snooze,
// skip, cancel, duplicate, edit) is occasional: one of them alone fits on the
// card, two or more go into one menu, so a list of cards reads as tasks and
// not as rows of buttons.

export type CardActionId = 'resume' | 'undoSkip' | 'snooze' | 'skip' | 'cancel' | 'duplicate' | 'edit'

const ALWAYS_INLINE: CardActionId[] = ['resume', 'undoSkip']

/** The order they appear in, on the card or in the menu. */
export const CARD_ACTION_ORDER: CardActionId[] = ['resume', 'undoSkip', 'snooze', 'skip', 'cancel', 'duplicate', 'edit']

export function splitCardActions(available: CardActionId[]): { inline: CardActionId[]; menu: CardActionId[] } {
  const sorted = CARD_ACTION_ORDER.filter((id) => available.includes(id))
  const pinned = sorted.filter((id) => ALWAYS_INLINE.includes(id))
  const rest = sorted.filter((id) => !ALWAYS_INLINE.includes(id))
  if (rest.length <= 1) return { inline: [...pinned, ...rest], menu: [] }
  return { inline: pinned, menu: rest }
}
