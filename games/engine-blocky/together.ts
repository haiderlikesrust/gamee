import * as THREE from 'three'
import { clamp } from '../engine/math'
import type { Seat } from '../engine/room'
import type { Player } from '../engine/players'
import type { Ctx } from '../engine/types'
import type { Reader, Writer } from '../engine/wire'
import { attach } from './part'
import type { BlockWorld } from './world'

// One world for everybody in a match. What a player digs or builds stands on his own screen at once. It counts when it
// comes back in the order of the room: the first one gets the block, for the second one everything is put back as it was.
// So nothing is there twice, and nobody waits for the line.
//
// Falling sand and flowing water run on every screen by themselves. The host tells sums of the parts that have changed,
// and whoever has another sum gets that part again. Somebody who comes late gets every changed cell in one piece.

type Who = Seat<Player>
export interface ShareOptions {
  /** A block the player here has dug is his now: the place for loot and points. */
  onDug?: (name: string, x: number, y: number, z: number, tool: string | null) => void
  /** Somebody else was there first. name: the block that did not get its place and goes back into the bag, null for a dig that gives nothing. */
  onLost?: (name: string | null, x: number, y: number, z: number) => void
  /** Runs on every screen in the same order, for everybody: after a cell has changed for good. */
  onSet?: (x: number, y: number, z: number, now: string | null, was: string | null, from: Who) => void
  /** What may be dug, built or blown away here, the same answer on every screen. false: it does not happen. */
  may?: (what: 'dig' | 'build' | 'blast', x: number, y: number, z: number, name: string, from: Who) => boolean
  /** Metres somebody can reach. Default 5. */
  reach?: number
  /** How many times faster than normal the game lets people dig at most, like its dial for it. Whoever is faster is not believed. Default 1. */
  speed?: number
}
const DIG = 0, BUILD = 1, DOOR = 2, BLAST = 3, NOBODY = 4
interface Act { op: number; i: number; was: number; id: number; meta: number; at: number; tool: string | null }
/** Cells of one part along each side, and how many of them. */
const PART = 16, CELLS = PART ** 3
/** Metres of the largest hole a person can blow. What enemies do may be larger. */
const HOLE = 5
/** Seconds until a word that never came back is forgotten, and until a part counts as quiet. */
const LOST = 6, QUIET = 1.6
/** Where somebody digs without a pause the host says how it is anyway, after so many seconds. */
const BUSY = 7
const P = new THREE.Vector3()

export class WorldShare {
  /** What was done here and has not come back yet. */
  private flight: Act[] = []
  /** How these cells really are, as far as everybody has agreed. */
  private truth = new Map<number, readonly [number, number]>()
  private busy = false
  /** When something last moved in a part here, and what the host has said about it since then. */
  private moved = new Map<number, number>(); private since = new Map<number, number>(); private told = new Map<number, readonly [sum: number, at: number]>()
  private tick = 0; private turn = new Map<number, { dug: number; built: number; at: number }>()
  private size: readonly [number, number, number]; private parts: readonly [number, number, number]
  constructor(private ctx: Ctx, readonly world: BlockWorld, private o: ShareOptions = {}) {
    const { room } = ctx, [w, h, d] = (this.size = world.size)
    this.parts = [Math.ceil(w / PART), Math.ceil(h / PART), Math.ceil(d / PART)]
    room.on('cell', (a: number[], from) => this.heard(a, from))
    room.on('sums', (a: number[], from) => { if (from.n === this.host && !room.host) this.compare(a) })
    room.on('sum', (a: number[]) => { if (room.host) for (let k = 0; k + 1 < a.length; k += 2) if (this.sum(a[k]!) !== a[k + 1]) this.mend(a[k]!) })
    room.on('mend', (a: number[], from) => { if (from.n === this.host) this.mended(a) })
    world.link = this
  }
  private get host() { return (this.ctx.room as unknown as { info: { host: number } | null }).info?.host ?? this.ctx.room.me.n }
  /** Code that runs on every screen anyway changes the world directly. */
  get open() { const r = this.ctx.room as unknown as { everywhere: boolean; thinking: boolean }; return this.busy || (r.everywhere && !r.thinking) }
  private get thinks() { return (this.ctx.room as unknown as { thinking: boolean }).thinking }

  // ---- What is done here ------------------------------------------------------------

