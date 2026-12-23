import { expect, test, type Page } from '@playwright/test'
import { cardAction } from './support/cardAction'
import {
  FAKE_SPACE_ID,
  FAKE_USER_ID,
  installSupabaseMock,
  makeFakeDb,
  seedSession,
  type FakeDb,
  type FakePlant,
  type FakePlantWatering,
} from './support/mockSupabase'

// The plants tab moved here from PlantShare (stage 2 of the merge). It is
// hidden until the move itself, so these tests switch it on for this device
// only, the way lib/plants/flag.ts allows. The feature numbers match
// src/lib/plants/features.ts.

const DANA = { id: '33333333-3333-4333-8333-333333333333', display_name: 'דנה', avatar_url: null, email: 'dana@example.com', lifetime_points: 0, spendable_points: 0 }
const OTHER_SPACE = '44444444-4444-4444-8444-444444444444'

function appToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date())
}

function shift(n: number): string {
  const [y, m, d] = appToday().split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

function plant(id: string, name: string, overrides: Partial<FakePlant> = {}): FakePlant {
  return {
    id, space_id: FAKE_SPACE_ID, name, period_days: 1, next_due_date: appToday(),
    last_watered_date: shift(-1), last_watered_by: FAKE_USER_ID, notes: null, created_by: FAKE_USER_ID,
    // Noon on the day six days back - the same calendar day in Jerusalem.
    created_at: `${shift(-6)}T09:00:00Z`,
    ...overrides,
  }
}

/** Watered on its due date every day from six days ago through yesterday. */
function onTimeEveryDay(plantId: string): FakePlantWatering[] {
  return [6, 5, 4, 3, 2, 1].map((n) => ({
    id: `w-${plantId}-${n}`, plant_id: plantId, user_id: FAKE_USER_ID,
    watered_on: shift(-n), created_at: `${shift(-n)}T16:00:00Z`, prev_next_due_date: shift(-n),
  }))
}

async function open(page: Page, db: FakeDb, path = '/?tab=plants', { language = 'he', plantsOn = true } = {}) {
  await seedSession(page)
  await page.addInitScript(
    ({ language, plantsOn }) => {
      window.localStorage.setItem('househero.language', language)
      if (plantsOn) window.localStorage.setItem('househero.plants', 'on')
    },
    { language, plantsOn },
  )
  await installSupabaseMock(page, db)
  await page.goto(path)
}

async function showAll(page: Page) {
  await page.getByRole('tab', { name: 'כל הצמחים' }).click()
}

test.describe('the plants tab switch', () => {
  test('the tab is on for everyone, with no switch on the device', async ({ page }) => {
    await open(page, makeFakeDb({ plants: [plant('a', 'בזיליקום')] }), '/', { plantsOn: false })
    await expect(page.locator('nav').getByRole('button', { name: 'צמחים', exact: true })).toBeVisible()
    await page.locator('nav').getByRole('button', { name: 'צמחים', exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'הערב' })).toBeVisible()
  })

  test('with plants on, the tab is there and the notification link opens Tonight', async ({ page }) => {
    await open(page, makeFakeDb({ plants: [plant('a', 'בזיליקום')] }))
    await expect(page.locator('nav').getByRole('button', { name: 'צמחים', exact: true })).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('tab', { name: 'הערב' })).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('heading', { level: 1, name: 'הערב' })).toBeVisible()
    expect(new URL(page.url()).searchParams.get('tab')).toBeNull()
  })
})

