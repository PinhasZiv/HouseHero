import { useCallback, useEffect, useRef } from 'react'
import * as api from '../lib/api'
import { useI18n } from '../lib/i18n'
import { outbox, sendFailure } from '../lib/outbox'
import { supabase } from '../lib/supabase'
import { useToast } from '../components/Toast'
import { useApp } from './AppState'

const RETRY_MS = 30_000

/**
 * Sends what is waiting in the outbox, oldest first: when something is
 * added, when the connection comes back, when the app is opened or returned
 * to, and every half minute while anything is left. The "online" event alone
 * is not enough - a phone on a WiFi with no internet counts as online.
 *
 * Renders nothing.
 */
export function OutboxSync() {
  const { session, pending, stale, loading, reload } = useApp()
  const { t } = useI18n()
  const toast = useToast()
  const userId = session?.user.id ?? null
  const running = useRef(false)

  const flush = useCallback(async () => {
    if (running.current || !userId) return
    const mine = () => outbox.list().find((op) => op.userId === userId)
    if (!mine()) return outbox.setStalled(false)
    if (!navigator.onLine) return outbox.setStalled(true)
    running.current = true
    let settled = 0
    try {
      // Without a live sign-in the server would refuse everything.
      const { data } = await supabase.auth.getSession()
      if (!data.session) return outbox.setStalled(true)
      for (let op = mine(); op; op = mine()) {
        sending = op.id
        try {
          await api.sendQueued(op)
          outbox.sent(op)
        } catch (cause) {
          const failure = sendFailure(cause)
          if (failure === 'later') return outbox.setStalled(true)
          // Done by someone else meanwhile, or no longer possible: the
          // reload below shows how things really stand.
          outbox.remove(op.id)
          if (failure === 'already') toast.show(t.offline.already(op.title))
          else toast.show(t.offline.rejected(op.title), { tone: 'error' })
        } finally {
          sending = null
        }
        settled++
      }
      outbox.setStalled(false)
    } finally {
      running.current = false
      // Points, turns and whatever else changed meanwhile.
      if (settled > 0) void reload()
    }
  }, [userId, reload, t, toast])

  useEffect(() => {
    if (!loading) void flush()
  }, [pending.length, loading, flush])

  const waiting = pending.length > 0 || stale
  useEffect(() => {
    if (!waiting) return
    const retry = () => {
      void flush()
      if (stale && navigator.onLine) void reload()
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') void flush()
    }
    const timer = window.setInterval(retry, RETRY_MS)
    window.addEventListener('online', flush)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('online', flush)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [waiting, stale, flush, reload])

  return null
}

let sending: string | null = null

/** Takes back a completion that is still waiting. False when there is none,
 *  or it is on its way already and has to be undone on the server. */
export function withdrawCompletion(taskId: string): boolean {
  const op = outbox.list().find((item) => item.taskId === taskId)
  if (!op || op.id === sending) return false
  outbox.remove(op.id)
  return true
}
