import { clamp, lerp, THREE } from '@coinop/engine'

// Where everything lies, for wide screens, upright phones and phones on their side. All
// other files ask here, so a new screen shape is one more case in measure().

/** Middle of the two rows of cards, yours and theirs. */
export const ROWS = [1.2, -1.1]
const KEYS = ['left', 'right', 'up', 'down', 'endTurn']
export const SLOT = 1.17
export const TALL = 1.4
const V = (x, y, z) => new THREE.Vector3(x, y, z)
const UP = V(0, 1, 0), p = V(0, 0, 0)

export class Layout {
  constructor(ctx) { this.ctx = ctx; this.view = { pos: V(0, 0, 0), look: V(0, 0, 0), fov: 34 }; this.eye = { right: V(1, 0, 0), up: V(0, 1, 0), forward: V(0, 0, -1), turn: new THREE.Quaternion() }; this.measure(true) }

  /** True for a finger. A laptop with a touch screen is one only until a mouse or a key is used. */
  get finger() { const { input, pointer } = this.ctx; return !this.keys && (pointer.kind === 'touch' || (input.touch && !pointer.present)) }

  /** Notices whether keys or a finger were used last. Once an update. */
  watch() {
    const { input, pointer } = this.ctx
    if (pointer.pressed) this.keys = false; else if (KEYS.some((k) => input.pressed(k))) this.keys = true
  }

  /** Recomputes when the window changed. Returns true if it did. */
  measure(force = false) {
    const W = innerWidth, H = innerHeight
    if (!force && W === this.W && H === this.H) return false
    this.W = W; this.H = H; this.aspect = W / H
    const tall = (this.tall = W / H < 0.95), low = (this.low = !tall && H < 500)
    // Slips of paper grow with large screens.
    this.ui = tall ? clamp(W / 460, 1, 1.5) : clamp(H / 760, 1, 1.7)
    // Share of the screen, from the bottom, that belongs to the hand.
    const hand = (this.handShare = tall ? 0.235 : low ? 0.25 : 0.215)
    this.view.fov = tall ? 38 : 32
    const pitch = tall ? 1.02 : 0.88, bottom = -1 + hand * 2, top = tall ? 0.7 : low ? 0.93 : 0.86
    // The far edge that has to be visible, the near edge above the hand, the width.
    const far = tall ? -3.3 : -3.0, near = tall ? 3.55 : 2.02, half = tall ? 3.02 : 5.52
    this.solve(pitch, far, near, half, top, bottom)
    this.plates = tall
      ? [{ at: V(-1.62, 0.36, 2.92), wide: 2.55 }, { at: V(0, 0.42, -2.5), wide: 3.2 }]
      : [{ at: V(-4.25, 0.38, 1.42), wide: 2.4 }, { at: V(0, 0.4, -2.46), wide: 3 }]
    this.end = tall ? { at: V(1.72, 0.36, 2.92), wide: 2.3 } : { at: V(4.55, 0.36, 0.02), wide: 2.05 }
    this.candles = tall ? { at: V(-2.72, 0, 3.75), step: 0.36 } : { at: V(-5.45, 0, 0.35), step: 0.3 }
    this.decks = tall ? [{ at: V(2.5, 0, 4.2), turn: 0.12 }, { at: V(2.55, 0, -2.75), turn: -0.1 }] : [{ at: V(4.75, 0, 1.75), turn: 0.1 }, { at: V(4.3, 0, -2.0), turn: -0.12 }]
    // A free place on the table for the stand of a card pack.
    this.stand = tall ? { at: V(2.95, 0, -4.25), turn: -0.25, scale: 0.62 } : { at: V(-4.6, 0, -1.1), turn: 0.3, scale: 0.62 }
    this.fan = tall ? V(-1.3, 0.8, -3.95) : V(-1.4, 0.75, -3.9)
    return true
  }

