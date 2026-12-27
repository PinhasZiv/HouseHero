import { useEffect, useState } from 'react'
import * as api from '../lib/api'
import {
  currentPushState,
  enablePush,
  isInstalled,
  sendTestNotification,
  signOut,
  turnOffPush,
  type PushState,
} from '../lib/push'
import { LANGUAGE_NAMES, LANGUAGES, useI18n, type Language } from '../lib/i18n'
import { chooseTheme, readThemeChoice, THEME_CHOICES } from '../lib/theme'
import { useApp } from '../state/AppState'
import { useToast } from './Toast'

/** Which setting a sub-screen of More shows. */
export type SettingsPart = 'notifications' | 'language' | 'appearance' | 'account'

export function SettingsScreen({ part }: { part: SettingsPart }) {
  const { profile, session, setProfile, pushState: checkedPushState, setPushState } = useApp()
  const pushState = checkedPushState ?? 'prompt'
  const { t, language, setLanguage } = useI18n()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [theme, setTheme] = useState(readThemeChoice)

  useEffect(() => {
    // Only until the app's own check is back, which can wait on a slow network.
    void currentPushState().then((state) => setPushState((checked) => checked ?? state))
  }, [setPushState])

  if (!profile || !session) return null

  async function toggleReminders(enabled: boolean) {
    setBusy(true)
    try {
      if (enabled) {
        const next = await enablePush()
        setPushState(next)
        if (next === 'subscribed') toast.show(t.settings.enabled)
        if (next === 'denied') toast.show(t.settings.blockedToast, { tone: 'error' })
      } else {
        await turnOffPush()
        setPushState('prompt')
        toast.show(t.settings.disabled)
      }
    } catch (cause) {
      toast.showError(cause)
    } finally {
      setBusy(false)
    }
  }

  /**
   * The choice is stored on the profile as well as on the device, for two
   * reasons: it follows you to a new phone, and the reminder job needs it -
   * that notification is composed on the server, potentially hours after you
   * last had the app open.
   */
  async function chooseLanguage(next: Language) {
    setLanguage(next)
    try {
      const updated = await api.updateProfile(session!.user.id, { language: next })
      setProfile(updated)
    } catch (cause) {
      // The screen has already switched; only the sync failed.
      toast.showError(cause)
    }
  }

  return (
    <>
      {part === 'language' && (
        <section className="card">
          <h3>{t.settings.language}</h3>
          <p className="muted">{t.settings.languageBody}</p>
          <div className="segmented" role="group" aria-label={t.settings.language}>
            {LANGUAGES.map((option) => (
              <button
                key={option}
                type="button"
                lang={option}
                className={option === language ? 'segment segment-active' : 'segment'}
                aria-pressed={option === language}
                onClick={() => chooseLanguage(option)}
              >
                {LANGUAGE_NAMES[option]}
              </button>
            ))}
          </div>
        </section>
      )}

      {part === 'appearance' && (
        <section className="card">
          <h3>{t.settings.appearance}</h3>
          <p className="muted">{t.settings.appearanceBody}</p>
          <div className="segmented" role="group" aria-label={t.settings.appearance}>
            {THEME_CHOICES.map((option) => (
              <button
                key={option}
                type="button"
                className={option === theme ? 'segment segment-active' : 'segment'}
                aria-pressed={option === theme}
                onClick={() => {
                  setTheme(option)
                  chooseTheme(option)
                }}
              >
                {t.settings.themes[option]}
              </button>
            ))}
          </div>
        </section>
      )}

      {part === 'notifications' && (
        <section className="card">
          <h3>{t.settings.notifications}</h3>
          <PushStatus state={pushState} />

          {pushState === 'subscribed' ? (
            <>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={busy}
                onClick={async () => {
                  const result = await sendTestNotification()
                  toast.show(result.message, { tone: result.ok ? 'info' : 'error' })
                }}
              >
                {t.settings.sendTest}
              </button>
              <button
                type="button"
                className="btn btn-danger-text"
                disabled={busy}
                onClick={() => toggleReminders(false)}
              >
                {t.settings.turnOff}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || pushState === 'unsupported' || pushState === 'unconfigured'}
              onClick={() => toggleReminders(true)}
            >
              {busy ? t.common.working : t.settings.turnOn}
            </button>
          )}

          {!isInstalled() && <p className="muted small">{t.settings.installHint}</p>}
          <p className="muted small">{t.settings.timezone(profile.timezone)}</p>
        </section>
      )}

      {part === 'account' && (
        <section className="card">
          <h3>{t.settings.account}</h3>
          <p className="muted">{profile.email}</p>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => void signOut()}
          >
            {t.settings.signOut}
          </button>
        </section>
      )}
    </>
  )
}

/** Says which of the several ways notifications can be off is the one here. */
function PushStatus({ state }: { state: PushState }) {
  const { t } = useI18n()
  const tone = state === 'subscribed' ? 'ok' : state === 'prompt' ? 'neutral' : 'warn'
  return <p className={`status status-${tone}`}>{t.settings.pushState[state]}</p>
}
