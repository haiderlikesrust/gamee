import * as THREE from 'three'
import { esc, ICON, short, svg } from '../engine/hud2'
import type { Ctx } from '../engine/types'
import { paintItem } from './drops'
import { ITEMS, labelOf, RECIPES, type ItemInfo, type Recipe } from './recipes'
import { Grid, lifeWorld } from './life'
import type { Paint } from './textures'
import { blockPicture } from './world'

// What the player carries: eight places in the bar at the bottom (seven on a phone, so a thumb hits them), more in the bag,
// and a list of things to make from them. The bag is a screen of the engine, so
// mouse, keys, gamepad, thumb and screen readers use it like every other menu.

export interface Stack { id: string; count: number; /** Times a tool was used. */ wear: number }
export interface InventoryOptions {
  /** Places altogether, the eight of the bar included. Default 32. */
  slots?: number
  /** Your own things, or changes to ready ones: { ruby: { name: 'Ruby', paint: (p) => p.rect(4, 4, 8, 8, '#e03050') } }. */
  items?: Record<string, ItemInfo & { paint?: Paint }>
  /** Replaces the ready recipes. To add some: [...RECIPES, { make: 'crown', from: { gold: 5 }, at: 'workbench' }]. */
  recipes?: readonly Recipe[]
  /** What the player begins with: { wood_pick: 1, bread: 3 }. */
  start?: Record<string, number>
  /** Key that opens the bag. Default E, on a gamepad Y, on a phone a button. */
  key?: string
  /** Button of a gamepad that opens it. Default 3, the upper one. */
  pad?: number
  /** Metres within which a workbench or a furnace counts. Default 5. */
  near?: number
}
interface Place { id: string; name: string; icon: string; count: number | undefined }

/** Places in the bar, and how many of a thing fit in one place. */
const BAR = 8, FULL = 50
/** Any kind of plank is good for a recipe with planks. */
const KINDS = ['plank', 'wood', 'wool']
const fits = (id: string, need: string) => id === need || (KINDS.includes(need) && id.endsWith(`_${need}`))
const NONE = 'px:none'
// An empty place has a picture too, also when nothing was ever put into the bag.
;(ICON as unknown as Record<string, string>)[NONE] = '<g/>'
/** A picture as an icon of the interface. step 1 to 8 adds a bar that shows how much is left of a tool. */
function iconOf(id: string, step = 0): string {
  const key = `px:${id}:${step}`, all = ICON as unknown as Record<string, string>
  all[key] ??= `<image href="${blockPicture(id, 64)}" width="24" height="24" style="image-rendering:pixelated"/>${step ? `<g stroke="none"><rect x="3" y="21" width="18" height="2.4" rx="1.2" fill="#12151c"/><rect x="3" y="21" width="${(18 * step) / 8}" height="2.4" rx="1.2" fill="${step > 4 ? '#63dba9' : step > 2 ? '#ffc94a' : '#ff7a6b'}"/></g>` : ''}`
  return key
}
export const pic = (id: string, size: number, step = 0) => svg((ICON as unknown as Record<string, string>)[iconOf(id, step)]!, size)

export class Inventory {
  readonly object = new THREE.Group()
  /** Places 0 to 7 are the bar. */
  readonly slots: (Stack | null)[]
  /** Place in the hand, 0 to 7. */
  selected = 0
  /** Called after anything changed. */
  onChange: (() => void) | null = null
  /** Called when the player throws something away. blockDrops sets it. */
  onDrop: ((name: string, count: number) => void) | null = null
  private readonly infos: Record<string, ItemInfo>; private readonly recipes: readonly Recipe[]
  private readonly places: Place[] = Array.from({ length: BAR }, (_, i) => ({ id: `s${i}`, name: 'Empty', icon: NONE, count: undefined }))
  private readonly how = { keep: true, wheel: true }; private readonly few: Place[] = this.places.slice(0, 7)
  private at = new Set<string>(); private card: HTMLElement | null = null; private picked = -1; private last = ''; private seen = new Map<HTMLElement, string>(); private voice: HTMLElement
  private readonly key: string; private readonly warm: string[]; private warmAt = performance.now() + 1500

