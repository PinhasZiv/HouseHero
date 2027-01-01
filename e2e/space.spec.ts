import { expect, test } from '@playwright/test'
import { FAKE_SPACE_ID, FAKE_USER_ID, installSupabaseMock, makeFakeDb, seedSession } from './support/mockSupabase'

async function seed(page: import('@playwright/test').Page, db: ReturnType<typeof makeFakeDb>) {
  await seedSession(page)
  await page.addInitScript(() => window.localStorage.setItem('househero.language', 'he'))
  await installSupabaseMock(page, db)
}

// Leaving or deleting a space used to go through the browser's own
// window.confirm() - jarring next to the rest of the app's custom sheets,
// and impossible to style or to report an error from. These exercise the
// ConfirmSheet that replaced it.

test.describe('leaving or deleting a space', () => {
  test('cancelling the confirm sheet leaves the space untouched', async ({ page }) => {
    const db = makeFakeDb({})
    await seed(page, db)
    await page.goto('/')
    await page.getByRole('button', { name: 'עוד' }).click()
    await page.getByRole('button', { name: 'המרחב והחברים' }).click()

    await page.getByRole('button', { name: 'יציאה מהמרחב' }).click()
    const sheet = page.locator('.sheet', { hasText: 'יציאה מהמרחב' })
    await expect(sheet).toBeVisible()
    await sheet.getByRole('button', { name: 'ביטול' }).click()
    await expect(sheet).toBeHidden()

    expect(db.spaces).toHaveLength(1)
  })

  test('confirming leave sends leave_space and returns to onboarding once no space is left', async ({ page }) => {
    const db = makeFakeDb({})
    await seed(page, db)
    await page.goto('/')
    await page.getByRole('button', { name: 'עוד' }).click()
    await page.getByRole('button', { name: 'המרחב והחברים' }).click()

    await page.getByRole('button', { name: 'יציאה מהמרחב' }).click()
    await page.locator('.sheet').getByRole('button', { name: 'יציאה מהמרחב' }).click()

    await expect(page.getByText('יצאת מהמרחב.')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'עוד רגע מסיימים' })).toBeVisible()
    expect(db.spaces).toHaveLength(0)
  })

  test('confirming "delete for everyone" removes the space for good', async ({ page }) => {
    const db = makeFakeDb({})
    await seed(page, db)
    await page.goto('/')
    await page.getByRole('button', { name: 'עוד' }).click()
    await page.getByRole('button', { name: 'המרחב והחברים' }).click()

    await page.getByRole('button', { name: 'מחיקת המרחב לכולם' }).click()
    const sheet = page.locator('.sheet', { hasText: 'מחיקת המרחב לכולם' })
    await expect(sheet).toBeVisible()
    await sheet.getByRole('button', { name: 'מחיקת המרחב לכולם' }).click()

    await expect(page.getByText('המרחב נמחק.')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'עוד רגע מסיימים' })).toBeVisible()
    expect(db.spaces).toHaveLength(0)
  })
})

const DANA = { id: '33333333-3333-4333-8333-333333333333', display_name: 'דנה כהן', avatar_url: null, email: 'dana@example.com', lifetime_points: 0, spendable_points: 0 }

