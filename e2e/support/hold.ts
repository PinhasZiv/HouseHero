import type { Locator } from '@playwright/test'

/** Press and hold an element past the app's long-press time (500ms), then
 *  let go - how "who did this?" opens from a task's checkbox. */
export async function hold(target: Locator, ms = 700): Promise<void> {
  await target.scrollIntoViewIfNeeded()
  const box = await target.boundingBox()
  if (!box) throw new Error('hold: element has no box')
  const page = target.page()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(ms)
  await page.mouse.up()
}
