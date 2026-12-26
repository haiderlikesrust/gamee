import { beside, CALM, Grid } from './grid.js'
import { Order } from './order.js'
import { at } from './tray.js'
import { lay, movesFor, starsAt, trayAt, valuesFor } from './trays.js'

// One tray from the first stone to the last. It takes swaps, asks the grid what happens, hands
// that to the stage and waits for the pictures. A swap made too early is kept, not lost.
//
// state: deal    stones slide in                 ready   waiting for a swap
//        wait    a short animation, then `next`  break   stones are going
//        fall    stones slide down               finale  the order is filled, the rest goes off
//        won, out                                the round is over, game.js takes it from here

const LAST = ['won', 'out', 'finale', 'over']
/** The same in the finale, see CALM in grid.js. */
const CALM_FINALE = 3
/** How much faster everything gets with every wave: in a long chain from the fourth on, and in the finale. */
const HURRY = 1.12, HURRY_FINALE = 1.2
/** Waves from one swap that count as a chain. */
export const CHAIN = 4

export class Round {
  /**
   * o: { n, stage, tray, moves (extra), power(), pace(), paid (points this tray has already brought in), onEvent(event, round) }
   * power and pace are asked again for every swap and every wave, so a boost from a rule works at once.
   * In a match versus.js gives { line, grid, order } as well, which are the same for everybody.
   */
  constructor(ctx, o) {
    Object.assign(this, o)
    this.ctx = ctx; this.params = ctx.manifest.params
    const line = o.line ?? trayAt(this.n), { goal } = line
    this.grid = o.grid ?? new Grid({ shapes: line.shapes, plates: lay(line.plates), ice: lay(line.ice), rough: lay(line.rough), keys: goal.keys, rng: ctx.rng, values: valuesFor(line, this.params) })
    this.order = o.order ?? new Order(line, this.grid)
    this.name = o.name ?? `${this.n}   ${line.name}`; this.stars = starsAt(line, this.params); this.note = line.note
    this.moves = movesFor(line, this.params) + (o.moves ?? 0)
    this.used = 0; this.points = 0; this.paid = o.paid ?? 0
    /** Waves since the last swap, and what the points of a wave are multiplied by. */
    this.waves = 0; this.step = 1
    /** A swap made while stones were still moving. */
    this.wish = null
    /** Special stones that are owed, see charge. */
    this.owed = []
    this.state = 'deal'; this.left = 0; this.quiet = 0
    this.stage.pace = this.pace(); this.stage.onEvent = (e) => this.heard(e)
    this.tray.lay(this.grid, this.name, !!goal.keys)
    this.stage.set(this.grid, true)
  }
  get ready() { return this.state === 'ready' }
  /** Stars earned so far, 1 to 3. */
  get rank() { return 1 + this.stars.filter((s) => this.points >= s).length }
  /** A tray that is played again only brings in what is above the best try, so it cannot be milked. */
  pay(n) {
    const had = Math.max(this.paid, this.points); this.points += n; this.order.score(this.points)
    const more = Math.max(this.paid, this.points) - had; if (more > 0) this.ctx.run.add(more)
  }

  // ---- Swaps ----------------------------------------------------------------

  /** Swaps two neighbours, now or as soon as the tray is still. Returns false when it cannot be done. */
  swap(a, b) {
    const { grid, stage, ctx } = this
    if (!beside(a, b)) return false
    if (!this.ready) {
      if (this.moves <= 0 || LAST.includes(this.state)) return false
      this.wish = [a, b]
      return true
    }
    this.quiet = 0; stage.hint = null; stage.held = -1
    if (!grid.loose(a) || !grid.loose(b)) { ctx.audio.play('dull', { volume: 0.5 }); this.onEvent({ type: 'stuck', rough: [a, b].some((i) => grid.gem[i]?.kind === 'rough') }, this); return false }
    if (!grid.legal(a, b)) {
      // It costs nothing, and the two show that they do not fit.
      this.wait('ready', stage.swap(grid.gem[a], grid.gem[b], true))
      ctx.audio.play('slide', { pitch: 0.8 }); ctx.audio.play('dull', { volume: 0.4 }); this.onEvent({ type: 'nofit' }, this)
      return false
    }
    this.moves--; this.used++; this.waves = 0; this.step = 1; stage.pace = this.pace()
    if (grid.special(a) && grid.special(b)) this.onEvent({ type: 'pair' }, this)
    this.wait('wave', stage.swap(grid.gem[a], grid.gem[b]))
    grid.flip(a, b); this.swapped = [b, a]
    ctx.audio.play('slide')
    return true
  }
  wait(next, seconds) { this.state = 'wait'; this.next = next; this.left = seconds }
  /** Ready for a swap. One that came early is made now. If it does not fit any more, that shows. */
  rest() {
    this.state = 'ready'; this.quiet = 0; this.cut()
    if (!this.wish) return
    const [a, b] = this.wish; this.wish = null
    this.swap(a, b)
  }

  // ---- Waves ----------------------------------------------------------------

