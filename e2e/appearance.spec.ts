import { expect, test, type Page } from '@playwright/test'
import { installSupabaseMock, makeFakeDb, seedSession } from './support/mockSupabase'

// Light or dark by choice, on this device, whatever the phone is set to.

const theme = (page: Page) => page.locator('html').getAttribute('data-theme')
const background = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
const bar = (page: Page) =>
  page.evaluate(() => Array.from(document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')).map((meta) => meta.content))

async function openAppearance(page: Page) {
  await seedSession(page)
  await page.addInitScript(() => window.localStorage.setItem('househero.language', 'he'))
  await installSupabaseMock(page, makeFakeDb())
  await page.goto('/')
  await page.locator('.tab-bar').getByRole('button', { name: 'עוד', exact: true }).click()
  await page.getByRole('button', { name: /^מראה/ }).click()
}

test('follows the phone until something is chosen', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await openAppearance(page)
  expect(await theme(page)).toBe('light')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.getByRole('button', { name: 'לפי המכשיר' })).toHaveAttribute('aria-pressed', 'true')
})

test('a choice wins over the phone, stays after a reload, and can be taken back', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await openAppearance(page)
  const lightBackground = await background(page)

  await page.getByRole('button', { name: 'כהה', exact: true }).click()
  expect(await theme(page)).toBe('dark')
  expect(await background(page)).not.toBe(lightBackground)
  expect(new Set(await bar(page))).toEqual(new Set(['#14172b']))

  await page.reload()
  await expect(page.locator('.tab-bar')).toBeVisible()
  expect(await theme(page)).toBe('dark')

  await page.locator('.tab-bar').getByRole('button', { name: 'עוד', exact: true }).click()
  await expect(page.getByRole('button', { name: /^מראה/ })).toContainText('כהה')
  await page.getByRole('button', { name: /^מראה/ }).click()
  await page.getByRole('button', { name: 'לפי המכשיר' }).click()
  expect(await theme(page)).toBe('light')
  expect(await background(page)).toBe(lightBackground)
})