test.describe('managing plants', () => {
  test('adds, edits and deletes a plant with its name, period and notes', async ({ page }) => {
    const db = makeFakeDb({ plants: [] })
    await open(page, db)
    await showAll(page)
    await page.getByRole('button', { name: 'הוספת הצמח הראשון' }).click()
    const form = page.locator('.sheet', { hasText: 'צמח חדש' })
    await form.getByLabel('שם', { exact: true }).fill('פיקוס')
    await form.getByRole('button', { name: 'פעם בשבועיים' }).click()
    await form.getByLabel('הערות (לא חובה)').fill('חצי כוס')
    await form.getByRole('button', { name: 'הוספת צמח' }).click()
    await expect(form).toBeHidden()
    await expect(page.locator('.plant-card', { hasText: 'פיקוס' })).toBeVisible()
    expect(db.plants).toHaveLength(1)
    expect(db.plants![0]).toMatchObject({ name: 'פיקוס', period_days: 14, notes: 'חצי כוס', space_id: FAKE_SPACE_ID, next_due_date: appToday() })

    await cardAction(page.locator('.plant-card', { hasText: 'פיקוס' }), 'עריכת פיקוס')
    const edit = page.locator('.sheet', { hasText: 'עריכת צמח' })
    await edit.getByLabel('שם', { exact: true }).fill('פיקוס בסלון')
    await edit.getByRole('button', { name: 'פעם בשבוע', exact: true }).click()
    await edit.getByRole('button', { name: 'שמירה' }).click()
    await expect(edit).toBeHidden()
    await expect(page.locator('.plant-card', { hasText: 'פיקוס בסלון' })).toBeVisible()
    expect(db.plants![0]).toMatchObject({ name: 'פיקוס בסלון', period_days: 7 })

    await cardAction(page.locator('.plant-card', { hasText: 'פיקוס בסלון' }), 'עריכת פיקוס בסלון')
    await page.locator('.sheet', { hasText: 'עריכת צמח' }).getByRole('button', { name: 'מחיקת הצמח' }).click()
    await page.locator('.sheet', { hasText: 'למחוק את פיקוס בסלון?' }).getByRole('button', { name: 'מחיקת הצמח' }).click()
    await expect(page.locator('.plant-card', { hasText: 'פיקוס בסלון' })).toHaveCount(0)
    expect(db.plants).toHaveLength(0)
  })

  test('refuses a plant without a name or with a period outside 1 to 365 days', async ({ page }) => {
    const db = makeFakeDb({ plants: [] })
    await open(page, db)
    await showAll(page)
    await page.getByRole('button', { name: 'הוספת צמח' }).click()
    const form = page.locator('.sheet', { hasText: 'צמח חדש' })
    await form.getByRole('button', { name: 'הוספת צמח' }).click()
    await expect(form.getByText('צריך לתת לצמח שם.')).toBeVisible()
    await form.getByLabel('שם', { exact: true }).fill('קקטוס')
    await form.getByLabel('מספר הימים בין השקיה להשקיה').fill('400')
    await form.getByRole('button', { name: 'הוספת צמח' }).click()
    await expect(form.getByText('תדירות ההשקיה צריכה להיות בין יום אחד ל-365 ימים.')).toBeVisible()
    expect(db.plants).toHaveLength(0)
  })
})

