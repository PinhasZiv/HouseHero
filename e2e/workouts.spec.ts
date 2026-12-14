import { expect, test, type Page } from '@playwright/test'
import { FAKE_USER_ID, installSupabaseMock, makeFakeDb, seedSession, type FakeDb, type FakeWorkoutSettings } from './support/mockSupabase'

// The ski training program moved to its own app, SkiHero. Until the tab is
// removed, HouseHero's workout tab and its More row only point there: nothing
// can be logged or changed in HouseHero's copy any more. The program itself
// is tested in SkiHero, which carries this suite's earlier tests.

const SKIHERO_URL = 'https://pinhasziv.github.io/SkiHero/'

function appToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date())
}

function settings(overrides: Partial<FakeWorkoutSettings> = {}): FakeWorkoutSettings {
  return {
    user_id: FAKE_USER_ID,
    enabled: true,
    program_start: appToday(),
    goal_date: '2099-01-01',
    phase: 1,
    phase_started_on: appToday(),
    jumps_cleared: false,
    reminder_hour: null,
    reminder_minute: 0,
    training_days: [0, 1, 2, 3, 4, 5, 6],
    ...overrides,
  }
}

async function seed(page: Page, db: FakeDb) {
  await seedSession(page)
  await page.addInitScript(() => window.localStorage.setItem('househero.language', 'he'))
  await installSupabaseMock(page, db)
}

const tabBar = (page: Page) => page.locator('.tab-bar')

test('someone with the program sees the tab, and it points to SkiHero', async ({ page }) => {
  await seed(page, { ...makeFakeDb(), workoutSettings: settings() })
  await page.goto('/')
  await tabBar(page).getByRole('button', { name: 'אימון' }).click()

  await expect(page.getByRole('heading', { name: 'האימונים עברו ל-SkiHero' })).toBeVisible()
  const link = page.getByRole('link', { name: 'פתיחת SkiHero' })
  await expect(link).toHaveAttribute('href', SKIHERO_URL)
  await expect(link).toHaveAttribute('target', '_blank')
  // Nothing of the old screen is left to log or change.
  await expect(page.locator('.workout-item')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /סיום/ })).toHaveCount(0)
})

test('the pointer stays after HouseHero reminders are switched off', async ({ page }) => {
  // Switching the reminders over to SkiHero sets enabled to false here.
  await seed(page, { ...makeFakeDb(), workoutSettings: settings({ enabled: false }) })
  await page.goto('/?tab=workouts')
  await expect(page.locator('.moved-to-skihero')).toBeVisible()
  await expect(tabBar(page).getByRole('button', { name: 'אימון' })).toBeVisible()
})

test('a workout reminder opened from HouseHero lands on the pointer', async ({ page }) => {
  await seed(page, { ...makeFakeDb(), workoutSettings: settings() })
  await page.goto('/?tab=workouts')
  await expect(page.getByRole('link', { name: 'פתיחת SkiHero' })).toBeVisible()
})

test('someone who never had the program sees neither the tab nor the More row', async ({ page }) => {
  await seed(page, makeFakeDb())
  await page.goto('/?tab=workouts')
  // A link to the tab falls back to Today.
  await expect(tabBar(page).getByRole('button', { name: 'היום' })).toBeVisible()
  await expect(tabBar(page).getByRole('button', { name: 'אימון' })).toHaveCount(0)
  await expect(page.locator('.moved-to-skihero')).toHaveCount(0)

  await tabBar(page).getByRole('button', { name: 'עוד' }).click()
  await expect(page.getByRole('button', { name: /אימון לסקי/ })).toHaveCount(0)
})

test('the More row says the program moved and opens the same pointer, with no settings form', async ({ page }) => {
  await seed(page, { ...makeFakeDb(), workoutSettings: settings() })
  await page.goto('/')
  await tabBar(page).getByRole('button', { name: 'עוד' }).click()
  const row = page.getByRole('button', { name: /אימון לסקי/ })
  await expect(row).toContainText('עבר ל-SkiHero')
  await row.click()
  await expect(page.locator('.moved-to-skihero')).toBeVisible()
  await expect(page.locator('form')).toHaveCount(0)
})

test('the pointer reads in English too', async ({ page }) => {
  await seedSession(page)
  await page.addInitScript(() => window.localStorage.setItem('househero.language', 'en'))
  // The profile's own language wins over the stored one, so the profile is English too.
  const db = makeFakeDb()
  await installSupabaseMock(page, { ...db, profile: { ...db.profile, language: 'en' }, workoutSettings: settings() })
  await page.goto('/?tab=workouts')
  await expect(page.getByRole('heading', { name: 'Workouts moved to SkiHero' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open SkiHero' })).toHaveAttribute('href', SKIHERO_URL)
})
