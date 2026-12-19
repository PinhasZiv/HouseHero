import { describe, expect, it } from 'vitest'
import { groupByRoom, guessedRooms, roomChanges, tasksWithoutRoom } from './roomOrganize'

const task = (id: string, title: string, extra: Partial<{ room: never | null | string; is_done: boolean }> = {}) =>
  ({ id, title, room: null, is_done: false, ...extra }) as { id: string; title: string; room: null; is_done: boolean }

describe('tasksWithoutRoom', () => {
  it('keeps open tasks with no room, by name', () => {
    const tasks = [
      task('b', 'לשטוף כלים'),
      task('a', 'להוציא זבל'),
      task('c', 'ניקוי שירותים', { room: 'bathroom' }),
      task('d', 'לאסוף חבילה', { is_done: true }),
    ]
    expect(tasksWithoutRoom(tasks).map((t) => t.id)).toEqual(['a', 'b'])
  })
})

describe('guessedRooms', () => {
  it('guesses from the name and leaves an unknown name empty', () => {
    expect(guessedRooms([task('1', 'להכניס מדיח'), task('2', 'לבחור תמונות לאלבום')])).toEqual({
      '1': 'kitchen',
      '2': null,
    })
  })
})

describe('roomChanges', () => {
  it('lists only rooms that were chosen and differ', () => {
    const tasks = [task('1', 'x'), task('2', 'y'), { ...task('3', 'z'), room: 'kitchen' as never }]
    expect(roomChanges(tasks, { '1': 'kitchen', '2': null, '3': 'kitchen' })).toEqual([{ id: '1', room: 'kitchen' }])
  })

  it('changes nothing for a task with no entry', () => {
    expect(roomChanges([task('1', 'x')], {})).toEqual([])
  })
})

describe('groupByRoom', () => {
  it('follows the room order, keeps order inside a group and puts no-room last', () => {
    const tasks = [
      { id: '1', room: null },
      { id: '2', room: 'bathroom' as const },
      { id: '3', room: 'kitchen' as const },
      { id: '4', room: 'kitchen' as const },
    ]
    expect(groupByRoom(tasks).map((g) => [g.room, g.tasks.map((t) => t.id)])).toEqual([
      ['kitchen', ['3', '4']],
      ['bathroom', ['2']],
      [null, ['1']],
    ])
  })

  it('returns no groups for no tasks', () => {
    expect(groupByRoom([])).toEqual([])
  })
})
