// Light, dark, or whatever the phone is set to. The page always carries the
// resolved theme as <html data-theme>, which is all the stylesheet reads. The
// script in index.html sets it before the first paint; this keeps it right
// afterwards. Kept on the device, not the account: a tablet on the kitchen
// wall and a phone in bed can differ.

export const THEME_CHOICES = ['system', 'light', 'dark'] as const
export type ThemeChoice = (typeof THEME_CHOICES)[number]

const KEY = 'househero.theme'
const DARK_QUERY = '(prefers-color-scheme: dark)'

/** --bg of each theme, for the phone's own bars around the app. */
const BAR = { light: '#faf7f2', dark: '#14172b' } as const

export function resolveTheme(choice: ThemeChoice, systemDark: boolean): 'light' | 'dark' {
  if (choice === 'system') return systemDark ? 'dark' : 'light'
  return choice
}

export function readThemeChoice(): ThemeChoice {
  try {
    const saved = localStorage.getItem(KEY)
    return saved === 'light' || saved === 'dark' ? saved : 'system'
  } catch {
    return 'system'
  }
}

function apply(choice: ThemeChoice) {
  const theme = resolveTheme(choice, window.matchMedia(DARK_QUERY).matches)
  document.documentElement.dataset.theme = theme
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) meta.content = BAR[theme]
}

// What was picked while the page is open, so a blocked storage only loses the
// choice on the next visit.
let current: ThemeChoice | null = null

export function chooseTheme(choice: ThemeChoice) {
  current = choice
  try {
    localStorage.setItem(KEY, choice)
  } catch {
    // Storage blocked; it still applies until the page closes.
  }
  apply(choice)
}

/** Applies the saved choice and follows the phone when it switches. */
export function startTheme() {
  apply(readThemeChoice())
  window.matchMedia(DARK_QUERY).addEventListener('change', () => apply(current ?? readThemeChoice()))
}