  constructor(private ctx: Ctx, private o: InventoryOptions = {}) {
    for (const [name, i] of Object.entries(o.items ?? {})) if (i.paint) paintItem(name, i.paint)
    this.infos = { ...ITEMS }; for (const [k, i] of Object.entries(o.items ?? {})) this.infos[k] = { ...this.infos[k], ...i }
    this.recipes = o.recipes ?? RECIPES; this.slots = Array.from({ length: Math.max(BAR, o.slots ?? 32) }, () => null); this.key = o.key ?? 'KeyE'
    this.warm = [...new Set(this.recipes.flatMap((r) => [r.make, ...Object.keys(r.from)]))]
    const root = this.ctx.hud.root
    // Pixel pictures read best on dark panels.
    root.classList.add('cg-blocks', 'dark')
    if (!root.querySelector('style[data-craft]')) { const s = document.createElement('style'); s.dataset.craft = ''; s.textContent = CSS; root.appendChild(s) }
    this.voice = root.querySelector('.cg-craft-voice') ?? root.appendChild(Object.assign(document.createElement('div'), { className: 'cg-craft-voice' })); this.voice.setAttribute('role', 'status')
    ctx.input.bind('bag', { keys: [this.key], pad: [o.pad ?? 3], touch: 'Bag' })
    for (const [id, n] of Object.entries(o.start ?? {})) this.add(id, n)
    this.show()
  }

  // ---- What a game uses -----------------------------------------------------------

  /** Places of the bar. On a phone the last one is part of the bag. */
  get bar() { return this.ctx.input.touch ? this.few : this.places }
  /** Name of what the player holds, or null. */
  get held(): string | null { return this.slots[this.selected]?.id ?? null }
  /** Name, text, stack size and more about a thing. */
  info(id: string) { const i = this.infos[id]; return { ...i, name: i?.name ?? (id === 'coin' ? this.ctx.coin.symbol : labelOf(id)), text: i?.text ?? '', stack: this.stack(id) } }
  private stack(id: string) { const i = this.infos[id]; return i?.stack ?? (i?.uses ? 1 : FULL) }
  /** Puts things in. Returns how many did not fit, 0 when all did. */
  add(id: string, count = 1): number {
    const most = this.stack(id); let left = Math.floor(count)
    if (most > 1) for (const s of this.slots) if (s && left > 0 && s.id === id && s.count < most) { const n = Math.min(left, most - s.count); s.count += n; left -= n }
    for (let i = 0; i < this.slots.length && left > 0; i++) if (!this.slots[i]) { const n = Math.min(left, most); this.slots[i] = { id, count: n, wear: 0 }; left -= n }
    if (left < count) this.changed()
    return left
  }
  /** Names of things the game has added. */
  get names(): string[] { return [...new Set([...Object.keys(this.infos), ...this.warm])].filter((n) => !ITEMS[n]) }
  /** Takes out what lies in one place, a worn tool as worn as it is. */
  pull(i: number): Stack | null { const s = this.slots[i] ?? null; if (s) { this.slots[i] = null; this.changed() } return s }
  /** Puts in a whole stack with the wear it has. Returns how many did not fit. */
  give(s: Stack): number { const at = s.wear ? this.slots.indexOf(null) : -1; if (at < 0) return this.add(s.id, s.count); this.slots[at] = { ...s }; this.changed(); return 0 }
  /** Is there a place for one more? */
  room(id: string) { const most = this.stack(id); for (const s of this.slots) if (!s || (s.id === id && s.count < most)) return true; return false }
  /** Takes things out, from the hand first. Returns false and takes nothing when there are not enough. */
  take(id: string, count = 1): boolean { if (this.count(id) < count) return false; this.pay(id, count); this.changed(); return true }
  count(id: string): number { let n = 0; for (const s of this.slots) if (s?.id === id) n += s.count; return n }
  /** Can it be made now, here? */
  can(id: string): boolean { this.look(); return this.recipes.some((r) => r.make === id && this.able(r)) }
  /** Makes one and puts it into the bag. Returns false when something is missing. */
  make(id: string): boolean { this.look(); const r = this.recipes.find((x) => x.make === id && this.able(x)); return !!r && this.craft(r) }
  /** One use of the tool in the hand. It breaks when it is used up. Things without uses do not wear. */
  wear(times = 1) {
    const s = this.slots[this.selected], uses = s && this.infos[s.id]?.uses
    if (!s || !uses) return
    s.wear += times
    if (s.wear >= uses) { this.slots[this.selected] = null; this.ctx.audio.play('chop', { volume: 0.7 }); this.ctx.hud.toast(`${this.info(s.id).name} is worn out`) }
    this.changed()
  }
  /** Eats what is in the hand. Returns false when it is no food or the player is well. */
  eat(): boolean {
    const id = this.held, food = id ? this.infos[id]?.food : 0, p = this.ctx.player
    if (!id || !food || !p || p.dead || p.health >= p.maxHealth) return false
    p.heal(food); this.take(id); return true
  }
  /** Puts a place of the bar into the hand, 0 to 7. */
  select(i: number) { this.selected = i; this.ctx.hud.select(`s${i}`) }
  /** Takes a thing into the hand, from the bag too. Something without a use makes room for it. Returns false when there is none. */
  hold(id: string): boolean {
    const n = this.bar.length, at = this.slots.findIndex((s) => s?.id === id)
    if (at < 0) return false
    let to = at
    if (at >= n) {
      const plain = (s: Stack | null | undefined) => !s || (!this.infos[s.id]?.uses && !this.infos[s.id]?.food)
      to = this.slots.findIndex((s, i) => i < n && !s)
      for (let i = n - 1; to < 0 && i >= 0; i--) if (plain(this.slots[i])) to = i
      if (to < 0) to = this.selected
      const s = this.slots[to]!; this.slots[to] = this.slots[at]!; this.slots[at] = s; this.changed()
    }
    this.select(to)
    return true
  }
  clear() { this.slots.fill(null); this.changed() }
  /** Small enough to keep in a variable or to send. */
  save(): (readonly [string, number, number] | 0)[] { return this.slots.map((s) => (s ? ([s.id, s.count, s.wear] as const) : 0)) }
  load(data: readonly (readonly [string, number, number?] | 0 | null)[]) { for (let i = 0; i < this.slots.length; i++) { const d = data[i]; this.slots[i] = d ? { id: d[0], count: d[1], wear: d[2] ?? 0 } : null } this.changed() }

