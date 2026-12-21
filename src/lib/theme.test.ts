import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveTheme } from './theme'

const root = join(import.meta.dirname ?? __dirname, '..', '..')

describe('theme', () => {
  it('follows the phone unless one was chosen', () => {
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false)).toBe('light')
    expect(resolveTheme('light', true)).toBe('light')
    expect(resolveTheme('dark', false)).toBe('dark')
  })

  it("colours the phone's bars with each theme's own background", () => {
    const tokens = readFileSync(join(root, 'src/styles/tokens.css'), 'utf8')
    const source = readFileSync(join(root, 'src/lib/theme.ts'), 'utf8')
    const backgrounds = [...tokens.matchAll(/--bg: (#[0-9a-f]{6});/g)].map((match) => match[1])
    expect(source).toContain(`light: '${backgrounds[0]}', dark: '${backgrounds[1]}'`)
  })
})
