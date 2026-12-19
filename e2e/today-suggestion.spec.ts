import { expect, test } from '@playwright/test'
import { FAKE_SPACE_ID, FAKE_USER_ID, installSupabaseMock, makeFakeDb, seedSession, type FakeDb, type FakeTask } from './support/mockSupabase'

/** "Today" as the app itself sees it - the fake profile's own timezone. */
function appToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date())
}

function shift(n: number): string {
  const [y, m, d] = appToday().split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

async function seed(page: import('@playwright/test').Page, db: FakeDb) {
  await seedSession(page)
  await page.addInitScript(() => window.localStorage.setItem('househero.language', 'he'))
  await installSupabaseMock(page, db)
}

function task(id: string, title: string, overrides: Partial<FakeTask> = {}): FakeTask {
  return {
    id, space_id: FAKE_SPACE_ID, title, description: null,
    task_type: 'recurring', recurrence_mode: 'interval', interval_days: 7, weekly_days: null,
    end_condition: 'never', end_after_count: null, end_date: null, occurrences_completed: 0,
    points: 5, reminder_hour: 9, reminder_minute: 0, due_date: shift(7),
    last_completed_date: appToday(), last_completed_at: new Date().toISOString(), last_completed_by: [FAKE_USER_ID], last_completed_actor: FAKE_USER_ID,
    is_done: false, assigned_to: null, created_by: FAKE_USER_ID, created_at: new Date().toISOString(),
    starts_at: null, expires_at: null, reminder_policy: null, cancelled_at: null, expired_at: null,
    ...overrides,
  }
}

/** A completion `daysAgo`, against a due date `prevDueDaysAgo`, logged at `utcTime`. */
function done(taskId: string, daysAgo: number, prevDueDaysAgo: number, utcTime = '10:00:00') {
  return {
    id: `${taskId}-${daysAgo}`, task_id: taskId, user_id: FAKE_USER_ID, points_awarded: 5,
    completed_on: shift(-daysAgo), created_at: `${shift(-daysAgo)}T${utcTime}Z`, completion_group: null,
    prev_due_date: shift(-prevDueDaysAgo),
  }
}

// Every 7 days, done on time each week, but always around 20:00 Jerusalem
// time (18:00 UTC in winter, 17:00 in summer) while the reminder is at 09:00.
function lateEvenings() {
  return [0, 7, 14, 21, 28, 35].map((ago) => done('trash', ago, ago, '17:30:00'))
}

// Set to every 7 days, but done every 4 - each time three days early.
function earlyWasher() {
  return [0, 4, 8, 12, 16, 20].map((ago) => done('washer', ago, ago - 3))
}

const card = (page: import('@playwright/test').Page) => page.locator('.today-suggestion')

test('Today offers a shorter interval for a task done early, and applies it on yes', async ({ page }) => {
  const db = makeFakeDb({ tasks: [task('washer', 'להכניס מכונת כביסה')], taskCompletions: earlyWasher() })
  await seed(page, db)
  await page.goto('/')

  await expect(card(page)).toContainText('להכניס מכונת כביסה')
  await card(page).getByRole('button', { name: 'לשנות לכל 4 ימים' }).click()

  await expect(page.locator('.toast')).toContainText('תחזור מעכשיו כל 4 ימים')
  expect(db.tasks[0].interval_days).toBe(4)
  await expect(card(page)).toHaveCount(0)

  // One a day: answered today, nothing more until tomorrow.
  await page.reload()
  await expect(page.locator('.today-hero')).toBeVisible()
  await expect(card(page)).toHaveCount(0)
})

test('Today offers to move a reminder closer to when the task actually gets done', async ({ page }) => {
  const db = makeFakeDb({ tasks: [task('trash', 'להוציא זבל')], taskCompletions: lateEvenings() })
  await seed(page, db)
  await page.goto('/')

  await expect(card(page)).toContainText('להוציא זבל')
  await expect(card(page)).toContainText('והתזכורת מגיעה ב-09:00')
  const move = card(page).getByRole('button', { name: /להזכיר ב-/ })
  const label = (await move.textContent()) ?? ''
  await move.click()

  await expect(page.locator('.toast')).toContainText('תזכיר מעכשיו ב-')
  const trash = db.tasks[0]
  // Half an hour before the usual time, on the half hour.
  expect(label).toBe(`להזכיר ב-${String(trash.reminder_hour).padStart(2, '0')}:${String(trash.reminder_minute).padStart(2, '0')}`)
  expect([19, 20]).toContain(trash.reminder_hour)
  expect([0, 30]).toContain(trash.reminder_minute)
  // Only the time changed.
  expect(trash.interval_days).toBe(7)
  expect(trash.due_date).toBe(shift(7))
  await expect(card(page)).toHaveCount(0)
})

test('"not now" hides the suggestion and changes nothing', async ({ page }) => {
  const db = makeFakeDb({ tasks: [task('trash', 'להוציא זבל')], taskCompletions: lateEvenings() })
  await seed(page, db)
  await page.goto('/')

  await card(page).getByRole('button', { name: 'לא עכשיו' }).click()
  await expect(card(page)).toHaveCount(0)
  expect(db.tasks[0].reminder_hour).toBe(9)
  expect(db.tasks[0].reminder_minute).toBe(0)

  await page.reload()
  await expect(page.locator('.today-hero')).toBeVisible()
  await expect(card(page)).toHaveCount(0)
})

test('Today shows one suggestion at most, interval changes first', async ({ page }) => {
  const db = makeFakeDb({
    tasks: [task('trash', 'להוציא זבל'), task('washer', 'להכניס מכונת כביסה')],
    taskCompletions: [...lateEvenings(), ...earlyWasher()],
  })
  await seed(page, db)
  await page.goto('/')

  await expect(card(page)).toHaveCount(1)
  await expect(card(page)).toContainText('להכניס מכונת כביסה')
  await expect(card(page)).not.toContainText('להוציא זבל')
})

test('no history, no suggestion', async ({ page }) => {
  await seed(page, makeFakeDb({ tasks: [task('trash', 'להוציא זבל')] }))
  await page.goto('/')
  await expect(page.locator('.today-hero')).toBeVisible()
  await expect(card(page)).toHaveCount(0)
})