  // ---- Making -----------------------------------------------------------------------

  private stock(need: string) { let n = 0; for (const s of this.slots) if (s && fits(s.id, need)) n += s.count; return n }
  private able(r: Recipe) { if (r.at && !this.at.has(r.at)) return false; for (const k in r.from) if (this.stock(k) < r.from[k]!) return false; return true }
  /** Takes the exact thing first, then others of its kind. */
  private pay(id: string, count: number) {
    const from = (i: number, exact: boolean) => { const s = this.slots[i]; if (!s || count <= 0 || !(exact ? s.id === id : fits(s.id, id))) return; const n = Math.min(count, s.count); s.count -= n; count -= n; if (!s.count) this.slots[i] = null }
    for (const exact of [true, false]) { from(this.selected, exact); for (let i = this.slots.length - 1; i >= 0; i--) from(i, exact) }
  }
  private craft(r: Recipe): boolean {
    const before = this.save()
    for (const [k, n] of Object.entries(r.from)) this.pay(k, n)
    const left = this.add(r.make, r.count ?? 1)
    if (left > 0) { if (!this.onDrop) { this.load(before); return false } this.onDrop(r.make, left) }
    this.changed()
    return true
  }
  /** Finds a workbench and a furnace around the player. A world without blocks has them everywhere. */
  private look(open?: string) {
    const w = lifeWorld(), p = this.ctx.player, far = this.o.near ?? 5
    this.at.clear(); if (open) this.at.add(open)
    if (!w || !p) { for (const r of this.recipes) if (r.at) this.at.add(r.at); return }
    const g = new Grid(w), n = Math.ceil(far / g.cell), x = g.x(p.position.x), y = g.y(p.position.y + 0.5), z = g.z(p.position.z), want = new Set(this.recipes.map((r) => r.at))
    for (let j = -2; j <= 3; j++) for (let i = -n; i <= n; i++) for (let k = -n; k <= n; k++) { const b = w.get(x + i, y + j, z + k); if (b && want.has(b)) this.at.add(b) }
  }

  // ---- The bar -------------------------------------------------------------------------

