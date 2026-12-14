// The evening plant reminder - PlantShare's send-reminders, moved into
// HouseHero (stage 3 of the merge plan).
//
// pg_cron calls this every 15 minutes (0020_plant_reminders.sql). What it does
// depends on one switch, public.plant_reminder_control.mode:
//
//   off     nothing at all. Turning it back to off is the rollback.
//   shadow  the trial run, while PlantShare still sends the real reminders.
//           It first refreshes HouseHero's copy of the plant data from
//           PlantShare, then decides who would get a reminder and about how
//           many plants, and writes that down in plant_reminder_shadow -
//           nothing is pushed and nothing of PlantShare's is touched.
//           plant_shadow_report(date) sets those decisions beside what
//           PlantShare actually sent that evening.
//   live    the real thing, after the cutover: one push per person per day,
//           claimed in plant_notification_log, plus the repeat push when a
//           snooze runs out.
//
// It is its own function rather than a part of send-reminders, so moving the
// plant reminder over never redeploys the task and workout reminders.
//
// The decisions themselves are pure functions in _shared/plantReminders.ts
// and _shared/plantSnoozeResend.ts, unit tested there.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'
import { loadConfig } from '../_shared/config.ts'
import { todayIn } from '../_shared/plantDue.ts'
import {
  isPlantReminderMode,
  languageOf,
  planPlantReminders,
  plantReminderPayload,
  type PlantReminderMode,
  type ReminderPlant,
  type ReminderProfile,
} from '../_shared/plantReminders.ts'
import { planPlantSnoozeOutcomes, plantSnoozePayload, type ExpiredPlantSnooze } from '../_shared/plantSnoozeResend.ts'
import { sendPush, type PushTarget } from '../_shared/webpush.ts'

interface Subscription extends PushTarget {
  id: string
  user_id: string
  failure_count: number
}

// How long after someone's chosen time we will still deliver, as PlantShare.
const WINDOW_MINUTES = Number(Deno.env.get('REMINDER_WINDOW_MINUTES') ?? '60')
const admin = createClient(
  Deno.env.get('SUPABASE_URL') ?? '',
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
  { auth: { persistSession: false } },
)

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

/** The same bookkeeping as send-reminders after every push. */
async function pushToSubscriptions(
  subs: Subscription[],
  payload: unknown,
  vapid: Parameters<typeof sendPush>[2],
): Promise<number> {
  let sent = 0
  for (const sub of subs) {
    const result = await sendPush(sub, payload, vapid)
    if (result.ok) {
      sent++
      await admin
        .from('push_subscriptions')
        .update({ last_sent_at: new Date().toISOString(), failure_count: 0 })
        .eq('id', sub.id)
    } else if (result.gone) {
      await admin.from('push_subscriptions').delete().eq('id', sub.id)
    } else {
      console.error('push failed', sub.endpoint.slice(0, 60), result.status, result.detail)
      await admin
        .from('push_subscriptions')
        .update({ failure_count: sub.failure_count + 1 })
        .eq('id', sub.id)
    }
  }
  return sent
}

async function readMode(): Promise<PlantReminderMode | null> {
  const { data, error } = await admin.from('plant_reminder_control').select('mode').maybeSingle()
  if (error) {
    console.error('reading plant_reminder_control failed', error.message)
    return null
  }
  return isPlantReminderMode(data?.mode) ? data.mode : 'off'
}

