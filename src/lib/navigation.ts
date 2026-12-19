// Where the bottom bar can take someone, and how an old link maps onto it.
//
// Tasks, Rewards and Stats used to be three tabs of their own; together with
// Today, Plants and More that was six - more than a phone's bottom bar holds
// comfortably. They now share one "Home" tab with a switch at its top. Links
// written before that (a reward-request notification opens ?tab=rewards)
// still land in the right place. The weekly board (stage 4b) is the fifth.

export type Tab = 'today' | 'week' | 'plants' | 'home' | 'more'
export type HomeSection = 'tasks' | 'rewards' | 'stats'

export interface Route {
  tab: Tab
  section: HomeSection
}

export const TAB_ORDER: Tab[] = ['today', 'week', 'plants', 'home', 'more']
export const HOME_SECTIONS: HomeSection[] = ['tasks', 'rewards', 'stats']

const DEFAULT_SECTION: HomeSection = 'tasks'

/** The ?tab= value a link or notification carries, read into a route. */
export function routeFromParam(param: string | null): Route {
  if (param && (HOME_SECTIONS as string[]).includes(param)) return { tab: 'home', section: param as HomeSection }
  if (param && (TAB_ORDER as string[]).includes(param)) return { tab: param as Tab, section: DEFAULT_SECTION }
  // Unknown, empty, or the workouts tab that moved to SkiHero.
  return { tab: 'today', section: DEFAULT_SECTION }
}

/** The tabs actually shown: Plants only once plants are switched on. */
export function visibleTabs(plantsEnabled: boolean): Tab[] {
  return TAB_ORDER.filter((tab) => tab !== 'plants' || plantsEnabled)
}
