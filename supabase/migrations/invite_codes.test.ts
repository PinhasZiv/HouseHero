import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { INVITE_CODE_LENGTH } from '../../src/lib/inviteCode'

// 0031: invite codes are long, unpredictable, and can't be tried without end.
// supabase/data/invite_codes_check.sql checks the same by really joining.

const sql = readFileSync(join(import.meta.dirname ?? __dirname, '0031_invite_codes.sql'), 'utf8')
const code = sql.replace(/--.*$/gm, '')
const functions = [...code.matchAll(/\$\$([\s\S]*?)\$\$/g)].map((m) => m[1])
const fn = (marker: string) => functions.find((f) => f.includes(marker))!

describe('0031_invite_codes.sql', () => {
  it('makes codes as long as the app lets you type, from a cryptographic source', () => {
    const generate = fn('alphabet')
    expect(generate).toContain(`while length(candidate) < ${INVITE_CODE_LENGTH} loop`)
    expect(generate).toContain('extensions.gen_random_bytes')
    expect(generate).not.toMatch(/\brandom\(\)/)
  })

  it('draws every character equally', () => {
    const generate = fn('alphabet')
    const alphabet = generate.match(/:= '([A-Z2-9]+)'/)![1]
    expect(new Set(alphabet).size).toBe(31)
    expect(generate).toContain('if byte < 248 then')
    expect(generate).toContain('byte % 31')
    expect(248 % alphabet.length).toBe(0)
  })

  it('counts a wrong code and returns, because raising would undo the count', () => {
    const join = fn('invite_code_guesses')
    const wrong = join.match(/if target\.id is null then([\s\S]*?)end if;/)![1]
    expect(wrong).toMatch(/set wrong_count = wrong_count \+ 1/)
    expect(wrong).toContain('return null')
    expect(wrong).not.toContain('raise')
  })

  it('refuses after ten wrong codes before it looks the code up, and counts one try at a time', () => {
    const join = fn('invite_code_guesses')
    expect(join).toMatch(/wrong_count >= 10 then\s+raise exception 'too_many_guesses'/)
    expect(join.indexOf('too_many_guesses')).toBeLessThan(join.indexOf('from public.spaces'))
    expect(join).toContain('for update')
  })

  it('keeps the count out of reach of the app', () => {
    expect(code).toMatch(/alter table public\.invite_code_guesses enable row level security/)
    expect(code).toMatch(/revoke all on public\.invite_code_guesses from public, anon, authenticated/)
    expect(code).not.toMatch(/create policy|grant .* on public\.invite_code_guesses/)
    expect(code).toMatch(/revoke execute on function public\.generate_invite_code\(\) from public, anon, authenticated/)
    expect(code).toMatch(/revoke execute on function public\.join_space_by_code\(text\) from public, anon;/)
  })

  it('replaces only the short codes from before', () => {
    expect(code).toMatch(/update public\.spaces set invite_code = public\.generate_invite_code\(\)\s+where length\(invite_code\) < 8;/)
  })
})
