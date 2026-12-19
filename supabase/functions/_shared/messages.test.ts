import { describe, expect, it } from 'vitest'
import { composeDoneFromPush } from './messages.ts'

describe('composeDoneFromPush', () => {
  it('names the task and the points when it was marked done', () => {
    expect(composeDoneFromPush({ status: 'done', title: 'ניקוי מקלחת', points: 10 }, 'he')).toEqual({
      title: 'ניקוי מקלחת סומנה',
      body: '+10 נקודות',
    })
    expect(composeDoneFromPush({ status: 'done', title: 'Clean shower', points: 10 }, 'en')).toEqual({
      title: 'Clean shower - done',
      body: '+10 points',
    })
  })

  it('says nothing changed when the task had moved on', () => {
    expect(composeDoneFromPush({ status: 'already_handled' }, 'he').body).toContain('שום דבר לא השתנה')
    expect(composeDoneFromPush({ status: 'already_handled' }, 'en').body).toContain('Nothing changed')
  })

  it('points to the app when it failed', () => {
    expect(composeDoneFromPush({ status: 'failed' }, 'he').title).toBe('לא הצלחתי לסמן')
    expect(composeDoneFromPush({ status: 'failed' }, 'en').body).toContain('Open the app')
  })
})
