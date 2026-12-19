// Press-and-hold, for the one place it is used: holding a task's checkbox
// opens "who did this?" instead of marking it done for yourself.
//
// Kept apart from React so the timing can be tested with fake timers. The
// click that follows a long press must not also count as a tap, so the
// press remembers that it fired until the click asks.

export const LONG_PRESS_MS = 500

export interface LongPress {
  start: () => void
  cancel: () => void
  /** True once if a long press just fired - the click right after it is
   *  part of the same gesture, not a second action. */
  consumeFired: () => boolean
}

export function createLongPress(onLong: () => void, delay = LONG_PRESS_MS): LongPress {
  let timer: ReturnType<typeof setTimeout> | null = null
  let fired = false

  function cancel() {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }

  return {
    start() {
      cancel()
      fired = false
      timer = setTimeout(() => {
        timer = null
        fired = true
        onLong()
      }, delay)
    },
    cancel,
    consumeFired() {
      const was = fired
      fired = false
      return was
    },
  }
}
