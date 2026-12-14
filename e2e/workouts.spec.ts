import { expect, test, type Page } from '@playwright/test'
import { FAKE_USER_ID, installSupabaseMock, makeFakeDb, seedSession, type FakeDb, type FakeWorkoutSettings } from './support/mockSupabase'

/** "Today" as the app itself sees it - the fake profile's own timezone. */
function appToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date())
}

function shift(n: number): string {
  const [y, m, d] = appToday().split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

function todayDow(): number {
  const [y, m, d] = appToday().split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

function settings(overrides: Partial<FakeWorkoutSettings> = {}): FakeWorkoutSettings {
  return {
    user_id: FAKE_USER_ID,
    enabled: true,
    program_start: appToday(),
    goal_date: shift(60),
    phase: 1,
    phase_started_on: appToday(),
    jumps_cleared: false,
    reminder_hour: null,
    reminder_minute: 0,
    training_days: [0, 1, 2, 3, 4, 5, 6],
    ...overrides,
  }
}

/**
 * A climbing day is always balance and mobility in phase 1, whatever the
 * weekday - which makes it the one session a test can count on today.
 */
function balanceDay(): Partial<FakeDb> {
  return { workoutSettings: settings(), workoutClimbs: [appToday()] }
}

async function seed(page: Page, db: FakeDb) {
  await seedSession(page)
  await page.addInitScript(() => window.localStorage.setItem('househero.language', 'he'))
  await installSupabaseMock(page, db)
}

test('the training tab stays hidden until it is switched on in More', async ({ page }) => {
  const db = makeFakeDb()
  await seed(page, db)
  await page.goto('/')
  await expect(page.locator('.tab-bar').getByRole('button', { name: 'היום' })).toBeVisible()
  await expect(page.locator('.tab-bar').getByRole('button', { name: 'אימון' })).toHaveCount(0)

  await page.locator('.tab-bar').getByRole('button', { name: 'עוד' }).click()
  await page.getByRole('button', { name: /אימון לסקי/ }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'אימון לסקי' })).toBeVisible()

  // No target date yet: nothing is saved.
  await page.getByRole('button', { name: 'שמירה' }).click()
  await expect(page.getByText('צריך לבחור תאריך יעד.')).toBeVisible()
  expect(db.workoutSettings ?? null).toBeNull()

  await page.getByLabel('תאריך יעד לסיום').fill(shift(60))
  await page.getByRole('button', { name: 'שמירה' }).click()
  await expect(page.getByText('ההגדרות נשמרו')).toBeVisible()
  expect(db.workoutSettings).toMatchObject({
    user_id: FAKE_USER_ID,
    enabled: true,
    program_start: appToday(),
    goal_date: shift(60),
    phase: 1,
    jumps_cleared: false,
    reminder_hour: null,
    training_days: [0, 1, 2, 3, 4],
  })
  await expect(page.locator('.tab-bar').getByRole('button', { name: 'אימון' })).toBeVisible()
})

test('switching it off hides the tab again', async ({ page }) => {
  const db = makeFakeDb({ workoutSettings: settings() })
  await seed(page, db)
  await page.goto('/?tab=more')
  await expect(page.locator('.tab-bar').getByRole('button', { name: 'אימון' })).toBeVisible()
  await page.getByRole('button', { name: /אימון לסקי/ }).click()
  await page.getByRole('button', { name: 'להציג את לשונית האימון' }).click()
  await page.getByRole('button', { name: 'שמירה' }).click()
  await expect(page.getByText('ההגדרות נשמרו')).toBeVisible()
  expect(db.workoutSettings?.enabled).toBe(false)
  await expect(page.locator('.tab-bar').getByRole('button', { name: 'אימון' })).toHaveCount(0)
})

