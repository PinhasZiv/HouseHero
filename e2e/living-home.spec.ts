import { expect, test, type Page } from '@playwright/test'
import { FAKE_SPACE_ID, FAKE_USER_ID, installSupabaseMock, makeFakeDb, seedSession, type FakeDb, type FakeTask } from './support/mockSupabase'

// Stage 3, "a living home": the band at the top of Today follows the hour,
// the empty moments get a small drawing, and with reduced motion asked for
// nothing on the screen moves at all.

function dayIn(time: number): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(time))
}

function task(id: string, title: string, due: string, overrides: Partial<FakeTask> = {}): FakeTask {
  return {
    id, space_id: FAKE_SPACE_ID, title, description: null,
    task_type: 'recurring', recurrence_mode: 'interval', interval_days: 1, weekly_days: null,
    end_condition: 'never', end_after_count: null, end_date: null, occurrences_completed: 0,
    points: 10, reminder_hour: 9, reminder_minute: 0, due_date: due,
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

/** A moment yesterday at the given hour in Jerusalem. Yesterday, not some
 *  fixed date: the seeded session is only valid until an hour from now, so
 *  a frozen clock in the future would sign the app out. */
function yesterdayAt(hour: number): number {
  const [y, m, d] = dayIn(Date.now()).split('-').map(Number)
  for (const offset of [2, 3]) {
    const time = Date.UTC(y, m - 1, d - 1, hour - offset, 30)
    const shown = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Jerusalem' }).format(new Date(time)))
    if (shown === hour) return time
  }
  throw new Error(`no Jerusalem offset gives ${hour}:30`)
}

for (const [hour, phase] of [
  [8, 'morning'],
  [14, 'noon'],
  [19, 'evening'],
  [23, 'night'],
] as const) {
  test(`Today's band reads ${phase} at ${hour}:30`, async ({ page }) => {
    const now = yesterdayAt(hour)
    await seed(page, makeFakeDb({ tasks: [task('t', 'להכניס מדיח', dayIn(now))] }))
    await page.clock.install({ time: now })
    await page.goto('/')
    await expect(page.locator('.today-hero')).toHaveClass(new RegExp(`\\bphase-${phase}\\b`))
  })
}

test('an empty home shows the clean-house drawing, hidden from screen readers', async ({ page }) => {
  await seed(page, makeFakeDb({ tasks: [] }))
  await page.goto('/')
  const drawing = page.locator('.empty-state svg.illustration')
  await expect(drawing).toBeVisible()
  await expect(drawing).toHaveAttribute('aria-hidden', 'true')
})

test.describe('with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' })

  test('nothing animates, even while a task is being ticked off', async ({ page }) => {
    const now = Date.now()
    await seed(page, makeFakeDb({ tasks: [task('a', 'להכניס מדיח', dayIn(now)), task('b', 'לקפל כביסה', dayIn(now))] }))
    await page.goto('/')
    await expect(page.locator('.task-card')).toHaveCount(2)
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)

    await page.locator('.task-card', { hasText: 'להכניס מדיח' }).locator('.task-checkbox').click()
    await expect(page.locator('.task-checkbox-checked')).toHaveCount(1)
    expect(await page.evaluate(() => document.getAnimations().map((a) => (a as CSSAnimation).animationName ?? a.id))).toEqual([])
  })
})

test('without reduced motion, ticking a task off plays the short fill', async ({ page }) => {
  const now = Date.now()
  await seed(page, makeFakeDb({ tasks: [task('a', 'להכניס מדיח', dayIn(now)), task('b', 'לקפל כביסה', dayIn(now))] }))
  await page.goto('/')
  // Read the duration the stylesheet gives the fill, whether or not it is
  // still running by the time the check looks.
  await page.locator('.task-card', { hasText: 'להכניס מדיח' }).locator('.task-checkbox').click()
  const circle = page.locator('.task-checkbox-checked .task-checkbox-circle')
  await expect(circle).toHaveCount(1)
  const style = await circle.evaluate((el) => {
    const s = getComputedStyle(el)
    return { name: s.animationName, duration: s.animationDuration }
  })
  expect(style.name).toBe('check-fill')
  expect(parseFloat(style.duration) * (style.duration.endsWith('ms') ? 1 : 1000)).toBeLessThanOrEqual(400)
})
