import { expect, test, type Page } from '@playwright/test'
import { installFakePush, returnToApp, type FakePushOptions } from './support/fakePush'
import { FAKE_SPACE_ID, FAKE_USER_ID, installSupabaseMock, makeFakeDb, seedSession, type FakeDb, type FakeTask } from './support/mockSupabase'

// Reminders once stopped on a phone for days, and nothing in the app said so.
// Today now warns, and every return to the app checks - not only a fresh open.

const ENDPOINT = 'https://push.example/phone'

function today(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date())
}

function task(id: string, title: string): FakeTask {
  return {
    id, space_id: FAKE_SPACE_ID, title, description: null,
    task_type: 'recurring', recurrence_mode: 'interval', interval_days: 7, weekly_days: null,
    end_condition: 'never', end_after_count: null, end_date: null, occurrences_completed: 0,
    points: 10, reminder_hour: 9, reminder_minute: 0, due_date: today(),
    last_completed_date: null, last_completed_at: null, last_completed_by: null, last_completed_actor: null,
    is_done: false, assigned_to: null, created_by: FAKE_USER_ID, created_at: new Date().toISOString(),
    starts_at: null, expires_at: null, reminder_policy: null, cancelled_at: null, expired_at: null,
  }
}

async function open(page: Page, push: FakePushOptions, pushEndpoints: string[] = []): Promise<FakeDb> {
  await page.setViewportSize({ width: 390, height: 844 })
  await seedSession(page)
  await page.addInitScript(() => window.localStorage.setItem('househero.language', 'he'))
  await installFakePush(page, push)
  const db = makeFakeDb({ tasks: [task('t1', 'ניקוי שירותים'), task('t2', 'להכניס מדיח')], pushEndpoints })
  await installSupabaseMock(page, db)
  await page.goto('/')
  await expect(page.locator('.task-card').first()).toBeVisible()
  return db
}

const warning = (page: Page) => page.getByRole('region', { name: 'התזכורות כבויות במכשיר הזה' })

test('Today warns when reminders stopped here, and one tap turns them back on', async ({ page }) => {
  const db = await open(page, { permission: 'default', choice: 'on' })

  await expect(warning(page)).toBeVisible()
  // Above the tasks: a note at the end of the list would go unseen.
  const [warningBox, taskBox] = await Promise.all([warning(page).boundingBox(), page.locator('.task-card').first().boundingBox()])
  expect(warningBox!.y).toBeLessThan(taskBox!.y)
  await page.waitForTimeout(400)
  await page.screenshot({ path: 'e2e-previews/reminders-off.png' })

  await warning(page).getByRole('button', { name: 'הפעלת תזכורות' }).click()
  await expect(warning(page)).toHaveCount(0)
  await expect(page.getByText('התזכורות הופעלו במכשיר הזה.')).toBeVisible()
  expect(db.pushEndpoints).toEqual(['https://push.example/fresh-1'])
})

test('coming back to the app catches reminders that stopped meanwhile, and puts back what it can', async ({ page }) => {
  const db = await open(page, { permission: 'granted', endpoint: ENDPOINT, choice: 'on' }, [ENDPOINT])
  await expect(warning(page)).toHaveCount(0)

  // The server dropped the subscription: replaced silently, nothing to say.
  db.pushEndpoints = []
  await returnToApp(page)
  await expect.poll(() => db.pushEndpoints).toEqual(['https://push.example/fresh-1'])
  await expect(warning(page)).toHaveCount(0)

  // The phone reset the permission: only a person can undo that.
  await returnToApp(page, { permission: 'default', endpoint: null })
  await expect(warning(page)).toBeVisible()

  // Allowed again in the phone's settings: back on without a tap here.
  await returnToApp(page, { permission: 'granted' })
  await expect(warning(page)).toHaveCount(0)
  await expect.poll(() => db.pushEndpoints).toContain('https://push.example/fresh-2')
})

test('a blocked permission points to the phone settings, and "not needed here" stays that way', async ({ page }) => {
  await open(page, { permission: 'denied', choice: 'on' })

  await expect(warning(page)).toContainText('בהגדרות הטלפון')
  await expect(warning(page).getByRole('button', { name: 'הפעלת תזכורות' })).toHaveCount(0)
  await page.waitForTimeout(400)
  await page.screenshot({ path: 'e2e-previews/reminders-blocked.png' })

  await warning(page).getByRole('button', { name: 'לא צריך כאן' }).click()
  await expect(warning(page)).toHaveCount(0)

  await page.reload()
  await expect(page.locator('.task-card').first()).toBeVisible()
  await returnToApp(page)
  await page.waitForTimeout(500)
  await expect(warning(page)).toHaveCount(0)
})

test('reminders switched off in settings stay off, with no warning', async ({ page }) => {
  const db = await open(page, { permission: 'granted', endpoint: ENDPOINT, choice: 'on' }, [ENDPOINT])

  await page.locator('.tab-bar').getByRole('button', { name: 'עוד' }).click()
  await page.getByRole('button', { name: 'התראות' }).click()
  await page.getByRole('button', { name: 'כיבוי במכשיר הזה' }).click()
  await expect(page.getByRole('button', { name: 'הפעלת תזכורות' })).toBeVisible()
  expect(db.pushEndpoints).toEqual([])

  await returnToApp(page)
  await page.waitForTimeout(500)
  await expect(page.getByRole('button', { name: 'הפעלת תזכורות' })).toBeVisible()
  expect(db.pushEndpoints).toEqual([])

  await page.locator('.tab-bar').getByRole('button', { name: 'היום' }).click()
  await expect(page.locator('.task-card').first()).toBeVisible()
  await expect(warning(page)).toHaveCount(0)
})