test('today lists the session in order, and ticking and the knee check record it', async ({ page }) => {
  const db = makeFakeDb(balanceDay())
  await seed(page, db)
  await page.goto('/?tab=workouts')
  await expect(page.getByRole('heading', { level: 1, name: 'אימון' })).toBeVisible()
  await expect(page.getByText(/שלב 1 · עוד 60 ימים לתאריך היעד/)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'איזון וגמישות' })).toBeVisible()

  const names = await page.locator('.workout-item-name').allTextContents()
  expect(names.slice(0, 4)).toEqual(['אופניים נייחים', expect.any(String), 'כיפוף על כיסא עם כרית', expect.any(String)])
  expect(names).toContain('עמידה על רגל אחת')
  expect(names).toHaveLength(9)

  await page.getByRole('checkbox', { name: /^אופניים נייחים/ }).click()
  await page.getByRole('checkbox', { name: /^יישור מלא מול הקיר/ }).click()
  await expect(page.getByRole('checkbox', { name: /^אופניים נייחים/ })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByText('2 מתוך 9 תרגילים')).toBeVisible()

  await page.getByRole('button', { name: 'סיום ובדיקת ברך' }).click()
  const sheet = page.getByRole('dialog', { name: 'איך הברך אחרי האימון?' })
  await expect(sheet).toBeVisible()
  await sheet.getByRole('button', { name: 'שמירה' }).click()
  await expect(page.getByText('האימון נרשם', { exact: true })).toBeVisible()
  await expect(page.getByText('נרשם אימון חלקי להיום.')).toBeVisible()

  expect(db.workoutSessions).toHaveLength(1)
  expect(db.workoutSessions?.[0]).toMatchObject({
    session_on: appToday(),
    session_kind: 'D',
    phase: 1,
    status: 'partial',
    pain: 0,
    new_swelling: false,
    gave_way: false,
    note: null,
  })
  expect(db.workoutLogs?.map((log) => [log.exercise_id, log.sets_done])).toEqual([
    ['bike_warmup', 1],
    ['wall_tke', 3],
  ])
  // A healthy check-in shows no warning.
  await expect(page.getByText('הברך שלחה סימן אזהרה')).toHaveCount(0)
})

test('a knee warning sign in the check-in says to stop and see the physio', async ({ page }) => {
  const db = makeFakeDb(balanceDay())
  await seed(page, db)
  await page.goto('/?tab=workouts')
  await page.getByRole('checkbox', { name: /^אופניים נייחים/ }).click()
  await page.getByRole('button', { name: 'סיום ובדיקת ברך' }).click()
  const sheet = page.getByRole('dialog', { name: 'איך הברך אחרי האימון?' })
  await sheet.getByRole('button', { name: 'נפיחות חדשה' }).click()
  await sheet.getByRole('button', { name: 'שמירה' }).click()

  await expect(page.getByRole('alert').filter({ hasText: 'הברך שלחה סימן אזהרה' })).toBeVisible()
  expect(db.workoutSessions?.[0]?.new_swelling).toBe(true)
})

test('pain above 3 is a warning sign too', async ({ page }) => {
  const db = makeFakeDb(balanceDay())
  await seed(page, db)
  await page.goto('/?tab=workouts')
  await page.getByRole('checkbox', { name: /^אופניים נייחים/ }).click()
  await page.getByRole('button', { name: 'סיום ובדיקת ברך' }).click()
  const sheet = page.getByRole('dialog', { name: 'איך הברך אחרי האימון?' })
  await sheet.getByRole('slider').fill('4')
  await expect(sheet.getByText('כאב: 4')).toBeVisible()
  await sheet.getByRole('button', { name: 'שמירה' }).click()
  await expect(page.getByText('הברך שלחה סימן אזהרה')).toBeVisible()
  expect(db.workoutSessions?.[0]?.pain).toBe(4)
})

