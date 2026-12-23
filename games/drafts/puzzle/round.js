import { beside, Grid } from './grid.js'
import { Order } from './order.js'
import { at } from './tray.js'
import { lay, starsAt, trayAt, valuesFor } from './trays.js'

// One tray from the first stone to the last. It takes swaps, asks the grid what happens, hands
// that to the stage and waits for the pictures. A swap made too early is kept, not lost.

export class Round {
  /** o: { n, stage, tray, moves (extra), strike, power, pace, onLand } */
  constructor(ctx, o) {
    Object.assign(this, o); this.ctx = ctx
    const line = (this.line = trayAt(this.n)); this.values = valuesFor(line, ctx.manifest.params)
    this.grid = new Grid({ shapes: line.shapes, plates: lay(line.plates), ice: lay(line.ice), rough: lay(line.rough), keys: line.goal.keys, rng: ctx.rng, values: this.values })
    this.order = new Order(line, this.grid); this.stars = starsAt(line)
    this.moves = line.moves + (o.moves ?? 0); this.used = 0; this.points = 0; this.step = 1; this.state = 'deal'; this.t = 0; this.wish = null; this.quiet = 0; this.sum = 0
    this.note = line.note
    this.stage.pace = this.pace; this.stage.onEvent = (e) => this.heard(e)
    this.tray.lay(this.grid, `${this.n}   ${line.name}`, !!line.goal.keys); this.stage.set(this.grid, true)
  }
  get ready() { return this.state === 'ready' }
  /** Stars earned so far, 1 to 3. */
  get rank() { return 1 + this.stars.filter((s) => this.points >= s).length }
  pay(n) { this.points += n; this.order.score(this.points); this.ctx.run.add(n) }

  // ---- Swaps ----------------------------------------------------------------

  /** Swaps two neighbours, now or as soon as the tray is still. Returns false when it cannot be done. */
  swap(a, b) {
    if (!beside(a, b)) return false
    if (!this.ready) { if (this.moves > 0 && !['won', 'out', 'finale'].includes(this.state)) { this.wish = [a, b]; return true } return false }
    this.quiet = 0; this.stage.hint = null; this.stage.held = -1
    const { grid, stage, ctx } = this
    if (!grid.loose(a) || !grid.loose(b)) { ctx.audio.play('dull', { volume: 0.5 }); return false }
    if (!grid.legal(a, b)) { this.wait('ready', stage.swap(grid.gem[a], grid.gem[b], true)); ctx.audio.play('slide', { pitch: 0.8 }); ctx.audio.play('dull', { volume: 0.4 }); return false }
    this.moves--; this.used++; this.step = 1; this.sum = 0; this.last = b
    const seconds = stage.swap(grid.gem[a], grid.gem[b]); grid.flip(a, b); ctx.audio.play('slide')
    this.wait('wave', seconds); this.swapped = [b, a]
    return true
  }
  wait(next, seconds) { this.state = 'wait'; this.next = next; this.t = seconds }

  // ---- Waves ----------------------------------------------------------------