test.describe('managing a space as its owner', () => {
  test('creating a new invite code replaces the old one', async ({ page }) => {
    const db = makeFakeDb({})
    await seed(page, db)
    await page.goto('/')
    await page.getByRole('button', { name: 'עוד' }).click()
    await page.getByRole('button', { name: 'הזמנת אנשים' }).click()
    await expect(page.locator('.invite-code')).toHaveText('ABCD2345')

    await page.getByRole('button', { name: 'יצירת קוד חדש' }).click()
    await page.locator('.sheet').getByRole('button', { name: 'יצירת קוד חדש' }).click()

    await expect(page.locator('.invite-code')).not.toHaveText('ABCD2345')
    const newCode = db.spaces[0].invite_code
    expect(newCode).not.toBe('ABCD2345')
    await expect(page.locator('.invite-code')).toHaveText(newCode)
    await expect(page.getByText(`הקוד החדש: ${newCode}`)).toBeVisible()
  })

  test('removing a member takes them out of the list and unassigns their tasks', async ({ page }) => {
    const db = makeFakeDb({
      otherPeople: [DANA],
      tasks: [
        {
          id: 'task-1', space_id: FAKE_SPACE_ID, title: 'להשקות עציצים', description: null,
          task_type: 'recurring', recurrence_mode: 'interval', interval_days: 3, weekly_days: null,
          end_condition: 'never', end_after_count: null, end_date: null, occurrences_completed: 0,
          points: 5, reminder_hour: 9, reminder_minute: 0, due_date: '2099-01-01',
          last_completed_date: null, last_completed_at: null, last_completed_by: null, last_completed_actor: null,
          is_done: false, assigned_to: DANA.id, created_by: FAKE_USER_ID, created_at: new Date().toISOString(),
          starts_at: null, expires_at: null, reminder_policy: null, cancelled_at: null, expired_at: null,
        },
      ],
    })
    await seed(page, db)
    await page.goto('/')
    await page.getByRole('button', { name: 'עוד' }).click()
    await page.getByRole('button', { name: 'המרחב והחברים' }).click()
    await expect(page.locator('.member-list li')).toHaveCount(2)

    await page.getByRole('button', { name: 'הסרת דנה כהן מהמרחב' }).click()
    await page.locator('.sheet').getByRole('button', { name: 'הסרה' }).click()

    await expect(page.getByText('דנה כהן הוסר/ה מהמרחב.')).toBeVisible()
    await expect(page.locator('.member-list li')).toHaveCount(1)
    expect(db.otherPeople).toHaveLength(0)
    expect(db.tasks[0].assigned_to).toBeNull()
  })

  test('a regular member sees neither the new-code nor the remove buttons', async ({ page }) => {
    const db = makeFakeDb({ otherPeople: [DANA], selfRole: 'member' })
    await seed(page, db)
    await page.goto('/')
    await page.getByRole('button', { name: 'עוד' }).click()
    await page.getByRole('button', { name: 'המרחב והחברים' }).click()
    await expect(page.locator('.member-list li')).toHaveCount(2)
    await expect(page.getByRole('button', { name: /^הסרת .* מהמרחב$/ })).toHaveCount(0)

    await page.getByRole('button', { name: 'חזרה' }).click()
    await page.getByRole('button', { name: 'הזמנת אנשים' }).click()
    await expect(page.locator('.invite-code')).toBeVisible()
    await expect(page.getByRole('button', { name: 'יצירת קוד חדש' })).toHaveCount(0)
  })
})

test.describe('joining a space by its code', () => {
  const OTHER = { id: '44444444-4444-4444-8444-444444444444', name: 'המשרד', invite_code: 'WXYZ6789', created_by: DANA.id, created_at: new Date().toISOString() }

  async function openJoin(page: import('@playwright/test').Page) {
    await page.goto('/?tab=more')
    await page.getByRole('button', { name: 'המרחב והחברים' }).click()
    await page.getByRole('button', { name: 'יצירה או הצטרפות למרחב נוסף' }).click()
    const sheet = page.locator('.sheet')
    await sheet.locator('.segmented').getByRole('button', { name: 'הצטרפות' }).click()
    return { sheet, input: sheet.locator('.code-input'), join: sheet.locator('button[type="submit"]') }
  }

  test('a code typed in small letters with a dash joins', async ({ page }) => {
    const db = makeFakeDb({ otherSpaces: [OTHER] })
    await seed(page, db)
    const { input, join } = await openJoin(page)

    await input.fill(' wxyz-6789 ')
    await expect(input).toHaveValue('WXYZ6789')
    await join.click()

    await expect(page.getByText('הצטרפת ל"המשרד".')).toBeVisible()
    expect(db.spaces).toHaveLength(2)
  })

  test('a wrong code says so and joins nothing, and too many say to wait', async ({ page }) => {
    const db = makeFakeDb({ otherSpaces: [OTHER], wrongCodes: 9 })
    await seed(page, db)
    const { sheet, input, join } = await openJoin(page)

    await input.fill('AAAA2222')
    await join.click()
    await expect(sheet.getByText('אין מרחב עם הקוד הזה. כדאי לבדוק את האותיות ולנסות שוב.')).toBeVisible()

    await input.fill('WXYZ6789')
    await join.click()
    await expect(sheet.getByText(/^יותר מדי קודים שגויים/)).toBeVisible()
    expect(db.spaces).toHaveLength(1)
    // A preview for review: CI keeps e2e-previews/ as a downloadable artifact.
    await page.setViewportSize({ width: 390, height: 844 })
    await page.screenshot({ path: 'e2e-previews/invite-too-many.png' })
  })

  test('the code fits on a small phone', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    await seed(page, makeFakeDb({}))
    await page.goto('/?tab=more')
    await page.getByRole('button', { name: 'הזמנת אנשים' }).click()
    const code = page.locator('.invite-code')
    await expect(code).toHaveText('ABCD2345')
    const box = await code.evaluate((el) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      return { lines: range.getClientRects().length, over: el.scrollWidth - el.clientWidth }
    })
    expect(box).toEqual({ lines: 1, over: 0 })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.screenshot({ path: 'e2e-previews/invite-code.png' })
  })
})
