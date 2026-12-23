import { THREE, flatDistance } from '@coinop/engine'
import { TOWERS, describe, perSecond, towerOf } from './towers.js'
import { FOES } from './foes.js'
import { FIRST_X, FORKED, GATE, HEAD_AT, ROAD_WIDTH, WAGON, height, slopeAt, toStream } from './map.js'
import { Ring } from './rings.js'
import { bestCell } from './spots.js'
import { ink } from './tone.js'

// Everything the player presses and reads. The bar at the bottom shows either the
// posts to build, or what the chosen post can become. The first press shows, the second pays.

const HERE = new THREE.Vector3(), many = (kind, n) => `${n} ${FOES[kind].name}${n === 1 ? '' : 's'}`
const ROCKS = 'bomb', HORN = 'wind'
const ROAD = { upper: 'upper road', lower: 'lower road', both: 'both roads' }

export class Panel {
  constructor(ctx, g) {
    Object.assign(this, { ctx, g, ring: new Ring(ctx, '#ffe2a6'), after: new Ring(ctx, '#9fe6b0', 0.08) })
    const { input } = ctx
    // Letters move the view when zoomed in, arrows walk over the grass.
    for (const [a, k, pad] of [['up', 'KeyW', 12], ['down', 'KeyS', 13], ['left', 'KeyA', 14], ['right', 'KeyD', 15]]) input.bind(a, { keys: [k], pad: [pad] })
    input.bind('cellUp', { keys: ['ArrowUp'] }).bind('cellDown', { keys: ['ArrowDown'] }).bind('cellLeft', { keys: ['ArrowLeft'] }).bind('cellRight', { keys: ['ArrowRight'] }).bind('place', { keys: ['Enter'] }).bind('early', { keys: ['Space'] })
    // With a mouse the bar holds these three and binds their keys. A tablet can have a keyboard too.
    const keys = (k) => (input.touch ? { keys: [k] } : {})
    input.bind('rockPad', { pad: [4], touch: 'Rocks', ...keys('KeyQ') }).bind('hornPad', { pad: [5], touch: 'Horn', ...keys('KeyE') }).bind('fastPad', { pad: [11], touch: 'Fast', ...keys('KeyF') })
    this.layout(); this.reset()
  }
  /** Fits what is read to the window. Runs again when a phone is turned. */
  layout() {
    const { hud, input, renderer } = this.ctx
    // A phone on its side has room for a fourth round button, but not for the wide one.
    this.slim = input.touch && renderer.width > renderer.height && renderer.height < 600
    if (this.slim && !this.next) { this.next = true; input.bind('early', { touch: 'Next' }) }
    // On a small upright phone the row above the round buttons says which wave it is.
    this.small = input.touch && !this.slim && renderer.height < 720
    if (this.slim) { hud.turn(null); hud.stat('gate', 'Gate', null) }
    if (this.small) hud.stat('wave', 'Wave', null)
    this.key = ''
  }
  reset() {
    // On a phone these three have round buttons of their own.
    this.skills = [{ id: 'rock', name: 'Rockfall. Then click the road', icon: ROCKS, color: ink(this.ctx.theme, '#e3c08e'), key: 'Q' }, { id: 'horn', name: 'Horn. Every post works twice as fast', icon: HORN, color: ink(this.ctx.theme, '#f0c96a'), key: 'E' }, { id: 'fast', name: 'Fast forward', icon: 'clock', color: ink(this.ctx.theme, '#b9cbd6'), key: 'F' }]
    Object.assign(this, { post: null, asked: null, spot: null, cursor: null, aiming: false, step_: 0, key: '', items: [], shownFree: false, notes: [], still: true }); this.ring.hide(); this.after.hide()
  }

  step(dt) {
    const { ctx, g } = this, { hud, input, pointer } = ctx
    this.dropped = false; this.numbers()
    this.powers()
    const got = hud.bar(this.list(), { money: Math.floor(g.supplies) })
    this.choose(got)
    this.keys()
    if (pointer.alt) this.letGo()
    if (this.aiming && pointer.tapped && pointer.ground) this.drop(pointer.ground)
    const cell = g.board.tapped ?? (input.pressed('place') ? this.cursor ?? g.hint : null)
    if (cell && !(this.overWagon && !this.cursor)) this.tap(cell)
    this.rings(got)
    this.signs(dt)
    this.call()
  }

