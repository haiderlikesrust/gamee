// How a run is written down: bytes, and nothing that needs a browser, so tests
// can read and write tapes too. What the parts mean stands in tape.ts.

import { SAVE_BYTES, saveProblem } from './saves'

/** Parts of a millisecond in one unit of time. Every clock in a run moves in whole units, so nothing is lost on the way. */
export const UNIT = 16
/** Parts of a pixel. */
export const DOT = 8

/** Milliseconds of one frame that the engine makes up for at most, with the least picture. What is above goes by in slow motion. */
export const KEEPS_UP = 8000 / 60
/** The same where the browser draws without a graphics card. There a picture may take most of a second, and the game keeps its own speed. */
export const KEEPS_UP_SOFT = 1200

/** Below 128 is a frame that took about as long as the one before, which is nearly every byte of a tape. */
export const OP = { frame: 128, host: 129, pad: 130, picture: 131, value: 132, mark: 133, end: 134, twin: 135, seal: 136, event: 160 } as const

/** Events that can reach a game. The place in this list is written down, so only add at the end. */
export const KINDS = [
  'pointermove', 'mousemove', 'keydown', 'keyup', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'pointercancel', 'pointerover', 'pointerenter', 'pointerleave',
  'dblclick', 'auxclick', 'contextmenu', 'wheel', 'input', 'change', 'blur', 'focus', 'resize', 'visibilitychange', 'pointerlockchange', 'pointerlockerror',
] as const
export type Kind = (typeof KINDS)[number]

/**
 * Largest tape we make or read, before and after it is made small. A mouse that never rests at 144 frames a second
 * makes 110 KB a minute before and 45 KB after. So this is enough for about three quarters of an hour of that.
 */
export const LONGEST = 6 * 1024 * 1024, SMALL = 2 * 1024 * 1024

export class Pen {
  private buf = new Uint8Array(1 << 15)
  n = 0
  private room(k: number) { if (this.n + k <= this.buf.length) return; const b = new Uint8Array(Math.max(this.buf.length * 2, this.n + k)); b.set(this.buf); this.buf = b }
  byte(v: number) { this.room(1); this.buf[this.n++] = v }
  /** A whole number from 0 up. Small ones take one byte. */
  uint(v: number) { this.room(8); while (v > 127) { this.buf[this.n++] = (v % 128) | 128; v = Math.floor(v / 128) } this.buf[this.n++] = v }
  int(v: number) { this.uint(v < 0 ? -v * 2 - 1 : v * 2) }
  num(v: number) { this.room(8); new DataView(this.buf.buffer).setFloat64(this.n, v, true); this.n += 8 }
  text(s: string) { const b = new TextEncoder().encode(s); this.uint(b.length); this.room(b.length); this.buf.set(b, this.n); this.n += b.length }
  bytes() { return this.buf.slice(0, this.n) }
  /** What was written from there on. Only to be read at once. */
  since(at: number) { return this.buf.subarray(at, this.n) }
  raw(b: Uint8Array) { this.room(b.length); this.buf.set(b, this.n); this.n += b.length }
  /** Everything so far, and starts anew. */
  take() { const b = this.bytes(); this.n = 0; return b }
}

export class TapeError extends Error { override name = 'TapeError' }

/** Reads what Pen wrote. A broken tape ends in a TapeError, never in an endless loop. */
export class Reader {
  at = 0
  private view: DataView
  constructor(private buf: Uint8Array) { this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength) }
  get done() { return this.at >= this.buf.length }
  peek() { return this.buf[this.at] }
  byte() { if (this.done) throw new TapeError('The tape ends too early'); return this.buf[this.at++]! }
  uint() { let v = 0, k = 1; for (let i = 0; i < 8; i++) { const b = this.byte(); v += (b & 127) * k; if (b < 128) return v; k *= 128 } throw new TapeError('A number on the tape is too long') }
  int() { const v = this.uint(); return v % 2 ? -(v + 1) / 2 : v / 2 }
  num() { if (this.at + 8 > this.buf.length) throw new TapeError('The tape ends too early'); const v = this.view.getFloat64(this.at, true); this.at += 8; return v }
  text(most = 1 << 20) { const n = this.uint(); if (n > most || this.at + n > this.buf.length) throw new TapeError('A text on the tape is too long'); const s = new TextDecoder().decode(this.buf.subarray(this.at, this.at + n)); this.at += n; return s }
}

