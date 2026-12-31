import { clamp } from '@ploot/engine'
import { CAMP, placeOf, SOLID } from './camp.js'
import { KIND, LAND, LEVEL, liftOf, RESTS, THROWS } from './tune.js'
import { blow } from './senses.js'
import { createHerds } from './herds.js'
import { createShots } from './shot.js'
import { createPoints } from './points.js'
import { createSkinner } from './skin.js'
import { Walker } from './walk.js'
import { createWolves, lairOf } from './wolves.js'
import { createBear, denOf } from './bear.js'

/** Thick places in the wood, where wild boars are: none near his way in, none on top of a herd. */
function thickets(land, places, where) { const out = []; for (let x = -88; x <= 88; x += 8) for (let z = -88; z <= 88; z += 8) if (Math.hypot(x, z) < 88 && places.isFree(x, z) && land.floor(x, z) === 'thicket' && Math.hypot(x - LAND.start.x, z - LAND.start.z) > 45 && where.every((p) => !p || Math.hypot(p.x - x, p.z - z) > 26)) out.push({ x, z }); return out }
// One hunt: five minutes, three tags, a handful of cartridges. It moves everything that decides something and tells the rest what has
// happened through on(). Nothing in here knows a picture or a sound.

/** Metres at which he can go to an animal, and seconds he stays beside it. */
const REACH = 3.2, STAY = 2.9
const FIRST = [[0, 20], [36, 30], [-33, 15]].map(([x, z]) => ({ x, z })), REST = [[80, 19], [22, 86], [-84, 6], [-83, -41], [-12, 54], [-66, 64], [80, 54], [58, -64], [48, 60]].map(([x, z]) => ({ x, z }))
/** Where the two rides end that he sees along from the low rise beside his way in: a stag there is 90 m away and free to see. */
const VIEW = [[80, 19], [-83, -41]].map(([x, z]) => ({ x, z }))

