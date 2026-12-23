import { lerp, THREE } from '@coinop/engine'

// Two places for the camera during a run: over the table and looking up at the person opposite.
// layout.js works out the first one from the shape of the screen.

const V = (x, y, z) => new THREE.Vector3(x, y, z)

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
    const fov = lerp(a.fov, b.fov, k), { aspect } = this.layout
    // During a run the engine leaves the shape of the picture alone, so a turned phone needs this.
    if (Math.abs(camera.fov - fov) > 0.001 || Math.abs(camera.aspect - aspect) > 0.001) { camera.fov = fov; camera.aspect = aspect; camera.updateProjectionMatrix() }
  }
}