  breaks(x: number, y: number, z: number): string | null {
    const { world: w } = this, b = w.block(x, y, z), i = w.index(x, y, z)
    if (!b || b.liquid || y === 0 || b.hard === Infinity) return null
    // What an enemy tears down goes the same way, and nobody gets anything for it.
    if (this.thinks) { this.say([NOBODY, i, b.id, 0, 0]); return b.name }
    if (this.o.may?.('dig', x, y, z, b.name, this.ctx.room.me) === false) return null
    this.does({ op: DIG, i, was: b.id, id: 0, meta: w.metaOf(x, y, z), at: this.ctx.time.now, tool: w.tool })
    w.pieces(b, x, y, z)
    return b.name
  }
  puts(x: number, y: number, z: number, name: string, meta = 0): boolean {
    const { world: w } = this, i = w.index(x, y, z), b = w.blocks.of(name)
    if (i < 0 || this.o.may?.('build', x, y, z, name, this.ctx.room.me) === false) return false
    this.does({ op: BUILD, i, was: 0, id: b.id, meta, at: this.ctx.time.now, tool: null })
    w.sound(b, 'place', w.center(x, y, z, P))
    return true
  }
  turns(x: number, y: number, z: number) { const w = this.world, b = w.block(x, y, z); if (!b) return; this.does({ op: DOOR, i: w.index(x, y, z), was: b.id, id: b.id, meta: 0, at: this.ctx.time.now, tool: null }); w.sound(b, 'place', w.center(x, y, z, P)) }
  blasts(at: { x: number; y: number; z: number }, radius: number): number { const [x, y, z] = this.world.cellAt(at), i = this.world.index(x, y, z); if (i >= 0) this.say([BLAST, i, 0, 0, Math.round(clamp(radius, 0, 12) * 10)]); return 0 }
  /** A computer or the host for somebody else: it happens when it comes back. */
  digs(seat: Who, x: number, y: number, z: number) { const b = this.world.block(x, y, z); if (b) this.say([DIG, this.world.index(x, y, z), b.id, 0, 0], seat) }
  builds(seat: Who, x: number, y: number, z: number, name: string, meta = 0) { this.say([BUILD, this.world.index(x, y, z), 0, this.world.blocks.id(name), meta], seat) }

  private say(a: number[], as?: Who) { this.ctx.room.send('cell', a, { brief: true, ...(as && !as.me && { as }) }) }
  private does(a: Act) {
    for (const c of this.cells(a)) { if (!this.truth.has(c[0])) this.truth.set(c[0], this.now(c[0])) }
    this.flight.push(a)
    for (const [i, id, meta] of this.cells(a)) this.write(i, id, meta)
    this.say([a.op, a.i, a.was, a.id, a.meta])
  }

  // ---- What counts ------------------------------------------------------------------

  /** The block in a cell as everybody has agreed on it, without what was done here a moment ago. */
  agreed(i: number): string | null { return this.world.blocks.list[this.is(i)[0]]?.name ?? null }

