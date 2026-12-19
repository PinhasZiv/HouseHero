import { useI18n } from '../lib/i18n'
import { useDialog } from '../lib/useDialog'

interface CardActionsSheetProps {
  title: string
  items: { id: string; aria: string; label: string; icon: JSX.Element; run: () => void | Promise<void> }[]
  onClose: () => void
}

/**
 * A task card's occasional actions - snooze, skip, cancel, duplicate, edit -
 * gathered behind its "more" button. Each keeps the name it had on the card
 * ("Snooze the reminder for X"), so a screen reader hears the same thing.
 * Choosing one closes this sheet first, so whatever it opens next (the
 * snooze picker, the edit form) is the only sheet on screen.
 */
export function CardActionsSheet({ title, items, onClose }: CardActionsSheetProps) {
  const { t } = useI18n()
  const { titleId, dialogProps } = useDialog<HTMLDivElement>(onClose)

  return (
    <div className="sheet-backdrop" onClick={onClose} role="presentation">
      <div className="sheet" {...dialogProps} onClick={(event) => event.stopPropagation()}>
        <h2 id={titleId}>{title}</h2>
        <div className="card-actions-list">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              className="menu-row card-actions-row"
              aria-label={item.aria}
              onClick={() => {
                onClose()
                void item.run()
              }}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
        <div className="sheet-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t.common.cancel}
          </button>
        </div>
      </div>
    </div>
  )
}
