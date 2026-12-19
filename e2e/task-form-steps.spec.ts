import { expect, test } from '@playwright/test'
import { FAKE_SPACE_ID, FAKE_USER_ID, installSupabaseMock, makeFakeDb, seedSession, type FakeDb, type FakeTask } from './support/mockSupabase'
import { cardAction } from './support/cardAction'
import { openHome } from './support/nav'

// Stage 2b: the task form opens on a name and how often - enough to save -
// with ideas for common chores; the rest waits under "more options".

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

async function openNewTask(page: import('@playwright/test').Page) {
  await openHome(page, 'משימות')
  await page.locator('.fab').click()
  return page.getByRole('dialog', { name: 'משימה חדשה' })
}

test.describe('the two-step task form', () => {
  test('a recurring task takes a name and two taps', async ({ page }) => {
    const db = makeFakeDb({ tasks: [task('t', 'קיים')] })
    await seed(page, db)
    await page.goto('/')
    const form = await openNewTask(page)

    await expect(form.locator('.more-options')).not.toHaveAttribute('open', '')
    await form.locator('#task-title').fill('להשקות את הגינה')
    await form.getByRole('button', { name: 'כל יום', exact: true }).click()
    await form.getByRole('button', { name: 'הוספת משימה' }).click()

    await expect.poll(() => db.tasks.find((row) => row.title === 'להשקות את הגינה')?.interval_days).toBe(1)
    const created = db.tasks.find((row) => row.title === 'להשקות את הגינה')!
    expect(created.task_type).toBe('recurring')
    expect(created.recurrence_mode).toBe('interval')
    expect(created.points).toBe(10)
  })

  test('"once" saves a one-time task', async ({ page }) => {
    const db = makeFakeDb({ tasks: [task('t', 'קיים')] })
    await seed(page, db)
    await page.goto('/')
    const form = await openNewTask(page)

    await form.locator('#task-title').fill('לאסוף חבילה')
    await form.getByRole('button', { name: 'פעם אחת', exact: true }).click()
    await expect(form.getByRole('button', { name: 'פעם אחת', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await form.getByRole('button', { name: 'הוספת משימה' }).click()

    await expect.poll(() => db.tasks.find((row) => row.title === 'לאסוף חבילה')?.task_type).toBe('one_time')
  })

  test('"custom" still reaches set weekdays', async ({ page }) => {
    const db = makeFakeDb({ tasks: [task('t', 'קיים')] })
    await seed(page, db)
    await page.goto('/')
    const form = await openNewTask(page)

    await expect(form.getByRole('button', { name: 'ימים קבועים בשבוע' })).toHaveCount(0)
    await form.locator('#task-title').fill('לסדר את החדר')
    await form.getByRole('button', { name: 'מותאם', exact: true }).click()
    await form.getByRole('button', { name: 'ימים קבועים בשבוע' }).click()
    await form.locator('.weekday-row .weekday').nth(4).click()
    await form.getByRole('button', { name: 'הוספת משימה' }).click()

    await expect.poll(() => db.tasks.find((row) => row.title === 'לסדר את החדר')?.weekly_days).toEqual([4])
    expect(db.tasks.find((row) => row.title === 'לסדר את החדר')?.recurrence_mode).toBe('weekly_days')
  })

  test('an idea fills the name, rhythm and length, then steps aside', async ({ page }) => {
    const db = makeFakeDb({ tasks: [task('t', 'קיים')] })
    await seed(page, db)
    await page.goto('/')
    const form = await openNewTask(page)

    const ideas = form.getByRole('group', { name: 'משימות בית נפוצות' })
    await expect(ideas.getByRole('button')).toHaveCount(12)
    await ideas.getByRole('button', { name: 'להחליף מצעים' }).click()

    await expect(form.locator('#task-title')).toHaveValue('להחליף מצעים')
    await expect(form.getByRole('button', { name: 'כל שבועיים', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(ideas).toHaveCount(0)

    await form.getByRole('button', { name: 'הוספת משימה' }).click()
    await expect.poll(() => db.tasks.find((row) => row.title === 'להחליף מצעים')?.interval_days).toBe(14)
    const created = db.tasks.find((row) => row.title === 'להחליף מצעים')!
    expect(created.room ?? null).toBeNull()
    expect(created.duration_minutes).toBe(15)
    expect(created.points).toBe(10)
  })

  test('editing a plain weekly task opens folded, on its rhythm chip', async ({ page }) => {
    await seed(page, makeFakeDb({ tasks: [task('t', 'לנקות את הרובוט')] }))
    await page.goto('/')
    await openHome(page, 'משימות')
    await cardAction(page.locator('.task-card', { hasText: 'לנקות את הרובוט' }), 'עריכת לנקות את הרובוט')

    const form = page.getByRole('dialog', { name: 'עריכת משימה' })
    await expect(form.getByRole('button', { name: 'כל שבוע', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(form.locator('.more-options')).not.toHaveAttribute('open', '')
    // No ideas while editing.
    await expect(form.getByRole('group', { name: 'משימות בית נפוצות' })).toHaveCount(0)
  })

  test('editing a task with set weekdays and its own reminder shows all of it', async ({ page }) => {
    await seed(page, makeFakeDb({ tasks: [task('t', 'לסדר בגדים', { recurrence_mode: 'weekly_days', weekly_days: [4], reminder_hour: 14 })] }))
    await page.goto('/')
    await openHome(page, 'משימות')
    await cardAction(page.locator('.task-card', { hasText: 'לסדר בגדים' }), 'עריכת לסדר בגדים')

    const form = page.getByRole('dialog', { name: 'עריכת משימה' })
    await expect(form.getByRole('button', { name: 'מותאם', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(form.getByRole('button', { name: 'ימים קבועים בשבוע' })).toBeVisible()
    await expect(form.locator('.more-options')).toHaveAttribute('open', '')
    await expect(form.getByLabel('שעת התזכורת של המשימה')).toHaveValue('14:00')
  })
})