test('finishing with nothing ticked asks for a tick, and skipping records a skip', async ({ page }) => {
  const db = makeFakeDb(balanceDay())
  await seed(page, db)
  await page.goto('/?tab=workouts')
  await page.getByRole('button', { name: 'סיום ובדיקת ברך' }).click()
  await expect(page.getByText('צריך לסמן לפחות תרגיל אחד לפני הסיום.')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await page.getByRole('button', { name: 'דילוג על האימון היום' }).click()
  await expect(page.getByText('נרשם דילוג על האימון היום.')).toBeVisible()
  expect(db.workoutSessions?.[0]).toMatchObject({ status: 'skipped', pain: null, new_swelling: null, gave_way: null })
  expect(db.workoutLogs ?? []).toEqual([])
})

test('a session logged earlier today comes back ticked', async ({ page }) => {
  const db = makeFakeDb({
    ...balanceDay(),
    workoutSessions: [
      { id: 'ws-1', session_on: appToday(), session_kind: 'D', phase: 1, status: 'partial', pain: 1, new_swelling: false, gave_way: false, note: null },
    ],
    workoutLogs: [{ session_id: 'ws-1', exercise_id: 'heel_slide', sets_done: 2, load_kg: null, reps_in_reserve: null }],
  })
  await seed(page, db)
  await page.goto('/?tab=workouts')
  await expect(page.getByText('נרשם אימון חלקי להיום.')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: /^החלקת עקב/ })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByText('1 מתוך 9 תרגילים')).toBeVisible()
})

test('a climb today turns a strength day into balance and mobility', async ({ page }) => {
  const db = makeFakeDb({ workoutSettings: settings({ training_days: [todayDow()] }) })
  await seed(page, db)
  await page.goto('/?tab=workouts')
  await expect(page.getByRole('heading', { name: 'אימון כוח A' })).toBeVisible()

  await page.getByRole('button', { name: 'יש לי טיפוס היום' }).click()
  await expect(page.getByRole('heading', { name: 'איזון וגמישות' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'יש לי טיפוס היום' })).toHaveAttribute('aria-pressed', 'true')
  expect(db.workoutClimbs).toEqual([appToday()])

  await page.getByRole('button', { name: 'יש לי טיפוס היום' }).click()
  await expect(page.getByRole('heading', { name: 'אימון כוח A' })).toBeVisible()
  expect(db.workoutClimbs).toEqual([])
})

test('a day off the training days is a rest day that names the next session', async ({ page }) => {
  const others = [0, 1, 2, 3, 4, 5, 6].filter((day) => day !== todayDow())
  const db = makeFakeDb({ workoutSettings: settings({ training_days: others }) })
  await seed(page, db)
  await page.goto('/?tab=workouts')
  await expect(page.getByRole('heading', { name: 'היום יום מנוחה' })).toBeVisible()
  await expect(page.getByText(/^האימון הבא: /)).toBeVisible()
  await expect(page.locator('.workout-item')).toHaveCount(0)
})

test('a session missed yesterday moves to today, and one done yesterday leaves today a rest day', async ({ page }) => {
  // The move stays inside the week, so there is nothing to move on a Sunday.
  test.skip(todayDow() === 0, 'yesterday was last week')
  const yesterday = shift(-1)
  const db = makeFakeDb({
    workoutSettings: settings({ program_start: yesterday, phase_started_on: yesterday, training_days: [todayDow() - 1] }),
  })
  await seed(page, db)
  await page.goto('/?tab=workouts')
  await expect(page.getByRole('heading', { name: 'אימון כוח A' })).toBeVisible()

  db.workoutSessions = [
    {
      id: 'ws-yesterday',
      session_on: yesterday,
      session_kind: 'A',
      phase: 1,
      status: 'done',
      pain: 0,
      new_swelling: false,
      gave_way: false,
      note: null,
    },
  ]
  await page.goto('/?tab=workouts')
  await expect(page.getByRole('heading', { name: 'היום יום מנוחה' })).toBeVisible()
})