Deno.serve(async (request) => {
  const config = await loadConfig(admin)
  if (!config) return json({ error: 'not_configured' }, 500)

  // Deployed with --no-verify-jwt (pg_cron has no user session), so the
  // shared secret is what keeps this endpoint closed.
  if (request.headers.get('x-cron-secret') !== config.cronSecret) return json({ error: 'forbidden' }, 403)

  const mode = await readMode()
  if (!mode) return json({ error: 'no_mode' }, 500)
  if (mode === 'off') return json({ ok: true, mode })

  const url = new URL(request.url)
  // `?dry=1` reports what would happen and writes no decision and no push.
  // With it, `?at=<ISO time>` asks about another moment, to check tonight's
  // decision ahead of time.
  const dryRun = url.searchParams.get('dry') === '1'
  const at = dryRun ? url.searchParams.get('at') : null
  const now = at && !Number.isNaN(Date.parse(at)) ? new Date(at) : new Date()
  const shadow = mode === 'shadow'

  if (shadow) {
    // Decide from PlantShare's data as it is right now - the copy made at the
    // trial import is long out of date by the evening.
    const resync = await admin.rpc('plants_resync_from_plantshare')
    if (resync.error) {
      console.error('plants_resync_from_plantshare failed', resync.error.message)
      return json({ error: 'resync_failed', detail: resync.error.message }, 500)
    }
  }

  const [profiles, subscriptions, memberships, plants, spaces] = await Promise.all([
    admin.from('profiles').select('id, timezone, language, plant_reminder_hour, plant_reminder_minute'),
    admin.from('push_subscriptions').select('id, user_id, endpoint, p256dh, auth, failure_count'),
    admin.from('space_members').select('space_id, user_id'),
    admin.from('plants').select('id, space_id, name, period_days, next_due_date, last_watered_date'),
    admin.from('spaces').select('id, name'),
  ])
  const failed = [profiles, subscriptions, memberships, plants, spaces].find((r) => r.error)
  if (failed?.error) {
    console.error('load failed', failed.error)
    return json({ error: failed.error.message }, 500)
  }

  const subsByUser = new Map<string, Subscription[]>()
  for (const sub of (subscriptions.data ?? []) as Subscription[]) {
    subsByUser.set(sub.user_id, [...(subsByUser.get(sub.user_id) ?? []), sub])
  }
  const spacesByUser = new Map<string, string[]>()
  for (const row of (memberships.data ?? []) as { space_id: string; user_id: string }[]) {
    spacesByUser.set(row.user_id, [...(spacesByUser.get(row.user_id) ?? []), row.space_id])
  }
  const plantsBySpace = new Map<string, ReminderPlant[]>()
  const plantsById = new Map<string, ReminderPlant>()
  for (const plant of (plants.data ?? []) as ReminderPlant[]) {
    plantsBySpace.set(plant.space_id, [...(plantsBySpace.get(plant.space_id) ?? []), plant])
    plantsById.set(plant.id, plant)
  }
  const profileRows = (profiles.data ?? []) as ReminderProfile[]
  const profilesById = new Map(profileRows.map((profile) => [profile.id, profile]))

  const decisions = planPlantReminders({
    profiles: profileRows,
    reachable: new Set([...subsByUser.keys()]),
    spacesByUser,
    plantsBySpace,
    spaceNames: new Map(((spaces.data ?? []) as { id: string; name: string }[]).map((s) => [s.id, s.name])),
    now,
    windowMinutes: WINDOW_MINUTES,
  })

  const report: Record<string, unknown>[] = []
  let sent = 0
  let recorded = 0

  for (const decision of decisions) {
    if (dryRun) {
      report.push({
        user: decision.userId,
        localDate: decision.localDate,
        localMinutes: decision.localMinutes,
        kind: decision.kind,
        plants: decision.plants.map((p) => p.name),
        message: decision.message,
      })
      continue
    }

    if (shadow) {
      // The first decision of the evening stands, exactly like PlantShare's
      // claim: a later run inside the window must not overwrite it.
      const { data } = await admin
        .from('plant_reminder_shadow')
        .upsert(
          {
            user_id: decision.userId,
            local_date: decision.localDate,
            kind: decision.kind,
            plant_count: decision.plants.length,
            plant_ids: decision.plants.map((p) => p.id),
            title: decision.message?.title ?? null,
            body: decision.message?.body ?? null,
          },
          { onConflict: 'user_id,local_date', ignoreDuplicates: true },
        )
        .select('user_id')
      recorded += data?.length ?? 0
      continue
    }

    // Live: claim the day; the primary key lets exactly one run win.
    const claim = await admin
      .from('plant_notification_log')
      .insert({
        user_id: decision.userId,
        local_date: decision.localDate,
        kind: decision.kind,
        plant_count: decision.plants.length,
      })
      .select('user_id')
    if (claim.error || !claim.data?.length) continue // already handled today
    const payload = plantReminderPayload(decision)
    if (!payload) continue // nothing due; the log entry stops a re-check
    sent += await pushToSubscriptions(subsByUser.get(decision.userId) ?? [], payload, config.vapid)
  }

  // Snoozes that ran out - independent of each person's evening time.
  const nowIso = now.toISOString()
  const expired = await admin.from('plant_snoozes').select('plant_id, user_id, snoozed_until').lte('snoozed_until', nowIso)
  if (expired.error) {
    console.error('loading expired plant snoozes failed', expired.error.message)
  } else if (expired.data?.length) {
    const rows = expired.data as { plant_id: string; user_id: string; snoozed_until: string }[]
    const outcomes = planPlantSnoozeOutcomes(
      rows.map((row): ExpiredPlantSnooze => ({ plantId: row.plant_id, userId: row.user_id })),
      plantsById,
      (userId) => {
        const profile = profilesById.get(userId)
        return profile ? todayIn(profile.timezone, now) : null
      },
      (userId) => languageOf(profilesById.get(userId)),
    )

    for (const [index, outcome] of outcomes.entries()) {
      if (dryRun) {
        report.push({ snoozeResend: outcome })
        continue
      }

      if (shadow) {
        // A copy of PlantShare's snooze: never delete it, just write down
        // what would have happened to it.
        await admin.from('plant_snooze_shadow').upsert(
          {
            plant_id: outcome.plantId,
            user_id: outcome.userId,
            snoozed_until: rows[index].snoozed_until,
            outcome: outcome.kind,
          },
          { onConflict: 'plant_id,user_id,snoozed_until', ignoreDuplicates: true },
        )
        continue
      }

      // Claim by deleting first, as PlantShare: only the run that removes the
      // row acts on it.
      const claim = await admin
        .from('plant_snoozes')
        .delete()
        .eq('plant_id', outcome.plantId)
        .eq('user_id', outcome.userId)
        .lte('snoozed_until', nowIso)
        .select('plant_id')
      if (!claim.data?.length) continue
      if (outcome.kind === 'stale') continue
      sent += await pushToSubscriptions(
        subsByUser.get(outcome.userId) ?? [],
        plantSnoozePayload(outcome, plantsById.get(outcome.plantId)?.space_id ?? null),
        config.vapid,
      )
    }
  }

  return json({ ok: true, mode, dryRun, sent, recorded, checked: profileRows.length, report })
})
