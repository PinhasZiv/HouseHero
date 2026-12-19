import { useEffect } from 'react'
import { useI18n } from '../lib/i18n'
import { HouseMark } from './Icons'

/** How long the moment stays before it steps aside on its own. */
const SHOW_MS = 2200

/**
 * The last task of the day just got done. A short, quiet moment - the house,
 * a sentence, the streak if there is one - that clears itself, or sooner on
 * a tap. It never blocks anything else on the screen.
 */
export function DayClosed({ streak, onClose }: { streak: number | null; onClose: () => void }) {
  const { t } = useI18n()
  useEffect(() => {
    const timer = window.setTimeout(onClose, SHOW_MS)
    return () => window.clearTimeout(timer)
  }, [onClose])

  return (
    <div className="day-closed" role="status" aria-live="polite">
      <button type="button" className="day-closed-card" onClick={onClose} aria-label={t.today.dayClosedDismiss}>
        <HouseMark size={64} className="pop-in" />
        <strong className="day-closed-title">{t.today.dayClosedTitle}</strong>
        <span className="day-closed-body">
          {streak !== null && streak >= 2 ? t.today.streak(streak) : t.today.dayClosedBody}
        </span>
      </button>
    </div>
  )
}
