import type { Page } from '@playwright/test'

export interface FakePushOptions {
  permission: 'default' | 'granted' | 'denied'
  /** The subscription the browser holds, if any. */
  endpoint?: string | null
  /** What was chosen on this device before the test starts. */
  choice?: 'on' | 'off'
}

/**
 * A phone's push support, under the test's control: a real one needs a push
 * service to talk to, and its permission cannot be reset from inside a page.
 * Asking for permission is always answered with yes.
 */
export async function installFakePush(page: Page, options: FakePushOptions) {
  await page.addInitScript((initial) => {
    const state = { permission: initial.permission as string, endpoint: initial.endpoint ?? null, made: 0 }
    Object.defineProperty(window, '__push', { value: state })

    const subscription = () =>
      state.endpoint && {
        endpoint: state.endpoint,
        toJSON: () => ({ keys: { p256dh: 'p', auth: 'a' } }),
        unsubscribe: async () => {
          state.endpoint = null
          return true
        },
      }
    const registration = {
      pushManager: {
        getSubscription: async () => subscription(),
        subscribe: async () => {
          state.made += 1
          state.endpoint = `https://push.example/fresh-${state.made}`
          return subscription()
        },
      },
    }
    class FakeNotification {
      static get permission() {
        return state.permission
      }
      static async requestPermission() {
        state.permission = 'granted'
        return state.permission
      }
    }
    Object.defineProperty(window, 'Notification', { value: FakeNotification, configurable: true })
    if (!('PushManager' in window)) Object.defineProperty(window, 'PushManager', { value: class {} })
    const container = ServiceWorkerContainer.prototype
    Object.defineProperty(container, 'getRegistration', { value: async () => registration })
    Object.defineProperty(container, 'register', { value: async () => registration })
    Object.defineProperty(container, 'ready', { get: () => Promise.resolve(registration) })

    // Once per tab, so a choice made during the test survives a reload.
    if (initial.choice && !window.sessionStorage.getItem('fake-push-seeded')) {
      window.sessionStorage.setItem('fake-push-seeded', '1')
      window.localStorage.setItem('househero.push.choice', initial.choice)
    }
  }, options)
}

/** Changes what the phone holds while the app is open, then comes back to the app. */
export async function returnToApp(page: Page, change: Partial<Pick<FakePushOptions, 'permission' | 'endpoint'>> = {}) {
  // A check still running would be shared, and it saw the phone as it was before.
  await page.waitForTimeout(300)
  await page.evaluate((next) => {
    Object.assign((window as unknown as { __push: object }).__push, next)
    document.dispatchEvent(new Event('visibilitychange'))
  }, change)
}
