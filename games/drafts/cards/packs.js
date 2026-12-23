import { damp, THREE } from '@coinop/engine'
import { cardMesh } from './pieces.js'

// Cards seen from behind: the two decks and the fan in the rival's hand.

const X = new THREE.Vector3(1, 0, 0)

/** A deck. Its height shows how many cards are left. */
export class Deck {
  constructor(ctx, material) {
    this.root = new THREE.Group(); ctx.scene.add(this.root); this.cards = []
    // Seven sheets stand for up to twenty cards.
    for (let i = 0; i < 7; i++) { const m = cardMesh(material, material); m.rotation.x = Math.PI / 2; m.rotation.z = Math.sin(i * 9.1) * 0.035; m.position.set(Math.sin(i * 5) * 0.012, 0, Math.cos(i * 7) * 0.012); this.root.add(m); this.cards.push(m) }
    this.left = 0
  }
  place(p) { this.root.position.copy(p.at); this.root.rotation.y = p.turn }
  set(n) { this.left = n; const shown = Math.min(7, Math.ceil(n / 3)); this.cards.forEach((m, i) => { m.visible = i < shown; m.position.y = 0.02 + (i / 7) * n * 0.016 * (7 / Math.max(1, shown)) * (shown / 7) }) }
  top(out) { return out.copy(this.root.position).setY(0.15 + this.left * 0.016) }
}

/** The rival's cards, seen from the back. Only their number is known, here and to the rival's rules. */
export class Fan {
  constructor(ctx, material) { this.ctx = ctx; this.material = material; this.root = new THREE.Group(); ctx.scene.add(this.root); this.cards = []; this.n = 0 }
  place(at) { this.root.position.copy(at); this.root.rotation.set(-0.5, 0.1, 0) }
  set(n) {
    while (this.cards.length < n) { const m = cardMesh(this.material, this.material); m.scale.setScalar(0.72); m.position.set(0, 0.8, -0.4); this.root.add(m); this.ctx.smooth(m); this.cards.push(m) }
    this.n = n
  }
  /** Where a card leaves the fan. */
  tip(out) { return out.copy(this.root.position).add(X.set(0.2, 0.35, 0.2)) }
  update(dt, t) {
    this.cards.forEach((m, i) => {
      m.visible = i < this.n
      if (!m.visible) { m.position.y = 0.8; return }
      const off = i - (this.n - 1) / 2, a = -off * Math.min(0.17, 0.95 / Math.max(1, this.n)), r = 1.9
      m.position.x = damp(m.position.x, -Math.sin(a) * r, 9, dt); m.position.y = damp(m.position.y, (Math.cos(a) - 1) * r + Math.sin(t * 1.1 + i * 0.4) * 0.012, 9, dt); m.position.z = damp(m.position.z, i * 0.022, 9, dt); m.rotation.z = damp(m.rotation.z, a, 9, dt)
    })
  }
}