  private now(i: number): readonly [number, number] { const { cells, meta } = this.world.raw; return [cells[i]!, meta[i]!] }
  private is(i: number) { return this.truth.get(i) ?? this.now(i) }
  private at(i: number): [number, number, number] { const [w, , d] = this.size; return [i % w, Math.floor(i / (w * d)), Math.floor(i / w) % d] }
  private write(i: number, id: number, meta: number) { const was = this.busy; this.busy = true; try { this.world.set(...this.at(i), this.world.blocks.list[id]?.name ?? null, meta) } finally { this.busy = was } }
  /** The cells a word is about, with what they become. */
  private cells(a: Pick<Act, 'op' | 'i' | 'was' | 'id' | 'meta'>): [number, number, number][] {
    const layer = this.size[0] * this.size[2], list = this.world.blocks.list, [id, meta] = this.is(a.i)
    if (a.op === DIG || a.op === NOBODY) {
      const b = list[id], o = a.i + (meta & 4 ? -layer : layer)
      return b?.shape === 'door' && this.is(o)[0] === id ? [[a.i, 0, 0], [o, 0, 0]] : [[a.i, 0, 0]]
    }
    if (a.op === BUILD) return list[a.id]?.shape === 'door' ? [[a.i, a.id, a.meta & 3], [a.i + layer, a.id, (a.meta & 3) | 4]] : [[a.i, a.id, a.meta]]
    const o = a.i + (meta & 4 ? -layer : layer), other = this.is(o)
    return [[a.i, id, meta ^ 8], ...(other[0] === id ? [[o, id, other[1] ^ 8] as [number, number, number]] : [])]
  }
  /** Whether it can happen the way the world is now, for everybody the same. */
  private fits(op: number, i: number, was: number, id: number, meta: number): boolean {
    const { list } = this.world.blocks, there = list[this.is(i)[0]] ?? null, layer = this.size[0] * this.size[2]
    if (op === DIG || op === NOBODY) return !!there && there.id === was && !there.liquid && there.hard < Infinity && i >= layer
    if (op === DOOR) return there?.shape === 'door' && there.id === was
    const b = list[id], free = (x: { liquid?: unknown; shape: string } | null | undefined) => !x || !!x.liquid || x.shape === 'cross'
    return !!b && !b.liquid && b.hard < Infinity && meta >= 0 && meta < 256 && free(there) && (b.shape !== 'door' || !list[this.is(i + layer)[0]])
  }
  private heard(a: unknown, from: Who) {
    const { room } = this.ctx, { world: w } = this, most = w.raw.cells.length
    if (!Array.isArray(a) || a.length !== 5 || !a.every(Number.isInteger)) return
    const [op, i, was, id, meta] = a as [number, number, number, number, number]
    if (i < 0 || i >= most) return
    const lead = from.n === this.host || from.bot
    if (op === BLAST) {
      const [x, y, z] = this.at(i), r = clamp(meta / 10, 0, lead ? 12 : HOLE)
      if (!(r > 0) || (!lead && this.o.may?.('blast', x, y, z, '', from) === false) || !(lead || from.me || this.fair(from, i, 3, 9))) return
      const was_ = this.busy; this.busy = true; try { w.blast(w.center(x, y, z, P).clone(), r) } finally { this.busy = was_ }
      return
    }
    if (op === NOBODY && !lead) return
    // My own words come back in the order in which I have said them.
    let mine: Act | null = null
    if (from.me && op !== NOBODY) { const k = this.flight.findIndex((f) => f.op === op && f.i === i && f.id === id); if (k >= 0) { mine = this.flight[k]!; this.flight.splice(k, 1) } }
    const block = w.blocks.list[op === BUILD ? id : this.is(i)[0]] ?? null, [x, y, z] = this.at(i), before = w.blocks.list[this.is(i)[0]]?.name ?? null
    const ok = this.fits(op, i, was, id, meta) && (op === NOBODY || op === DOOR || this.o.may?.(op === DIG ? 'dig' : 'build', x, y, z, block!.name, from) !== false) && (from.me || lead || this.fair(from, i, op === DIG ? w.digTime(block!.name, this.best(block!.tool)) : 0, 0))
    if (ok) for (const [k, to, m] of this.cells({ op, i, was, id, meta })) { this.newest.delete(k); this.newest.set(k, this.word); if (this.truth.has(k)) this.truth.set(k, [to, m]); else { if (op === BUILD) this.lift(k); this.write(k, to, m) } }
    if (mine) for (const k of new Set(this.cells(mine).map((c) => c[0]).concat(i, i + this.size[0] * this.size[2], i - this.size[0] * this.size[2]))) this.settle(k)
    if (ok) {
      if (!from.me && block && !room.quiet) { if (op === BUILD || op === DOOR) w.sound(block, 'place', w.center(x, y, z, P)); else w.pieces(block, x, y, z) } else if (op === NOBODY && block) w.pieces(block, x, y, z)
      if (op !== DOOR) this.o.onSet?.(x, y, z, op === BUILD ? block!.name : null, before, from)
      if (from.me && op === DIG && mine) this.o.onDug?.(block!.name, x, y, z, mine.tool)
    } else if (mine) this.o.onLost?.(op === BUILD ? block?.name ?? null : null, x, y, z)
  }
  /** Nothing of mine is on its way to this cell any more: it is what everybody has agreed on. */
  private settle(i: number) {
    const t = this.truth.get(i), layer = this.size[0] * this.size[2]
    if (!t || this.flight.some((f) => f.i === i || Math.abs(f.i - i) === layer)) return
    this.truth.delete(i); const [id, meta] = this.now(i); if (id !== t[0] || meta !== t[1]) this.write(i, t[0], t[1])
  }
  /** Somebody builds where I stand, as he saw me elsewhere. I am lifted onto it. */
  private lift(i: number) {
    const p = this.ctx.player, w = this.world, [x, y, z] = this.at(i), c = w.cellAt({ x: p?.position.x ?? 0, y: (p?.position.y ?? 0) + 0.1, z: p?.position.z ?? 0 })
    if (!p || p.dead || c[0] !== x || c[2] !== z || (c[1] !== y && c[1] + 1 !== y) || w.solid(x, y + 1, z) || w.solid(x, y + 2, z)) return
    p.position.y = w.center(x, y, z, P).y + 0.52; p.velocity.y = Math.max(0, p.velocity.y)
  }
  private best(tool: string | null | undefined) { return tool ? `opal_${tool}` : null }
  /** Nobody digs across the map or a mountain in a second. */
  private fair(from: Who, i: number, seconds: number, more: number) {
    const p = from.player, { now } = this.ctx.time, seen = (from as unknown as { far?: { bare?: boolean; body?: { object: THREE.Object3D } } | null }).far?.body?.object.visible
    // Somebody who has just come hears many words at once, and does not see the others yet.
    if (this.ctx.room.quiet || now < this.calm || seen === false) return true
    const t = this.turn.get(from.n) ?? { dug: 0, built: 0, at: now }
    this.turn.set(from.n, t)
    const passed = Math.max(0, now - t.at); t.at = now; t.dug = Math.max(0, t.dug - passed * 1.6 * (this.o.speed ?? 1)); t.built = Math.max(0, t.built - passed * 8)
    if (seconds) t.dug += Math.min(seconds, 6); else t.built++
    if (t.dug > 9 || t.built > 24) return false
    // Where he was put a moment ago may not have come here yet.
    return !p || p.safe > 0 || this.world.center(...this.at(i), P).distanceTo(p.position) < (this.o.reach ?? 5) + 7 + more
  }