  // ---- Bar --------------------------------------------------------------------

  list() {
    const { g } = this, { posts } = g, p = this.post, v = posts.gifts, k = posts.perks
    const key = `${p ? `${posts.list.indexOf(p)}${p.type.id}${p.branch}${p.step}${g.refund()}` : 'build'}|${v.damage}${v.speed}${v.reach}${v.price}${k.damage}${k.speed}`
    if (key === this.key) return this.items
    this.key = key
    if (!p) return (this.items = [...TOWERS.map((t) => ({ id: t.id, name: `${describe(t, null, 0, posts.preview(t, null, 0), this.ctx.input.touch)}`, icon: t.icon, color: ink(this.ctx.theme, t.color), cost: posts.price(t) })), ...(this.ctx.input.touch ? [] : this.skills)])
    const step = (b) => {
      const cost = posts.stepPrice(p, b), t = p.type[b]
      if (cost === null) return { id: b, name: p.branch === b ? `${t.name}. Finished` : `${t.name}. Closed, this post took the other way`, icon: t.icon, color: ink(this.ctx.theme, p.type.color), disabled: true }
      return { id: b, name: `${describe(p.type, b, p.step + 1, posts.preview(p.type, b, p.step + 1), this.ctx.input.touch, this.slim)}`, icon: t.icon, color: ink(this.ctx.theme, p.type.color), cost }
    }
    return (this.items = [step('a'), step('b'), { id: 'sell', name: `Take it down for ${Math.round(p.spent * g.refund())} supplies`, icon: 'box', count: Math.round(p.spent * g.refund()), key: 'X' }, { id: 'back', name: 'Back to all posts', icon: 'door', key: 'B' }])
  }
  /** got: the item that is lit. When a lit item goes out by itself, it was pressed again. */
  choose(got) {
    const id = got?.id ?? null, was = this.asked
    if (id === was) return
    this.asked = id
    if (id === 'back') return this.letGo()
    if (id === 'rock' || id === 'horn' || id === 'fast') { this.ctx.hud.select(null); this.asked = null; return this[id]() }
    if (id) { this.aiming = false; return }
    this.pay(was)
  }
  /** The second press. */
  pay(id) {
    this.ctx.hud.select(null); this.asked = null
    if (id === 'a' || id === 'b') this.g.improve(this.post, id)
    else if (id === 'sell') { this.g.sell(this.post); this.post = null }
    else if (this.spot && towerOf(id)) { this.g.build(id, this.spot); this.spot = null }
  }
  /** Takes everything off the grass when a run is over. */
  close() { this.ring.hide(); this.after.hide(); for (const k of ['free', 'spot', 'cursor', 'no', 'hint']) this.g.board.mark(k, null); this.shownFree = false }
  letGo() { this.ctx.hud.select(null); Object.assign(this, { asked: null, post: null, spot: null, aiming: false }) }

  // ---- Valley ------------------------------------------------------------------

