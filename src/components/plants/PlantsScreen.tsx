import { useState } from 'react'
import { useI18n } from '../../lib/i18n'
import { usePlants } from '../../state/plants/PlantState'
import { PlantList } from './PlantList'
import { PlantsTonight } from './PlantsTonight'

type View = 'tonight' | 'all'

/**
 * The plants tab: PlantShare's two screens - Tonight (what needs water now,
 * in every home) and All plants (the chosen home's list) - as two views.
 */
export function PlantsScreen() {
  const { t } = useI18n()
  const { loading, error, plants, reload } = usePlants()
  const [view, setView] = useState<View>('tonight')
  const [adding, setAdding] = useState(false)

  if (loading) return <p className="muted screen">{t.common.loading}</p>
  if (error && plants.length === 0) {
    return (
      <div className="screen">
        <p className="error-text">{t.common.somethingWrong}</p>
        <button type="button" className="btn btn-primary" onClick={() => void reload()}>
          {t.common.tryAgain}
        </button>
      </div>
    )
  }

  return (
    <div className="screen">
      <div className="segmented plants-views" role="tablist" aria-label={t.plants.views.aria}>
        {(['tonight', 'all'] as View[]).map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={view === id}
            className={view === id ? 'segment segment-active' : 'segment'}
            onClick={() => setView(id)}
          >
            {t.plants.views[id]}
          </button>
        ))}
      </div>
      {view === 'tonight' ? (
        <PlantsTonight
          onManagePlants={() => {
            setView('all')
            setAdding(true)
          }}
        />
      ) : (
        <PlantList adding={adding} setAdding={setAdding} />
      )}
    </div>
  )
}
