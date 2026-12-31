import { clamp } from '@ploot/engine'
import { BED } from './camp.js'
import { KIND, SKIN } from './tune.js'

// Taking the hide of an animal instead of carrying all of it. He goes to the side where its legs are, kneels, cuts along the belly, pulls the hide off,
// rolls it and ties it to his pack. The body stays. A hide is light and there is room for three of them; it is worth less than the whole animal.
// Whoever walks away or takes the rifle up breaks it off, and goes on later where he stopped. Only what decides: how it looks is hunter.js and the engine.

/** How good a hide is: 2 one clean shot, 1 a hole where there should be none, 0 more than one shot or a torn leg. */
export const hideOf = (m) => (m.again || m.hit?.zone === 'leg' ? 0 : m.hit?.zone === 'body' ? 1 : 2)
/** Where the n-th hide lies in the camp, in front of the bed, and where he kneels to put it there. */
export function hideAt(n) { const i = n % SKIN.row, x = BED.x + 0.35 + i * SKIN.step, z = BED.z + 2.36 + 0.34 * Math.floor(n / SKIN.row); return { x, z, stand: { x, z: z + SKIN.puts }, yaw: Math.PI } }

/** on: a creator can switch it off. tell(what, animal, more): 'goes', 'cuts', 'hide' it is his, 'stops' he broke it off, 'room' there is none, 'hung' it lies in the camp. */
export function createSkinner({ run, man, land, points, tell, backOf, takes, on = true }) {
  const fits = (m) => !!m && on && !!KIND[m.kind]?.skin && !m.skinned && !m.home && !m.up && man.hides.length < SKIN.most && place(m) !== null, near = []
  /** Places in the world beside an animal: metres ahead of its middle, and out from it on its belly side. */
  const beside = (m) => { const s = m.at, cx = Math.sin(s.yaw), cz = Math.cos(s.yaw), side = -backOf(m); return { cx, cz, side, spot: (on, off) => ({ x: s.x + cx * on + cz * side * off, z: s.z + cz * on - cx * side * off }) } }
  /** Where he can kneel between its legs, metres ahead of its middle: no trunk there and none on the way in. null: nowhere. */
  function place(m) {
    if (m.kneel && m.kneel.x === m.at.x && m.kneel.z === m.at.z) return m.kneel.on; const { spot } = beside(m), out = KIND[m.kind].skin, free = (p) => !land.near(p.x, p.z, 0.52, near).length; let on = null
    for (const k of [0, -0.1, 0.1, -0.2]) { const at = (SKIN.on + k) * m.size; if (free(spot(at, out)) && free(spot(at, out + 0.45))) { on = at; break } } m.kneel = { x: m.at.x, z: m.at.z, on }; return on
  }
  const me = {
    /** The animal whose hide he could take now, or null. */
    may() { const b = man.beside; if (run.state !== 'hunt' || man.fall || man.load) return null; const m = b ? (b.job === 'take' && b.m.taken && !b.rises ? b.m : null) : run.near; return fits(m) ? m : null },
    /** Goes to its belly. */
    goes(m) {
      const s = m.at, { cx, cz, side, spot } = beside(m), out = KIND[m.kind].skin, on = place(m), goal = spot(on, out), way = [], mine = ((man.x - s.x) * cz - (man.z - s.z) * cx) * side, along = (man.x - s.x) * cx + (man.z - s.z) * cz
      // Around its head or its hind legs when he stands at its back, and in between the legs from outside.
      if (mine < 0.8) { const end = along > 0.2 ? 1.85 : -1.6; if (mine < 0.2 && Math.abs(along) < 1.4) way.push(spot(end, -0.7)); way.push(spot(end, 0.9)) } way.push(spot(on, out + 0.45), goal)
      man.beside = { m, job: 'skin', way, goal, yaw: Math.atan2(-cz * side, cx * side), t: 0, there: false, at: 0, clock: 0, from: m.skin ?? 0, aims: man.wish.aim }; tell('goes', m)
    },
    /** In the camp: puts down all that he has at his pack. */
    hangs() { const p = hideAt(run.home.filter((m) => m.skinned).length); man.beside = { m: man.hides[0], job: 'hang', way: [{ x: p.stand.x, z: p.stand.z + 0.5 }, { ...p.stand }], goal: p.stand, yaw: p.yaw, t: 0, there: false, at: 0, clock: 0, n: man.hides.length, put: 0, aims: man.wish.aim }; tell('goes', man.hides[0]) },
    /** Once a step while he is at it. */
    step(b) {
      const w = man.wish, goes = Math.hypot(w.x, w.y) > 0.5; b.free ||= !goes; b.aims &&= w.aim
      if (!b.rises && ((goes && b.free) || (w.aim && !b.aims))) return stops(b); if (!b.there) return
      if (!b.near) { b.near = true; if (Math.hypot(b.goal.x - man.x, b.goal.z - man.z) > 0.5) { if (b.m.kneel) b.m.kneel.on = null; stops(b, 'room'); return } }
      const s = b.t - b.at, c = (b.clock = s < SKIN.knife ? s : s + Math.max(0, (b.from ?? 0) - SKIN.knife)), m = b.m; if (s < 0) return
      if (b.job === 'hang') {
        if (b.put < b.n && c >= SKIN.hang * (b.put + 1)) { const p = hideAt(run.home.filter((q) => q.skinned).length), h = man.hides.shift(); b.put++; h.home = true; h.hung = p; run.home.push(h); tell('hung', h, points.hide(h), p) }
        if (c >= SKIN.hang * b.n + 0.25) b.rises = true
      } else {
        if (!m.taken) takes(m); if (c > SKIN.knife && !m.skin) tell('cuts', m); if (c > SKIN.knife) { m.skin = Math.max(m.skin ?? 0, Math.min(c, SKIN.frees)); m.at.peel = clamp((m.skin - SKIN.knife) / (SKIN.frees - SKIN.knife)) }
        if (c >= SKIN.rolled && !m.skinned) { m.skinned = true; man.hides.push(m); tell('hide', m, hideOf(m)) }
        if (c >= SKIN.stows) b.rises = true; if (c < SKIN.done) return
      }
      if (b.rises && man.knee <= 0) { man.beside = null; man.crouched = false }
    },
  }
  function stops(b, why = 'stops') { man.beside = null; man.crouched = false; tell(why, b.m) }
  return me
}
