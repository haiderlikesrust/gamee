import { clamp, Player, THREE } from '@ploot/engine'

// What one person, or one computer that leads a side, holds in his hands: the figures of his side that he steers.
// It is what travels to the other screens. One figure takes seven whole numbers.

// OURS says that the seven are meant: whoever has just handed a figure on sends zeros for it until the others have heard so too.

const PART = ['x', 'z', 'u', 'w', 'y', 'a', 'b'], MOST = 5, OURS = 2048
const FIELDS = Array.from({ length: MOST }, (_, i) => PART.map((p) => p + i)).flat()
const turned = (a) => Math.atan2(Math.sin(a), Math.cos(a))

export class Puppet extends Player {
  /** Names of the numbers that travel with it. who: the figure this person steers himself. */
  static TRAVELS = ['who', ...FIELDS]
  constructor(ctx, seat, g) {
    super(ctx, { at: [0, 0, 0], health: 1 }, 0.3, 1.8)
    this.seat = seat; this.g = g; this.who = -1; this.showHealth = false
    // No width of its own: two puppets never push each other, their figures do that in state.js.
    this.radius = 0
    // The ball asks where somebody stands before it believes a kick. Under the grass, so that it never bumps into this: boots kick, bodies are done by touch.js.
    this.solid = { p: new THREE.Vector3(0, -1.2, 0), q: new THREE.Quaternion(), v: new THREE.Vector3(), w: new THREE.Vector3(), half: { x: 0.01, y: 0.01, z: 0.01 } }
    for (const f of FIELDS) this['_' + f] = 0
  }
  /** Computers carry no name over their heads. */
  get unnamed() { return !this.seat.there }
  get figures() { return this.g.figs[this.seat.side] }
  /** The figure this person steers himself. */
  get fig() { return this.who >= 0 ? this.figures[this.who] ?? null : null }
  step(dt) {
    if (this.ctx.room.mine(this.seat)) return
    for (const f of this.figures) if (this.g.owner(f) === this) f.guess(dt, this.g.arena)
    this.stand()
  }
  /** A message has come in: its numbers become the figures it speaks for. */
  placed() {
    this.g.claims()
    const { now } = this.ctx.time, free = this.g.ball?.held || now - (this.g.kicked ?? -9) < 1.5
    for (const f of this.figures) {
      if (this.g.owner(f) !== this) continue
      const i = f.i, n = (k) => this['_' + k + i]; if (!(n('a') & OURS)) continue
      f.told(n('x') / 100, n('z') / 100, now, free, this); f.vx = clamp(n('u') / 100, -11, 11); f.vz = clamp(n('w') / 100, -11, 11); f.yaw = n('y') / 1000; f.b = n('b'); f.packed = n('a')
    }
  }
  /** Where the engine thinks this player is: his figure. And where the ball may be kicked from: whoever of his is nearest to it. */
  stand() {
    const b = this.g.ball?.position, mine = this.figures.filter((f) => this.g.owner(f) === this), at = this.fig ?? mine[0]
    if (at) { this.position.set(at.x, 0, at.z); this.velocity.set(at.vx, 0, at.vz); this.yaw = at.yaw }
    this.eye.set(this.position.x, 1.7, this.position.z)
    if (!b || !mine.length) return
    let near = mine[0], d = 1e9
    for (const f of mine) { const l = (f.x - b.x) ** 2 + (f.z - b.z) ** 2; if (l < d) { d = l; near = f } }
    this.solid.p.set(near.x, -1.2, near.z); this.solid.v.set(near.vx, 0, near.vz)
  }
  frame(dt) { this.camera?.frame(dt) }
}
FIELDS.forEach((name) => {
  const k = name[0], i = +name[1]
  Object.defineProperty(Puppet.prototype, name, {
    get() {
      const f = this.g.figs[this.seat.side][i]
      if (!f || !f.known || !this.ctx.room.mine(this.seat) || this.g.owner(f) !== this) return 0
      switch (k) { case 'x': return Math.round(f.x * 100); case 'z': return Math.round(f.z * 100); case 'u': return Math.round(f.vx * 100); case 'w': return Math.round(f.vz * 100); case 'y': return Math.round(turned(f.yaw) * 1000); case 'a': return f.packed | OURS; default: return f.b }
    },
    set(v) { this['_' + name] = v },
  })
})