test('a date four weeks ahead shows its session, in the phase the calendar expects, marked as an estimate', async ({ page }) => {
  // A climbing day is balance and mobility whatever the weekday.
  const later = shift(28)
  const db = makeFakeDb({ workoutSettings: settings(), workoutClimbs: [later] })
  await seed(page, db)
  await page.goto('/?tab=workouts')
  await page.getByRole('button', { name: 'לפי תאריך' }).click()
  await expect(page.getByRole('button', { name: 'לפי תאריך' })).toHaveAttribute('aria-pressed', 'true')

  await page.getByLabel('תאריך', { exact: true }).fill(later)
  const preview = page.locator('.workout-day-preview')
  await expect(preview.getByRole('heading', { name: /איזון וגמישות/ })).toBeVisible()
  await expect(preview.getByText('שלב 2, לפי לוח הזמנים של התוכנית')).toBeVisible()
  await expect(preview.getByText('זה התכנון לפי מה שידוע היום', { exact: false })).toBeVisible()
  await expect(preview.getByText('יום טיפוס, ולכן אימון איזון וגמישות.')).toBeVisible()

  await preview.getByRole('button', { name: 'פרטים על כיפוף על כיסא עם כרית' }).click()
  await expect(page.getByRole('dialog', { name: 'כיפוף על כיסא עם כרית' })).toBeVisible()
  await page.keyboard.press('Escape')

  const todayView = page.locator('.workout-views').getByRole('button', { name: 'היום' })
  await todayView.click()
  await expect(todayView).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.workout-day-preview')).toHaveCount(0)
})

test('a past date shows what was logged that day', async ({ page }) => {
  const yesterday = shift(-1)
  const db = makeFakeDb({
    workoutSettings: settings({ program_start: shift(-3), phase_started_on: shift(-3) }),
    workoutSessions: [
      {
        id: 'ws-past',
        session_on: yesterday,
        session_kind: 'D',
        phase: 1,
        status: 'done',
        pain: 0,
        new_swelling: false,
        gave_way: false,
        note: null,
      },
    ],
  })
  await seed(page, db)
  await page.goto('/?tab=workouts')
  await page.getByRole('button', { name: 'לפי תאריך' }).click()
  await page.getByLabel('תאריך', { exact: true }).fill(yesterday)
  const preview = page.locator('.workout-day-preview')
  await expect(preview.getByRole('heading', { name: /איזון וגמישות/ })).toBeVisible()
  await expect(preview.getByText('נרשם אימון מלא ביום הזה.')).toBeVisible()
  await expect(preview.getByText('שלב 1', { exact: true })).toBeVisible()
})

test('the whole plan lists each phase, marks the current one, and opens a session\'s exercises', async ({ page }) => {
  const db = makeFakeDb({ workoutSettings: settings() })
  await seed(page, db)
  await page.goto('/?tab=workouts')
  await page.getByRole('button', { name: 'כל התוכנית' }).click()

  const overview = page.locator('.workout-overview')
  await expect(overview.getByRole('heading', { name: 'בכל אימון, לפני התרגילים של היום' })).toBeVisible()
  for (const phase of [1, 2, 3, 4]) {
    await expect(overview.getByRole('heading', { name: new RegExp(`^שלב ${phase}`) })).toBeVisible()
  }
  // The goal is 60 days away, before phase 5 would begin.
  await expect(overview.getByRole('heading', { name: /^שלב 5/ })).toHaveCount(0)
  await expect(overview.locator('.workout-phase-current').getByRole('heading', { name: /שלב 1 · השלב הנוכחי/ })).toBeVisible()
  await expect(overview.getByText('עד שיש אישור לקפיצות, מופיעים כאן תרגילים בלי קפיצות.').first()).toBeVisible()

  const phase2 = overview.locator('.workout-phase').nth(1)
  await phase2.locator('summary', { hasText: 'אימון כוח A' }).click()
  await expect(phase2.getByRole('button', { name: 'פרטים על גובלט סקוואט לספסל' })).toBeVisible()
})

