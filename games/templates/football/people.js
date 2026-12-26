import { clamp, damp, footballer, prepareBodies, THREE } from '@ploot/engine'
import { ACTS } from './figure.js'
import { way } from './arena.js'
import { keeperKit, kitOf } from './look.js'

// The ten bodies. They read the figures, or the tape of a goal, and run, kick, dive and cheer as these say. Looks only.

/** On the back, from the keeper to the one in front. */
export const NUMBERS = [1, 4, 7, 11, 9]
const turned = (a) => Math.atan2(Math.sin(a), Math.cos(a)), BALL = new THREE.Vector3()

export function createPeople(ctx, colors) {
  const men = [0, 1].flatMap((side) => NUMBERS.map((number, i) => {
    const body = footballer({ kit: i ? kitOf(colors[side]) : keeperKit(colors, side), number, keeper: !i, seed: side * 5 + i + 3, boots: ['#f2f2f0', '#15171b', '#e8503a', '#d9e021', '#2f8fe0'][(i * 2 + side) % 5] })
    ctx.scene.add(body.object); ctx.smooth(body.object); body.object.visible = false
    return { body, side, i, x: 0, z: 0, yaw: 0, count: -1, far: false }
  }))
  prepareBodies(ctx, men.map((m) => m.body))
  const people = {
    men,
    /** kits: one per side. */
    wear(kits) { const shirts = kits.map((k) => k.shirt); for (const m of men) m.body.wear(m.i ? kits[m.side] : keeperKit(shirts, m.side, kits[m.side].badge), NUMBERS[m.i]) },
    /** What somebody has bought for his feet. */
    boots(side, i, color) { men.find((m) => m.side === side && m.i === i)?.body.boots(color) },
    hide() { for (const m of men) m.body.object.visible = false },
    /** Puts them where the figures are at once, without running there. */
    jump(figs) { for (const m of men) { const f = figs[m.side][m.i]; if (f) { m.x = f.x; m.z = f.z; m.yaw = f.yaw; m.count = f.count; m.body.motion.rest() } } },
    /** figs: two lists of figures. ball: where it is drawn. */
    frame(dt, figs, ball, exact = null) {
      if (ball) BALL.copy(ball)
      for (const m of men) {
        const f = figs[m.side]?.[m.i], { body } = m; body.object.visible = !!f; if (!f) continue
        // Somebody else's figure is corrected now and then. The picture glides over it.
        if (!exact || exact(f)) { m.x = f.x; m.z = f.z; m.yaw = f.yaw } else {
          m.x += f.vx * dt; m.z += f.vz * dt; const dx = f.x - m.x, dz = f.z - m.z, k = Math.hypot(dx, dz) > 2.5 ? 1 : 1 - Math.exp(-dt * 9); m.x += dx * k; m.z += dz * k; m.yaw = turned(m.yaw + turned(f.yaw - m.yaw) * (k === 1 ? 1 : 1 - Math.exp(-dt * 14)))
        }
        const o = body.object; o.position.set(m.x, 0, m.z); o.rotation.y = m.yaw
        if (m.count !== f.count) { if (m.count >= 0) act(m, f); m.count = f.count }
        body.motion.ready = f.ready ? 1 : Math.hypot(f.vx, f.vz) < 1.2 ? 0.3 : 0; body.motion.holding = !!f.holding
        // Eyes on the ball.
        const a = turned(Math.atan2(BALL.x - m.x, BALL.z - m.z) - m.yaw), d = Math.hypot(BALL.x - m.x, BALL.z - m.z)
        body.lookYaw = damp(body.lookYaw, Math.abs(a) < 1.9 ? clamp(a, -1.05, 1.05) : 0, 8, dt); body.lookPitch = damp(body.lookPitch, clamp((BALL.y - 1.6) / Math.max(1.2, d), -0.7, 0.6), 8, dt)
        body.grounded = true; body.move(f.vx, f.vz); body.update(dt)
      }
    },
  }
  function act(m, f) {
    const name = ACTS[f.act]; if (!name) { m.body.motion.rest(); return }
    const o = { ball: BALL }
    if (name === 'dive') { o.side = (f.b >= 200 ? -1 : 1) * way(m.side); o.high = (f.b % 200) / 60; o.hit = 0.3 } else if (name === 'slide' || name === 'trip' || name === 'knock') { o.side = f.count & 1 ? 1 : -1; if (name !== 'slide') delete o.ball } else if (name === 'header' || name === 'volley') o.hit = 0.12
    else if (name === 'touch') o.hit = 0.05
    else if (ACTS.indexOf(name) >= 14) delete o.ball
    if (f.b && name !== 'dive') o.power = f.b / 100
    m.body.perform(name, o)
  }
  return people
}