  private changed() { this.show(); this.onChange?.(); if (this.card) this.sync() }
  /** How much is left of a tool, 1 to 8, 0 when it is new. */
  step(s: Stack) { const uses = this.infos[s.id]?.uses; return uses && s.wear > 0 ? Math.max(1, Math.ceil((1 - s.wear / uses) * 8)) : 0 }
  private show() { for (let i = 0; i < BAR; i++) { const s = this.slots[i], p = this.places[i]!; p.name = s ? this.info(s.id).name : 'Empty'; p.icon = s ? iconOf(s.id, this.step(s)) : NONE; p.count = s && s.count > 1 ? s.count : undefined } }
  /** Called by the engine. */
  update() {
    const { hud, run, input } = this.ctx
    // Draws the pictures ahead, so the first opening of the bag does not stutter. By the real clock, as a slow frame runs several updates.
    if (this.warm.length && performance.now() > this.warmAt) { iconOf(this.warm.pop()!); this.warmAt = performance.now() + 50 }
    if (!run.active) return
    const got = hud.bar(this.bar, this.how)
    if (got) this.selected = Number(got.id.slice(1))
    const now = `${this.selected}${got?.name}`
    // The name shows for a moment and leaves the view free.
    if (now !== this.last) { this.last = now; const e = this.ctx.hud.root.querySelector<HTMLElement>('.cg-barname'); if (e) { e.classList.remove('say'); void e.offsetWidth; e.classList.toggle('say', got?.name !== 'Empty') } }
    if (input.take('bag')) this.open()
  }

  // ---- The screen ----------------------------------------------------------------------

  /** How many times it was opened. */
  opened = 0
  /** Opens the bag. open('workbench') shows it as that workbench, for a game that opens it when the block is used. */
  open(station?: string) {
    if (this.ctx.hud.asking || !this.ctx.run.active) return
    this.look(station); this.picked = -1; this.seen.clear(); this.opened++
    let fresh = true
    this.ctx.hud.open({ kind: 'bag', draw: (e) => this.draw(e, station), press: (d) => this.press(d), key: (c) => this.typed(c), frame: () => { if (fresh) { fresh = false; if (!this.ctx.input.touch) this.ctx.hud.look(this.card?.querySelector('.make') ?? null) } }, leave: () => this.close(), auto: () => { const r = this.recipes.find((x) => this.able(x)); if (r && Math.random() < 0.7) this.craft(r); else this.close() } })
  }
  close() { if (!this.card) return; this.card = null; this.seen.clear(); this.ctx.audio.play('click', { volume: 0.6 }); this.ctx.hud.shut() }

