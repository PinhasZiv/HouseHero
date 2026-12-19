import type { Page } from '@playwright/test'

/** Tasks, Rewards and Stats share the Home tab: open it, then the section. */
export async function openHome(page: Page, section: 'משימות' | 'תגמולים' | 'סטטיסטיקות' | 'Tasks' | 'Rewards' | 'Stats') {
  const home = /^[A-Za-z]/.test(section) ? 'Home' : 'הבית'
  await page.locator('.tab-bar').getByRole('button', { name: home }).click()
  await page.locator('.home-sections').getByRole('tab', { name: section }).click()
}
