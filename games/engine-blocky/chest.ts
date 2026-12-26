import { esc, ICON, short, svg } from '../engine/hud2'
import type { Seat } from '../engine/room'
import type { Player } from '../engine/players'
import type { Ctx } from '../engine/types'
import type { Reader, Writer } from '../engine/wire'
import type { Inventory, Stack } from './craft-ui'
import { pic } from './craft-ui'
import type { Drops } from './drops'
import { namesOf, type Names } from './names'
import { attach } from './part'
import type { BlockWorld } from './world'

// Chests that hold things. With others in the world a chest is for everybody: what one puts in the other can take out. Two
// who reach for the same thing at once are told by the order of the room who has it, so nothing is there twice.

export interface ChestOptions {
  bag: Inventory
  /** Where the things of a chest fall when somebody breaks it. */
  drops?: Drops
  /** What lies in a chest that belongs to the land, by its cell. */
  loot?: (x: number, y: number, z: number) => Record<string, number> | null | undefined
  /** Somebody opens a chest for the first time. from.me: the player here. */
  onOpened?: (x: number, y: number, z: number, from: Seat<Player>) => void
}
const PLACES = 16
type Box = (Stack | null)[]

export class Chests {
  private boxes = new Map<number, Box>(); private names: Names; private card: HTMLElement | null = null; private cell = -1; private seen = new Map<HTMLElement, string>(); private opened = new Set<number>()
  constructor(private ctx: Ctx, private world: BlockWorld, private o: ChestOptions) {
    const { room } = ctx
    this.names = namesOf(world, o.bag.names)
    if (world.link) world.link.chests = this
    room.on('chest-open', (i: number, from) => { if (this.there(i) && !this.opened.has(i)) { this.box(i); this.opened.add(i); o.onOpened?.(...this.at(i), from) }; this.sync() })
    room.on('chest-put', (a: number[], from) => {
      if (!Array.isArray(a)) return
      const [i, item, count, wear] = a, name = this.names.at(item)
      if (!a.every(Number.isFinite) || !name || !(count! >= 1 && count! <= 999)) return
      const s = { id: name, count: Math.floor(count!), wear: Math.max(0, Math.min(65_535, wear ?? 0)) }, left = this.there(i) ? this.fill(this.box(i!), s) : s.count
      if (left && from.me) this.back({ ...s, count: left })
      this.sync()
    })
    room.on('chest-take', (a: number[], from) => {
      if (!Array.isArray(a) || !this.there(a[0])) return
      const box = this.box(a[0]), s = box[a[1]!]
      // Somebody else had it first.
      if (!s || this.names.of(s.id) !== a[2]) { if (from.me) ctx.audio.play('deny', { volume: 0.4 }); this.sync(); return }
      box[a[1]!] = null
      if (from.me) this.back(s)
      this.sync()
    })
  }
  private at(i: number): [number, number, number] { const [w, , d] = this.world.size; return [i % w, Math.floor(i / (w * d)), Math.floor(i / w) % d] }
  private valid(i: unknown): i is number { return Number.isInteger(i) && this.world.get(...this.at(i as number)) === 'chest' }
  /** The same for everybody: what I have just dug or built here does not count before it comes back. Otherwise what lies in it would be there for some and not for others. */
  private there(i: unknown): i is number { const { link } = this.world; return link ? Number.isInteger(i) && (i as number) >= 0 && link.agreed(i as number) === 'chest' : this.valid(i) }
  private box(i: number): Box {
    let b = this.boxes.get(i)
    if (!b) { this.boxes.set(i, (b = Array.from({ length: PLACES }, () => null))); for (const [id, count] of Object.entries(this.o.loot?.(...this.at(i)) ?? {})) this.fill(b, { id, count, wear: 0 }) }
    return b
  }
  private fill(b: Box, s: Stack): number {
    const most = this.o.bag.info(s.id).stack; let left = s.count
    if (most > 1) for (const x of b) if (x && x.id === s.id && x.count < most && left > 0) { const n = Math.min(left, most - x.count); x.count += n; left -= n }
    for (let k = 0; k < b.length && left > 0; k++) if (!b[k]) { const n = Math.min(left, most); b[k] = { id: s.id, count: n, wear: s.wear }; left -= n }
    return left
  }
  /** What does not fit anywhere lies on the ground. */
  private back(s: Stack) { const left = this.o.bag.give(s), p = this.ctx.player; if (left && p) this.o.drops?.pop(s.id, p.position, left) }

