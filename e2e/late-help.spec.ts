import { expect, test } from '@playwright/test'
import { FAKE_SPACE_ID, FAKE_USER_ID, installSupabaseMock, makeFakeDb, seedSession, type FakeDb, type FakeTask } from './support/mockSupabase'

// A task late for three days or more gets a way out under its card -
// tomorrow, skip this time, or change how often - instead of only another
// reminder. Nothing changes until one of them is tapped.

function isoDaysFromToday(offset: number): string {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date()).split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + offset)).toISOString().slice(0, 10)
}

async function seed(page: import('@playwright/test').Page, db: FakeDb) {
  await seedSession(page)
  await page.addInitScript(() => window.localStorage.setItem('househero.language', 'he'))
  await installSupabaseMock(page, db)
}

function task(daysLate: number, overrides: Partial<FakeTask> = {}): FakeTask {
  return {
    id: 'fridge', space_id: FAKE_SPACE_ID, title: 'לנקות מקרר', description: null,
    task_type: 'recurring', recurrence_mode: 'interval', interval_days: 14, weekly_days: null,
    end_condition: 'never', end_after_count: null, end_date: null, occurrences_completed: 0,
    points: 10, reminder_hour: 9, reminder_minute: 0, due_date: isoDaysFromToday(-daysLate),
    last_completed_date: null, last_completed_at: null, last_completed_by: null, last_completed_actor: null,
    is_done: false, assigned_to: null, created_by: FAKE_USER_ID, created_at: new Date().toISOString(),
    starts_at: null, expires_at: null, reminder_policy: null, cancelled_at: null, expired_at: null,
    ...overrides,
  }
}

const card = (page: import('@playwright/test').Page) => page.locator('.task-card', { hasText: 'לנקות מקרר' })
const help = (page: import('@playwright/test').Page) => card(page).locator('.late-help')

test('a task four days late offers a way out, and "move to tomorrow" moves only its due date', async ({ page }) => {
  const db = makeFakeDb({ tasks: [task(4)] })
  await seed(page, db)
  await page.goto('/')

  await expect(help(page)).toContainText('מחכה כבר 4 ימים')
  await expect(help(page).getByRole('button')).toHaveText(['להעביר למחר', 'לדלג הפעם', 'לשנות תדירות'])

  await help(page).getByRole('button', { name: 'להעביר למחר' }).click()
  await expect(page.locator('.toast')).toContainText('לנקות מקרר הועברה למחר')
  expect(db.tasks[0].due_date).toBe(isoDaysFromToday(1))
  expect(db.tasks[0].interval_days).toBe(14)
  expect(db.taskCompletions).toHaveLength(0)
  await expect(page.getByRole('heading', { name: 'באיחור' })).toHaveCount(0)
})

test('"skip this time" skips the occurrence like the skip button', async ({ page }) => {
  const db = makeFakeDb({ tasks: [task(5)] })
  await seed(page, db)
  await page.goto('/')

  await help(page).getByRole('button', { name: 'לדלג הפעם' }).click()
  await expect(page.locator('.toast')).toContainText('דילגת על לנקות מקרר הפעם')
  expect(db.taskSkips).toHaveLength(1)
  expect(db.taskCompletions).toHaveLength(0)
})

test('"change how often" opens the task to edit', async ({ page }) => {
  const db = makeFakeDb({ tasks: [task(3)] })
  await seed(page, db)
  await page.goto('/')

  await help(page).getByRole('button', { name: 'לשנות תדירות' }).click()
  const form = page.getByRole('dialog', { name: 'עריכת משימה' })
  await expect(form).toBeVisible()
  await expect(form.getByRole('textbox').first()).toHaveValue('לנקות מקרר')
  // Nothing saved just by opening it.
  expect(db.tasks[0].interval_days).toBe(14)
})

test('two days late, or snoozed, is just a reminder', async ({ page }) => {
  const db = makeFakeDb({
    tasks: [task(2), task(6, { id: 'oven', title: 'לנקות תנור' })],
  })
  db.snoozes.set('oven', new Date(Date.now() + 3 * 3600_000).toISOString())
  await seed(page, db)
  await page.goto('/')

  await expect(card(page)).toContainText('איחור של יומיים')
  await expect(help(page)).toHaveCount(0)
  await expect(page.locator('.task-card', { hasText: 'לנקות תנור' })).toContainText('מושהה עד')
  await expect(page.locator('.late-help')).toHaveCount(0)
})

test('Home > Tasks offers the same three ways out', async ({ page }) => {
  const db = makeFakeDb({ tasks: [task(4)] })
  await seed(page, db)
  await page.goto('/?tab=tasks')

  await expect(help(page).getByRole('button')).toHaveText(['להעביר למחר', 'לדלג הפעם', 'לשנות תדירות'])
  await help(page).getByRole('button', { name: 'לשנות תדירות' }).click()
  await expect(page.getByRole('dialog', { name: 'עריכת משימה' })).toBeVisible()
  await page.keyboard.press('Escape')

  await help(page).getByRole('button', { name: 'להעביר למחר' }).click()
  await expect(page.locator('.toast')).toContainText('לנקות מקרר הועברה למחר')
  expect(db.tasks[0].due_date).toBe(isoDaysFromToday(1))
})
