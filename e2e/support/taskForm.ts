import type { Locator, Page } from '@playwright/test'

/**
 * Opens the task form's "more options" part (points, reminder time, due
 * date, who it's for, description, end) if it isn't open already. A new
 * task starts with it folded; editing a task that uses any of it opens it.
 */
export async function openMoreOptions(scope: Page | Locator): Promise<void> {
  const more = scope.locator('.more-options').first()
  await more.waitFor()
  if ((await more.getAttribute('open')) === null) await more.locator('summary').click()
}

/** Shows the form's full schedule controls (task type, weekdays, any
 *  interval, a time window) behind the "custom" chip. */
export async function openCustomSchedule(scope: Page | Locator): Promise<void> {
  await scope.getByRole('button', { name: 'מותאם', exact: true }).click()
}