test.describe('watering', () => {
  test('watering before the due date starts the count from today', async ({ page }) => {
    const db = makeFakeDb({ plants: [plant('cactus', 'קקטוס', { period_days: 7, next_due_date: shift(3) })] })
    await open(page, db)
    await showAll(page)
    await page.getByRole('button', { name: 'סימון קקטוס כמושקה' }).click()
    await expect(page.getByText('קקטוס הושקה.')).toBeVisible()
    expect(db.plants![0]).toMatchObject({ next_due_date: shift(7), last_watered_date: appToday(), last_watered_by: FAKE_USER_ID })
    expect(db.plantWaterings).toHaveLength(1)
    expect(db.plantWaterings![0]).toMatchObject({ watered_on: appToday(), prev_next_due_date: shift(3) })
  })

  test('a watered plant stays on Tonight until the evening ends, with who watered it', async ({ page }) => {
    const db = makeFakeDb({
      otherPeople: [DANA],
      plants: [plant('basil', 'בזיליקום', { last_watered_date: appToday(), last_watered_by: DANA.id, next_due_date: shift(1) })],
      plantWaterings: [{ id: 'w1', plant_id: 'basil', user_id: DANA.id, watered_on: appToday(), created_at: new Date().toISOString(), prev_next_due_date: appToday() }],
    })
    await open(page, db)
    await page.locator('.completed-summary').click()
    const card = page.locator('.plant-card', { hasText: 'בזיליקום' })
    await expect(card).toContainText('הושקה על ידי דנה')
    // Only Dana can undo Dana's watering, so we get no box to untick.
    await expect(card.getByRole('button', { name: 'ביטול ההשקיה של בזיליקום' })).toHaveCount(0)
  })

  test('the one who watered can undo it, and the plant goes back to how it was', async ({ page }) => {
    const db = makeFakeDb({ plants: [plant('mint', 'נענע', { period_days: 3, next_due_date: appToday() })] })
    await open(page, db)
    await page.getByRole('button', { name: 'סימון נענע כמושקה' }).click()
    await page.locator('.completed-summary').click()
    await page.getByRole('button', { name: 'ביטול ההשקיה של נענע' }).click()
    await expect(page.getByText('בוטלה ההשקיה של נענע.')).toBeVisible()
    expect(db.plants![0]).toMatchObject({ next_due_date: appToday(), last_watered_date: shift(-1) })
    expect(db.plantWaterings).toHaveLength(0)
  })

  test('the server refusing someone else\'s undo shows its reason', async ({ page }) => {
    // Our device thinks we watered it, but the last watering is Dana's.
    const db = makeFakeDb({
      otherPeople: [DANA],
      plants: [plant('fern', 'שרך', { last_watered_date: appToday(), last_watered_by: FAKE_USER_ID, next_due_date: shift(1) })],
      plantWaterings: [{ id: 'w1', plant_id: 'fern', user_id: DANA.id, watered_on: appToday(), created_at: new Date().toISOString() }],
    })
    await open(page, db)
    await page.locator('.completed-summary').click()
    await page.getByRole('button', { name: 'ביטול ההשקיה של שרך' }).click()
    await expect(page.getByText('רק מי שהשקה את הצמח יכול לבטל את זה.')).toBeVisible()
    expect(db.plantWaterings).toHaveLength(1)
  })
})

test.describe('watering history', () => {
  test('shows who watered a plant and when, from both views', async ({ page }) => {
    const db = makeFakeDb({
      otherPeople: [DANA],
      plants: [plant('basil', 'בזיליקום', { period_days: 7, next_due_date: shift(6), last_watered_date: appToday() })],
      plantWaterings: [
        { id: 'today', plant_id: 'basil', user_id: FAKE_USER_ID, watered_on: appToday(), created_at: new Date().toISOString() },
        { id: 'week', plant_id: 'basil', user_id: DANA.id, watered_on: shift(-7), created_at: new Date(Date.now() - 7 * 86_400_000).toISOString() },
      ],
    })
    await open(page, db)
    await page.locator('.completed-summary').click()
    await page.locator('.plant-card', { hasText: 'בזיליקום' }).locator('.plant-main').click()
    const sheet = page.locator('.sheet', { hasText: 'היסטוריית ההשקיה' })
    await expect(sheet.getByText('הושקה על ידך')).toBeVisible()
    await expect(sheet.getByText('הושקה על ידי דנה')).toBeVisible()
    await sheet.getByRole('button', { name: 'סגירה' }).click()
    await expect(sheet).toBeHidden()

    await showAll(page)
    await page.locator('.completed-summary').click()
    await page.locator('.plant-card', { hasText: 'בזיליקום' }).locator('.plant-main').click()
    await expect(page.locator('.sheet', { hasText: 'היסטוריית ההשקיה' }).getByText('הושקה על ידי דנה')).toBeVisible()
  })

  test('sums up the last sixty days above the list', async ({ page }) => {
    const waterings: FakePlantWatering[] = [0, -4, -8, -14, -18].map((offset, i) => ({
      id: `w${i}`, plant_id: 'fern', user_id: FAKE_USER_ID, watered_on: shift(offset),
      prev_next_due_date: shift(offset === -8 ? -10 : offset),
      created_at: new Date(Date.now() + offset * 86_400_000).toISOString(),
    }))
    waterings.push({ ...waterings[0], id: 'old', watered_on: shift(-90), prev_next_due_date: shift(-95), created_at: new Date(Date.now() - 90 * 86_400_000).toISOString() })
    const db = makeFakeDb({
      plants: [plant('fern', 'שרך', { period_days: 4, next_due_date: shift(4), last_watered_date: appToday() })],
      plantWaterings: waterings,
    })
    await open(page, db)
    await showAll(page)
    await page.locator('.completed-summary').click()
    await page.locator('.plant-card', { hasText: 'שרך' }).locator('.plant-main').click()
    const sheet = page.locator('.sheet', { hasText: 'היסטוריית ההשקיה' })
    await expect(sheet.locator('.history-summary')).toHaveText('ב-60 הימים האחרונים: 4 בזמן · 1 באיחור · בפועל כל 4 ימים')
    await expect(sheet.locator('.history-row')).toHaveCount(6)
  })

  test('says so when a plant has never been watered', async ({ page }) => {
    await open(page, makeFakeDb({ plants: [plant('mint', 'נענע', { next_due_date: shift(2), last_watered_date: null, last_watered_by: null })] }))
    await showAll(page)
    await page.locator('.plant-card', { hasText: 'נענע' }).locator('.plant-main').click()
    await expect(page.getByText('עוד לא הושקה אף פעם.')).toBeVisible()
  })
})

