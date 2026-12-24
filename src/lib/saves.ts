// Saved progress: what the page, the server and the engine agree on. The text is
// written by a game, and a game is a stranger's code. Page and server only look at
// its size and its outer form. They never read or show what is in it, and give it
// back to nobody but the same player in the same game.

/** Bytes of one save, for one player in one game. */
export const SAVE_BYTES = 32 * 1024
/** A page writes the newest save at most this often. It is also the most that somebody can lose. */
export const SAVE_EVERY_MS = 30_000
/** Saves of guests in one browser. */
export const GUEST_SAVES = 60

/** rev: which writing it was. Whoever writes names the one he knows. text is '' when the player has started over. */
export interface Saved { text: string; rev: number }

const isRecord = (v: unknown) => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Why a text cannot be kept: it is too large, or it is no object with only `start` and `keep`. Null when it is fine. */
export function saveProblem(text: unknown): 'size' | 'form' | null {
  if (typeof text !== 'string') return 'form'
  if (text.length > SAVE_BYTES || new TextEncoder().encode(text).length > SAVE_BYTES) return 'size'
  try {
    const v: unknown = JSON.parse(text)
    return isRecord(v) && Object.entries(v as object).every(([k, part]) => (k === 'start' || k === 'keep') && isRecord(part)) ? null : 'form'
  } catch { return 'form' }
}