  tap(cell) {
    const { g, ctx } = this
    if (this.dropped) return
    if (this.aiming) return this.drop(cell)
    const post = cell.data?.post
    if (post) {
      // A press on the chosen post itself pays too: the only way with a gamepad.
      if (post === this.post) return this.asked ? this.pay(this.asked) : undefined
      ctx.hud.select(null); Object.assign(this, { asked: null, post, spot: null }); ctx.audio.play('click'); return
    }
    if (cell.blocked) { if (this.post) this.letGo(); else if (this.asked) ctx.audio.play('deny', { volume: 0.5 }); return }
    if (this.asked && !this.post) return void g.build(this.asked, cell)
    if (this.post) return this.letGo()
    this.spot = this.spot === cell ? null : cell; ctx.audio.play('click', { volume: 0.5 })
  }
  /** Rocks fall on the road. A press beside it means the road next to it. */
  drop(p) { const { g } = this, at = this.onRoad(p); this.aiming = false; this.dropped = true; if (g.powers.fall(at)) g.rocks++ }
  onRoad(p) {
    let best = null, d = ROAD_WIDTH * 0.6
    for (const road of [this.g.roads.upper, this.g.roads.lower]) { const n = road.nearest(p.x, p.z); if (n.distance <= ROAD_WIDTH * 0.6) return { x: p.x, z: p.z }; if (!best || n.distance < d) { d = n.distance; best = road.point(n.progress, 0, new THREE.Vector3()) } }
    return { x: best.x, z: best.z }
  }
  /** Arrow keys walk over the grass the way they look on the screen. They step over the road, unless the rockfall is aimed at it. */
  keys() {
    const { input, pointer } = this.ctx, b = this.g.board
    const dx = (input.pressed('cellRight') ? 1 : 0) - (input.pressed('cellLeft') ? 1 : 0), dy = (input.pressed('cellDown') ? 1 : 0) - (input.pressed('cellUp') ? 1 : 0)
    if (pointer.pressed) this.cursor = null
    if (!dx && !dy) return
    const c = this.cursor ?? this.g.hint ?? this.g.posts.list.at(-1)?.cell ?? b.get(8, 4), [mx, mz] = this.g.tall ? [-dy, dx] : [dx, dy]
    const good = (q) => this.aiming || !q.blocked || q.data?.post
    let to = null
    for (let i = 1; i < 16 && !to; i++) for (const off of [0, 1, -1]) { const q = b.get(c.c + mx * i + (mx ? 0 : off), c.r + mz * i + (mz ? 0 : off)); if (q && good(q)) { to = q; break } }
    this.cursor = to ?? c
  }
  /** Q, E, F and the round buttons on a phone. On a computer the bar binds the same keys. */
  powers() {
    const { ctx, g } = this, { input } = ctx, [rock, horn, fast] = this.skills
    rock.cool = g.powers.rockCool; horn.cool = g.powers.hornCool; fast.count = g.pace > 1 ? g.pace : undefined
    if (input.pressed('rockPad')) this.rock()
    if (input.pressed('hornPad')) this.horn()
    if (input.pressed('fastPad')) this.fast()
  }
  rock() { const { ctx, g } = this; if (g.powers.rockCool > 0) return ctx.audio.play('deny', { volume: 0.5 }); this.spot = this.post = null; this.aiming = !this.aiming; ctx.hud.select(null); this.asked = null }
  horn() {
    const { ctx, g } = this
    // Blown at an empty valley it would only be lost.
    if (!g.army.count && !g.powers.hornCool) { ctx.audio.play('deny', { volume: 0.5 }); return ctx.hud.toast('Blow it when the army is here', { seconds: 1.4 }) }
    if (g.powers.blow()) g.horns++; else ctx.audio.play('deny', { volume: 0.5 })
  }
  fast() { const { ctx, g } = this; g.pace = g.pace >= ctx.params.fastest ? 1 : g.pace + 1; ctx.hud.toast(g.pace === 1 ? 'Normal speed' : `${g.pace} times as fast`, { seconds: 1.1 }) }

  // ---- What is read ---------------------------------------------------------------

