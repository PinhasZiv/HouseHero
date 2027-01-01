import type { Page, Route } from '@playwright/test'

// A small stand-in for the pieces of the Supabase REST/RPC API the app
// actually calls on the screens these tests exercise. It is not a general
// PostgREST clone - just enough query/filter/upsert/rpc support for profiles,
// spaces, tasks, task_snoozes, task_reminder_overrides, task_completions,
// rewards and reward_redemptions, which is what the api.ts functions issue.

export const FAKE_USER_ID = '11111111-1111-4111-8111-111111111111'
export const FAKE_SPACE_ID = '22222222-2222-4222-8222-222222222222'

export interface FakeTask {
  id: string
  space_id: string
  title: string
  description: string | null
  task_type: 'one_time' | 'recurring' | 'time_limited'
  recurrence_mode: 'interval' | 'weekly_days' | null
  interval_days: number | null
  weekly_days: number[] | null
  end_condition: 'never' | 'after_count' | 'on_date'
  end_after_count: number | null
  end_date: string | null
  occurrences_completed: number
  points: number
  reminder_hour: number
  reminder_minute: number
  due_date: string
  last_completed_date: string | null
  last_completed_at: string | null
  last_completed_by: string[] | null
  last_completed_actor: string | null
  // Optional (unlike the real column, which is never absent): most fixtures
  // predate skipping and have no reason to care, so they omit these rather
  // than every one of them needing an unrelated null added.
  last_skipped_date?: string | null
  last_skipped_by?: string | null
  is_done: boolean
  assigned_to: string | null
  created_by: string
  created_at: string
  starts_at: string | null
  expires_at: string | null
  reminder_policy: {
    mode: string
    intervalMinutes: number | null
    intervalUnit: 'minutes' | 'hours' | null
    dailyIntervalDays: number | null
    dailyHour: number | null
    dailyMinute: number | null
    finalReminderMinutesBeforeExpiry: number | null
  } | null
  cancelled_at: string | null
  expired_at: string | null
  // Optional for the same reason as the skip fields: newer than most fixtures.
  room?: string | null
  duration_minutes?: number | null
  rotates?: boolean
}

export interface FakeReward {
  id: string
  space_id: string
  title: string
  description: string | null
  cost: number
  created_by: string
  created_at: string
  kind?: 'personal' | 'shared'
}

export interface FakeRedemption {
  id: string
  space_id: string
  reward_id: string | null
  reward_title: string
  cost: number
  requested_by: string
  approved_by: string | null
  status: 'pending' | 'approved' | 'rejected' | 'cancelled'
  requested_at: string
  decided_at: string | null
  kind?: 'personal' | 'shared'
  week_start?: string | null
  shares?: Record<string, number> | null
}

export interface FakeDb {
  profile: {
    id: string
    email: string | null
    display_name: string | null
    avatar_url: string | null
    timezone: string
    language: 'he' | 'en' | null
    lifetime_points: number
    spendable_points: number
    plant_reminder_hour?: number
    plant_reminder_minute?: number
  }
  spaces: { id: string; name: string; invite_code: string; created_by: string; created_at: string }[]
  /** Homes this person is not in yet, and can join by code. */
  otherSpaces?: FakeDb['spaces']
  /** Wrong invite codes tried this hour. */
  wrongCodes?: number
  tasks: FakeTask[]
  snoozes: Map<string, string> // task_id -> snoozed_until, this user only
  reminderOverrides: Map<string, { hour: number; minute: number }> // task_id -> this user's own reminder time
  taskCompletions: {
    id: string
    task_id: string
    user_id: string
    points_awarded: number
    completed_on: string
    created_at: string
    completion_group: string | null
    /** The task's own due_date at the moment of this completion - only
     *  relevant to a test that cares about on-time/late stats, so it
     *  defaults to completed_on itself (always "on time") when omitted. */
    prev_due_date?: string
    /** When it was marked (0016) - defaults to created_at when omitted. */
    logged_at?: string
    prev_assigned_to?: string | null
  }[]
  taskSkips: {
    id: string
    task_id: string
    space_id: string
    user_id: string
    skipped_on: string
    created_at: string
    prev_due_date: string
    prev_last_skipped_date: string | null
    prev_last_skipped_by: string | null
    prev_is_done: boolean
  }[]
  rewards: FakeReward[]
  redemptions: FakeRedemption[]
  /** Other space members fetchPeople() should resolve names for. */
  otherPeople: { id: string; display_name: string | null; avatar_url: string | null; email: string | null; lifetime_points: number; spendable_points: number }[]
  /** Every send-assignment invocation this session made, in call order. */
  assignmentNotifications: { taskId: string }[]
  /** Occurrences moved on the weekly board (reschedule_occurrence). */
  reschedules?: { taskId: string; dueDate: string }[]
  /** Every send-redemption invocation this session made, in call order. */
  redemptionNotifications: { redemptionId: string }[]
  /** While true, every REST call fails with a server error. (A 500 rather
   *  than a dropped connection: supabase-js retries dropped GETs on its own
   *  for ~7s per request, which only slows the test down - the app treats
   *  both failures the same way.) */
  failing?: boolean
  /** While true, requests get no answer at all, as with no signal. */
  offline?: boolean
  /** The signed-in person's role in the space - owner unless a test says otherwise. */
  selfRole?: 'owner' | 'member'
  /** Endpoints the server has on record in push_subscriptions. */
  pushEndpoints?: string[]
  /** Vacation mode - see 0013_pauses.sql. */
  pauses: FakePause[]
  /** Plants moved from PlantShare - see 0019_plants.sql. */
  plants?: FakePlant[]
  plantSnoozes?: Map<string, string> // plant_id -> snoozed_until, this user only
  /** prev_next_due_date - the due date the watering settled - defaults to
   *  watered_on itself (on time) when a test does not care about lateness. */
  plantWaterings?: FakePlantWatering[]
  /** "Still moist" checks (0025_plant_checks.sql). */
  plantChecks?: { id: string; plant_id: string; user_id: string; checked_on: string; prev_next_due_date: string; created_at: string }[]
}

