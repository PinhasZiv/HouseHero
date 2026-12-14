import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

// Runs public/sw.js's push and notificationclick handlers for the plant
// reminder (stage 3 of the PlantShare merge): it opens the plants tab, and
// unlike other tab notifications it keeps Snooze, which opens the snooze
// picker there - as PlantShare's reminder did.

const here = import.meta.dirname ?? __dirname
const source = readFileSync(join(here, '..', 'public', 'sw.js'), 'utf8')
const ORIGIN = 'https://pinhasziv.github.io'
const APP = `${ORIGIN}/HouseHero/`

interface Shown {
  title: string
  options: { requireInteraction: boolean; actions: { action: string }[]; data: { url: string }; tag: string; dir: string }
}

function worker() {
  const handlers: Record<string, (event: unknown) => void> = {}
  const shown: Shown[] = []
  const opened: string[] = []
  const self = {
    registration: {
      scope: APP,
      showNotification: async (title: string, options: Shown['options']) => {
        shown.push({ title, options })
      },
    },
    location: new URL(`${APP}sw.js`),
    navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 14) Mobile' },
    addEventListener: (type: string, handler: (event: unknown) => void) => {
      handlers[type] = handler
    },
    skipWaiting() {},
    clients: {
      matchAll: async () => [],
      openWindow: async (url: string) => {
        opened.push(url)
        return null
      },
    },
  }
  runInNewContext(source, { self, caches: {}, fetch: async () => ({}), URL, URLSearchParams, Response, console, setTimeout, clearTimeout, Promise })

  async function push(payload: Record<string, unknown>) {
    let pending: Promise<unknown> = Promise.resolve()
    handlers.push({ data: { json: () => payload }, waitUntil: (p: Promise<unknown>) => (pending = p) })
    await pending
    return shown[shown.length - 1]
  }
  async function tap(shownNotification: Shown, action = '') {
    let pending: Promise<unknown> = Promise.resolve()
    handlers.notificationclick({
      action,
      notification: { close() {}, data: shownNotification.options.data },
      waitUntil: (p: Promise<unknown>) => (pending = p),
    })
    await pending
    return opened[opened.length - 1]
  }
  return { push, tap }
}

const PLANTS = {
  title: 'הגיע הזמן להשקות · צמח אחד',
  body: 'בזיליקום',
  lang: 'he',
  dir: 'rtl',
  tag: 'househero-plants-2026-12-14',
  spaceId: 's1',
  tab: 'plants',
  plantCount: 1,
}

describe('the plant reminder', () => {
  it('stays until dealt with and offers Snooze', async () => {
    const shown = await worker().push(PLANTS)
    expect(shown.title).toBe(PLANTS.title)
    expect(shown.options.requireInteraction).toBe(true)
    expect(shown.options.actions.map((a) => a.action)).toEqual(['open', 'snooze'])
    expect(shown.options.tag).toBe('househero-plants-2026-12-14')
  })

  it('opens the plants tab of its home', async () => {
    const sw = worker()
    expect(await sw.tap(await sw.push(PLANTS))).toBe(`${APP}?space=s1&tab=plants`)
  })

  it("its Snooze action opens the plants tab's snooze picker", async () => {
    const sw = worker()
    expect(await sw.tap(await sw.push(PLANTS), 'snooze')).toBe(`${APP}?space=s1&tab=plants&snooze=1`)
  })

  it('leaves other tab notifications informational', async () => {
    const shown = await worker().push({ title: 'סיכום שבועי', body: '', tab: 'stats' })
    expect(shown.options.requireInteraction).toBe(false)
    expect(shown.options.actions.map((a) => a.action)).toEqual(['open'])
  })
})
