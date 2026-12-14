import { FunctionsHttpError } from '@supabase/supabase-js'
import { t } from './i18n'
import { COLD_START_RETRY_DELAYS_MS, withRetry } from './retry'
import { VAPID_PUBLIC_KEY, supabase } from './supabase'

// Getting a browser subscribed to push is a four-step handshake, and each step
// can fail in a way the previous one does not predict. These helpers report
// which step you are on, so Settings can say something more useful than
// "notifications are off".

export type PushState =
  | 'unsupported' // no service worker or Push API (a desktop Safari, an old browser)
  | 'unconfigured' // the build has no VAPID key
  | 'denied' // the person said no; only they can undo this, in browser settings
  | 'prompt' // never asked
  | 'subscribed'

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4))
    .replace(/-/g, '+')
    .replace(/_/g, '/')
  const raw = atob(padded)
  return Uint8Array.from(raw, (char) => char.charCodeAt(0))
}

export function pushSupported(): boolean {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

/** True when the page is running as an installed app rather than a browser tab. */
export function isInstalled(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    // Safari's non-standard flag, harmless to check on Android.
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  )
}

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null
  try {
    // BASE_URL keeps the scope correct when served from a GitHub Pages sub-path.
    return await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, {
      scope: import.meta.env.BASE_URL,
    })
  } catch (error) {
    console.error('service worker registration failed', error)
    return null
  }
}

export async function currentPushState(): Promise<PushState> {
  if (!pushSupported()) return 'unsupported'
  if (!VAPID_PUBLIC_KEY) return 'unconfigured'
  if (Notification.permission === 'denied') return 'denied'

  const registration = await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL)
  const existing = await registration?.pushManager.getSubscription()
  // Permission alone is not enough: it can be granted while the subscription
  // was dropped, which is the state that looks fine and delivers nothing.
  return existing ? 'subscribed' : 'prompt'
}

/**
 * Asks for permission, subscribes, and stores the subscription so the server
 * can reach this device. Safe to call again - the endpoint is the primary key,
 * so re-subscribing updates rather than duplicates.
 */
export async function enablePush(): Promise<PushState> {
  if (!pushSupported()) return 'unsupported'
  if (!VAPID_PUBLIC_KEY) return 'unconfigured'

  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'prompt'

  const registration = (await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL))
    ?? (await registerServiceWorker())
  if (!registration) return 'unsupported'
  await navigator.serviceWorker.ready

  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({
      // Non-visible pushes are not allowed on the web; every push we send shows
      // a notification, so this is simply true.
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) as BufferSource,
    }))

  const json = subscription.toJSON()
  // An RPC rather than a plain upsert: if this device's endpoint is still on
  // record for someone who signed out here, RLS would refuse to hand the row
  // over and the person now signed in would silently get no reminders.
  const { error } = await supabase.rpc('claim_push_subscription', {
    p_endpoint: subscription.endpoint,
    p_p256dh: json.keys?.p256dh ?? '',
    p_auth: json.keys?.auth ?? '',
    p_user_agent: navigator.userAgent,
  })
  if (error) throw error

  return 'subscribed'
}

/**
 * What to do about this device's subscription when the app opens, signed in:
 *
 * - 'subscribe': permission is granted but the browser holds no subscription
 *   (a phone can wipe the site storage it lives in while keeping the OS-level
 *   permission, which Chrome stores separately).
 * - 'resubscribe': the browser still holds a subscription, but the server no
 *   longer has it on record. The server deletes a subscription when the push
 *   service answers that it is gone (404/410), so the one the browser holds is
 *   dead: reusing it would look "on" here and deliver nothing. It has to be
 *   replaced with a fresh one.
 * - 'none': nothing to do - already on record, or the record could not be
 *   checked (offline), or permission was never granted. Without a granted
 *   permission this never acts, since requestPermission() would then pop the
 *   native prompt with no one having asked for it.
 */
export type RestoreAction = 'none' | 'subscribe' | 'resubscribe'

export function restoreAction(
  permission: NotificationPermission,
  hasLocalSubscription: boolean,
  onRecord: boolean | null,
): RestoreAction {
  if (permission !== 'granted') return 'none'
  if (!hasLocalSubscription) return 'subscribe'
  return onRecord === false ? 'resubscribe' : 'none'
}

/** Whether the server still has this endpoint for the signed-in person; null when it could not be checked. */
async function subscriptionOnRecord(endpoint: string): Promise<boolean | null> {
  const { data, error } = await supabase.from('push_subscriptions').select('id').eq('endpoint', endpoint).limit(1)
  if (error) return null
  return (data?.length ?? 0) > 0
}

/** Drops the subscription this browser holds and makes a fresh one. */
export async function replacePushSubscription(): Promise<PushState> {
  if (!pushSupported()) return 'unsupported'
  const registration = await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL)
  const stale = await registration?.pushManager.getSubscription()
  if (stale) await stale.unsubscribe().catch(() => false)
  return enablePush()
}

