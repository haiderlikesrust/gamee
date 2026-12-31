import { angleDelta, clamp } from '@ploot/engine'
import { CAMP } from './camp.js'
import { act, drive, tick } from './pack.js'
import { outOf } from './places.js'
import { BEAR, BRUIN, LAND, SENSE } from './tune.js'

// The brown bear. It lives alone, far from the camp: noses through the undergrowth, sniffs, pulls at fallen logs, stands up on its hind legs to look, and
// gives way to everybody it notices in time. Only somebody who comes upon it from near is warned: it stands up and huffs, runs at him and stops six metres before him,
// stamps, and only when he still does not step back it comes for good, once, in a line he can step out of. It knocks him down and does no more than
// that. herds.js moves it while it runs or lies; what it does in peace, and how it warns, stands here. In fixed steps, with the run's own chance only.

const near = [], far = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)

/** herd: the bear as a herd of one. say(what, member, more): 'rears' it stands up, 'huffs', 'feints' it runs at him to scare him, 'holds' it has stopped and stamps, 'springs' it comes, 'rams' (more: the side), 'misses', 'swats' it strikes the ground, 'thuds' it has dropped on its fore paws, 'lets' he has stepped back and it goes, 'scared' a shot has driven it off. attacks: whether it may stand its ground. safe(): he is in his camp. */
export function createBear({ land, places, rng, herds, herd, say = () => {}, attacks = true, safe = () => false }) {
  const m = herd.members[0], s = m.at, logs = land.plants.filter((p) => p.kind === 'log' && p.size > 0.7 && far(p, CAMP) > BEAR.camp - 20)
  const me = { herd, /** What it is at: '' nothing, 'stands', 'drops', 'feint', 'holds', 'comes', 'past', 'goes'. */ phase: '', /** Seconds until it stands its ground again, how often it has, and how often it has given way. */ rests: 0, times: 0, shy: 0, /** Nothing stops it now but a hit. */ get firm() { return me.phase === 'comes' || me.phase === 'past' }, step, breaks, drops, lives, meets }
  let t = 0, n = 0, turn = 0, stuck = 0, sure = false, way = null, leg = 0, plan = 0, veer = null, aims = null, struck = null, drop = 0, puff = 0, then = 'graze', log = null, moved = 0
  herd.pack = me; s.tall = m.old.tall = 0; s.swat = 9; s.swing = 0; m.plan = 'graze'
  const to = (p) => { me.phase = p; t = 0 }, busy = (man) => !!man.beside || !!man.fall
  /** Up on its hind legs, or down again, slower where it ends. */
  function lift(up, dt) {
    if (up >= s.tall) { drop = 0; const left = up - s.tall; s.tall = left < 0.004 ? up : clamp(s.tall + Math.min(left * 5, BEAR.up) * dt); return }
    // Down it lets itself fall, and all of it lands on the fore paws.
    drop = Math.min(BEAR.down, drop + BEAR.falls * dt); s.tall = Math.max(0, s.tall - drop * dt); if (!s.tall) { if (drop > 1.6) say('thuds', m); drop = 0 }
  }
  /** A blow with a fore paw. how: 1 the left at the ground, 2 the left at him, minus: the right. */
  function strikes(how) { s.swat = 0; s.swing = how }

  // ---- In peace ----
  function walk(p, after) { then = after; m.plan = 'walk'; s.look = NaN; herds.walks(m, p.x, p.z, BRUIN.wander) }
  /** What it does next. */
  function next() {
    const k = rng.next(); s.look = NaN
    if (k < 0.2) { m.plan = 'sniff'; m.left = rng.range(2.6, 4.4) } else if (k < 0.34) { m.plan = 'stand'; m.left = rng.range(4.5, 7) } else {
      if (k < 0.62) { const all = logs.filter((l) => { const d = far(l, s); return d > 1.5 && d < 17 && l !== log }); log = all.length ? rng.pick(all) : null; if (log) { const p = beside(log); if (p) { walk(p, 'log'); return } } }
      const a = rng.range(-Math.PI, Math.PI), r = rng.range(2, 9); walk(places.spot(herd.x + Math.sin(a) * r, herd.z + Math.cos(a) * r), rng.chance(0.75) ? 'graze' : 'sniff')
    }
  }
  /** Where it stands to pull at a log: its paw reaches over it. */
  function beside(l) { const ex = Math.sin(l.turn), ez = Math.cos(l.turn), side = (s.x - l.x) * ez - (s.z - l.z) * ex > 0 ? 1 : -1; for (const k of [0, 0.9, -0.9]) for (const q of [side, -side]) { const x = l.x + ex * k + ez * q * BEAR.reach, z = l.z + ez * k - ex * q * BEAR.reach; if (!land.near(x, z, 0.75, near).length && far({ x, z }, CAMP) > BEAR.camp) return { x, z, yaw: Math.atan2(-ez * q, ex * q) } } return null }
  /** One step of its own life, whenever it neither runs nor lies. herds.js moves it along its way after this. */
  function lives(dt) {
    s.fear = Math.max(0, s.fear - dt * 0.2)
    // Something is there: it noses the air, and then it wants to see it.
    if (m.alarm > SENSE.up) { const o = angleDelta(s.yaw, m.toward ?? s.yaw); m.path = null; m.plan = 'look'; m.left = Math.max(m.left, 1.5); s.look = m.toward ?? NaN; if (Math.abs(o) > 0.6 && s.tall < 0.15) s.yaw += clamp(o, -1, 1) * dt * 0.7; lift((m.alarm > 0.55 || s.tall > 0.1) && s.speed < 0.05 && Math.abs(o) < 0.9 ? 1 : 0, dt); act(m, s.tall > 0.03 ? 'alert' : 'sniff'); return }
    m.left -= dt; if (m.state === 'wary') { lift(0, dt); act(m, 'alert'); if (m.left < 0) { m.state = 'calm'; m.plan = 'graze'; m.left = rng.range(5, 9) } return }
    if (m.path || s.speed > 0.05) { lift(0, dt); act(m, s.speed > 1.75 ? 'trot' : 'walk'); return }
    if (m.plan === 'walk') { if (then === 'log' && far(log, s) > 1.8) then = 'graze'; m.plan = then; m.left = then === 'graze' ? rng.range(7, 14) : then === 'log' ? BEAR.pull * rng.int(2, 4) : rng.range(2.6, 4.4) }
    if (m.plan === 'stand') { lift(m.left > 0 ? 1 : 0, dt); act(m, 'alert'); if (m.left <= 0 && !s.tall) { m.plan = 'graze'; m.left = rng.range(5, 10) } return }
    lift(0, dt); if (s.tall) { act(m, 'alert'); return }
    if (m.plan === 'log' && log) { const p = beside(log), o = p ? angleDelta(s.yaw, Math.atan2(log.x - s.x, log.z - s.z)) : 0, face = p ? angleDelta(s.yaw, p.yaw) : 0, w = Math.abs(face) < 1.7 ? face : o; if (Math.abs(w) > 0.12 && s.act !== 'dig') { s.yaw += clamp(w * 2, -0.8, 0.8) * dt; act(m, 'still'); m.left += dt; return } act(m, 'dig'); if (m.left <= 0) { m.plan = 'graze'; m.left = rng.range(4, 7) } return }
    act(m, m.plan === 'graze' ? 'graze' : m.plan === 'sniff' ? 'sniff' : 'alert'); if (m.left <= 0) next()
  }

  // ---- Somebody comes too near ----
  /** It has noticed him. true: it stands its ground, false: it gives way. The first time he has to be nearer. */
  function meets(man) {
    if (!attacks || safe() || me.rests > 0 || me.times >= BEAR.most || busy(man) || far(s, man) > BEAR.ground[me.shy ? 1 : 0]) { me.shy++; return false }
    me.times++; herd.led = true; m.path = m.to = null; m.turn = m.acc = m.spin = 0; turn = 0; m.state = 'calm'; m.rage = { t: 0, comes: false, told: true, from: far(s, man), warns: BEAR.warns, stage: 'stands' }; puff = 0.5; to('stands'); say('rears', m); return true
  }
  /** Slows down where it is and turns to him with small steps. */
  function faces(man, dt, how) {
    const o = angleDelta(s.yaw, Math.atan2(man.x - s.x, man.z - s.z)), most = s.tall > 0.2 ? 0.35 : 1.5; s.speed = Math.max(0, s.speed - dt * 5); if (s.speed > 0.02) runs(dt); else s.speed = 0
    turn += clamp((Math.abs(o) < 0.1 ? 0 : clamp(o * 2.4, -most, most)) - turn, -dt * 6, dt * 6); s.yaw += turn * dt; s.look = s.yaw + o; s.fear = 0.5; act(m, how); return Math.abs(o)
  }
  function runs(dt) { const p = { x: s.x + Math.sin(s.yaw) * s.speed * dt, z: s.z + Math.cos(s.yaw) * s.speed * dt }; outOf(land, p, 0.42, near, Math.max(0.03, s.speed * dt * 0.6)); const d = far(p, s); s.x = p.x; s.z = p.z; s.way += s.speed * dt; return d }
  function open(man) { const d = far(s, man), k = Math.ceil(d / 0.5); for (let i = 1; i < k; i++) if (land.near(s.x + ((man.x - s.x) * i) / k, s.z + ((man.z - s.z) * i) / k, 0.45, near).length) return false; return true }
  /** Towards him, around the trunks. Returns by how much it is off. */
  function steers(man, dt, most) { const straight = angleDelta(s.yaw, Math.atan2(man.x - s.x, man.z - s.z)); let want = straight; if (!sure && (plan -= dt) <= 0) { plan = 0.35; way = open(man) ? null : places.way(s.x, s.z, man.x, man.z)[0] } if (!sure && way) want = angleDelta(s.yaw, Math.atan2(way[0] - s.x, way[1] - s.z)); turn += clamp(clamp(want * 3.6, -most, most) - turn, -dt * 9, dt * 9); s.yaw += turn * dt; return want }
  /** He has done what it wants: gone back, or into his camp. */
  const gives = (man) => safe() || far(s, man) > m.rage.from + BEAR.lets || far(s, man) > 48
  function warns(man, dt) {
    const a = m.rage, d = far(s, man); if (!busy(man)) a.t += dt; if ((puff -= dt) <= 0) { puff = 1.25; say('huffs', m) }
    if (me.phase === 'stands') {
      // It turns to him, stands up, looks at him, and comes down again.
      const o = faces(man, dt, 'alert'); lift(o < 0.7 || s.tall > 0.1 ? 1 : 0, dt); if (s.tall < 0.97) { a.up = 0; if (t < 7) return } a.up += dt; if (gives(man)) return goes('lets', man); if (a.up > BEAR.looks && !busy(man)) to('drops')
    } else if (me.phase === 'drops') { lift(0, dt); faces(man, dt, s.tall > 0.02 ? 'alert' : 'warn'); if (s.tall) { a.t = 0; return } if (a.t > 0.9) { a.stage = 'feint'; plan = stuck = 0; way = null; sure = false; s.brace = 0; to('feint'); say('feints', m) } }
    else if (me.phase === 'feint') {
      // At him, and it stops before him: the last metres on stiff fore legs.
      const w = steers(man, dt, 1.7), top = Math.min(BEAR.bluff, Math.sqrt(2 * BEAR.brake * Math.max(0, d - BEAR.stops))) * (Math.abs(w) > 0.9 ? 0.5 : 1); s.speed = Math.max(0, Math.min(Math.max(top, s.speed - dt * 9), s.speed + dt * BEAR.push)); const gone = runs(dt); stuck = gone < s.speed * dt * 0.4 && t > 0.5 ? stuck + dt : 0; act(m, s.speed > 1 ? 'charge' : 'warn'); s.look = NaN; s.fear = 0.8; s.brace = s.speed > top - 0.3 && d < BEAR.stops + 3.2 && s.speed > 0.6 ? 1 : 0
      if ((s.speed < 0.25 && (d < BEAR.stops + 0.9 || t > 2)) || stuck > 0.3 || t > 6) { a.stage = 'holds'; a.t = 0; a.from = Math.min(d, 14); a.hits = 0; s.brace = 0; puff = 0.35; to('holds'); say('holds', m) }
    } else {
      // Six metres from him: the last word. While he goes back it waits.
      const o = faces(man, dt, 'warn'); if (gives(man)) return goes('lets', man); if (a.hits < BEAR.stamps.length && t > BEAR.stamps[a.hits] && Math.abs(turn) < 0.25) { strikes(a.hits % 2 ? -1 : 1); a.hits++; say('swats', m) } if (!busy(man) && d > (a.last ?? d) + dt * 0.35) a.t -= dt; a.last = d; if (t > 16) return goes('lets', man)
      if (a.t < a.warns || o > 0.3 || !open(man)) return; a.comes = true; a.t = 0; stuck = 0; sure = false; plan = 0; way = null; aims = struck = null; to('comes'); say('springs', m)
    }
  }
  /** Now it comes for good. Near him it hardly bends any more, so a step aside is enough. */
  function comes(man, dt) {
    const d = far(s, man), straight = angleDelta(s.yaw, Math.atan2(man.x - s.x, man.z - s.z)); sure ||= (d < BEAR.sure && Math.abs(straight) < 0.04) || d < 3.2; const w = steers(man, dt, sure ? BEAR.bend : 1.7); s.speed = Math.min(BEAR.fast * (Math.abs(w) > 0.9 ? 0.5 : 1), s.speed + dt * BEAR.hard); const gone = runs(dt); stuck = gone < s.speed * dt * 0.4 && t > 0.4 ? stuck + dt : 0; act(m, 'charge'); s.look = NaN; s.fear = 0.9
    const c = Math.cos(s.yaw), k = Math.sin(s.yaw), on = k * (man.x - s.x) + c * (man.z - s.z), side = c * (man.x - s.x) - k * (man.z - s.z)
    // Just before him it throws its chest up and strikes. It goes beside him, not over him, on the side of his left shoulder when it comes straight at him.
    if (!aims && !man.fall && on > 0 && on < BEAR.meets + s.speed * BEAR.blow && Math.abs(side) < BEAR.wide) { const his = Math.sin(man.yaw - s.yaw) * 0.4 - Math.cos(man.yaw - s.yaw); aims = Math.abs(side) > 0.3 ? Math.sign(side) : his > 0 ? 1 : -1; strikes(aims * 2) }
    if (aims) { const by = Math.max(-dt * 2.2, Math.min(dt * 2.2, side - aims * BEAR.beside)); if (Math.abs(side) < BEAR.beside) slides(by) }
    if (!man.fall && on > -0.2 && on < BEAR.meets && Math.abs(side) < BEAR.wide + 0.05) { const q = aims ?? (side > 0 ? 1 : -1); veer = null; struck = { q, t: 0 }; s.speed *= 0.62; m.rage = null; to('past'); say('rams', m, q); return }
    if (stuck > 0.3 || t > 7 || (on < 0 && (sure || d < 4))) { m.rage = null; veer = Math.abs(side) < 1.5 ? { to: side > 0 ? -1 : 1, left: 1.5 - Math.abs(side) } : null; to('past'); say('misses', m) }
  }
  /** A little to its left (or right) while it runs. */
  function slides(by) { const p = { x: s.x + Math.cos(s.yaw) * by, z: s.z - Math.sin(s.yaw) * by }; outOf(land, p, 0.42, near, 0.05); s.x = p.x; s.z = p.z }
  /** Past him, never through him, and away. When it has hit him it stops there, stands over him for a moment, and that was all. */
  function past(man, dt) {
    if (struck) { s.speed = Math.max(0, s.speed - dt * BEAR.halts); s.brace = s.speed > 0.8 ? 1 : 0; if (s.speed > 0.02) runs(dt); else s.speed = 0; act(m, 'warn'); s.look = Math.atan2(man.x - s.x, man.z - s.z); if (t > BEAR.over) { struck = null; s.brace = 0; over(); herd.x = s.x; herd.z = s.z; herds.flee(herd, man.x, man.z, 'over', m); herds.sends(m, herd.x, herd.z) } return }
    if (veer) { const by = Math.min(veer.left, dt * 2.6); slides(veer.to * by); if ((veer.left -= by) <= 0.001) veer = null } s.speed = Math.min(BEAR.fast, s.speed + dt * 3); runs(dt); act(m, 'run'); if (t > BEAR.past) { over(); herd.x = s.x; herd.z = s.z; herds.flee(herd, man.x, man.z, 'over', m); herds.sends(m, herd.x, herd.z) } }
  /** It has had its way: it looks after him for a moment and walks off, without haste. */
  function goes(what, man) { m.rage = null; const p = away(man); herd.x = p.x; herd.z = p.z; way = null; m.spin = 0; to('goes'); say(what, m) }
  function leaves(man, dt) { lift(0, dt); if (s.tall || t < 1.1) { faces(man, dt, 'alert'); return } way ??= places.way(s.x, s.z, herd.x, herd.z); if (t < 1.2 || leg >= way.length) leg = 0; const p = way[leg], d = drive(m, p[0], p[1], BRUIN.trot, dt, { land, turn: 1.1, push: 1.5, fear: 0 }); if (d < 1.2 && leg < way.length - 1) leg++; if (t > 15 || far(s, man) > 42 || (d < 1 && leg === way.length - 1)) { over(); herds.walks(m, herd.x, herd.z, BRUIN.walk); m.plan = 'walk'; then = 'graze' } }
  /** An open place away from somebody, not towards the camp. */
  function away(from) { const w = Math.atan2(s.x - from.x, s.z - from.z); let best = null, most = -1e9; for (const p of places.spots) { const d = far(p, s); if (d < 22 || far(p, CAMP) < BEAR.camp) continue; const k = Math.cos(angleDelta(w, Math.atan2(p.x - s.x, p.z - s.z))) * 60 - Math.abs(d - 50) * 0.3; if (k > most) { most = k; best = p } } return best ?? { x: s.x, z: s.z } }
  /** herds.js moves it again. */
  function over() { m.rage = null; me.phase = ''; herd.led = false; me.rests = rng.range(...BEAR.rests); m.path = m.to = null; m.turn = m.acc = 0; s.brace = 0; m.state = 'calm'; m.plan = 'look'; m.left = rng.range(1.5, 3); m.alarm = 0.2; s.look = NaN }
  /** Something has frightened it: a shot. */
  function breaks() { me.shy++; if (!herd.led) return; const told = !!m.rage; over(); herd.x = s.x; herd.z = s.z; if (told && !m.hit) say('scared', m) }
  /** Struck. */
  function drops() { if (herd.led) { over(); me.phase = '' } }

  function step(dt, man) {
    n++; if (s.swat < 9) s.swat += dt; if (me.rests > 0) me.rests -= dt; if (m.hit) return
    if (!herd.led) {
      // It gives way to wolves, long before they meet.
      if (n % 45 === 11 && n - moved > 480 && m.state === 'calm' && m.alarm < SENSE.up) for (const h of herds.list) if (h.kind === 'wolf') for (const q of h.members) if (!q.hit && far(q.at, s) < BEAR.wolves) { const p = away(q.at); moved = n; herd.x = p.x; herd.z = p.z; herd.next = Math.max(herd.next, 40); then = 'sniff'; s.look = NaN; herds.walks(m, p.x, p.z, BRUIN.trot); return }
      return
    }
    if (!man) { over(); return } t += dt; tick(m, dt)
    if (me.phase === 'comes') comes(man, dt); else if (me.phase === 'past') past(man, dt); else if (me.phase === 'goes') leaves(man, dt); else warns(man, dt)
  }
  return me
}
/** Where a bear lives: under trees, far from his way in, from the wolves and from the herds. */
export function denOf({ land, places, rng, where }) {
  const all = []; for (let x = -84; x <= 84; x += 8) for (let z = -84; z <= 84; z += 8) { if (Math.hypot(x, z) > 86 || !places.isFree(x, z) || Math.hypot(x - LAND.start.x, z - LAND.start.z) < BEAR.start || land.floor(x, z) === 'grass') continue; all.push({ x, z, k: Math.min(55, ...where.filter(Boolean).map((p) => Math.hypot(p.x - x, p.z - z))) }) }
  all.sort((a, b) => b.k - a.k || a.x - b.x || a.z - b.z); const p = all.length ? rng.pick(all.slice(0, 9)) : { x: 58, z: 40 }; return { x: p.x, z: p.z }
}
