import { expect, test, type Page } from '@playwright/test'
import { FAKE_SPACE_ID, FAKE_USER_ID, installSupabaseMock, makeFakeDb, seedSession, type FakeDb, type FakeTask } from './support/mockSupabase'

// Stage 4b: the weekly board shows, for each of the next seven days, what
// Today would show that day, with its load; a task's current occurrence can
// move to another day - from the "Move" sheet or by dragging - and only its
// due date changes.

function appToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date())
}

function shift(n: number): string {
  const [y, m, d] = appToday().split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

function task(id: string, title: string, overrides: Partial<FakeTask> = {}): FakeTask {
  return {
    id, space_id: FAKE_SPACE_ID, title, description: null,
    task_type: 'recurring', recurrence_mode: 'interval', interval_days: 7, weekly_days: null,
    end_condition: 'never', end_after_count: null, end_date: null, occurrences_completed: 0,
    points: 10, reminder_hour: 9, reminder_minute: 0, due_date: appToday(),
    last_completed_date: null, last_completed_at: null, last_completed_by: null, last_completed_actor: null,
    is_done: false, assigned_to: null, created_by: FAKE_USER_ID, created_at: '2026-01-01T09:00:00Z',
    starts_at: null, expires_at: null, reminder_policy: null, cancelled_at: null, expired_at: null,
    ...overrides,
  }
}

async function seed(page: Page, db: FakeDb) {
  await seedSession(page)
  await page.addInitScript(() => window.localStorage.setItem('househero.language', 'he'))
  await installSupabaseMock(page, db)
}

async function openWeek(page: Page) {
  await page.goto('/')
  await page.locator('.tab-bar').getByRole('button', { name: 'שבוע', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'השבוע' })).toBeVisible()
}

const day = (page: Page, n: number) => page.locator(`.week-day[data-date="${shift(n)}"]`)

const household = () => [
  task('dish', 'להכניס מדיח', { interval_days: 2 }),
  task('wc', 'ניקוי שירותים', { due_date: shift(-2) }),
  task('fridge', 'לנקות מקרר', { task_type: 'one_time', recurrence_mode: null, interval_days: null, due_date: shift(3) }),
]

test('each day shows what Today would show that day', async ({ page }) => {
  await seed(page, makeFakeDb({ tasks: household() }))
  await openWeek(page)

  await expect(page.locator('.week-day')).toHaveCount(7)
  // The late one first, as on Today.
  await expect(day(page, 0).locator('.week-item-name')).toHaveText(['ניקוי שירותים', 'להכניס מדיח'])
  await expect(day(page, 1)).toContainText('יום פנוי')
  await expect(day(page, 2).locator('.week-item-name')).toHaveText(['להכניס מדיח'])
  // A later repeat can't be moved on its own - it follows the current one.
  await expect(day(page, 2).locator('.week-item')).toContainText('חוזרת')
  await expect(day(page, 2).getByRole('button')).toHaveCount(0)
  await expect(day(page, 3).locator('.week-item-name')).toHaveText(['לנקות מקרר'])

  // The same two are on Today.
  await page.locator('.tab-bar').getByRole('button', { name: 'היום', exact: true }).click()
  await expect(page.locator('.task-card')).toHaveCount(2)
})

test('"Move" moves only this occurrence, and only its date', async ({ page }) => {
  const db = makeFakeDb({ tasks: household() })
  await seed(page, db)
  await openWeek(page)

  await page.getByRole('button', { name: 'הזזת לנקות מקרר ליום אחר' }).click()
  const sheet = page.getByRole('dialog', { name: 'לאיזה יום להזיז את לנקות מקרר?' })
  await sheet.getByRole('button', { name: 'מחר', exact: true }).click()

  await expect(page.getByText('לנקות מקרר עברה למחר.')).toBeVisible()
  expect(db.reschedules).toEqual([{ taskId: 'fridge', dueDate: shift(1) }])
  const fridge = db.tasks.find((row) => row.id === 'fridge')!
  expect(fridge.due_date).toBe(shift(1))
  expect(fridge.task_type).toBe('one_time')
  expect(fridge.points).toBe(10)
  await expect(day(page, 1).locator('.week-item-name')).toHaveText(['לנקות מקרר'])
  await expect(day(page, 3)).toContainText('יום פנוי')
})

test('dragging a task to another day moves it there, and the rhythm carries on from it', async ({ page }) => {
  const db = makeFakeDb({ tasks: household() })
  await seed(page, db)
  await openWeek(page)

  await day(page, 0).locator('.week-item', { hasText: 'להכניס מדיח' }).dragTo(day(page, 1))

  await expect.poll(() => db.tasks.find((row) => row.id === 'dish')?.due_date).toBe(shift(1))
  expect(db.tasks.find((row) => row.id === 'dish')?.interval_days).toBe(2)
  // Every two days from the new date: tomorrow, then the day after next.
  await expect(day(page, 1).locator('.week-item-name')).toHaveText(['להכניס מדיח'])
  await expect(day(page, 3).locator('.week-item-name')).toHaveText(['להכניס מדיח', 'לנקות מקרר'])
})

test('a day with more than an hour a person is marked busy', async ({ page }) => {
  const heavy = Array.from({ length: 5 }, (_, i) => task(`h${i}`, `משימה ${i + 1}`, { duration_minutes: 30 }))
  await seed(page, makeFakeDb({ tasks: heavy }))
  await openWeek(page)

  await expect(day(page, 0)).toHaveClass(/week-day-heavy/)
  await expect(day(page, 0).locator('.week-load')).toHaveText("עמוס · כ-150 דק'")
  await expect(day(page, 1)).not.toHaveClass(/week-day-heavy/)
})
