// Three small drawings for the app's empty and finished moments. Colours
// come from the stylesheet (.illustration-*), so both themes draw them.
// Decorative: each is hidden from screen readers, and the words next to it
// say what matters.

interface IllustrationProps {
  size?: number
}

/** A tidy house with a sparkle - nothing waiting, or the day just closed. */
export function CleanHouse({ size = 96 }: IllustrationProps) {
  return (
    <svg className="illustration" width={size} height={size} viewBox="0 0 96 96" aria-hidden="true" focusable="false">
      <circle className="illustration-base" cx="48" cy="52" r="40" />
      <path className="illustration-main" d="M24 50 48 30l24 20v24a4 4 0 0 1-4 4H28a4 4 0 0 1-4-4Z" />
      <path className="illustration-light" d="M42 78V62a6 6 0 0 1 12 0v16Z" />
      <path className="illustration-line" d="M18 52 48 26l30 26" />
      <path className="illustration-line" d="M74 14v8M70 18h8M16 24v6M13 27h6" />
    </svg>
  )
}

/** A pot with two leaves - a garden with nothing in it yet. */
export function HappyPlant({ size = 96 }: IllustrationProps) {
  return (
    <svg className="illustration" width={size} height={size} viewBox="0 0 96 96" aria-hidden="true" focusable="false">
      <circle className="illustration-base" cx="48" cy="52" r="40" />
      <path className="illustration-leaf" d="M47 52c-14 0-22-8-22-20 12 0 22 6 22 20Z" />
      <path className="illustration-leaf" d="M49 48c0-14 8-22 20-22 0 12-6 22-20 22Z" />
      <path className="illustration-line" d="M48 60V40" />
      <path className="illustration-main" d="M32 60h32l-4 18a4 4 0 0 1-4 3H40a4 4 0 0 1-4-3Z" />
    </svg>
  )
}

/** A cup - rewards to save up for. */
export function Trophy({ size = 96 }: IllustrationProps) {
  return (
    <svg className="illustration" width={size} height={size} viewBox="0 0 96 96" aria-hidden="true" focusable="false">
      <circle className="illustration-base" cx="48" cy="52" r="40" />
      <path className="illustration-main" d="M32 24h32v14a16 16 0 0 1-32 0Z" />
      <path className="illustration-line" d="M32 30H22a10 10 0 0 0 10 12M64 30h10a10 10 0 0 1-10 12" />
      <path className="illustration-main" d="M44 54h8v10h-8Z" />
      <path className="illustration-line" d="M36 74h24M40 66h16v8H40Z" />
    </svg>
  )
}
