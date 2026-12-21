import { expect, test, type Page } from '@playwright/test'
import { FAKE_SPACE_ID, FAKE_USER_ID, installSupabaseMock, makeFakeDb, seedSession, type FakeDb } from './support/mockSupabase'

function today(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date())
}

function dishes() {
  return {
    id: 'task-dishes', space_id: FAKE_SPACE_ID, title: 'לשטוף כלים', description: null,
    task_type: 'recurring' as const, recurrence_mode: 'interval' as const, interval_days: 1, weekly_days: null,
    end_condition: 'never' as const, end_after_count: null, end_date: null, occurrences_completed: 0,
    points: 5, reminder_hour: 9, reminder_minute: 0, due_date: today(),
    last_completed_date: null, last_completed_at: null, last_completed_by: null, last_completed_actor: null,
    is_done: false, assigned_to: null, created_by: FAKE_USER_ID, created_at: new Date().toISOString(),
    starts_at: null, expires_at: null, reminder_policy: null, cancelled_at: null, expired_at: null,
  }
}

async function start(page: Page, db: FakeDb, path = '/', expiresIn?: number) {
  await seedSession(page, FAKE_USER_ID, expiresIn)
  await page.addInitScript(() => {
    window.localStorage.setItem('househero.language', 'he')
    // Survives a reload, unlike a property set on the page.
    Object.defineProperty(navigator, 'onLine', { get: () => window.localStorage.getItem('test.offline') !== '1' })
  })
  await installSupabaseMock(page, db)
  await page.goto(path)
}

/** `known` is whether the phone itself reports it: on a WiFi with no
 *  internet it does not. */
async function disconnect(page: Page, db: FakeDb, known = true) {
  db.offline = true
  if (known) await page.evaluate(() => window.localStorage.setItem('test.offline', '1'))
}

async function reconnect(page: Page, db: FakeDb) {
  db.offline = false
  await page.evaluate(() => {
    window.localStorage.removeItem('test.offline')
    window.dispatchEvent(new Event('online'))
  })
}

const card = (page: Page) => page.locator('.task-card', { hasText: 'לשטוף כלים' })
const snapshotSaved = (page: Page) =>
  expect.poll(() => page.evaluate(() => window.localStorage.getItem('househero.snapshot.home') !== null)).toBe(true)

test.describe('with no connection', () => {
  for (const known of [true, false]) {
    test(`a completion waits on the phone and is sent once, ${known ? 'offline' : 'on a WiFi with no internet'}`, async ({ page }) => {
      const db = makeFakeDb({ tasks: [dishes()] })
      await start(page, db)
      await expect(card(page)).toBeVisible()

      await disconnect(page, db, known)
      await page.locator('.task-checkbox').click()
      await expect(page.getByText('לשטוף כלים סומנה. יישלח כשיחזור החיבור.')).toBeVisible()
      await expect(page.locator('.stale-banner')).toContainText('ביצוע אחד שמור כאן')
      expect(db.taskCompletions).toHaveLength(0)

      await reconnect(page, db)
      await expect(page.locator('.stale-banner')).toHaveCount(0)
      expect(db.taskCompletions).toHaveLength(1)
      expect(db.profile.lifetime_points).toBe(5)
    })
  }

  test('undoing it before it was sent sends nothing', async ({ page }) => {
    const db = makeFakeDb({ tasks: [dishes()] })
    await start(page, db)
    await expect(card(page)).toBeVisible()
    await disconnect(page, db)
    await page.locator('.task-checkbox').click()
    await page.getByRole('button', { name: 'ביטול' }).click()
    await expect(page.locator('.stale-banner')).toHaveCount(0)
    await reconnect(page, db)
    await page.waitForTimeout(500)
    expect(db.taskCompletions).toHaveLength(0)
    expect(db.tasks[0].last_completed_date).toBeNull()
  })

  test('someone else doing it meanwhile is not counted twice', async ({ page }) => {
    const db = makeFakeDb({ tasks: [dishes()] })
    await start(page, db)
    await expect(card(page)).toBeVisible()
    await disconnect(page, db)
    await page.locator('.task-checkbox').click()
    await expect(page.locator('.stale-banner')).toBeVisible()

    const at = new Date().toISOString()
    db.taskCompletions.push({ id: 'c1', task_id: 'task-dishes', user_id: 'someone', points_awarded: 5, completed_on: today(), created_at: at, completion_group: null })
    Object.assign(db.tasks[0], { last_completed_date: today(), last_completed_at: at })
    await reconnect(page, db)
    await expect(page.getByText('לשטוף כלים כבר סומנה בינתיים כבוצעה.')).toBeVisible()
    expect(db.taskCompletions).toHaveLength(1)
    expect(db.profile.lifetime_points).toBe(0)
  })

  test('the app opens on what it last knew, and what was done then is still sent later', async ({ page }) => {
    const db = makeFakeDb({ tasks: [dishes()] })
    await start(page, db, '/', -60) // the hourly token has run out
    await expect(card(page)).toBeVisible()
    await snapshotSaved(page)

    await disconnect(page, db)
    await page.reload()
    await expect(card(page)).toBeVisible({ timeout: 4000 })
    await expect(page.locator('.stale-banner')).toContainText('אין חיבור')
    await page.locator('.task-checkbox').click()
    await expect(page.locator('.stale-banner')).toContainText('ביצוע אחד שמור כאן')

    // Closed and opened again, still with no connection: it is still done.
    await page.reload()
    await expect(page.locator('.stale-banner')).toContainText('ביצוע אחד שמור כאן')
    await expect(page.getByText('1 מתוך 1 טופלו היום')).toBeVisible()

    await reconnect(page, db)
    await expect(page.locator('.stale-banner')).toHaveCount(0, { timeout: 45_000 })
    expect(db.taskCompletions).toHaveLength(1)
  })

  test('opening on a WiFi with no internet shows the saved list instead of spinning', async ({ page }) => {
    const db = makeFakeDb({ tasks: [dishes()] })
    await start(page, db, '/', -60)
    await expect(card(page)).toBeVisible()
    await snapshotSaved(page)
    await disconnect(page, db, false)
    await page.reload()
    await expect(card(page)).toBeVisible({ timeout: 15_000 })
  })
})