export interface FakePlant {
  id: string
  space_id: string
  name: string
  period_days: number
  next_due_date: string
  last_watered_date: string | null
  last_watered_by: string | null
  notes: string | null
  created_by: string
  created_at: string
}

export interface FakePlantWatering {
  id: string
  plant_id: string
  user_id: string
  watered_on: string
  created_at: string
  prev_next_due_date?: string
  prev_last_watered_date?: string | null
  prev_last_watered_by?: string | null
}




export interface FakePause {
  id: string
  space_id: string
  user_id: string | null
  started_on: string
  ended_on: string | null
}

/** "Today" for the fake profile, which always lives in Asia/Jerusalem. */
function mockToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date())
}

function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

export function makeFakeDb(overrides?: Partial<FakeDb>): FakeDb {
  return {
    profile: {
      id: FAKE_USER_ID,
      email: 'test@example.com',
      display_name: 'Test Person',
      avatar_url: null,
      timezone: 'Asia/Jerusalem',
      language: 'he',
      lifetime_points: 0,
      spendable_points: 0,
      plant_reminder_hour: 19,
      plant_reminder_minute: 0,
    },
    spaces: [
      {
        id: FAKE_SPACE_ID,
        name: 'הבית',
        invite_code: 'ABCD2345',
        created_by: FAKE_USER_ID,
        created_at: new Date().toISOString(),
      },
    ],
    tasks: [],
    snoozes: new Map(),
    reminderOverrides: new Map(),
    taskCompletions: [],
    taskSkips: [],
    rewards: [],
    redemptions: [],
    otherPeople: [],
    assignmentNotifications: [],
    redemptionNotifications: [],
    pauses: [],
    ...overrides,
  }
}

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  })
}

function eqValue(url: URL, column: string): string | null {
  const raw = url.searchParams.get(column)
  return raw?.startsWith('eq.') ? raw.slice(3) : null
}

/** Credits (or, with a negative delta, reverts) one person's points - whether
 *  that's the signed-in profile or one of otherPeople. Floors at 0, matching
 *  undo_last_completion()'s greatest(0, ...). */
function awardPoints(db: FakeDb, userId: string, points: number) {
  if (userId === db.profile.id) {
    db.profile.lifetime_points = Math.max(0, db.profile.lifetime_points + points)
    db.profile.spendable_points = Math.max(0, db.profile.spendable_points + points)
    return
  }
  const person = db.otherPeople.find((p) => p.id === userId)
  if (person) {
    person.lifetime_points = Math.max(0, person.lifetime_points + points)
    person.spendable_points = Math.max(0, person.spendable_points + points)
  }
}

/** Applies complete_task's rules well enough for the one_time/interval cases the suite exercises. */
function applyCompleteTask(
  db: FakeDb,
  taskId: string,
  today: string,
  completedBy: string[] | null,
  completedAt: string | null,
) {
  const task = db.tasks.find((t) => t.id === taskId)
  if (!task) return null

  // Captured before due_date advances below - mirrors complete_task()
  // storing the pre-completion due_date on every event it logs.
  const prevDueDate = task.due_date
  const at = completedAt ?? new Date().toISOString()

  if (task.task_type === 'one_time' || task.task_type === 'time_limited') {
    task.is_done = true
  } else if (task.recurrence_mode === 'interval') {
    const next = new Date(today)
    next.setUTCDate(next.getUTCDate() + (task.interval_days ?? 1))
    task.due_date = next.toISOString().slice(0, 10)
  }
  task.last_completed_date = today
  task.last_completed_at = at
  task.last_completed_actor = FAKE_USER_ID
  task.occurrences_completed += 1

  const credited = completedBy && completedBy.length > 0 ? [...new Set(completedBy)] : [FAKE_USER_ID]
  const groupId = credited.length > 1 ? `group-${db.taskCompletions.length + 1}` : null
  // Mirrors 0028: the turn moves on once the one whose turn it is did it.
  const prevAssignedTo = task.assigned_to
  if (task.rotates && !task.is_done && prevAssignedTo && credited.includes(prevAssignedTo)) {
    const away = new Set(db.pauses.filter((p) => p.user_id && p.ended_on === null).map((p) => p.user_id))
    const order = [db.profile.id, ...db.otherPeople.map((p) => p.id)].filter((id) => !away.has(id))
    if (order.length) task.assigned_to = order[(order.indexOf(prevAssignedTo) + 1) % order.length]
  }
  let firstEvent = null
  for (const userId of credited) {
    const event = {
      id: `completion-${db.taskCompletions.length + 1}`,
      task_id: task.id,
      user_id: userId,
      points_awarded: task.points,
      completed_on: today,
      created_at: at,
      // When it was marked - now, even for a backdated completion.
      logged_at: new Date().toISOString(),
      completion_group: groupId,
      prev_due_date: prevDueDate,
      prev_assigned_to: prevAssignedTo,
    }
    db.taskCompletions.push(event)
    awardPoints(db, userId, task.points)
    if (!firstEvent) firstEvent = event
  }
  task.last_completed_by = credited

  return firstEvent
}

/** Applies undo_last_completion's rules well enough for the cases the suite exercises. */
function applyUndoLastCompletion(db: FakeDb, taskId: string) {
  const task = db.tasks.find((t) => t.id === taskId)
  if (!task) return null

  const relevant = db.taskCompletions.filter((c) => c.task_id === taskId)
  if (relevant.length === 0) return null
  const last = relevant.reduce((a, b) => (a.created_at > b.created_at ? a : b))
  const group = relevant.filter((c) => last.completion_group && c.completion_group === last.completion_group)
  const toRemove = group.length > 0 ? group : [last]

  for (const event of toRemove) {
    awardPoints(db, event.user_id, -event.points_awarded)
    db.taskCompletions.splice(db.taskCompletions.indexOf(event), 1)
  }

  // Like undo_last_completion(): the schedule goes back to where it was.
  if (last.prev_due_date) task.due_date = last.prev_due_date
  if (task.rotates && last.prev_assigned_to) task.assigned_to = last.prev_assigned_to
  task.is_done = false
  task.last_completed_date = null
  task.last_completed_at = null
  task.last_completed_by = null
  task.last_completed_actor = null
  task.occurrences_completed = Math.max(0, task.occurrences_completed - 1)

  return task
}