  wave(fire = []) {
    const { grid, stage } = this
    const w = grid.wave({ swap: this.swapped, fire, step: this.step, strike: this.strike, power: this.power }); this.swapped = undefined
    if (!w.events.length) return this.settle()
    this.waves = this.step; this.step = Math.min(this.step + 1, this.ctx.manifest.params.maxStep)
    stage.play(w.events); this.state = 'break'
  }
  heard(e) {
    const { ctx } = this
    this.onEvent(e, this)
    if (e.points) { this.pay(e.points); this.sum += e.points }
    if (e.type === 'line') ctx.fx.number(at(e.at, 0.9), e.points, { big: e.points >= 300, color: e.step > 1 ? '#ffe0a0' : '#ffffff' })
    this.order.one(e)
  }
  fall() { this.stage.drop(this.grid.fall()); this.state = 'fall' }
  /** Nothing moves any more: what now? */
  settle() {
    const { grid, order, ctx } = this
    const keys = grid.deliver()
    if (keys.length) { for (const k of keys) { this.stage.leave(k.piece); order.keys(1); this.pay(ctx.manifest.params.keyPoints); ctx.fx.number(at(k.cell, 0.9), ctx.manifest.params.keyPoints, { big: true, color: '#ffd48a' }); this.onEvent({ type: 'key', cell: k.cell }, this) } this.wait('fall', 0.32); return }
    if (this.used) this.onEvent({ type: 'still', waves: this.waves, sum: this.sum }, this)
    if (order.done(this.points)) return this.finish()
    if (this.moves <= 0) { this.state = 'out'; return }
    if (!grid.moves().length) { grid.shuffle(); this.onEvent({ type: 'mix' }, this); this.wait('ready', this.stage.mix(grid) + 0.1); return }
    this.state = 'ready'; this.quiet = 0
    if (this.wish) { const [a, b] = this.wish; this.wish = null; if (grid.legal(a, b)) this.swap(a, b) }
  }
  /** Every move that is left becomes a cat's eye, and then they all go off. */
  finish() {
    const { grid, ctx } = this
    if (!this.finishing) { this.finishing = true; this.stage.pace = this.pace * 1.45; this.onEvent({ type: 'done' }, this) }
    this.state = 'finale'; this.wish = null; this.step = 1
    if (this.moves > 0) {
      const plain = grid.gem.filter((p) => p?.kind === 'gem' && !p.cut), n = Math.min(this.moves, plain.length, 10), each = this.moves / n
      for (let k = 0; k < n; k++) { const p = plain.splice(ctx.rng.int(0, plain.length - 1), 1)[0]; ctx.time.after(0.35 + k * 0.09, () => { p.cut = k % 2 ? 'col' : 'row'; this.moves = Math.max(0, Math.round(this.moves - each)); this.stage.renew(p); this.onEvent({ type: 'gift', k }, this) }) }
      ctx.time.after(0.4 + n * 0.09, () => { this.moves = 0 }); this.wait('fire', 0.75 + n * 0.09); return
    }
    const lit = grid.gem.flatMap((p, i) => (p && (p.cut || p.kind === 'opal') ? [i] : []))
    if (lit.length && (this.shows = (this.shows ?? 0) + 1) < 4) { this.wave(lit); return }
    this.state = 'won'
  }
  /** Five more moves from a spare tray. */
  more(n) { this.moves += n; this.state = 'ready'; this.quiet = 0 }

  // ---- Every update ---------------------------------------------------------

  update(dt) {
    const { stage } = this
    if (this.state === 'wait') { this.t -= dt; if (this.t > 0) return; const next = this.next; if (next === 'wave') this.wave(); else if (next === 'fall') this.fall(); else if (next === 'fire') { this.state = 'finale'; this.finish() } else this.settleSoon() }
    else if (this.state === 'break') { if (!stage.breaking) this.fall() }
    else if (this.state === 'fall') { if (!stage.busy) this.wave() }
    else if (this.state === 'deal') { if (!stage.busy) { this.state = 'ready'; this.quiet = 0; if (this.wish) { const w = this.wish; this.wish = null; this.swap(...w) } } }
    else if (this.state === 'ready') this.quiet += dt
  }
  settleSoon() { this.state = 'ready'; if (this.wish) { const [a, b] = this.wish; this.wish = null; this.swap(a, b) } }

  /** Shows the swap that helps most. */
  hint() {
    if (!this.ready) return null
    let best = null, top = -1
    for (const m of this.grid.moves()) { const w = this.order.worth(this.grid, m); if (w > top) { top = w; best = m } }
    if (!best) return null
    const [a, b] = best, p = at(a), q = at(b)
    this.stage.hint = { ids: [this.grid.gem[a].id, this.grid.gem[b].id], dx: q.x - p.x, dz: q.z - p.z, from: this.stage.t }
    return best
  }
}
