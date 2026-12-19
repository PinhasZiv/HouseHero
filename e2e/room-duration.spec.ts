import { expect, test } from '@playwright/test'
import { FAKE_SPACE_ID, FAKE_USER_ID, installSupabaseMock, makeFakeDb, seedSession, type FakeDb, type FakeTask } from './support/mockSupabase'
import { cardAction } from './support/cardAction'
import { openHome } from './support/nav'
import { openMoreOptions } from './support/taskForm'

// Where a task happens and about how long it takes (0022): the form guesses
// the room from the name, a duration suggests the points, the card shows
// both, and a long task list can be searched and filtered by room.

function appToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date())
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
    points: 10, reminder_hour: 9, reminder_minute: 0, due_date: '2099-01-01',
    last_completed_date: null, last_completed_at: null, last_completed_by: null, last_completed_actor: null,
    is_done: false, assigned_to: null, created_by: FAKE_USER_ID, created_at: new Date().toISOString(),
    starts_at: null, expires_at: null, reminder_policy: null, cancelled_at: null, expired_at: null,
    ...overrides,
  }
}

test('the new-task form guesses the room from the name, and a duration suggests the points', async ({ page }) => {
  const db = makeFakeDb({ tasks: [task('t', 'קיים')] })
  await seed(page, db)
  await page.goto('/')
  await page.getByRole('button', { name: 'הוספת משימה' }).click()
  const form = page.getByRole('dialog', { name: 'משימה חדשה' })

  await form.locator('#task-title').fill('לשטוף כלים')
  await expect(form.getByRole('button', { name: 'מטבח' })).toHaveAttribute('aria-pressed', 'true')

  await openMoreOptions(form)
  await form.getByRole('button', { name: "15 דק'" }).click()
  await expect(form.getByLabel('כמה נקודות המשימה שווה')).toHaveValue('10')

  await form.getByRole('button', { name: 'הוספת משימה' }).click()
  await expect.poll(() => db.tasks.find((row) => row.title === 'לשטוף כלים')?.room).toBe('kitchen')
  const created = db.tasks.find((row) => row.title === 'לשטוף כלים')
  expect(created?.duration_minutes).toBe(15)
  expect(created?.points).toBe(10)
})

test('a room picked by hand is kept, and points typed by hand are kept', async ({ page }) => {
  await seed(page, makeFakeDb({ tasks: [task('t', 'קיים')] }))
  await page.goto('/')
  await page.getByRole('button', { name: 'הוספת משימה' }).click()
  const form = page.getByRole('dialog', { name: 'משימה חדשה' })

  await form.getByRole('button', { name: 'סלון' }).click()
  await form.locator('#task-title').fill('לשטוף כלים')
  await expect(form.getByRole('button', { name: 'סלון' })).toHaveAttribute('aria-pressed', 'true')
  await expect(form.getByRole('button', { name: 'מטבח' })).toHaveAttribute('aria-pressed', 'false')

  await openMoreOptions(form)
  await form.getByLabel('כמה נקודות המשימה שווה').fill('7')
  await form.getByRole('button', { name: "30 דק'" }).click()
  await expect(form.getByLabel('כמה נקודות המשימה שווה')).toHaveValue('7')
})

test("a card shows its room and about how long it takes", async ({ page }) => {
  await seed(page, makeFakeDb({ tasks: [task('t', 'לשטוף כלים', { room: 'kitchen', duration_minutes: 15, due_date: appToday() })] }))
  await page.goto('/')
  const card = page.locator('.task-card', { hasText: 'לשטוף כלים' })
  await expect(card.locator('.task-room')).toHaveText('מטבח')
  await expect(card.locator('.task-duration')).toHaveText("כ-15 דק'")
})

test('editing a task never re-guesses its room from a new name', async ({ page }) => {
  const db = makeFakeDb({ tasks: [task('t', 'משהו')] })
  await seed(page, db)
  await page.goto('/')
  await openHome(page, 'משימות')
  await cardAction(page.locator('.task-card', { hasText: 'משהו' }), 'עריכת משהו')
  const form = page.getByRole('dialog', { name: 'עריכת משימה' })
  await form.locator('#task-title').fill('לשטוף כלים')
  await expect(form.getByRole('button', { name: 'מטבח' })).toHaveAttribute('aria-pressed', 'false')
  await form.getByRole('button', { name: 'שמירה' }).click()
  await expect.poll(() => db.tasks[0].title).toBe('לשטוף כלים')
  expect(db.tasks[0].room ?? null).toBeNull()
})

test('a long task list can be searched and filtered by room', async ({ page }) => {
  await seed(
    page,
    makeFakeDb({
      tasks: [
        task('a', 'לשטוף כלים', { room: 'kitchen' }),
        task('b', 'לפרוק את המדיח', { room: 'kitchen' }),
        task('c', 'לנקות את המקלחת', { room: 'bathroom' }),
        task('d', 'להוציא את הזבל', { room: 'outside' }),
        task('e', 'לשלם חשבון'),
        task('f', 'להשקות את הגינה', { room: 'outside' }),
      ],
    }),
  )
  await page.goto('/')
  await openHome(page, 'משימות')

  await page.getByRole('searchbox', { name: 'חיפוש במשימות' }).fill('מקלחת')
  await expect(page.locator('.task-card')).toHaveCount(1)
  await expect(page.locator('.task-card')).toContainText('לנקות את המקלחת')

  await page.getByRole('searchbox', { name: 'חיפוש במשימות' }).fill('')
  const rooms = page.getByRole('group', { name: 'סינון לפי חדר' })
  await rooms.getByRole('button', { name: 'מטבח' }).click()
  await expect(page.locator('.task-card')).toHaveCount(2)
  await rooms.getByRole('button', { name: 'מטבח' }).click()
  await expect(page.locator('.task-card')).toHaveCount(6)

  await page.getByRole('searchbox', { name: 'חיפוש במשימות' }).fill('אין כזה')
  await expect(page.getByText('אין משימות שמתאימות לחיפוש.')).toBeVisible()
})

test('a short task list has no search box', async ({ page }) => {
  await seed(page, makeFakeDb({ tasks: [task('a', 'לשטוף כלים'), task('b', 'לפרוק את המדיח')] }))
  await page.goto('/')
  await openHome(page, 'משימות')
  await expect(page.getByRole('searchbox')).toHaveCount(0)
})