/** Applies skip_task()'s rules well enough for the cases the suite exercises - see 0008_task_skips.sql. */
function applySkipTask(db: FakeDb, taskId: string, today: string) {
  const task = db.tasks.find((t) => t.id === taskId)
  if (!task || task.task_type !== 'recurring' || task.is_done) return null

  let nextDue: string
  if (task.recurrence_mode === 'weekly_days') {
    const base = new Date(`${today}T00:00:00Z`)
    nextDue = today
    for (let i = 1; i <= 7; i++) {
      const candidate = new Date(base)
      candidate.setUTCDate(candidate.getUTCDate() + i)
      if ((task.weekly_days ?? []).includes(candidate.getUTCDay())) {
        nextDue = candidate.toISOString().slice(0, 10)
        break
      }
    }
  } else {
    const candidate = new Date(`${today}T00:00:00Z`)
    candidate.setUTCDate(candidate.getUTCDate() + (task.interval_days ?? 1))
    nextDue = candidate.toISOString().slice(0, 10)
  }

  const finished =
    (task.end_condition === 'after_count' && task.occurrences_completed >= (task.end_after_count ?? Infinity)) ||
    (task.end_condition === 'on_date' && !!task.end_date && nextDue > task.end_date)

  const event = {
    id: `skip-${db.taskSkips.length + 1}`,
    task_id: task.id,
    space_id: task.space_id,
    user_id: FAKE_USER_ID,
    skipped_on: today,
    created_at: new Date().toISOString(),
    prev_due_date: task.due_date,
    prev_last_skipped_date: task.last_skipped_date ?? null,
    prev_last_skipped_by: task.last_skipped_by ?? null,
    prev_is_done: task.is_done,
  }
  db.taskSkips.push(event)

  task.due_date = finished ? task.due_date : nextDue
  task.last_skipped_date = today
  task.last_skipped_by = FAKE_USER_ID
  task.is_done = finished

  return event
}

/** Applies undo_last_skip()'s rules - restores the snapshot the most recent skip captured. */
/** Mirrors shared_balance(): what each member can spend now (their points,
 *  less their own pending personal requests), and what pending shared
 *  requests hold. */
function sharedBalance(db: FakeDb) {
  const people = [db.profile, ...db.otherPeople]
  const members = people.map((person) => {
    const reserved = db.redemptions
      .filter((r) => r.requested_by === person.id && r.status === 'pending' && (r.kind ?? 'personal') === 'personal')
      .reduce((sum, r) => sum + r.cost, 0)
    return { user_id: person.id, points: Math.max(0, person.spendable_points - reserved) }
  })
  const held = db.redemptions
    .filter((r) => r.kind === 'shared' && r.status === 'pending')
    .reduce((sum, r) => sum + r.cost, 0)
  return { members, held }
}

function applyUndoLastSkip(db: FakeDb, taskId: string) {
  const task = db.tasks.find((t) => t.id === taskId)
  if (!task) return null

  const relevant = db.taskSkips.filter((s) => s.task_id === taskId)
  if (relevant.length === 0) return null
  const last = relevant.reduce((a, b) => (a.created_at > b.created_at ? a : b))

  task.due_date = last.prev_due_date
  task.last_skipped_date = last.prev_last_skipped_date
  task.last_skipped_by = last.prev_last_skipped_by
  task.is_done = last.prev_is_done

  db.taskSkips.splice(db.taskSkips.indexOf(last), 1)
  return task
}

