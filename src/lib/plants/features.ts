/**
 * Everything PlantShare did, and the test that proves HouseHero still does it
 * (stage 2 of the merge plan). features.test.ts checks that every test named
 * here exists, so a renamed or deleted test fails the build instead of
 * quietly leaving a feature unchecked.
 *
 * Stage 3 added the evening reminder's own tests (REMINDERS, SNOOZES,
 * WORDING, WORKER), so every feature is now checked whole and no `later` mark
 * is left. A new `later` mark fails features.test.ts.
 */
export interface FeatureCheck {
  file: string
  test: string
}

export interface Feature {
  id: number
  what: string
  checks: FeatureCheck[]
  later?: string
}

const E2E = 'e2e/plants.spec.ts'
const SQL = 'supabase/migrations/plants.test.ts'
const DATA = 'supabase/data/plantshare.test.ts'
const DUE = 'src/lib/plants/due.test.ts'
const HISTORY = 'src/lib/plants/history.test.ts'
const STREAK = 'src/lib/plants/streak.test.ts'
const REMINDERS = 'supabase/functions/_shared/plantReminders.test.ts'
const SNOOZES = 'supabase/functions/_shared/plantSnoozeResend.test.ts'
const WORDING = 'supabase/functions/_shared/plantMessages.test.ts'
const WORKER = 'scripts/swPlantPush.test.ts'
const SHADOW = 'supabase/migrations/plant_reminders.test.ts'

export const PLANT_FEATURES: Feature[] = [
  {
    id: 1,
    what: 'Add, edit and delete a plant, with its name, period and notes',
    checks: [
      { file: E2E, test: 'adds, edits and deletes a plant with its name, period and notes' },
      { file: E2E, test: 'refuses a plant without a name or with a period outside 1 to 365 days' },
    ],
  },
  {
    id: 2,
    what: 'Watering starts the count from that day, even before the due date',
    checks: [
      { file: E2E, test: 'watering before the due date starts the count from today' },
      { file: DUE, test: 'schedules from today, not from the missed due date' },
      { file: SQL, test: 'counts the next watering from the day it was actually watered' },
    ],
  },
  {
    id: 3,
    what: 'Only whoever watered a plant can undo it, on the server too',
    checks: [
      { file: E2E, test: 'the one who watered can undo it, and the plant goes back to how it was' },
      { file: E2E, test: "the server refusing someone else's undo shows its reason" },
      { file: SQL, test: 'lets only whoever watered undo it' },
      { file: DATA, test: 'checks every rule the plants tables promise' },
    ],
  },
  {
    id: 4,
    what: 'Watering history with a summary line',
    checks: [
      { file: E2E, test: 'shows who watered a plant and when, from both views' },
      { file: E2E, test: 'sums up the last sixty days above the list' },
      { file: E2E, test: 'says so when a plant has never been watered' },
      { file: HISTORY, test: 'counts each watering against the day it was due' },
    ],
  },
  {
    id: 5,
    what: 'A watered plant stays on Tonight until the evening ends, with who watered it',
    checks: [
      { file: E2E, test: 'a watered plant stays on Tonight until the evening ends, with who watered it' },
      { file: DUE, test: 'keeps a plant visible and marked done on the evening it was watered' },
      { file: DUE, test: 'drops it from the list the next day' },
    ],
  },
  {
    id: 6,
    what: 'Late warnings on days 1 to 3, then quiet',
    checks: [
      { file: E2E, test: 'a late plant shows how many days late, worst first' },
      { file: DUE, test: 'stops warning after the third late day but keeps the plant listed' },
      { file: REMINDERS, test: 'warns on late days 1 to 3, then goes quiet about that plant' },
      { file: SNOOZES, test: 'is stale once the plant is past the late-warning cutoff' },
    ],
  },
  {
    id: 7,
    what: 'Personal snooze (half an hour, an hour, three hours or a custom time) from the list or the notification',
    checks: [
      { file: E2E, test: 'snoozing a plant moves it to Snoozed, and cancelling brings it back' },
      { file: E2E, test: "a notification's Snooze action opens the picker for everything due" },
      { file: SQL, test: 'keeps snoozes personal' },
      { file: SNOOZES, test: 'resends for a plant that is still due' },
      { file: SNOOZES, test: 'is stale once the plant was watered in the meantime' },
      { file: SNOOZES, test: 'opens the plants tab, with one tag per plant' },
      { file: WORKER, test: "its Snooze action opens the plants tab's snooze picker" },
      { file: E2E, test: "the reminder's own links, with its home, open Tonight and the snooze picker" },
    ],
  },
  {
    id: 8,
    what: 'One reminder a day per person, at the time they chose',
    checks: [
      { file: E2E, test: 'More › Plant reminder saves the time and the time zone' },
      { file: SQL, test: 'keeps the notification log server-only' },
      { file: DUE, test: 'never notifies twice about a plant someone else already watered' },
      { file: REMINDERS, test: 'opens at the chosen time and stays open for the window' },
      { file: REMINDERS, test: "follows the person's own time and time zone" },
      { file: REMINDERS, test: "records a 'none' day when nothing is due, so it is not checked again" },
      { file: REMINDERS, test: 'leaves out a plant already watered tonight, by anyone' },
      { file: SHADOW, test: 'records one trial decision per person per day, like notification_log' },
    ],
  },
  {
    id: 9,
    what: 'Tapping the reminder opens Tonight',
    checks: [
      { file: E2E, test: 'with plants on, the tab is there and the notification link opens Tonight' },
      { file: REMINDERS, test: 'opens the plants tab in the home of the first plant, one tag a day' },
      { file: WORKER, test: 'opens the plants tab of its home' },
      { file: WORKER, test: 'stays until dealt with and offers Snooze' },
      { file: E2E, test: "the reminder's own links, with its home, open Tonight and the snooze picker" },
    ],
  },
  {
    id: 10,
    what: "Tonight's progress and the household streak",
    checks: [
      { file: E2E, test: 'shows how much of tonight is watered, and updates as plants get water' },
      { file: E2E, test: "counts the household's streak, and tonight joins it once cleared" },
      { file: E2E, test: 'a plant watered late breaks the streak on the days it waited' },
      { file: E2E, test: 'a plant still waiting from yesterday leaves no streak to show' },
      { file: STREAK, test: 'adds tonight once tonight is cleared, and never lets today break it' },
    ],
  },
  {
    id: 11,
    what: 'Hebrew and English, the reminder included',
    checks: [
      { file: E2E, test: 'the plants tab reads in English' },
      { file: WORDING, test: 'names the plants and how late they are, in Hebrew' },
      { file: WORDING, test: 'says the same thing in English' },
      { file: REMINDERS, test: "writes in the person's own language, Hebrew when none is set" },
      { file: REMINDERS, test: 'lays English out left to right' },
    ],
  },
  {
    id: 12,
    what: 'More than one home per person',
    checks: [
      { file: E2E, test: 'Tonight covers every home, naming each, while All plants follows the chosen home' },
      { file: REMINDERS, test: 'covers every home, naming each only when there is more than one' },
    ],
  },
  {
    id: 13,
    what: "Removing a member from the home clears that member's snoozes",
    checks: [
      { file: SQL, test: "clears a departed member's snoozes, so a snooze cannot remind them later" },
      { file: DATA, test: 'checks every rule the plants tables promise' },
    ],
  },
]