test.describe('late plants', () => {
  test('a late plant shows how many days late, worst first', async ({ page }) => {
    await open(page, makeFakeDb({
      plants: [
        plant('a', 'בזיליקום', { next_due_date: shift(-1), period_days: 7 }),
        plant('b', 'פיקוס', { next_due_date: shift(-3), period_days: 7 }),
      ],
    }))
    const late = page.locator('.plant-group', { hasText: 'באיחור' }).locator('.plant-card')
    await expect(late.nth(0)).toContainText('פיקוס')
    await expect(late.nth(0).locator('.badge-late')).toHaveText('איחור של 3 ימים')
    await expect(late.nth(1).locator('.badge-late')).toHaveText('איחור של יום')
  })
})

test.describe('snoozing', () => {
  test('snoozing a plant moves it to Snoozed, and cancelling brings it back', async ({ page }) => {
    const db = makeFakeDb({ plants: [plant('basil', 'בזיליקום', { period_days: 7, next_due_date: shift(-1), last_watered_date: null, last_watered_by: null })] })
    await open(page, db)
    const card = page.locator('.plant-card', { hasText: 'בזיליקום' })
    await cardAction(card, /השהיית התזכורת/)
    const sheet = page.locator('.sheet', { hasText: 'השהיית תזכורת' })
    await expect(sheet.getByText('בזיליקום')).toBeVisible()
    // PlantShare's presets: half an hour, an hour, three hours, or a custom time.
    await expect(sheet.getByRole('button', { name: 'חצי שעה' })).toBeVisible()
    await expect(sheet.getByRole('button', { name: '3 שעות' })).toBeVisible()
    await expect(sheet.getByRole('button', { name: 'זמן מותאם אישית' })).toBeVisible()
    await expect(sheet.getByRole('button', { name: 'הערב ב-20:00' })).toHaveCount(0)
    await sheet.getByRole('button', { name: 'שעה', exact: true }).click()

    await expect(sheet).toBeHidden()
    await expect(page.getByRole('heading', { name: 'מושהה' })).toBeVisible()
    await expect(page.locator('.plant-card', { hasText: 'בזיליקום' })).toContainText('מושהה עד')
    expect(db.plantSnoozes?.get('basil')).toBeTruthy()
    // Personal: the plant itself is untouched.
    expect(db.plants![0].next_due_date).toBe(shift(-1))

    await page.locator('.plant-card', { hasText: 'בזיליקום' }).getByRole('button', { name: /ביטול ההשהיה/ }).click()
    await expect(page.locator('.plant-card', { hasText: 'בזיליקום' })).not.toContainText('מושהה עד')
    expect(db.plantSnoozes?.has('basil')).toBe(false)
  })

  test("a notification's Snooze action opens the picker for everything due", async ({ page }) => {
    await open(page, makeFakeDb({ plants: [plant('mint', 'נענע', { period_days: 3, last_watered_date: null, last_watered_by: null })] }), '/?tab=plants&snooze=1')
    const sheet = page.locator('.sheet', { hasText: 'השהיית תזכורת' })
    await expect(sheet).toBeVisible()
    await expect(sheet.getByText('נענע')).toBeVisible()
    expect(new URL(page.url()).search).toBe('')
  })

  test("the reminder's own links, with its home, open Tonight and the snooze picker", async ({ page }) => {
    // Exactly what public/sw.js builds from the plant reminder's payload
    // (scripts/swPlantPush.test.ts): its home, the plants tab, and snooze=1
    // for the Snooze action.
    const db = makeFakeDb({ plants: [plant('mint', 'נענע', { period_days: 3, last_watered_date: null, last_watered_by: null })] })
    await open(page, db, `/?space=${FAKE_SPACE_ID}&tab=plants`)
    await expect(page.getByRole('heading', { level: 1, name: 'הערב' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'סימון נענע כמושקה' })).toBeVisible()

    await page.goto(`/?space=${FAKE_SPACE_ID}&tab=plants&snooze=1`)
    const sheet = page.locator('.sheet', { hasText: 'השהיית תזכורת' })
    await expect(sheet).toBeVisible()
    await expect(sheet.getByText('נענע')).toBeVisible()
  })
})

