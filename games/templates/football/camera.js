import { clamp, damp, THREE } from '@ploot/engine'
import { way } from './arena.js'

// The camera of a broadcast: from the side, a little above the stands, along with the ball. It follows a point that itself follows
// the ball softly, so nothing jumps when the ball changes its direction. Everybody attacks to the right.

const LOOK = new THREE.Vector3()

export function createCamera(ctx, g, me) {
  const s = way(me.seat.side), at = { x: 0, z: 0, vx: 0, vz: 0, near: 0 }
  const c = { show: null, first: true, fov: 30, kick: 0, reset() { c.first = true } }
  c.frame = (dt) => {
    const cam = ctx.camera, { arena } = g, tall = cam.aspect < 1
    if (c.show) { const v = c.show; cam.up.set(0, 1, 0); cam.position.copy(v.from); cam.lookAt(v.look); lens(cam, v.fov); return }
    // After a goal the eye stays with whoever has scored it.
    const party = g.ball.score.phase === 'goal' && g.net, hero = party && ctx.time.now - g.net.t > 0.7 ? g.mood.hero : null, b = hero ?? (party ? g.net.at : g.ball.mesh?.position ?? g.ball.position), v = g.ball.velocity, f = party ? null : me.fig, live = !g.ball.held
    // A little ahead of the ball, a little towards the figure that is steered.
    let x = b.x + (live ? clamp(v.x * 0.22, -2.5, 2.5) : 0), z = b.z + (live ? clamp(v.z * 0.3, -4.5, 4.5) : 0)
    if (f) { const far = Math.hypot(f.x - b.x, f.z - b.z), k = 0.22 * clamp(2 - far / 14); x += (f.x - b.x) * k; z += (f.z - b.z) * k }
    z = clamp(z, -arena.HL + (tall ? 4 : 8), arena.HL - (tall ? 4 : 8)); x = s * clamp(x * s, -arena.HW * 0.42, arena.HW * 0.6)
    if (c.first) { at.x = x; at.z = z; at.vx = at.vz = 0 } else {
      // A spring without swinging: soft at the start, soft at the end.
      const w = 4.2; for (const [k, to] of [['x', x], ['z', z]]) { const v0 = at['v' + k], a = w * w * (to - at[k]) - 2 * w * v0; at['v' + k] = v0 + a * dt; at[k] += at['v' + k] * dt }
    }
    // Nearer when it gets close to a goal.
    const close = clamp((Math.abs(at.z) - arena.HL * 0.35) / (arena.HL * 0.5)); at.near = c.first ? close : damp(at.near, close, 1.4, dt)
    c.kick = damp(c.kick, 0, 7, dt)
    const back = (tall ? 21 : 24.5) - at.near * 2.5, high = (tall ? 12.5 : 10.8) - at.near * 1
    cam.up.set(0, 1, 0); cam.position.set(at.x * 0.72 - s * back, high - c.kick * 0.2, at.z - s * at.near * 1.5); LOOK.set(at.x - s * (tall ? 1.6 : 0.6), 0.6, at.z); cam.lookAt(LOOK)
    lens(cam, (tall ? 46 : 27) - at.near * 2)
    c.first = false
  }
  const lens = (cam, fov) => { c.fov = fov; if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix() } }
  return c
}
