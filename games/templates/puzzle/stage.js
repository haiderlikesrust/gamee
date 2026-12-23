import { clamp, easeOut, smooth, THREE } from '@coinop/engine'
import { LAMPLIGHT } from './colors.js'
import { colOf, rowOf } from './grid.js'
import { sparkColor } from './gems.js'
import { Ripples } from './ripple.js'
import { at } from './tray.js'

// Moves what lies on the tray. round.js hands over lists of events from the grid, and this shows
// them at their time: swaps, breaking stones, light running along a row, stones sliding down.

/** Height of the middle of a piece above the velvet. Cut stones lie at 0.34. */
const HEIGHT = { key: 0.2, rough: 0.24 }
const UP = new THREE.Vector3(0, 1, 0), A = new THREE.Vector3(), B = new THREE.Vector3()

export class Stage {
  constructor(ctx, pieces, tray) {
    this.ctx = ctx; this.pieces = pieces; this.tray = tray; this.ripples = new Ripples(ctx)
    /** What lies on the tray: piece id to its view. gone holds those that are vanishing. */
    this.views = new Map(); this.gone = []
    /** Events that are due later. */
    this.queue = []; this.onEvent = () => {}
    this.t = 0; this.pace = 1
    /** Id of the stone a player holds, and the swap the hint shows: { ids, dx, dz, from }. */
    this.held = -1; this.hint = null
  }
  clear() {
    for (const v of [...this.views.values(), ...this.gone]) { v.copy.remove(); v.ring?.remove() }
    this.views.clear(); this.gone.length = this.queue.length = 0; this.ripples.clear()
    this.held = -1; this.hint = null
  }

  /** Puts a piece on the tray. z is where it starts, when it still has to slide to its cell. */
  view(piece, cell, z) {
    const p = at(cell, HEIGHT[piece.kind] ?? 0.34)
    const v = {
      // The grid is ahead of the picture, so a view keeps what its piece looked like when it was drawn.
      piece, shown: { ...piece }, ...this.pieces.show(piece, p), x: p.x, y: p.y, z: z ?? p.z, base: p.y,
      // Where it belongs, how fast it slides there, and how long it waits first.
      tx: p.x, tz: p.z, v: 0, wait: 0, tween: null,
      // How it rocks: angles and their speed.
      rx: 0, rz: 0, vx: 0, vz: 0,
      glow: 0, size: 1, lift: 0, dying: -1,
    }
    v.turn = v.copy.rotation.y; v.copy.rotation.order = 'YXZ'
    this.views.set(piece.id, v); this.place(v)
    return v
  }
  /** Shows a grid. With `deal` the stones come sliding in. */
  set(grid, deal = false) {
    this.clear()
    grid.gem.forEach((p, i) => { if (!p) return; const v = this.view(p, i, deal ? -4.7 - (7 - rowOf(i)) * 0.98 : undefined); if (deal) { v.wait = 0.05 + colOf(i) * 0.045 + (7 - rowOf(i)) * 0.012 } })
  }

  // ---- Orders from the round ------------------------------------------------

