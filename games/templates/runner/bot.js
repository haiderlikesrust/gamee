import { angleDelta, clamp, THREE } from '@coinop/engine'
import { FALL, peak, reach } from './moves.js'

// Plays the game by itself for tests. It only uses the controls a person has:
// run toward the next piece, jump at the edge, jump again or glide when short.

const at = new THREE.Vector3(), late = new THREE.Vector3(), D2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)

export function createBot(ctx, course, critters) {
  const { bot, physics } = ctx, m = course.moves
  let passed = -1, waited = 0, hunt = null

  /** Pushes the stick toward a point, whatever the camera does. */
  const steer = (p, to, amount) => { const a = angleDelta(p.yaw, Math.atan2(to.x - p.position.x, to.z - p.position.z)); bot.move(-Math.sin(a) * amount, Math.cos(a) * amount) }
  /** Seconds until the feet come down to a height, without any more jumps. */
  const falling = (vy, h) => { const g = m.gravity * FALL; if (vy > 0) { const top = h + (vy * vy) / (2 * m.gravity); return top <= 0 ? 0 : vy / m.gravity + Math.sqrt((2 * top) / g) } return h <= 0 ? 0 : (vy + Math.sqrt(vy * vy + 2 * g * h)) / g }

  function goal(p) {
    let o = course.current.order + 1
    if (p.grounded && course.current.order > passed) passed = -1
    const here = course.current
    if (here.kind === 'draft' && passed < here.order && p.position.y < here.exit.y + 0.4) return here
    if (here.kind === 'draft' && passed < here.order) passed = here.order
    while (course.get(o)) {
      const q = course.get(o)
      if (q.kind !== 'draft') return q
      if (passed < o && (p.position.y < q.exit.y + 0.4 || D2(p.position, q) > q.r + 1)) return q
      passed = Math.max(passed, o); o++
    }
    return here
  }

  return function play() {
    const p = ctx.player
    if (!p || p.dead) return
    const pos = p.position, run = m.run * p.speedScale, q = goal(p), draft = q.kind === 'draft'
    const spotIn = (s) => (q.predict ? q.predict(s, at) : at.set(q.x, q.y, q.z))
    bot.hold('dash', false)

    if (p.grounded) {
      const here = course.current, bridge = here.kind === 'bridge' ? here : null
      // A saw ahead: hop over it.
      if (bridge) {
        const sn = Math.sin(bridge.turn), cs = Math.cos(bridge.turn), side = (pos.x - bridge.x) * cs - (pos.z - bridge.z) * sn
        for (const s of bridge.saws) { const ahead = (s.x - pos.x) * sn + (s.z - pos.z) * cs; if (ahead > 0.6 && ahead < 2.2 && Math.abs(s.offset(0.25) - side) < 1.7) { bot.press('jump'); bot.hold('jump', true) } }
      }
      const foe = critters.live.find((c) => !c.dead && D2(c.position, pos) < 4 && D2(c.position, pos) > 1 && Math.abs(c.position.y - pos.y) < 1)
      if (foe && here.kind === 'isle') { hunt = foe; steer(p, foe.position, 1); if (D2(foe.position, pos) < 3) { bot.press('jump'); bot.hold('jump', true) } return }
      hunt = null
      const flight = clamp(D2(spotIn(0.5), pos) / run, 0.35, 1.1), to = spotIn(flight), d = D2(to, pos), gap = d - q.r * 0.75, dy = draft ? 0 : to.y - pos.y
      const dx = (to.x - pos.x) / (d || 1), dz = (to.z - pos.z) / (d || 1), next = physics.groundAt(pos.x + dx * 0.75, pos.z + dz * 0.75, pos.y + 0.6, 0.12), edge = next < pos.y - 0.6
      const later = q.predict ? Math.max(dy, q.predict(flight + 0.35, late).y - pos.y) : dy, moving = q.predict || here.predict, can = !q.open && (!moving || (d - q.r * 0.85 < reach(m, 'double', later) * 0.92 && later < peak(m, 'double') * 0.8)), climb = q.kind === 'ledge' || q.kind === 'cliff'
      if (climb ? gap < 1.5 : edge) {
        waited += 1 / 60
        if (can || waited > 9) { bot.press('jump'); bot.hold('jump', true); steer(p, to, 1); waited = 0 } else { bot.hold('jump', false); bot.move(0, 0) }
        return
      }
      waited = 0; bot.hold('jump', false); steer(p, to, 1)
      // Long straight runs are quicker with a dash.
      if (!bridge && gap > 9 && next > pos.y - 0.1 && D2(here, pos) < here.r * 0.4 && Math.floor(ctx.time.now * 60) % 40 === 0) bot.hold('dash', true)
      return
    }

    // In the air.
    if (hunt && !hunt.dead && p.velocity.y < 6) { const d = D2(hunt.position, pos), t = Math.max(0.05, falling(p.velocity.y, pos.y - hunt.position.y - 0.6)); steer(p, hunt.position, clamp(d / (t * run))); bot.hold('jump', p.velocity.y > 0); return }
    const t = Math.max(0.05, falling(p.velocity.y, pos.y - q.y)), to = spotIn(t), d = D2(to, pos), short = d > q.r * 0.9 && d - q.r * 0.55 > run * t * 0.92, low = !draft && d > q.r * 0.9 && p.velocity.y < 1.5 && pos.y < to.y + 0.15
    steer(p, to, draft ? clamp(d / 1.2) : clamp(d / (Math.max(t, 0.12) * run)))
    let hold = p.velocity.y > 0.2
    if (p.velocity.y < 1.2 && (short || low) && p.lift <= 0 && !(draft && d < q.r)) {
      if (p.jumps > 0) { bot.press('jump'); hold = true } else if (short && p.dashes > 0 && p.velocity.y < -1) bot.hold('dash', true); else hold = short
    } else if (course.current.kind === 'bloom' && p.velocity.y < 0 && d > 2.4) hold = true
    bot.hold('jump', hold)
  }
}
