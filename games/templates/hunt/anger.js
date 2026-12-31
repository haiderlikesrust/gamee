import { angleDelta, clamp } from '@ploot/engine'
import { act, drive, inLine, tick } from './pack.js'
import { outOf } from './places.js'
import { ANGER } from './tune.js'

// When wolves turn on the hunter, and when they only go along with him. They never come without a reason: he has shot at one of them, or he walks up to
// what they are eating. They howl, come, and stand around him at a distance. One growls, for some seconds, and only then it runs at him, once, in
// a line he can step out of. A shot drives all of them off, and so does walking away from their food. It knocks him down and does no more than that.
// Places, speeds and moments only, in fixed steps; the chance is the run's own.

const near = []

/** safe(): he stands in the camp. say(what, member, more): 'howls', 'growls' (more: 'shot' or 'food'), 'springs', 'misses', 'rams' (more: the side), 'lets' they let him go, 'scared' a shot has driven them off. */
export function createAnger({ land, places, rng, say, safe = () => false }) {
  const me = { /** What they are at: '' nothing, 'calls', 'nears', 'warns', 'comes', 'past'. */ phase: '', /** The one that growls and comes. */ who: null, why: '', /** Seconds until they may be angry again, and how often they have been. */ rests: 0, times: 0, begins, step, off, scared }
  let t = 0, pack = [], slots = [], way = null, leg = 0, plan = 0, food = null, turn = 0, stuck = 0, sure = false, veer = null, hard = 0
  const far = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), to = (p) => { me.phase = p; t = 0 }
  function off() { if (me.who) me.who.rage = null; me.who = null; me.phase = '' }
  /** A shot has fallen near them. */
  function scared() { const m = me.who; if (!me.phase) return; const heard = me.phase === 'warns' || me.phase === 'comes'; off(); if (heard && m && !m.hit) say('scared', m) }
  /** wolves: all that live. why: 'shot' they come from far away, 'food' they stand at it already. at: where it lies. */
  function begins(wolves, why, at = null) { pack = wolves; me.why = why; me.times++; food = at; way = null; pack[0].track = null; slots = pack.map((_, i) => (i % 2 ? 1 : -1) * Math.ceil(i / 2) * ANGER.apart); if (why === 'food') to('nears'); else { to('calls'); say('howls', pack[0]) } }
  const nearest = (man) => { let best = pack[0]; for (const m of pack) if (far(m.at, man) < far(best.at, man)) best = m; return best }
  /** Whether nothing stands in its way to him. The net of places.js is too coarse for something as slim as a wolf. */
  function open(a, b) { const d = far(a, b), n = Math.ceil(d / 0.5); for (let i = 1; i < n; i++) if (land.near(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n, 0.36, near).length) return false; return true }
  const busy = (man) => !!man.beside || !!man.fall

  /** Around somebody at a distance: along the ways of the wood as long as he is far away, then each to its own side, and there it stands and looks at him. true: the first is there. */
  function around(man, R, dt, fast) {
    const a = pack[0].at, d = far(a, man)
    if (d > R + 16) { if (!way || (plan -= dt) <= 0) { plan = 2.5; way = places.way(a.x, a.z, man.x, man.z); leg = 0 } const p = way[leg]; if (inLine(pack, p[0], p[1], fast, dt, { land, gap: 2.6 }) < 2 && leg < way.length - 1) leg++; return false }
    way = null; const base = Math.atan2(a.x - man.x, a.z - man.z)
    for (const [i, m] of pack.entries()) { const w = base + slots[i], s = m.at, x = man.x + Math.sin(w) * R, z = man.z + Math.cos(w) * R, left = Math.hypot(x - s.x, z - s.z); if (left < 1.6 || (far(s, man) < R && left < 5)) faces(m, man, dt, 'alert'); else drive(m, x, z, clamp(left * 0.7, 1.4, fast), dt, { land, push: 4, turn: 2.2 }) }
    return d < R + 1.8
  }
  /** It stops, turns to him and looks at him. */
  function faces(m, man, dt, how) { const s = m.at, w = Math.atan2(man.x - s.x, man.z - s.z), o = angleDelta(s.yaw, w); s.speed = Math.max(0, s.speed - dt * 5); if (s.speed > 0.05) { const p = { x: s.x + Math.sin(s.yaw) * s.speed * dt, z: s.z + Math.cos(s.yaw) * s.speed * dt }; outOf(land, p, 0.3, near, 0.06); s.x = p.x; s.z = p.z; s.way += s.speed * dt } m.spin = (m.spin ?? 0) + clamp((Math.abs(o) < 0.12 ? 0 : clamp(o * 3, -1.9, 1.9)) - (m.spin ?? 0), -dt * 8, dt * 8); s.yaw += m.spin * dt; s.look = w; s.fear = how === 'warn' ? 0.6 : 0.2; act(m, how); return Math.abs(o) }

  function warns(man, dt) {
    const m = me.who, a = m.rage, d = far(m.at, man); for (const o of pack) if (o !== m) faces(o, man, dt, far(o.at, man) < 9 || me.why === 'food' ? 'warn' : 'alert'); const o = faces(m, man, dt, 'warn')
    // He is on his knee beside an animal or on the ground: it waits. He walks away from their food, or stands in his camp: they let him.
    if (!busy(man)) a.t += dt; if (safe() || (food && far(food, man) > a.from + ANGER.lets) || d > 48 || t > 24) return ends('lets')
    if (a.t < a.warns || o > 0.35) return; if (!open(m.at, man) && t < 12) return
    a.comes = true; a.t = 0; turn = 0; stuck = 0; sure = false; plan = 0; way = null; to('comes'); say('springs', m)
  }
  /** Faster and faster at him. In the last metres it hardly bends any more, so a step aside is enough. */
  function comes(man, dt) {
    const m = me.who, s = m.at; for (const o of pack) if (o !== m) faces(o, man, dt, 'warn')
    const dx = man.x - s.x, dz = man.z - s.z, d = Math.hypot(dx, dz), straight = angleDelta(s.yaw, Math.atan2(dx, dz)); let want = straight; sure ||= (d < ANGER.sure && Math.abs(straight) < 0.025) || d < 4.6
    if (!sure && (plan -= dt) <= 0) { plan = 0.35; way = open(s, man) ? null : places.way(s.x, s.z, man.x, man.z)[0] } if (!sure && way) want = angleDelta(s.yaw, Math.atan2(way[0] - s.x, way[1] - s.z))
    const most = sure ? ANGER.bend : ANGER.turn; turn += clamp(clamp(want * 4, -most, most) - turn, -dt * 12, dt * 12); s.yaw += turn * dt; s.speed = Math.min(Math.max(ANGER.fast * (Math.abs(want) > 0.9 ? 0.5 : Math.abs(want) > 0.3 ? 0.75 : 1), s.speed - dt * 9), s.speed + dt * 6.4); const gone = runs(s, dt); stuck = gone < s.speed * dt * 0.4 && t > 0.4 ? stuck + dt : 0
    act(m, s.speed > 2.4 ? 'run' : 'charge'); s.look = NaN; s.fear = 0.9
    const c = Math.cos(s.yaw), n = Math.sin(s.yaw), on = n * (man.x - s.x) + c * (man.z - s.z), side = c * (man.x - s.x) - n * (man.z - s.z)
    if (!man.fall && on > -0.1 && on < 0.95 && Math.abs(side) < ANGER.wide) { const w = side > 0 ? 1 : -1; veer = { to: -w, left: 0.7 - Math.abs(side) }; s.speed *= 0.7; m.rage = null; to('past'); say('rams', m, w); return }
    if (stuck > 0.25 || t > 9 || (on < 0 && (sure || d < 4))) { m.rage = null; veer = null; to('past'); say('misses', m) }
  }
  function runs(s, dt) { const p = { x: s.x + Math.sin(s.yaw) * s.speed * dt, z: s.z + Math.cos(s.yaw) * s.speed * dt }; outOf(land, p, 0.32, near, Math.max(0.03, s.speed * dt * 0.6)); const d = Math.hypot(p.x - s.x, p.z - s.z); s.x = p.x; s.z = p.z; s.way += s.speed * dt; return d }
  /** Past him, never through him, and a little further. */
  function past(man, dt) {
    const m = me.who, s = m.at; if (veer) { const by = Math.min(veer.left, dt * 2.6), p = { x: s.x + Math.cos(s.yaw) * veer.to * by, z: s.z - Math.sin(s.yaw) * veer.to * by }; outOf(land, p, 0.32, near, 0.05); s.x = p.x; s.z = p.z; if ((veer.left -= by) <= 0.001) veer = null }
    s.speed = Math.min(ANGER.fast, s.speed + dt * 4); runs(s, dt); act(m, 'run'); for (const o of pack) if (o !== m) faces(o, man, dt, 'alert'); if (t > ANGER.past) ends('')
  }
  function ends(what) { const m = me.who; off(); me.rests = Math.max(me.rests, rng.range(...ANGER.rests)); if (what && m) say(what, m); hard = 1 }

  /** Every step while they are angry. false: it is over and they leave. */
  function step(dt, man) {
    t += dt; hard = 0; pack = pack.filter((m) => !m.hit); if (!pack.length) { off(); return false } for (const m of pack) tick(m, dt)
    if (me.phase === 'calls') { for (const [i, m] of pack.entries()) { m.at.speed = Math.max(0, m.at.speed - 0.05); act(m, t > i * 0.9 + (i ? 0.7 : 0) ? 'howl' : 'still') } if (t > ANGER.calls) to('nears') }
    else if (me.phase === 'nears') {
      const there = me.why === 'food' || around(man, ANGER.ring, dt, ANGER.trots); if (me.why === 'food') for (const m of pack) faces(m, man, dt, 'warn'); if (safe() || t > ANGER.gives) ends('')
      else if (there && !busy(man)) { const m = nearest(man); if (t > 34 || me.why === 'food' || open(m.at, man)) { me.who = m; m.rage = { t: 0, comes: false, told: true, from: food ? far(food, man) : 0, warns: food || far(m.at, man) < ANGER.near ? ANGER.close : ANGER.warns }; to('warns'); say('growls', m, me.why) } }
    } else if (me.phase === 'warns') warns(man, dt); else if (me.phase === 'comes') comes(man, dt); else if (me.phase === 'past') past(man, dt)
    return !hard
  }
  me.around = (wolves, man, R, dt, fast) => { if (pack !== wolves) { pack = wolves; pack[0].track = null; way = null; slots = pack.map((_, i) => (i % 2 ? 1 : -1) * Math.ceil(i / 2) * ANGER.apart) } for (const m of pack) tick(m, dt); return around(man, R, dt, fast) }
  return me
}
