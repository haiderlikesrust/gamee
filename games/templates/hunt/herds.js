import { angleDelta, clamp } from '@ploot/engine'
import { BEAR, BOAR, BRUIN, DEER, HOG, KIND, LAND, SENSE, VIX, WOLF } from './tune.js'
import { CAMP } from './camp.js'
import { outOf } from './places.js'
import { alarmed, sense } from './senses.js'

// The deer. Stags in small groups, and families: hinds, this year's young and in the rut a stag with them. They graze, look up, wander on, change
// their place, notice a man, freeze and flee over ground they can really cross. An old hind leads a family: she looks up most, is the first to
// notice something and the first to leave, the others follow her, a young one stays beside its mother and the stag comes last. Wild boars root in
// the thicket by themselves or in twos; one that is hit may turn on the hunter. A fox trots about alone, puts its nose down here and there and is seldom long in one place. A brown bear lives by itself (bear.js). Everything is worked out in fixed steps out of the land, the run's own chance and the hunter, so the same run comes out again on
// our server. wild() of the engine draws them: it asks one() for the place of each.

/** Metres from the middle of the land that a struck animal stays within: everywhere there he can go to it. */
const INSIDE = LAND.radius - LAND.soft - 8
const TAU = Math.PI * 2, near = []
let ids = 0
/** Who belongs to a family of so many grown deer, the leading hind first. */
export const family = (n) => ['hind', ...Array(Math.max(0, n - 1)).fill('hind'), ...Array(Math.max(1, Math.round(n / 3))).fill('calf'), 'red']
/** How this one goes. */
const gait = (m) => GAITS[m.kind] ?? DEER, GAITS = { boar: HOG, fox: VIX, wolf: WOLF, bear: BRUIN }
const stand = () => ({ x: 0, z: 0, yaw: 0, speed: 0, way: 0, act: 'still', since: 0, fear: 0, look: NaN })

