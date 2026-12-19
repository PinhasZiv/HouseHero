import { expect, test, type Page } from '@playwright/test'
import { FAKE_SPACE_ID, FAKE_USER_ID, installSupabaseMock, makeFakeDb, seedSession, type FakeDb, type FakeTask } from './support/mockSupabase'
import { openHome } from './support/nav'
import { openMoreOptions } from './support/taskForm'

// Stage 4c: on a heavy week "Spread the load" proposes moves, shows them
// first, and changes nothing until confirmed. The add form offers a lighter
// first day for an every-X-days task, as a tap - never on its own.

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
}

const day = (page: Page, n: number) => page.locator(`.week-day[data-date="${shift(n)}"]`)
const heavyDay = () => Array.from({ length: 5 }, (_, i) => task(`h${i}`, `משימה ${i + 1}`, { duration_minutes: 30, points: 10 + i }))

test('spreading a heavy day shows the moves first and makes them on confirm', async ({ page }) => {
  const db = makeFakeDb({ tasks: heavyDay() })
  await seed(page, db)
  await openWeek(page)

  await expect(day(page, 0)).toHaveClass(/week-day-heavy/)
  await page.getByRole('button', { name: 'לפזר את העומס' }).click()
  const sheet = page.getByRole('dialog', { name: 'הצעה לפיזור השבוע' })
  await expect(sheet.locator('.spread-row').first()).toContainText('משימה 1')
  // Fewest points move first.
  expect(db.reschedules ?? []).toEqual([])

  const count = await sheet.locator('.spread-row').count()
  expect(count).toBeGreaterThan(0)
  await sheet.getByRole('button', { name: /^אישור, להזיז/ }).click()

  await expect.poll(() => (db.reschedules ?? []).length).toBe(count)
  expect((db.reschedules ?? []).every((r) => r.dueDate === shift(1))).toBe(true)
  await expect(day(page, 1).locator('.week-item')).toHaveCount(count)
  await expect(day(page, 0).locator('.week-item')).toHaveCount(5 - count)
})

test('cancelling the proposal moves nothing', async ({ page }) => {
  const db = makeFakeDb({ tasks: heavyDay() })
  await seed(page, db)
  await openWeek(page)

  await page.getByRole('button', { name: 'לפזר את העומס' }).click()
  await page.getByRole('dialog', { name: 'הצעה לפיזור השבוע' }).getByRole('button', { name: 'ביטול' }).click()
  expect(db.reschedules ?? []).toEqual([])
  await expect(day(page, 0).locator('.week-item')).toHaveCount(5)
})

test('says so when nothing can move', async ({ page }) => {
  const [y, m, d] = appToday().split('-').map(Number)
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  const fixed = Array.from({ length: 5 }, (_, i) =>
    task(`w${i}`, `קבועה ${i + 1}`, { recurrence_mode: 'weekly_days', weekly_days: [weekday], duration_minutes: 30 }),
  )
  const db = makeFakeDb({ tasks: fixed })
  await seed(page, db)
  await openWeek(page)

  await page.getByRole('button', { name: 'לפזר את העומס' }).click()
  const sheet = page.getByRole('dialog', { name: 'הצעה לפיזור השבוע' })
  await expect(sheet).toContainText('לא מצאתי הזזה')
  await expect(sheet.getByRole('button', { name: /^אישור/ })).toHaveCount(0)
})

test('the add form offers a lighter first day, and uses it only when tapped', async ({ page }) => {
  const db = makeFakeDb({ tasks: [task('big', 'לבשל לשבוע', { duration_minutes: 60 })] })
  await seed(page, db)
  await page.goto('/')
  await openHome(page, 'משימות')

  await page.locator('.fab').click()
  const form = page.getByRole('dialog', { name: 'משימה חדשה' })
  await form.locator('#task-title').fill('לשטוף רצפה')
  await form.getByRole('button', { name: 'כל שבוע', exact: true }).click()
  await openMoreOptions(form)
  await form.getByRole('button', { name: /^להתחיל ביום פנוי יותר/ }).click()
  await expect(form.locator('input[type="date"]')).toHaveValue(shift(1))
  await form.getByRole('button', { name: 'הוספת משימה' }).click()
  await expect.poll(() => db.tasks.find((row) => row.title === 'לשטוף רצפה')?.due_date).toBe(shift(1))

  // Without the tap, a new task still starts today.
  await page.locator('.fab').click()
  const again = page.getByRole('dialog', { name: 'משימה חדשה' })
  await again.locator('#task-title').fill('לנגב אבק')
  await again.getByRole('button', { name: 'הוספת משימה' }).click()
  await expect.poll(() => db.tasks.find((row) => row.title === 'לנגב אבק')?.due_date).toBe(appToday())
})