  /** Two stones change places. back: they do not fit, so they go halfway and return. */
  swap(p, q, back = false) {
    const a = this.views.get(p.id), b = this.views.get(q.id), time = (back ? 0.3 : 0.17) / this.pace
    for (const [v, o, high] of [[a, b, 1], [b, a, 0]]) v.tween = { from: [v.x, v.z], to: [o.tx, o.tz], t: 0, time, back, high }
    if (!back) { [a.tx, b.tx] = [b.tx, a.tx]; [a.tz, b.tz] = [b.tz, a.tz] }
    const dx = b.x - a.x, dz = b.z - a.z; a.vz -= dx * 3; b.vz += dx * 3; a.vx += dz * 3; b.vx -= dz * 3
    return time
  }
  /** Events of one wave. */
  play(events) { for (const e of events) this.queue.push({ ...e, due: this.t + e.t / this.pace }); this.queue.sort((x, y) => x.due - y.due) }
  /** Stones slide down to where the grid has them. */
  drop(moves) {
    const order = new Map()
    for (const m of moves) {
      const c = colOf(m.to), z = m.from - 3.5
      const v = m.fresh ? this.view(m.piece, m.to, Math.min(-4.7 + (m.from + 1) * 0.98, -4.7)) : this.views.get(m.piece.id)
      if (!v) continue
      v.tz = rowOf(m.to) - 3.5; v.tx = c - 3.5; v.x = v.tx; if (!m.fresh) v.z = z
      const n = order.get(c) ?? 0; v.wait = n * 0.022 / this.pace; order.set(c, n + 1)
    }
  }
  /** Every stone goes to the cell the grid has it in, over the top. */
  mix(grid) {
    grid.gem.forEach((p, i) => { const v = p && this.views.get(p.id); if (!v) return; if (p.shape !== v.shown.shape) this.renew(p); const to = at(i); if (Math.abs(to.x - v.x) + Math.abs(to.z - v.z) < 0.01) return; v.tx = to.x; v.tz = to.z; v.tween = { from: [v.x, v.z], to: [to.x, to.z], t: 0, time: 0.7, arc: 0.6 + Math.random() * 0.9 } })
    return 0.7
  }
  /** A stone whose cut or shape changed gets a new model. */
  renew(piece) { const v = this.views.get(piece.id); if (!v) return; v.copy.remove(); v.ring?.remove(); Object.assign(v, this.pieces.show(piece, new THREE.Vector3(v.x, v.y, v.z)), { shown: { ...piece } }); v.copy.rotation.order = 'YXZ'; v.glow = 1.4 }
  get busy() {
    if (this.queue.length) return true
    for (const v of this.views.values()) if (v.tween || Math.abs(v.z - v.tz) > 0.001) return true
    return false
  }
  /** True until the last stone of a wave has gone. */
  get breaking() { return this.queue.length > 0 || this.gone.some((v) => v.dying < 0.1) }

  // ---- Showing events -------------------------------------------------------

