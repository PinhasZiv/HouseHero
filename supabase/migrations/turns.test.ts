import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// 0028 replaces three functions to make turns move. For a task that does not
// rotate they must do exactly what they did, so every old line has to survive.

const read = (name: string) => readFileSync(join(import.meta.dirname ?? __dirname, name), 'utf8')
const functionIn = (sql: string, name: string) =>
  new RegExp(`create or replace function public\\.${name}\\([\\s\\S]*?\\$\\$;`).exec(sql)![0]
const sql = read('0028_turns.sql')

function missingLines(from: string, name: string) {
  const lines = new Set(functionIn(sql, name).split('\n').map((line) => line.trim().replace(/,$/, '')))
  return functionIn(read(from), name).split('\n').map((line) => line.trim().replace(/,$/, '')).filter((line) => !lines.has(line))
}

describe('0028_turns.sql', () => {
  it('keeps complete_task() as it was, only adding to it', () => {
    // The last line of the insert's columns and values, each with one more.
    expect(missingLines('0027_complete_once_a_day.sql', 'complete_task')).toEqual([
      'prev_is_done, prev_occurrences_completed, prev_last_completed_at',
      'target.is_done, target.occurrences_completed, target.last_completed_at',
    ])
  })

  it('keeps undo_last_completion() as it was, only adding to it', () => {
    expect(missingLines('0004_shared_completions.sql', 'undo_last_completion')).toEqual([])
  })

  it('only ever changes the assignee of a task that rotates', () => {
    expect(functionIn(sql, 'complete_task')).toMatch(/next_assignee := target\.assigned_to;\s+if target\.rotates and not finished/)
    expect(functionIn(sql, 'undo_last_completion')).toMatch(/when target\.rotates and exists/)
    expect(functionIn(sql, 'pass_turns_on_pause')).toMatch(/and rotates and not is_done/)
  })

  it('starts off everywhere', () => {
    expect(sql).toMatch(/add column if not exists rotates boolean not null default false/)
  })

  it('keeps the helpers out of reach of the API', () => {
    expect(sql).toMatch(/revoke execute on function public\.next_in_turn\(uuid, uuid\) from public, anon, authenticated;/)
    expect(sql).toMatch(/revoke execute on function public\.pass_turns_on_pause\(\) from public, anon, authenticated;/)
  })
})