test.describe('tonight progress and the household streak', () => {
  test('shows how much of tonight is watered, and updates as plants get water', async ({ page }) => {
    await open(page, makeFakeDb({
      plants: [plant('a', 'בזיליקום'), plant('b', 'פיקוס'), plant('c', 'נענע', { last_watered_date: appToday(), next_due_date: shift(1) })],
    }))
    const progress = page.locator('.tonight-progress')
    await expect(progress).toContainText('1 מתוך 3 הושקו הערב')
    await expect(progress).toContainText('עוד 2 והערב סגור')
    await page.getByRole('button', { name: 'סימון בזיליקום כמושקה' }).click()
    await expect(progress).toContainText('2 מתוך 3 הושקו הערב')
    await expect(progress).toContainText('עוד אחד והערב סגור')
  })

  test("counts the household's streak, and tonight joins it once cleared", async ({ page }) => {
    await open(page, makeFakeDb({ plants: [plant('basil', 'בזיליקום')], plantWaterings: onTimeEveryDay('basil') }))
    const progress = page.locator('.tonight-progress')
    await expect(progress).toContainText('רצף של 6 ימים')
    await page.getByRole('button', { name: 'סימון בזיליקום כמושקה' }).click()
    await expect(progress).toContainText('כל הצמחים של הערב הושקו')
    await expect(progress).toContainText('רצף של 7 ימים')
  })

  test('a plant watered late breaks the streak on the days it waited', async ({ page }) => {
    const waterings = onTimeEveryDay('basil').filter((row) => row.watered_on !== shift(-4))
    waterings.find((row) => row.watered_on === shift(-3))!.prev_next_due_date = shift(-4)
    await open(page, makeFakeDb({ plants: [plant('basil', 'בזיליקום')], plantWaterings: waterings }))
    await expect(page.locator('.tonight-progress')).toContainText('רצף של 3 ימים')
  })

  test('a plant still waiting from yesterday leaves no streak to show', async ({ page }) => {
    const history = page.waitForResponse((response) => response.url().includes('plant_waterings') && response.url().includes('space_id'))
    await open(page, makeFakeDb({
      plants: [plant('basil', 'בזיליקום'), plant('ficus', 'פיקוס', { next_due_date: shift(-1), period_days: 7 })],
      plantWaterings: onTimeEveryDay('basil'),
    }))
    await history
    const progress = page.locator('.tonight-progress')
    await expect(progress).toContainText('מתוך')
    await page.waitForTimeout(300)
    await expect(progress).not.toContainText('רצף')
  })
})

