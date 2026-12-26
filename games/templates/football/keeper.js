import { clamp, THREE } from '@ploot/engine'
import { way } from './arena.js'

// The one with the gloves. He stands where the goal looks smallest, sees a shot a moment after it was hit, steps or flies
// into its way, holds what is slow and pushes away what is hard. Then he brings the ball back into play. He is a person: now and
// then he sees it late, misjudges it or has it slip through his gloves, and he remembers the corner in which somebody likes to shoot.

const P = new THREE.Vector3()

export function createKeepers(ctx, g) {
  const { arena, ball, tune } = g, B = ball.position, U = ball.velocity, now = () => ctx.time.now

  /** From a place on the pitch the way that halves what he sees of the goal, one metre long. Whoever stands on it is as far from one post as from the other. */
  const halves = (x, z, line) => { const dz = line - z, a = Math.hypot(-arena.GW - x, dz) || 1, b = Math.hypot(arena.GW - x, dz) || 1, u = (-arena.GW - x) / a + (arena.GW - x) / b, w = dz / a + dz / b, l = Math.hypot(u, w) || 1; return { x: u / l, z: w / l } }

  /** -1 to 1: the side he expects a shot on. learns is the corner they like, habit whether they like the far post, wherever they come from. */
  const leans = (f) => clamp((f.learns ?? 0) - (f.habit ?? 0) * clamp(B.x / 1.5, -1, 1), -1, 1)

  /** Both hands around it, or a fist when it comes too hard. */
  function save(f, dist) {
    const q = g.skill(f), v = U.length(), s = way(f.side), side = Math.sign(B.x - f.x) || 1; f.saved = now(); f.shot = null
    if (v < 12.5 + q * 7 && dist < 0.75 && ctx.rng.next() < 0.55 + q * 0.42) { take(f); g.saves?.(f, v, true); return }
    // He gets a hand to it, and it goes in all the same. Not when he has seen it coming for long.
    if (dist > 0.16 && ctx.rng.next() < clamp((v - 15) / 13) * (0.62 - q * 0.5) * clamp(1.25 - (f.saved - (f.sees ?? 0)) * 1.6, 0.12, 1)) { g.touch.send(f, U.x * 0.7 + side * ctx.rng.next() * 1.5, U.y * 0.5 + 0.8, U.z * 0.72); f.cool = 0.5; g.feel.save(false); return }
    const out = 0.25 + ctx.rng.next() * 0.35; g.touch.send(f, side * v * (0.3 + ctx.rng.next() * 0.25), 2 + ctx.rng.next() * 3.5, s * v * out); f.cool = 0.5; g.saves?.(f, v, false)
  }
  function take(f) { f.holding = true; f.hold = now(); f.want = null; f.plan = null; if (!f.down) f.start('catch'); g.pass = null }

  /** What he does when nobody steers him, and his hands always. moved: somebody steers his legs. */
  function step(f, moved) {
    const s = way(f.side), line = -s * arena.HL, t = now(), { run } = f, d = Math.hypot(f.x - B.x, f.z - B.z), q = g.skill(f)
    if (f.holding) {
      f.ready = false
      // The ball goes with his gloves.
      if (!ball.held && !f.plan && t - (f.carry ?? 0) > 0.065) { f.carry = t; const h = f.down ? 0.45 : 1.12, r = f.down ? 0.7 : 0.4; P.set(f.x + Math.sin(f.yaw) * r + f.vx * 0.07, h, f.z + Math.cos(f.yaw) * r + f.vz * 0.07); g.touch.send(f, clamp((P.x - B.x) / 0.07, -12, 12), clamp((P.y - B.y) / 0.07, -9, 9) + tune.gravity * 0.035, clamp((P.z - B.z) / 0.07, -12, 12)) }
      if (!moved && !f.down) {
        run.sprint = false; run.face = s > 0 ? 0 : Math.PI
        const box = line + s * 5; run.x = 0; run.z = Math.abs(f.z - box) > 0.6 && t - f.hold > 0.5 ? clamp(box - f.z, -1, 1) * 0.45 : 0
        if (t - f.hold > 1.5 && !f.plan) distribute(f)
      } else if (!f.plan && t - f.hold > 6) distribute(f)
      return
    }
    if (ball.held) { f.shot = null; return }
    const hands = (B.x - f.x) * (B.x - f.x) + (B.z - f.z) * (B.z - f.z)
    // A flying keeper: from his chest to his gloves.
    if (f.doing === 'dive' && f.t < 0.95 && t - (f.saved ?? -9) > 0.6) {
      const side = f.b >= 200 ? -1 : 1, high = (f.b % 200) / 60, k = clamp((f.t - 0.03) / 0.25), y = f.t < 0.5 ? 0.9 + (high - 0.9) * k : 0.3
      let best = 9; for (let i = 0; i <= 3; i++) { const o = (i / 3) * 1.5 * k; best = Math.min(best, Math.hypot(B.x - (f.x + side * o), (B.y - (0.9 + (y - 0.9) * (i / 3))) * 0.9, (B.z - f.z) * 0.8)) }
      if (best < 0.34 + q * 0.16 + (f.near ?? 0) * 0.12) save(f, best)
      return
    }
    if (f.down || f.lock > 0.1 || f.cool > 0) return
    const inBox = Math.abs(B.z - line) < 8.5 && Math.abs(B.x) < 9, theirs = g.last?.side !== f.side || !g.pass
    // Whatever comes to him he catches.
    if (inBox && hands < 0.62 && B.y < 2.35 && t - (f.saved ?? -9) > 0.35 && !(g.holder && g.holder.side === f.side)) { if (U.length() > 9) save(f, Math.sqrt(hands)); else if (!g.holder || g.holder.side !== f.side) { const h = g.holder; if (!h || ctx.rng.next() < 0.5) take(f) } return }

    // A shot: he sees it a moment late.
    const key = ball.line.touches.at(-1)?.k ?? 0
    if (key !== f.key || t > (f.look ?? 0)) {
      f.look = t + 0.1; const c = g.last?.side === f.side && U.lengthSq() < 100 ? null : g.touch.crossing(f.side, 1.6, Math.abs(f.z))
      if (key !== f.key) {
        // How late he sees it, and by how much he is wrong. In a corner he has learnt he is earlier.
        const knows = c ? Math.max(0, leans(f) * Math.sign(c.x)) : 0, near = clamp((8.5 - d) / 5.5); f.key = key; f.wrong = (ctx.rng.next() + ctx.rng.next() - 1) * (0.25 + (1 - q) * 0.95) * clamp(U.length() / 24, 0.2, 1.1) * (1 + near * 0.4) * (1 - knows * 0.5); f.from = B.x; f.near = near
        // Close to it he does not wait: he makes himself wide while the other one draws back.
        f.sees = t + (0.05 + (1 - q) * 0.17 + ctx.rng.next() * 0.12 - knows * 0.08) * (1 - near * 0.8)
      }
      f.shot = c && Math.abs(c.x) < arena.GW + 0.5 && c.y < arena.GH + 0.35 ? { x: c.at.x, y: c.at.y, v: c.v, goal: c.x, at: t + c.at.t } : null
    }
    const c = f.shot
    if (c && t >= f.sees) {
      if (f.learnt !== f.key && c.v > 11) { f.learnt = f.key; const to = clamp(c.goal / 1.9, -1, 1); f.learns = (f.learns ?? 0) * 0.62 + to * 0.38; f.habit = (f.habit ?? 0) * 0.62 - to * clamp((f.from ?? 0) / 1.5, -1, 1) * 0.38 }
      const left = c.at - t, need = c.x + f.wrong - f.x, far = Math.abs(need), steps = 0.45 + Math.max(0, left - 0.1) * 3.6
      f.ready = true; run.face = s > 0 ? 0 : Math.PI; run.sprint = false; run.z = 0
      // On his feet as far as they carry him, and there he stands still.
      if (far < 0.5 && c.y < 2.2) { run.x = clamp(need * 3 - f.vx * 0.25, -1, 1); return }
      if (far < steps && left > 0.3) { run.x = clamp(need * 2 - f.vx * 0.2, -1, 1); return }
      if (left < 0.5 + q * 0.06) {
        const side = Math.sign(need) || 1, v = clamp((far - 0.85) / Math.max(0.16, left), 0.6, 4.2 + q * 3.4); f.yaw = s > 0 ? 0 : Math.PI
        f.start('dive', Math.round(clamp(c.y, 0.15, 2.3) * 60) + (side < 0 ? 200 : 0)); f.vx = side * v; f.vz = 0; f.dive = { side, left }; f.ready = false; run.x = 0
      }
      return
    }
    f.ready = Math.abs(B.z - line) < 20 && g.holder?.side !== f.side
    if (moved) { run.face = null; return }
    // Out of his goal when a rival is alone in front of it, or when he is first at a loose ball.
    const h = g.holder, back = g.figs[f.side].some((m) => !m.keeper && !m.down && (m.z - B.z) * s < 0.5 && Math.abs(m.x - B.x) < 5), rush = h && h.side !== f.side && !back && Math.abs(B.z - line) < 13 && d < 9
    const loose = !h && inBox && theirs && U.length() < 10 && g.first?.f === f
    if (rush || loose) {
      ball.ahead(clamp(d / 9, 0, 0.6), P); if (rush && d > 1.8) { const w = halves(P.x, P.z, line); P.x += w.x * 1.4; P.z += w.z * 1.4 }
      const x = P.x - f.x, z = P.z - f.z, l = Math.hypot(x, z) || 1; run.x = x / l; run.z = z / l; run.sprint = d > 2.5; run.face = Math.atan2(x, z); f.ready = d < 3
      if (rush && d < 1.7 && f.lock <= 0) { if (ctx.rng.next() < 0.03 + q * 0.09) { g.touch.tackle(f) } }
      return
    }
    // Otherwise on the line between ball and goal, farther out when the ball is far away.
    const dz = B.z - line, l_ = Math.abs(dz), out = Math.max(clamp(l_ * 0.3, 0.6, 2.6), clamp(0.7 + (l_ - 6) * 0.13, 0.7, 5)), w = halves(B.x, B.z, line), tx = clamp(B.x + (w.x / (Math.abs(w.z) || 1)) * Math.max(0, Math.abs(dz) - out) + leans(f) * 0.75 * clamp((20 - l_) / 8), -arena.GW + 0.5, arena.GW - 0.5), tz = line + s * out, x = tx - f.x, z = tz - f.z, l = Math.hypot(x, z)
    run.sprint = l > 5; run.face = l > 4 ? null : Math.atan2(B.x - f.x, B.z - f.z); if (l > 0.18) { const m = clamp(l / 1.1, 0.25, 1); run.x = (x / l) * m; run.z = (z / l) * m } else run.x = run.z = 0
  }
  /** Who gets it: somebody who stands free, nearer ones first. */
  function distribute(f) {
    let best = null, most = -9
    for (const m of g.figs[f.side]) { if (m === f || m.down) continue; const near = g.touch.foe(m).d, d = Math.hypot(m.x - f.x, m.z - f.z), v = clamp(near / 5) - Math.abs(d - 12) / 40 - g.closed(f.x, f.z, m.x, m.z, 1 - f.side, 12) * 0.6 + ctx.rng.next() * 0.2; if (v > most) { most = v; best = m } }
    if (best) g.touch.throwOut(f, { to: best })
  }
  return { step }
}