  // ---- The same everywhere ----------------------------------------------------------

  private partOf(x: number, y: number, z: number) { const [w, , d] = this.parts; return ((y >> 4) * d + (z >> 4)) * w + (x >> 4) }
  noted(x: number, y: number, z: number) { const p = this.partOf(x, y, z), { now } = this.ctx.time; this.moved.set(p, now); if (!this.since.has(p)) this.since.set(p, now) }
  /** The cells of a part, in one order: their numbers. */
  private *inside(part: number, from = 0, to = CELLS): Generator<[number, number]> {
    const [w, , d] = this.parts, [W, H, D] = this.size, px = (part % w) * PART, pz = (Math.floor(part / w) % d) * PART, py = Math.floor(part / (w * d)) * PART
    for (let o = from; o < to; o++) { const x = px + (o & 15), z = pz + ((o >> 4) & 15), y = py + (o >> 8); if (x < W && y < H && z < D) yield [o, (y * D + z) * W + x] }
  }
  /** The last cells that were dug or built, and with which word of the room. */
  private newest = new Map<number, number>()
  private get word() { return (this.ctx.room as unknown as { reached: number }).reached }
  private known(part: unknown): part is number { return Number.isInteger(part) && (part as number) >= 0 && (part as number) < this.parts[0] * this.parts[1] * this.parts[2] }
  private sum(part: number): number {
    if (!this.known(part)) return 0
    let h = 7
    for (const [o, i] of this.inside(part)) { const [id, meta] = this.is(i); if (id) h = (Math.imul(h ^ (id | (meta << 8) | (o << 16)), 0x01000193) >>> 0) ^ (h >>> 13) }
    return h & 0x7fffffff
  }
  private compare(a: number[]) { for (let k = 0; k + 1 < a.length; k += 2) if (this.known(a[k])) this.told.set(a[k]!, [a[k + 1]!, this.ctx.time.now]) }
  /** Called by the engine. */
  step(dt: number) {
    const { room, time, run } = this.ctx
    if (!room.playing || !run.active) return
    while (this.flight.length && time.now - this.flight[0]!.at > LOST) { const f = this.flight.shift()!; for (const [k] of [...this.truth]) this.settle(k); this.o.onLost?.(f.op === BUILD ? this.world.blocks.list[f.id]?.name ?? null : null, ...this.at(f.i)) }
    if ((this.tick -= dt) > 0) return
    this.tick = 0.5
    if (room.host) for (const p of [...this.owed].slice(0, 4)) this.mend(p)
    const still = [...this.moved].filter(([p, t]) => time.now - t > QUIET || (room.host && time.now - this.since.get(p)! > BUSY)).slice(0, 10).map(([p]) => p), out: number[] = []
    for (const p of still) {
      const s = this.sum(p); this.moved.delete(p); this.since.delete(p)
      // The host says how it is. Everybody else asks when it is not the same here, or when he has said nothing about it.
      if (room.host || !this.told.has(p) || this.told.get(p)![0] !== s) out.push(p, s)
      this.told.delete(p)
    }
    if (!room.host) for (const [p, [s, at]] of [...this.told].slice(0, 10)) if (!this.moved.has(p) || time.now - at > 2) { this.told.delete(p); const own = this.sum(p); if (own !== s) out.push(p, own) }
    if (out.length) room.send(room.host ? 'sums' : 'sum', out.slice(0, 40), room.host ? { brief: true } : { to: 'host' })
  }
  /** Tells everybody how a part is, as the cells that are not as they were made. */
  private mend(part: number) {
    if (!this.known(part)) return
    // Told a moment ago: whoever asks now gets it a little later, he may have asked for something newer.
    if ((this.mendAt.get(part) ?? -9) > this.ctx.time.now - 2) { this.owed.add(part); return }
    this.owed.delete(part)
    this.mendAt.set(part, this.ctx.time.now)
    const { fresh, freshMeta } = this.world.raw
    let from = 0, list: number[] = []
    const send = (to: number) => { this.ctx.room.send('mend', [part, from, to, this.word, ...list], { brief: true }); from = to; list = [] }
    for (const [o, i] of this.inside(part)) { const [id, meta] = this.is(i); if (id === fresh[i] && meta === freshMeta[i]) continue; list.push(o | (id << 12) | (meta << 20)); if (list.length >= 240) send(o + 1) }
    send(CELLS)
  }
  private mendAt = new Map<number, number>(); private owed = new Set<number>()
  /** Until then nothing is held against anybody: I have just come. */
  private calm = 0
  /** The chests of this world, once there are some. */
  chests: { readonly all: string[] } | null = null
  /** Parts that were put right, for tests. */
  mends = 0
  private mended(a: unknown) {
    if (!Array.isArray(a) || !a.every(Number.isInteger) || this.ctx.room.host) return
    const [part, from, to, word, ...list] = a as number[]
    if (!this.known(part) || from! < 0 || to! > CELLS) return
    // What was dug or built after the host has looked is newer than what he says.
    for (const [k, n] of this.newest) if (n <= word! || this.newest.size > 2000) this.newest.delete(k)
    const { fresh, freshMeta } = this.world.raw, now = new Map(list.map((v) => [v & 4095, [(v >> 12) & 255, (v >> 20) & 255] as const]))
    this.mends++
    for (const [o, i] of this.inside(part!, from, to)) {
      const [id, meta] = now.get(o) ?? [fresh[i]!, freshMeta[i]!], is = this.is(i)
      if (is[0] === id && is[1] === meta) continue
      if (this.newest.has(i)) { this.moved.set(part!, this.ctx.time.now); continue }
      if (this.truth.has(i)) this.truth.set(i, [id, meta]); else this.write(i, id, meta)
    }
  }