export async function installSupabaseMock(page: Page, db: FakeDb): Promise<void> {
  // Only reached when the sign-in has to be renewed.
  await page.route('**/auth/v1/**', async (route) => {
    if (db.offline) return route.abort('internetdisconnected')
    return json(route, fakeSession(db.profile.id))
  })
  await page.route('**/rest/v1/**', async (route) => {
    if (db.offline) return route.abort('internetdisconnected')
    if (db.failing) return json(route, { message: 'service unavailable' }, 500)
    const request = route.request()
    const url = new URL(request.url())
    const method = request.method()
    const wantsSingle = (request.headers()['accept'] ?? '').includes('vnd.pgrst.object')

    if (url.pathname.includes('/rpc/')) {
      const fn = url.pathname.split('/rpc/').pop()
      const body = request.postDataJSON() as Record<string, unknown>

      if (fn === 'claim_push_subscription') {
        const { p_endpoint } = route.request().postDataJSON() as { p_endpoint: string }
        db.pushEndpoints = [...(db.pushEndpoints ?? []).filter((item) => item !== p_endpoint), p_endpoint]
        return json(route, null)
      }
      if (fn === 'complete_task') {
        // Mirrors 0027: done today already (here: by someone else, on a phone
        // this screen has not heard from) is refused, not credited twice.
        const target = db.tasks.find((t) => t.id === body.p_task)
        const localToday = new Intl.DateTimeFormat('en-CA', { timeZone: db.profile.timezone }).format(new Date())
        if (target && target.last_completed_date === body.p_today && body.p_today === localToday) {
          return json(route, { code: 'P0002', message: 'already_completed' }, 400)
        }
        const event = applyCompleteTask(
          db,
          body.p_task as string,
          body.p_today as string,
          (body.p_completed_by as string[] | null) ?? null,
          (body.p_completed_at as string | null) ?? null,
        )
        if (!event) return json(route, { message: 'no_such_task' }, 404)
        return json(route, wantsSingle ? event : [event])
      }
      if (fn === 'complete_task_queued') {
        // Mirrors 0029: done on that day or since is left alone.
        if (db.taskCompletions.some((c) => c.task_id === body.p_task && c.completed_on >= (body.p_today as string))) {
          return json(route, { code: 'P0002', message: 'already_completed' }, 400)
        }
        const event = applyCompleteTask(
          db,
          body.p_task as string,
          body.p_today as string,
          body.p_completed_by as string[],
          body.p_completed_at as string,
        )
        if (!event) return json(route, { code: 'P0002', message: 'no_such_task' }, 400)
        return json(route, wantsSingle ? event : [event])
      }
      if (fn === 'undo_last_completion') {
        const task = applyUndoLastCompletion(db, body.p_task as string)
        if (!task) return json(route, { message: 'nothing_to_undo' }, 404)
        return json(route, wantsSingle ? task : [task])
      }
      if (fn === 'skip_task') {
        const event = applySkipTask(db, body.p_task as string, body.p_today as string)
        if (!event) return json(route, { message: 'not_recurring' }, 404)
        return json(route, wantsSingle ? event : [event])
      }
      if (fn === 'reschedule_occurrence') {
        // Mirrors 0023: open, not time-limited, never into the past; only
        // due_date changes.
        const task = db.tasks.find((t) => t.id === body.p_task)
        if (!task || task.is_done || task.task_type === 'time_limited') return json(route, { message: 'not_movable' }, 400)
        if ((body.p_due as string) < (body.p_today as string)) return json(route, { message: 'past_date' }, 400)
        task.due_date = body.p_due as string
        db.reschedules = [...(db.reschedules ?? []), { taskId: task.id, dueDate: task.due_date }]
        return json(route, wantsSingle ? task : [task])
      }
      if (fn === 'undo_last_skip') {
        const task = applyUndoLastSkip(db, body.p_task as string)
        if (!task) return json(route, { message: 'nothing_to_undo' }, 404)
        return json(route, wantsSingle ? task : [task])
      }
      if (fn === 'shared_balance') {
        return json(route, sharedBalance(db))
      }
      if (fn === 'request_shared_redemption') {
        // Mirrors request_shared_redemption(): everyone's spendable points
        // together, less pending shared requests, have to cover the cost.
        const reward = db.rewards.find((r) => r.id === body.p_reward)
        if (!reward) return json(route, { message: 'no_such_reward' }, 404)
        if (reward.kind !== 'shared') return json(route, { message: 'not_shared' }, 400)
        const balance = sharedBalance(db)
        const pool = balance.members.reduce((sum, row) => sum + row.points, 0)
        if (pool - balance.held < reward.cost) return json(route, { message: 'insufficient_points' }, 400)
        const redemption: FakeRedemption = {
          id: `redemption-${db.redemptions.length + 1}`,
          space_id: reward.space_id,
          reward_id: reward.id,
          reward_title: reward.title,
          cost: reward.cost,
          requested_by: FAKE_USER_ID,
          approved_by: null,
          status: 'pending',
          requested_at: new Date().toISOString(),
          decided_at: null,
          kind: 'shared',
          week_start: null,
          shares: null,
        }
        db.redemptions.push(redemption)
        return json(route, wantsSingle ? redemption : [redemption])
      }
      if (fn === 'request_redemption') {
        const reward = db.rewards.find((r) => r.id === body.p_reward)
        if (!reward) return json(route, { message: 'no_such_reward' }, 404)
        if (reward.kind === 'shared') return json(route, { message: 'shared_reward' }, 400)
        // Mirrors request_redemption(): what is left after this person's own
        // pending requests has to cover the cost.
        const reserved = db.redemptions
          .filter((r) => r.requested_by === FAKE_USER_ID && r.status === 'pending' && (r.kind ?? 'personal') === 'personal')
          .reduce((sum, r) => sum + r.cost, 0)
        if (db.profile.spendable_points - reserved < reward.cost) {
          return json(route, { message: 'insufficient_points' }, 400)
        }
        const redemption: FakeRedemption = {
          id: `redemption-${db.redemptions.length + 1}`,
          space_id: reward.space_id,
          reward_id: reward.id,
          reward_title: reward.title,
          cost: reward.cost,
          requested_by: FAKE_USER_ID,
          approved_by: null,
          status: 'pending',
          requested_at: new Date().toISOString(),
          decided_at: null,
        }
        db.redemptions.push(redemption)
        return json(route, wantsSingle ? redemption : [redemption])
      }
      if (fn === 'approve_redemption' || fn === 'reject_redemption') {
        const redemption = db.redemptions.find((r) => r.id === body.p_redemption)
        if (!redemption) return json(route, { message: 'no_such_redemption' }, 404)
        if (redemption.status !== 'pending') return json(route, { message: 'not_pending' }, 409)
        if (redemption.requested_by === FAKE_USER_ID) {
          return json(route, { message: fn === 'approve_redemption' ? 'cannot_approve_own_request' : 'cannot_reject_own_request' }, 403)
        }
        if (fn === 'approve_redemption' && redemption.kind === 'shared') {
          // Mirrors approve_redemption(): in proportion to what each can
          // spend; leftover points one at a time to whoever has room.
          const rows = sharedBalance(db).members
            .filter((row) => row.points > 0)
            .sort((a, b) => b.points - a.points || (a.user_id < b.user_id ? -1 : 1))
          const total = rows.reduce((sum, row) => sum + row.points, 0)
          if (total < redemption.cost) return json(route, { message: 'insufficient_points' }, 400)
          const parts = rows.map((row) => Math.floor((redemption.cost * row.points) / total))
          let left = redemption.cost - parts.reduce((sum, part) => sum + part, 0)
          for (let k = 0; left > 0; k = (k + 1) % rows.length) {
            if (parts[k] < rows[k].points) { parts[k] += 1; left -= 1 }
          }
          const people = [db.profile, ...db.otherPeople]
          const shares: Record<string, number> = {}
          rows.forEach((row, k) => {
            if (parts[k] > 0) {
              shares[row.user_id] = parts[k]
              people.find((p) => p.id === row.user_id)!.spendable_points -= parts[k]
            }
          })
          redemption.shares = shares
          redemption.status = 'approved'
          redemption.approved_by = FAKE_USER_ID
        } else if (fn === 'approve_redemption') {
          const requester = db.otherPeople.find((p) => p.id === redemption.requested_by)
          if (!requester || requester.spendable_points < redemption.cost) {
            return json(route, { message: 'insufficient_points' }, 400)
          }
          requester.spendable_points -= redemption.cost
          redemption.status = 'approved'
          redemption.approved_by = FAKE_USER_ID
        } else {
          redemption.status = 'rejected'
        }
        redemption.decided_at = new Date().toISOString()
        return json(route, wantsSingle ? redemption : [redemption])
      }
      if (fn === 'cancel_redemption') {
        const redemption = db.redemptions.find((r) => r.id === body.p_redemption)
        if (!redemption) return json(route, { message: 'no_such_redemption' }, 404)
        if (redemption.requested_by !== FAKE_USER_ID) return json(route, { message: 'not_your_request' }, 403)
        if (redemption.status !== 'pending') return json(route, { message: 'not_pending' }, 409)
        redemption.status = 'cancelled'
        redemption.decided_at = new Date().toISOString()
        return json(route, wantsSingle ? redemption : [redemption])
      }
      if (fn === 'join_space_by_code') {
        // Mirrors 0031: ten wrong codes, then every code is refused; a wrong
        // one is an empty row, which PostgREST sends as nulls.
        if ((db.wrongCodes ?? 0) >= 10) return json(route, { code: 'P0001', message: 'too_many_guesses' }, 400)
        const found = db.otherSpaces?.find((s) => s.invite_code === body.p_code)
        if (!found) {
          db.wrongCodes = (db.wrongCodes ?? 0) + 1
          return json(route, { id: null, name: null, invite_code: null, created_by: null, created_at: null })
        }
        db.spaces.push(found)
        return json(route, found)
      }
      if (fn === 'regenerate_invite_code') {
        const space = db.spaces.find((s) => s.id === body.p_space)
        if (!space) return json(route, { message: 'no_such_space' }, 404)
        space.invite_code = 'NEWC6789'
        return json(route, wantsSingle ? space : [space])
      }
      if (fn === 'start_pause') {
        const spaceId = body.p_space as string
        const whole = Boolean(body.p_whole_space)
        if (whole && (db.selfRole ?? 'owner') !== 'owner') return json(route, { message: 'not_owner' }, 403)
        const userId = whole ? null : FAKE_USER_ID
        if (db.pauses.some((p) => p.space_id === spaceId && p.user_id === userId && p.ended_on === null)) {
          return json(route, { message: 'already_paused' }, 400)
        }
        const pause: FakePause = {
          id: `pause-${db.pauses.length + 1}`,
          space_id: spaceId,
          user_id: userId,
          started_on: mockToday(),
          ended_on: null,
        }
        db.pauses.push(pause)
        return json(route, wantsSingle ? pause : [pause])
      }
      if (fn === 'end_pause') {
        const pause = db.pauses.find((p) => p.id === body.p_pause)
        if (!pause) return json(route, { message: 'no_such_pause' }, 404)
        if (pause.user_id === null && (db.selfRole ?? 'owner') !== 'owner') return json(route, { message: 'not_owner' }, 403)
        if (pause.user_id !== null && pause.user_id !== FAKE_USER_ID) return json(route, { message: 'not_your_pause' }, 403)
        const today = mockToday()
        if (pause.ended_on === null) {
          for (const task of db.tasks) {
            if (task.space_id !== pause.space_id || task.is_done || task.task_type === 'time_limited') continue
            if (task.due_date >= today) continue
            if (pause.user_id !== null && task.assigned_to !== pause.user_id) continue
            let next = today
            if (task.recurrence_mode === 'weekly_days' && task.weekly_days?.length) {
              for (let offset = 0; offset < 7; offset++) {
                const candidate = addDaysIso(today, offset)
                const [y, m, d] = candidate.split('-').map(Number)
                if (task.weekly_days.includes(new Date(Date.UTC(y, m - 1, d)).getUTCDay())) {
                  next = candidate
                  break
                }
              }
            }
            task.due_date = next
          }
          pause.ended_on = today
        }
        return json(route, wantsSingle ? pause : [pause])
      }
      if (fn === 'leave_space') {
        const spaceId = body.p_space as string
        db.spaces = db.spaces.filter((s) => s.id !== spaceId)
        return json(route, null)
      }
      if (fn === 'mark_plant_watered') {
        // mark_plant_watered() - see 0019_plants.sql: logs the watering with
        // what an undo restores, then restarts the period from today.
        const plant = (db.plants ?? []).find((p) => p.id === body.p_plant)
        if (!plant) return json(route, { message: 'no_such_plant' }, 400)
        const today = body.p_today as string
        const row: FakePlantWatering = {
          id: `pw-${(db.plantWaterings ?? []).length + 1}-${Date.now()}`,
          plant_id: plant.id,
          user_id: db.profile.id,
          watered_on: today,
          created_at: new Date().toISOString(),
          prev_next_due_date: plant.next_due_date,
          prev_last_watered_date: plant.last_watered_date,
          prev_last_watered_by: plant.last_watered_by,
        }
        db.plantWaterings = [...(db.plantWaterings ?? []), row]
        plant.next_due_date = addDaysIso(today, plant.period_days)
        plant.last_watered_date = today
        plant.last_watered_by = db.profile.id
        return json(route, wantsSingle ? { ...row, space_id: plant.space_id } : [{ ...row, space_id: plant.space_id }])
      }

      if (fn === 'undo_last_plant_watering') {
        // undo_last_plant_watering(): only whoever watered it may undo it.
        const plant = (db.plants ?? []).find((p) => p.id === body.p_plant)
        const rows = (db.plantWaterings ?? []).filter((w) => w.plant_id === body.p_plant)
        if (!plant || rows.length === 0) return json(route, { message: 'nothing_to_undo' }, 400)
        const last = rows.reduce((a, b) => (a.created_at >= b.created_at ? a : b))
        if (last.user_id !== db.profile.id) return json(route, { message: 'not_your_watering' }, 400)
        db.plantWaterings = (db.plantWaterings ?? []).filter((w) => w !== last)
        plant.next_due_date = last.prev_next_due_date ?? plant.next_due_date
        plant.last_watered_date = last.prev_last_watered_date ?? null
        plant.last_watered_by = last.prev_last_watered_by ?? null
        return json(route, wantsSingle ? plant : [plant])
      }

      if (fn === 'mark_plant_still_moist') {
        // mark_plant_still_moist() - see 0025_plant_checks.sql: one more day
        // from today, for a plant due or late, with no watering logged.
        const plant = (db.plants ?? []).find((p) => p.id === body.p_plant)
        if (!plant) return json(route, { message: 'no_such_plant' }, 400)
        const today = body.p_today as string
        if (plant.next_due_date > today) return json(route, { message: 'not_due' }, 400)
        db.plantChecks = [
          ...(db.plantChecks ?? []),
          {
            id: `pc-${(db.plantChecks ?? []).length + 1}`,
            plant_id: plant.id,
            user_id: db.profile.id,
            checked_on: today,
            prev_next_due_date: plant.next_due_date,
            created_at: new Date().toISOString(),
          },
        ]
        plant.next_due_date = addDaysIso(today, 1)
        return json(route, wantsSingle ? plant : [plant])
      }

      if (fn === 'undo_plant_check') {
        const plant = (db.plants ?? []).find((p) => p.id === body.p_plant)
        const rows = (db.plantChecks ?? []).filter((c) => c.plant_id === body.p_plant)
        if (!plant || rows.length === 0) return json(route, { message: 'nothing_to_undo' }, 400)
        const last = rows[rows.length - 1]
        db.plantChecks = (db.plantChecks ?? []).filter((c) => c !== last)
        plant.next_due_date = last.prev_next_due_date
        return json(route, wantsSingle ? plant : [plant])
      }

      return json(route, { message: `unmocked rpc: ${fn}` }, 404)
    }

    const table = url.pathname.split('/').pop() ?? ''

    if (table === 'profiles' && method === 'GET') {
      const idFilter = eqValue(url, 'id')
      const select = url.searchParams.get('select') ?? ''
      if (idFilter && idFilter !== db.profile.id) return json(route, null, 406)
      if (select === '*' || idFilter) return json(route, wantsSingle ? db.profile : [db.profile])
      // fetchPeople: a narrower column set, always an array.
      const { id, display_name, avatar_url, email, lifetime_points, spendable_points } = db.profile
      return json(route, [{ id, display_name, avatar_url, email, lifetime_points, spendable_points }, ...db.otherPeople])
    }

    if (table === 'profiles' && method === 'PATCH') {
      const idFilter = eqValue(url, 'id')
      if (idFilter !== db.profile.id) return json(route, { message: 'not your profile' }, 403)
      Object.assign(db.profile, request.postDataJSON() as Record<string, unknown>)
      return json(route, wantsSingle ? db.profile : [db.profile])
    }

    if (table === 'spaces' && method === 'GET') return json(route, db.spaces)

    if (table === 'spaces' && method === 'DELETE') {
      const id = eqValue(url, 'id')
      db.spaces = db.spaces.filter((s) => s.id !== id)
      return json(route, [])
    }

    if (table === 'space_members' && method === 'GET') {
      // fetchMembers() joins the profile inline, which is what the assignee
      // dropdown in TaskForm reads its options from - and that dropdown only
      // renders once there is someone else to assign to, so this has to
      // include the signed-in user as a member row too, not just otherPeople.
      const rows = [
        {
          space_id: FAKE_SPACE_ID,
          user_id: db.profile.id,
          role: db.selfRole ?? 'owner',
          joined_at: new Date().toISOString(),
          profile: { id: db.profile.id, display_name: db.profile.display_name, avatar_url: db.profile.avatar_url, email: db.profile.email },
        },
        ...db.otherPeople.map((person) => ({
          space_id: FAKE_SPACE_ID,
          user_id: person.id,
          role: 'member',
          joined_at: new Date().toISOString(),
          profile: { id: person.id, display_name: person.display_name, avatar_url: person.avatar_url, email: person.email },
        })),
      ]
      return json(route, rows)
    }

    if (table === 'space_members' && method === 'DELETE') {
      const userId = eqValue(url, 'user_id')
      db.otherPeople = db.otherPeople.filter((person) => person.id !== userId)
      // Mirrors the space_members_unassign_on_leave trigger.
      for (const task of db.tasks) if (task.assigned_to === userId) task.assigned_to = null
      return json(route, [])
    }

    if (table === 'tasks' && method === 'GET') return json(route, db.tasks)

    if (table === 'tasks' && method === 'POST') {
      const body = request.postDataJSON() as Record<string, unknown>
      const newTask: FakeTask = {
        id: `task-${db.tasks.length + 1}`,
        occurrences_completed: 0,
        last_completed_date: null,
        last_completed_at: null,
        last_completed_by: null,
        last_completed_actor: null,
        last_skipped_date: null,
        last_skipped_by: null,
        is_done: false,
        created_at: new Date().toISOString(),
        ...body,
      } as FakeTask
      db.tasks.push(newTask)
      return json(route, wantsSingle ? newTask : [newTask], 201)
    }

    if (table === 'tasks' && method === 'PATCH') {
      const taskId = eqValue(url, 'id')
      const task = db.tasks.find((t) => t.id === taskId)
      if (!task) return json(route, { message: 'no_such_task' }, 404)
      Object.assign(task, request.postDataJSON() as Record<string, unknown>)
      return json(route, wantsSingle ? task : [task])
    }

    if (table === 'tasks' && method === 'DELETE') {
      const taskId = eqValue(url, 'id')
      db.tasks = db.tasks.filter((t) => t.id !== taskId)
      return json(route, [])
    }

    if (table === 'task_snoozes') {
      if (method === 'GET') {
        const rows = [...db.snoozes.entries()].map(([task_id, snoozed_until]) => ({ task_id, snoozed_until }))
        return json(route, rows)
      }
      if (method === 'POST') {
        const body = request.postDataJSON() as { task_id: string; snoozed_until: string } | { task_id: string; snoozed_until: string }[]
        const rows = Array.isArray(body) ? body : [body]
        for (const row of rows) db.snoozes.set(row.task_id, row.snoozed_until)
        return json(route, [], 201)
      }
      if (method === 'DELETE') {
        const taskId = eqValue(url, 'task_id')
        if (taskId) db.snoozes.delete(taskId)
        return json(route, [])
      }
    }

    if (table === 'task_reminder_overrides') {
      if (method === 'GET') {
        const rows = [...db.reminderOverrides.entries()].map(([task_id, { hour, minute }]) => ({
          task_id,
          reminder_hour: hour,
          reminder_minute: minute,
        }))
        return json(route, rows)
      }
      if (method === 'POST') {
        const body = request.postDataJSON() as { task_id: string; reminder_hour: number; reminder_minute: number }
        db.reminderOverrides.set(body.task_id, { hour: body.reminder_hour, minute: body.reminder_minute })
        return json(route, [], 201)
      }
      if (method === 'DELETE') {
        const taskId = eqValue(url, 'task_id')
        if (taskId) db.reminderOverrides.delete(taskId)
        return json(route, [])
      }
    }

    if (table === 'task_completions' && method === 'GET' && url.searchParams.has('logged_at')) {
      // fetchCompletionsMarkedSince(): ?logged_at=gte.<iso>
      const since = (url.searchParams.get('logged_at') ?? '').replace(/^gte\./, '')
      const rows = db.taskCompletions
        .map((row) => ({ task_id: row.task_id, logged_at: row.logged_at ?? row.created_at }))
        .filter((row) => row.logged_at >= since)
      return json(route, rows)
    }

    if (table === 'task_completions' && method === 'GET') {
      const taskId = eqValue(url, 'task_id')
      const spaceId = eqValue(url, 'space_id')
      if (spaceId) {
        // fetchStatsCompletions() - every completion in the space, each with
        // its task's title embedded, for the Stats screen to aggregate.
        const rows = db.taskCompletions
          .filter((row) => db.tasks.find((t) => t.id === row.task_id)?.space_id === spaceId)
          .map((row) => {
            const task = db.tasks.find((t) => t.id === row.task_id)
            return {
              task_id: row.task_id,
              user_id: row.user_id,
              points_awarded: row.points_awarded,
              completed_on: row.completed_on,
              created_at: row.created_at,
              logged_at: row.logged_at ?? row.created_at,
              completion_group: row.completion_group,
              // Defaults to completed_on itself (always "on time") when a
              // test fixture does not care about the on-time/late stats.
              prev_due_date: row.prev_due_date ?? row.completed_on,
              task: task
                ? {
                    title: task.title,
                    task_type: task.task_type,
                    recurrence_mode: task.recurrence_mode,
                    interval_days: task.interval_days,
                    weekly_days: task.weekly_days,
                  }
                : null,
            }
          })
          .sort((a, b) => b.completed_on.localeCompare(a.completed_on))
        return json(route, rows)
      }
      const rows = db.taskCompletions
        .filter((row) => row.task_id === taskId)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
      return json(route, rows)
    }

    if (table === 'task_skips' && method === 'GET') {
      const taskId = eqValue(url, 'task_id')
      const spaceId = eqValue(url, 'space_id')
      const rows = db.taskSkips
        .filter((row) => (spaceId ? row.space_id === spaceId : row.task_id === taskId))
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
      return json(route, rows)
    }

    if (table === 'rewards' && method === 'GET') return json(route, db.rewards)

    if (table === 'rewards' && method === 'POST') {
      const body = route.request().postDataJSON() as Omit<FakeReward, 'id' | 'created_at'>
      const reward: FakeReward = { kind: 'personal', ...body, id: `reward-${db.rewards.length + 1}`, created_at: new Date().toISOString() }
      db.rewards.push(reward)
      return json(route, wantsSingle ? reward : [reward])
    }

    if (table === 'rewards' && method === 'PATCH') {
      const reward = db.rewards.find((r) => r.id === eqValue(url, 'id'))
      if (!reward) return json(route, [], 200)
      Object.assign(reward, route.request().postDataJSON())
      return json(route, wantsSingle ? reward : [reward])
    }

    if (table === 'rewards' && method === 'DELETE') {
      const rewardId = eqValue(url, 'id')
      db.rewards = db.rewards.filter((r) => r.id !== rewardId)
      return json(route, [])
    }

    if (table === 'reward_redemptions' && method === 'GET') return json(route, db.redemptions)

    if (table === 'plants') {
      db.plants = db.plants ?? []
      if (method === 'GET') return json(route, db.plants)
      if (method === 'POST') {
        const body = request.postDataJSON() as Partial<FakePlant>
        const plant: FakePlant = {
          id: `plant-${db.plants.length + 1}-${Date.now()}`,
          last_watered_date: null,
          last_watered_by: null,
          notes: null,
          created_at: new Date().toISOString(),
          ...body,
        } as FakePlant
        db.plants.push(plant)
        return json(route, wantsSingle ? plant : [plant], 201)
      }
      if (method === 'PATCH') {
        const plant = db.plants.find((p) => p.id === eqValue(url, 'id'))
        if (!plant) return json(route, { message: 'no_such_plant' }, 404)
        Object.assign(plant, request.postDataJSON() as Record<string, unknown>)
        return json(route, wantsSingle ? plant : [plant])
      }
      if (method === 'DELETE') {
        const id = eqValue(url, 'id')
        db.plants = db.plants.filter((p) => p.id !== id)
        db.plantWaterings = (db.plantWaterings ?? []).filter((w) => w.plant_id !== id)
        db.plantSnoozes?.delete(id ?? '')
        return json(route, [])
      }
    }

    if (table === 'plant_snoozes') {
      db.plantSnoozes = db.plantSnoozes ?? new Map()
      if (method === 'GET') {
        const rows = [...db.plantSnoozes.entries()].map(([plant_id, snoozed_until]) => ({ plant_id, snoozed_until }))
        return json(route, rows)
      }
      if (method === 'POST') {
        const body = request.postDataJSON() as { plant_id: string; snoozed_until: string } | { plant_id: string; snoozed_until: string }[]
        for (const row of Array.isArray(body) ? body : [body]) db.plantSnoozes.set(row.plant_id, row.snoozed_until)
        return json(route, [], 201)
      }
      if (method === 'DELETE') {
        const plantId = eqValue(url, 'plant_id')
        if (plantId) db.plantSnoozes.delete(plantId)
        return json(route, [])
      }
    }

    if (table === 'plant_checks' && method === 'GET') {
      const spaceId = eqValue(url, 'space_id')
      const rows = (db.plantChecks ?? [])
        .filter((row) => (db.plants ?? []).find((p) => p.id === row.plant_id)?.space_id === spaceId)
        .map(({ plant_id, checked_on, prev_next_due_date }) => ({ plant_id, checked_on, prev_next_due_date }))
        .reverse()
      return json(route, rows)
    }

    if (table === 'plant_waterings' && method === 'GET') {
      const all = db.plantWaterings ?? []
      const spaceId = eqValue(url, 'space_id')
      if (spaceId) {
        // fetchSpaceWaterings(): every watering of the home's plants.
        const rows = all
          .filter((row) => (db.plants ?? []).find((p) => p.id === row.plant_id)?.space_id === spaceId)
          .map((row) => ({ plant_id: row.plant_id, watered_on: row.watered_on, prev_next_due_date: row.prev_next_due_date ?? row.watered_on }))
          .sort((a, b) => b.watered_on.localeCompare(a.watered_on))
        return json(route, rows)
      }
      const plantId = eqValue(url, 'plant_id')
      const rows = all
        .filter((row) => row.plant_id === plantId)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map((row) => ({ ...row, prev_next_due_date: row.prev_next_due_date ?? row.watered_on }))
      return json(route, rows)
    }

    if (table === 'push_subscriptions') {
      const endpoint = eqValue(url, 'endpoint')
      const known = db.pushEndpoints ?? []
      if (method === 'DELETE') {
        db.pushEndpoints = known.filter((item) => item !== endpoint)
        return json(route, [])
      }
      return json(route, known.filter((item) => item === endpoint).map((item) => ({ id: item })))
    }

    if (table === 'pauses' && method === 'GET') return json(route, db.pauses)

    return json(route, { message: `unmocked request: ${method} ${url.pathname}${url.search}` }, 404)
  })

  await page.route('**/functions/v1/**', async (route) => {
    const fn = new URL(route.request().url()).pathname.split('/functions/v1/').pop()
    if (fn === 'send-assignment') {
      const body = route.request().postDataJSON() as { taskId: string }
      db.assignmentNotifications.push({ taskId: body.taskId })
      return json(route, { ok: true, delivered: 1, devices: 1 })
    }
    if (fn === 'send-redemption') {
      const body = route.request().postDataJSON() as { redemptionId: string }
      db.redemptionNotifications.push({ redemptionId: body.redemptionId })
      return json(route, { ok: true, delivered: 1, devices: 1 })
    }
    return json(route, { message: `unmocked function: ${fn}` }, 404)
  })

  // Realtime is best-effort in the app (a task list that just does not
  // live-update if the socket cannot connect), and the fake host this suite
  // points at cannot resolve at all - do not let that surface as a console
  // error that makes a failing assertion harder to read.
  await page.routeWebSocket('**/realtime/v1/**', () => {})
}

