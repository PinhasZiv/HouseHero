import { expect, test } from '@playwright/test'
import { FAKE_SPACE_ID, FAKE_USER_ID, installSupabaseMock, makeFakeDb, seedSession, type FakeDb } from './support/mockSupabase'
import { cardAction } from './support/cardAction'
import { openHome } from './support/nav'

/** A date `offset` days from "today" as the app itself sees it - the fake
 *  profile's own timezone, which runs ahead of UTC late in the evening. */
function isoDaysFromToday(offset: number): string {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date()).split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + offset)).toISOString().slice(0, 10)
}

async function seed(page: import('@playwright/test').Page, db: FakeDb) {
  await seedSession(page)
  await page.addInitScript(() => window.localStorage.setItem('househero.language', 'he'))
  await installSupabaseMock(page, db)
}

// A recurring task's own completion never sets is_done - it just advances
// due_date to the next occurrence, since the task keeps going. Converting
// that task to one_time (or time_limited) part-way through its life used to
// leave that stale, already-past due_date in place with is_done still
// false, so the "new" one-time task reopened itself the moment that date
// arrived - even though, from a one-time task's perspective, its one and
// only completion already happened under the recurring identity.

test.describe('converting a completed recurring task to one-time', () => {
  test('does not resurrect it once its carried-over due date arrives', async ({ page }) => {
    const db = makeFakeDb({
      tasks: [
        {
          id: 'task-airtag', space_id: FAKE_SPACE_ID, title: 'לאסוף AirTag', description: null,
          task_type: 'recurring', recurrence_mode: 'interval', interval_days: 1, weekly_days: null,
          end_condition: 'never', end_after_count: null, end_date: null,
          // Already completed once as recurring - due_date already advanced
          // to today by that completion, exactly the scenario that resurfaced it.
          occurrences_completed: 1,
          points: 5, reminder_hour: 9, reminder_minute: 0, due_date: isoDaysFromToday(0),
          last_completed_date: isoDaysFromToday(-1), last_completed_at: new Date(Date.now() - 86_400_000).toISOString(),
          last_completed_by: [FAKE_USER_ID], last_completed_actor: FAKE_USER_ID,
          is_done: false, assigned_to: null, created_by: FAKE_USER_ID, created_at: new Date().toISOString(),
          starts_at: null, expires_at: null, reminder_policy: null, cancelled_at: null, expired_at: null,
        },
      ],
    })
    await seed(page, db)
    await page.goto('/')
    await openHome(page, 'משימות')

    // It's still open (recurring, due today) before the edit.
    await expect(page.locator('.task-card', { hasText: 'לאסוף AirTag' })).toBeVisible()

    await cardAction(page.locator('.task-card', { hasText: 'לאסוף AirTag' }), 'עריכת לאסוף AirTag')
    await page.getByRole('button', { name: 'פעם אחת', exact: true }).click()
    await page.locator('.sheet').getByRole('button', { name: 'שמירה' }).click()

    // The save is async - checking db right after the click raced it.
    await expect.poll(() => db.tasks[0].is_done).toBe(true)
    // Moved into the completed section, not still asking to be done again.
    await expect(page.locator('.completed-group')).toBeVisible()
    await page.locator('.completed-group summary').click()
    await expect(page.locator('.completed-group .task-card', { hasText: 'לאסוף AirTag' })).toBeVisible()
  })

  test('a never-completed recurring task stays open (late) after the same conversion', async ({ page }) => {
    const db = makeFakeDb({
      tasks: [
        {
          id: 'task-dishes', space_id: FAKE_SPACE_ID, title: 'לשטוף כלים', description: null,
          task_type: 'recurring', recurrence_mode: 'interval', interval_days: 3, weekly_days: null,
          end_condition: 'never', end_after_count: null, end_date: null,
          // Never completed - genuinely overdue, and should stay that way.
          occurrences_completed: 0,
          points: 5, reminder_hour: 9, reminder_minute: 0, due_date: isoDaysFromToday(-2),
          last_completed_date: null, last_completed_at: null, last_completed_by: null, last_completed_actor: null,
          is_done: false, assigned_to: null, created_by: FAKE_USER_ID, created_at: new Date().toISOString(),
          starts_at: null, expires_at: null, reminder_policy: null, cancelled_at: null, expired_at: null,
        },
      ],
    })
    await seed(page, db)
    await page.goto('/')
    await openHome(page, 'משימות')

    await cardAction(page.locator('.task-card', { hasText: 'לשטוף כלים' }), 'עריכת לשטוף כלים')
    await page.getByRole('button', { name: 'פעם אחת', exact: true }).click()
    await page.locator('.sheet').getByRole('button', { name: 'שמירה' }).click()

    // Wait for the save to land, or is_done would trivially still be false.
    await expect(page.locator('.sheet:has(form)')).toHaveCount(0)
    expect(db.tasks[0].task_type).toBe('one_time')
    expect(db.tasks[0].is_done).toBe(false)
    await expect(page.locator('.task-card', { hasText: 'לשטוף כלים' })).toBeVisible()
    await expect(page.locator('.completed-group')).toHaveCount(0)
  })
})