  one(e) {
    const { fx } = this.ctx
    this.onEvent(e)
    if (e.type === 'hit' || e.type === 'split') {
      const v = this.views.get(e.piece.id); if (!v) return
      if (e.type === 'split') {
        fx.debris(at(e.cell, 0.4), { count: e.open ? 9 : 4, size: 0.11, speed: 3.4, color: '#7b756d' })
        if (!e.open) { v.copy.remove(); Object.assign(v, this.pieces.show(e.piece, at(e.cell, v.y))); v.vx = 6; return }
        this.views.delete(e.piece.id); v.copy.remove(); const n = this.view(e.now, e.cell); n.glow = 1.6; n.vz = 7
        return
      }
      this.views.delete(e.piece.id); this.gone.push(v); v.dying = 0
      if (e.piece.kind === 'gem') {
        const c = sparkColor(this.pieces.gems.set, e.piece.shape)
        fx.burst({ at: at(e.cell, 0.45), count: 5, color: '#ffffff', color2: c, speed: 3.6, dir: UP, spread: 1, size: 0.075, life: 0.42, gravity: 9, glow: 2.2, shape: 'star' })
      }
    }
    if (e.type === 'make') { const v = this.view(e.piece, e.cell); v.glow = 2; v.size = 1.5; const big = e.cut === 'opal'; this.ripples.add(at(e.cell, 0.62), { color: big ? '#bcd8ff' : LAMPLIGHT, radius: big ? 2.6 : 1.7, life: big ? 0.65 : 0.5, power: big ? 1.6 : 1.2 }) }
    if (e.type === 'turn') this.renew(e.piece)
    if (e.type === 'ice') { this.tray.thaw(e.cell, e.left); fx.burst({ at: at(e.cell, 0.15), count: 7, color: '#e8f6ff', color2: '#8fc4e4', speed: 2.8, dir: UP, spread: 1, size: 0.08, life: 0.5, gravity: 8, glow: 1.2, shape: 'star' }) }
    if (e.type === 'blast') this.blast(e)
  }
  blast(e) {
    const { fx } = this.ctx, o = at(e.cell, 0.55), warm = LAMPLIGHT
    fx.flashLight(at(e.cell, 1.6), e.kind === 'opal' || e.kind === 'all' ? '#cfe0ff' : warm, 26, 0.3)
    const run = (dx, dz) => {
      const reach = dx > 0 ? 4 - o.x : dx < 0 ? 4 + o.x : dz > 0 ? 4 - o.z : 4 + o.z
      for (let k = -(e.reach ?? 0); k <= (e.reach ?? 0); k++) {
        A.set(o.x + dz * k, 0.55, o.z + dx * k); if (Math.abs(A.x) > 3.6 || Math.abs(A.z) > 3.6) continue
        B.set(A.x + dx * reach, 0.55, A.z + dz * reach)
        fx.beam(A, B, { color: e.strong ? '#ffb23e' : warm, width: e.strong ? 0.52 : 0.3, life: e.strong ? 0.36 : 0.26, glow: e.strong ? 2 : 1.5 }); fx.beam(A, B, { color: '#ffffff', width: 0.09, speed: 30, length: 2.6, glow: 4 })
      }
    }
    if (e.kind === 'row') { run(1, 0); run(-1, 0) }
    if (e.kind === 'col') { run(0, 1); run(0, -1) }
    if (e.kind === 'star') { const r = (e.reach || 1) + 0.6; this.ripples.add(o, { color: e.strong ? '#ffb23e' : warm, radius: r + 0.5, life: 0.42, power: e.strong ? 3 : 2 }); for (let i = 0; i < 6; i++) { const a = i * 1.0472 + 0.5236; fx.beam(o, B.set(o.x + Math.cos(a) * r, 0.55, o.z + Math.sin(a) * r), { color: '#fff1d0', width: 0.14, life: 0.24, glow: 3 }) } fx.shake(0.06 * r) }
    if (e.kind === 'opal') { const c = sparkColor(this.pieces.gems.set, e.shape); this.ripples.add(o, { color: c, radius: 2.2, life: 0.5, power: 1.6 }); e.cells.forEach((i, k) => this.ctx.time.after((0.1 + k * 0.045) / this.pace, () => { fx.beam(o, at(i, 0.5), { color: c, width: 0.075, life: 0.3, glow: 3.4 }) })) }
    // Two opals: three rings run over the whole tray, and every stone goes as the first one reaches it.
    if (e.kind === 'all') { for (let k = 0; k < 3; k++) this.ripples.add(at(e.cell, 0.7 + k * 0.05), { color: ['#ffffff', '#ffd08a', '#8fb2ff'][k], radius: 10.5, life: 0.86 / this.pace, power: 3.4 - k * 0.4, wait: (0.06 + k * 0.11) / this.pace, even: true }); fx.flashLight(at(e.cell, 3), '#ffffff', 120, 0.7); fx.burst({ at: o, count: 60, color: '#ffffff', color2: '#a9c4ff', speed: 9, dir: UP, spread: 1, size: 0.1, life: 0.8, gravity: 5, glow: 3, shape: 'star' }); fx.shake(0.4) }
  }
  /** A delivered key slides into the rail. */
  leave(piece) { const v = this.views.get(piece.id); if (!v) return; this.views.delete(piece.id); this.gone.push(v); v.dying = 0; v.away = true }

  // ---- Every update ---------------------------------------------------------

