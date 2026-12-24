import { WIRE_WORD, type Json } from '../../src/lib/rooms'

// Small numbers in few bytes: what goes from one screen of a room to the others. No DOM and no three.js here. Writing
// throws with a sentence for whoever built the game. Reading never throws: what comes in was sent by another player,
// so everything that is not all right makes `bad` true, and the whole message is dropped.

/** Something that is not plain data and still can be sent: a place, an enemy, a seat. */
export interface Extra { tag: number; write(w: Writer): void }
/** Turns things of the engine into an Extra and back. null: not one of mine. */
export interface Things { pack(v: object): Extra | null; unpack(tag: number, r: Reader): unknown }

const T = { null: 0, false: 1, true: 2, u8: 3, i16: 4, i32: 5, f32: 6, f64: 7, word: 8, color: 9, list: 10, map: 11, own: 16, small: 64 } as const
const KEY = /^[A-Za-z0-9_-]{1,24}$/, COLOR = /^#[0-9a-f]{6}$/i, DEEP = 6
const chars = new TextDecoder()

export class Writer {
  private b: Uint8Array<ArrayBuffer>; private v: DataView
  n = 0
  constructor(size = 128) { this.b = new Uint8Array(size); this.v = new DataView(this.b.buffer) }
  private room(k: number) {
    if (this.n + k > this.b.length) { const b = new Uint8Array(Math.max(this.b.length * 2, this.n + k)); b.set(this.b); this.b = b; this.v = new DataView(b.buffer) }
    const at = this.n; this.n += k
    return at
  }
  u8(x: number) { const at = this.room(1); this.v.setUint8(at, x); return this }
  u16(x: number) { const at = this.room(2); this.v.setUint16(at, x, true); return this }
  i16(x: number) { const at = this.room(2); this.v.setInt16(at, Math.max(-32768, Math.min(32767, Math.round(x))), true); return this }
  u32(x: number) { const at = this.room(4); this.v.setUint32(at, x, true); return this }
  i24(x: number) { const at = this.room(3), n = Math.max(-8388608, Math.min(8388607, Math.round(x))); this.v.setInt16(at, n >> 8, true); this.v.setUint8(at + 2, n & 255); return this }
  f32(x: number) { const at = this.room(4); this.v.setFloat32(at, x, true); return this }
  f64(x: number) { const at = this.room(8); this.v.setFloat64(at, x, true); return this }
  word(s: string) { const at = this.room(s.length + 1); this.b[at] = s.length; for (let i = 0; i < s.length; i++) this.b[at + 1 + i] = s.charCodeAt(i); return this }
  raw(b: Uint8Array) { const at = this.room(b.length); this.b.set(b, at); return this }
  /** Changes a byte that was written before, for a number of things known only at the end. */
  set(at: number, x: number) { this.b[at] = x }
  bytes() { return this.b.slice(0, this.n) }

  value(v: unknown, things?: Things, deep = 0): this {
    if (deep > DEEP) throw new Error('data goes too deep. Send plain lists and values')
    if (v === undefined || v === null) return this.u8(T.null)
    if (typeof v === 'boolean') return this.u8(v ? T.true : T.false)
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) throw new Error(`${v} is no number that can be sent`)
      if (Number.isInteger(v) && !Object.is(v, -0)) {
        if (v >= 0 && v < 256 - T.small) return this.u8(T.small + v)
        if (v >= 0 && v < 256) return this.u8(T.u8).u8(v)
        if (v >= -32768 && v < 32768) return this.u8(T.i16).i16(v)
        if (v === (v | 0)) { this.u8(T.i32); const at = this.room(4); this.v.setInt32(at, v, true); return this }
      }
      return Math.fround(v) === v ? this.u8(T.f32).f32(v) : this.u8(T.f64).f64(v)
    }
    if (typeof v === 'string') {
      if (COLOR.test(v)) { const c = parseInt(v.slice(1), 16); return this.u8(T.color).u8(c >> 16).u8((c >> 8) & 255).u8(c & 255) }
      if (!WIRE_WORD.test(v)) throw new Error(`"${v.slice(0, 40)}" cannot be sent. Text in data has to look like an id: small letters, digits and dashes`)
      return this.u8(T.word).word(v)
    }
    if (typeof v !== 'object') throw new Error(`a ${typeof v} cannot be sent`)
    const own = things?.pack(v)
    if (own) { this.u8(T.own + own.tag); own.write(this); return this }
    if (Array.isArray(v)) { if (v.length > 255) throw new Error('a list in data can have at most 255 places'); this.u8(T.list).u8(v.length); for (const x of v) this.value(x, things, deep + 1); return this }
    const keys = Object.keys(v).filter((k) => (v as Record<string, unknown>)[k] !== undefined)
    if (Object.getPrototypeOf(v) !== Object.prototype && Object.getPrototypeOf(v) !== null) throw new Error('only plain values, lists, places, enemies and seats can be sent')
    if (keys.length > 255) throw new Error('an object in data can have at most 255 names')
    this.u8(T.map).u8(keys.length)
    for (const k of keys) { if (!KEY.test(k)) throw new Error(`"${k.slice(0, 40)}" cannot be a name in data. Use letters, digits and dashes`); this.word(k).value((v as Record<string, unknown>)[k], things, deep + 1) }
    return this
  }
}