  // ---- Somebody comes late -----------------------------------------------------------

  /** Every changed cell: how far from the last one, what it is, its side. About three bytes each. */
  save(w: Writer) {
    const { cells, meta, fresh, freshMeta } = this.world.raw, at = w.n
    let n = 0, last = -1
    w.u32(0)
    for (let i = 0; i < cells.length; i++) {
      const [id, m] = this.truth.size ? this.is(i) : [cells[i]!, meta[i]!]
      if (id === fresh[i] && m === freshMeta[i]) continue
      let gap = i - last - 1; last = i; n++
      while (gap > 127) { w.u8((gap & 127) | 128); gap >>= 7 }
      w.u8(gap).u8(id).u8(m)
    }
    for (let k = 0; k < 4; k++) w.set(at + k, (n >> (k * 8)) & 255)
  }
  load(r: Reader) {
    const n = r.u32(), most = this.world.raw.cells.length, edits: number[] = []
    for (let k = 0, i = -1; k < n && !r.bad; k++) {
      let gap = 0, s = 0, b = 0
      do { b = r.u8(); gap |= (b & 127) << s; s += 7 } while (b & 128 && s < 28)
      i += gap + 1; const id = r.u8(), m = r.u8()
      if (i >= most) break
      if (this.world.blocks.list[id] || !id) edits.push(i, id + m * 256)
    }
    if (!r.bad) this.world.load(edits)
    this.calm = this.ctx.time.now + 3
  }
  /** A number for the whole world, for tests: two screens with the same number have the same world. */
  get hash() { let h = 0; for (let p = 0; p < this.parts[0] * this.parts[1] * this.parts[2]; p++) h = (Math.imul(h, 31) + this.sum(p)) | 0; return h }
  get waiting() { return this.flight.length }
  dispose() { if (this.world.link === this) this.world.link = null }
}

/** One world for everybody. In startRun, only when ctx.room.together. The game itself says what somebody gets for a block. */
export const shareWorld = (ctx: Ctx, world: BlockWorld, o: ShareOptions = {}): WorldShare => attach(ctx, new WorldShare(ctx, world, o))