  update(dt) {
    this.t += dt; this.ripples.update(dt)
    while (this.queue.length && this.queue[0].due <= this.t) this.one(this.queue.shift())
    const { fallPull, fallTop } = this.ctx.manifest.params, k = this.pace
    let landed = 0
    for (const v of this.views.values()) {
      if (v.tween) this.tween(v, dt)
      else if (v.wait > 0) v.wait -= dt
      else if (v.z < v.tz - 0.001) {
        v.v = Math.min(fallTop * k, v.v + fallPull * k * dt); v.z += v.v * dt
        if (v.z >= v.tz) { v.z = v.tz; v.vx += Math.min(5, v.v * 0.42); v.v = 0; landed = Math.max(landed, 1); this.landedAt = colOf(0) + v.tx + 3.5 }
      } else if (v.z > v.tz) v.z = v.tz
      this.sway(v, dt); this.place(v)
    }
    if (landed) this.onEvent({ type: 'land', col: this.landedAt })
    for (let i = this.gone.length - 1; i >= 0; i--) {
      const v = this.gone[i]; v.dying += dt * k
      if (v.away) { v.z += dt * 3.2; v.y = Math.max(0.12, v.y - dt * 0.25); v.glow = 0.4; this.place(v); if (v.dying > 0.42) this.drop1(i); continue }
      const t = v.dying / 0.2; v.glow = t < 0.35 ? t * 4.3 : 1.5 * (1 - t); v.size = t < 0.3 ? 1 + t * 0.5 : 1.15 * (1 - smooth((t - 0.3) / 0.7)); v.y = v.base + easeOut(t) * 0.3
      this.place(v); if (t >= 1) this.drop1(i)
    }
  }
  drop1(i) { const v = this.gone[i]; v.copy.remove(); v.ring?.remove(); this.gone.splice(i, 1) }
  tween(v, dt) {
    const w = v.tween; w.t = Math.min(1, w.t + dt / w.time)
    const s = w.back ? Math.sin(w.t * Math.PI) * 0.36 : smooth(w.t)
    v.x = w.from[0] + (w.to[0] - w.from[0]) * s; v.z = w.from[1] + (w.to[1] - w.from[1]) * s
    v.y = v.base + Math.sin(w.t * Math.PI) * (w.arc ?? (w.high ? 0.34 : 0.02))
    if (w.t < 1) return
    v.tween = null; v.y = v.base; v.x = v.tx; v.z = v.tz
  }
  /** Stones rock a little when they stop, and that is when they flash. */
  sway(v, dt) {
    v.vx += (-v.rx * 210 - v.vx * 11) * dt; v.vz += (-v.rz * 210 - v.vz * 11) * dt
    v.rx = clamp(v.rx + v.vx * dt, -0.4, 0.4); v.rz = clamp(v.rz + v.vz * dt, -0.4, 0.4)
    v.glow = Math.max(0, v.glow - dt * 3.5); v.size += (1 - v.size) * Math.min(1, dt * 12)
  }
  place(v) {
    const { copy, ring, piece, shown } = v, held = this.held === piece.id, h = this.hint
    v.lift += ((held ? 0.24 : 0) - v.lift) * 0.3
    let nx = 0, nz = 0, glow = v.glow + (held ? 0.22 : 0)
    if (h?.ids.includes(piece.id)) {
      // The two stones of the hint lean towards each other.
      const w = Math.max(0, Math.sin((this.t - h.from) * 5.2)) ** 2, d = (h.ids[0] === piece.id ? 0.13 : -0.13) * w
      glow += w * 0.4; nx = h.dx * d; nz = h.dz * d
    }
    copy.visible = v.z > -4.95 && v.size > 0.02
    copy.position.set(v.x + nx, v.y + v.lift, v.z + nz); copy.rotation.set(v.rx, v.turn, v.rz); copy.scale.setScalar(Math.max(0.02, v.size))
    this.pieces.light(copy, shown, glow)
    if (ring) { ring.visible = copy.visible; ring.position.set(copy.position.x, copy.position.y - 0.03, copy.position.z); ring.rotation.set(v.rx, shown.cut === 'col' ? Math.PI / 2 : 0, v.rz); ring.scale.copy(copy.scale) }
  }
}
