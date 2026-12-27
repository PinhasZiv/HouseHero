import { useState } from 'react'
import { useI18n } from '../lib/i18n'
import { enablePush, expectsReminders, readPushChoice, shouldWarnRemindersOff, turnOffPush } from '../lib/push'
import { useApp } from '../state/AppState'
import { useToast } from './Toast'

/**
 * Says on Today that no reminder will reach this device, and turns them back
 * on in one tap. Reminders can stop with nobody touching them (a phone resets
 * the permission, the browser drops the subscription), and silence is the one
 * failure nobody notices. A blocked permission can only be undone in the
 * phone's own settings, so there it says that instead of offering a button.
 */
export function ReminderWarning() {
  const { pushState, setPushState } = useApp()
  const { t } = useI18n()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [declined, setDeclined] = useState(false)

  if (declined || !shouldWarnRemindersOff(pushState, readPushChoice(), expectsReminders())) return null

  async function turnOn() {
    setBusy(true)
    try {
      const next = await enablePush()
      setPushState(next)
      if (next === 'subscribed') toast.show(t.settings.enabled)
      if (next === 'denied') toast.show(t.settings.blockedToast, { tone: 'error' })
    } catch (cause) {
      toast.showError(cause)
    } finally {
      setBusy(false)
    }
  }

  function notHere() {
    setDeclined(true)
    toast.show(t.today.remindersNotHereToast)
    turnOffPush().catch((cause) => console.error('could not remove the push subscription', cause))
  }

  return (
    <section className="card card-warning reminder-warning" aria-label={t.today.remindersOffTitle}>
      <h2>{t.today.remindersOffTitle}</h2>
      <p>{pushState === 'denied' ? t.today.remindersBlockedBody : t.today.remindersOffBody}</p>
      <div className="reminder-warning-actions">
        {pushState !== 'denied' && (
          <button type="button" className="btn btn-primary btn-small" disabled={busy} onClick={() => void turnOn()}>
            {busy ? t.common.working : t.settings.turnOn}
          </button>
        )}
        <button type="button" className="btn btn-ghost btn-small" disabled={busy} onClick={notHere}>
          {t.today.remindersNotHere}
        </button>
      </div>
    </section>
  )
}