/**
 * Called once a signed-in session is confirmed. Puts back a subscription the
 * phone dropped, and replaces one the push service has stopped accepting -
 * both silently, with no prompt of any kind, and only when permission was
 * already granted.
 *
 * This runs from the very same cold-start moment as AppState's own initial
 * fetch - opening the app after it sat backgrounded, racing a session token
 * still being refreshed or a network interface still waking up - so it gets
 * the same retry rather than a single silent attempt.
 */
export async function restorePushIfGranted(): Promise<void> {
  if (!pushSupported() || !VAPID_PUBLIC_KEY) return
  if (Notification.permission !== 'granted') return
  try {
    const registration = await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL)
    const local = await registration?.pushManager.getSubscription()
    const onRecord = local ? await subscriptionOnRecord(local.endpoint) : null
    const action = restoreAction(Notification.permission, Boolean(local), onRecord)
    if (action === 'none') return
    await withRetry(
      () => (action === 'resubscribe' ? replacePushSubscription() : enablePush()),
      COLD_START_RETRY_DELAYS_MS,
    )
  } catch (error) {
    console.error('could not silently restore the push subscription', error)
  }
}

export async function disablePush(): Promise<void> {
  const registration = await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL)
  const subscription = await registration?.pushManager.getSubscription()
  if (!subscription) return

  await supabase.from('push_subscriptions').delete().eq('endpoint', subscription.endpoint)
  await subscription.unsubscribe()
}

/**
 * Signing out has to take this device's push subscription with it - otherwise
 * the server keeps sending that person's reminders to a phone they are no
 * longer signed in on. Best-effort: a failure here (offline, push blocked)
 * must never stop the sign-out itself.
 */
export async function signOut(): Promise<void> {
  if (pushSupported()) {
    try {
      await disablePush()
    } catch (error) {
      console.error('could not remove the push subscription on sign-out', error)
    }
  }
  await supabase.auth.signOut()
}

/**
 * When send-test returns a non-2xx status, supabase-js discards the response
 * body into `error` and leaves `data` null - so the { error: 'reason' } JSON
 * the function actually sent back has to be read from here instead. Anything
 * that is not a well-formed JSON body with a string `error` field reads as
 * `null`, which just falls through to the generic message.
 */
async function readFunctionErrorReason(error: FunctionsHttpError): Promise<string | null> {
  try {
    const body: unknown = await error.context.json()
    const reason = (body as { error?: unknown } | null)?.error
    return typeof reason === 'string' ? reason : null
  } catch {
    return null
  }
}

/** True when send-test reports that the push service said a device's subscription is gone. */
export function testFoundGoneSubscription(data: unknown): boolean {
  const results = (data as { results?: unknown } | null)?.results
  return (
    Array.isArray(results) &&
    results.some((result) => {
      const status = (result as { status?: unknown } | null)?.status
      return status === 404 || status === 410
    })
  )
}

/**
 * Asks the server to push one notification to this account's devices now.
 *
 * When the push service says this device's subscription is gone, the server
 * has already deleted it, and the browser is still holding a dead one. So the
 * subscription is replaced with a fresh one and the test sent once more,
 * rather than telling the person it was rejected and leaving them to switch
 * notifications off and on by hand.
 */
export async function sendTestNotification(retryAfterReplacing = true): Promise<{ ok: boolean; message: string }> {
  const { data, error } = await supabase.functions.invoke('send-test', { body: {} })
  if (error) {
    // A non-2xx response (auth rejected, nothing to push to, the server-side
    // setup missing) is a FunctionsHttpError with the real reason inside its
    // body - collapsing every one of those into "could not reach the server"
    // was actively misleading. A true network/relay failure has no such body
    // to read, and is the one case that message is actually true for.
    if (error instanceof FunctionsHttpError) {
      const reason = await readFunctionErrorReason(error)
      if (reason === 'not authenticated') return { ok: false, message: t().settings.test.notSignedIn }
      if (reason === 'no_subscriptions') return { ok: false, message: t().settings.test.noSubscription }
      if (reason === 'not_configured') return { ok: false, message: t().settings.test.notConfigured }
      return { ok: false, message: t().settings.test.serverError }
    }
    return { ok: false, message: t().settings.test.noServer }
  }
  if (!data?.ok) {
    if (retryAfterReplacing && testFoundGoneSubscription(data)) {
      try {
        if ((await replacePushSubscription()) === 'subscribed') return sendTestNotification(false)
      } catch (replaceError) {
        console.error('could not replace the dead push subscription', replaceError)
      }
    }
    return { ok: false, message: t().settings.test.rejected }
  }
  return { ok: true, message: t().settings.test.sent(data.delivered, data.devices) }
}
