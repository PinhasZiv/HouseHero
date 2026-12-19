// The one-time token behind a notification's "Done" button.
//
// The service worker that receives a push has no session, so it cannot call
// complete_task as the person. Instead send-reminders puts a signed token in
// the push itself, naming who it was sent to, which task, and the due date it
// was about; complete-from-push checks the signature and the expiry, then
// marks the task done as that person. Each token carries its own id, and
// push_action_tokens records the ids already used, so a token works once.
//
// The signing key is derived from app_config.cron_secret, which only the
// service role can read, with a label of its own - so the token key can never
// be mistaken for the cron secret, and there is no new secret to set up.

import { base64UrlDecode, base64UrlEncode } from './webpush.ts'

/** A token is good for a day: long enough for a reminder left in the tray
 *  overnight, short enough that an old one is of no use to anyone. */
export const TOKEN_TTL_SECONDS = 24 * 60 * 60

const KEY_LABEL = 'househero push action v1'

export interface ActionClaims {
  /** user id the notification was sent to */
  u: string
  /** task id */
  t: string
  /** the task's due_date when the notification went out, YYYY-MM-DD */
  d: string
  /** expiry, seconds since the epoch */
  e: number
  /** this token's own id, for single use */
  j: string
}

export type VerifyResult = { ok: true; claims: ActionClaims } | { ok: false; reason: 'invalid' | 'expired' }

const encoder = new TextEncoder()

async function hmacKey(secret: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const derived = new Uint8Array(await crypto.subtle.sign('HMAC', base, encoder.encode(KEY_LABEL)))
  return crypto.subtle.importKey('raw', derived, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
}

function randomId(): string {
  return base64UrlEncode(crypto.getRandomValues(new Uint8Array(16)))
}

export async function signActionToken(
  secret: string,
  input: { userId: string; taskId: string; dueDate: string },
  now: Date = new Date(),
): Promise<string> {
  const claims: ActionClaims = {
    u: input.userId,
    t: input.taskId,
    d: input.dueDate,
    e: Math.floor(now.getTime() / 1000) + TOKEN_TTL_SECONDS,
    j: randomId(),
  }
  const body = base64UrlEncode(encoder.encode(JSON.stringify(claims)))
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(secret), encoder.encode(body)))
  return `${body}.${base64UrlEncode(signature)}`
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DAY = /^\d{4}-\d{2}-\d{2}$/

function wellFormed(value: unknown): value is ActionClaims {
  if (!value || typeof value !== 'object') return false
  const c = value as Record<string, unknown>
  return (
    typeof c.u === 'string' && UUID.test(c.u) &&
    typeof c.t === 'string' && UUID.test(c.t) &&
    typeof c.d === 'string' && DAY.test(c.d) &&
    typeof c.e === 'number' && Number.isFinite(c.e) &&
    typeof c.j === 'string' && c.j.length >= 16 && c.j.length <= 64
  )
}

/** Checks the signature first, so nothing about an unsigned token is trusted
 *  - not even its expiry. */
export async function verifyActionToken(secret: string, token: unknown, now: Date = new Date()): Promise<VerifyResult> {
  if (typeof token !== 'string' || token.length > 1024) return { ok: false, reason: 'invalid' }
  const parts = token.split('.')
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, reason: 'invalid' }
  let signature: Uint8Array
  let claims: unknown
  try {
    signature = base64UrlDecode(parts[1])
  } catch {
    return { ok: false, reason: 'invalid' }
  }
  const valid = await crypto.subtle.verify('HMAC', await hmacKey(secret), new Uint8Array(signature), encoder.encode(parts[0]))
  if (!valid) return { ok: false, reason: 'invalid' }
  try {
    claims = JSON.parse(new TextDecoder().decode(base64UrlDecode(parts[0])))
  } catch {
    return { ok: false, reason: 'invalid' }
  }
  if (!wellFormed(claims)) return { ok: false, reason: 'invalid' }
  if (claims.e <= Math.floor(now.getTime() / 1000)) return { ok: false, reason: 'expired' }
  return { ok: true, claims }
}
