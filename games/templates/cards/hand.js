import { clamp, damp, THREE } from '@ploot/engine'
import { cardMesh, Glow } from './pieces.js'

// The cards you hold. They hang in front of the camera and are laid out in pixels, so they are
// equally large on every screen. One card can be `look` (seen large) or `carry` (follows the
// pointer). play.js decides which.

const DEPTH = 6.2
const spin = new THREE.Quaternion(), Z = new THREE.Vector3(0, 0, 1)

export class Hand {
  constructor(ctx, layout, printer) {
    this.ctx = ctx; this.layout = layout; this.printer = printer; this.cards = []; this.look = -1; this.carry = -1; this.aiming = false; this.down = 0; this.away = 1
    this.at = { x: 0, y: 0 }
  }
  clear() { for (const c of this.cards) this.drop(c); this.cards = []; this.look = this.carry = -1; this.aiming = false }
  drop(c) { c.mesh.removeFromParent(); c.glow.m.dispose() }
  index(uid) { return this.cards.findIndex((c) => c.uid === uid) }

  /** A card arrives from a place on the table. */
  add(uid, id, from) {
    const mesh = cardMesh(this.printer.face(id, true), this.printer.back, false), p = { x: 0, y: 0 }
    mesh.renderOrder = 5
    this.ctx.scene.add(mesh); this.ctx.smooth(mesh)
    this.layout.pixel(from, p)
    const c = { uid, id, mesh, glow: new Glow(mesh, -0.02), x: p.x, y: p.y, w: this.layout.hand(1).card * 0.55, r: 0.5, flip: 1, depth: DEPTH, ready: false }
    this.cards.push(c)
    return c
  }
  /** Takes a card out. The caller owns its mesh from now on. */
  take(uid) { const i = this.index(uid); if (i < 0) return null; const [c] = this.cards.splice(i, 1); if (this.look === i) this.look = -1; else if (this.look > i) this.look--; if (this.carry === i) this.carry = -1; else if (this.carry > i) this.carry--; c.glow.set(null); return c }

  /** Which cards can be paid for. */
  ready(test) { for (const c of this.cards) { c.ready = test(c); c.glow.set(c.ready ? '#ffb24a' : null, 0.85) } }

  /** Index of the card at a pixel, or -1. Uses the places at rest, so cards do not run from the pointer. */
  find(x, y) {
    const n = this.cards.length, h = this.layout.hand(n)
    if (!n) return -1
    if (this.look >= 0 && this.carry < 0) { const c = this.cards[this.look]; if (c && !this.aiming && Math.abs(x - c.x) < c.w * 0.5 && y > c.y + c.w * 0.7 - h.card * 0.4 && y < c.y + c.w * 0.72 && y < h.top) return this.look }
    if (y < h.top) return -1
    const i = Math.round((x - h.x0) / (h.step || 1)), left = h.x0 - h.card / 2, right = h.x0 + h.step * (n - 1) + h.card / 2
    if (x < left - 6 || x > right + 6) return -1
    // Later cards lie on top, so a card's visible strip is on its left.
    const k = Math.floor((x - left) / (h.step || 1))
    return n === 1 ? 0 : clamp(h.step >= h.card * 0.8 ? i : k, 0, n - 1)
  }
  /** True over the large card. */
  onLarge(x, y) { const c = this.cards[this.look]; return !!c && Math.abs(x - c.x) < c.w / 2 && Math.abs(y - c.y) < c.w * 0.7 }

  update(dt) {
    const { layout: L, cards } = this, n = cards.length, h = L.hand(n), mid = (n - 1) / 2, look = this.carry >= 0 ? -1 : this.look
    this.down = damp(this.down, this.away, 9, dt)
    cards.forEach((c, i) => {
      const off = i - mid
      // Cards you can pay for stand a little higher.
      let x = h.x0 + i * h.step, y = h.y + off * off * h.card * 0.012 - (c.ready ? h.card * 0.09 : 0), w = h.card, r = -off * 0.028, depth = DEPTH - i * 0.024, speed = 15
      if (look >= 0 && i !== look) { const push = Math.max(0, h.big * 0.5 - h.step * 0.9) * (L.tall || L.low ? 0.15 : 0.55); x += Math.sign(i - look) * push / Math.abs(i - look) ** 0.7 }
      if (i === look) {
        w = this.aiming ? h.card * 1.25 : h.big; r = 0; depth = DEPTH - 0.9; speed = 20
        x = clamp(L.tall && !this.aiming ? L.W / 2 : x, w / 2 + 8, L.W - w / 2 - 8)
        y = this.aiming ? L.H - w * 0.62 : L.tall ? L.H - h.card * 0.98 - w * 0.7 : L.low ? h.top - w * 0.7 - 2 : L.H - w * 0.7 - 6
      } else if (i === this.carry) { w = h.card * 1.18; r = clamp((this.at.x - c.x) * -0.004, -0.3, 0.3); x = this.at.x; y = this.at.y - (L.finger ? w * 0.5 : 0); depth = DEPTH - 1.1; speed = 26 }
      // Played, and the answer is a moment away: it stays where you let go of it.
      if (c.uid === this.sent && !this.down) { x = c.x; y = c.y; w = c.w; r = c.r; depth = c.depth }
      y += this.down * h.card * 2
      c.x = damp(c.x, x, speed, dt); c.y = damp(c.y, y, speed, dt); c.w = damp(c.w, w, speed, dt); c.r = damp(c.r, r, speed, dt); c.depth = damp(c.depth, depth, 24, dt); c.flip = damp(c.flip, 0, 9, dt)
      L.place(c.x, c.y, c.depth, c.mesh.position); c.mesh.scale.setScalar(L.size(c.w, c.depth))
      c.mesh.quaternion.copy(L.eye.turn).multiply(spin.setFromAxisAngle(Z, c.r))
      if (c.flip > 0.01) c.mesh.rotateY(c.flip * 2.6)
      c.mesh.visible = this.down < 0.97
      c.glow.update(dt)
    })
  }
}