export function createRun(ctx, { land, places, level, minutes, tags, rounds, shy, groups, attacks = true, skinning = true }) {
  const heard = {}, tell = (what, ...a) => { for (const f of heard[what] ?? []) f(...a) }, { rng } = ctx, base = rng.range(-Math.PI, Math.PI), air = blow({}, base, 0)
  // One herd within the first minute's walk, one at the end of a ride, the others further away.
  const first = rng.pick(FIRST), view = rng.pick(VIEW), others = rng.shuffle ? rng.shuffle([...REST]) : [...REST].sort(() => rng.next() - 0.5), apart = (p, q, d) => Math.hypot(p.x - q.x, p.z - q.z) > d, where = [first, view, ...others.filter((p) => apart(p, first, 40) && apart(p, view, 40) && apart(p, LAND.start, 62))]
  where.length = Math.min(where.length, groups.length); /* The others are where they are without a bear. */ groups.forEach((g, i) => { if (g[0] === 'bear') where[i] = null }); groups.forEach((g, i) => { if (g[0] !== 'boar') return; where[i] = null; const all = thickets(land, places, where); where[i] = all.length ? rng.pick(all) : rng.pick(REST) })
  // A fox may be anywhere, only not where he comes in.
  groups.forEach((g, i) => { if (g[0] === 'fox') { where[i] = null; const free = places.spots.filter((p) => Math.hypot(p.x - LAND.start.x, p.z - LAND.start.z) > 48 && where.every((q) => !q || Math.hypot(q.x - p.x, q.z - p.z) > 24)); const p = free.length ? rng.pick(free) : rng.pick(REST); where[i] = { x: p.x, z: p.z } } })
  groups.forEach((g, i) => { if (g[0] === 'wolf') { where[i] = null; where[i] = lairOf({ land, places, rng, start: LAND.start, where }) } })
  groups.forEach((g, i) => { if (g[0] === 'bear') { where[i] = null; where[i] = denOf({ land, places, rng, where }) } })
  const herds = createHerds({ land, places, rng, shy: LEVEL.shy[level] * shy, groups, where, say: (what, m, why) => (what === 'lies' ? lies(m) : what === 'rams' ? rams(m, why) : tell(what, m, why)) })
  const den = herds.list.find((h) => h.kind === 'wolf'), wolves = den ? createWolves({ land, places, rng, herds, herd: den, attacks, safe: () => run.camp(), remains: () => run.taken.filter((m) => m.skinned), say: (what, m, more) => (what === 'rams' ? rams(m, more) : tell(what, m, more)) }) : null
  for (const h of herds.list) if (h.kind === 'bear') createBear({ land, places, rng, herds, herd: h, attacks, safe: () => run.camp(), say: (what, m, more) => (what === 'rams' ? rams(m, more) : tell(what, m, more)) })
  const man = new Walker(ctx, { land, ...LAND.start, sway: LEVEL.sway[level] }), points = createPoints(ctx, { level })
  const run = { air, herds, wolves, man, points, level, tags, rounds, all: rounds, time: 0, long: minutes * 60, state: 'hunt', chain: 0, best: 0, taken: [], /** What lies in the camp. */ home: [], /** Seconds he rests after the last tag. */ rests: 0, near: null, noticed: 0, on(what, f) { (heard[what] ??= []).push(f); return run } }
  const shots = createShots({
    land, herds,
    hit(m, zone, far, at, dir, from) { const alarm = run.calmAt, mad = m.rage; if (m.hit?.anger) { m.again = true; if (herds.stop(m, zone)) { points.stopped(m); run.chain++; tell('stopped', m, far, at, dir) } else tell('grazed', m, far, at, dir); return } if (m.hit) { tell('miss', 'ground', at, dir); return } if (run.tags - run.pending <= 0) { herds.flee(m.herd, from.x, from.z, 'shot', m); return } herds.strike(m, zone, from.x, from.z); const w = points.hit(m, far, alarm, run.chain); run.chain++; run.best = Math.max(run.best, far); tell('hit', m, zone, far, at, dir, w); if (mad) { points.stopped(m); tell('halts', m) } else if (m.kind === 'wolf') wolves?.angers() },
    miss(what, at, dir) { run.chain = 0; tell('miss', what, at, dir); if (den?.members.some((m) => !m.hit && passes(m.at, at))) wolves.angers() },
  })
  /** Whether the bullet that ended there went by near this place. */
  function passes(p, at) { const dx = at.x - man.x, dz = at.z - man.z, l = dx * dx + dz * dz || 1, k = clamp(((p.x - man.x) * dx + (p.z - man.z) * dz) / l); return Math.hypot(man.x + dx * k - p.x, man.z + dz * k - p.z) < 2.5 }
  /** Struck animals that have not been counted yet. */
  Object.defineProperty(run, 'pending', { get: () => herds.all.filter((m) => m.hit && !m.counted).length })
  function lies(m) { m.counted = true; run.tags--; const got = points.lies(m); tell('lies', m, got) }
  /** A boar or a wolf has caught him: he goes down, and what he carried lies beside him. It costs him time and nothing else. */
  function rams(m, side) {
    const b = man.beside, c = man.load; man.beside = null; if (c) { man.load = null; c.up = false; c.at.x = man.x; c.at.z = man.z; c.at.yaw = man.face + (man.hand * Math.PI) / 2; Object.assign(c.old, c.at) } else if (b?.m.up) b.m.up = false
    const how = THROWS[m.kind]; man.knock(m.at.yaw + side * (how?.by ?? 0.6), { side, ...how }); run.chain = 0; tell('rams', m, side)
  }
  run.shots = shots
  /** Pulls the trigger. */
  run.fire = () => {
    if (run.state !== 'hunt') return
    if (!run.rounds && man.scoped && man.wait <= 0) { man.wait = 0.4; tell('empty'); return }
    if (!man.shoots()) return
    run.rounds--; const l = man.line(man.t); run.calmAt = Math.max(0, ...herds.list.filter((h) => Math.hypot(h.x - man.x, h.z - man.z) < 170).map((h) => (h.runs > 0 ? 1 : h.alarm))); run.calmAt = aimed(l) ?? run.calmAt; shots.fire(man.eye, l.dir); man.struck(rng.range(-0.3, 0.3)); run.bang = 0.35; run.noise = { x: man.x, z: man.z }; tell('shot')
  }
  /** How alarmed the herd is that he aims at. */
  function aimed(l) { let best = null, off = 0.08; for (const m of herds.all) { if (m.hit) continue; const a = Math.abs(Math.atan2(m.at.x - man.x, m.at.z - man.z) - l.yaw), d = Math.min(a % (Math.PI * 2), Math.PI * 2 - (a % (Math.PI * 2))); if (d < off) { off = d; best = m } } return best && (best.herd.runs > 0 ? 1 : best.alarm) }
  /** Whether he stands in the camp. */
  run.camp = () => Math.hypot(man.x - CAMP.x, man.z - CAMP.z) < CAMP.reach
  /** What E does now: 'take' goes to it, 'lift' takes it up, 'lay' puts it down, 'home' lays it on the bed in the camp, 'skin' goes on with a hide that is half off, 'hang' puts the hides down in the camp, or ''. */
  run.can = () => { const b = man.beside; if (run.state !== 'hunt' || man.fall) return ''; if (b) return b.job === 'take' && b.m.taken && !b.m.home && !b.rises && !KIND[b.m.kind]?.heavy ? 'lift' : ''; if (man.load) return run.camp() ? 'home' : 'lay'; return run.near ? (run.near.skin ? 'skin' : run.near.taken ? 'lift' : 'take') : man.hides.length && run.camp() ? 'hang' : '' }
  const skinner = createSkinner({ run, man, land, points, tell, backOf: (m) => backOf(m), takes: (m) => takes(m), on: skinning })
  /** The animal whose hide he could take instead of all of it: E held down. */ run.may = skinner.may
  function takes(m) { m.taken = true; run.taken.push(m); /* A bear stays where it is. */ if (KIND[m.kind]?.heavy) m.home = true; tell('taken', m, points.taken(m)) }
  /** Side of the animal at which its back is: 1 its left. It lies on the side away from the shot, or as he has laid it. */
  const backOf = (m) => (m.back ??= m.at.side || 1)
  function lay() {
    const m = man.load, L = liftOf(m); if (run.camp()) { const p = placeOf(run.home.filter((q) => !q.skinned).length); p.stand.x = p.x + L.ahead; man.beside = { m, job: 'lay', home: p, way: [...(man.x < p.stand.x + 0.4 && Math.abs(man.z - p.z) < 1.6 ? [{ x: p.stand.x + 0.9, z: man.z }] : []), { ...p.stand }], yaw: p.yaw, t: 0, there: false, at: 0 }; tell('goes', m); return }
    // Where it has room: straight ahead of him, or turned a little until no trunk is in it.
    const free = (a) => { for (const k of [-1.15, -0.4, 0.4, 0.9]) if (land.near(man.x + Math.sin(a) * L.ahead + Math.cos(a) * k * man.hand, man.z + Math.cos(a) * L.ahead - Math.sin(a) * k * man.hand, 0.5).length) return false; return true }
    let yaw = man.face; for (let i = 1; i < 13 && !free(yaw); i++) yaw = man.face + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.5; const ahead = man.v * 0.3
    man.beside = { m, job: 'lay', way: [{ x: man.x + Math.sin(man.way) * ahead, z: man.z + Math.cos(man.way) * ahead }], yaw, t: 0, there: false, at: 0 }; tell('goes', m)
  }
  /** Goes to the animal that lies near him, lifts it, lays it down: whatever can() says. hide: only its hide, when may() gives it. */
  run.use = (hide = false) => {
    const can = run.can(), it = hide || can === 'skin' ? skinner.may() : null; if (it) { run.rests = 0; return skinner.goes(it) } if (!can || can === 'skin') return; run.rests = 0; if (can === 'hang') return skinner.hangs(); if (man.load) return lay()
    if (man.beside) { const b = man.beside; b.job = 'lift'; b.at = b.t; man.hand = b.hand; tell('lifts', b.m); return }
    const m = run.near
    // He kneels at its back, away from hoofs and antlers.
    const s = m.at, cx = Math.sin(s.yaw), cz = Math.cos(s.yaw), side = backOf(m), spot = (on, out) => ({ x: s.x + cx * on + cz * side * out, z: s.z + cz * on - cx * side * out }), small = !!KIND[m.kind]?.hand, goal = small ? spot(can === 'lift' ? -0.1 : 0, liftOf(m).ahead) : spot(can === 'lift' ? 0 : 0.35, can === 'lift' ? 0.95 : 1.02), way = []
    // When he stands on the other side he goes around it, behind the hind legs or past the head, whichever is nearer.
    const mine = ((man.x - s.x) * cz - (man.z - s.z) * cx) * side, along = (man.x - s.x) * cx + (man.z - s.z) * cz; if (mine < 0.8) { const end = along > 0.3 ? 1.75 : -1.6; if (mine < -0.2 && Math.abs(along) < 1.4) way.push(spot(end, -0.95)); way.push(spot(end, 0.75)) } way.push(goal)
    // Kneeling at its back he has its head on his left or on his right, and so it comes to hang on that side.
    const hand = side; man.beside = { m, job: can, way, yaw: Math.atan2(-cz * side, cx * side), t: 0, there: false, at: 0, hand }; if (can === 'lift') man.hand = hand; tell('goes', m)
  }
  /** Lifting and laying down, step by step. */
  function carries(b) {
    const s = b.t - b.at, m = b.m, LIFT = liftOf(m)
    if (b.job === 'lift') { if (s >= LIFT.on && man.load !== m) { man.load = m; m.up = true; tell('up', m) } if (s >= LIFT.rise) b.rises = true; if (s >= LIFT.up && man.knee <= 0) { man.beside = null; man.crouched = false } return }
    if (s >= LIFT.lies && man.load) {
      const a = b.yaw, at = m.at; man.load = null; m.up = false; at.x = man.x + Math.sin(a) * LIFT.ahead; at.z = man.z + Math.cos(a) * LIFT.ahead; if (b.home) { at.x = b.home.x; at.z = b.home.z } at.yaw = a + (man.hand * Math.PI) / 2; Object.assign(m.old, at)
      // Its back is towards him.
      m.back = (man.x - at.x) * Math.cos(at.yaw) - (man.z - at.z) * Math.sin(at.yaw) > 0 ? 1 : -1; at.side = m.back; tell('down', m, b.home); if (b.home) { m.home = true; run.home.push(m); tell('home', m, points.home(m)) }
    }
    if (s >= LIFT.done) b.rises = true; if (b.rises && man.knee <= 0) { man.beside = null; man.crouched = false }
  }
  run.step = (dt) => {
    if (run.state === 'over') return
    if (run.state === 'hunt') { run.time += dt; blow(air, base, run.time) }
    // He does not walk through them, neither standing nor lying.
    const at = man.blocks; at.length = 0; for (const o of SOLID) if (Math.abs(o.x - man.x) + Math.abs(o.z - man.z) < 5) at.push(o)
    for (const m of herds.all) { const s = m.at; if (m.up || m.at.maul || m.hit?.anger?.comes || m.rage?.comes || (wolves?.state === 'angry' && m.at.speed > 5) || Math.abs(s.x - man.x) + Math.abs(s.z - man.z) > 6) continue; const cx = Math.sin(s.yaw), cz = Math.cos(s.yaw), small = !!KIND[m.kind]?.hand, long = small ? 0.25 : m.kind === 'boar' ? 0.5 : m.kind === 'bear' ? 0.6 : 0.75; for (const k of [-long, 0, long]) at.push({ x: s.x + cx * k, z: s.z + cz * k, r: small ? 0.4 : m.kind === 'bear' ? 0.62 : 0.55 }) }
    herds.step(dt, man, air); shots.step(dt); if (run.bang > 0 && (run.bang -= dt) <= 0) herds.shot(run.noise.x, run.noise.z)
    let near = null, far = REACH; if (!man.load) for (const m of herds.all) if (m.hit?.lies && !m.wolves && !m.home && !m.skinned && m.at.since > 2) { const d = Math.hypot(m.at.x - man.x, m.at.z - man.z); if (d < far) { far = d; near = m } } run.near = near
    const b = man.beside; if (b?.job === 'skin' || b?.job === 'hang') skinner.step(b); else if (b?.there && b.job !== 'take') carries(b); else if (b?.there) { if (!b.m.taken && b.t - b.at > 1.3) takes(b.m); if (b.t - b.at > STAY) { man.beside = null; man.crouched = false } }
    // What he carries goes with him.
    if (man.load) { const s = man.load.at; s.x = man.x; s.z = man.z; s.yaw = man.face + (man.hand * Math.PI) / 2 }
    if (run.state === 'hunt') {
      const lying = herds.all.some((m) => m.hit?.lies && !m.wolves && !m.taken), open = run.pending > 0 || shots.flying.length > 0
      // With all tags used the hunt goes on as long as something can still be carried. It ends when he stands still for a while.
      const out = run.taken.some((m) => !m.home); run.rests = out && !man.beside && !man.load && man.v < 0.15 && (run.tags <= 0 || run.rounds <= 0) ? run.rests + dt : 0
      if (run.time >= run.long && !man.beside) { for (const m of herds.all) if (m.hit && !m.counted) lies(m); end(run.taken.length ? 'The light is gone' : 'The light is gone') }
      else if (!open && !man.beside && !man.load && !lying && (run.tags <= 0 || run.rounds <= 0) && (!out || run.rests >= RESTS)) end(run.tags <= 0 ? 'All tags filled' : 'Out of cartridges')
    }
  }
  /** The hunt he is on, for whoever only knows the player. */ man.hunt = run
  run.left = () => clamp(run.long - run.time, 0, 1e4)
  function end(why) { if (run.state !== 'hunt') return; run.state = 'done'; tell('over', why) }
  return run
}
