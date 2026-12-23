import { smooth, THREE } from '@coinop/engine'
import { at } from './tray.js'

// What the order counts does not just vanish: a small copy of the stone, or a chip of ice or rock,
// flies to its line on the card. The number there changes when it arrives, so it is plain what helped.

const SECONDS = 0.62, HIGH = 1.9, GAP = 0.03
const CHIP = { ice: '#cfeaff', rough: '#b79cf0' }
const from = new THREE.Vector3(), to = new THREE.Vector3()

export class Flight {
  constructor(ctx, pieces, card) {
    this.ctx = ctx; this.pieces = pieces; this.card = card; this.list = []
    this.chips = ctx.copies((s) => s.ball([0.13, 0.06, 0.1], { glow: 1.6, seg: 8 }), { max: 64, shadow: false })
  }
  /** Sends what line.last says from a cell to the card. shape is a gem, or undefined for a chip. */
  send(cell, line, shape) {
    const start = at(cell, 0.6), stone = line.kind === 'gems' ? { kind: 'gem', shape } : null
    line.flying = (line.flying ?? 0) + line.last
    const copy = stone ? this.pieces.show(stone, start).copy : this.chips.add({ at: start, color: CHIP[line.kind] })
    if (stone) this.pieces.light(copy, stone, 0.5)
    this.list.push({ copy, line, n: line.last, start, size: stone ? 0.85 : 1, wait: this.list.length * GAP, t: 0 })
  }
  clear() { for (const f of this.list) f.copy.remove(); this.list.length = 0 }
  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const f = this.list[i]
      f.copy.visible = f.wait <= 0
      if (f.wait > 0) { f.wait -= dt; continue }
      f.t = Math.min(1, f.t + dt / SECONDS)
      const k = smooth(f.t), up = Math.sin(f.t * Math.PI) * HIGH
      from.copy(f.start); this.card.spot(f.line, to)
      f.copy.position.lerpVectors(from, to, k); f.copy.position.y += up
      f.copy.rotation.set(0.3 * k, f.t * 5, 0); f.copy.scale.setScalar(f.size * (1 - 0.35 * k))
      if (f.t < 1) continue
      f.copy.remove(); this.list.splice(i, 1); f.line.flying -= f.n
      this.card.bump(f.line); this.ctx.audio.play('tick', { volume: 0.35, pitch: 1.1 + Math.min(8, f.line.have) * 0.04 })
    }
  }
}
