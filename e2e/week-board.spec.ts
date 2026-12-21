import { expect, test, type Page } from '@playwright/test'
import { openMoreOptions } from './support/taskForm'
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
  await expect(day(page, 2).getByRole('button', { name: /^הזזת/ })).toHaveCount(0)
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

const DANA = { id: '33333333-3333-4333-8333-333333333333', display_name: 'דנה', avatar_url: null, email: null, lifetime_points: 0, spendable_points: 0 }

test("today's tasks are marked done right on the board, and undone from the toast", async ({ page }) => {
  const db = makeFakeDb({ tasks: household() })
  await seed(page, db)
  await openWeek(page)

  // Only today's have a checkbox: the days ahead are for planning.
  await expect(page.getByRole('button', { name: /^סימון .* כבוצע/ })).toHaveCount(2)
  await day(page, 0).locator('.week-item', { hasText: 'להכניס מדיח' }).locator('.task-checkbox').click()
  await expect(day(page, 0).locator('.week-item-name')).toHaveText(['ניקוי שירותים'])
  expect(db.taskCompletions.map((row) => row.task_id)).toEqual(['dish'])

  await page.getByRole('button', { name: 'ביטול', exact: true }).click()
  await expect(day(page, 0).locator('.week-item-name')).toHaveText(['ניקוי שירותים', 'להכניס מדיח'])
  expect(db.taskCompletions).toEqual([])
})

test('a task opens from the board, and can be edited from there', async ({ page }) => {
  const db = makeFakeDb({ tasks: household() })
  await seed(page, db)
  await openWeek(page)

  await day(page, 3).locator('.week-item-main').click()
  await page.getByRole('dialog', { name: 'לנקות מקרר' }).getByRole('button', { name: 'עריכה', exact: true }).click()
  const form = page.getByRole('dialog', { name: 'עריכת משימה' })
  await form.getByLabel('שם', { exact: true }).fill('לנקות מקפיא')
  await form.getByRole('button', { name: 'שמירה', exact: true }).click()
  await expect(day(page, 3).locator('.week-item-name')).toHaveText(['לנקות מקפיא'])
  expect(db.tasks.find((row) => row.id === 'fridge')?.due_date).toBe(shift(3))
})

test('"add" on a day starts the new task on that day', async ({ page }) => {
  const db = makeFakeDb({ tasks: [] })
  await seed(page, db)
  await openWeek(page)

  await day(page, 4).getByRole('button', { name: /^הוספת משימה ל/ }).click()
  const form = page.getByRole('dialog', { name: 'משימה חדשה' })
  await expect(form).toContainText('מתחילה ב')
  await form.getByLabel('שם', { exact: true }).fill('לשטוף חלונות')
  await form.getByRole('button', { name: 'הוספת משימה', exact: true }).click()
  await expect(day(page, 4).locator('.week-item-name')).toHaveText(['לשטוף חלונות'])
  expect(db.tasks[0].due_date).toBe(shift(4))
})

test('the board says whose a task is, and shows the whole house on request', async ({ page }) => {
  await seed(page, makeFakeDb({
    otherPeople: [DANA],
    tasks: [task('mine', 'שלי', { assigned_to: FAKE_USER_ID }), task('hers', 'של דנה', { assigned_to: DANA.id })],
  }))
  await openWeek(page)

  await expect(day(page, 0).locator('.week-item-name')).toHaveText(['שלי'])
  await page.getByRole('button', { name: 'כל הבית', exact: true }).click()
  await expect(day(page, 0).locator('.week-item')).toHaveCount(2)
  await expect(day(page, 0).locator('.week-item', { hasText: 'של דנה' })).toContainText('שייכת לדנה')

  // Today follows the same choice.
  await page.locator('.tab-bar').getByRole('button', { name: 'היום', exact: true }).click()
  await expect(page.locator('.task-card')).toHaveCount(2)
})

