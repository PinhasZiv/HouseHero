import { expect, test } from '@playwright/test'
import { FAKE_SPACE_ID, FAKE_USER_ID, installSupabaseMock, makeFakeDb, seedSession, type FakeDb, type FakeTask } from './support/mockSupabase'
import { cardAction } from './support/cardAction'
import { openHome } from './support/nav'
import { openMoreOptions } from './support/taskForm'

// About how long a task takes (0022): a duration suggests the points, the
// card shows it, and a long task list can be searched. Rooms were taken out
// at the user's ask - nothing in the app shows or writes one.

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

test('a duration suggests the points and is saved with the task', async ({ page }) => {
  const db = makeFakeDb({ tasks: [task('t', 'קיים')] })
  await seed(page, db)
  await page.goto('/')
  await page.getByRole('button', { name: 'הוספת משימה' }).click()
  const form = page.getByRole('dialog', { name: 'משימה חדשה' })

  await form.locator('#task-title').fill('לשטוף כלים')
  await openMoreOptions(form)
  await form.getByRole('button', { name: "15 דק'" }).click()
  await expect(form.getByLabel('כמה נקודות המשימה שווה')).toHaveValue('10')

  await form.getByRole('button', { name: 'הוספת משימה' }).click()
  await expect.poll(() => db.tasks.find((row) => row.title === 'לשטוף כלים')?.duration_minutes).toBe(15)
  const created = db.tasks.find((row) => row.title === 'לשטוף כלים')!
  expect(created.points).toBe(10)
  // No room is sent, so the column keeps whatever it had (here, nothing).
  expect(created.room ?? null).toBeNull()
})

test('points typed by hand are kept when a duration is picked', async ({ page }) => {
  await seed(page, makeFakeDb({ tasks: [task('t', 'קיים')] }))
  await page.goto('/')
  await page.getByRole('button', { name: 'הוספת משימה' }).click()
  const form = page.getByRole('dialog', { name: 'משימה חדשה' })

  await form.locator('#task-title').fill('לשטוף כלים')
  await openMoreOptions(form)
  await form.getByLabel('כמה נקודות המשימה שווה').fill('7')
  await form.getByRole('button', { name: "30 דק'" }).click()
  await expect(form.getByLabel('כמה נקודות המשימה שווה')).toHaveValue('7')
})

test('the form and the card show no room, even for a task that has one stored', async ({ page }) => {
  const db = makeFakeDb({ tasks: [task('t', 'לשטוף כלים', { room: 'kitchen', duration_minutes: 15, due_date: appToday() })] })
  await seed(page, db)
  await page.goto('/')
  const card = page.locator('.task-card', { hasText: 'לשטוף כלים' })
  await expect(card.locator('.task-duration')).toHaveText("כ-15 דק'")
  await expect(card).not.toContainText('מטבח')

  await openHome(page, 'משימות')
  await cardAction(page.locator('.task-card', { hasText: 'לשטוף כלים' }), 'עריכת לשטוף כלים')
  const form = page.getByRole('dialog', { name: 'עריכת משימה' })
  await expect(form.getByRole('button', { name: 'מטבח' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /חדר/ })).toHaveCount(0)
})

test('a long task list can be searched', async ({ page }) => {
  await seed(
    page,
    makeFakeDb({
      tasks: [
        task('a', 'לשטוף כלים'),
        task('b', 'לפרוק את המדיח'),
        task('c', 'לנקות את המקלחת'),
        task('d', 'להוציא את הזבל'),
        task('e', 'לשלם חשבון'),
        task('f', 'להשקות את הגינה'),
      ],
    }),
  )
  await page.goto('/')
  await openHome(page, 'משימות')

  await page.getByRole('searchbox', { name: 'חיפוש במשימות' }).fill('מקלחת')
  await expect(page.locator('.task-card')).toHaveCount(1)
  await expect(page.locator('.task-card')).toContainText('לנקות את המקלחת')

  await page.getByRole('searchbox', { name: 'חיפוש במשימות' }).fill('')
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