  private draw(e: HTMLElement, station?: string) {
    e.classList.add('mid', 'dim')
    if (!this.card?.isConnected) {
      // What can be made comes first. The order then stays, so nothing moves under a finger.
      const rank = (r: Recipe) => (this.able(r) ? 0 : Object.keys(r.from).some((k) => this.stock(k) > 0) ? 1 : 2), order = this.recipes.map((r, i) => [rank(r), i] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1])
      const wide = this.bar.length, place = (i: number) => `<button type="button" class="slot" data-m="${i}"></button>`, name = station ? this.info(station).name : this.at.has('workbench') && lifeWorld() ? 'Bag and workbench' : 'Bag'
      e.innerHTML = `<div class="cg-card cg-craft"><div class="cg-head"><h2>${esc(name)}</h2><button type="button" class="icon" data-m="close" aria-label="Close">${svg(ICON.close)}</button></div><div class="two${order.length ? '' : ' bare'}">${order.length ? `<section aria-label="Make"><h3>Make</h3><div class="makes">${order.map(([, i]) => `<button type="button" class="make" data-m="r${i}"></button>`).join('')}</div></section>` : ''}<section class="own" aria-label="Your things"><h3>Bar</h3><div class="slots">${this.bar.map((_, i) => place(i)).join('')}</div><h3>Bag</h3><div class="slots">${this.slots.slice(wide).map((_, i) => place(i + wide)).join('')}</div><div class="more"></div></section></div></div>`
      this.card = e.firstElementChild as HTMLElement
    }
    this.sync()
  }
  /** Only what changed is written, so pictures do not flicker and the focus stays. */
  private put(b: HTMLElement, html: string, label: string, cls: string) {
    const all = `${html}|${label}|${cls}`
    if (this.seen.get(b) === all) return
    this.seen.set(b, all); b.innerHTML = html; if (label) b.setAttribute('aria-label', label); b.className = cls
  }
  private sync() {
    const c = this.card
    if (!c) return
    for (const b of c.querySelectorAll<HTMLElement>('.make')) {
      const r = this.recipes[Number(b.dataset.m!.slice(1))]!, ok = this.able(r), n = r.count ?? 1, name = this.info(r.make).name, needs: string[] = [], said: string[] = []
      for (const [k, need] of Object.entries(r.from)) { const have = this.stock(k), miss = have < need, label = this.info(k).name; needs.push(`<u class="${miss ? 'miss' : ''}">${pic(k, 22)}<span>${miss ? `${have}/${need}` : need}</span></u>`); said.push(`${need} ${label}${miss ? `, you have ${have}` : ''}`) }
      const away = r.at && !this.at.has(r.at) ? this.info(r.at).name : ''
      if (away) needs.push(`<u class="miss">${pic(r.at!, 22)}<span>stand near</span></u>`)
      this.put(b, `<i>${pic(r.make, 44)}${n > 1 ? `<em class="num">${n}</em>` : ''}</i><span><b>${esc(name)}</b><span class="needs num">${needs.join('')}</span></span>`, `Make ${n > 1 ? `${n} ` : ''}${name}. Needs ${said.join(', ')}.${away ? ` Only near a ${away}.` : ''}`, `make${ok ? '' : ' no'}`)
      b.setAttribute('aria-disabled', String(!ok))
    }
    for (const b of c.querySelectorAll<HTMLElement>('.slot')) {
      const i = Number(b.dataset.m), s = this.slots[i], on = i === this.picked
      this.put(b, `${s ? pic(s.id, 40, this.step(s)) : ''}${s && s.count > 1 ? `<em class="num">${short(s.count)}</em>` : ''}${i < this.bar.length && !this.ctx.input.touch ? `<kbd>${i + 1}</kbd>` : ''}`, `${i < this.bar.length ? `Bar ${i + 1}: ` : ''}${s ? `${this.info(s.id).name}${s.count > 1 ? `, ${s.count}` : ''}` : 'Empty'}`, `slot${s ? '' : ' none'}${on ? ' sel' : ''}${i === this.selected ? ' hand' : ''}`)
      b.setAttribute('aria-pressed', String(on))
    }
    const s = this.slots[this.picked], more = c.querySelector<HTMLElement>('.more')!, i = s && this.info(s.id), touch = this.ctx.input.touch
    this.put(more, s && i ? `<div><b>${esc(i.name)}</b><p>${esc(i.text || (i.uses ? `Good for ${i.uses - s.wear} more uses.` : touch ? 'Now tap a place for it.' : 'Now press a place for it.'))}</p></div>${s.count > 1 ? '<button type="button" data-m="half">Take half</button>' : ''}${this.onDrop ? '<button type="button" data-m="drop">Drop</button>' : ''}` : `<p>${touch ? 'Tap a thing, then tap a place to move it.' : 'Press a thing, then a place to move it. Keys 1 to 8 send it to the bar.'}</p>`, '', 'more')
  }
  private say(text: string) { this.voice.textContent = text }
  private press(d: string) {
    const { audio } = this.ctx
    if (d === 'close') { this.close(); return }
    if (d === 'half') { const s = this.slots[this.picked], to = this.slots.indexOf(null); if (!s || to < 0) { audio.play('deny'); return } const n = Math.floor(s.count / 2); s.count -= n; this.slots[to] = { id: s.id, count: n, wear: 0 }; this.picked = to; audio.play('click', { volume: 0.5 }); this.changed(); this.focus(to); return }
    if (d === 'drop') { const s = this.slots[this.picked]; if (!s) return; const was = this.picked; this.slots[was] = null; this.picked = -1; this.onDrop?.(s.id, s.count); audio.play('swing', { volume: 0.5 }); this.say(`Dropped ${this.info(s.id).name}`); this.changed(); this.focus(was); return }
    if (d[0] === 'r') {
      const r = this.recipes[Number(d.slice(1))]!, b = this.card?.querySelector<HTMLElement>(`[data-m="${d}"]`), name = this.info(r.make).name, ok = this.able(r) && this.craft(r)
      b?.classList.remove('yes', 'deny'); if (b) void b.offsetWidth; b?.classList.add(ok ? 'yes' : 'deny')
      if (ok) { audio.play('pickup', { volume: 0.6, pitch: 0.8 }); this.say(`Made ${r.count ?? 1} ${name}. You have ${this.count(r.make)}.`) } else { audio.play('deny', { volume: 0.6 }); this.say(this.able(r) ? 'The bag is full.' : `Something is missing for ${name}.`) }
      return
    }
    const k = Number(d)
    if (this.picked < 0) { if (!this.slots[k]) return; this.picked = k } else { if (k !== this.picked) this.shift(this.picked, k); this.picked = -1 }
    audio.play('click', { volume: 0.5 }); this.changed()
  }
  private focus(i: number) { const e = this.card?.querySelector<HTMLElement>(`[data-m="${i}"]`); if (e && !this.ctx.input.touch) e.focus({ preventScroll: true }) }
  /** Moves a stack. The same thing adds up, anything else changes places. */
  private shift(a: number, b: number) {
    const x = this.slots[a]!, y = this.slots[b], most = x ? this.stack(x.id) : 0
    if (y && x.id === y.id && y.count < most) { const n = Math.min(x.count, most - y.count); y.count += n; x.count -= n; if (!x.count) this.slots[a] = null } else { this.slots[a] = y ?? null; this.slots[b] = x }
  }
  private typed(code: string): boolean {
    if (code === this.key || code === 'KeyE' || code === 'KeyI' || code === 'KeyB' || code === 'Tab') { this.close(); return true }
    const n = /^Digit([1-8])$/.exec(code)
    if (!n) return false
    const at = this.picked >= 0 ? this.picked : Number((document.activeElement as HTMLElement | null)?.closest<HTMLElement>('.slot')?.dataset.m ?? -1), to = Number(n[1]) - 1
    if (at >= 0 && at !== to && this.slots[at]) { this.shift(at, to); this.picked = -1; this.ctx.audio.play('click', { volume: 0.5 }); this.changed() }
    return true
  }
  dispose() { this.card = null; this.object.removeFromParent() }
}

