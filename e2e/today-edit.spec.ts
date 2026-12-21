import { expect, test } from '@playwright/test'
import { FAKE_SPACE_ID, FAKE_USER_ID, installSupabaseMock, makeFakeDb, seedSession, type FakeTask } from './support/mockSupabase'

// A task can be edited straight from Today, from its card's "more" menu,
// without going to Home > Tasks or scrolling to find a way there.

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

test('a task on Today can be edited from its card, without leaving Today', async ({ page }) => {
  // A phone-sized screen, so the saved picture looks like the app on a phone.
  await page.setViewportSize({ width: 390, height: 844 })
  await seedSession(page)
  await page.addInitScript(() => window.localStorage.setItem('househero.language', 'he'))
  const db = makeFakeDb({ tasks: [task('t1', 'ניקוי שירותים', 0), task('t2', 'להכניס מדיח', 0), task('t3', 'קניות בסופר', 1)] })
  await installSupabaseMock(page, db)
  await page.goto('/')

  const card = page.locator('.task-card', { hasText: 'ניקוי שירותים' })
  await card.getByRole('button', { name: 'פעולות נוספות: ניקוי שירותים' }).click()
  const menu = page.getByRole('dialog', { name: 'ניקוי שירותים' })
  await expect(menu.getByRole('button', { name: 'עריכת ניקוי שירותים' })).toContainText('עריכה')
  // A preview for review: CI keeps e2e-previews/ as a downloadable artifact.
  await page.waitForTimeout(400)
  await page.screenshot({ path: 'e2e-previews/today-edit-menu.png' })

  await menu.getByRole('button', { name: 'עריכת ניקוי שירותים' }).click()
  const form = page.getByRole('dialog', { name: 'עריכת משימה' })
  await expect(form.locator('#task-title')).toHaveValue('ניקוי שירותים')
  await form.locator('#task-title').fill('ניקוי שירותים ומקלחת')
  await form.getByRole('button', { name: 'שמירה', exact: true }).click()

  await expect.poll(() => db.tasks.find((row) => row.id === 't1')?.title).toBe('ניקוי שירותים ומקלחת')
  // Still on Today, showing the new name.
  await expect(page.locator('.task-card', { hasText: 'ניקוי שירותים ומקלחת' })).toBeVisible()
  await expect(page.locator('.tab-bar').getByRole('button', { name: 'היום' })).toHaveAttribute('aria-current', 'page')
})

test('editing on Today keeps the task in its own space, whichever is selected', async ({ page }) => {
  const OTHER = '44444444-4444-4444-8444-444444444444'
  await seedSession(page)
  await page.addInitScript((id) => {
    window.localStorage.setItem('househero.language', 'he')
    window.localStorage.setItem('househero.currentSpace', id)
  }, OTHER)
  const db = makeFakeDb({ tasks: [task('t1', 'ניקוי שירותים', 0)] })
  db.spaces.push({ ...db.spaces[0], id: OTHER, name: 'אצל ההורים' })
  await installSupabaseMock(page, db)
  await page.goto('/')

  await page.getByRole('button', { name: 'פעולות נוספות: ניקוי שירותים' }).click()
  const members = page.waitForRequest((request) => request.url().includes('/space_members'))
  await page.getByRole('button', { name: 'עריכת ניקוי שירותים' }).click()
  // Whoever it can be assigned to comes from the task's space too.
  expect((await members).url()).toContain(FAKE_SPACE_ID)
  const form = page.getByRole('dialog', { name: 'עריכת משימה' })
  await form.locator('#task-title').fill('ניקוי שירותים ומקלחת')
  await form.getByRole('button', { name: 'שמירה', exact: true }).click()

  await expect.poll(() => db.tasks[0].title).toBe('ניקוי שירותים ומקלחת')
  expect(db.tasks[0].space_id).toBe(FAKE_SPACE_ID)
})