// ---- The first part of a tape -----------------------------------------------------

export const TAPE = 1
/** What the engine starts from. What the player owns and which rules count comes as messages of the page, and the server compares them with what it knows. */
export interface Head {
  v: typeof TAPE
  /** Where chance starts. */
  seed: number
  /** Clock at the start, in units, and the date in milliseconds. */
  t0: number; d0: number
  /** Window in CSS pixels, dots per pixel, and whether it was a touch screen. */
  w: number; h: number; dpr: number; touch: boolean; fingers: number
  /** Whether the keyboard already belonged to the game. */
  focus: boolean
  /** How much the engine drew. It decides how many updates fit into one slow frame. */
  quality: number; scale: number
  /** Drawn without a graphics card. Then more updates fit into one slow frame. */
  soft?: boolean
  /** What the player had saved when the game was opened. A run is only the same again when the game knows the same. */
  save?: string
}

/** Head and body in one piece, before it is made small. */
export function wrap(head: Head, body: Uint8Array): Uint8Array {
  const p = new Pen()
  p.byte(67); p.byte(84); p.byte(TAPE); p.text(JSON.stringify(head))
  const front = p.bytes(), out = new Uint8Array(front.length + body.length)
  out.set(front); out.set(body, front.length)
  return out
}
const num = (v: unknown, lo: number, hi: number): number => { if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) throw new TapeError('A number in the head of the tape is out of range'); return v }
/** Bytes of the head at most. A save is JSON inside JSON, so every quote in it takes two. */
const HEAD = 20_000 + 2 * SAVE_BYTES
/** Reads the front of a tape. Everything in it was sent by a browser we do not know. */
export function unwrap(tape: Uint8Array): { head: Head; body: Reader } {
  const r = new Reader(tape)
  if (r.byte() !== 67 || r.byte() !== 84 || r.byte() !== TAPE) throw new TapeError('This is not a tape of a run')
  let j: Record<string, unknown>
  try { j = JSON.parse(r.text(HEAD)) as Record<string, unknown> } catch { throw new TapeError('The head of the tape cannot be read') }
  if (typeof j !== 'object' || j === null) throw new TapeError('The head of the tape cannot be read')
  return { head: { v: TAPE, seed: num(j.seed, 0, 0xffffffff), t0: num(j.t0, 0, 1e13), d0: num(j.d0, 0, 1e14), w: num(j.w, 1, 16384), h: num(j.h, 1, 16384), dpr: num(j.dpr, 0.1, 10), touch: j.touch === true, focus: j.focus === true, fingers: num(j.fingers, 0, 100), quality: num(j.quality, 0, 2), scale: num(j.scale, 0.1, 1), ...(j.soft === true && { soft: true }), ...(typeof j.save === 'string' && !saveProblem(j.save) && { save: j.save }) }, body: r }
}

const pipe = async (data: Uint8Array, through: { readable: ReadableStream; writable: WritableStream }, most: number): Promise<Uint8Array> => {
  const w = through.writable.getWriter(), out: Uint8Array[] = []
  w.write(data).catch(() => {}); w.close().catch(() => {})
  let n = 0
  for (const r = (through.readable as ReadableStream<Uint8Array>).getReader(); ;) {
    const { done, value } = await r.read()
    if (done) break
    n += value.length
    // A few bytes can unpack to gigabytes.
    if (n > most) { await r.cancel().catch(() => {}); throw new TapeError('The tape is too long') }
    out.push(value)
  }
  const all = new Uint8Array(n)
  let at = 0
  for (const b of out) { all.set(b, at); at += b.length }
  return all
}
export const pack = (raw: Uint8Array) => pipe(raw, new CompressionStream('deflate-raw'), LONGEST)
export const unpack = (small: Uint8Array) => (small.length > SMALL ? Promise.reject(new TapeError('The tape is too long')) : pipe(small, new DecompressionStream('deflate-raw'), LONGEST).catch((e) => { throw e instanceof TapeError ? e : new TapeError('The tape is broken') }))
