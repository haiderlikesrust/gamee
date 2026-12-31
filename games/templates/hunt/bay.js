import { angleDelta, clamp } from '@ploot/engine'
import { act, drive, tick } from './pack.js'
import { BAY, WOLF } from './tune.js'
import { outOf } from './places.js'

// A wild boar does not run from wolves. It turns to them, they go round it, one after the other tries it from behind, and each time it is round
// and at him before he gets a bite. After a few of these they have had enough. Places, speeds and moments only, in fixed steps; the chance is the run's own.

const near = []
/** boar: a member of a herd. wolves: the pack. say(what, member): 'bays' it stands, 'rushes' it goes for one, 'leaves' they give up. */
export function atBay({ land, boar, wolves, rng, say = (..._) => {} }) {
  const b = boar.at, all = wolves.map((m, i) => ({ m, i, slot: 0, goes: 0, t: 0, side: 1 })), me = { phase: 'comes', boar, tries: 0, step }
  let t = 0, dir = rng.sign(), next = rng.range(...BAY.first), tries = rng.int(...BAY.tries), rush = null, spin = 0, base = Math.atan2(wolves[0].at.x - b.x, wolves[0].at.z - b.z), told = false
  const n = all.length, from = (w) => Math.atan2(w.x - b.x, w.z - b.z), far = (w) => Math.hypot(w.x - b.x, w.z - b.z)

  /** Who goes to which side: nobody has to pass another one. */
  function parts() { let x = 0, z = 0; for (const p of all) { const a = from(p.m.at); x += Math.sin(a); z += Math.cos(a) } const c = Math.hypot(x, z) > 0.3 ? Math.atan2(x, z) : from(all[0].m.at); base = c; [...all].sort((p, q) => angleDelta(c, from(p.m.at)) - angleDelta(c, from(q.m.at))).forEach((p, k) => { p.slot = ((k - (n - 1) / 2) * Math.PI * 2) / n }) }
  /** The boar: it faces the nearest, and goes for the one that comes too close. */
  function stands(dt) {
    let who = null, d = 99; for (const p of all) { const q = far(p.m.at) - (p === rush?.p ? 2 : 0) - (p.goes === 1 ? 0.8 : 0); if (q < d) { d = q; who = p } }
    const off = angleDelta(b.yaw, from((rush?.p ?? who).m.at)); b.fear = 0.7; b.look = NaN
    if (rush) {
      rush.t += dt; const on = rush.t < rush.long && far(rush.p.m.at) < 7, most = rush.t < 0.45 ? BAY.wheel : 1.7; spin += clamp(clamp(off * 7, -most, most) - spin, -dt * 26, dt * 26)
      // It never runs into one of them: before that it brakes.
      let room = 9; for (const p of all) if (Math.abs(angleDelta(b.yaw, from(p.m.at))) < 0.8) room = Math.min(room, far(p.m.at)); b.speed += clamp((on && Math.abs(off) < 0.9 ? BAY.rush * clamp((room - 1.35) / 0.7) : 0) - b.speed, -dt * 13, dt * 8); if (!on && b.speed < 0.15) { rush = null; parts(); next = Math.max(next, rng.range(...BAY.again)) }
    } else { const w = Math.abs(off) < 0.22 ? 0 : clamp(off * 3, -2.3, 2.3); spin += clamp(w - spin, -dt * 9, dt * 9); b.speed += clamp(-b.speed, -dt * 7, dt * 7); if (!b.look && Math.abs(off) < 1) b.look = b.yaw + off }
    b.yaw += spin * dt; if (b.speed > 0) { const p = { x: b.x + Math.sin(b.yaw) * b.speed * dt, z: b.z + Math.cos(b.yaw) * b.speed * dt }; outOf(land, p, 0.34, near, Math.max(0.03, b.speed * dt * 0.7)); b.x = p.x; b.z = p.z; b.way += b.speed * dt }
    act(boar, rush && b.speed > 0.8 ? 'charge' : 'warn')
  }
  /** Around it at a walk, all the same way, a gap between each two. Who is early stops and shows his teeth. */
  function rounds(p, dt) {
    const w = p.m.at, mine = from(w), e = angleDelta(mine, base + p.slot), d = far(w), wide = Math.abs(e) > 0.5, R = BAY.ring + 0.35 * Math.sin(t * 0.7 + p.i * 2.1) + Math.min(1.4, Math.abs(e) * 0.7), way = wide ? Math.sign(e) : dir, to = mine + way * 0.42
    let room = 9; for (const o of all) if (o !== p) { const x = o.m.at.x - w.x, z = o.m.at.z - w.z, q = Math.hypot(x, z) || 0.01; if ((x * Math.sin(w.yaw) + z * Math.cos(w.yaw)) / q > 0.3) room = Math.min(room, q) }
    if (d < 2.7 && rush) { const a = mine; return drive(p.m, b.x + Math.sin(a) * 6, b.z + Math.cos(a) * 6, 5, dt, { land, push: 9, turn: 3.6 }) }
    if ((!wide && e * dir < -0.16 && Math.abs(d - R) < 1.1) || (room < 1.3 && !rush)) { drive(p.m, w.x + Math.sin(w.yaw), w.z + Math.cos(w.yaw), 0, dt, { land, push: 5 }); const off = angleDelta(w.yaw, mine + Math.PI); w.yaw += clamp(off * 3, -1.9, 1.9) * dt; w.speed = Math.max(0, w.speed); if (w.speed < 0.3) { act(p.m, 'warn'); w.look = mine + Math.PI } return }
    drive(p.m, b.x + Math.sin(to) * R, b.z + Math.cos(to) * R, d > R + 3 ? 4.6 : clamp(BAY.turns * R + (wide ? 1.4 : e * dir * 3), 0.9, 3.4) * clamp((room - 0.9) / 1.2, 0.3, 1), dt, { land, push: 5, turn: 2.8, fear: 0.6 }); if (w.speed < 3) w.look = mine + Math.PI
  }
  /** In from behind, a snap, and away again. */
  function tries_(p, dt) {
    const w = p.m.at, a = from(w), d = far(w); p.t += dt
    if (p.goes === 1) {
      drive(p.m, b.x, b.z, 4.6, dt, { land, push: 8, turn: 3.4 }); w.look = a + Math.PI; if (d < BAY.near && !rush) { rush = { p, t: 0, long: rng.range(1.1, 1.6) }; me.tries++; say('rushes', boar, p.m) } if (d < BAY.near - 0.1 || p.t > 3) { p.goes = 2; p.t = 0; p.side = angleDelta(b.yaw + Math.PI, a) > 0 ? 1 : -1 } return
    }
    // Past its hind legs in a tight bend, its mouth open towards it, and off with the boar behind it.
    const o = a + p.side * (p.t < 0.5 ? 1.15 : 0.35), r = p.t < 0.5 ? 4 : 9; drive(p.m, b.x + Math.sin(o) * r, b.z + Math.cos(o) * r, p.t < 0.35 ? 4.6 : 6.6, dt, { land, push: 11, turn: p.t < 0.6 ? 6 : 3 }); if (p.t < 0.45) w.look = a + Math.PI; if (p.t > 1.3 && (d > BAY.ring + 1.2 || p.t > 2.4)) { p.goes = 0; p.t = 0 }
  }
  /** Nobody stands in anybody: they give way a little, never faster than a step aside. */
  function apart(dt) {
    for (const p of all) {
      const w = p.m.at; let x = 0, z = 0; const from_ = (o, room) => { const dx = w.x - o.x, dz = w.z - o.z, d = Math.hypot(dx, dz) || 0.01; if (d < room) { const k = (room - d) * 11; x += (dx / d) * k; z += (dz / d) * k } }
      from_(b, 1.3); for (const o of all) if (o !== p) from_(o.m.at, 1.05); const v = Math.hypot(x, z); if (v < 0.01) continue; const k = (Math.min(v, far(w) < 1.1 ? 6 : 3) / v) * dt, q = { x: w.x + x * k, z: w.z + z * k }; outOf(land, q, 0.3, near, 0.05); w.x = q.x; w.z = q.z
    }
  }
  function step(dt) {
    t += dt; tick(boar, dt); for (const p of all) tick(p.m, dt); const close = Math.min(...all.map((p) => far(p.m.at)))
    if (!told && close < BAY.stands) { told = true; me.phase = 'bay'; t = 0; parts(); say('bays', boar) }
    base += dir * BAY.turns * dt; stands(dt); for (const p of all) p.goes ? tries_(p, dt) : rounds(p, dt); apart(dt)
    if (me.phase === 'bay' && !rush && (next -= dt) <= 0 && all.every((p) => !p.goes) && all.filter((p) => far(p.m.at) < BAY.ring + 2.2).length * 2 > n) {
      if (me.tries >= tries) { me.phase = 'over'; say('leaves', boar); return me }
      // Whoever is furthest behind it.
      let who = null, most = 1.7; for (const p of all) { const q = Math.abs(angleDelta(b.yaw, from(p.m.at))); if (q > most) { most = q; who = p } } if (who) { who.goes = 1; who.t = 0; next = 0 }
    }
    if (t > BAY.longest) { me.phase = 'over'; say('leaves', boar) } return me
  }
  return me
}