/** o: land, places, rng, shy (how fast they notice), groups: how many stags, or a list of kinds with the leader first, where: spots to begin at. say(what, member, more) */
export function createHerds({ land, places, rng, shy = 1, groups = [3, 2, 3], where = [], say = () => {} }) {
  const list = [], all = [], found = {}; let t = 0, n = 0
  groups.forEach((group, g) => {
    const kinds = Array.isArray(group) ? group : Array(group).fill('red'), size = kinds.length, at = where[g] ?? places.spots[g], herd = { id: ++ids, kind: GAITS[kinds[0]] ? kinds[0] : 'red', size, gone: new Set(), rest: false, alarm: 0, x: at.x, z: at.z, next: rng.range(55, 85), members: [], why: '', /** Who goes first: the leading hind, and when she is gone the next one. */ get lead() { return this.members.find((m) => !m.hit) } }
    for (let i = 0; i < size; i++) {
      const kind = kinds[i], mother = kind === 'calf' ? herd.members[(i - kinds.indexOf('calf')) % kinds.filter((k) => k === 'hind').length] ?? null : null, p = beside(herd, i, mother), m = { herd, i, kind, mother, leads: kind === 'hind' && i === 0, later: 0, to: null, at: { ...stand(), x: p.x, z: p.z, yaw: rng.range(-3, 3), act: 'graze', since: rng.range(1, 5) }, old: stand(), q: clamp(0.25 + 0.7 * rng.next() + (i ? -0.15 : 0.1)), seed: ids * 7 + i * 3 + 1, acc: 0, turn: 0, path: null, leg: 0, top: 0, plan: 'graze', left: rng.range(5, 13), alarm: 0, why: '', state: 'calm', wait: 0, hit: null, taken: false, ran: 0 }
      m.size = KIND[kind].size * (0.94 + 0.12 * m.q); Object.assign(m.old, m.at); herd.members.push(m); all.push(m)
    }
    list.push(herd)
  })
  /** A free place in the herd, a few metres from its middle. A young one: beside its mother, or where she is going. */
  function beside(herd, i, mother = herd.members[i]?.mother) {
    if (mother && !mother.hit) { const p = mother.to ?? mother.path?.[mother.path.length - 1], x = p ? p.x ?? p[0] : mother.at.x, z = p ? p.z ?? p[1] : mother.at.z, a = rng.range(-Math.PI, Math.PI), r = rng.range(1.7, 2.8); return places.spot(x + Math.sin(a) * r, z + Math.cos(a) * r) }
    const a = (i / 3) * TAU + rng.range(-0.7, 0.7), r = herd.kind === 'boar' || herd.kind === 'wolf' ? rng.range(2, 7) : herd.kind === 'fox' ? rng.range(6, 17) : i ? rng.range(3.2, 6) + (herd.size > 4 ? 1.2 : 0) : rng.range(0, 1.5); return places.spot(herd.x + Math.sin(a) * r, herd.z + Math.cos(a) * r) }
  function act(m, name) { if (m.at.act !== name) { m.at.act = name; m.at.since = 0 } }
  function go(m, x, z, speed) { m.to = null; m.path = places.way(m.at.x, m.at.z, x, z); m.leg = 0; m.top = speed }

  /** One step along its way, with weight: it gets going, leans into its bends, slows down before a sharp one and comes to rest. */
  function move(m, dt, wild) {
    const s = m.at, most = wild ? gait(m).turnRun : gait(m).turn; let want = 0, w = 0
    if (m.path) {
      while (m.leg < m.path.length - 1 && Math.hypot(m.path[m.leg][0] - s.x, m.path[m.leg][1] - s.z) < Math.max(0.7, s.speed * 0.16)) m.leg++
      const p = m.path[m.leg], dx = p[0] - s.x, dz = p[1] - s.z, d = Math.hypot(dx, dz), last = m.leg === m.path.length - 1, off = angleDelta(s.yaw, Math.atan2(dx, dz)); let left = d; for (let i = m.leg + 1; i < m.path.length; i++) left += Math.hypot(m.path[i][0] - m.path[i - 1][0], m.path[i][1] - m.path[i - 1][1])
      if (last && d < Math.max(0.45, s.speed * 0.3)) { m.path = null; if (s.speed > 1.5) m.path = null } else {
        want = Math.min(m.top, Math.sqrt(2 * 2.2 * Math.max(0.05, left - 0.3)) + 0.25, Math.max(0.55, (most * Math.max(1, d) * 0.8) / Math.max(0.06, Math.abs(off)))); if (Math.abs(off) > 1.3) want = Math.min(want, wild ? 3 : 0.6); w = clamp(off * (wild ? 4.5 : 2.6), -most, most)
        // Somebody of the same herd right in front: it holds back a little.
        for (const o of m.herd.members) if (o !== m && !o.hit) { const ox = o.at.x - s.x, oz = o.at.z - s.z, q = Math.hypot(ox, oz); if (q < 2.6 && (ox * Math.sin(s.yaw) + oz * Math.cos(s.yaw)) / (q || 1) > 0.55) want *= clamp((q - 0.9) / 1.7, 0.35, 1) }
      }
    }
    const e = wild ? gait(m).push ?? 6.5 : 2.2, a = clamp((want - s.speed) / 0.25, -(wild ? 5 : 2.4), e); m.acc += clamp(a - m.acc, -dt * e * 8, dt * e * 8); s.speed = Math.max(0, s.speed + m.acc * dt); if (!want && s.speed < 0.04) { s.speed = 0; m.acc = 0 }
    if (s.speed < 0.2 && !m.path) w = 0; m.turn += clamp(w - m.turn, -dt * (wild ? 14 : 5), dt * (wild ? 14 : 5)); s.yaw += m.turn * dt
    if (s.speed > 0) { const p = { x: s.x + Math.sin(s.yaw) * s.speed * dt, z: s.z + Math.cos(s.yaw) * s.speed * dt }; outOf(land, p, 0.36, near, Math.max(0.03, s.speed * dt * 0.6)); s.x = p.x; s.z = p.z; s.way += s.speed * dt }
  }
  /** What it does in peace. */
  function calm(m, dt) {
    const s = m.at, h = m.herd; m.left -= dt
    if (m.to && (m.later -= dt) <= 0) { m.plan = 'walk'; s.look = NaN; go(m, m.to.x, m.to.z, gait(m).walk) }
    // A young one goes after its mother.
    if (m.mother && !m.mother.hit && !m.path && !m.to && Math.hypot(m.mother.at.x - s.x, m.mother.at.z - s.z) > 4.5) { const p = beside(h, m.i); m.to = p; m.later = rng.range(0.4, 1.6) }
    if (m.path || s.speed > 0.05) { act(m, s.speed > 1.7 ? 'trot' : 'walk'); if (!m.path) { m.plan = 'graze'; m.left = grazes(m) } return }
    if (m.plan === 'graze') { act(m, 'graze'); s.look = NaN; if (m.left > 0) return; m.plan = 'look'; m.left = m.kind === 'fox' || m.kind === 'wolf' ? rng.range(1.4, 3) : m.leads ? rng.range(3.5, 6.5) : rng.range(2, 4.2); s.look = s.yaw + rng.range(-1.4, 1.4); return }
    act(m, 'alert'); if (m.left > 0) return
    if (rng.chance(m.kind === 'fox' ? 0.95 : 0.55)) { const p = beside(h, m.i); if (Math.hypot(p.x - s.x, p.z - s.z) > 1.6) { m.plan = 'walk'; s.look = NaN; go(m, p.x, p.z, gait(m).wander) } } if (!m.path) { m.plan = 'graze'; m.left = grazes(m); s.look = NaN }
  }
  /** Seconds with the head down. She who leads looks up most. */
  const grazes = (m) => (m.kind === 'fox' || m.kind === 'wolf' ? rng.range(1.6, 4.2) : m.leads ? rng.range(3, 7) : m.kind === 'hind' ? rng.range(8, 16) : rng.range(7, 16))
  /** The whole group leaves. x, z: what it runs from. */
  function flee(herd, x, z, why, from = null) {
    if (herd.runs > 0 || herd.pack?.firm) return; herd.pack?.breaks(); herd.runs = 16; herd.why = why; const away = Math.atan2(herd.x - x, herd.z - z); let best = null, most = -1e9
    for (const p of places.spots) { const d = Math.hypot(p.x - herd.x, p.z - herd.z); if (d < DEER.far[0] * 0.6 || d > DEER.far[1] * 1.25) continue; const clearOf = Math.hypot(p.x - x, p.z - z), k = Math.cos(angleDelta(away, Math.atan2(p.x - herd.x, p.z - herd.z))) * 60 + Math.min(100, clearOf) * 0.6 + rng.range(0, 22) - (list.some((o) => o !== herd && Math.hypot(o.x - p.x, o.z - p.z) < 26) ? 45 : 0) - (herd.kind === 'bear' && Math.hypot(p.x - CAMP.x, p.z - CAMP.z) < BEAR.camp ? 60 : 0); if (k > most) { most = k; best = p } }
    best ??= places.spot(herd.x + Math.sin(away) * 70, herd.z + Math.cos(away) * 70); herd.x = best.x; herd.z = best.z; herd.next = rng.range(60, 90)
    for (const m of herd.members) if (!m.hit) { m.state = 'startled'; m.to = null; m.wait = m.leads ? 0.05 : m === from && m.kind === 'red' ? 0.05 : rng.range(0.12, 0.6) + (m.kind === 'red' && herd.members[0].kind === 'hind' ? 0.35 : 0); m.alarm = 1.05; m.why = why; m.at.look = Math.atan2(x - m.at.x, z - m.at.z) }
    say('flee', from ?? herd.members.find((m) => !m.hit), why)
  }
  function runs(m, dt) {
    const s = m.at
    if (m.state === 'startled') { act(m, 'alert'); m.wait -= dt; if (s.tall) s.tall = Math.max(0, s.tall - dt * 1.4); if (s.speed > 0.05) move(m, dt, false); if (m.wait > 0 || s.tall > 0) return; m.state = 'runs'; m.ran = 0; const p = beside(m.herd, m.i); go(m, p.x, p.z, gait(m).run) }
    m.ran += dt; const G = gait(m), fast = m.ran < G.gallop; m.top = fast ? G.run * (0.93 + 0.1 * m.q) : G.trot; s.fear = fast ? 0.95 : 0.5; s.look = NaN; act(m, s.speed > 4.6 || fast ? 'run' : s.speed > 1.7 ? 'trot' : 'walk'); move(m, dt, true)
    if (!m.path && s.speed < 0.1) { m.state = 'wary'; m.left = G.wary * rng.range(0.7, 1.3); m.alarm = 0.6; s.fear = 0.3; s.look = s.yaw + rng.range(1.6, 2.6) * rng.sign() }
  }
  const room = (s) => { const c = Math.sin(s.yaw) * 0.3, d = Math.cos(s.yaw) * 0.3; return !land.near(s.x + c, s.z + d, 1.7, near).length }
  /** A boar that is hit turns on him: it stands, faces him and stamps, and then it comes, faster and faster. Near him it hardly bends any more, so one step aside is enough. true: it is at it. */
  function turns(m, dt, man) {
    const s = m.at, a = m.hit.anger; if (!man) return false; a.t += dt; const dx = man.x - s.x, dz = man.z - s.z, d = Math.hypot(dx, dz), to = Math.atan2(dx, dz), off = angleDelta(s.yaw, to); s.fear = 0.9
    if (!a.comes) {
      if (!a.told) { a.told = true; a.warns = d < BOAR.near ? BOAR.close : BOAR.warns; say('turns', m) }
      act(m, 'warn'); m.path = null; s.look = to; move(m, dt, true); a.turn = (a.turn ?? 0) + clamp(clamp(off * 3, -2.1, 2.1) - (a.turn ?? 0), -dt * 7, dt * 7); s.yaw += a.turn * dt; m.turn = 0
      if (d > 70) return false; if (a.t > a.warns && Math.abs(off) < 0.3) { a.comes = true; a.t = 0; a.stuck = 0; a.plan = 0; m.turn = 0; say('charges', m) } return true
    }
    act(m, 'charge'); s.look = NaN; a.sure ||= d < BOAR.sure && Math.abs(off) < 0.5; let want = off
    // Trunks between them: it comes around them.
    if (!a.sure && (a.plan -= dt) <= 0) { a.plan = 0.35; a.way = places.clear(s.x, s.z, man.x, man.z) ? null : places.way(s.x, s.z, man.x, man.z)[0] } if (!a.sure && a.way) want = angleDelta(s.yaw, Math.atan2(a.way[0] - s.x, a.way[1] - s.z))
    const most = a.sure ? BOAR.bend : BOAR.turn; m.turn += clamp(clamp(want * 4, -most, most) - m.turn, -dt * 12, dt * 12); s.yaw += m.turn * dt; s.speed = Math.min(BOAR.fast * (a.slow ?? 1) * (Math.abs(want) > 0.9 ? 0.5 : 1), s.speed + dt * 6.2)
    const p = { x: s.x + Math.sin(s.yaw) * s.speed * dt, z: s.z + Math.cos(s.yaw) * s.speed * dt }; outOf(land, p, 0.34, near, Math.max(0.03, s.speed * dt * 0.6)); const gone = Math.hypot(p.x - s.x, p.z - s.z); a.stuck = gone < s.speed * dt * 0.4 && a.t > 0.4 ? a.stuck + dt : 0; s.x = p.x; s.z = p.z; s.way += s.speed * dt
    const on = Math.sin(s.yaw) * (man.x - s.x) + Math.cos(s.yaw) * (man.z - s.z), side = Math.cos(s.yaw) * (man.x - s.x) - Math.sin(s.yaw) * (man.z - s.z)
    if (on > -0.1 && on < 1.15 && Math.abs(side) < BOAR.wide) { a.hit = true; const to = side > 0 ? 1 : -1; m.hit.veer = { to: -to, left: 0.72 - Math.abs(side) }; s.speed *= 0.62; say('rams', m, to) } else if (!(a.stuck > 0.25 || a.t > 12 || (on < 0 && (a.sure || d < 4)))) return true
    if (!a.hit) say('past', m); return false
  }
  /** Struck: it runs with the last of its strength, or not at all, and lies down. */
  function wounded(m, dt, man) {
    const s = m.at, h = m.hit; h.t += dt; if (s.tall) s.tall = Math.max(0, s.tall - dt * 1.4); if (h.t < h.stand) { act(m, 'hurt'); m.path = null; move(m, dt, true); return }
    if (h.lies) { s.speed = 0; return }
    // It bounces off him to the side: it never runs through him.
    if (h.veer) { const v = h.veer, by = Math.min(v.left, dt * 2.6), p = { x: s.x + Math.cos(s.yaw) * v.to * by, z: s.z - Math.sin(s.yaw) * v.to * by }; outOf(land, p, 0.34, near, 0.05); s.x = p.x; s.z = p.z; if ((v.left -= by) <= 0.001) h.veer = null }
    // After the charge it runs on past him, and not far any more.
    if (h.anger) { if (turns(m, dt, man)) return; const came = h.anger.comes; h.anger = null; h.t = h.stand; if (man) { h.x = man.x; h.z = man.z } if (came) h.far = h.ran + rng.range(14, 26); s.look = NaN }
    // It lies down where there is room for it, not with its head in a trunk.
    if (h.far <= 0 || (h.ran >= h.far && s.speed < 5 && (h.ran > h.far + 14 || room(s))) || h.t > 24) { act(m, 'fall'); s.side = (h.x - s.x) * Math.cos(s.yaw) - (h.z - s.z) * Math.sin(s.yaw) > 0 ? -1 : 1; s.fear = 0; s.look = NaN; h.lies = true; h.lay = s.speed; s.speed = 0; m.path = null; say('lies', m); return }
    if (!h.goes) {
      // Away from the shot, but never over the edge of the land, where nobody could go to it: it bends to the side on which it stays inside sooner.
      h.goes = true; const a = Math.atan2(s.x - h.x, s.z - h.z) + rng.range(-0.7, 0.7), end = (b) => ({ x: s.x + Math.sin(b) * (h.far + 26), z: s.z + Math.cos(b) * (h.far + 26) }), out = (q) => Math.hypot(q.x, q.z)
      let to = m.kind === 'boar' && s.speed > 3 ? end(s.yaw) : end(a); for (let k = 1; k < 13 && out(to) > INSIDE; k++) for (const b of [a + k * 0.26, a - k * 0.26]) if (out(end(b)) < out(to)) to = end(b)
      const r = Math.min(1, INSIDE / out(to)), p = places.spot(to.x * r, to.z * r); go(m, p.x, p.z, gait(m).run * 0.86) }
    h.ran += s.speed * dt; m.top = h.ran > h.far - 9 ? 2.4 : gait(m).run * 0.86; s.fear = 0.95; act(m, s.speed > 4 || h.ran < h.far - 9 ? 'run' : 'walk'); move(m, dt, true); if (!m.path) h.ran = h.far + 20
    // Its way, for whoever follows it.
    if (!h.last || Math.hypot(s.x - h.last.x, s.z - h.last.z) > 1.5) { h.last = { x: s.x, z: s.z, yaw: s.yaw }; h.trail.push(h.last) }
  }
  const herds = {
    list, all, get time() { return t },
    /** man: null when nobody is there (title). */
    step(dt, man, air) {
      t += dt; n++
      for (const h of list) { h.runs = Math.max(0, (h.runs ?? 0) - dt); h.alarm = 0 }
      for (const [k, m] of all.entries()) {
        // Wolves on a hunt, and what they hold: wolves.js.
        if (m.led || (m.herd.led && !m.hit)) { m.herd.alarm = Math.max(m.herd.alarm, m.led ? 0 : m.alarm); continue }
        const s = m.at; Object.assign(m.old, s); s.since += dt; if (!m.leads && m.kind === 'hind' && m === m.herd.lead) m.leads = true; if (m.hit) { wounded(m, dt, man); continue }
        if (man && n % 12 === k % 12 && m.state !== 'runs' && m.state !== 'startled') {
          const e = sense(land, { x: s.x, z: s.z, yaw: s.yaw, down: s.act === 'graze' && s.since > 0.6, keen: KIND[m.kind] }, man, air, found); m.alarm = alarmed(m.alarm, e.all, 0.2, shy * (m.herd.members[0].kind !== 'hind' ? 1 : m.leads ? 1.15 : 0.8)); if (e.all > 0.05) m.why = e.why
          if (m.alarm >= SENSE.flee) { if (!m.herd.pack?.meets?.(man)) flee(m.herd, man.x, man.z, m.why, m) }
          // The others see that one of them stands stiff.
          else if (m.alarm > SENSE.stiff) for (const o of m.herd.members) if (o !== m && !o.hit && o.alarm < 0.4) { o.alarm = 0.4; o.why = m.why; o.toward = Math.atan2(man.x - o.at.x, man.z - o.at.z) }
          if (e.all > 0.05 && m.alarm > SENSE.up) m.toward = Math.atan2(man.x - s.x, man.z - s.z)
        }
        m.herd.alarm = Math.max(m.herd.alarm, m.alarm)
        if (m.state === 'runs' || m.state === 'startled') { runs(m, dt); continue }
        if (m.herd.led) continue; if (m.herd.pack?.lives) { m.herd.pack.lives(dt); if (!s.tall) move(m, dt, false); continue }
        s.fear = Math.max(0, s.fear - dt * 0.2)
        if (m.alarm > SENSE.up) { m.path = null; act(m, m.alarm > SENSE.stiff ? 'warn' : 'alert'); s.fear = Math.max(s.fear, (m.alarm - 0.3) * 0.7); if (m.toward !== undefined) { s.look = m.toward; const off = angleDelta(s.yaw, m.toward); if (Math.abs(off) > 1.15 && m.alarm > 0.5) s.yaw += clamp(off, -1, 1) * dt * 0.5 } m.plan = 'look'; m.left = Math.max(m.left, 1.5); move(m, dt, false); continue }
        if (m.state === 'wary') { act(m, 'alert'); m.left -= dt; move(m, dt, false); if (m.left < 0) { m.state = 'calm'; m.plan = 'graze'; m.left = rng.range(6, 12) } continue }
        calm(m, dt); move(m, dt, false)
      }
      for (const h of list) h.pack?.step(dt, man, air)
      // From time to time a quiet herd walks to another place, one behind the other.
      for (const h of list) if ((h.next -= dt) < 0) { h.next = h.kind === 'fox' ? rng.range(28, 50) : rng.range(70, 110); if (h.alarm > 0.2 || h.runs > 0 || !h.members.some((m) => !m.hit)) continue; const p = rng.pick(places.spots.filter((q) => { const d = Math.hypot(q.x - h.x, q.z - h.z); return d > 18 && d < 62 && !(h.kind === 'bear' && Math.hypot(q.x - CAMP.x, q.z - CAMP.z) < BEAR.camp) && !list.some((o) => o !== h && Math.hypot(o.x - q.x, o.z - q.z) < 22) }).concat({ x: h.x, z: h.z })); h.x = p.x; h.z = p.z; let k = 0; for (const m of h.members) if (!m.hit) { const q = beside(h, m.i); if (h.members[0].kind === 'hind') { m.to = q; m.later = m.leads ? 0.05 : m.mother ? 1.2 : 1.2 + 1.5 * ++k; continue } m.plan = 'walk'; m.at.look = NaN; go(m, q.x, q.z, gait(m).walk) } }
    },
    flee,
    /** It walks there. */ walks(m, x, z, speed) { m.plan = 'walk'; go(m, x, z, speed) },
    /** It runs, and to this place. */
    sends(m, x, z) { m.state = 'runs'; m.ran = 0; m.to = null; m.alarm = 0; go(m, x, z, gait(m).run) },
    /** A shot is heard: who is near runs, who is far lifts his head. */
    shot(x, z) { for (const h of list) { const d = Math.hypot(h.x - x, h.z - z); if (d < SENSE.shot) flee(h, x, z, 'shot'); else if (d < SENSE.far) for (const m of h.members) if (!m.hit) { m.alarm = Math.max(m.alarm, 0.5); m.why = 'shot'; m.toward = Math.atan2(x - m.at.x, z - m.at.z) } } },
    /** A bullet has struck it. from: where the hunter stood. */
    strike(m, zone, x, z) { const came = m.kind === 'bear' && !!m.rage?.comes; if (m.led) m.led.frees(m); m.herd.pack?.drops(m); const far = came && zone !== 'leg' ? 0 : m.kind === 'fox' ? (zone === 'neck' || zone === 'lungs' ? 0 : zone === 'body' ? rng.range(12, 30) : rng.range(35, 55)) : zone === 'neck' ? 0 : zone === 'lungs' ? (rng.chance(0.45) ? 0 : rng.range(16, 38)) : zone === 'body' ? rng.range(55, 95) : rng.range(90, 130); m.hit = { zone, x, z, t: 0, ran: 0, far, stand: Math.max(came ? 0.1 : zone === 'neck' ? 0.05 : zone === 'lungs' ? 0.75 : 0.35, (m.at.tall ?? 0) * 0.8), lies: false, trail: [], at: { x: m.at.x, z: m.at.z, yaw: m.at.yaw }, anger: null }; m.at.fear = 0.95; m.alarm = 0
      if (m.herd.pack && m.kind !== 'bear') flee(m.herd, x, z, 'shot')
      if (m.kind === 'boar' && far && Math.hypot(m.at.x - x, m.at.z - z) < BOAR.from && rng.chance(BOAR.turns[zone] ?? 0)) m.hit.anger = { t: 0, comes: false } },
    /** Another bullet into one that comes at him: it goes down where it is. Into the leg it only gets slower. */
    stop(m, zone) { const a = m.hit?.anger; if (!a) return false; if (zone === 'leg') { a.slow = 0.72; return false } m.hit.anger = null; m.hit.zone = zone; m.hit.far = 0; m.at.look = NaN; return true },
    alive: () => all.filter((m) => !m.hit),
    // ---- What wild() asks, between the last two steps ----
    alpha: 1,
    one(id, i, _time, out) { const m = list.find((h) => h.id === id).members[i], a = m.old, b = m.at, k = herds.alpha; out.x = a.x + (b.x - a.x) * k; out.z = a.z + (b.z - a.z) * k; out.yaw = a.yaw + (b.yaw - a.yaw) * k; out.speed = b.speed; out.way = a.way + (b.way - a.way) * k; out.act = b.act; out.since = b.since; out.fear = b.fear; out.look = b.look; out.side = b.side ?? 0; out.tall = (a.tall ?? 0) + ((b.tall ?? 0) - (a.tall ?? 0)) * k; out.grip = b.grip ?? null; out.pulled = b.pulled ?? 0; out.kick = b.kick ?? 9; out.brace = b.brace ?? 0; out.swat = b.swat ?? 9; out.swing = b.swing ?? 0; out.maul = b.maul ?? null; if (b.maul) b.maul.at = b.maul.t - (1 - k) / 60; out.gore = b.gore ?? 0; out.eaten = b.eaten ?? 0; out.peel = b.peel ?? 0; out.wounds = b.wounds ?? null; return out },
    about(id, i) { const m = list.find((h) => h.id === id).members[i]; return { herd: id, i, kind: m.kind, q: m.q, sex: m.kind === 'red' || GAITS[m.kind] ? 'male' : m.kind === 'hind' ? 'female' : 'young', seed: m.seed, giant: false } },
    near(x, z, r, out) { out.length = 0; for (const h of list) if (h.members.some((m) => Math.hypot(m.at.x - x, m.at.z - z) < r)) out.push(h.id); return out },
  }
  return herds
}
/** What stands in for the herds before there are any. wild() is made once and asks this, which passes it on. */
export function herdsOf() {
  const f = { now: null, get list() { return f.now?.list ?? [] }, one: (h, i, t, o) => f.now.one(h, i, t, o), about: (h, i) => f.now.about(h, i), near(x, z, r, o) { o.length = 0; return f.now ? f.now.near(x, z, r, o) : o }, step() {}, tell() {}, save: () => new Uint8Array(), load() {} }; return f
}
