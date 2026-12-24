// Answers that are the same for everybody who is not signed in. With a thousand people on one page, a page like that was made a
// thousand times a second for nothing. The front of the site (web/) hands out one copy for a moment.
//
// Whoever is signed in never gets a copy. A page about his own coin has to show what he changed a second ago.

/** Says so on an answer: for how many seconds, and which cookie else makes a difference. Never leaves the server. */
export const SHARE_HEADER = 'x-ploot-share'
export const SESSION_COOKIE = 'ploot_session'

/** seconds: how old a copy may be before a new one is made. */
export const share = (seconds: number, cookie?: string) => ({ [SHARE_HEADER]: cookie ? `${seconds}; ${cookie}` : String(seconds) })

export function readShare(header: string | undefined): { ms: number; cookie: string | null } | null {
  const m = /^(\d{1,4})(?:; ([\w-]{1,60}))?$/.exec(header ?? '')
  return m && Number(m[1]) > 0 ? { ms: Number(m[1]) * 1000, cookie: m[2] ?? null } : null
}
