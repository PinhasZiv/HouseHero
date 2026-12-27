import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Every pair of a text colour and the background it is drawn on, in both
// themes, must reach WCAG AA for normal text: 4.5:1. The e2e axe run checks
// the screens it opens; this checks every pair the tokens make possible,
// so a palette change can't slip a failing one past a screen axe never sees.

const css = readFileSync(join(import.meta.dirname ?? __dirname, 'tokens.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const darkStart = css.indexOf(":root[data-theme='dark']")

function read(block: string): Map<string, string> {
  return new Map([...block.matchAll(/(--[a-z0-9-]+)\s*:\s*(#[0-9a-f]{6})\s*;/gi)].map((m) => [m[1], m[2].toLowerCase()]))
}

const light = read(css.slice(0, darkStart))
const dark = new Map([...light, ...read(css.slice(darkStart))])

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  const channel = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

function contrast(a: string, b: string): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (high + 0.05) / (low + 0.05)
}

// [text, background] - every way the stylesheets put one on the other.
const PAIRS: [string, string][] = [
  ['--text', '--bg'],
  ['--text', '--surface'],
  ['--text', '--surface-2'],
  ['--text', '--accent-soft'],
  ['--text-muted', '--bg'],
  ['--text-muted', '--surface'],
  ['--text-muted', '--surface-2'],
  ['--accent', '--bg'],
  ['--accent', '--surface'],
  ['--accent', '--accent-soft'],
  ['--accent-strong', '--accent-soft'],
  ['--on-accent', '--accent'],
  ['--late', '--surface'],
  ['--late', '--late-soft'],
  ['--late-strong', '--late-soft'],
  ['--text', '--late-soft'],
  ['--on-late', '--late'],
  ['--due', '--surface'],
  ['--due', '--due-soft'],
  ['--gold', '--gold-soft'],
  ['--away', '--surface'],
  ['--away', '--away-soft'],
  ['--success', '--surface'],
  ['--success-mark', '--success-mark-soft'],
  ['--water', '--surface'],
  ['--done', '--surface'],
  ['--toast-text', '--toast-bg'],
  ['--toast-action', '--toast-bg'],
  ['--toast-text', '--toast-error-bg'],
  // Today's header sits on the band of the hour, at its strongest colour.
  ...['morning', 'noon', 'evening', 'night'].flatMap((phase) =>
    ['--text', '--text-muted', '--late', '--accent'].map((text): [string, string] => [text, `--phase-${phase}-from`]),
  ),
]

describe('contrast', () => {
  it('measures the WCAG examples right', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 1)
    expect(contrast('#ffffff', '#ffffff')).toBeCloseTo(1, 5)
    expect(contrast('#767676', '#ffffff')).toBeCloseTo(4.54, 2)
  })

  for (const [theme, values] of [['light', light], ['dark', dark]] as const) {
    it.each(PAIRS)(`${theme}: %s on %s reaches 4.5:1`, (text, background) => {
      const fg = values.get(text)
      const bg = values.get(background)
      expect(fg, `${text} is not a plain colour in tokens.css`).toBeDefined()
      expect(bg, `${background} is not a plain colour in tokens.css`).toBeDefined()
      expect(contrast(fg!, bg!)).toBeGreaterThanOrEqual(4.5)
    })
  }

  it('keeps the bright brand colours off text', () => {
    // Decoration only: coral on the cream page would read at about 3:1.
    expect(contrast(light.get('--accent-bright')!, light.get('--bg')!)).toBeLessThan(4.5)
    const styles = readFileSync(join(import.meta.dirname ?? __dirname, '..', 'styles.css'), 'utf8')
    expect(styles).not.toMatch(/(?<![-\w])color:\s*var\(--(accent-bright|sage)\)/)
  })
})