function base64Url(value: object): string {
  return Buffer.from(JSON.stringify(value))
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

/** A JWT-shaped (never verified anywhere in this mock) access token. */
function fakeAccessToken(userId: string): string {
  const now = Math.floor(Date.now() / 1000)
  const header = base64Url({ alg: 'HS256', typ: 'JWT' })
  const payload = base64Url({ sub: userId, role: 'authenticated', exp: now + 3600 })
  return `${header}.${payload}.fake-signature`
}

function fakeSession(userId: string, expiresIn = 3600) {
  return {
    access_token: fakeAccessToken(userId),
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + expiresIn,
    refresh_token: 'fake-refresh-token',
    user: {
      id: userId,
      aud: 'authenticated',
      role: 'authenticated',
      email: 'test@example.com',
      app_metadata: {},
      user_metadata: {},
      created_at: new Date().toISOString(),
    },
  }
}

/**
 * Seeds the localStorage key supabase-js reads on `getSession()`, so the app
 * starts already signed in - no OAuth flow to fake. A negative `expiresIn`
 * is a sign-in whose hourly token has run out.
 */
export async function seedSession(page: Page, userId: string = FAKE_USER_ID, expiresIn?: number): Promise<void> {
  // The default storage key is `sb-${hostname.split('.')[0]}-auth-token`,
  // matching the fake project host this suite configures Vite to use.
  await page.addInitScript(
    ({ key, value }) => window.localStorage.setItem(key, value),
    { key: 'sb-fake-project-auth-token', value: JSON.stringify(fakeSession(userId, expiresIn)) },
  )
}