  /** Whether the chest in this cell was opened by anybody. */
  used(x: number, y: number, z: number) { return this.opened.has(this.world.index(x, y, z)) }
  /** Somebody has broken the chest: what was in it lies there. Every screen calls it, see ShareOptions.onSet. */
  broken(x: number, y: number, z: number) {
    const i = this.world.index(x, y, z), b = this.boxes.get(i) ?? null, at = this.world.center(x, y, z)
    if (b) this.boxes.delete(i); else if (this.o.loot?.(x, y, z) && !this.opened.has(i)) { this.opened.add(i); for (const [id, n] of Object.entries(this.o.loot(x, y, z)!)) this.o.drops?.lay(id, n, at) }
    for (const s of b ?? []) if (s) this.o.drops?.lay(s.id, s.count, at)
    if (this.cell === i) this.close()
  }
  open(x: number, y: number, z: number) {
    const { hud, run, room } = this.ctx, i = this.world.index(x, y, z)
    if (hud.asking || !run.active || !this.valid(i)) return
    this.cell = i; this.seen.clear(); this.ctx.audio.play('chest', { volume: 0.7 }); room.send('chest-open', i)
    hud.open({ kind: 'bag', draw: (e) => this.draw(e), press: (d) => this.press(d), key: (c) => { if (!['KeyE', 'KeyQ', 'Tab', 'KeyB', 'KeyI'].includes(c)) return false; this.close(); return true }, frame: () => { if (this.card && !this.valid(this.cell)) this.close() }, leave: () => this.close(), auto: () => this.close() })
  }
  close() { if (this.cell < 0) return; this.cell = -1; this.card = null; this.seen.clear(); this.ctx.audio.play('click', { volume: 0.6 }); this.ctx.hud.shut() }
  private draw(e: HTMLElement) {
    e.classList.add('mid', 'dim')
    if (!this.card?.isConnected) {
      const { bag } = this.o, wide = bag.bar.length, place = (i: number, k: string) => `<button type="button" class="slot" data-m="${k}${i}"></button>`, all = Array.from({ length: PLACES }, (_, i) => place(i, 'c')).join('')
      e.innerHTML = `<div class="cg-card cg-craft"><div class="cg-head"><h2>Chest</h2><button type="button" class="icon" data-m="close" aria-label="Close">${svg(ICON.close)}</button></div><div class="two bare chest"><section aria-label="In the chest"><h3>${this.ctx.room.together ? 'For everybody' : 'In the chest'}</h3><div class="slots">${all}</div></section><section class="own" aria-label="Your things"><h3>Bar</h3><div class="slots">${bag.bar.map((_, i) => place(i, 'b')).join('')}</div><h3>Bag</h3><div class="slots">${bag.slots.slice(wide).map((_, i) => place(i + wide, 'b')).join('')}</div><p class="more">${this.ctx.input.touch ? 'Tap' : 'Press'} a thing to move it to the other side.</p></section></div></div>`
      this.card = e.firstElementChild as HTMLElement
    }
    this.sync()
  }
  private sync() {
    if (!this.card || this.cell < 0) return
    const box = this.box(this.cell), { bag } = this.o
    for (const b of this.card.querySelectorAll<HTMLElement>('.slot')) {
      const k = b.dataset.m!, s = (k[0] === 'c' ? box : bag.slots)[Number(k.slice(1))], key = s ? `${s.id} ${s.count} ${s.wear}` : ''
      if (this.seen.get(b) === key) continue
      this.seen.set(b, key); b.innerHTML = s ? `${pic(s.id, 40, bag.step(s))}${s.count > 1 ? `<em class="num">${short(s.count)}</em>` : ''}` : ''; b.className = `slot${s ? '' : ' none'}`
      b.setAttribute('aria-label', s ? `${k[0] === 'c' ? 'Take' : 'Put in'} ${esc(bag.info(s.id).name)}${s.count > 1 ? `, ${s.count}` : ''}` : 'Empty')
    }
  }
  private press(d: string) {
    const { bag } = this.o, { room, audio } = this.ctx
    if (d === 'close') { this.close(); return }
    const i = Number(d.slice(1)), box = this.box(this.cell)
    if (d[0] === 'c') { const s = box[i]; if (!s) return; if (!bag.room(s.id)) { audio.play('deny', { volume: 0.5 }); this.ctx.hud.toast('Your bag is full'); return } room.send('chest-take', [this.cell, i, this.names.of(s.id)]) }
    else { const s = bag.pull(i); if (!s) return; room.send('chest-put', [this.cell, this.names.of(s.id), s.count, s.wear]) }
    audio.play('click', { volume: 0.5 }); this.sync()
  }
  save(w: Writer) {
    w.u16(this.opened.size); for (const i of this.opened) w.u32(i)
    const l = [...this.boxes]; w.u16(l.length)
    for (const [i, b] of l) { w.u32(i); for (const s of b) { w.u8(s ? this.names.of(s.id) : 0); if (s) w.u16(s.count).u16(s.wear) } }
  }
  load(r: Reader) {
    this.boxes.clear(); this.opened.clear()
    for (let n = r.u16(); n > 0 && !r.bad; n--) this.opened.add(r.u32())
    for (let n = r.u16(); n > 0 && !r.bad; n--) { const i = r.u32(), b: Box = []; for (let k = 0; k < PLACES; k++) { const id = this.names.at(r.u8()); b.push(id ? { id, count: r.u16(), wear: r.u16() } : null) } this.boxes.set(i, b) }
  }
  /** All that lies in chests, for tests. */
  get all() { return [...this.boxes].sort((a, b) => a[0] - b[0]).map(([i, b]) => [i, ...b.map((s) => (s ? `${s.id} ${s.count}` : ''))].join()) }
  dispose() { this.card = null }
}

/** Chests with things in them. In startRun, after the bag. */
export const blockChests = (ctx: Ctx, world: BlockWorld, o: ChestOptions): Chests => attach(ctx, new Chests(ctx, world, o))
