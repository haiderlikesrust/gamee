import { clamp } from '@ploot/engine'
import { way } from './arena.js'

// What the ten do when the ball rests: the one who has scored runs off to the stand and the others after him, the other side stands
// there with hands on their heads. Every screen moves its own figures, so everybody sees the same party.

export function createMood(ctx, g) {
  let what = null, since = 0, who = null
  const did = new Map(), once = (f, key, name, b = 0) => { if (did.get(f) === key || f.lock > 0) return; did.set(f, key); f.start(name, b) }
  return {
    /** Whom everybody runs to. */
    get hero() { return what?.is === 'goal' ? who : null },
    goal(side, scorer) { what = { is: 'goal', side }; since = 0; who = scorer; did.clear() },
    over(winner) { what = { is: 'over', side: winner }; since = 0; who = null; did.clear() },
    clear() { what = null; did.clear() },
    step(dt) {
      since += dt; const phase = g.ball.score.phase
      for (const f of g.all) {
        if (!g.mine(f)) continue
        f.run.x = f.run.z = 0; f.run.sprint = false; f.run.face = null; f.want = null; f.ready = f.holding = false; f.plan = null
        if (!what || phase === 'count' || phase === 'break') continue
        if (f.side !== what.side || what.side === null) {
          // Slowly back to the middle.
          if (since > 0.35 + f.i * 0.22) once(f, 'sad', f.i % 3 === 1 ? 'plead' : 'sad'); if (since > 2.2 && f.i) { f.run.z = clamp(-f.z / 8, -1, 1) * 0.28; f.run.x = clamp(-f.x / 8, -1, 1) * 0.28 }
          continue
        }
        if (what.is === 'over') { if (since > 0.2 + f.i * 0.13) once(f, `o${Math.floor((since - f.i * 0.13) / 2.3)}`, f.i % 2 ? 'sky' : 'fists'); continue }
        const s = way(f.side), a = g.arena
        if (f === who) {
          // To the corner on the side of the camera, arms out.
          const x = (who.x * -s > 2 ? -s : who.x * s > 6 ? s : -s) * (a.HW - 3), z = s * (a.HL - 5.5), dx = x - f.x, dz = z - f.z, l = Math.hypot(dx, dz)
          if (since > 0.25) once(f, 'wide', 'wide')
          if (l > 1.6 && f.lock <= 0) { f.run.x = dx / l; f.run.z = dz / l; f.run.sprint = since > 0.4 }
          if ((since > 1.5 && f.speed > 5) || (l < 2.6 && f.speed > 4)) { if (did.get(f) === 'wide') { did.set(f, 'knees'); f.start('knees') } } else if (l < 1.6) once(f, 'knees', 'sky')
        } else if (f.i) {
          const dx = (who?.x ?? 0) + Math.sin(f.i * 2.1) * 1.4 - f.x, dz = (who?.z ?? 0) + Math.cos(f.i * 2.1) * 1.4 - f.z, l = Math.hypot(dx, dz)
          if (since > 0.4 && l > 1.1) { f.run.x = dx / l; f.run.z = dz / l; f.run.sprint = l > 5 } else if (since > 0.4) once(f, `p${Math.floor(since / 1.6)}`, f.i % 2 ? 'fists' : 'sky'); if (since > 0.15) once(f, 'first', 'fists')
        } else once(f, 'keeper', 'sky')
      }
    },
  }
}