test('a task taken in turns alternates along the week, and passes on when done', async ({ page }) => {
  const db = makeFakeDb({
    otherPeople: [DANA],
    tasks: [task('dish', 'להכניס מדיח', { interval_days: 2, assigned_to: FAKE_USER_ID, rotates: true })],
  })
  await seed(page, db)
  await openWeek(page)

  // Only my turns, then everyone's.
  await expect(day(page, 0).locator('.week-item')).toContainText('התור שלך')
  await expect(day(page, 2)).toContainText('יום פנוי')
  await expect(day(page, 4).locator('.week-item')).toContainText('התור שלך')
  await page.getByRole('button', { name: 'כל הבית', exact: true }).click()
  await expect(day(page, 2).locator('.week-item')).toContainText('התור של דנה')

  await day(page, 0).locator('.task-checkbox').click()
  await expect(day(page, 2).locator('.week-item')).toContainText('התור של דנה')
  await expect(day(page, 4).locator('.week-item')).toContainText('התור שלך')
  expect(db.tasks[0].assigned_to).toBe(DANA.id)

  await page.getByRole('button', { name: 'ביטול', exact: true }).click()
  await expect(day(page, 0).locator('.week-item')).toContainText('התור שלך')
  expect(db.tasks[0].assigned_to).toBe(FAKE_USER_ID)
})

test('the form offers turns only for a repeating task, and asks who starts', async ({ page }) => {
  const db = makeFakeDb({ otherPeople: [DANA], tasks: [] })
  await seed(page, db)
  await openWeek(page)

  await day(page, 0).getByRole('button', { name: /^הוספת משימה ל/ }).click()
  const form = page.getByRole('dialog', { name: 'משימה חדשה' })
  await form.getByLabel('שם', { exact: true }).fill('להוציא זבל')
  await openMoreOptions(form)
  const owner = form.getByLabel('שייכת ל')
  await owner.selectOption({ label: 'בתורות' })
  const turn = form.getByLabel(/^התור עכשיו של/)
  await expect(turn).toHaveValue(FAKE_USER_ID)
  await turn.selectOption({ label: 'דנה' })
  await form.getByRole('button', { name: 'פעם אחת', exact: true }).click()
  await expect(turn).toHaveCount(0)
  await form.getByRole('button', { name: 'כל שבוע', exact: true }).click()
  await form.getByRole('button', { name: 'הוספת משימה', exact: true }).click()
  await expect(form).toHaveCount(0)
  expect(db.tasks[0]).toMatchObject({ rotates: true, assigned_to: DANA.id })
})

test('missing time estimates are filled in one tap each, and feed the load', async ({ page }) => {
  const db = makeFakeDb({ tasks: household() })
  await seed(page, db)
  await openWeek(page)

  await expect(day(page, 3).locator('.week-load')).toHaveText("כ-15 דק'")
  await expect(page.getByText('ל-3 משימות אין הערכת זמן')).toBeVisible()
  await page.getByRole('button', { name: 'השלמה', exact: true }).click()
  const sheet = page.getByRole('dialog', { name: 'כמה זמן לוקחת כל משימה?' })
  await sheet.getByRole('button', { name: "לנקות מקרר: 1 ש'" }).click()
  await expect(sheet).toContainText('1 מתוך 3 הושלמו')
  // It stays in the list, so a slip can be corrected.
  await sheet.getByRole('button', { name: "לנקות מקרר: 30 דק'" }).click()
  await expect(sheet.getByRole('button', { name: "לנקות מקרר: 30 דק'" })).toHaveAttribute('aria-pressed', 'true')
  await sheet.getByRole('button', { name: 'סיום', exact: true }).click()

  await expect(day(page, 3).locator('.week-load')).toHaveText("כ-30 דק'")
  await expect(page.getByText('ל-2 משימות אין הערכת זמן')).toBeVisible()
  const fridge = db.tasks.find((row) => row.id === 'fridge')
  expect(fridge).toMatchObject({ duration_minutes: 30, points: 10 })
})

test('on a wide screen all seven days fit side by side', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await seed(page, makeFakeDb({ tasks: household() }))
  await openWeek(page)
  for (let n = 0; n < 7; n++) {
    const box = (await day(page, n).boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(1280)
    expect(box.width).toBeGreaterThan(130)
  }
})
