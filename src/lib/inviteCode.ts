/** As long as generate_invite_code() makes them - see 0031_invite_codes.sql. */
export const INVITE_CODE_LENGTH = 8

/** What was typed or pasted, as a code: capitals, without spaces or dashes. */
export function cleanInviteCode(typed: string): string {
  return typed.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, INVITE_CODE_LENGTH)
}
