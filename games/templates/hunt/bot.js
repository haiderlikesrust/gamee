import { angleDelta, clamp } from '@ploot/engine'
import { CAMP } from './camp.js'
import { sees } from './places.js'
import { WALK } from './tune.js'

// A hunter who plays by the rules of the game: he walks towards a stag, goes slowly and low when he comes near, aims with the unrest of his own
// hands and shoots when the sight is on it. What he has taken he carries to the camp when there is time for it. For our tests and the clip.
// skill 0 to 1.

const camp = { at: CAMP, herd: { runs: 0 }, hit: true }
/** skins: 'some' takes hides as long as he has tags and carries the last one whole, 'all' only hides, '' none. */
export function createBot({ land, places, skill = 0.8, carries = true, skins = '' }) {
  let goal = null, way = null, leg = 0, plan = 0, t = 0, on = 0
  const out = { x: 0, y: 0, run: false, aim: false, hold: false, crouch: false, fire: false, use: false, skin: false, yaw: 0, pitch: 0 }
  return (run, dt) => {
    t += dt; const { man, herds } = run; Object.assign(out, { x: 0, y: 0, run: false, aim: false, hold: false, fire: false, use: false, skin: false, yaw: 0, pitch: -man.pitch * dt * 3 }); const tap = Math.floor(t * 2) !== Math.floor((t - dt) * 2), can = run.can(), long = Math.hypot(man.x - CAMP.x, man.z - CAMP.z) / WALK.load
    // Hides: E held down at the animal, and to the camp with them when there is nothing left to shoot or little time.
    if (skins && !man.load && run.may() && (skins === 'all' || run.tags > 0 || run.left() < long * 1.3 + 14)) { out.skin = true; return out }
    if (man.hides.length && !man.load && !man.beside && !run.near && (run.tags <= 0 || run.left() < (Math.hypot(man.x - CAMP.x, man.z - CAMP.z) / WALK.walk) * 1.35 + 9 + man.hides.length)) { if (can === 'hang') { out.use = tap; return out } return go(run, camp, dt, true) }
    if (can === 'lift' && carries && run.left() > long * 1.3 + 14) { out.use = tap; return out } if (man.beside) return out
    // A wolf or a boar has turned on him: another shot while there is time for it, then out of its line. With an animal on his shoulders he only steps aside.
    const wolf = herds.all.find((m) => m.rage), mad = wolf ?? herds.all.find((m) => m.hit?.anger?.told); if (man.load && !(wolf?.rage.comes && !man.fall && Math.hypot(man.x - wolf.at.x, man.z - wolf.at.z) < 10)) { if (can === 'home') { out.use = tap; return out } return go(run, camp, dt, true) }
    if (mad && !man.fall) { const s = mad.at, dx = man.x - s.x, dz = man.z - s.z, d = Math.hypot(dx, dz); goal = mad; if ((mad.rage ?? mad.hit.anger).comes && d < (skill > 0.85 && on > 0 ? 6 : 9)) { on = 0; const off = Math.cos(s.yaw) * dx - Math.sin(s.yaw) * dz; out.crouch = false; out.x = off * Math.cos(s.yaw - man.yaw) > 0 ? -1 : 1; out.run = true; return out } out.crouch = false; return aims(run, mad, dt) }
    const lying = herds.all.find((m) => m.hit && !m.wolves && !m.taken), far = (m) => Math.hypot(m.at.x - man.x, m.at.z - man.z)
    if (lying) goal = lying; else if (!goal || goal.hit || (plan -= dt) <= 0) { plan = 6; const cost = (m) => far(m) + (m.herd.runs > 0 ? 60 : 0) + (m.kind === 'hind' ? 12 : 0); goal = herds.alive().filter((m) => m.kind !== 'calf' && m.kind !== 'wolf').sort((a, b) => cost(a) - cost(b))[0] ?? null; way = null } if (!goal) return out
    const d = far(goal), runs = goal.herd.runs > 0 && !goal.hit
    if (lying && run.near === lying) { out.crouch = false; out.use = Math.floor(t * 2) !== Math.floor((t - dt) * 2); return out }
    // Near enough, and free to see: down, aim, wait for the sight.
    const near = 34 + 26 * (1 - skill), open = !lying && d < near + 18 && !runs && sees(land, man.x, 1.2, man.z, goal.at.x, 1, goal.at.z)
    if (open && (d < near || goal.alarm > 0.45 || out.stay)) {
      out.stay = true; out.crouch = true; return aims(run, goal, dt)
    }
    return go(run, goal, dt, !!lying)
  }
  /** The sight onto the place behind its shoulder, and the shot when it is there. */
  function aims(run, goal, dt) {
      const { man } = run, bear = goal.kind === 'bear', tall = bear ? goal.at.tall : 0, boar = goal.kind === 'boar', fox = goal.kind === 'fox', wolf = goal.kind === 'wolf', d = Math.hypot(goal.at.x - man.x, goal.at.z - man.z); out.aim = true; const s = goal.at, k = bear ? 0.3 - 0.54 * tall : fox ? 0.09 : boar ? 0.17 : wolf ? 0.24 : 0.4, tx = s.x + Math.sin(s.yaw) * k, tz = s.z + Math.cos(s.yaw) * k, ty = land.height(tx, tz) + (bear ? 0.56 + 0.86 * tall : fox ? 0.3 : boar ? 0.46 : wolf ? 0.55 : 0.9), e = man.eye, l = man.line(man.t), yaw = angleDelta(l.yaw, Math.atan2(tx - e.x, tz - e.z)), pitch = Math.atan2(ty - e.y, Math.hypot(tx - e.x, tz - e.z)) - l.pitch, q = clamp(dt * (3 + 5 * skill))
      out.yaw = yaw * q; out.pitch = pitch * q; out.hold = man.scoped && Math.hypot(yaw, pitch) < 0.012; on = man.scoped && Math.hypot(yaw, pitch) * d < 0.05 + 0.1 * (1 - skill) ? on + dt : 0; out.fire = on > 0.25; return out
  }
  /** On his way. known: it cannot flee. */
  function go(run, goal, dt, known) {
    const { man } = run, d = Math.hypot(goal.at.x - man.x, goal.at.z - man.z), runs = goal.herd.runs > 0 && !goal.hit; out.stay = false
    if (!way || Math.hypot(way.x - goal.at.x, way.z - goal.at.z) > clamp(d * 0.3, 0.6, 5)) { way = { list: places.way(man.x, man.z, goal.at.x, goal.at.z), x: goal.at.x, z: goal.at.z }; leg = 0 }
    // On to the next corner when he is there, or when nothing stands between him and the next one: beside a trunk he never gets quite to a corner.
    while (leg < way.list.length - 1) { const [cx, cz] = way.list[leg], c = Math.hypot(cx - man.x, cz - man.z); if (c < 0.9 || (c < 4 && places.clear(man.x, man.z, ...way.list[leg + 1]))) leg++; else break }
    // No deer walks through the camp, so their ways end before it: the last steps he goes straight.
    const p = goal === camp && d < 13 ? [CAMP.x, CAMP.z] : way.list[leg], off = angleDelta(man.yaw, Math.atan2(p[0] - man.x, p[1] - man.z)); out.yaw = off * clamp(dt * 5); out.y = Math.cos(off) > 0 ? 1 : 0.2; out.crouch = !known && !runs && d < 62; out.run = known ? d > 8 : d > 95 || (runs && d > 60)
    // While the head is up he does not move.
    if (!known && d < 75 && goal.alarm > 0.3 && goal.alarm < 0.95) out.y = 0
    return out
  }
}
