import { expect, test } from '@playwright/test'
import { FAKE_SPACE_ID, FAKE_USER_ID, installSupabaseMock, makeFakeDb, seedSession, type FakeDb, type FakeTask } from './support/mockSupabase'
import { cardAction } from './support/cardAction'
import { openHome } from './support/nav'

// Stage 2b: the task form opens on name, room and how often - enough to
// save - with ideas for common chores; the rest waits under "more options".
// The task list can give rooms to tasks that have none, and group by room.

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

  test('an idea fills the name, room, rhythm and length, then steps aside', async ({ page }) => {
    const db = makeFakeDb({ tasks: [task('t', 'קיים')] })
    await seed(page, db)
    await page.goto('/')
    const form = await openNewTask(page)

    const ideas = form.getByRole('group', { name: 'משימות בית נפוצות' })
    await expect(ideas.getByRole('button')).toHaveCount(12)
    await ideas.getByRole('button', { name: 'להחליף מצעים' }).click()

    await expect(form.locator('#task-title')).toHaveValue('להחליף מצעים')
    await expect(form.getByRole('button', { name: 'חדר שינה' })).toHaveAttribute('aria-pressed', 'true')
    await expect(form.getByRole('button', { name: 'כל שבועיים', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(ideas).toHaveCount(0)

    await form.getByRole('button', { name: 'הוספת משימה' }).click()
    await expect.poll(() => db.tasks.find((row) => row.title === 'להחליף מצעים')?.interval_days).toBe(14)
    const created = db.tasks.find((row) => row.title === 'להחליף מצעים')!
    expect(created.room).toBe('bedroom')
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

test.describe('sorting tasks by room', () => {
  const tasks = () => [
    task('dish', 'להכניס מדיח'),
    task('album', 'לבחור תמונות לאלבום'),
    task('toilet', 'ניקוי שירותים', { room: 'bathroom' }),
  ]

  test('guesses a room for each task without one and saves only on save', async ({ page }) => {
    const db = makeFakeDb({ tasks: tasks() })
    await seed(page, db)
    await page.goto('/')
    await openHome(page, 'משימות')

    await page.getByRole('button', { name: 'סידור 2 משימות בלי חדר' }).click()
    const sheet = page.getByRole('dialog', { name: 'לאיזה חדר שייכת כל משימה?' })
    await expect(sheet.getByLabel('החדר של להכניס מדיח')).toHaveValue('kitchen')
    await expect(sheet.getByLabel('החדר של לבחור תמונות לאלבום')).toHaveValue('')
    // Nothing is written while choosing.
    expect(db.tasks.find((row) => row.id === 'dish')?.room ?? null).toBeNull()

    await sheet.getByLabel('החדר של לבחור תמונות לאלבום').selectOption('living')
    await sheet.getByRole('button', { name: 'שמירת 2 משימות' }).click()

    await expect(page.getByText('2 משימות קיבלו חדר.')).toBeVisible()
    expect(db.tasks.find((row) => row.id === 'dish')?.room).toBe('kitchen')
    expect(db.tasks.find((row) => row.id === 'album')?.room).toBe('living')
    expect(db.tasks.find((row) => row.id === 'toilet')?.room).toBe('bathroom')
    await expect(page.getByRole('button', { name: /בלי חדר$/ })).toHaveCount(0)
  })

  test('a task left with no room and a cancel both change nothing', async ({ page }) => {
    const db = makeFakeDb({ tasks: tasks() })
    await seed(page, db)
    await page.goto('/')
    await openHome(page, 'משימות')

    await page.getByRole('button', { name: 'סידור 2 משימות בלי חדר' }).click()
    let sheet = page.getByRole('dialog', { name: 'לאיזה חדר שייכת כל משימה?' })
    await sheet.getByRole('button', { name: 'ביטול' }).click()
    await expect(sheet).toHaveCount(0)

    await page.getByRole('button', { name: 'סידור 2 משימות בלי חדר' }).click()
    sheet = page.getByRole('dialog', { name: 'לאיזה חדר שייכת כל משימה?' })
    await sheet.getByRole('button', { name: 'שמירת משימה אחת' }).click()
    await expect(page.getByText('משימה אחת קיבלה חדר.')).toBeVisible()
    expect(db.tasks.find((row) => row.id === 'album')?.room ?? null).toBeNull()
    expect(db.tasks.find((row) => row.id === 'dish')?.room).toBe('kitchen')
  })

  test('the list can be grouped by room, and remembers it', async ({ page }) => {
    await seed(page, makeFakeDb({ tasks: [...tasks(), task('pan', 'לנקות כיריים', { room: 'kitchen' })] }))
    await page.goto('/')
    await openHome(page, 'משימות')

    await page.getByRole('button', { name: 'קיבוץ לפי חדר' }).click()
    await expect(page.locator('.room-group .group-title')).toHaveText(['מטבח', 'אמבטיה', 'בלי חדר'])
    await expect(page.locator('.room-group').first().locator('.task-card')).toHaveCount(1)

    await page.reload()
    await openHome(page, 'משימות')
    await expect(page.getByRole('button', { name: 'קיבוץ לפי חדר' })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.room-group')).toHaveCount(3)
  })
})
