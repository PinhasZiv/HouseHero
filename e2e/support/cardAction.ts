import type { Locator } from '@playwright/test'

/**
 * Uses one of a task card's secondary actions by its name. A card shows one
 * occasional action on its face; with two or more they sit behind its "more"
 * button (lib/cardActions.ts) - this works either way.
 */
export async function cardAction(card: Locator, name: string | RegExp): Promise<void> {
  await card.first().waitFor()
  const direct = card.getByRole('button', { name })
  if ((await direct.count()) > 0) {
    await direct.click()
    return
  }
  await card.getByRole('button', { name: /^(פעולות נוספות|More actions)/ }).click()
  await card.page().getByRole('dialog').getByRole('button', { name }).click()
}
