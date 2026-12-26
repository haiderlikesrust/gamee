import { clamp, damp, effects, THREE } from '@ploot/engine'
import { ACTS } from './figure.js'

// What a match sounds and feels like: boots, boards, post and net, grass that flies, and the stands. Nothing in here decides anything.

const N = new THREE.Vector3()

export function createFeel(ctx, g) {
  const { audio, run, fx } = ctx, { look, crowd, arena, ball } = g
  const hall = run.own(audio.loop('crowd', 0.4)), drums = run.own(audio.loop('drums', 0)), quiet = new Map(), counts = new Map(), steps = new Map()
  /** Not more than one of a kind within so many seconds. */
  const again = (key, s) => { const now = ctx.time.real; if ((quiet.get(key) ?? 0) > now) return false; quiet.set(key, now + s); return true }
  const loud = (x, z) => clamp(1.1 - Math.hypot(x - ball.position.x, z - ball.position.z) / 30, 0.15, 1)
  let tense = 0, party = 0
  /** Blades and earth. */
  function turf(x, z, dx, dz, n, power) {
    if (ctx.renderer.quality === 0) return
    const S = effects(ctx).sprites
    for (let i = 0; i < n; i++) { const s = S.next('smoke'); s.x = x + (Math.random() - 0.5) * 0.3; s.z = z + (Math.random() - 0.5) * 0.3; s.y = 0.05; s.vx = dx * power * (0.4 + Math.random()) + (Math.random() - 0.5); s.vz = dz * power * (0.4 + Math.random()) + (Math.random() - 0.5); s.vy = 0.8 + Math.random() * power * 0.7; s.size = 0.035 + Math.random() * 0.05; s.grow = 1.4; s.life = 0.35 + Math.random() * 0.3; s.alpha = 0.8; s.lift = -9; s.drag = 1.2; s.floor = 0; s.color(Math.random() < 0.6 ? '#3f6a2a' : '#4a3a24', 0.1); S.put() }
  }
  const feel = {
    /** Everybody's touches, once each. */
    hit({ by, at, force }) {
      if (!again(`hit${by?.n}`, 0.07) || force < 0.8) return
      const k = clamp(force / 24, 0.05, 1)
      if (force > 6.5) { audio.play('kick', { volume: 0.25 + k * 0.75, pitch: 1.18 - k * 0.3 }); if (force > 13) turf(at.x, at.z, ball.velocity.x * 0.05, ball.velocity.z * 0.05, 5, 1.6) } else if (again('tap', 0.1)) audio.play('tap', { volume: 0.3 + k, pitch: 0.92 + Math.random() * 0.16 })
      if (force > 16) { crowd.cheer(0.2 + k * 0.25); if (again('gasp', 3)) audio.play('gasp', { volume: 0.45 * k }); g.camera.kick = k }
    },
    wall(at, n, force) {
      if (force < 1.6 || !again('wall', 0.07)) return
      const k = clamp(force / 20, 0.08, 1)
      if (n.y > 0.7) audio.play('bounce', { volume: k * 0.9, pitch: 1.05 }); else if (Math.abs(Math.abs(at.z) - arena.HL) < 0.35 && Math.abs(at.x) < arena.GW + 0.3 && at.y < arena.GH + 0.3) { audio.play('post', { volume: 0.4 + k * 0.6 }); audio.play('gasp', { volume: 0.8 }); crowd.cheer(0.5) } else if (at.y < 1.1) audio.play('boards', { volume: 0.2 + k * 0.8, pitch: 1.05 - k * 0.15 })
    },
    /** The ball is over the line. */
    net(side, at, v) { const s = side ? 1 : -1; look.nets[side].value.set(clamp(at.x, -arena.GW + 0.5, arena.GW - 0.5), clamp(at.y, 0.4, arena.GH - 0.3), s * (arena.HL + arena.GD), clamp(v.length() / 34, 0.15, 0.6)); audio.play('net', { volume: 0.9, pitch: 1 }) },
    goal(side) { const ours = side === g.side; look.blink(side, 1); crowd.cheer(1, side ? 1 : -1); audio.play('roar', { volume: ours ? 1 : 0.55 }); if (!ours) audio.play('groan', { volume: 0.7 }); fx.shake(ours ? 0.22 : 0.1); party = 1 },
    save(held) { audio.play('gloves', { volume: 0.9, pitch: held ? 1 : 1.15 }); crowd.cheer(0.5); if (again('gasp', 2)) audio.play('gasp', { volume: 0.6 }) },
    whistle(long = false) { audio.play('whistle', { volume: 0.75 }); if (long) { ctx.time.after(0.35, () => audio.play('whistle', { volume: 0.75 })); crowd.cheer(0.5) } },
    won() { crowd.cheer(1, g.side ? 1 : -1); audio.play('roar', { volume: 1 }); look.blink(g.side, 1) },
    lost() { audio.play('groan', { volume: 0.9 }) },
    update(dt) {
      const s = ball.score, play = s.phase === 'play', p = ball.position
      for (const f of g.all) {
        if (counts.get(f) !== f.count) {
          counts.set(f, f.count); const name = ACTS[f.act]
          if (name === 'slide' || name === 'trip' || name === 'dive' || name === 'knock') { audio.play('turf', { volume: loud(f.x, f.z) * (name === 'slide' ? 0.9 : 0.6), pitch: name === 'trip' ? 0.8 : 1 }); if (name === 'slide') turf(f.x, f.z, Math.sin(f.yaw), Math.cos(f.yaw), 9, 2.4) }
        }
        // Studs, at the pace he runs.
        const v = f.speed; if (v > 4 && !f.down) { const d = (steps.get(f) ?? 0) + v * dt; if (d > 1.7) { steps.set(f, d - 1.7); const l = loud(f.x, f.z); if (l > 0.55) audio.play('stud', { volume: l * clamp(v / 9) * 0.7, pitch: 0.9 + Math.random() * 0.25 }); if (v > 7.4 && Math.random() < 0.5) turf(f.x, f.z, -f.vx * 0.03, -f.vz * 0.03, 1, 1) } else steps.set(f, d) }
        if (f.doing === 'slide' && f.t < 0.5 && Math.random() < dt * 40) turf(f.x + Math.sin(f.yaw) * 0.5, f.z + Math.cos(f.yaw) * 0.5, Math.sin(f.yaw), Math.cos(f.yaw), 1, 1.8)
      }
      // The stands get louder when the ball comes near a goal.
      const close = play ? clamp(1 - (arena.HL - Math.abs(p.z)) / 15) * clamp(1.25 - Math.abs(p.x) / 13) : 0
      tense = damp(tense, close, close > tense ? 3 : 0.8, dt); party = damp(party, 0, 0.35, dt); hall.volume(0.42 + tense * 0.6 + party * 0.5); hall.pitch(0.95 + tense * 0.1)
      drums.volume(s.phase === 'over' ? 0 : 0.32 + party * 0.4 - tense * 0.12)
      if (tense > 0.7 && again('up', 2.5)) crowd.cheer(0.35, p.z > 0 ? -1 : 1)
      void N
    },
  }
  return feel
}
