import { clamp, THREE } from '@ploot/engine'
import { way } from './arena.js'

// Everything a footballer does to the ball: running with it, stopping it, pass, shot, long ball, header, tackle and slide.
// A kick is decided first and happens when the boot arrives, a tenth of a second later. Only the screen that steers a figure
// kicks for it, with ball.kick(), and the engine tells the others.

const V = new THREE.Vector3(), S = new THREE.Vector3(), Q = new THREE.Vector3(), WHERE = { p: new THREE.Vector3(), v: new THREE.Vector3(), w: new THREE.Vector3() }
/** How far a boot reaches, and how much of the ball's speed the grass takes every second. */
export const REACH = 0.95, ROLL = 0.42, HIGH = 0.95
const turned = (a) => Math.atan2(Math.sin(a), Math.cos(a))

export function createTouch(ctx, g) {
  const { arena, ball, all, figs, tune } = g, B = ball.position, U = ball.velocity, R = ball.radius, G = tune.gravity
  const now = () => ctx.time.now, off = (f, x = B.x, z = B.z) => Math.hypot(f.x - x, f.z - z)
  /** The nearest one of the others, and how far he is. */
  const foe = (f) => { let near = null, d = 99; for (const o of figs[1 - f.side]) { if (o.down) continue; const l = off(o, f.x, f.z); if (l < d) { d = l; near = o } } return { near, d } }

  /** The ball leaves his boot, head or hand. rolls: it turns with the ground at once, so it loses nothing on the first metres. */
  function send(f, x, y, z, rolls = false) {
    V.set(x, y, z); if (rolls) S.set(z / R, 0, -x / R); else S.set(z / R * -0.25, 0, x / R * 0.25)
    ball.kick(V, { by: g.owner(f).seat, spin: S }); f.touched = now(); g.last = f; g.lastOf[f.side] = f; g.free = null
  }
  /** Something the boot does in a moment. hit: seconds until it is there. */
  const plan = (f, name, hit, b, fn) => { f.start(name, b); f.plan = { at: now() + hit, name, fn }; f.want = null }
  const near = (f, d = REACH + 0.3, high = 1.1) => off(f) < d && B.y < high

  // ---- Kicks ---------------------------------------------------------------------------------------

  /** Along the ground to a place, so that it gets there with some speed left. */
  function ground(f, x, z, arrive = 5.5) {
    const dx = x - B.x, dz = z - B.z, d = Math.hypot(dx, dz) || 1, v = clamp(arrive + ROLL * d * 1.15, 7, 23), e = (ctx.rng.next() - 0.5) * (1 - g.skill(f)) * 0.13, c = Math.cos(e), s = Math.sin(e)
    send(f, ((dx * c + dz * s) / d) * v, 0.25, ((dz * c - dx * s) / d) * v, true)
  }
  /** Through the air, there after t seconds at height h. */
  function loft(f, x, z, t, h = 0.3) { send(f, (x - B.x) / t, (h - B.y) / t + 0.5 * G * t, (z - B.z) / t) }

  /** The mate in this direction whom a pass reaches best. dir: where the player pushes, or null. */
  function mate(f, dir, far = false) {
    const face = dir ? Math.atan2(dir.x, dir.z) : f.yaw; let best = null, most = -9
    for (const m of figs[f.side]) {
      if (m === f || m.down) continue
      const x = m.x + m.vx * 0.4 - B.x, z = m.z + m.vz * 0.4 - B.z, d = Math.hypot(x, z), a = Math.abs(turned(Math.atan2(x, z) - face)); if (d < 2) continue
      const s = 1 - a / 0.85 - Math.abs(d - (far ? 22 : 11)) / 50 - g.closed(B.x, B.z, m.x, m.z, 1 - f.side, 14) * 0.35 - (m.keeper ? 0.5 : 0)
      if (a < (dir ? 0.95 : 1.3) && s > most) { most = s; best = m }
    }
    return best
  }
  /** Where he will be when the ball arrives. */
  const lead = (m, d, v, k = 0.75) => { const t = d / v; Q.set(m.x + m.vx * t * k, 0, m.z + m.vz * t * k); arena.inside(Q, 0.8); return Q }
  /** Whom the ball is for. The others are told, so that he runs towards it there as well. */
  const meant = (f, to, x, z, seconds) => { g.pass = { to, x, z, until: now() + seconds }; if (ctx.room.together) ctx.room.send('pass', [to.side, to.i, Math.round(x * 10), Math.round(z * 10)], { as: g.owner(f).seat, now: true }) }
  function pass(f, o = {}) {
    plan(f, B.y > 0.45 ? 'volley' : 'pass', 0.12, 30, () => {
      const m = o.to ?? mate(f, o.dir), dir = o.dir ?? { x: Math.sin(f.yaw), z: Math.cos(f.yaw) }
      if (!m) { const l = Math.hypot(dir.x, dir.z) || 1; Q.set(B.x + (dir.x / l) * 13, 0, B.z + (dir.z / l) * 13); arena.inside(Q, 1); ground(f, Q.x, Q.z, 4); g.pass = null; return }
      const d = off(m), to = lead(m, d, 6 + d * 0.45); ground(f, to.x, to.z, 5.2 + (o.hard ?? 0) * 3); meant(f, m, to.x, to.z, 2.2)
    })
  }
  function long(f, o = {}) {
    plan(f, 'chip', 0.18, 60, () => {
      const m = o.to ?? mate(f, o.dir, true); let x, z
      if (m) { const to = lead(m, off(m), 15, 0.9); x = to.x; z = to.z } else { const d = o.dir ?? { x: Math.sin(f.yaw), z: Math.cos(f.yaw) }, l = Math.hypot(d.x, d.z) || 1; Q.set(B.x + (d.x / l) * 24, 0, B.z + (d.z / l) * 24); arena.inside(Q, 2); x = Q.x; z = Q.z }
      const d = off({ x, z }), e = (1 - g.skill(f)) * 1.6; loft(f, x + (ctx.rng.next() - 0.5) * e, z + (ctx.rng.next() - 0.5) * e, clamp(0.55 + d * 0.032, 0.7, 1.6), 0.9); if (m) meant(f, m, x, z, 3); else g.pass = null
    })
  }
  /** At the goal. p: how long he drew back, 0 to 1. aim: -1 to 1 across the mouth as the figure sees it from the pitch, or null for the corner the keeper has left open. */
  function shoot(f, p, aim = null) {
    const high = B.y > 0.4, body = B.y > 1.25
    f.run.face = null; f.kick = body ? 'header' : high ? 'volley' : 'shot'; if (g.pass?.to === f) g.passed?.(f)
    plan(f, body ? 'header' : high ? 'volley' : 'shot', body ? 0.12 : 0.16, 40 + p * 60, () => {
      const z = way(f.side) * arena.HL, k = figs[1 - f.side][0], q = g.skill(f), press = clamp(1 - (foe(f).d - 0.6) / 1.6), D = Math.hypot(B.x, z - B.z)
      let x = aim === null ? (Math.abs(k.x) > 0.25 ? -Math.sign(k.x) : B.x > 0 ? -1 : 1) * (arena.GW - 0.55) : clamp(aim, -1, 1) * (arena.GW - 0.4)
      // Power lifts it. With everything he has, it easily goes over the bar.
      const v = (body ? 11 : 16.5 + 12.5 * p) * tune.shot, t = Math.max(0.12, Math.hypot(x - B.x, z - B.z) / v), wild = (0.012 + (1 - q) * (1 - q) * 0.075 + press * 0.05 + (high ? 0.035 : 0) + clamp(p - 0.65) * 0.09) * D
      x += (ctx.rng.next() + ctx.rng.next() - 1) * wild
      const h = 0.25 + p * p * 2.05 + (ctx.rng.next() + ctx.rng.next() - 1) * wild * 0.5
      send(f, (x - B.x) / t, clamp((Math.max(0.15, h) - B.y) / t + 0.5 * G * t, -6, 11), (z - B.z) / t); g.pass = null; g.shots?.(f)
    })
  }
  /** Out of the hands of a keeper. */
  function throwOut(f, o = {}) {
    const m = o.to ?? mate(f, o.dir) ?? figs[f.side][1], d = off(m), far = d > 17 || o.long
    f.run.face = Math.atan2(m.x - f.x, m.z - f.z); f.hold = null
    plan(f, far ? 'throw' : 'roll', 0.3, 0, () => {
      f.holding = false; f.run.face = null
      if (far) { const to = lead(m, d, 15); loft(f, to.x, to.z, clamp(0.5 + d * 0.034, 0.7, 1.5), 0.7); meant(f, m, to.x, to.z, 2.6) } else { const to = lead(m, d, 9); ground(f, to.x, to.z, 5); meant(f, m, to.x, to.z, 2.2) }
    })
  }

  // ---- Against somebody ---------------------------------------------------------------------------

  /** A foot between ball and man. */
  function tackle(f) {
    if (f.lock > 0 || f.down) return
    f.run.face = Math.atan2(B.x - f.x, B.z - f.z)
    plan(f, 'tackle', 0.13, 0, () => {
      f.run.face = null
      const h = g.holder, d = off(f); if (B.y > 0.9 || d > 1.35 || h?.holding || h?.side === f.side) return
      // The body of the other one is in the way when he comes from behind.
      if (h) { const bx = B.x - h.x, bz = B.z - h.z, fx = f.x - h.x, fz = f.z - h.z, l = Math.hypot(bx, bz) * Math.hypot(fx, fz) || 1; if ((bx * fx + bz * fz) / l < -0.35 && d > 0.85) return }
      // Whoever has it can pull it away in time, but not at full speed.
      if (h && ctx.rng.next() > 0.42 + g.skill(f) * 0.45 - g.skill(h) * 0.18 + clamp((h.speed - 4.5) / 3) * 0.25) { f.cool = 0.3; return }
      const s = way(f.side), a = Math.atan2(B.x - f.x, B.z - f.z), dx = Math.sin(a) * 0.7 + (f.run.x || 0) * 0.6, dz = Math.cos(a) * 0.7 + (f.run.z || s * 0.4) * 0.6, l = Math.hypot(dx, dz) || 1
      send(f, (dx / l) * 4.2 + f.vx * 0.5, 0.4, (dz / l) * 4.2 + f.vz * 0.5, true); g.won?.(f)
    })
  }
  function slide(f) {
    if (f.lock > 0 || f.down || !tune.slides) return
    const a = Math.atan2(B.x + U.x * 0.25 - f.x, B.z + U.z * 0.25 - f.z), v = Math.max(6.5, Math.min(9, f.speed + 1.6)); f.yaw = a; f.vx = Math.sin(a) * v; f.vz = Math.cos(a) * v; f.plan = f.want = null; f.start('slide', 0); f.swept = false; f.fell = null
  }
  /** While he lies on his side and slides. */
  function sliding(f) {
    if (f.doing !== 'slide' || f.t < 0.08 || f.t > 0.62) return
    const tx = f.x + Math.sin(f.yaw) * 0.75, tz = f.z + Math.cos(f.yaw) * 0.75
    if (!f.swept && !g.holder?.holding && B.y < 0.7 && Math.hypot(tx - B.x, tz - B.z) < 0.8) { f.swept = true; const h = g.holder; send(f, Math.sin(f.yaw) * 7 + (ctx.rng.next() - 0.5) * 3, 1.2, Math.cos(f.yaw) * 7 + (ctx.rng.next() - 0.5) * 3); if (h && h.side !== f.side) g.won?.(f) }
    // Whoever stands in his way goes over his legs. His own screen says that he falls.
    for (const o of figs[1 - f.side]) if (!o.down && !o.holding && f.fell !== o && f.speed > 3 && Math.hypot(tx - o.x, tz - o.z) < 0.62) { f.fell = o; ctx.room.send('trip', [o.side, o.i], { as: g.owner(f).seat, now: true }) }
  }

  // ---- The ball at the foot ------------------------------------------------------------------------

  /** Small touches in the step he runs in: the next one where he will be. */
  function dribble(f) {
    const t = now(), since = t - (f.tapped ?? -9), { run } = f, m = Math.min(1, Math.hypot(run.x, run.z)), d = off(f)
    if (f.lock > 0) return
    if (m < 0.1 && f.speed < 1.2) {
      // He stands: the ball rests in front of his foot.
      const x = f.x + Math.sin(f.yaw) * 0.5, z = f.z + Math.cos(f.yaw) * 0.5
      if (U.lengthSq() > 0.5 && since > 0.2 && d < REACH + 0.2) { f.tapped = t; f.tapA = null; plan(f, 'touch', 0.05, 0, () => { if (near(f)) send(f, (x - B.x) * 2.2, 0, (z - B.z) * 2.2, true) }) }
      return
    }
    const top = (f.sprints ? tune.sprint : tune.run) * 0.93, wx = m > 0.1 ? run.x * top : f.vx, wz = m > 0.1 ? run.z * top : f.vz, a = Math.atan2(wx, wz), T = f.sprints ? 0.36 : 0.27
    const bend = f.tapA === null || f.tapA === undefined ? 9 : Math.abs(turned(a - f.tapA))
    if (d > REACH + 0.25 || (since < T && !(bend > 0.35 && since > 0.13))) return
    f.tapped = t; f.tapA = a
    plan(f, 'touch', 0.05, 0, () => {
      if (!near(f)) return
      // His speed after the time to the next touch: he cannot turn at once either.
      let ax = wx - f.vx, az = wz - f.vz; const l = Math.hypot(ax, az), most = 17 * T; if (l > most) { ax *= most / l; az *= most / l }
      const nx = f.vx + ax, nz = f.vz + az, ahead = 0.42 + Math.hypot(nx, nz) * 0.05, h = m > 0.1 ? 1 : 0.6, x = f.x + (f.vx + nx) * 0.5 * T + Math.sin(a) * ahead * h, z = f.z + (f.vz + nz) * 0.5 * T + Math.cos(a) * ahead * h
      let ux = ((x - B.x) / T) * (1 + ROLL * T * 0.5), uz = ((z - B.z) / T) * (1 + ROLL * T * 0.5); const v = Math.hypot(ux, uz); if (v > 11) { ux *= 11 / v; uz *= 11 / v }
      send(f, ux, 0, uz, true)
    })
  }
  /** A ball that belongs to nobody comes to him. */
  function receive(f, d) {
    const w = f.want, t = now(), speed = U.length(), rel = Math.hypot(U.x - f.vx, U.z - f.vz)
    if (w && w.until < t) f.want = null
    if (f.want) {
      // First time, without stopping it.
      ball.ahead(0.12, Q); const h = Math.hypot(f.x + f.vx * 0.12 - Q.x, f.z + f.vz * 0.12 - Q.z), kind = f.want.kind
      if (h < REACH && Q.y < (kind === 'shot' ? 2.45 : 1.1)) { const o = f.want; if (kind === 'shot') shoot(f, o.power, o.aim); else if (kind === 'long') long(f, o); else pass(f, o); return }
    }
    if (B.y > HIGH) {
      if (B.y < 2.35 && d < 0.75 && !g.pass?.calm) {
        // With the head: forward, or down to his own feet when nobody is near.
        const free = foe(f).d > 3.5, s = way(f.side), a = free ? f.yaw : Math.atan2(-f.x * 0.2, s * 6), v = free ? 2.5 : 9
        plan(f, 'header', 0.1, 30, () => { if (off(f) < 1.2 && B.y < 2.7) send(f, Math.sin(a) * v, free ? 0.5 : 3, Math.cos(a) * v) })
      }
      return
    }
    if (d > 0.82) return
    const hard = rel > 13
    if (hard && ctx.rng.next() > 0.25 + g.skill(f) * 0.5) { f.start('trap'); f.cool = 0.35; send(f, U.x * -0.18 + (ctx.rng.next() - 0.5) * 5, 1 + ctx.rng.next() * 2, U.z * -0.18 + (ctx.rng.next() - 0.5) * 5); return }
    // Taken along into his way.
    const { run } = f, m = Math.min(1, Math.hypot(run.x, run.z)), k = m > 0.1 ? tune.run * 0.8 : 0, x = f.x + f.vx * 0.12 + (m > 0.1 ? run.x : Math.sin(f.yaw)) * 0.55, z = f.z + f.vz * 0.12 + (m > 0.1 ? run.z : Math.cos(f.yaw)) * 0.55, miss = (1 - g.skill(f)) * clamp(speed / 12) * 1.6
    f.start(speed > 5 ? 'trap' : 'touch'); f.tapped = t; f.tapA = m > 0.1 ? Math.atan2(run.x, run.z) : null; if (g.pass?.to === f) g.passed?.(f); g.pass = null
    send(f, (x - B.x) / 0.3 + run.x * k * 0.5 + (ctx.rng.next() - 0.5) * miss, 0, (z - B.z) / 0.3 + run.z * k * 0.5 + (ctx.rng.next() - 0.5) * miss, true)
  }

  return {
    pass, long, shoot, tackle, slide, throwOut, mate, foe, send, ground, loft, off, plan,
    /** One step of everything between this figure and the ball. */
    step(f) {
      if (ball.held) { f.plan = null; return }
      if (f.plan) { const p = f.plan; if (now() >= p.at - 1e-4) { f.plan = null; if (p.name === 'tackle' || p.name === 'throw' || p.name === 'roll' || near(f, REACH + 0.45, 2.6)) p.fn() } return }
      sliding(f)
      // The boots of somebody who has put his phone down do not catch the ball either.
      if (f.down || f.cool > 0 || f.holding || g.asleep(f)) return
      const h = g.holder, d = off(f)
      if (h === f) { if (f.want) { const o = f.want; if (o.until < now()) f.want = null; else if (d < REACH + 0.25 && f.lock <= 0) { if (o.kind === 'shot') shoot(f, o.power, o.aim); else if (o.kind === 'long') long(f, o); else pass(f, o); return } } dribble(f); return }
      if (h || (g.last === f && now() - f.touched < 0.3)) {
        // A touch that got too long: whoever is nearer takes it.
        if (!h || h.side === f.side || h.holding || off(h) < 1.05 || d > 0.7 || d > off(h) || B.y > HIGH) return
      }
      if (g.pass && g.pass.to !== f && g.pass.to.side === f.side && d > 0.45) return
      // Two of one side do not take the ball from each other.
      const o = g.lastOf[f.side]; if (o && o !== f && now() - o.touched < 0.25 && U.lengthSq() < 40) return
      if (d < 1.4 && f.lock <= 0.05 && !(f.side === g.last?.side && U.lengthSq() > 260)) receive(f, d)
    },
    /**
     * What the ball does when nobody touches it until it reaches the goal of a side: { x, y, t }, or null. by: metres from the middle
     * of the pitch where somebody stands in its way. Then at is the place and the time it passes him.
     */
    crossing(side, seconds = 1.6, by = 99) {
      const s = side ? 1 : -1, { p, v, w } = WHERE; let at = null; p.copy(B); v.copy(U); w.copy(ball.spin)
      if (v.z * s < 3) return null
      const z = arena.HL - 0.25; for (let i = 0; i < seconds * 60; i++) { ball.line.fly(p, v, w); if (!at && p.z * s > by) at = { x: p.x, y: p.y, t: i / 60 }; if (p.z * s > z) { const c = { x: p.x, y: p.y, t: i / 60, v: v.length() }; c.at = at ?? { x: c.x, y: c.y, t: c.t }; return c } if (v.z * s < 0) return null }
      return null
    },
  }
}
