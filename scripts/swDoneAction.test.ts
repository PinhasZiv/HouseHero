import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

// Runs public/sw.js's push and notificationclick handlers for the "Done"
// button (stage 5): it shows only on a reminder about one task, it posts the
// push's token to complete-from-push and nowhere else, and it leaves a quiet
// note saying what happened.

const here = import.meta.dirname ?? __dirname
const source = readFileSync(join(here, '..', 'public', 'sw.js'), 'utf8')
const ORIGIN = 'https://pinhasziv.github.io'
const APP = `${ORIGIN}/HouseHero/`
const DONE_URL = 'https://axamojjnbhygnclqihhe.supabase.co/functions/v1/complete-from-push'

interface Shown {
  title: string
  options: Record<string, unknown> & { actions?: { action: string; title: string }[]; data: Record<string, unknown> }
}

type Reply = { status: number; body: unknown } | 'offline'

function worker(reply: Reply = { status: 200, body: { status: 'done', title: 'ניקוי מקלחת סומנה', body: '+10 נקודות' } }) {
  const handlers: Record<string, (event: unknown) => void> = {}
  const shown: Shown[] = []
  const opened: string[] = []
  const posted: { url: string; body: unknown }[] = []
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
  const fetch = async (url: string, init: { body?: string } = {}) => {
    posted.push({ url, body: init.body ? JSON.parse(init.body) : null })
    if (reply === 'offline') throw new TypeError('Failed to fetch')
    return { status: reply.status, ok: reply.status < 300, json: async () => reply.body }
  }
  runInNewContext(source, { self, caches: {}, fetch, URL, URLSearchParams, Response, console, setTimeout, clearTimeout, Promise, JSON })

  async function push(payload: Record<string, unknown>) {
    let pending: Promise<unknown> = Promise.resolve()
    handlers.push({ data: { json: () => payload }, waitUntil: (p: Promise<unknown>) => (pending = p) })
    await pending
    return shown[shown.length - 1]
  }
  async function tap(notification: Shown, action = '') {
    let pending: Promise<unknown> = Promise.resolve()
    handlers.notificationclick({
      action,
      notification: { close() {}, data: notification.options.data },
      waitUntil: (p: Promise<unknown>) => (pending = p),
    })
    await pending
  }
  return { push, tap, shown, opened, posted }
}

const ONE_TASK = {
  title: 'ניקוי מקלחת',
  body: 'היום',
  lang: 'he',
  dir: 'rtl',
  tag: 'househero-2026-12-19',
  spaceId: 'space-1',
  taskId: 'task-1',
  taskCount: 1,
  actionToken: 'signed.token',
  doneUrl: DONE_URL,
}

const actions = (n: Shown) => (n.options.actions ?? []).map((a) => a.action)

describe('the "Done" button on a reminder', () => {
  it('shows "Done" and "Snooze" on a reminder about one task', async () => {
    const sw = worker()
    const n = await sw.push(ONE_TASK)
    expect(actions(n)).toEqual(['done', 'snooze'])
    expect(n.options.actions?.[0].title).toBe('בוצע')
  })

  it('keeps "Open list" when the push carries no token - several tasks, or an old server', async () => {
    const sw = worker()
    const { actionToken: _token, doneUrl: _url, ...withoutToken } = ONE_TASK
    expect(actions(await sw.push({ ...withoutToken, taskId: undefined, taskCount: 3 }))).toEqual(['open', 'snooze'])
    expect(actions(await sw.push(withoutToken))).toEqual(['open', 'snooze'])
  })

  it('never offers "Done" for an address other than complete-from-push over https', async () => {
    const sw = worker()
    for (const doneUrl of [
      'https://example.com/steal',
      'http://axamojjnbhygnclqihhe.supabase.co/functions/v1/complete-from-push',
      `${DONE_URL}?next=https://example.com`,
      'javascript:alert(1)',
    ]) {
      expect(actions(await sw.push({ ...ONE_TASK, doneUrl }))).toEqual(['open', 'snooze'])
    }
  })

  it('does not offer "Done" on news like a reward request', async () => {
    const sw = worker()
    expect(actions(await sw.push({ ...ONE_TASK, tab: 'rewards' }))).toEqual(['open'])
  })

  it('posts the token, opens nothing, and leaves a quiet note with the points', async () => {
    const sw = worker()
    await sw.tap(await sw.push(ONE_TASK), 'done')
    expect(sw.posted).toEqual([{ url: DONE_URL, body: { token: 'signed.token' } }])
    expect(sw.opened).toEqual([])
    const note = sw.shown[sw.shown.length - 1]
    expect(note.title).toBe('ניקוי מקלחת סומנה')
    expect(note.options).toMatchObject({ body: '+10 נקודות', silent: true, requireInteraction: false, tag: ONE_TASK.tag, dir: 'rtl' })
    expect(note.options.actions).toBeUndefined()
  })

  it('says the button was already used when the server answers 409', async () => {
    const sw = worker({ status: 409, body: { error: 'used' } })
    await sw.tap(await sw.push(ONE_TASK), 'done')
    expect(sw.shown[sw.shown.length - 1].title).toBe('כבר טופל')
  })

  it('points to the app when the token is refused or the phone is offline', async () => {
    for (const reply of [{ status: 401, body: { error: 'expired' } }, 'offline'] as Reply[]) {
      const sw = worker(reply)
      await sw.tap(await sw.push({ ...ONE_TASK, lang: 'en', dir: 'ltr' }), 'done')
      const note = sw.shown[sw.shown.length - 1]
      expect(note.title).toBe('Could not mark it done')
      expect(note.options.silent).toBe(true)
    }
  })

  it('tapping the notification itself still opens the task, and sends nothing', async () => {
    const sw = worker()
    await sw.tap(await sw.push(ONE_TASK))
    expect(sw.posted).toEqual([])
    expect(sw.opened[0]).toContain('task=task-1')
  })
})
