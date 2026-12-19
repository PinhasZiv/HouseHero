import { describe, expect, it } from 'vitest'
import { suggestReminderTime } from './reminderSuggest'

const TZ = 'Asia/Jerusalem'
// Winter in Israel: UTC+2. 19:00 UTC = 21:00 local.
const at = (day: number, utc: string) => `2026-12-${String(day).padStart(2, '0')}T${utc}:00Z`

describe('suggestReminderTime', () => {
  it('needs six completions', () => {
    const five = [1, 2, 3, 4, 5].map((d) => at(d, '19:00'))
    expect(suggestReminderTime(five, TZ, { hour: 9, minute: 0 })).toBeNull()
    expect(suggestReminderTime([], TZ, { hour: 9, minute: 0 })).toBeNull()
  })

  it('offers half an hour before the usual time when it is far from the reminder', () => {
    const evenings = [1, 2, 3, 4, 5, 6].map((d) => at(d, '19:00'))
    expect(suggestReminderTime(evenings, TZ, { hour: 9, minute: 0 })).toEqual({
      usual: { hour: 21, minute: 0 },
      suggested: { hour: 20, minute: 30 },
    })
  })

  it('stays quiet within three hours of the reminder', () => {
    const near = [1, 2, 3, 4, 5, 6].map((d) => at(d, '09:30')) // 11:30 local
    expect(suggestReminderTime(near, TZ, { hour: 9, minute: 0 })).toBeNull()
  })

  it('uses only the latest six', () => {
    const old = [1, 2, 3, 4, 5, 6].map((d) => at(d, '07:00')) // mornings, 09:00 local
    const recent = [20, 21, 22, 23, 24, 25].map((d) => at(d, '19:00'))
    expect(suggestReminderTime([...old, ...recent], TZ, { hour: 9, minute: 0 })?.usual).toEqual({ hour: 21, minute: 0 })
  })

  it('reads times across midnight as close together', () => {
    // 23:30 and 00:30 local, reminder at 18:00: the usual time is midnight,
    // not noon.
    const late = [at(1, '21:30'), at(2, '22:30'), at(3, '21:30'), at(4, '22:30'), at(5, '21:30'), at(6, '22:30')]
    expect(suggestReminderTime(late, TZ, { hour: 18, minute: 0 })).toEqual({
      usual: { hour: 0, minute: 0 },
      suggested: { hour: 23, minute: 30 },
    })
  })

  it('reads each time in its own season, so a change of clocks moves nothing', () => {
    // 21:00 local both before (UTC+3, summer) and after (UTC+2) the change
    // on 2026-10-25.
    const summer = ['2026-10-20T18:00:00Z', '2026-10-21T18:00:00Z', '2026-10-22T18:00:00Z']
    const winter = ['2026-10-27T19:00:00Z', '2026-10-28T19:00:00Z', '2026-10-29T19:00:00Z']
    expect(suggestReminderTime([...summer, ...winter], TZ, { hour: 9, minute: 0 })).toEqual({
      usual: { hour: 21, minute: 0 },
      suggested: { hour: 20, minute: 30 },
    })
  })
})