const CSS = /* css */ `
.cg-pick i svg:has(image){width:42px;height:42px}.cg.touch .cg-pick i svg:has(image){width:36px;height:36px}
.cg-blocks:not(.touch) .cg-pick{width:56px;height:56px;border-radius:15px}
.cg-blocks .cg-pick em{top:auto;bottom:4px;right:6px;font-size:14px;text-shadow:0 0 3px var(--sunk),0 0 3px var(--sunk)}
.cg-blocks .cg-barname{opacity:0}.cg-blocks .cg-barname.say{animation:cg-say 2.4s both}@keyframes cg-say{0%{opacity:0}8%,75%{opacity:1}100%{opacity:0}}
.cg-craft-voice{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.cg .cg-craft{width:min(1000px,100%);display:flex;flex-direction:column;overflow:hidden;padding:26px 28px 28px}
.cg-craft .cg-head{margin-bottom:14px}.cg-craft h3{font-size:14px;font-weight:650;color:var(--ink2);margin:0 0 8px}.cg-craft .slots+h3{margin-top:14px}
.cg-craft .two{display:grid;grid-template-columns:minmax(0,9fr) minmax(0,11fr);grid-template-rows:minmax(0,1fr);gap:28px;min-height:0;height:452px}
.cg-craft section{min-height:0;display:flex;flex-direction:column}.cg-craft .makes{overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;touch-action:pan-y;display:grid;gap:7px;align-content:start;margin:-4px;padding:4px 10px 4px 4px}
.cg .cg-craft .make{min-height:64px;padding:7px 14px 7px 9px;justify-content:flex-start;gap:12px;text-align:left;border-radius:17px;white-space:normal}
.cg-craft .make i{position:relative;flex:none;font-style:normal;line-height:0}.cg-craft em{position:absolute;right:-3px;bottom:0;font-style:normal;font-size:14px;line-height:1;font-weight:700;color:var(--ink);text-shadow:0 0 3px var(--sunk),0 0 3px var(--sunk),0 0 2px var(--sunk)}
.cg-craft .make>span{display:grid;gap:3px;min-width:0}.cg-craft .make b{font-size:16px;line-height:1.15}.cg-craft .needs{display:flex;flex-wrap:wrap;gap:3px 12px}.cg-craft u{display:inline-flex;align-items:center;gap:4px;text-decoration:none;font-size:14px;color:var(--ink2);line-height:1}
.cg-craft u.miss{color:var(--bad)}.cg .cg-craft .make.no{background:transparent;box-shadow:inset 0 0 0 1.5px var(--sunk)}.cg-craft .make.no i,.cg-craft .make.no b{opacity:.55}
.cg-craft .yes i{animation:cg-made .32s var(--ease)}@keyframes cg-made{40%{transform:translateY(-5px) scale(1.18)}}.cg-craft .deny{animation:cg-not .26s}@keyframes cg-not{25%{transform:translateX(-4px)}75%{transform:translateX(4px)}}
.cg-craft .slots{display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:6px}
.cg .cg-craft .slot{position:relative;aspect-ratio:1;min-height:0;height:auto;padding:0;border-radius:14px}.cg .cg-craft .slot.none{background:color-mix(in srgb,var(--sunk) 55%,transparent)}.cg-craft .slot em{right:5px;bottom:4px}
.cg-craft .slot kbd{position:absolute;left:4px;top:4px;min-width:0;height:auto;padding:0;background:none;font-size:11px;color:var(--ink3)}.cg .cg-craft .slot.hand{box-shadow:inset 0 0 0 2px var(--ink3)}.cg .cg-craft .slot.sel{background:var(--sunk2);box-shadow:inset 0 0 0 3px var(--a)}
.cg-craft .more{display:flex;align-items:center;gap:9px;margin-top:auto;min-height:62px;padding-top:12px}.cg-craft .more>div{flex:1;min-width:0}.cg-craft .more b{font-size:17px}.cg-craft .more p{font-size:14.5px;line-height:1.35}
@media (max-width:1000px),(max-height:620px){.cg-craft .two{height:auto}}
.cg .cg-craft:has(.bare){width:min(660px,100%);height:auto}.cg-craft .chest section+section{margin-top:4px}.cg-craft .two.bare{grid-template-columns:minmax(0,1fr);grid-template-rows:auto;height:auto}
@media (max-height:620px) and (min-width:561px){.cg .cg-craft{padding:14px 18px 16px;height:100%}.cg-craft .cg-head{margin-bottom:6px}.cg-craft .cg-head h2{font-size:22px}.cg-craft .two{flex:1;gap:18px}.cg-craft .own{overflow:auto}.cg-craft .slots{gap:5px}.cg-craft h3{margin-bottom:5px}.cg-craft .slots+h3{margin-top:9px}.cg-craft .more{min-height:52px;padding-top:8px}}
@media (max-width:700px) and (min-height:561px){.cg .cg-craft{padding:18px;height:100%}.cg-craft .two{flex:1;grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr) auto;gap:16px}.cg-craft .slots{grid-template-columns:repeat(7,minmax(0,1fr))}.cg-craft .makes{grid-template-columns:repeat(2,minmax(0,1fr))}.cg .cg-craft .make{gap:8px;padding:8px;height:auto;min-height:80px}.cg-craft .make i svg{width:36px;height:36px}.cg-craft .make b{font-size:14.5px}.cg-craft u{font-size:13px}.cg-craft .needs{gap:3px 8px}.cg-craft .cg-head{margin-bottom:10px}}
@media (max-height:520px) and (min-width:561px){.cg-blocks.touch .cg-bc>.cg-picks{gap:2px;padding:4px;border-radius:15px}.cg.cg-blocks.touch .cg-pick{width:clamp(38px,calc((100vw - 516px)/7),54px);height:48px;border-radius:11px}.cg.cg-blocks.touch .cg-pick i svg:has(image){width:32px;height:32px}.cg-blocks .cg-pick em{right:3px}}
@media (max-width:560px){.cg-blocks.touch .cg-prompt{top:auto;bottom:calc(var(--bc,0px) - 30px)}.cg-blocks.touch:has(.cg-prompt:not([hidden])) .cg-barname{visibility:hidden}.cg-blocks.touch .cg-bc>.cg-picks{gap:3px;padding:4px;border-radius:16px;width:calc(100vw - 24px)}.cg.cg-blocks.touch .cg-pick{flex:1 1 0;width:auto;min-width:0;height:50px;border-radius:12px}.cg.cg-blocks.touch .cg-pick i svg:has(image){width:32px;height:32px}.cg-blocks .cg-pick em{right:3px}}
`

/** What the player carries. bag = inventory(ctx, { start: { wood_pick: 1 } }) in startRun. */
export const inventory = (ctx: Ctx, o: InventoryOptions = {}) => ctx.add(new Inventory(ctx, o))
