import { useI18n } from '../../lib/i18n'

/** Where SkiHero lives. The workout program moved there; HouseHero keeps
 *  only this pointer until the tab is removed. */
export const SKIHERO_URL = 'https://pinhasziv.github.io/SkiHero/'

/**
 * What the workout tab shows now that the program has its own app: no
 * editing and no logging here, so nothing can be written to the copy that is
 * no longer used - only the way to the new app.
 */
export function MovedToSkiHero() {
  const { t } = useI18n()
  return (
    <section className="card moved-to-skihero">
      <h2>{t.workouts.moved.title}</h2>
      <p>{t.workouts.moved.body}</p>
      <a className="btn btn-primary" href={SKIHERO_URL} target="_blank" rel="noopener noreferrer">
        {t.workouts.moved.open}
      </a>
      <p className="muted">{t.workouts.moved.note}</p>
    </section>
  )
}
