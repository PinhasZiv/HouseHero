import { useState } from 'react'
import * as api from '../../lib/api'
import { formatTime } from '../../lib/format'
import { useI18n } from '../../lib/i18n'
import { useApp } from '../../state/AppState'
import { useToast } from '../Toast'

/**
 * The time of the one daily plant reminder (moved from PlantShare's
 * settings). Notifications themselves are switched on in More › Notifications,
 * the same subscription HouseHero's task reminders use.
 */
export function PlantReminderSettings() {
  const { profile, session, setProfile } = useApp()
  const { t } = useI18n()
  const toast = useToast()
  const [saving, setSaving] = useState(false)

  if (!profile || !session) return null

  async function saveTime(hour: number, minute: number) {
    if (!session) return
    setSaving(true)
    try {
      const updated = await api.updateProfile(session.user.id, {
        plant_reminder_hour: hour,
        plant_reminder_minute: minute,
        // The reminder follows the phone: someone who moved country gets it
        // at seven in the evening where they are now.
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      })
      setProfile(updated)
      toast.show(t.plants.settings.saved(formatTime(hour, minute)))
    } catch (cause) {
      toast.showError(cause)
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="card plant-reminder-settings">
      <p className="muted">{t.plants.settings.body}</p>
      <input
        type="time"
        className="time-input"
        value={formatTime(profile.plant_reminder_hour ?? 19, profile.plant_reminder_minute ?? 0)}
        onChange={(event) => {
          const [hour, minute] = event.target.value.split(':').map(Number)
          if (Number.isFinite(hour) && Number.isFinite(minute)) void saveTime(hour, minute)
        }}
        aria-label={t.plants.settings.timeAria}
      />
      <p className="muted small">{saving ? t.common.saving : t.settings.timezone(profile.timezone)}</p>
    </section>
  )
}
