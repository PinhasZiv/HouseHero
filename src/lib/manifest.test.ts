import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { routeFromParam } from './navigation'

// The home-screen shortcuts (a long press on the app icon) are plain links
// into the app - each must open somewhere the app actually handles.

const manifest = JSON.parse(
  readFileSync(join(import.meta.dirname ?? __dirname, '..', '..', 'public', 'manifest.webmanifest'), 'utf8'),
) as { shortcuts: { name: string; url: string }[] }

describe('manifest shortcuts', () => {
  it('offers a new task and tonight\'s plants', () => {
    expect(manifest.shortcuts.map((shortcut) => shortcut.url)).toEqual(['./?add=1', './?tab=plants'])
  })

  it('every ?tab= shortcut lands on that tab, not the Today fallback', () => {
    for (const { url } of manifest.shortcuts) {
      const tab = new URL(url, 'https://example.com/').searchParams.get('tab')
      if (tab) expect(routeFromParam(tab).tab).toBe(tab)
    }
  })

  it('names every shortcut', () => {
    for (const shortcut of manifest.shortcuts) expect(shortcut.name.length).toBeGreaterThan(0)
  })
})
