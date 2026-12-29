// A short video of the best moment of a run. The frame of the game keeps the last seconds as small pieces, our page makes the
// video out of them. A game was written by an AI from a stranger's words and shares its frame with our recorder, so every
// message from there is hostile input: only pieces that our page has asked for are read, they are counted and measured first,
// and what a player saves is a file that our own page has written, never bytes that came out of the frame.

export const CLIP = {
  /** Seconds. before: of the clip before its moment. */
  seconds: 10, before: 7,
  width: 1280, height: 720, fps: 30, bitrate: 6_000_000,
  /** A key picture this often, so that a clip can begin there. */
  keyEvery: 30,
  /** What our page takes for one clip. More is no clip of ours. */
  mostPieces: 420, mostBytes: 16_000_000, mostPiece: 2_000_000,
  /** Milliseconds for the pieces to arrive, and for making the file. */
  answer: 5000, make: 60_000,
} as const

/** H.264 in an MP4 is the one that phones, chats and X take. It has to come from the graphics chip, never from the processor. */
export const CLIP_CODEC = 'avc1.42001f'
export type ClipShape = 'wide' | 'upright'
export const SHAPES: Record<ClipShape, { width: number; height: number }> = { wide: { width: 1280, height: 720 }, upright: { width: 720, height: 1280 } }

/** Why there is no clip here, as the player reads it. */
export const NO_CLIP = {
  browser: 'This browser cannot make clips yet. Chrome, Edge and Safari in their newest versions can.',
  chip: 'Clips are off here, because this browser cannot use a video chip on this device.',
  slow: 'Clips are off, because recording would slow the game down on this device.',
  short: 'This run was too short for a clip.',
  broken: 'The clip did not work out. The next run gets a new one.',
} as const
export type NoClip = keyof typeof NO_CLIP

/** From our page to the recorder in the frame. The engine does not know these and leaves them alone. */
export type ToRecorder =
  /** A run began. Before that nothing is recorded. */
  | { t: 'clip'; do: 'start' }
  /** The run is over. It records one second more. */
  | { t: 'clip'; do: 'end' }
  /** ask: a number that nobody can guess. Pieces without it are thrown away. best: where the score rose most. last: the end of the run. */
  | { t: 'clip'; do: 'give'; ask: string; which: 'best' | 'last' }
  | { t: 'clip'; do: 'off' }
export interface ClipPiece { key: boolean; /** Microseconds. */ at: number; data: ArrayBuffer }
export type FromRecorder =
  | { t: 'clip'; is: 'can' }
  | { t: 'clip'; is: 'no'; why: NoClip }
  | { t: 'clip'; is: 'pieces'; ask: string; config: ArrayBuffer; pieces: ClipPiece[] }

/** What our page draws over the picture. All of it is known here, nothing comes from the frame. */
export interface ClipWords {
  /** The coin's name and logo, or for our own games the name of the game and no logo. */
  title: string; logo: string | null
  /** From the player's own page, only while that is open. */
  player: string | null
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0
/** Null for everything that is not exactly what we asked for. Getters and odd types never survive postMessage, so reading a field twice is safe. */
export function readRecorder(v: unknown, ask: string | null): FromRecorder | null {
  if (typeof v !== 'object' || v === null || (v as { t?: unknown }).t !== 'clip') return null
  const m = v as Record<string, unknown>
  if (m.is === 'can') return { t: 'clip', is: 'can' }
  if (m.is === 'no') return typeof m.why === 'string' && Object.hasOwn(NO_CLIP, m.why) ? { t: 'clip', is: 'no', why: m.why as NoClip } : null
  if (m.is !== 'pieces' || ask === null || m.ask !== ask) return null
  if (!(m.config instanceof ArrayBuffer) || m.config.byteLength < 7 || m.config.byteLength > 1000) return null
  if (!Array.isArray(m.pieces) || m.pieces.length < CLIP.fps || m.pieces.length > CLIP.mostPieces) return null
  let bytes = 0, last = -1
  const pieces: ClipPiece[] = []
  for (const p of m.pieces as unknown[]) {
    if (typeof p !== 'object' || p === null) return null
    const { key, at, data } = p as Record<string, unknown>
    if (typeof key !== 'boolean' || !finite(at) || at <= last || !(data instanceof ArrayBuffer) || data.byteLength === 0 || data.byteLength > CLIP.mostPiece) return null
    if ((bytes += data.byteLength) > CLIP.mostBytes) return null
    last = at
    pieces.push({ key, at, data })
  }
  if (!pieces[0]!.key || pieces.at(-1)!.at - pieces[0]!.at > (CLIP.seconds + 3) * 1_000_000) return null
  return { t: 'clip', is: 'pieces', ask, config: m.config, pieces }
}
