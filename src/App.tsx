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
import { OutboxSync } from './state/OutboxSync'
import { PlantProvider, usePlants } from './state/plants/PlantState'
import { PlantsScreen } from './components/plants/PlantsScreen'
import { applyLanguageToDocument, useI18n } from './lib/i18n'
import { useBackClose } from './lib/useDialog'
import { readParam, stripParam } from './lib/urlParams'
import { DotsIcon, HomeIcon, HouseMark, LeafIcon, StarIcon, TodayIcon, WeekIcon } from './components/Icons'
import { HOME_SECTIONS, routeFromParam, visibleTabs, type HomeSection, type Tab } from './lib/navigation'
import { WeekScreen } from './components/WeekScreen'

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

// The icons are fixed, the labels are not, so only the labels are looked up
// per render.
const TAB_ICONS: Record<Tab, (props: { size?: number }) => JSX.Element> = {
  today: TodayIcon,
  week: WeekIcon,
  plants: LeafIcon,
  home: HomeIcon,
  more: DotsIcon,
}

/** A notification can open the app on a specific place (a reward request
 *  lands on Home's rewards section). Links from before Home existed still
 *  work - see lib/navigation.ts. */
function routeFromUrl() {
  return routeFromParam(readParam('tab'))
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
        <PlantProvider>
          <OutboxSync />
          <Shell />
        </PlantProvider>
      </ToastProvider>
    </AppProvider>
  )
}

function Shell() {
  const { session, loading, error, stale, unsent, pending, reload, spaces, currentSpace, setCurrentSpaceId, profile } = useApp()
  const { t } = useI18n()
  const plants = usePlants()
  const [tab, setTab] = useState<Tab>(() => routeFromUrl().tab)
  const [section, setSection] = useState<HomeSection>(() => routeFromUrl().section)
  const tabs = visibleTabs(plants.enabled)
  function openHome(next: HomeSection) {
    setSection(next)
    setTab('home')
  }
  // Plants switched off while open, or opened by a link before they were on.
  const shown: Tab = tab === 'plants' && !plants.enabled ? 'today' : tab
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
        <SpaceSetup onDone={() => openHome('tasks')} />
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
          {spaces.length > 1 && shown !== 'today' && (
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
          {profile && !(shown === 'home' && section === 'rewards') && (
            <button
              type="button"
              className="points-chip"
              onClick={() => openHome('rewards')}
              aria-label={t.today.pointsChipAria(profile.spendable_points)}
            >
              <StarIcon size={14} />
              <span>{profile.spendable_points}</span>
            </button>
          )}
        </div>
      </header>

      {(stale || (unsent && pending.length > 0)) && (
        <div className="stale-banner" role="status">
          <span>{pending.length > 0 ? t.offline.banner(pending.length) : t.common.staleBanner}</span>
          <button type="button" className="btn btn-ghost btn-small" onClick={() => void reload()}>
            {t.common.tryAgain}
          </button>
        </div>
      )}

      <main className="app-body">
        {shown === 'today' && <TodayScreen onManageTasks={() => openHome('tasks')} />}
        {shown === 'week' && <WeekScreen />}
        {shown === 'plants' && <PlantsScreen />}
        {shown === 'home' && (
          <>
            {/* Tasks, rewards and stats were three tabs of their own; here
                they are one place with a switch at the top, so the bottom
                bar keeps to the handful a thumb can reach. */}
            <div className="segmented home-sections" role="tablist" aria-label={t.home.sectionsAria}>
              {HOME_SECTIONS.map((id) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={section === id}
                  className={section === id ? 'segment segment-active' : 'segment'}
                  onClick={() => setSection(id)}
                >
                  {t.nav[id]}
                </button>
              ))}
            </div>
            {section === 'tasks' && <TasksScreen />}
            {section === 'rewards' && <RewardsScreen />}
            {section === 'stats' && (
              <Suspense fallback={<p className="muted screen">{t.common.loading}</p>}>
                <StatsScreen />
              </Suspense>
            )}
          </>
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
