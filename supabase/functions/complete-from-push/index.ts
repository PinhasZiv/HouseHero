// The "Done" button on a reminder about one task.
//
// Called by the service worker, which has no session - so it is deployed with
// --no-verify-jwt and the signed one-time token in the body is the whole
// authentication (see _shared/pushAction.ts). The token names the person the
// reminder went to, the task and the due date it was about; the database
// function then marks it done as that person through complete_task, unless
// the task was done, skipped or moved since. A token works once.
//
// Answers: 200 with the confirmation to show; 401 for a forged or expired
// token; 409 for one already used. Nothing changes on any error.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'
import { loadConfig } from '../_shared/config.ts'
import { composeDoneFromPush, isLanguage, type Language } from '../_shared/messages.ts'
import { verifyActionToken } from '../_shared/pushAction.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
}

const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
  auth: { persistSession: false },
})

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const config = await loadConfig(admin)
  if (!config) return json({ error: 'not_configured' }, 500)

  let token: unknown = null
  try {
    token = ((await request.json()) as { token?: unknown }).token
  } catch {
    // An unreadable body is just an invalid token.
  }
  const verified = await verifyActionToken(config.cronSecret, token)
  if (!verified.ok) return json({ error: verified.reason }, 401)
  const { u: userId, t: taskId, d: dueDate, j: jti } = verified.claims

  const { data: profile } = await admin.from('profiles').select('language').eq('id', userId).maybeSingle()
  const stored: unknown = profile?.language
  const language: Language = isLanguage(stored) ? stored : 'he'

  const { data, error } = await admin.rpc('complete_task_from_push', {
    p_jti: jti,
    p_user: userId,
    p_task: taskId,
    p_due: dueDate,
  })

  if (error) {
    if (error.code === '23505') return json({ error: 'used' }, 409)
    // The task was deleted since the reminder: nothing to mark.
    if (error.code === '23503') return json({ status: 'already_handled', ...composeDoneFromPush({ status: 'already_handled' }, language) })
    console.error('complete_task_from_push failed', error.code, error.message)
    return json({ status: 'failed', ...composeDoneFromPush({ status: 'failed' }, language) }, 500)
  }

  const outcome = data as { status: 'done'; title: string; points: number } | { status: 'already_handled' }
  return json({ status: outcome.status, ...composeDoneFromPush(outcome, language) })
})
