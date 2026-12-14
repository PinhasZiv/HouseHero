import { lazy, Suspense, useEffect, useState } from 'react'
import { isConfigured } from './lib/supabase'
import { registerServiceWorker } from './lib/push'
import { AppProvider, useApp } from './state/AppState'
import { ToastProvider } from './components/Toast'
import { SignIn } from './components/SignIn'
import { TodayScreen } from './components/TodayScreen'
import { TasksScreen } from './components/TasksScreen'
import { RewardsScreen } from './components/RewardsScreen'
import { MoreScreen } from './components/MoreScreen'
import { SpaceSetup } from './components/SpaceScreen'
import { useWorkouts, WorkoutProvider } from './state/WorkoutState'
import { PlantProvider, usePlants } from './state/plants/PlantState'
import { PlantsScreen } from './components/plants/PlantsScreen'
import { applyLanguageToDocument, useI18n } from './lib/i18n'
import { useBackClose } from './lib/useDialog'
import { readParam, stripParam } from './lib/urlParams'
import { ChartIcon, DotsIcon, DumbbellIcon, GiftIcon, HouseMark, LeafIcon, ListIcon, StarIcon, TodayIcon } from './components/Icons'

type Tab = 'today' | 'tasks' | 'plants' | 'rewards' | 'stats' | 'workouts' | 'more'

// Stats is the heaviest screen and the one opened least, so it is not part
// of the first download. It is fetched in the background right after start
// (see Shell), so it is there - and in the service worker's cache - well
// before anyone taps it, even offline.
// A copy of the app from before a deploy can ask for a Stats file that is no
// longer there; reloading picks up the current version (see index.html).
const loadStats = () =>
  import('./components/StatsScreen').catch((cause: unknown) => {
    window.__househeroRecover?.()
    throw cause
  })
const StatsScreen = lazy(() => loadStats().then((module) => ({ default: module.StatsScreen })))

// The training screen carries the whole exercise library, and only the few
// who switched it on ever open it - so it is fetched on first use, not with
// everyone's first download.
const WorkoutScreen = lazy(() =>
  import('./components/workouts/WorkoutScreen')
    .catch((cause: unknown) => {
      window.__househeroRecover?.()
      throw cause
    })
    .then((module) => ({ default: module.WorkoutScreen })),
)

// The icons are fixed, the labels are not, so only the labels are looked up
// per render.
const TAB_ICONS: Record<Tab, (props: { size?: number }) => JSX.Element> = {
  today: TodayIcon,
  tasks: ListIcon,
  plants: LeafIcon,
  rewards: GiftIcon,
  stats: ChartIcon,
  workouts: DumbbellIcon,
  more: DotsIcon,
}

// The training tab is personal and opt-in: it is listed only for someone who
// switched it on (More › Ski training). The plants tab shows only once plants
// are live (lib/plants/flag.ts).
const TAB_ORDER: Tab[] = ['today', 'tasks', 'plants', 'rewards', 'stats', 'workouts', 'more']

/** A notification can open the app on a specific tab (a reward request lands
 *  on Rewards). */
function tabFromUrl(): Tab {
  const requested = readParam('tab')
  return requested && (TAB_ORDER as string[]).includes(requested) ? (requested as Tab) : 'today'
}

export default function App() {
  useEffect(() => {
    void registerServiceWorker()
    // The <html> element carries the language chosen on this device, which the
    // inline script in index.html has already applied; this keeps it correct
    // after a hot reload or a language change made in another tab.
    applyLanguageToDocument()
  }, [])

  if (!isConfigured) return <SetupNeeded />

  return (
    <AppProvider>
      <ToastProvider>
        <WorkoutProvider>
          <PlantProvider>
            <Shell />
          </PlantProvider>
        </WorkoutProvider>
      </ToastProvider>
    </AppProvider>
  )
}

