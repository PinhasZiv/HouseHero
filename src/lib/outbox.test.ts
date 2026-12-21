import { afterEach, describe, expect, it } from 'vitest'
import { applyPending, isNetworkError, outbox, sendFailure, type CompleteOp } from './outbox'
import type { Task } from './types'

const op: CompleteOp = {
  id: 'o1', userId: 'me', at: '2026-05-04T10:00:00.000Z', taskId: 't1', title: 'Dishes',
  completedOn: '2026-05-04', completedAt: '2026-05-04T10:00:00.000Z', userIds: ['me'],
}

const task = {
  id: 't1', task_type: 'recurring', recurrence_mode: 'interval', interval_days: 2, weekly_days: null,
  end_condition: 'never', end_after_count: null, end_date: null, occurrences_completed: 3,
  due_date: '2026-05-04', last_completed_date: '2026-05-02', is_done: false,
} as unknown as Task

afterEach(() => outbox.list().forEach((item) => outbox.remove(item.id)))

describe('applyPending', () => {
  it('shows a waiting completion as done, with the schedule moved on', () => {
    expect(applyPending([task], [op])[0]).toMatchObject({
      due_date: '2026-05-06', last_completed_date: '2026-05-04', last_completed_by: ['me'], occurrences_completed: 4,
    })
  })

  it('adds nothing once the server knows', () => {
    const known = { ...task, last_completed_date: '2026-05-04' }
    expect(applyPending([known], [op])[0]).toBe(known)
  })
})

describe('sendFailure', () => {
  it.each([
    [{ message: 'TypeError: Failed to fetch', code: '' }, 'later'],
    [{ message: 'service unavailable' }, 'later'],
    [{ code: 'PGRST301', message: 'JWT expired' }, 'later'],
    [{ code: '42501', message: 'permission denied for function complete_task' }, 'later'],
    [{ code: '42501', message: 'not_a_member' }, 'rejected'],
    [{ code: 'P0002', message: 'no_such_task' }, 'rejected'],
    [{ code: '23503', message: 'violates foreign key constraint' }, 'rejected'],
    [{ code: 'P0002', message: 'already_completed' }, 'already'],
  ])('%j is %s', (cause, expected) => {
    expect(sendFailure(cause)).toBe(expected)
  })
})

it('knows a lost connection in every browser from a refusal', () => {
  for (const message of ['TypeError: Failed to fetch', 'TypeError: Load failed', 'NetworkError when attempting to fetch resource.']) {
    expect(isNetworkError({ message })).toBe(true)
  }
  expect(isNetworkError({ message: 'already_completed' })).toBe(false)
  expect(isNetworkError(null)).toBe(false)
})

it('hands an entry over before letting it go', () => {
  outbox.add(op)
  let waitingWhenTold = 0
  const stop = outbox.onSent(() => (waitingWhenTold = outbox.list().length))
  outbox.sent(op)
  stop()
  expect(waitingWhenTold).toBe(1)
  expect(outbox.list()).toEqual([])
})
