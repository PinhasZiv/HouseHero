import { expect, test } from '@playwright/test'
import { FAKE_SPACE_ID, FAKE_USER_ID, installSupabaseMock, makeFakeDb, seedSession, type FakeDb, type FakeTask } from './support/mockSupabase'
import { openHome } from './support/nav'

const OTHER_ID = '33333333-3333-4333-8333-333333333333'

function isoDaysFromToday(offset: number): string {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date()).split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + offset)).toISOString().slice(0, 10)
}

async function seed(page: import('@playwright/test').Page, db: FakeDb) {
  await seedSession(page)
  await page.addInitScript(() => window.localStorage.setItem('househero.language', 'he'))
  await installSupabaseMock(page, db)
}

function task(id: string, title: string, duration_minutes: number | null): FakeTask {
  return {
    id, space_id: FAKE_SPACE_ID, title, description: null,
    task_type: 'recurring', recurrence_mode: 'interval', interval_days: 7, weekly_days: null,
    end_condition: 'never', end_after_count: null, end_date: null, occurrences_completed: 1,
    points: 10, reminder_hour: 9, reminder_minute: 0, due_date: isoDaysFromToday(7),
    last_completed_date: isoDaysFromToday(0), last_completed_at: new Date().toISOString(), last_completed_by: [FAKE_USER_ID], last_completed_actor: FAKE_USER_ID,
    is_done: false, assigned_to: null, created_by: FAKE_USER_ID, created_at: new Date().toISOString(),
    starts_at: null, expires_at: null, reminder_policy: null, cancelled_at: null, expired_at: null,
    duration_minutes,
  }
}

function done(id: string, task_id: string, user_id: string, daysAgo: number) {
  return {
    id, task_id, user_id, points_awarded: 10, completed_on: isoDaysFromToday(-daysAgo),
    created_at: `${isoDaysFromToday(-daysAgo)}T10:00:00Z`, completion_group: null, prev_due_date: isoDaysFromToday(-daysAgo),
  }
}

test("the week's minutes per person, by time estimate, with no estimate counting 15", async ({ page }) => {
  const db = makeFakeDb({
    tasks: [task('floor', 'לשטוף רצפה', 60), task('dishes', 'לשטוף כלים', null)],
    otherPeople: [{ id: OTHER_ID, display_name: 'דנה כהן', avatar_url: null, email: 'dana@example.com', lifetime_points: 10, spendable_points: 10 }],
    taskCompletions: [
      done('c1', 'floor', FAKE_USER_ID, 0),
      done('c2', 'dishes', OTHER_ID, 0),
      // Last week's work isn't this week's.
      done('c3', 'floor', OTHER_ID, 8),
    ],
  })
  await seed(page, db)
  await page.goto('/')
  await openHome(page, 'סטטיסטיקות')

  const card = page.locator('.house-balance')
  await expect(card).toContainText('השבוע עבדתם יחד שעה ו-15 דקות')
  await expect(card.locator('.balance-seg')).toHaveCount(2)
  await expect(card.locator('.balance-legend li').first()).toContainText('שעה')
  await expect(card.locator('.balance-legend li', { hasText: 'דנה' })).toContainText('15 דקות')
})

test('no work this week, no balance card', async ({ page }) => {
  const db = makeFakeDb({
    tasks: [task('floor', 'לשטוף רצפה', 60)],
    taskCompletions: [done('c3', 'floor', FAKE_USER_ID, 8)],
  })
  await seed(page, db)
  await page.goto('/')
  await openHome(page, 'סטטיסטיקות')
  await expect(page.locator('.leaderboard-row')).toHaveCount(1)
  await expect(page.locator('.house-balance')).toHaveCount(0)
})
