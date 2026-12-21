import { expect, test } from '@playwright/test'
import { FAKE_SPACE_ID, FAKE_USER_ID, installSupabaseMock, makeFakeDb, seedSession, type FakeTask } from './support/mockSupabase'

// Today only marks tasks done; editing one happens under Home > Tasks. A
// line at the end of Today says so, with a button that goes there.

function today(offset = 0): string {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date()).split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + offset)).toISOString().slice(0, 10)
}

function task(id: string, title: string, dueOffset: number): FakeTask {
  return {
    id, space_id: FAKE_SPACE_ID, title, description: null,
    task_type: 'recurring', recurrence_mode: 'interval', interval_days: 7, weekly_days: null,
    end_condition: 'never', end_after_count: null, end_date: null, occurrences_completed: 0,
    points: 10, reminder_hour: 9, reminder_minute: 0, due_date: today(dueOffset),
    last_completed_date: null, last_completed_at: null, last_completed_by: null, last_completed_actor: null,
    is_done: false, assigned_to: null, created_by: FAKE_USER_ID, created_at: new Date().toISOString(),
    starts_at: null, expires_at: null, reminder_policy: null, cancelled_at: null, expired_at: null,
  }
}

test('Today says where to edit a task, and its button opens Home > Tasks', async ({ page }) => {
  // A phone-sized screen, so the saved picture looks like the app on a phone.
  await page.setViewportSize({ width: 390, height: 844 })
  await seedSession(page)
  await page.addInitScript(() => window.localStorage.setItem('househero.language', 'he'))
  await installSupabaseMock(page, makeFakeDb({ tasks: [task('t1', 'ניקוי שירותים', 0), task('t2', 'להכניס מדיח', 0), task('t3', 'קניות בסופר', 1)] }))
  await page.goto('/')

  const hint = page.locator('.edit-hint')
  await expect(hint).toContainText('כדי לערוך משימה, עוברים ל"הבית" ← "משימות".')
  await hint.scrollIntoViewIfNeeded()
  // A preview for review: CI keeps e2e-previews/ as a downloadable artifact.
  await page.screenshot({ path: 'e2e-previews/today-edit-hint.png' })
  await page.screenshot({ path: 'e2e-previews/today-edit-hint-full.png', fullPage: true })

  await hint.getByRole('button', { name: 'מעבר למשימות' }).click()
  await expect(page.locator('.home-sections').getByRole('tab', { name: 'משימות' })).toHaveAttribute('aria-selected', 'true')
})
