import { clamp, THREE } from '@ploot/engine'
import { way } from './arena.js'

// How computers play. Ten times a second a side agrees on who goes for the ball, who covers, whom to mark and where to stand
// free. Whoever has the ball weighs shot, pass and running with it. Skill from 0 to 1 is how fast and how well he does that.

const P = new THREE.Vector3(), turned = (a) => Math.atan2(Math.sin(a), Math.cos(a))

export function createBrains(ctx, g) {
  const { arena, ball, all, figs, tune } = g, { HL, HW, GW } = arena, B = ball.position, now = () => ctx.time.now
  let due = 0, turn = 0
  g.race = [null, null]

  /** When everybody could be at the ball, and where. */
  function race() {
    g.race[0] = g.race[1] = null
    for (const f of all) {
      f.eta = 9; if (f.down) continue
      const v = tune.sprint * 0.9 * g.pace(f), x = f.x + f.vx * 0.12, z = f.z + f.vz * 0.12
      for (let i = 0; i <= 28; i++) { const t = i / 10; ball.ahead(t, P); if (P.y > 1.25) continue; const d = Math.hypot(P.x - x, P.z - z); if (d < 0.55 + v * Math.max(0, t - 0.08) * (t < 0.6 ? 0.55 + t * 0.75 : 1)) { f.eta = t; f.mx = P.x; f.mz = P.z; break } }
      if (f.eta > 8) { ball.ahead(2.8, P); f.mx = P.x; f.mz = P.z; f.eta = 2.8 + Math.hypot(P.x - x, P.z - z) / v }
      if (f.keeper && Math.abs(f.mz + way(f.side) * HL) > 8) continue
      const r = g.race[f.side], a = g.asleep(f), b = !!r && g.asleep(r); if (!r || (a === b ? f.eta < r.eta : b)) g.race[f.side] = f
    }
    const [a, b] = g.race; g.first = { f: !b || (a && a.eta <= b.eta) ? a : b }
  }

  /** Whose ball it is, as far as anybody can tell. */
  const having = () => g.holder?.side ?? g.pass?.to.side ?? (g.first?.f && g.race[1 - g.first.f.side]?.eta - g.first.f.eta > 0.25 ? g.first.f.side : null)

  function agree(side) {
    const s = way(side), team = figs[side].filter((f) => !f.keeper), foes = figs[1 - side].filter((f) => !f.keeper), has = having(), u = B.z * s, h = g.holder
    for (const f of team) f.job = null
    if (has === side) {
      const run = h?.side === side ? h : g.pass?.to ?? g.race[side]; if (run) run.job = { is: 'ball' }
      const slots = [[-B.x * 0.3, u - 9.5], [-(HW - 3.6), u + (u > HL - 11 ? -1 : 8)], [HW - 3.6, u + (u > HL - 11 ? -2 : 6)], [B.x > 0 ? -3 : 3, u + 14]].slice(0, Math.max(2, team.length)).map(([x, z]) => [x, clamp(z, -HL + 6, HL - 5.2)])
      if (run && slots.length >= team.length && !run.keeper) { let k = 0, d = 99; slots.forEach(([x, z], i) => { const l = Math.hypot(x - run.x, z * s - run.z); if (l < d) { d = l; k = i } }); slots.splice(k, 1) }
      const rest = team.filter((f) => f !== run)
      for (const [x, z] of slots.sort((a, b) => a[1] - b[1])) { let m = null, d = 99; for (const f of rest) { const l = Math.hypot(f.x - x, f.z - z * s); if (!f.job && l < d) { d = l; m = f } } if (m) m.job = { is: 'free', x, z: z * s } }
      return
    }
    const line = -s * HL, goalside = (f) => ((f.z - B.z) * s > 0.5 ? 2.5 : 0)
    if (has === null) { const r = g.race[side]; if (r) r.job = { is: 'ball' } } else {
      let m = null, d = 99; for (const f of team) if (!f.down && !g.asleep(f)) { const l = Math.hypot(f.x - B.x, f.z - B.z) + goalside(f) - (f.pressing ? 1 : 0); if (l < d) { d = l; m = f } }
      for (const f of team) f.pressing = f === m; if (m) m.job = { is: 'press' }
      // Nobody knows what a person is up to. Until he is at the ball himself, one of the others goes as well.
      if (m && g.steered(m) && d > 1.9) { let o = null, e = 99; for (const f of team) if (f !== m && !f.down && !g.steered(f)) { const l = Math.hypot(f.x - B.x, f.z - B.z) + goalside(f); if (l < e) { e = l; o = f } } if (o) { o.job = { is: 'press' } } }
    }
    // One covers behind him, the others take a man each, the most dangerous first.
    const rest = () => team.filter((f) => !f.job), dx = -B.x, dz = line - B.z, l = Math.hypot(dx, dz) || 1, near = Math.min(6, l * 0.5), cx = B.x + (dx / l) * near, cz = B.z + (dz / l) * near
    { let m = null, d = 99; for (const f of rest()) { const k = Math.hypot(f.x - cx, f.z - cz); if (k < d) { d = k; m = f } } if (m) m.job = { is: 'cover', x: cx, z: cz } }
    for (const o of foes.filter((o) => o !== h).sort((a, b) => (a.z - b.z) * s)) { let m = null, d = 99; for (const f of rest()) { const k = Math.hypot(f.x - o.x, f.z - o.z); if (k < d) { d = k; m = f } } if (m) m.job = { is: 'mark', who: o } }
    for (const f of rest()) f.job = { is: 'cover', x: cx * 0.5, z: (cz + line) / 2 }
  }

  /** Runs there. fast: at what distance he sprints. */
  const go = (f, x, z, fast = 4, slow = 1.2) => { const dx = x - f.x, dz = z - f.z, l = Math.hypot(dx, dz), m = l < 0.25 ? 0 : clamp(l / slow, 0.3, 1); f.run.x = l ? (dx / l) * m : 0; f.run.z = l ? (dz / l) * m : 0; f.run.sprint = l > fast; f.run.face = null }

  /** With the ball: what is best now. */
  function carry(f, q) {
    const s = way(f.side), t = now(), gz = s * HL, D = Math.hypot(f.x, gz - f.z), { d: pd } = g.touch.foe(f), m = f.mind
    if (t < (m.next ?? 0) || f.lock > 0) { steer(f, m.a ?? (s > 0 ? 0 : Math.PI), pd, q); return }
    m.next = t + 0.34 - q * 0.2 + ctx.rng.next() * 0.1
    if (m.since === undefined || g.lastOf[f.side] !== f || t - (m.seen ?? -9) > 0.8) m.since = t
    m.seen = t
    const noise = () => (ctx.rng.next() - 0.5) * (0.42 - q * 0.36), press = clamp(1 - (pd - 0.9) / 3), held = t - m.since
    // Shot: near enough, some of the goal to be seen, nobody in front of it.
    const wide = Math.abs(gz - f.z) / (D || 1), open = 1 - g.closed(B.x, B.z, 0, gz, 1 - f.side, 24, false), shot = clamp((25 - D) / 13) * (0.25 + 0.75 * wide * wide) * (0.3 + 0.7 * open) + (D < 9 ? 0.2 : 0) + noise()
    let best = null, most = -9
    for (const o of figs[f.side]) {
      if (o === f || o.down || g.asleep(o)) continue
      const l = Math.hypot(o.x - B.x, o.z - B.z); if (l < 3 || l > 32) continue
      const gain = ((o.z + o.vz * 0.6 - f.z) * s) / 16, lane = 1 - g.closed(B.x, B.z, o.x + o.vx * 0.4, o.z + o.vz * 0.4, 1 - f.side, 7 + l * 0.4), room = clamp((g.touch.foe(o).d - 0.8) / 4), goal = clamp((17 - Math.hypot(o.x, gz - o.z)) / 12) * 0.3, v = lane * (0.24 + 0.36 * room + 0.52 * gain + goal) - (o.keeper ? 0.35 : 0) - (l > 20 ? 0.12 : 0) + noise() * 0.7; if (v > most) { most = v; best = o }
    }
    // Where there is room to run.
    let a = m.a ?? 0, top = -9, room_ = 0; const to = Math.atan2(-f.x * clamp((26 - D) / 14) , gz - f.z)
    for (let i = -5; i <= 5; i++) {
      const k = to + i * 0.42, x = Math.sin(k), z = Math.cos(k); let free = 6; for (const o of figs[1 - f.side]) { if (o.down) continue; const px = o.x + o.vx * 0.25 - f.x, pz = o.z + o.vz * 0.25 - f.z, along = px * x + pz * z; if (along < -0.4 || along > 7) continue; const side = Math.abs(px * z - pz * x); if (side < 1.5) free = Math.min(free, Math.max(0, along) + side * 0.8) }
      P.set(f.x + x * 3, 0, f.z + z * 3); const edge = arena.inside(P, 1.2) ? 0.35 : 0, v = Math.cos(i * 0.42) * 0.5 + free / 6 - edge - Math.abs(turned(k - (m.a ?? k))) * 0.12 + noise() * 0.5; if (v > top) { top = v; a = k; room_ = free }
    }
    const run = 0.44 + (top - 0.8) * 0.34 - press * 0.3 - clamp((held - 2.5) / 3) * 0.3
    if (shot > 0.33 && shot > most * 0.7) { g.touch.shoot(f, clamp(0.3 + D / 38 + (ctx.rng.next() - 0.5) * 0.3, 0.15, 0.92), ctx.rng.next() < 0.75 ? null : clamp(-f.x / 3 + (ctx.rng.next() - 0.5), -1, 1)); m.since = undefined; return }
    if (best && most > run && held > (press > 0.6 ? 0.25 : 0.9 - q * 0.5) && t - (g.began ?? -9) > 0.35) { const l = Math.hypot(best.x - B.x, best.z - B.z), high = g.closed(B.x, B.z, best.x, best.z, 1 - f.side, 14) > 0.55 && l > 11; if (high) g.touch.long(f, { to: best }); else g.touch.pass(f, { to: best }); m.since = undefined; return }
    m.a = a; m.free = room_; steer(f, a, pd, q)
  }
  function steer(f, a, pd, q) { const v = 0.72 + q * 0.28; f.run.x = Math.sin(a) * v; f.run.z = Math.cos(a) * v; f.run.sprint = f.breath > 0.3 && (f.mind.free ?? 0) > 3.2 + (1 - q) * 2 && pd > 1.2; f.run.face = null }

  function think(f, dt) {
    const s = way(f.side), q = g.skill(f), { job } = f, h = g.holder, d = Math.hypot(f.x - B.x, f.z - B.z), t = now()
    if (f.down || f.plan) { if (f.plan?.name === 'tackle') return; return }
    if (h === f) { carry(f, q); return }
    if (g.pass?.to === f || job?.is === 'ball') { go(f, f.mx ?? B.x, f.mz ?? B.z, 1.6, 0.6); if (g.pass?.to === f && q > 0.45 && d < 6 && !f.want) quick(f, q); return }
    if (!job) { go(f, f.x, f.z); return }
    if (job.is === 'press') {
      // In his way, on the side of the own goal, and closer the better he is.
      const k = 0.18 + q * 0.14, tx = B.x + (h?.vx ?? 0) * k, tz = B.z + (h?.vz ?? 0) * k, gx = -tx, gz = -s * HL - tz, l = Math.hypot(gx, gz) || 1, stay = d > 3 ? 1.1 : (1 - q) * 1.4 + (f.mind.wait > t ? 0.8 : 0)
      go(f, tx + (gx / l) * stay, tz + (gz / l) * stay, 2.2 + (1 - q) * 2.5, 0.7); if (d < 2.6) f.run.face = Math.atan2(B.x - f.x, B.z - f.z)
      if (h && !h.holding && d < 1.45 && f.lock <= 0 && f.cool <= 0 && ctx.rng.next() < dt * (0.4 + q * 4)) { g.touch.tackle(f); f.mind.wait = t + 0.9 - q * 0.4 } else if (h && !h.holding && tune.slides && d > 1.3 && d < 2.6 && h.speed > 5.5 && ctx.rng.next() < dt * 0.22 * q) g.touch.slide(f)
      return
    }
    if (job.is === 'mark') { const o = job.who, gx = -o.x, gz = -s * HL - o.z, l = Math.hypot(gx, gz) || 1, bx = B.x - o.x, bz = B.z - o.z, k = Math.hypot(bx, bz) || 1, c = 1 + (1 - q) * 1.8; go(f, o.x + o.vx * 0.2 + (gx / l) * c + (bx / k) * 0.9, o.z + o.vz * 0.2 + (gz / l) * c + (bz / k) * 0.9, 4.5 + (1 - q) * 4); return }
    if (job.is === 'cover') { go(f, job.x, job.z, 5 + (1 - q) * 4); return }
    // Standing free: a place near the one that was agreed on, from where he sees the ball.
    const m = f.mind
    if (!(m.until > t)) {
      m.until = t + 0.45 + ctx.rng.next() * 0.3; let most = -9
      for (const [ox, oz] of [[0, 0], [3, 0], [-3, 0], [0, 3.5], [0, -3], [2.5, 2.5], [-2.5, 2.5]]) { P.set(job.x + ox, 0, job.z + oz * s); arena.inside(P, 1.5); let free = 9; for (const o of figs[1 - f.side]) free = Math.min(free, Math.hypot(o.x - P.x, o.z - P.z)); const v = clamp(free / 4) * 0.8 - g.closed(B.x, B.z, P.x, P.z, 1 - f.side, 12) * (0.4 + q * 0.5) - Math.hypot(ox, oz) * 0.05; if (v > most) { most = v; m.x = P.x; m.z = P.z } }
    }
    go(f, m.x, m.z, 3 + (1 - q) * 3, 1.6)
  }
  /** Knows before the ball arrives that he will shoot or pass at once. */
  function quick(f, q) {
    if (ctx.rng.next() > 0.03 * q) return
    const s = way(f.side), gz = s * HL, D = Math.hypot(f.mx, gz - f.mz)
    if (D < 13 && Math.abs(f.mx) < 9 && g.closed(f.mx, f.mz, 0, gz, 1 - f.side, 22, false) < 0.6) f.want = { kind: 'shot', power: 0.35 + ctx.rng.next() * 0.35, aim: null, until: now() + 0.8 }
  }

  return {
    think, carry, go, race, having, GW,
    /** Before anybody thinks. */
    step() { if (now() >= due || turn < 2) { due = now() + 0.0833; race(); agree(turn++ & 1); agree(turn & 1) } },
    clear() { due = 0; for (const f of all) { f.job = null; f.mind = {}; f.pressing = false } },
  }
}
