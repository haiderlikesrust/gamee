import { clamp, easeOut, smooth, THREE } from '@coinop/engine'
import { colOf, rowOf } from './grid.js'
import { look, sparkColor } from './gems.js'
import { at } from './tray.js'

// Moves what lies on the tray. round.js hands over lists of events from the grid, and this shows
// them at their time: swaps, breaking stones, light running along a row, stones sliding down.

const REST = 0.34
const UP = new THREE.Vector3(0, 1, 0), A = new THREE.Vector3(), B = new THREE.Vector3()

export class Stage {
  constructor(ctx, pieces, tray) { this.ctx = ctx; this.pieces = pieces; this.tray = tray; this.views = new Map(); this.gone = []; this.queue = []; this.clock = 0; this.pace = 1; this.onEvent = () => {}; this.held = -1; this.hint = null; this.t = 0 }

  clear() { for (const v of [...this.views.values(), ...this.gone]) { v.copy.remove(); v.ring?.remove() } this.views.clear(); this.gone.length = 0; this.queue.length = 0; this.held = -1; this.hint = null }

  view(piece, cell, z) {
    const p = at(cell, piece.kind === 'key' ? 0.2 : piece.kind === 'rough' ? 0.24 : REST), v = { piece, ...this.pieces.show(piece, p), x: p.x, y: p.y, z: z ?? p.z, base: p.y, tz: p.z, tx: p.x, v: 0, wait: 0, rx: 0, rz: 0, vx: 0, vz: 0, glow: 0, lift: 0, turn: 0, tween: null, dying: -1, size: 1 }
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
  play(events) { for (const e of events) this.queue.push({ ...e, due: this.clock + e.t / this.pace }); this.queue.sort((x, y) => x.due - y.due) }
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
    grid.gem.forEach((p, i) => { const v = p && this.views.get(p.id); if (!v) return; const to = at(i); if (Math.abs(to.x - v.x) + Math.abs(to.z - v.z) < 0.01) return; v.tx = to.x; v.tz = to.z; v.tween = { from: [v.x, v.z], to: [to.x, to.z], t: 0, time: 0.7, arc: 0.6 + Math.random() * 0.9 } })
    return 0.7
  }
  /** A stone whose cut or shape changed gets a new model. */
  renew(piece) { const v = this.views.get(piece.id); if (!v) return; v.copy.remove(); v.ring?.remove(); Object.assign(v, this.pieces.show(piece, new THREE.Vector3(v.x, v.y, v.z))); v.copy.rotation.order = 'YXZ'; v.glow = 1.4 }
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
    if (e.type === 'make') { const v = this.view(e.piece, e.cell); v.glow = 2; v.size = 1.5; fx.ring(at(e.cell, 0.1), { color: e.cut === 'opal' ? '#cfe6ff' : '#ffd48a', radius: 0.95, life: 0.4 }) }
    if (e.type === 'turn') { this.renew(e.piece) }
    if (e.type === 'ice') { this.tray.thaw(e.cell, e.left); fx.burst({ at: at(e.cell, 0.15), count: 7, color: '#e8f6ff', color2: '#8fc4e4', speed: 2.8, dir: UP, spread: 1, size: 0.08, life: 0.5, gravity: 8, glow: 1.2, shape: 'star' }) }
    if (e.type === 'blast') this.blast(e)
  }
  blast(e) {
    const { fx } = this.ctx, o = at(e.cell, 0.55), warm = '#ffe2ad'
    fx.flashLight(at(e.cell, 1.6), e.kind === 'opal' || e.kind === 'all' ? '#cfe0ff' : warm, 26, 0.3)
    const run = (dx, dz) => {
      const reach = dx > 0 ? 4 - o.x : dx < 0 ? 4 + o.x : dz > 0 ? 4 - o.z : 4 + o.z
      for (let k = -(e.reach ?? 0); k <= (e.reach ?? 0); k++) {
        A.set(o.x + dz * k, 0.55, o.z + dx * k); if (Math.abs(A.x) > 3.6 || Math.abs(A.z) > 3.6) continue
        B.set(A.x + dx * reach, 0.55, A.z + dz * reach)
        fx.beam(A, B, { color: warm, width: 0.3, life: 0.26, glow: 1.5 }); fx.beam(A, B, { color: '#ffffff', width: 0.09, speed: 30, length: 2.6, glow: 4 })
      }
    }
    if (e.kind === 'row') { run(1, 0); run(-1, 0) }
    if (e.kind === 'col') { run(0, 1); run(0, -1) }
    if (e.kind === 'star') { const r = (e.reach || 1) + 0.6; fx.ring(o, { color: warm, radius: r, life: 0.34, glow: 0.8 }); for (let i = 0; i < 6; i++) { const a = i * 1.0472 + 0.5236; fx.beam(o, B.set(o.x + Math.cos(a) * r, 0.55, o.z + Math.sin(a) * r), { color: '#fff1d0', width: 0.14, life: 0.24, glow: 3 }) } fx.shake(0.06 * r) }
    if (e.kind === 'opal') { const c = sparkColor(this.pieces.gems.set, e.shape); e.cells.forEach((i, k) => this.ctx.time.after((0.1 + k * 0.045) / this.pace, () => { fx.beam(o, at(i, 0.5), { color: c, width: 0.075, life: 0.3, glow: 3.4 }) })) }
    if (e.kind === 'all') { fx.ring(o, { color: '#a9c4ff', radius: 5.5, life: 0.7, glow: 0.3 }); fx.shake(0.4) }
  }
  /** A delivered key slides into the rail. */
  leave(piece) { const v = this.views.get(piece.id); if (!v) return; this.views.delete(piece.id); this.gone.push(v); v.dying = 0; v.away = true }

  // ---- Every update ---------------------------------------------------------

  update(dt) {
    this.t += dt; this.clock += dt
    while (this.queue.length && this.queue[0].due <= this.clock) this.one(this.queue.shift())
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
    const { copy, ring, piece } = v, held = this.held === piece.id
    v.lift += ((held ? 0.24 : 0) - v.lift) * 0.3
    let nx = 0, nz = 0, glow = v.glow + (held ? 0.22 : 0)
    if (this.hint?.ids.includes(piece.id)) { const h = this.hint, w = Math.max(0, Math.sin((this.t - h.from) * 5.2)) ** 2; glow += w * 0.4; if (h.ids[0] === piece.id || h.ids[1] === piece.id) { const d = h.ids[0] === piece.id ? 1 : -1; nx = h.dx * d * w * 0.13; nz = h.dz * d * w * 0.13 } }
    copy.visible = v.z > -4.95 && v.size > 0.02
    copy.position.set(v.x + nx, v.y + v.lift, v.z + nz); copy.rotation.set(v.rx, v.turn, v.rz); copy.scale.setScalar(Math.max(0.02, v.size))
    if (piece.kind === 'gem') look(copy, { glow, cut: piece.cut }); else if (piece.kind === 'opal') look(copy, { glow: glow * 0.5 }); else copy.color.setScalar(1 + glow * 0.8)
    if (ring) { ring.visible = copy.visible; ring.position.set(copy.position.x, copy.position.y - 0.03, copy.position.z); ring.rotation.set(v.rx, piece.cut === 'col' ? Math.PI / 2 : 0, v.rz); ring.scale.copy(copy.scale) }
  }
}