  numbers() {
    const { ctx, g } = this, { hud } = ctx, w = g.waves, last = ctx.params.waves
    hud.stat('supplies', 'Supplies', Math.floor(g.supplies)); if (!this.slim) hud.stat('gate', 'Gate', Math.ceil(g.gate))
    hud.marker('gate', HERE.set(GATE.x + 1, height(GATE.x, GATE.z) + 5.4, GATE.z), { icon: 'shield', color: g.gate < g.gateMax * 0.35 ? '#c8432e' : g.gate < g.gateMax * 0.7 ? '#cf9434' : '#6f9449', bar: g.gate / g.gateMax })
    if (!this.small) hud.stat('wave', 'Wave', `${Math.max(1, w.n)}${w.n > last ? '' : ` of ${last}`}${this.slim && !w.fighting ? `, ${Math.ceil(w.wait)} s` : ''}`)
    if (!ctx.input.touch) return
    hud.meter('rock', 'Rocks', 1 - g.powers.rockCool, { icon: ROCKS, color: '#d9b27a', low: 0 }); hud.meter('horn', 'Horn', 1 - g.powers.hornCool, { icon: HORN, color: '#e6b85a', low: 0 })
  }
  call() {
    const { ctx, g } = this, w = g.waves
    if (g.won && !ctx.params.endless) { ctx.hud.turn(null); return }
    if (this.slim) { if (w.callable && ctx.input.pressed('early')) g.early(); return }
    const seconds = Math.ceil(w.wait), of = this.small ? ` of ${ctx.params.waves}` : '', label = w.fighting ? `Wave ${w.n}${of}` : `Wave ${w.n + 1}${of}${of ? ',' : ' in'} ${seconds} s`
    const go = ctx.hud.turn(w.callable ? { label, button: this.small ? `Call, ${w.bonus} supplies` : `Call now, ${w.bonus} supplies` } : this.small ? { label, button: 'On the road', mine: false } : null) || (w.callable && ctx.input.pressed('early'))
    if (go) g.early()
  }
  rings(got) {
    const { g, ctx } = this, { pointer } = ctx, touch = ctx.input.touch
    // A mouse that still rests where Play was is not choosing anything yet.
    if (this.still === true) this.still = pointer.pixel.clone(); else if (this.still && this.still.distanceTo(pointer.pixel) > 4) this.still = null
    const cell = this.cursor ?? (touch || this.still ? null : g.board.hover), at = this.spot ?? cell
    const type = got && !this.post ? towerOf(got.id) : null
    if (type !== this.shownFree) { this.shownFree = type; g.board.mark('free', type ? g.board.cells.filter((c) => !c.blocked) : null, { color: '#ffffff', style: 'dot', alpha: 0.32 }) }
    g.board.mark('spot', this.spot, { color: '#ffd98a', style: 'fill', alpha: 0.6 }); const usable = cell && (!cell.blocked || cell.data?.post)
    g.board.mark('cursor', this.aiming ? null : usable ? cell : null, { color: '#ffffff', style: 'ring', alpha: 0.85 }); g.board.mark('no', type && cell && !usable && !this.aiming && slopeAt(cell.x, cell.z) < 0.03 && toStream(cell.x, cell.z) > 3.4 ? cell : null, { color: '#e0614c', style: 'cross', alpha: 0.8 })
    this.after.hide()
    if (this.aiming) { const p = this.cursor ?? pointer.ground; if ((!touch || this.cursor) && p) { const q = this.onRoad(p); this.ring.show(q.x, q.z, g.powers.radius, '#ff9f5a') } else this.ring.hide(); return }
    if (this.post) {
      const p = this.post, id = got?.id
      this.ring.show(p.at.x, p.at.z, p.v.reach, '#ffe2a6')
      if (id === 'a' || id === 'b') this.after.show(p.at.x, p.at.z, g.posts.preview(p.type, id, p.step + 1).reach)
      return
    }
    if (type && at && !at.blocked) { this.ring.show(at.x, at.z, g.posts.preview(type, null, 0).reach, '#ffe2a6'); return }
    // A post under the pointer shows its own reach.
    const over = cell?.data?.post
    if (over) this.ring.show(over.at.x, over.at.z, over.v.reach, '#ffe2a6'); else this.ring.hide()
  }
  /** Signs in the valley: what comes next, bosses, the wagon, and the first steps. */
  signs(dt) {
    const { g, ctx } = this, { hud } = ctx, w = g.waves
    if (!w.fighting || w.out) {
      const n = w.next, big = n.foes.find(([k]) => FOES[k].boss) ?? n.foes[0], few = ctx.input.touch ? 2 : 3, more = n.foes.length > few, names = n.foes.slice(0, few).map(([k, c]) => (FOES[k].boss ? FOES[k].name : many(k, c))).join(', ')
      hud.marker('next', HERE.set(HEAD_AT.x + (this.slim ? 17 : 10), height(HEAD_AT.x + 10, HEAD_AT.z) + 2.6, g.tall ? -2.5 : HEAD_AT.z - 1), { icon: FOES[big[0]].icon, color: FOES[big[0]].boss ? '#b8412f' : '#33424a', label: more ? `${names} and more` : FORKED ? `${names}, ${ROAD[n.road]}` : names })
    }
    for (const b of g.army.bosses) hud.marker(`boss${g.army.bosses.indexOf(b)}`, HERE.copy(b.position).setY(b.position.y + b.height + 1.7), { icon: 'skull', color: '#b8412f', label: b.data.foe.name })
    for (let i = this.notes.length - 1; i >= 0; i--) { const n = this.notes[i]; n.left -= dt; if (n.left <= 0 || n.w.gone || n.w.dead) { this.notes.splice(i, 1); continue } if (n.w.distance < 10) { n.left = 6; continue } hud.marker(`note${n.text}`, HERE.copy(n.w.position).setY(n.w.position.y + n.w.height + 0.8), { icon: FOES[n.w.data.kind].icon, color: '#33424a', label: n.text }) }
    // The second press pays, and this says so right where it will happen.
    const t = this.post && this.asked ? this.post.at : this.asked && this.spot
    if (t) hud.marker('again', HERE.set(t.x, t.y + (this.post ? 3.4 : 0.9), t.z), { icon: this.asked === 'sell' ? 'box' : 'hammer', label: this.asked === 'sell' ? 'Press again to take it down' : this.post ? 'Press again to improve' : 'Press again to build' })
    // What the opened post is now. The bar shows what it can become.
    else if (this.post) { const p = this.post, v = p.v; hud.marker('again', HERE.set(p.at.x, p.at.y + 3.4, p.at.z), { icon: p.branch ? p.type[p.branch].icon : p.type.icon, color: '#33424a', label: `${p.branch ? `${p.type[p.branch].name}${p.step > 1 ? ` ${p.step}` : ''}` : p.type.name}, ${v.haste ? `${Math.round(v.haste * 100)}% faster around it` : `${Math.round(perSecond(v))} a second`}${p.branch || ctx.input.touch ? '' : '. Two ways below'}` }) }
    if (this.aiming) { const p = this.cursor ?? (ctx.input.touch ? null : ctx.pointer.ground), a = p && this.onRoad(p); if (a) hud.marker('aim', HERE.set(a.x, height(a.x, a.z) + 0.6, a.z - 1.6), { icon: ROCKS, label: this.cursor ? 'Enter drops the rocks' : 'Click to drop the rocks' }); else hud.marker('aim', HERE.set(-4, height(-4, 2) + 1, 2), { icon: ROCKS, label: 'Tap the road' }) }
    this.wagon(); this.lesson()
  }
  /** A line that walks along with the first foe of its kind. */
  note(w, text) { this.notes.push({ w, text, left: 6 }) }