test('an exercise opens its details, and a physio video link is kept for it', async ({ page }) => {
  const db = makeFakeDb(balanceDay())
  await seed(page, db)
  await page.goto('/?tab=workouts')
  await page.getByRole('button', { name: 'פרטים על כיפוף על כיסא עם כרית' }).click()
  const sheet = page.getByRole('dialog', { name: 'כיפוף על כיסא עם כרית' })
  await expect(sheet).toBeVisible()
  await expect(sheet.getByText('2 × 10, החזקה 5 שנ׳')).toBeVisible()
  await expect(sheet.getByText('איך עושים')).toBeVisible()

  // No video of their own yet: a public demo video is offered, and theirs can be added.
  const demo = sheet.getByRole('link', { name: 'לצפייה בסרטון הדגמה' })
  await expect(demo).toHaveAttribute('href', /^https:\/\/www\.youtube\.com\/watch\?v=/)
  await expect(demo).toHaveAttribute('rel', 'noopener noreferrer')
  await sheet.getByRole('button', { name: 'הוספת סרטון משלך' }).click()

  await sheet.getByLabel('קישור לסרטון').fill('http://example.com/video')
  await sheet.getByRole('button', { name: 'שמירת הקישור' }).click()
  await expect(sheet.getByText('הקישור צריך להתחיל ב-https://')).toBeVisible()
  expect(db.workoutVideos ?? {}).toEqual({})

  await sheet.getByLabel('קישור לסרטון').fill('https://example.com/physio/flexion')
  await sheet.getByRole('button', { name: 'שמירת הקישור' }).click()
  const watch = sheet.getByRole('link', { name: 'לצפייה בסרטון שלך' })
  await expect(watch).toHaveAttribute('href', 'https://example.com/physio/flexion')
  await expect(watch).toHaveAttribute('rel', 'noopener noreferrer')
  expect(db.workoutVideos).toEqual({ chair_flexion: 'https://example.com/physio/flexion' })

  await sheet.getByRole('button', { name: 'שינוי הקישור' }).click()
  await sheet.getByRole('button', { name: 'הסרת הקישור' }).click()
  // Their own video gone, the demo video is offered again.
  await expect(sheet.getByRole('link', { name: 'לצפייה בסרטון הדגמה' })).toBeVisible()
  expect(db.workoutVideos).toEqual({})

  await sheet.getByRole('button', { name: 'סגירה' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('an exercise\'s details show a looping drawing with its knee limit, and it can be paused', async ({ page }) => {
  const db = makeFakeDb({ workoutSettings: settings() })
  await seed(page, db)
  await page.goto('/?tab=workouts')
  await page.getByRole('button', { name: 'כל התוכנית' }).click()
  const phase2 = page.locator('.workout-overview .workout-phase').nth(1)
  await phase2.locator('summary', { hasText: 'אימון כוח A' }).click()
  await phase2.getByRole('button', { name: 'פרטים על גובלט סקוואט לספסל' }).click()

  const sheet = page.getByRole('dialog', { name: 'גובלט סקוואט לספסל' })
  const drawing = sheet.getByRole('img', { name: 'איור מונפש של גובלט סקוואט לספסל. הברך מתכופפת עד 70 מעלות לכל היותר' })
  await expect(drawing).toBeVisible()
  await expect(drawing.locator('text')).toHaveText('70°')
  await expect(sheet.getByText('הקו המקווקו מסמן כמה הברך יכולה להתכופף לכל היותר.')).toBeVisible()

  // It moves...
  const before = await drawing.innerHTML()
  await expect.poll(() => drawing.innerHTML()).not.toBe(before)

  // ...until it is paused, and then it holds still.
  await sheet.getByRole('button', { name: 'עצירת האיור' }).click()
  const paused = await drawing.innerHTML()
  await page.waitForTimeout(400)
  expect(await drawing.innerHTML()).toBe(paused)

  await sheet.getByRole('button', { name: 'הפעלת האיור' }).click()
  await expect.poll(() => drawing.innerHTML()).not.toBe(paused)
})

test('with reduced motion, the drawing starts paused at the end of the movement', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const db = makeFakeDb(balanceDay())
  await seed(page, db)
  await page.goto('/?tab=workouts')
  await page.getByRole('button', { name: 'פרטים על כיפוף על כיסא עם כרית' }).click()
  const sheet = page.getByRole('dialog', { name: 'כיפוף על כיסא עם כרית' })
  const drawing = sheet.getByRole('img', { name: 'איור מונפש של כיפוף על כיסא עם כרית' })
  await expect(drawing).toBeVisible()
  await expect(sheet.getByRole('button', { name: 'הפעלת האיור' })).toBeVisible()
  const still = await drawing.innerHTML()
  await page.waitForTimeout(400)
  expect(await drawing.innerHTML()).toBe(still)
})

test('an exercise with no demo video asks for a link of their own', async ({ page }) => {
  const db = makeFakeDb(balanceDay())
  await seed(page, db)
  await page.goto('/?tab=workouts')
  await page.getByRole('button', { name: 'פרטים על אופניים נייחים' }).click()
  const sheet = page.getByRole('dialog', { name: 'אופניים נייחים' })
  await expect(sheet.getByText('אין עדיין סרטון לתרגיל הזה.', { exact: false })).toBeVisible()
  await expect(sheet.getByRole('link', { name: 'לצפייה בסרטון הדגמה' })).toHaveCount(0)
  // Its home version is spelled out too.
  await expect(sheet.getByRole('heading', { name: 'בלי חדר כושר' })).toBeVisible()
  await expect(sheet.getByText('הליכה מהירה או צעידה במקום', { exact: false })).toBeVisible()
})

test('away from the gym, gym exercises switch to their home versions, and it is kept for the day', async ({ page }) => {
  const db = makeFakeDb(balanceDay())
  await seed(page, db)
  await page.goto('/?tab=workouts')
  await expect(page.getByRole('checkbox', { name: /^אופניים נייחים/ })).toBeVisible()

  const away = page.getByRole('button', { name: 'אני לא בחדר כושר היום' })
  await expect(away).toHaveAttribute('aria-pressed', 'false')
  await away.click()
  await expect(away).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('checkbox', { name: /^הליכה מהירה או צעידה במקום/ })).toBeVisible()
  await expect(page.getByRole('checkbox', { name: /^אופניים נייחים/ })).toHaveCount(0)
  await expect(page.locator('.workout-item-tag').first()).toHaveText('חלופה לבית')
  // An exercise that needs no gym keeps its name.
  await expect(page.getByRole('checkbox', { name: /^כיפוף על כיסא עם כרית/ })).toBeVisible()

  // The details lead with the home version and name what it replaces.
  await page.getByRole('button', { name: 'פרטים על הליכה מהירה או צעידה במקום' }).click()
  const sheet = page.getByRole('dialog', { name: 'הליכה מהירה או צעידה במקום' })
  await expect(sheet.getByText('במקום: אופניים נייחים')).toBeVisible()
  await expect(sheet.getByRole('heading', { name: 'בחדר כושר' })).toBeVisible()
  // The drawing shows the bike, so it is left out when the walk leads.
  await expect(sheet.getByRole('img')).toHaveCount(0)
  await sheet.getByRole('button', { name: 'סגירה' }).click()

  // Ticking the home version logs the same exercise.
  await page.getByRole('checkbox', { name: /^הליכה מהירה או צעידה במקום/ }).click()
  await page.getByRole('button', { name: 'סיום ובדיקת ברך' }).click()
  await page.getByRole('dialog', { name: 'איך הברך אחרי האימון?' }).getByRole('button', { name: 'שמירה' }).click()
  await expect(page.getByText('נרשם אימון חלקי להיום.')).toBeVisible()
  expect(db.workoutLogs?.map((log) => log.exercise_id)).toEqual(['bike_warmup'])

  // Still away when the tab is opened again the same day. (The app drops
  // ?tab from the address once it has read it, so this opens it afresh.)
  await page.goto('/?tab=workouts')
  await expect(page.getByRole('button', { name: 'אני לא בחדר כושר היום' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('checkbox', { name: /^הליכה מהירה או צעידה במקום/ })).toBeVisible()
})

test('a climb marked after a logged strength session keeps that session', async ({ page }) => {
  // Trained in the morning, climbing in the evening.
  const db = makeFakeDb({
    workoutSettings: settings({ training_days: [todayDow()] }),
    workoutSessions: [
      { id: 'ws-1', session_on: appToday(), session_kind: 'A', phase: 1, status: 'done', pain: 0, new_swelling: false, gave_way: false, note: null },
    ],
    workoutLogs: [{ session_id: 'ws-1', exercise_id: 'bike_warmup', sets_done: 1, load_kg: null, reps_in_reserve: null }],
  })
  await seed(page, db)
  await page.goto('/?tab=workouts')
  await expect(page.getByRole('heading', { name: 'אימון כוח A' })).toBeVisible()

  await page.getByRole('button', { name: 'יש לי טיפוס היום' }).click()
  await expect(page.getByRole('button', { name: 'יש לי טיפוס היום' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('heading', { name: 'אימון כוח A' })).toBeVisible()
  await expect(page.getByText('האימון של היום כבר נרשם, אז הטיפוס משנה רק את שאר השבוע.')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: /^אופניים נייחים/ })).toHaveAttribute('aria-checked', 'true')
  expect(db.workoutClimbs).toEqual([appToday()])
})

test('a reminder time is picked in the settings, and clearing it leaves only the fixed reminders', async ({ page }) => {
  const db = makeFakeDb({ workoutSettings: settings() })
  await seed(page, db)
  await page.goto('/?tab=more')
  await page.getByRole('button', { name: /אימון לסקי/ }).click()

  const time = page.getByLabel('שעת תזכורת לאימון')
  await expect(time).toHaveValue('')
  await expect(page.getByText('בימי אימון תגיע התראה ב-9:15, ועוד אחת ב-20:00', { exact: false })).toBeVisible()

  await time.fill('07:30')
  await expect(page.getByText('ב-9:15 וגם בשעה הזאת, ועוד אחת ב-20:00', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'שמירה' }).click()
  await expect(page.getByText('ההגדרות נשמרו')).toBeVisible()
  expect(db.workoutSettings).toMatchObject({ reminder_hour: 7, reminder_minute: 30 })

  await time.fill('')
  await page.getByRole('button', { name: 'שמירה' }).click()
  await expect(page.getByText('ההגדרות נשמרו').last()).toBeVisible()
  await expect.poll(() => db.workoutSettings?.reminder_hour ?? null).toBeNull()
  expect(db.workoutSettings?.reminder_minute).toBe(0)
})

test('a saved reminder time shows in the settings', async ({ page }) => {
  const db = makeFakeDb({ workoutSettings: settings({ reminder_hour: 18, reminder_minute: 5 }) })
  await seed(page, db)
  await page.goto('/?tab=more')
  await page.getByRole('button', { name: /אימון לסקי/ }).click()
  await expect(page.getByLabel('שעת תזכורת לאימון')).toHaveValue('18:05')
})

test('before the start date the tab says when the program begins', async ({ page }) => {
  const db = makeFakeDb({ workoutSettings: settings({ program_start: shift(3), phase_started_on: shift(3) }) })
  await seed(page, db)
  await page.goto('/?tab=workouts')
  await expect(page.getByRole('heading', { name: /^התוכנית מתחילה ב-/ })).toBeVisible()
  await expect(page.locator('.workout-item')).toHaveCount(0)
})

test('the app works as before when the workout tables cannot be read', async ({ page }) => {
  const db = makeFakeDb()
  await seedSession(page)
  await page.addInitScript(() => window.localStorage.setItem('househero.language', 'he'))
  await installSupabaseMock(page, db)
  // Registered after the mock, so it wins for this one table.
  await page.route('**/rest/v1/workout_settings**', (route) =>
    route.fulfill({ status: 404, contentType: 'application/json', body: '{"message":"relation does not exist"}' }),
  )
  await page.goto('/')
  await expect(page.locator('.tab-bar').getByRole('button', { name: 'היום' })).toBeVisible()
  await expect(page.locator('.tab-bar').getByRole('button', { name: 'אימון' })).toHaveCount(0)
})