function Shell() {
  const { session, loading, error, stale, reload, spaces, currentSpace, setCurrentSpaceId, profile } = useApp()
  const { t } = useI18n()
  const workouts = useWorkouts()
  const plants = usePlants()
  const [tab, setTab] = useState<Tab>(tabFromUrl)
  const tabs = TAB_ORDER.filter(
    (id) => (id !== 'workouts' || workouts.enabled) && (id !== 'plants' || plants.enabled),
  )
  // Switched off while open, or opened by a link before it was on.
  const shown: Tab =
    (tab === 'workouts' && !workouts.settings?.enabled) || (tab === 'plants' && !plants.enabled) ? 'today' : tab
  useEffect(() => stripParam('tab'), [])
  // Back from any other tab returns to Today; only from Today does it leave.
  useBackClose(() => setTab('today'), tab !== 'today')
  useEffect(() => {
    const timer = window.setTimeout(() => void loadStats().catch(() => {}), 2000)
    return () => window.clearTimeout(timer)
  }, [])

  if (loading) {
    return (
      <div className="centered-page">
        <HouseMark size={48} />
        <p className="muted">{t.common.loading}</p>
      </div>
    )
  }

  if (!session) return <SignIn />

  if (error) {
    return (
      <div className="centered-page">
        <h2>{t.common.somethingWrong}</h2>
        <p className="error-text">{error}</p>
        <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
          {t.common.tryAgain}
        </button>
      </div>
    )
  }

  // Someone signed in with no space yet cannot do anything useful, so the
  // create/join sheet is the whole screen rather than a dismissible extra.
  if (spaces.length === 0) {
    return (
      <div className="centered-page">
        <HouseMark size={56} className="pop-in" />
        <h1>{t.onboarding.title}</h1>
        <p className="lede">{t.onboarding.lede}</p>
        <SpaceSetup onDone={() => setTab('tasks')} />
      </div>
    )
  }

  return (
    <div className="app">
      <header className="app-bar">
        <div className="app-title">
          <HouseMark size={26} />
          <span>{t.appName}</span>
        </div>
        <div className="app-bar-end">
          {spaces.length > 1 && shown !== 'today' && shown !== 'workouts' && (
            <select
              className="space-select"
              value={currentSpace?.id ?? ''}
              onChange={(event) => setCurrentSpaceId(event.target.value)}
              aria-label={t.space.switchAria}
            >
              {spaces.map((space) => (
                <option key={space.id} value={space.id}>
                  {space.name}
                </option>
              ))}
            </select>
          )}
          {/* Points to spend, always in sight - and a way to the rewards they
              buy. The Rewards tab shows them itself, so not there. */}
          {profile && shown !== 'rewards' && (
            <button
              type="button"
              className="points-chip"
              onClick={() => setTab('rewards')}
              aria-label={t.today.pointsChipAria(profile.spendable_points)}
            >
              <StarIcon size={14} />
              <span>{profile.spendable_points}</span>
            </button>
          )}
        </div>
      </header>

      {stale && (
        <div className="stale-banner" role="status">
          <span>{t.common.staleBanner}</span>
          <button type="button" className="btn btn-ghost btn-small" onClick={() => void reload()}>
            {t.common.tryAgain}
          </button>
        </div>
      )}

      <main className="app-body">
        {shown === 'today' && <TodayScreen onManageTasks={() => setTab('tasks')} />}
        {shown === 'tasks' && <TasksScreen />}
        {shown === 'plants' && <PlantsScreen />}
        {shown === 'rewards' && <RewardsScreen />}
        {shown === 'stats' && (
          <Suspense fallback={<p className="muted screen">{t.common.loading}</p>}>
            <StatsScreen />
          </Suspense>
        )}
        {shown === 'workouts' && workouts.settings && (
          <Suspense fallback={<p className="muted screen">{t.common.loading}</p>}>
            <WorkoutScreen settings={workouts.settings} />
          </Suspense>
        )}
        {shown === 'more' && <MoreScreen />}
      </main>

      <nav className="tab-bar">
        {tabs.map((id) => {
          const Icon = TAB_ICONS[id]
          return (
            <button
              key={id}
              type="button"
              className={shown === id ? 'tab tab-active' : 'tab'}
              onClick={() => setTab(id)}
              aria-current={shown === id ? 'page' : undefined}
            >
              <Icon size={22} />
              <span>{t.nav[id]}</span>
            </button>
          )
        })}
      </nav>
    </div>
  )
}

/** Shown when the build has no Supabase details yet - a fresh deploy's state. */
function SetupNeeded() {
  const { t } = useI18n()
  return (
    <div className="centered-page">
      <HouseMark size={56} />
      <h1>{t.setup.title}</h1>
      <p className="lede">{t.setup.lede}</p>
      <p className="muted">{t.setup.body}</p>
    </div>
  )
}
