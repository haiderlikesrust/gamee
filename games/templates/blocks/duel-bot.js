import { THREE } from '@ploot/engine'
import { createWalker } from './walk.js'

// The test player in a match against each other: a shell around its heart, then the way to the nearest other heart, with
// the same keys as a person. Whoever stands near is fought first.

const AROUND = [[1, 0], [-1, 0], [0, 1], [0, -1]], spot = new THREE.Vector3()
let mind

export function duelBot(ctx, arena, duel) {
  const b = ctx.bot, { hero, bag } = duel, { world } = arena, p = hero.p, { now } = ctx.time
  if (mind?.duel !== duel) mind = { duel, walk: createWalker(ctx, { bag, land: { world, inCave: () => false } }), busy: 0, eat: 0, late: 2 + (ctx.room.me.n % 3) * 4 }
  const m = mind, { walk } = m, pick = (test) => { const i = bag.slots.findIndex((s, n) => n < bag.bar.length && s && test(s.id)); if (i >= 0 && bag.selected !== i) bag.select(i); return i >= 0 }
  b.hold('fire', false); b.hold('sprint', false); b.move(0, 0)
  if (p.dead || ctx.room.me.out) return
  b.hold('jump', world.inLiquid(p.position) && !p.grounded)
  if (p.health < p.maxHealth * 0.5 && now > m.eat && pick((id) => bag.info(id).food > 0)) { b.press('build'); m.eat = now + 1.2; return }
  const foe = ctx.mobs.nearest(p.position, 8, (x) => x.seat && !x.dead && ctx.physics.sees(p.eye, x.center(spot)))
  if (foe && now > m.eat) {
    walk.tool('_sword'); const off = b.aimAt(foe.center(spot), 0.35), far = foe.distance(p.position)
    if (far < 2) b.move(Math.sin(now * 2), far < 1.3 ? -0.7 : 0); else b.goTo(foe.position)
    b.hold('fire', off < 0.5 && far < 3.2); walk.hop(p); walk.forget()
    return
  }
  const { own } = duel, go = (at, near) => { if (!walk.go(p, at, near)) { b.aimAt(spot.set(at.x, p.eye.y, at.z), 0.1); b.move(0, 1); walk.hop(p) } }
  if (duel.phase === 'dark') { if (p.position.distanceTo(arena.middle) > 6) go(arena.middle, 4); return }
  if (own.left > 0 && now < duel.times.open + m.late) {
    if (duel.offerOf() && now > m.busy) { b.press('make'); m.busy = now + 0.8; return }
    const [x, y, z] = own.plot.cell, open = AROUND.find(([i, k]) => !world.solid(x + i, y, z + k))
    if (p.position.distanceTo(own.plot.at) > 3.4) { go(own.plot.at, 2.6); return }
    // The floor beside the heart is aimed at, and the block stands on it.
    if (open && now > m.busy && pick((id) => id === 'cobble' || id === 'plank')) { world.center(x + open[0], y - 1, z + open[1], spot); spot.y += 0.5; if (b.aimAt(spot, 0.3) < 0.08) { b.press('build'); m.busy = now + 0.7; if (world.aimed && (world.aimed.x !== x + open[0] || world.aimed.z !== z + open[1])) b.move(Math.sin(now * 3), 0) } } else if (open) b.move(0.5, 0)
    return
  }
  const h = duel.hearts.filter((q) => q !== own && q.left > 0).sort((a, c) => a.plot.at.distanceTo(p.position) - c.plot.at.distanceTo(p.position))[0]
  if (!h) { const s = ctx.room.seats.find((q) => q.side !== own.side && !q.out && !q.gone && q.player); go(s?.player.position ?? arena.middle, 2); return }
  if (h.plot.at.distanceTo(p.eye) < 3.6) {
    const cell = h.plot.cell, seen = world.aimed
    // What is in front of the heart goes first.
    if (seen && !seen.name.startsWith('heart') && seen.distance < h.plot.at.distanceTo(p.eye)) { walk.dig([seen.x, seen.y, seen.z], p); return }
    walk.tool('_pick'); b.aimAt(world.center(...cell, spot), 0.35); b.hold('fire', true); if (h.plot.at.distanceTo(p.eye) > 3) b.move(0, 0.5)
    return
  }
  go(h.plot.at, 2.4)
}
