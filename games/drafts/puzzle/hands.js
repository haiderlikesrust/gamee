import { sculpt, THREE } from '@coinop/engine'
import { cell, colOf, inside, rowOf } from './grid.js'
import { at } from './tray.js'

// Mouse, finger, keys and gamepad during a tray. Dragging a stone towards a neighbour swaps them,
// and so does tapping one and then the other. With keys a brass frame walks over the tray: take
// hold, then press the direction to swap. Every way ends in round.swap().

const PULL = 0.36, TOP = 0.34

/** Four brass corners around a cell. */
const corners = () => {
  const s = sculpt().paint({ color: '#ffcf7a', metal: 0.4, rough: 0.3, glow: 1.1 })
  for (const x of [-1, 1]) for (const z of [-1, 1]) { s.box([0.24, 0.05, 0.05], { at: [x * 0.38, 0, z * 0.475], round: 0.015 }); s.box([0.05, 0.05, 0.24], { at: [x * 0.475, 0, z * 0.38], round: 0.015 }) }
  return s.mesh()
}

export class Hands {
  constructor(ctx) {
    this.ctx = ctx; this.spot = new THREE.Vector3(); this.from = new THREE.Vector3(); this.t = 0
    this.frame = corners(); this.second = corners()
    for (const f of [this.frame, this.second]) { f.visible = false; f.traverse((o) => { o.castShadow = false }); ctx.scene.add(f); ctx.smooth(f) }
    this.reset()
  }
  /** Buttons have to be bound for every run. */
  bind() {
    const { input } = this.ctx
    input.bind('take', { keys: ['Space', 'Enter', 'NumpadEnter'], pad: [0] }); input.bind('release', { keys: ['Backspace', 'KeyX'], pad: [1] }); input.bind('hint', { keys: ['KeyH'], pad: [3] })
  }
  reset() { this.held = -1; this.pulled = -1; this.cursor = cell(4, 3); this.keys = false; this.frame.visible = this.second.visible = false }
  /** Cell under the pointer, or -1. */
  under(out = this.spot) { return this.ctx.pointer.onPlane(TOP, out) ? this.cellAt(out) : -1 }
  cellAt(p) { const c = Math.floor(p.x + 4), r = Math.floor(p.z + 4); return inside(r, c) ? cell(r, c) : -1 }

  update(dt, round) {
    this.t += dt
    const { input, pointer } = this.ctx, device = input.device
    // The engine shows a free cursor for a gamepad. Here the frame does that job.
    if (device === 'pad' && pointer.kind !== 'bot') pointer.kind = 'bot'
    this.point(round); this.walk(round)
    if (pointer.pressed) this.keys = false
    const show = this.held >= 0 ? this.held : this.keys ? this.cursor : pointer.present && pointer.kind === 'mouse' && !pointer.down ? this.under() : -1
    this.set(this.frame, show >= 0 && !round.grid.plate[show] ? show : -1, this.held >= 0)
    this.set(this.second, round.wish ? round.wish[1] : -1, true)
    round.stage.held = this.held >= 0 ? round.grid.gem[this.held]?.id ?? -1 : -1
  }
  point(round) {
    const { pointer } = this.ctx
    if (pointer.pressed) {
      this.from.copy(pointer.start); const i = this.cellAt(this.from)
      if (this.held >= 0 && i >= 0 && this.go(round, i)) { this.pulled = -1; return }
      this.pulled = i >= 0 && !round.grid.plate[i] ? i : -1; this.again = i === this.held; this.held = -1
      if (this.pulled >= 0 && !this.again) this.ctx.audio.play('tick', { volume: 0.5, vary: 0.1 })
    }
    if (this.pulled < 0) return
    if ((pointer.down || pointer.released) && pointer.onPlane(TOP, this.spot)) {
      const dx = this.spot.x - this.from.x, dz = this.spot.z - this.from.z, far = Math.max(Math.abs(dx), Math.abs(dz))
      if (far > PULL) {
        const r = rowOf(this.pulled) + (Math.abs(dz) > Math.abs(dx) ? Math.sign(dz) : 0), c = colOf(this.pulled) + (Math.abs(dx) >= Math.abs(dz) ? Math.sign(dx) : 0)
        if (inside(r, c)) round.swap(this.pulled, cell(r, c))
        this.pulled = this.held = -1; return
      }
    }
    if (pointer.down) this.held = this.pulled
    if (pointer.released) { this.held = this.again ? -1 : this.pulled; this.pulled = -1 }
    if (!pointer.down && !pointer.released) { this.pulled = -1 }
  }
  /** Second tap: swaps if the two are neighbours. */
  go(round, i) {
    const a = this.held, near = Math.abs(rowOf(a) - rowOf(i)) + Math.abs(colOf(a) - colOf(i)) === 1
    if (!near) return false
    this.held = -1; round.swap(a, i)
    return true
  }
  walk(round) {
    const { input, audio } = this.ctx
    let dr = 0, dc = 0
    if (input.pressed('left')) dc = -1; else if (input.pressed('right')) dc = 1; else if (input.pressed('up')) dr = -1; else if (input.pressed('down')) dr = 1
    if (dr || dc) {
      if (!this.keys) { this.keys = true; if (this.held >= 0) this.cursor = this.held }
      if (this.held >= 0) { const r = rowOf(this.held) + dr, c = colOf(this.held) + dc; if (inside(r, c)) { round.swap(this.held, cell(r, c)); this.cursor = cell(r, c) } this.held = -1; return }
      const r = (rowOf(this.cursor) + dr + 8) % 8, c = (colOf(this.cursor) + dc + 8) % 8
      this.cursor = cell(r, c); audio.play('tick', { volume: 0.4 })
    }
    if (input.pressed('take')) {
      if (!this.keys) { this.keys = true; return }
      if (this.held >= 0) this.held = -1; else if (!round.grid.plate[this.cursor]) { this.held = this.cursor; audio.play('tick', { pitch: 1.2 }) }
    }
    if (input.pressed('release')) this.held = -1
    if (input.pressed('hint')) round.hint()
  }
  set(f, i, strong) {
    f.visible = i >= 0; if (i < 0) return
    const p = at(i, 0.52); if (f.position.distanceTo(p) > 2.5 || f.position.y < 0.1) f.position.copy(p); else f.position.lerp(p, 0.45)
    f.scale.setScalar(strong ? 1.04 + Math.sin(this.t * 7) * 0.025 : 0.98)
  }
}
