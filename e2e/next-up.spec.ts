import { expect, test, type Page } from '@playwright/test'
import { FAKE_SPACE_ID, FAKE_USER_ID, installSupabaseMock, makeFakeDb, seedSession, type FakeDb, type FakeTask } from './support/mockSupabase'

// Stage 4a: Today marks the one task to do next, and "I have X minutes"
// lists what fits in a free moment - late first, never over the time.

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

test('the most urgent task is marked as next, and only when there is a choice', async ({ page }) => {
  await seed(page, makeFakeDb({
    tasks: [
      task('dish', 'להכניס מדיח', { duration_minutes: 5 }),
      task('wc', 'לנקות שירותים', { due_date: shift(-3), interval_days: 7 }),
    ],
  }))
  await page.goto('/')

  const next = page.locator('.task-card.task-next')
  await expect(next).toHaveCount(1)
  await expect(next).toContainText('לנקות שירותים')
  await expect(next.locator('.badge-next')).toHaveText('הדבר הבא')
})

test('the first card on Today comes before the helpers under it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await seed(page, makeFakeDb({ tasks: [task('dish', 'להכניס מדיח'), task('wc', 'לנקות שירותים', { due_date: shift(-3) })] }))
  await page.goto('/')
  const first = await page.locator('.task-card').first().boundingBox()
  const last = await page.locator('.task-card').last().boundingBox()
  const picker = await page.locator('.minutes-picker').boundingBox()
  expect(first!.y).toBeLessThan(844 / 3)
  expect(picker!.y).toBeGreaterThan(last!.y)
})

test('a single waiting task is not called out as next', async ({ page }) => {
  await seed(page, makeFakeDb({ tasks: [task('dish', 'להכניס מדיח')] }))
  await page.goto('/')
  await expect(page.locator('.task-card')).toHaveCount(1)
  await expect(page.locator('.task-next')).toHaveCount(0)
})

test('"I have X minutes" fills the time, late first, and lets you tick one off', async ({ page }) => {
  const db = makeFakeDb({
    tasks: [
      task('wc', 'לנקות שירותים', { due_date: shift(-2), duration_minutes: 15 }),
      task('dish', 'להכניס מדיח', { duration_minutes: 5 }),
      task('cook', 'לבשל לשבוע', { duration_minutes: 60 }),
      task('bill', 'לשלם חשבון'),
      task('fold', 'לקפל כביסה', { due_date: shift(1), duration_minutes: 5 }),
      task('far', 'לנקות את המקרר', { due_date: shift(5), duration_minutes: 5 }),
    ],
  })
  await seed(page, db)
  await page.goto('/')

  const picker = page.getByRole('group', { name: 'משימות לזמן פנוי' })
  await picker.getByRole('button', { name: '5 דקות', exact: true }).click()
  const plan = page.locator('.minutes-plan')
  await expect(plan.locator('.minutes-name')).toHaveText(['להכניס מדיח'])

  await picker.getByRole('button', { name: '30 דקות', exact: true }).click()
  await expect(plan.locator('.minutes-name')).toHaveText(['לנקות שירותים', 'להכניס מדיח', 'לקפל כביסה'])
  await expect(plan.locator('.minutes-summary')).toHaveText('3 משימות, בערך 25 דקות')
  await expect(plan.locator('.minutes-row', { hasText: 'לקפל כביסה' })).toContainText('מוקדם')
  // Five days away is not "soon", and a 60-minute task never fits in 30.
  await expect(plan).not.toContainText('לנקות את המקרר')
  await expect(plan).not.toContainText('לבשל לשבוע')

  await plan.getByRole('button', { name: 'בוצע עכשיו: להכניס מדיח' }).click()
  await expect.poll(() => db.tasks.find((row) => row.id === 'dish')?.last_completed_date).toBe(appToday())

  // A second tap on the same chip folds the list away.
  await picker.getByRole('button', { name: '30 דקות', exact: true }).click()
  await expect(plan).toHaveCount(0)
})

test('says so when nothing fits the time', async ({ page }) => {
  await seed(page, makeFakeDb({ tasks: [task('cook', 'לבשל לשבוע', { duration_minutes: 60 }), task('bill', 'לשלם חשבון')] }))
  await page.goto('/')
  await page.getByRole('group', { name: 'משימות לזמן פנוי' }).getByRole('button', { name: '5 דקות', exact: true }).click()
  await expect(page.locator('.minutes-empty')).toHaveText('אין משימה פתוחה שנכנסת ב-5 דקות. משימה בלי הערכת זמן נחשבת 15 דקות.')
})