test.describe('several homes', () => {
  test('Tonight covers every home, naming each, while All plants follows the chosen home', async ({ page }) => {
    const db = makeFakeDb({
      spaces: [
        { id: FAKE_SPACE_ID, name: 'הבית', invite_code: 'ABC123', created_by: FAKE_USER_ID, created_at: new Date().toISOString() },
        { id: OTHER_SPACE, name: 'המשרד', invite_code: 'XYZ789', created_by: FAKE_USER_ID, created_at: new Date().toISOString() },
      ],
      plants: [plant('home', 'בזיליקום'), plant('office', 'פוטוס', { space_id: OTHER_SPACE })],
    })
    await open(page, db)
    await expect(page.locator('.plant-card', { hasText: 'בזיליקום' }).locator('.chip')).toHaveText('הבית')
    await expect(page.locator('.plant-card', { hasText: 'פוטוס' }).locator('.chip')).toHaveText('המשרד')
    await showAll(page)
    await page.getByLabel('המרחב הנוכחי').selectOption(OTHER_SPACE)
    await expect(page.locator('.plant-card', { hasText: 'פוטוס' })).toBeVisible()
    await expect(page.locator('.plant-card', { hasText: 'בזיליקום' })).toHaveCount(0)
  })
})

test.describe('the plant reminder time', () => {
  test('More › Plant reminder saves the time and the time zone', async ({ page }) => {
    const db = makeFakeDb({ plants: [] })
    await open(page, db, '/?tab=more')
    await page.getByRole('button', { name: /תזכורת הצמחים/ }).click()
    await page.getByLabel('שעת תזכורת הצמחים').fill('20:30')
    await expect(page.getByText('תזכורת הצמחים תגיע ב-20:30.')).toBeVisible()
    expect(db.profile).toMatchObject({ plant_reminder_hour: 20, plant_reminder_minute: 30 })
  })
})

test.describe('English', () => {
  test('the plants tab reads in English', async ({ page }) => {
    await open(page, makeFakeDb({ profile: { ...makeFakeDb().profile, language: 'en' }, plants: [plant('a', 'Basil', { next_due_date: shift(-2), period_days: 7 })] }), '/?tab=plants', { language: 'en' })
    await expect(page.locator('nav').getByRole('button', { name: 'Plants' })).toBeVisible()
    await expect(page.getByRole('heading', { level: 1, name: 'Tonight' })).toBeVisible()
    await expect(page.locator('.badge-late')).toHaveText('2 days late')
    await expect(page.getByRole('tab', { name: 'All plants' })).toBeVisible()
  })
})

test.describe('the water meter', () => {
  test('empties toward the due day and fills up when the plant is watered', async ({ page }) => {
    const db = makeFakeDb({
      plants: [
        plant('basil', 'בזיליקום', { period_days: 4, next_due_date: appToday(), last_watered_date: shift(-4) }),
        plant('fern', 'שרך', { period_days: 4, next_due_date: shift(2), last_watered_date: shift(-2) }),
      ],
    })
    await open(page, db)

    const basil = page.getByRole('meter', { name: /בזיליקום/ })
    await expect(basil).toHaveAttribute('aria-valuenow', '0')
    await page.locator('.plant-card', { hasText: 'בזיליקום' }).getByRole('button', { name: /סימון בזיליקום כמושקה/ }).click()
    // Watered tonight, it moves into the folded "done" group.
    await page.locator('.completed-group summary').click()
    await expect(basil).toHaveAttribute('aria-valuenow', '100')

    await showAll(page)
    await expect(page.getByRole('meter', { name: /שרך/ })).toHaveAttribute('aria-valuenow', '50')
  })
})