  wagon() {
    const { g, ctx } = this, open = !g.waves.fighting && g.waves.n > 0, p = ctx.pointer.ground
    this.overWagon = open && !!p && flatDistance(p, WAGON) < 2.4
    if (open) ctx.hud.marker('wagon', HERE.set(WAGON.x, height(WAGON.x, WAGON.z) + 3.1, WAGON.z), { icon: 'cart', color: '#8a5a2c', label: `Shop, ${ctx.coin.symbol}`, edge: false })
    if (!this.overWagon || !ctx.pointer.tapped) return
    // The pause comes first, so closing the shop leads back into the run.
    this.letGo(); ctx.hud.pauseTap?.(); ctx.hud.show('shop')
  }
  /** The first two minutes, taught by doing. */
  lesson() {
    const { g, ctx } = this, n = g.posts.list.length
    if (this.step_ === 0) { g.hint ??= bestCell(g, 'bolt', FIRST_X, g.waves.next.road); ctx.hud.select('bolt'); this.step_ = 1; return }
    if (this.step_ === 1) { if (n) { this.step_ = 2; g.hint = null; g.board.mark('hint', null); return } g.board.mark('hint', g.hint, { color: ctx.theme.accent, style: 'fill', alpha: 0.75, pulse: true }); ctx.hud.marker('hint', HERE.set(g.hint.x, g.hint.y + 0.9, g.hint.z), { icon: 'hammer', label: this.asked ? 'Build here' : 'Pick a post below' }); return }
    if (this.step_ === 2 && g.waves.n >= 1 && !g.posts.list.some((t) => t.step)) {
      const t = g.posts.list.find((x) => g.posts.stepPrice(x, 'a') <= g.supplies)
      if (t && !this.post && !this.spot) ctx.hud.marker('hint', HERE.set(t.at.x, t.at.y + 3.1, t.at.z), { icon: 'up', label: 'Improve it' })
    }
    if (g.posts.list.some((t) => t.step)) this.step_ = 3
  }
}
