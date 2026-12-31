import { angleDelta, clamp } from '@ploot/engine'
import { act, drive, inLine, tick } from './pack.js'
import { outOf } from './places.js'
import { ANGER, FOLLOW, MAUL } from './tune.js'

// When wolves turn on the hunter, and when they only go along with him. They never come without a reason: he has shot at one of them, or he walks up to
// what they are eating. They howl, come, and stand around him at a distance. One growls, for some seconds, and only then it runs at him, once, in
// a line he can step out of. If it catches him it is on top of him for a second, he pushes it off, and it springs away and looks back. A shot drives all of them off, and so does walking away from their food. It knocks him down and does no more than that.
// Places, speeds and moments only, in fixed steps; the chance is the run's own.

const near = []

/** safe(): he stands in the camp. say(what, member, more): 'howls', 'growls' (more: 'shot' or 'food'), 'springs', 'misses', 'rams' (more: the side), 'shoves' he has pushed it off, 'lets' they let him go, 'scared' a shot has driven them off. */
export function createAnger({ land, places, rng, say, safe = () => false }) {
  const me = { /** What they are at: '' nothing, 'calls', 'nears', 'warns', 'comes', 'pins', 'looks', 'past'. */ phase: '', /** The one that growls and comes. */ who: null, why: '', /** Seconds until they may be angry again, and how often they have been. */ rests: 0, times: 0, begins, step, off, scared }
  let t = 0, pack = [], slots = [], way = null, leg = 0, plan = 0, food = null, turn = 0, stuck = 0, sure = false, spin = 0, hard = 0
  const far = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), to = (p) => { me.phase = p; t = 0 }
  function off() { if (me.who) me.who.rage = me.who.at.maul = null; me.who = null; me.phase = '' }
  /** A shot has fallen near them. */
  function scared() { const m = me.who; if (!me.phase) return; const heard = me.phase === 'warns' || me.phase === 'comes'; off(); if (heard && m && !m.hit) say('scared', m) }
  /** wolves: all that live. why: 'shot' they come from far away, 'food' they stand at it already. at: where it lies. */
  function begins(wolves, why, at = null) { pack = wolves; me.why = why; me.times++; food = at; way = null; pack[0].track = null; slots = pack.map((_, i) => (i % 2 ? 1 : -1) * Math.ceil(i / 2) * ANGER.apart); if (why === 'food') to('nears'); else { to('calls'); say('howls', pack[0]) } }
  /** Its place in the half circle around him. */
  const place = (i, man, R, base) => { const w = base + slots[i]; return { x: man.x + Math.sin(w) * R, z: man.z + Math.cos(w) * R } }
  /** In fern, where he would not see its teeth: how many stand within a metre and a half between it and him. */
  const ferns = new Map(), cell = (x, z) => Math.floor(x / 4) * 4096 + Math.floor(z / 4)
  for (const p of land.plants ?? []) if (p.kind === 'fern') { const k = cell(p.x, p.z), l = ferns.get(k); if (l) l.push(p); else ferns.set(k, [p]) }
  function deep(m, man) { const d = far(m.at, man) || 1, x = m.at.x + ((man.x - m.at.x) / d) * 0.9, z = m.at.z + ((man.z - m.at.z) / d) * 0.9; let n = 0; for (const a of [-4, 0, 4]) for (const b of [-4, 0, 4]) for (const p of ferns.get(cell(x + a, z + b)) ?? []) if (Math.hypot(p.x - x, p.z - z) < 1.5) n++; return n > 1 }
  /** The nearest one, rather one that stands in the open. */
  const nearest = (man) => { const score = (m) => far(m.at, man) + (deep(m, man) ? 3 : 0); let best = pack[0]; for (const m of pack) if (score(m) < score(best)) best = m; return best }
  /** Whether nothing stands in its way to him. The net of places.js is too coarse for something as slim as a wolf. */
  function open(a, b) { const d = far(a, b), n = Math.ceil(d / 0.5); for (let i = 1; i < n; i++) if (land.near(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n, 0.36, near).length) return false; return true }
  const busy = (man) => !!man.beside || !!man.fall

  /** Around somebody at a distance: along the ways of the wood as long as he is far away, then each to its own side, and there it stands and looks at him. true: the first is there. */
  function around(man, R, dt, fast) {
    const a = pack[0].at, d = far(a, man)
    if (d > R + 16) { if (!way || (plan -= dt) <= 0) { plan = 2.5; way = places.way(a.x, a.z, man.x, man.z); leg = 0 } const p = way[leg]; if (inLine(pack, p[0], p[1], fast, dt, { land, gap: 2.6 }) < 2 && leg < way.length - 1) leg++; return false }
    way = null; const base = Math.atan2(a.x - man.x, a.z - man.z)
    for (const [i, m] of pack.entries()) { const s = m.at, { x, z } = place(i, man, R, base), left = Math.hypot(x - s.x, z - s.z); if (left < 1.6 || (far(s, man) < R && left < 5)) faces(m, man, dt, 'alert'); else drive(m, x, z, clamp(left * 0.7, 1.4, fast), dt, { land, push: 4, turn: 2.2 }) }
    return d < R + 1.8
  }
  /** It stops, turns to him and looks at him. */
  function faces(m, man, dt, how) { const s = m.at, w = Math.atan2(man.x - s.x, man.z - s.z), o = angleDelta(s.yaw, w); s.speed = Math.max(0, s.speed - dt * 5); if (s.speed > 0.05) { const p = { x: s.x + Math.sin(s.yaw) * s.speed * dt, z: s.z + Math.cos(s.yaw) * s.speed * dt }; outOf(land, p, 0.3, near, 0.06); s.x = p.x; s.z = p.z; s.way += s.speed * dt } m.spin = (m.spin ?? 0) + clamp((Math.abs(o) < 0.12 ? 0 : clamp(o * 3, -1.9, 1.9)) - (m.spin ?? 0), -dt * 8, dt * 8); s.yaw += m.spin * dt; s.look = w; s.fear = how === 'warn' ? 0.6 : 0.2; act(m, how); return Math.abs(o) }

  function warns(man, dt) {
    const m = me.who, a = m.rage, d = far(m.at, man); const base = Math.atan2(pack[0].at.x - man.x, pack[0].at.z - man.z)
    // The others close the half circle meanwhile, slowly.
    for (const [i, o] of pack.entries()) if (o !== m) { const p = place(i, man, ANGER.ring, base); if (!food && i && (o.closes = Math.hypot(p.x - o.at.x, p.z - o.at.z) > (o.closes ? 0.5 : 2) && far(o.at, man) > ANGER.ring - 2.5)) drive(o, p.x, p.z, 2.1, dt, { land, push: 2.5, turn: 1.8 }); else faces(o, man, dt, 'warn') }
    // One that stands in the fern comes out of it first, slowly and low, so that he sees what he is dealing with.
    const steps = !food && a.t < 2.2 && d > (deep(m, man) ? ANGER.shows : ANGER.ring); if (steps) drive(m, man.x, man.z, 1.5, dt, { land, push: 3, turn: 1.8, creep: true }); const o = steps ? 1 : faces(m, man, dt, 'warn')
    // He is on his knee beside an animal or on the ground: it waits. He walks away from their food, or stands in his camp: they let him.
    if (!busy(man)) a.t += dt; if (safe() || (food && far(food, man) > a.from + ANGER.lets) || d > 48 || t > 24) return ends('lets')
    if (a.t < a.warns || o > 0.35) return; if (!open(m.at, man) && t < 12) return
    a.comes = true; a.t = 0; turn = 0; stuck = 0; sure = false; plan = 0; way = null; to('comes'); spin = 0; say('springs', m)
  }
  /** Faster and faster at him. In the last metres it hardly bends any more, so a step aside is enough. */
  function comes(man, dt) {
    const m = me.who, s = m.at; for (const o of pack) if (o !== m) faces(o, man, dt, 'warn')
    const dx = man.x - s.x, dz = man.z - s.z, d = Math.hypot(dx, dz), straight = angleDelta(s.yaw, Math.atan2(dx, dz)); let want = straight; sure ||= (d < ANGER.sure && Math.abs(straight) < 0.025) || d < 4.6
    if (!sure && (plan -= dt) <= 0) { plan = 0.35; way = open(s, man) ? null : places.way(s.x, s.z, man.x, man.z)[0] } if (!sure && way) want = angleDelta(s.yaw, Math.atan2(way[0] - s.x, way[1] - s.z))
    const most = sure ? ANGER.bend : ANGER.turn; turn += clamp(clamp(want * 4, -most, most) - turn, -dt * 12, dt * 12); s.yaw += turn * dt; s.speed = Math.min(Math.max(ANGER.fast * (Math.abs(want) > 0.9 ? 0.5 : Math.abs(want) > 0.3 ? 0.75 : 1), s.speed - dt * 9), s.speed + dt * 6.4); const gone = runs(s, dt); stuck = gone < s.speed * dt * 0.4 && t > 0.4 ? stuck + dt : 0
    act(m, s.speed > 2.4 ? 'run' : 'charge'); s.look = NaN; s.fear = 0.9
    const c = Math.cos(s.yaw), n = Math.sin(s.yaw), on = n * (man.x - s.x) + c * (man.z - s.z), side = c * (man.x - s.x) - n * (man.z - s.z)
    if (!man.fall && on > -0.1 && on < 0.95 && Math.abs(side) < ANGER.wide) { const w = side > 0 ? 1 : -1; s.maul = { t: 0, how: 1, side: w, free: -1, wide: 0, way: 0, vx: Math.sin(s.yaw) * s.speed * 0.8, vz: Math.cos(s.yaw) * s.speed * 0.8 }; m.rage = null; to('pins'); say('rams', m, w); return }
    if (stuck > 0.25 || t > 9 || (on < 0 && (sure || d < 4))) { m.rage = null; if (d < 4) s.maul = { t: s.maul?.t ?? 0, how: 2, side: Math.sign(side) || 1, free: -1, wide: Math.abs(side) }; to('past'); say('misses', m); return }
    // The last metres: it gathers and leaps at him.
    if (sure && !man.fall && on < MAUL.leaps) { const u = (s.maul ??= { t: -9, how: 0, side: 1, free: -1, wide: 0 }); u.t = Math.max(u.t, (0.95 - on) / Math.max(s.speed, 3)); u.side = Math.sign(side) || 1; u.wide = Math.abs(side) }
  }
  function runs(s, dt) { const p = { x: s.x + Math.sin(s.yaw) * s.speed * dt, z: s.z + Math.cos(s.yaw) * s.speed * dt }; outOf(land, p, 0.32, near, Math.max(0.03, s.speed * dt * 0.6)); const d = Math.hypot(p.x - s.x, p.z - s.z); s.x = p.x; s.z = p.z; s.way += s.speed * dt; return d }
  /** It has caught him and stands over him, its teeth in the arm he has thrown up. Then he pushes it off. */
  function pins(man, dt) {
    const m = me.who, s = m.at, u = s.maul, f = man.face; u.t += dt; for (const o of pack) if (o !== m) faces(o, man, dt, 'warn'); s.fear = 0.9; s.look = NaN
    if (t < MAUL.holds) {
      const K = 13, [b0, b1] = MAUL.back, q = clamp(t / 0.45), back = b0 + (b1 - b0) * q * q * (3 - 2 * q), x = man.x + Math.sin(f) * back, z = man.z + Math.cos(f) * back; u.vx += ((x - s.x) * K * K - 2 * K * u.vx) * dt; u.vz += ((z - s.z) * K * K - 2 * K * u.vz) * dt; s.x += u.vx * dt; s.z += u.vz * dt; const o = angleDelta(s.yaw, f + Math.PI); s.yaw += clamp(o * 9, -6, 6) * dt; s.speed = Math.hypot(u.vx, u.vz); s.way += s.speed * dt; act(m, 'charge'); return
    }
    if (u.free < 0) { u.free = 0; const to = (w) => { const p = { x: man.x + Math.sin(f + w * 0.62) * 5, z: man.z + Math.cos(f + w * 0.62) * 5 }; return open(man, p) }; if (!to(u.side) && to(-u.side)) u.side = -u.side; u.way = f + u.side * 0.62; spin = 0; say('shoves', m) }
    u.free += dt; const [v0, long] = MAUL.thrown, v = v0 * (1 - 0.3 * (u.free / long)), p = { x: s.x + Math.sin(u.way) * v * dt, z: s.z + Math.cos(u.way) * v * dt }; outOf(land, p, 0.3, near, 0.08); s.x = p.x; s.z = p.z; const o = angleDelta(s.yaw, u.way); spin += clamp(clamp(o * 7, -5.2, 5.2) - spin, -dt * 40, dt * 40); s.yaw += spin * dt; s.speed = v * Math.max(0.2, Math.cos(o)); s.way += s.speed * dt; act(m, 'run'); if (u.free >= long) { m.spin = spin; to('looks') }
  }
  /** A few strides away, and there it turns and looks at him while he gets up. */
  function looks(man, dt) {
    const m = me.who, s = m.at, u = s.maul; u.t += dt; u.free += dt; for (const o of pack) if (o !== m) faces(o, man, dt, 'warn')
    if (t < 1.1 && far(s, man) < MAUL.far) drive(m, man.x + Math.sin(u.way) * 14, man.z + Math.cos(u.way) * 14, 5.4, dt, { land, push: 6, turn: 3.6 }); else faces(m, man, dt, 'warn')
    if (t > MAUL.looks) ends('')
  }
  /** Past him, never through him: it skids round to him, and then it has had enough. */
  function past(man, dt) {
    const m = me.who, s = m.at, u = s.maul; if (u) u.t += dt; for (const o of pack) if (o !== m) faces(o, man, dt, 'alert'); const o = angleDelta(s.yaw, Math.atan2(man.x - s.x, man.z - s.z))
    if (t < 0.1) runs(s, dt); else { spin += clamp((Math.abs(o) > 0.7 ? Math.sign(o) * 4.2 : 0) - spin, -dt * 18, dt * 18); s.yaw += spin * dt; s.speed = Math.max(0, s.speed - dt * 11); runs(s, dt) } act(m, s.speed > 2.4 ? 'run' : 'charge'); if (t > ANGER.past) ends('')
  }
  function ends(what) { const m = me.who; off(); me.rests = Math.max(me.rests, rng.range(...ANGER.rests)); if (what && m) say(what, m); hard = 1 }

  /** Every step while they are angry. false: it is over and they leave. */
  function step(dt, man) {
    t += dt; hard = 0; pack = pack.filter((m) => !m.hit); if (!pack.length) { off(); return false } for (const m of pack) tick(m, dt)
    if (me.phase === 'calls') { for (const [i, m] of pack.entries()) { m.at.speed = Math.max(0, m.at.speed - 0.05); act(m, t > i * 0.9 + (i ? 0.7 : 0) ? 'howl' : 'still') } if (t > ANGER.calls) to('nears') }
    else if (me.phase === 'nears') {
      const there = me.why === 'food' || around(man, ANGER.ring, dt, ANGER.trots); if (me.why === 'food') for (const m of pack) faces(m, man, dt, 'warn'); if (safe() || t > ANGER.gives) ends('')
      else if (there && !busy(man)) { const m = nearest(man); if (t > 34 || me.why === 'food' || open(m.at, man)) { me.who = m; m.rage = { t: 0, comes: false, told: true, from: food ? far(food, man) : 0, warns: food || far(m.at, man) < ANGER.near ? ANGER.close : ANGER.warns }; to('warns'); say('growls', m, me.why) } }
    } else if (me.phase === 'warns') warns(man, dt); else if (me.phase === 'comes') comes(man, dt); else if (me.phase === 'pins') pins(man, dt); else if (me.phase === 'looks') looks(man, dt); else if (me.phase === 'past') past(man, dt)
    return !hard
  }
  me.around = (wolves, man, R, dt, fast) => { if (pack !== wolves) { pack = wolves; pack[0].track = null; way = null; slots = pack.map((_, i) => (i % 2 ? 1 : -1) * Math.ceil(i / 2) * FOLLOW.apart) } for (const m of pack) tick(m, dt); return around(man, R, dt, fast) }
  return me
}