test.describe('"the soil is still moist"', () => {
  test('puts a due plant off one day without watering it, and can be undone', async ({ page }) => {
    const db = makeFakeDb({ plants: [plant('basil', 'בזיליקום', { period_days: 3, next_due_date: appToday(), last_watered_date: shift(-3) })] })
    await open(page, db)

    await cardAction(page.locator('.plant-card', { hasText: 'בזיליקום' }), 'בדקתי את בזיליקום, האדמה עוד לחה')
    await expect(page.locator('.toast')).toContainText('בזיליקום יחכה עוד יום')
    expect(db.plants![0].next_due_date).toBe(shift(1))
    expect(db.plants![0].last_watered_date).toBe(shift(-3))
    expect(db.plantWaterings ?? []).toHaveLength(0)
    expect(db.plantChecks).toHaveLength(1)

    await page.locator('.toast').getByRole('button', { name: 'ביטול' }).click()
    await expect.poll(() => db.plants![0].next_due_date).toBe(appToday())
    expect(db.plantChecks).toHaveLength(0)
  })

  test('is not offered on a plant not due yet', async ({ page }) => {
    await open(page, makeFakeDb({ plants: [plant('fern', 'שרך', { period_days: 4, next_due_date: shift(2) })] }))
    await showAll(page)
    await expect(page.getByRole('button', { name: /האדמה עוד לחה/ })).toHaveCount(0)
  })

  test('after three waterings in a row that waited, suggests watering less often', async ({ page }) => {
    const waterings: FakePlantWatering[] = [-11, -6, -1].map((n, i) => ({
      id: `w-${i}`, plant_id: 'basil', user_id: FAKE_USER_ID, watered_on: shift(n),
      created_at: `${shift(n)}T16:00:00Z`, prev_next_due_date: shift(n),
    }))
    const db = makeFakeDb({
      plants: [plant('basil', 'בזיליקום', { period_days: 3, next_due_date: shift(2), last_watered_date: shift(-1) })],
      plantWaterings: waterings,
    })
    db.plantChecks = [-13, -8, -3].map((n, i) => ({
      id: `c-${i}`, plant_id: 'basil', user_id: FAKE_USER_ID, checked_on: shift(n),
      prev_next_due_date: shift(n), created_at: `${shift(n)}T16:00:00Z`,
    }))
    await open(page, db)
    await showAll(page)

    const suggestion = page.locator('.plant-suggestion')
    await expect(suggestion).toContainText('נראה שבזיליקום צריך מים כל 5 ימים ולא כל 3 ימים')
    await suggestion.getByRole('button', { name: 'לשנות לכל 5 ימים' }).click()
    await expect(page.locator('.toast')).toContainText('בזיליקום יקבל מים מעכשיו כל 5 ימים')
    expect(db.plants![0].period_days).toBe(5)
    await expect(suggestion).toHaveCount(0)
  })
})

test.describe('plant card actions', () => {
  test('a due plant keeps its name on one line, with its options behind one "more" button', async ({ page }) => {
    // A phone-sized screen, where the old side buttons pushed the name onto two lines.
    await page.setViewportSize({ width: 390, height: 844 })
    await page.emulateMedia({ colorScheme: 'dark' })
    const db = makeFakeDb({
      plants: [
        plant('basil', 'בזיליקום', { period_days: 3, next_due_date: shift(-1), last_watered_date: shift(-4) }),
        plant('sage', 'מרווה', { period_days: 3, next_due_date: appToday(), last_watered_date: shift(-3) }),
      ],
    })
    await open(page, db)

    const card = page.locator('.plant-card', { hasText: 'בזיליקום' })
    await expect(card.locator('.card-action')).toHaveCount(1)
    await expect(card.getByRole('button', { name: 'פעולות נוספות: בזיליקום' })).toBeVisible()
    const name = card.locator('.plant-name')
    const lineHeight = await name.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight) || parseFloat(getComputedStyle(el).fontSize) * 1.3)
    expect((await name.boundingBox())!.height).toBeLessThan(lineHeight * 1.5)

    // A preview for review: CI keeps e2e-previews/ as a downloadable artifact.
    await page.waitForTimeout(800)
    await page.screenshot({ path: 'e2e-previews/plants-more.png' })

    await card.getByRole('button', { name: 'פעולות נוספות: בזיליקום' }).click()
    const menu = page.getByRole('dialog', { name: 'בזיליקום' })
    await expect(menu.getByRole('button', { name: 'בדקתי את בזיליקום, האדמה עוד לחה' })).toContainText('עוד לחה')
    await expect(menu.getByRole('button', { name: 'השהיית התזכורת של בזיליקום' })).toContainText('השהיה')
    await page.waitForTimeout(400)
    await page.screenshot({ path: 'e2e-previews/plants-more-open.png' })

    // Choosing an option closes the menu and does it.
    await menu.getByRole('button', { name: 'בדקתי את בזיליקום, האדמה עוד לחה' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect.poll(() => db.plants!.find((p) => p.id === 'basil')!.next_due_date).toBe(shift(1))
  })
})