  /** Everything that lines up goes. fire: special stones to set off as well. */
  wave(fire = []) {
    // A stronger special stone pays more and now and then breaks two layers at once: from a fifth stronger on it always does.
    const power = this.power(), strike = power > 1 && this.ctx.rng.chance((power - 1) * 5) ? 2 : 1, pace = this.pace()
    const { events } = this.grid.wave({ swap: this.swapped, fire, step: this.step, strike, power })
    this.swapped = undefined
    if (!events.length) return this.settle()
    // What special stones took is one number over the first of them. The points themselves are paid stone by stone.
    const first = events.find((e) => e.type === 'blast'); if (first) first.takes = events.reduce((n, e) => n + (e.type === 'hit' ? e.points : 0), 0)
    this.waves++; if (this.waves === CHAIN && !this.finishing) this.onEvent({ type: 'chain' }, this)
    this.step = Math.min(this.step + 1, this.params.maxStep)
    // Nobody should have to wait for the end of a long chain.
    if (this.finishing) this.stage.pace = Math.min(pace * 4, this.stage.pace * HURRY_FINALE); else if (this.waves > 3) this.stage.pace = Math.min(pace * 2, this.stage.pace * HURRY)
    this.stage.play(events); this.state = 'break'
  }
  /** The stage shows an event. Points and the order count at that moment. */
  heard(e) {
    this.onEvent(e, this)
    if (e.points) this.pay(e.points)
    if (e.type === 'line') this.number(e.at, e.points, e.points >= 300, e.step > 1 ? '#ffe0a0' : '#ffffff')
    if (e.takes) this.number(e.cell, e.takes, true, e.strong ? '#ffc65c' : '#bfe0ff')
    const line = this.order.one(e)
    if (line) this.onEvent({ type: 'count', line, cell: e.cell, shape: e.piece?.shape }, this)
  }
  number(cell, points, big, color) { this.ctx.fx.number(at(cell, 0.9), points, { big, color }) }
  fall() {
    this.stage.drop(this.grid.fall(this.waves >= (this.finishing ? CALM_FINALE : CALM))); this.state = 'fall'
  }
  /** Nothing moves any more: what now? */
  settle() {
    const { grid, order, params } = this, keys = grid.deliver()
    if (keys.length) {
      for (const k of keys) {
        this.stage.leave(k.piece); order.keys(1); this.pay(params.keyPoints)
        this.number(k.cell, params.keyPoints, true, '#ffd48a'); this.onEvent({ type: 'key', cell: k.cell }, this)
      }
      return this.wait('fall', 0.32)
    }
    if (this.used && !this.finishing) this.onEvent({ type: 'still', waves: this.waves }, this)
    if (order.done(this.points)) return this.finish()
    if (this.moves <= 0) { this.state = 'out'; return }
    if (grid.moves().length) return this.rest()
    // Never a dead tray: the same stones are dealt again.
    grid.shuffle(); this.onEvent({ type: 'mix' }, this)
    this.wait('ready', this.stage.mix(grid) + 0.1)
  }
  /** Every move that is left has paid and becomes a cat's eye, and then they all go off. So a tray that is done early is never worth less. */
  finish() {
    const { grid, ctx } = this
    if (!this.finishing) {
      this.finishing = true; this.stage.pace = this.pace() * 1.5
      // They are paid here and now. The clock of the creator may run out while the stones still burst.
      /** Moves that were left when the order was filled. */
      this.spare = this.moves; this.pay(this.moves * this.params.movePoints); this.onEvent({ type: 'done', moves: this.moves }, this)
    }
    this.state = 'finale'; this.wish = null; this.waves = 0; this.step = 1
    if (this.moves > 0) return this.gifts()
    const lit = grid.gem.flatMap((p, i) => (p && (p.cut || p.kind === 'opal') ? [i] : []))
    this.shows = (this.shows ?? 0) + 1
    if (lit.length && this.shows < 3) this.wave(lit); else { this.state = 'won'; ctx.audio.intensity(0.35) }
  }
  gifts() {
    const { grid, ctx, params } = this, plain = grid.gem.flatMap((p, i) => (p?.kind === 'gem' && !p.cut ? [i] : []))
    const all = this.moves, n = Math.min(all, plain.length, 10), gap = 0.085
    const spend = (left, cell) => { const points = (this.moves - left) * params.movePoints; this.moves = left; if (points) this.number(cell, points, false, '#ffe0a0') }
    if (!n) spend(0, 27)
    for (let k = 0; k < n; k++) {
      const i = plain.splice(ctx.rng.int(0, plain.length - 1), 1)[0], p = grid.gem[i]
      ctx.time.after(0.3 + k * gap, () => { p.cut = k % 2 ? 'col' : 'row'; spend(Math.round(all * (1 - (k + 1) / n)), i); this.stage.renew(p); this.onEvent({ type: 'gift', k }, this) })
    }
    this.wait('finish', 0.6 + n * gap)
  }
  /** More moves from a spare tray. */
  more(n) { this.moves += n; this.rest() }

  // ---- Gifts of a rule ------------------------------------------------------

  /** More moves in the middle of a tray. False when it is over already. */
  grant(n) { if (this.finishing || ['won', 'out', 'over'].includes(this.state)) return false; this.moves += n; return true }
  /** Turns n plain stones into special ones, as soon as nothing moves. cut: 'row', 'col' or 'star'. */
  charge(n = 1, cut = 'star') { this.owed.push(...Array(n).fill(cut)); if (this.ready) this.cut() }
  cut() {
    const plain = this.owed.length ? this.grid.gem.filter((p) => p?.kind === 'gem' && !p.cut) : []
    for (const cut of this.owed.splice(0)) { if (!plain.length) return; const p = plain.splice(this.ctx.rng.int(0, plain.length - 1), 1)[0]; p.cut = cut; this.stage.renew(p); this.onEvent({ type: 'gift', k: 0 }, this) }
  }

  // ---- Every update ---------------------------------------------------------

  update(dt) {
    const { stage, state } = this
    if (state === 'ready') this.quiet += dt
    else if (state === 'wait') { if ((this.left -= dt) <= 0) this.next === 'ready' ? this.rest() : this[this.next]() }
    else if (state === 'break') { if (!stage.breaking) this.fall() }
    else if (state === 'fall') { if (!stage.busy) this.wave() }
    else if (state === 'deal') { if (!stage.busy) this.rest() }
  }

  /** Shows the swap that helps most. Returns it. */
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
