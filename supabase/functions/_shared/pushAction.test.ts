import { describe, expect, it } from 'vitest'
import { signActionToken, TOKEN_TTL_SECONDS, verifyActionToken } from './pushAction.ts'
import { base64UrlDecode, base64UrlEncode } from './webpush.ts'

const SECRET = 'cron-secret-from-app-config'
const USER = '11111111-1111-4111-8111-111111111111'
const TASK = '22222222-2222-4222-8222-222222222222'
const NOW = new Date('2026-12-19T18:00:00Z')

function sign(now = NOW) {
  return signActionToken(SECRET, { userId: USER, taskId: TASK, dueDate: '2026-12-19' }, now)
}

describe('push action token', () => {
  it('round-trips who, which task and which due date', async () => {
    const result = await verifyActionToken(SECRET, await sign(), NOW)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.claims).toMatchObject({ u: USER, t: TASK, d: '2026-12-19' })
    expect(result.claims.e).toBe(NOW.getTime() / 1000 + TOKEN_TTL_SECONDS)
  })

  it('gives every token its own id', async () => {
    const [a, b] = await Promise.all([sign(), sign()])
    const ids = await Promise.all([a, b].map(async (token) => {
      const result = await verifyActionToken(SECRET, token, NOW)
      return result.ok ? result.claims.j : null
    }))
    expect(ids[0]).not.toBeNull()
    expect(ids[0]).not.toBe(ids[1])
  })

  it('refuses a token signed with another secret', async () => {
    const token = await signActionToken('someone else', { userId: USER, taskId: TASK, dueDate: '2026-12-19' }, NOW)
    expect(await verifyActionToken(SECRET, token, NOW)).toEqual({ ok: false, reason: 'invalid' })
  })

  it('refuses a token whose claims were changed, even with a valid-looking signature', async () => {
    const [body, signature] = (await sign()).split('.')
    const claims = JSON.parse(new TextDecoder().decode(base64UrlDecode(body)))
    claims.u = '33333333-3333-4333-8333-333333333333'
    const forged = `${base64UrlEncode(new TextEncoder().encode(JSON.stringify(claims)))}.${signature}`
    expect(await verifyActionToken(SECRET, forged, NOW)).toEqual({ ok: false, reason: 'invalid' })
  })

  it('refuses an expired token, but only after checking its signature', async () => {
    const token = await sign()
    const later = new Date(NOW.getTime() + TOKEN_TTL_SECONDS * 1000)
    expect(await verifyActionToken(SECRET, token, later)).toEqual({ ok: false, reason: 'expired' })
    expect(await verifyActionToken('wrong', token, later)).toEqual({ ok: false, reason: 'invalid' })
    const justBefore = new Date(later.getTime() - 1000)
    expect((await verifyActionToken(SECRET, token, justBefore)).ok).toBe(true)
  })

  it('refuses anything that is not a token', async () => {
    for (const junk of [undefined, null, 42, '', 'abc', 'a.b.c', '.', 'x'.repeat(2000), '@@@.###']) {
      expect(await verifyActionToken(SECRET, junk, NOW)).toEqual({ ok: false, reason: 'invalid' })
    }
  })

  it('refuses correctly signed claims that are not well formed', async () => {
    // Signs arbitrary claims the same way the module does, to test the shape check alone.
    const encoder = new TextEncoder()
    const base = await crypto.subtle.importKey('raw', encoder.encode(SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    const derived = new Uint8Array(await crypto.subtle.sign('HMAC', base, encoder.encode('househero push action v1')))
    const key = await crypto.subtle.importKey('raw', derived, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    const body = base64UrlEncode(encoder.encode(JSON.stringify({ u: 'not-a-uuid', t: TASK, d: '2026-12-19', e: 2e9, j: 'x'.repeat(22) })))
    const signature = base64UrlEncode(new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(body))))
    expect(await verifyActionToken(SECRET, `${body}.${signature}`, NOW)).toEqual({ ok: false, reason: 'invalid' })
  })
})