  /** Finds the nearest camera that sees the given stretch of table between two heights on the screen. */
  solve(pitch, far, near, half, top, bottom) {
    const { fov } = this.view, tan = Math.tan((fov * Math.PI) / 360), s = Math.sin(pitch), c = Math.cos(pitch)
    // A point (x, 0, z) seen from height h and depth d: depth along the view and height on the screen.
    const at = (h, d, z) => { const dy = -h, dz = z - d, f = -dy * s + -dz * c, u = dy * c + -dz * s; return { f, y: u / (f * tan) } }
    let h = 5, d = 5
    for (h = 5; h < 60; h += 0.15) {
      // Slide the camera until the far edge sits at the top.
      let lo = -10, hi = 60
      for (let i = 0; i < 30; i++) { d = (lo + hi) / 2; if (at(h, d, far).y > top) hi = d; else lo = d }
      const spare = at(h, d, near).y - bottom
      if (spare < 0) continue
      // With room to spare the table sits in the middle of its share of the screen.
      if (spare > 0.02) { let lo = d - 12, hi = d; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (at(h, m, near).y - bottom > spare * 0.5) hi = m; else lo = m } d = (lo + hi) / 2 }
      const n = at(h, d, near), f = at(h, d, far)
      if (n.f > 1 && f.f > 1 && half / (Math.min(n.f, f.f) * tan * this.aspect) <= 0.985) break
    }
    const v = this.view
    v.pos.set(0, h, d); v.look.set(0, 0, d - h / Math.tan(pitch))
    const m = new THREE.Matrix4().lookAt(v.pos, v.look, UP), e = this.eye
    e.turn.setFromRotationMatrix(m); e.right.setFromMatrixColumn(m, 0); e.up.setFromMatrixColumn(m, 1); e.forward.setFromMatrixColumn(m, 2).negate()
    this.tan = tan
  }

  /** Centre of a creature's card. side 0 is the player. */
  slot(side, i, n, out = V(0, 0, 0)) { return out.set((i - (n - 1) / 2) * SLOT, 0.02, ROWS[side]) }

  /** A point that shows up at pixel x, y when it is `depth` away from the table camera. */
  place(x, y, depth, out = V(0, 0, 0)) {
    const { eye, view, tan, aspect } = this, nx = (x / this.W) * 2 - 1, ny = 1 - (y / this.H) * 2
    return out.copy(view.pos).addScaledVector(eye.forward, depth).addScaledVector(eye.right, nx * tan * aspect * depth).addScaledVector(eye.up, ny * tan * depth)
  }
  /** The same for things that hang on the camera itself, wherever it looks. */
  front(x, y, depth, out) { const k = this.unit(depth); return out.set((x - this.W / 2) * k, (this.H / 2 - y) * k, -depth) }
  /** Free pixels between your name plate and the hand on tall screens. */
  get gap() { const { x, z } = this.plates[0].at; return this.hand(5).top - this.pixel(V(x, 0, z + 0.42), {}).y }
  /** Size of one pixel at a depth in front of the camera. */
  unit(depth) { return (2 * Math.tan((this.ctx.camera.fov * Math.PI) / 360) * depth) / this.H }

  /** World size of something that should be `px` wide at that depth. */
  size(px, depth) { return (px / this.H) * 2 * this.tan * depth }

  /** Pixel of a world point, seen from the table camera. */
  pixel(v, out) { const e = this.eye; p.copy(v).sub(this.view.pos); const f = p.dot(e.forward); out.x = ((p.dot(e.right) / (f * this.tan * this.aspect)) * 0.5 + 0.5) * this.W; out.y = (0.5 - (p.dot(e.up) / (f * this.tan)) * 0.5) * this.H; return out }

  /** How the cards in the hand are laid out, in pixels. */
  hand(n) {
    const { W, H, tall, low } = this, card = tall ? clamp(Math.min(W * 0.27, H * 0.145), 84, 150) : clamp(H * (low ? 0.24 : 0.205), 78, 260)
    const room = tall ? W - 20 : Math.min(W * 0.56, card * 6.2), step = n > 1 ? Math.min(card * (tall ? 0.8 : 0.86), (room - card) / (n - 1)) : 0
    const y = H - card * 1.4 * (tall ? 0.46 : low ? 0.3 : 0.36)
    return { card, step, x0: W / 2 - (step * (n - 1)) / 2, y, top: y - card * 0.74, big: tall ? Math.min(W * 0.72, 330, H * 0.4) : low ? H * 0.5 : clamp(H * 0.4, 230, 520) }
  }
}

// Two places for the camera during a run: over the table and looking up at the person opposite.
// layout.js works out the first one from the shape of the screen.


export class Seat {
  constructor(ctx, layout) { this.ctx = ctx; this.layout = layout; this.k = 0; this.goal = 0; this.pos = V(0, 0, 0); this.look = V(0, 0, 0); this.t = 0 }
  /** Where you look when someone sits down opposite you. */
  get meet() { const tall = this.layout.tall; return tall ? { pos: V(0.6, 5.4, 9.5), look: V(0, 3.1, -7.4), fov: 38 } : { pos: V(-1.5, 5.4, 7.2), look: V(-0.7, 4.6, -7.4), fov: 34 } }
  /** at: 'table' or 'meet'. now skips the way there. */
  go(at, now = false) { this.goal = at === 'table' ? 1 : 0; if (now) this.k = this.goal }
  /** True when the table is in view and still. */
  get ready() { return this.k > 0.97 }
  update(dt) {
    this.t += dt
    this.k = this.goal > this.k ? Math.min(this.goal, this.k + dt / 1.15) : Math.max(this.goal, this.k - dt / 1.15)
    const { camera } = this.ctx, a = this.meet, b = this.layout.view, k = this.k * this.k * (3 - 2 * this.k)
    this.pos.lerpVectors(a.pos, b.pos, k); this.look.lerpVectors(a.look, b.look, k)
    // The eye is never quite still while it looks at a person.
    this.pos.x += Math.sin(this.t * 0.5) * 0.1 * (1 - k); this.pos.y += Math.sin(this.t * 0.37) * 0.06 * (1 - k)
    camera.position.copy(this.pos); camera.lookAt(this.look)
    const fov = lerp(a.fov, b.fov, k)
    if (Math.abs(camera.fov - fov) > 0.001) { camera.fov = fov; camera.updateProjectionMatrix() }
  }
}
