import { describe, expect, it } from 'vitest'
import { routeFromParam, visibleTabs } from './navigation'

describe('routeFromParam', () => {
  it('opens Today with no parameter', () => {
    expect(routeFromParam(null)).toEqual({ tab: 'today', section: 'tasks' })
  })

  it.each(['tasks', 'rewards', 'stats'] as const)('sends the old %s tab to its section of Home', (section) => {
    expect(routeFromParam(section)).toEqual({ tab: 'home', section })
  })

  it.each(['today', 'week', 'plants', 'home', 'more'] as const)('keeps %s as a tab of its own', (tab) => {
    expect(routeFromParam(tab).tab).toBe(tab)
  })

  it.each(['workouts', 'nonsense', ''])('falls back to Today for %j', (param) => {
    expect(routeFromParam(param)).toEqual({ tab: 'today', section: 'tasks' })
  })
})

describe('visibleTabs', () => {
  it('shows at most five tabs', () => {
    expect(visibleTabs(true).length).toBeLessThanOrEqual(5)
  })

  it('puts the week right after Today', () => {
    expect(visibleTabs(false)).toEqual(['today', 'week', 'home', 'more'])
    expect(visibleTabs(true)).toEqual(['today', 'week', 'plants', 'home', 'more'])
  })

  it('hides Plants until plants are on', () => {
    expect(visibleTabs(false)).not.toContain('plants')
    expect(visibleTabs(true)).toContain('plants')
  })
})
