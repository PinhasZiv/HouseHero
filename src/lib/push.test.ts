import { FunctionsHttpError } from '@supabase/supabase-js'
// supabase-js re-exports the error classes but not FunctionsClient itself -
// its `.functions` getter returns a fresh instance on every access, so the
// only method spyOn can usefully target is the one on this shared prototype.
import { FunctionsClient } from '@supabase/functions-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLanguage } from './i18n'
import { restoreAction, restorePushIfGranted, sendTestNotification, signOut, testFoundGoneSubscription } from './push'
import { supabase } from './supabase'

// send-test returns a non-2xx status for every failure case (not
// authenticated, no subscriptions, the server-side setup missing), and
// supabase-js turns every one of those into the same generic-looking
// FunctionsHttpError, discarding the response body into `error.context`
// instead of `data`. These tests exist so that distinct failures - including
// a stale sign-in - never again collapse into one misleading "could not
// reach the server" message.

/** A FunctionsHttpError whose body is `{ error: reason }`, as send-test sends. */
function httpErrorWithReason(reason: string): FunctionsHttpError {
  return new FunctionsHttpError({ json: async () => ({ error: reason }) })
}

describe('sendTestNotification', () => {
  beforeEach(() => {
    setLanguage('he', { remember: false })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('reports success with the delivered/device counts', async () => {
    vi.spyOn(FunctionsClient.prototype, 'invoke').mockResolvedValue({
      data: { ok: true, delivered: 1, devices: 1 },
      error: null,
    } as never)

    const result = await sendTestNotification()
    expect(result).toEqual({ ok: true, message: 'נשלחה ל-1 מתוך 1 מכשיר.' })
  })

  it('reports a push-service rejection when the function succeeds but delivery did not', async () => {
    vi.spyOn(FunctionsClient.prototype, 'invoke').mockResolvedValue({
      data: { ok: false, delivered: 0, devices: 1 },
      error: null,
    } as never)

    const result = await sendTestNotification()
    expect(result.ok).toBe(false)
    expect(result.message).toContain('דחה')
  })

  it('tells the person to sign in again for a stale/expired session, not "could not reach the server"', async () => {
    vi.spyOn(FunctionsClient.prototype, 'invoke').mockResolvedValue({
      data: null,
      error: httpErrorWithReason('not authenticated'),
    } as never)

    const result = await sendTestNotification()
    expect(result.ok).toBe(false)
    expect(result.message).toContain('החיבור שלך פג')
  })

  it('reports no_subscriptions distinctly from a stale session', async () => {
    vi.spyOn(FunctionsClient.prototype, 'invoke').mockResolvedValue({
      data: null,
      error: httpErrorWithReason('no_subscriptions'),
    } as never)

    const result = await sendTestNotification()
    expect(result.ok).toBe(false)
    expect(result.message).toContain('עדיין לא רשום')
  })

  it('reports a missing server-side setup distinctly', async () => {
    vi.spyOn(FunctionsClient.prototype, 'invoke').mockResolvedValue({
      data: null,
      error: httpErrorWithReason('not_configured'),
    } as never)

    const result = await sendTestNotification()
    expect(result.ok).toBe(false)
    expect(result.message).toContain('ההגדרות בשרת חסרות')
  })

  it('falls back to a generic server-error message for an unrecognized HTTP failure', async () => {
    vi.spyOn(FunctionsClient.prototype, 'invoke').mockResolvedValue({
      data: null,
      error: httpErrorWithReason('something_else'),
    } as never)

    const result = await sendTestNotification()
    expect(result.ok).toBe(false)
    expect(result.message).toBe('השרת החזיר שגיאה. אפשר לנסות שוב בעוד רגע.')
  })

  it('only says "could not reach the server" for an actual network/relay failure', async () => {
    vi.spyOn(FunctionsClient.prototype, 'invoke').mockResolvedValue({
      data: null,
      error: new Error('network down'),
    } as never)

    const result = await sendTestNotification()
    expect(result.ok).toBe(false)
    expect(result.message).toBe('לא הצלחתי להגיע לשרת. האם הפונקציה send-test הועלתה?')
  })
})

// What the app does with this device's subscription when it opens. The case
// that once lost a training reminder: the push service stopped accepting the
// subscription, the server deleted it, and the browser kept the dead one - so
// the app said notifications were on and nothing ever arrived.
describe('restoreAction', () => {
  it('subscribes when permission is granted but the browser lost its subscription', () => {
    expect(restoreAction('granted', false, null)).toBe('subscribe')
  })

  it('replaces a subscription the server no longer has on record', () => {
    expect(restoreAction('granted', true, false)).toBe('resubscribe')
  })

  it('leaves a subscription that is on record alone', () => {
    expect(restoreAction('granted', true, true)).toBe('none')
  })

  it('leaves it alone when the record could not be checked (offline)', () => {
    expect(restoreAction('granted', true, null)).toBe('none')
  })

  it('never acts silently without an already-granted permission', () => {
    expect(restoreAction('default', false, null)).toBe('none')
    expect(restoreAction('denied', true, false)).toBe('none')
  })
})

describe('testFoundGoneSubscription', () => {
  it('is true when the push service answered 404 or 410 for a device', () => {
    expect(testFoundGoneSubscription({ ok: false, results: [{ status: 410, ok: false }] })).toBe(true)
    expect(testFoundGoneSubscription({ ok: false, results: [{ status: 404, ok: false }] })).toBe(true)
  })

  it('is false for any other rejection, or no results at all', () => {
    expect(testFoundGoneSubscription({ ok: false, results: [{ status: 403, ok: false }] })).toBe(false)
    expect(testFoundGoneSubscription({ ok: false })).toBe(false)
    expect(testFoundGoneSubscription(null)).toBe(false)
  })
})

/** A phone with push support, permission granted and one subscription in the browser. */
function stubSubscribedDevice(endpoint: string) {
  const state = { endpoint, unsubscribed: [] as string[], subscribedCount: 0 }
  const current = () =>
    state.endpoint
      ? {
          endpoint: state.endpoint,
          toJSON: () => ({ keys: { p256dh: 'p', auth: 'a' } }),
          unsubscribe: async () => {
            state.unsubscribed.push(state.endpoint)
            state.endpoint = ''
            return true
          },
        }
      : null
  const registration = {
    pushManager: {
      getSubscription: async () => current(),
      subscribe: async () => {
        state.subscribedCount += 1
        state.endpoint = `https://push.example/fresh-${state.subscribedCount}`
        return current()
      },
    },
  }
  const notification = Object.assign(class {}, {
    permission: 'granted',
    requestPermission: async () => 'granted',
  })
  vi.stubGlobal('Notification', notification)
  vi.stubGlobal('window', { PushManager: class {}, Notification: notification })
  vi.stubGlobal('navigator', {
    userAgent: 'test',
    serviceWorker: { getRegistration: async () => registration, register: async () => registration, ready: Promise.resolve(registration) },
  })
  return state
}

function stubRecord(onRecord: boolean) {
  vi.spyOn(supabase, 'from').mockReturnValue({
    select: () => ({ eq: () => ({ limit: async () => ({ data: onRecord ? [{ id: 'x' }] : [], error: null }) }) }),
  } as never)
}

describe('restorePushIfGranted', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('replaces a dead subscription the server dropped, and stores the fresh one', async () => {
    const device = stubSubscribedDevice('https://push.example/dead')
    stubRecord(false)
    const rpc = vi.spyOn(supabase, 'rpc').mockResolvedValue({ error: null } as never)

    await restorePushIfGranted()

    expect(device.unsubscribed).toEqual(['https://push.example/dead'])
    expect(rpc).toHaveBeenCalledWith('claim_push_subscription', expect.objectContaining({ p_endpoint: 'https://push.example/fresh-1' }))
  })

  it('leaves a subscription that is still on record untouched', async () => {
    const device = stubSubscribedDevice('https://push.example/live')
    stubRecord(true)
    const rpc = vi.spyOn(supabase, 'rpc').mockResolvedValue({ error: null } as never)

    await restorePushIfGranted()

    expect(device.unsubscribed).toEqual([])
    expect(rpc).not.toHaveBeenCalled()
  })
})

describe('sendTestNotification with a dead subscription', () => {
  beforeEach(() => {
    setLanguage('he', { remember: false })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('replaces the subscription and sends the test again when the push service says it is gone', async () => {
    const device = stubSubscribedDevice('https://push.example/dead')
    vi.spyOn(supabase, 'rpc').mockResolvedValue({ error: null } as never)
    const invoke = vi
      .spyOn(FunctionsClient.prototype, 'invoke')
      .mockResolvedValueOnce({ data: { ok: false, delivered: 0, devices: 1, results: [{ status: 410, ok: false }] }, error: null } as never)
      .mockResolvedValueOnce({ data: { ok: true, delivered: 1, devices: 1, results: [{ status: 201, ok: true }] }, error: null } as never)

    const result = await sendTestNotification()

    expect(device.unsubscribed).toEqual(['https://push.example/dead'])
    expect(invoke).toHaveBeenCalledTimes(2)
    expect(result).toEqual({ ok: true, message: 'נשלחה ל-1 מתוך 1 מכשיר.' })
  })

  it('tries only once more, then reports the rejection', async () => {
    stubSubscribedDevice('https://push.example/dead')
    vi.spyOn(supabase, 'rpc').mockResolvedValue({ error: null } as never)
    const gone = { data: { ok: false, delivered: 0, devices: 1, results: [{ status: 410, ok: false }] }, error: null }
    const invoke = vi.spyOn(FunctionsClient.prototype, 'invoke').mockResolvedValue(gone as never)

    const result = await sendTestNotification()

    expect(invoke).toHaveBeenCalledTimes(2)
    expect(result.ok).toBe(false)
    expect(result.message).toContain('דחה')
  })

  it('does not touch the subscription for a rejection that is not "gone"', async () => {
    const device = stubSubscribedDevice('https://push.example/live')
    const invoke = vi.spyOn(FunctionsClient.prototype, 'invoke').mockResolvedValue({
      data: { ok: false, delivered: 0, devices: 1, results: [{ status: 403, ok: false }] },
      error: null,
    } as never)

    const result = await sendTestNotification()

    expect(invoke).toHaveBeenCalledTimes(1)
    expect(device.unsubscribed).toEqual([])
    expect(result.ok).toBe(false)
  })
})

// Signing out used to leave this device's push subscription on record for
// the person who just left, so their reminders kept arriving on a phone they
// were no longer signed in on.
describe('signOut', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  function stubPushDevice(subscription: { endpoint: string; unsubscribe: () => Promise<boolean> } | Error) {
    vi.stubGlobal('window', { PushManager: class {}, Notification: class {} })
    vi.stubGlobal('navigator', {
      serviceWorker: {
        getRegistration: async () => {
          if (subscription instanceof Error) throw subscription
          return { pushManager: { getSubscription: async () => subscription } }
        },
      },
    })
  }

  it('removes this device\'s subscription before signing out', async () => {
    const calls: string[] = []
    const unsubscribe = vi.fn(async () => {
      calls.push('unsubscribe')
      return true
    })
    stubPushDevice({ endpoint: 'https://push.example/abc', unsubscribe })
    const eq = vi.fn(async () => {
      calls.push('delete row')
      return { error: null }
    })
    vi.spyOn(supabase, 'from').mockReturnValue({ delete: () => ({ eq }) } as never)
    vi.spyOn(supabase.auth, 'signOut').mockImplementation(async () => {
      calls.push('sign out')
      return { error: null }
    })

    await signOut()

    expect(eq).toHaveBeenCalledWith('endpoint', 'https://push.example/abc')
    expect(calls).toEqual(['delete row', 'unsubscribe', 'sign out'])
  })

  it('still signs out when removing the subscription fails', async () => {
    stubPushDevice(new Error('offline'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const authSignOut = vi.spyOn(supabase.auth, 'signOut').mockResolvedValue({ error: null })

    await signOut()

    expect(authSignOut).toHaveBeenCalledOnce()
  })

  it('signs out normally on a browser without push support', async () => {
    vi.stubGlobal('navigator', {})
    const authSignOut = vi.spyOn(supabase.auth, 'signOut').mockResolvedValue({ error: null })

    await signOut()

    expect(authSignOut).toHaveBeenCalledOnce()
  })
})
