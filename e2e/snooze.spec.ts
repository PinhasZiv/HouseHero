import { expect, test } from '@playwright/test'
import {
  FAKE_SPACE_ID,
  FAKE_USER_ID,
  installSupabaseMock,
  makeFakeDb,
  seedSession,
  type FakeDb,
} from './support/mockSupabase'
import { cardAction } from './support/cardAction'

/** A date `offset` days from "today" as the app itself sees it - the fake
 *  profile's own timezone, which runs ahead of UTC late in the evening. */
function isoDaysFromToday(offset: number): string {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date()).split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + offset)).toISOString().slice(0, 10)
}

function baseTask(overrides: Partial<FakeDb['tasks'][number]>): FakeDb['tasks'][number] {
  return {
    id: 'task-x',
    space_id: FAKE_SPACE_ID,
    title: 'x',
    description: null,
    task_type: 'recurring',
    recurrence_mode: 'interval',
    interval_days: 7,
    weekly_days: null,
    end_condition: 'never',
    end_after_count: null,
    end_date: null,
    occurrences_completed: 0,
    points: 10,
    reminder_hour: 9,
    reminder_minute: 0,
    due_date: isoDaysFromToday(0),
    last_completed_date: null,
    last_completed_at: null,
    last_completed_by: null,
    last_completed_actor: null,
    is_done: false,
    assigned_to: null,
    created_by: FAKE_USER_ID,
    created_at: new Date().toISOString(),
    starts_at: null,
    expires_at: null,
    reminder_policy: null,
    cancelled_at: null,
    expired_at: null,
    ...overrides,
  }
}

async function seed(page: import('@playwright/test').Page, db: FakeDb) {
  await seedSession(page)
  await page.addInitScript(() => window.localStorage.setItem('househero.language', 'he'))
  await installSupabaseMock(page, db)
}

test.describe('snoozing a reminder', () => {
  test('snoozing a task moves it to Snoozed, and cancelling brings it back', async ({ page }) => {
    const db = makeFakeDb({
      tasks: [baseTask({ id: 'task-dishes', title: 'לשטוף כלים', due_date: isoDaysFromToday(-1) })],
    })
    await seed(page, db)

    await page.goto('/')

    const card = page.locator('.task-card', { hasText: 'לשטוף כלים' })
    await expect(card).toBeVisible()
    await expect(page.getByText('באיחור')).toBeVisible()

    await cardAction(card, /השהיית התזכורת/)

    const sheet = page.locator('.sheet', { hasText: 'השהיית תזכורת' })
    await expect(sheet).toBeVisible()
    await expect(sheet.getByText('לשטוף כלים')).toBeVisible()

    await sheet.getByRole('button', { name: 'שעה', exact: true }).click()

    // The sheet closes, the task leaves the overdue list and lands in
    // "מושהה" instead, and the fake server actually received the snooze.
    await expect(sheet).toBeHidden()
    await expect(page.getByRole('heading', { name: 'מושהה' })).toBeVisible()
    const snoozedCard = page.locator('.task-card', { hasText: 'לשטוף כלים' })
    await expect(snoozedCard).toContainText('מושהה עד')
    // Snoozed on purpose is not late: no "late by" badge, no red stripe.
    await expect(snoozedCard.locator('.badge-late')).toHaveCount(0)
    await expect(snoozedCard).not.toHaveClass(/task-late/)
    expect(db.snoozes.get('task-dishes')).toBeTruthy()

    // Cancelling brings it straight back to the overdue list.
    await snoozedCard.getByRole('button', { name: /ביטול ההשהיה/ }).click()
    await expect(page.getByText('באיחור')).toBeVisible()
    await expect(page.locator('.task-card', { hasText: 'לשטוף כלים' })).not.toContainText('מושהה עד')
    expect(db.snoozes.has('task-dishes')).toBe(false)
  })

  test('"tomorrow, same time" snoozes for one day to the minute', async ({ page }) => {
    const db = makeFakeDb({
      tasks: [baseTask({ id: 'task-dishes', title: 'לשטוף כלים', due_date: isoDaysFromToday(-1) })],
    })
    await seed(page, db)
    await page.goto('/')

    const card = page.locator('.task-card', { hasText: 'לשטוף כלים' })
    await cardAction(card, /השהיית התזכורת/)
    const sheet = page.locator('.sheet', { hasText: 'השהיית תזכורת' })
    const option = sheet.getByRole('button', { name: /מחר באותה שעה/ })
    await expect(option).toHaveText(/^מחר באותה שעה \(\d{2}:\d{2}\)$/)

    const before = Date.now()
    await option.click()
    await expect(sheet).toBeHidden()
    const until = new Date(db.snoozes.get('task-dishes')!).getTime()
    // A calendar day on, to the minute - 23 to 25 hours across a clock change.
    expect(until - before).toBeGreaterThan(22.9 * 3600_000)
    expect(until - before).toBeLessThan(25.1 * 3600_000)
    expect(new Date(until).getSeconds()).toBe(0)
    await expect(page.locator('.task-card', { hasText: 'לשטוף כלים' })).toContainText('מושהה עד')
  })

  test('a snoozed late task does not show as late on the Tasks screen either', async ({ page }) => {
    const db = makeFakeDb({
      tasks: [
        baseTask({ id: 'task-dishes', title: 'לשטוף כלים', due_date: isoDaysFromToday(-1) }),
        baseTask({ id: 'task-floor', title: 'לשטוף רצפה', due_date: isoDaysFromToday(-1) }),
      ],
    })
    db.snoozes.set('task-dishes', new Date(Date.now() + 60 * 60 * 1000).toISOString())
    await seed(page, db)

    await page.goto('/?tab=tasks')

    const snoozedCard = page.locator('.task-card', { hasText: 'לשטוף כלים' })
    await expect(snoozedCard).toContainText('מושהה עד')
    await expect(snoozedCard.locator('.badge-late')).toHaveCount(0)
    await expect(snoozedCard).not.toHaveClass(/task-late/)

    // The one nobody snoozed is still late, and comes first.
    const lateCard = page.locator('.task-card', { hasText: 'לשטוף רצפה' })
    await expect(lateCard.locator('.badge-late')).toBeVisible()
    const titles = await page.locator('.task-card .task-name').allTextContents()
    expect(titles.indexOf('לשטוף רצפה')).toBeLessThan(titles.indexOf('לשטוף כלים'))

    // Cancelling the snooze here makes it late again.
    await snoozedCard.getByRole('button', { name: /ביטול ההשהיה/ }).click()
    await expect(snoozedCard.locator('.badge-late')).toBeVisible()
    expect(db.snoozes.has('task-dishes')).toBe(false)
  })

  test("a notification's Snooze action opens the picker for everything due", async ({ page }) => {
    const db = makeFakeDb({
      tasks: [baseTask({ id: 'task-trash', title: 'להוציא זבל', due_date: isoDaysFromToday(0) })],
    })
    await seed(page, db)

    // The service worker's Snooze action opens the app with this query flag -
    // simulated here directly, since driving an actual push event needs a
    // real service worker lifecycle Playwright cannot trigger.
    await page.goto('/?snooze=1')

    const sheet = page.locator('.sheet', { hasText: 'השהיית תזכורת' })
    await expect(sheet).toBeVisible()
    await expect(sheet.getByText('להוציא זבל')).toBeVisible()

    // The flag is consumed - the query string is gone, so a later reload
    // will not reopen the sheet on its own.
    expect(new URL(page.url()).search).toBe('')
  })
})