export class Reader {
  private v: DataView
  at = 0
  /** Something was wrong. Everything read since then is 0. */
  bad = false
  constructor(private b: Uint8Array) { this.v = new DataView(b.buffer, b.byteOffset, b.byteLength) }
  get more() { return !this.bad && this.at < this.b.length }
  private take(k: number) { if (this.bad || this.at + k > this.b.length) { this.bad = true; return -1 } const at = this.at; this.at += k; return at }
  u8() { const at = this.take(1); return at < 0 ? 0 : this.v.getUint8(at) }
  u16() { const at = this.take(2); return at < 0 ? 0 : this.v.getUint16(at, true) }
  i16() { const at = this.take(2); return at < 0 ? 0 : this.v.getInt16(at, true) }
  u32() { const at = this.take(4); return at < 0 ? 0 : this.v.getUint32(at, true) }
  i24() { const at = this.take(3); return at < 0 ? 0 : this.v.getInt16(at, true) * 256 + this.v.getUint8(at + 2) }
  f32() { const at = this.take(4); return at < 0 ? 0 : this.fine(this.v.getFloat32(at, true)) }
  f64() { const at = this.take(8); return at < 0 ? 0 : this.fine(this.v.getFloat64(at, true)) }
  private fine(x: number) { if (Number.isFinite(x)) return x; this.bad = true; return 0 }
  word(ok = WIRE_WORD) {
    const n = this.u8(), at = this.take(n), s = at < 0 ? '' : chars.decode(this.b.subarray(at, at + n))
    if (ok.test(s)) return s
    this.bad = true
    return ''
  }
  raw(n: number) { const at = this.take(n); return at < 0 ? new Uint8Array() : this.b.slice(at, at + n) }
  value(things?: Things, deep = 0): unknown {
    const t = this.u8()
    if (this.bad || deep > DEEP) { this.bad = true; return null }
    if (t >= T.small) return t - T.small
    if (t >= T.own) { const v = things?.unpack(t - T.own, this); if (v === undefined) this.bad = true; return v ?? null }
    switch (t) {
      case T.null: return null
      case T.false: return false
      case T.true: return true
      case T.u8: return this.u8()
      case T.i16: return this.i16()
      case T.i32: { const at = this.take(4); return at < 0 ? 0 : this.v.getInt32(at, true) }
      case T.f32: return this.f32()
      case T.f64: return this.f64()
      case T.word: return this.word()
      case T.color: return `#${[this.u8(), this.u8(), this.u8()].map((c) => c.toString(16).padStart(2, '0')).join('')}`
      case T.list: { const n = this.u8(), out: unknown[] = []; for (let i = 0; i < n && !this.bad; i++) out.push(this.value(things, deep + 1)); return out }
      case T.map: {
        // Without a prototype, so a name like "__proto__" is only a name.
        const n = this.u8(), out = Object.create(null) as Record<string, unknown>
        for (let i = 0; i < n && !this.bad; i++) { const k = this.word(KEY); out[k] = this.value(things, deep + 1) }
        return out
      }
    }
    this.bad = true
    return null
  }
}

/** A value as the others will get it: what runs here at once must not know more digits than what arrives there. */
export function sameAs<V>(v: V, things?: Things): V { const w = new Writer(); w.value(v, things); return new Reader(w.bytes()).value(things) as V }
/** Bytes of a value on the wire. */
export const sizeOf = (v: Json) => new Writer().value(v).n
