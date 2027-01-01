import { describe, expect, it } from 'vitest'
import { cleanInviteCode } from './inviteCode'

describe('cleanInviteCode', () => {
  it('takes a pasted code whole, spaces and all', () => {
    expect(cleanInviteCode(' abcd 2345\n')).toBe('ABCD2345')
    expect(cleanInviteCode('ABCD-2345')).toBe('ABCD2345')
  })

  it('keeps no more than a code has', () => {
    expect(cleanInviteCode('ABCD23456')).toBe('ABCD2345')
  })
})
