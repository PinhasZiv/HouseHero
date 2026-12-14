import { expect, test } from '@playwright/test'
import { installSupabaseMock, makeFakeDb, seedSession } from './support/mockSupabase'

// Ski training moved out of HouseHero into its own app, SkiHero. An old link
// or a home-screen shortcut to the workouts tab lands on Today, nothing in the
// app mentions the training any more, and the app never asks the database for
// a workout table, which no longer exists.

test('an old link to the workouts tab lands on Today, with no trace of the training', async ({ page }) => {
  const workoutRequests: string[] = []
  page.on('request', (request) => {
    if (/\/rest\/v1\/workout_/.test(request.url())) workoutRequests.push(request.url())
  })
  await seedSession(page)
  await page.addInitScript(() => window.localStorage.setItem('househero.language', 'he'))
  await installSupabaseMock(page, makeFakeDb())

  await page.goto('/?tab=workouts')
  const tabBar = page.locator('.tab-bar')
  await expect(tabBar.getByRole('button', { name: 'היום' })).toHaveAttribute('aria-current', 'page')
  await expect(tabBar.getByRole('button', { name: /אימון|סקי/ })).toHaveCount(0)

  await tabBar.getByRole('button', { name: 'עוד' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'עוד' })).toBeVisible()
  await expect(page.getByText(/אימון|סקי|SkiHero/)).toHaveCount(0)

  expect(workoutRequests).toEqual([])
})
