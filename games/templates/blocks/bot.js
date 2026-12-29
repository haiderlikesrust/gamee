import { THREE } from '@ploot/engine'
import { createWalker } from './walk.js'

// The test player. It follows the same steps as the panel at the top left: goes to
// the place, digs, makes, puts down torches in the dark, and fights what comes near.

const HOSTILE = /trudger|springer|lampling|lurker|mossback|briar|kiln|chime/
const spot = new THREE.Vector3()
let mind

export function bot(ctx, g) {
  const b = ctx.bot, { hero, quest, bag, land } = g, { world } = land, p = hero.p, now = ctx.time.now
  if (mind?.g !== g) mind = { g, walk: createWalker(ctx, g), cell: null, search: 0, busy: 0, torch: 4, lay: 0, eat: 0, since: 0, foe: null, hurt: 0, bored: 0, room: null, tries: 0, chest: null, open: 0, side: 1, turn: 0, skip: new Set() }
  const m = mind, { walk } = m, pick = (test) => { const i = bag.slots.findIndex((s, n) => n < bag.bar.length && s && test(s.id)); if (i >= 0 && bag.selected !== i) bag.select(i); return i >= 0 }
  b.hold('fire', false); b.hold('sprint', false); b.move(0, 0)
  if (p.dead) return
  // Water: jump is held to swim up, as a player does.
  b.hold('jump', world.inLiquid(p.eye) || (world.inLiquid(p.position) && !p.grounded))

  // 1. The beast paws the ground or runs: out of its line. Its arms are about to come down: away from it. Until then there is time for a blow.
  const { beast } = g.nights
  if (beast && !beast.dead && beast.data.soon) {
    const d = beast.data, far = beast.distance(), x = (p.position.x - beast.position.x) / (far || 1), z = (p.position.z - beast.position.z) / (far || 1), run = d.windup > 0 || d.run > 0
    if (now > m.turn) m.side = -m.side
    if (run ? far < 16 : far < 6.4 && beast.body.strike < -0.3) {
      m.turn = now + 1.5; walk.forget()
      if (run) spot.set(p.position.x + z * m.side * 6, p.eye.y, p.position.z - x * m.side * 6); else spot.set(p.position.x + x * 6, p.eye.y, p.position.z + z * 6)
      b.aimAt(spot, 0.45); b.move(0, 1); b.hold('sprint', true); walk.hop(p)
      if (!run && beast.body.strike < -0.99 && far < 5) b.press('jump')
      return
    }
  }
  // Something bites: turn, step in, hit. Eat when it hurts.
  if (p.health < p.maxHealth * 0.45 && now > m.eat && pick((id) => bag.info(id).food > 0)) { b.press('build'); m.eat = now + 1.2; return }
  const foe = ctx.mobs.nearest(p.position, 10, (x) => HOSTILE.test(x.kind) && Math.abs(x.position.y - p.position.y) < 4 && (x.kind !== 'lurker' || x.data.awake || x.distance(p.position) < 5) && x.sees())
  if (foe && (foe !== m.foe || foe.health < m.hurt)) { if (foe !== m.foe || now > m.bored) m.bored = now + 6; m.foe = foe; m.hurt = foe.health; m.bored = Math.max(m.bored, now + 4) }
  // One that cannot be reached is left alone for a while.
  if (foe && now > m.eat && now < m.bored) {
    walk.tool('_sword') || walk.tool('_axe') || walk.tool('_pick')
    const off = b.aimAt(foe.center(spot), 0.35), far = foe.distance(p.position) - foe.radius
    if (far < 1.8) b.move(Math.sin(now * 2), far < 1.1 ? -0.7 : 0); else if (far < 6 || foe.kind !== 'lampling') b.goTo(foe.position)
    b.hold('fire', off < 0.5 && far < 3.4); walk.hop(p); walk.forget()
    return
  }
  if (now > m.bored + 5) m.foe = null
  if (quest.offer && now > m.busy) { b.press('make'); m.busy = now + 0.7; return }

  // A chest close by: bread for the last fight. After a while without luck it is left alone.
  if (!m.chest || g.opened.has(m.chest)) { m.chest = [...land.chests.keys()].find((key) => { const c = key.split(',').map(Number); return !g.opened.has(key) && !m.skip.has(key) && Math.abs(world.center(...c, spot).y - p.position.y) < 4 && Math.hypot(spot.x - p.position.x, spot.z - p.position.z) < 11 }) ?? null; m.open = now + 14 }
  if (m.chest) {
    const cell = m.chest.split(',').map(Number), h = world.aimed
    world.center(...cell, spot)
    if (now > m.open) { m.skip.add(m.chest); m.chest = null }
    else if (spot.distanceTo(p.eye) < 3.2) { b.aimAt(spot, 0.3); if (h?.name === 'chest' && now > m.busy) { b.press('interact'); m.busy = now + 0.6 } return }
    else if (walk.go(p, spot.clone(), 2)) return
    else { m.skip.add(m.chest); m.chest = null }
  }

  // The camp chest has enough meat to make a friend before leaving.
  if (!g.crew && !g.animals.tame && now < 18 && bag.count('meat')) {
    const wolf = ctx.mobs.list.find((q) => q.kind === 'wolf' && !q.dead)
    if (wolf && wolf.distance() < 18) {
      if (wolf.distance() > 2.6) { b.goTo(wolf.position); walk.hop(p); return }
      if (b.aimAt(wolf.center(spot), 0.4) < 0.25 && pick((id) => id === 'meat')) b.press('interact')
      return
    }
  }

  // 2. Dark: a torch on the floor two steps ahead. The one in the hand shines too, so it is decided once.
  const light = world.lightAt(p.eye)
  if (light.sky < 0.3 && light.block < 0.5 && now > m.torch && p.grounded) { m.lay = now + 1; m.torch = now + 4 }
  if (now < m.lay && pick((id) => id === 'torch')) {
    spot.set(p.position.x + Math.sin(p.yaw) * 1.9, p.position.y - 0.2, p.position.z + Math.cos(p.yaw) * 1.9)
    if (b.aimAt(spot, 0.3) < 0.09) { b.press('build'); m.lay = 0 }
    return
  }

  // On the way out of the forest, explore one hall. Give up if the ladder
  // was dug away or the route takes too long.
  const hall = land.halls[0]
  if (!g.crew && !m.visited && g.beacons.lit.has('forest') && !beast) {
    m.visitUntil ??= now + 44
    const near = Math.hypot(p.position.x - hall.entry.x, p.position.z - hall.entry.z)
    if (now > m.visitUntil || g.nights.guards.cleared & 1) m.visited = true
    else if (p.position.y < 12) {
      if (hall.at.distanceTo(p.position) > 4) { b.goTo(hall.at); return }
      m.visited = true
    } else if (near < 2) {
      b.hold('jump', false)
      b.aimAt(spot.copy(hall.entry).setY(p.eye.y - 5), 0.35)
      if (near > 0.32) b.goTo(hall.entry)
      return
    }
    else if (walk.go(p, hall.entry, 1.2)) return
    else m.visited = true
  }
  const goal = quest.goal
  if (!goal) return
  // 3. Digging something: the nearest block of its kind that can be reached.
  if (goal.id === 'wood' || goal.id === 'dig') {
    if (!m.cell || m.name !== goal.name || !world.solid(...m.cell) || now > m.search) { const at = look(m, land, p.position, goal), cell = at && world.cellAt(at); if (cell?.join() !== m.cell?.join()) { m.cell = cell; m.since = now } m.name = goal.name; m.search = now + 5 }
    if (m.cell) {
      // Behind an ore that is too hard, or no way there: another one.
      if (now - m.since > 14) { m.skip.add(m.cell.join()); m.cell = null; return }
      const h = world.aimed, own = h && h.x === m.cell[0] && h.y === m.cell[1] && h.z === m.cell[2], to = world.center(...m.cell, spot)
      if (to.distanceTo(p.eye) < 2.9 || own) { walk.dig(m.cell, p); return }
      if (!walk.go(p, to.clone(), 1.8)) { m.skip.add(m.cell.join()); m.cell = null }
      return
    }
  }
  // 4. Putting the workbench down, and lighting a beacon.
  if (goal.name === 'workbench' && bag.count('workbench')) {
    // No room for it in a narrow hole: dig some first.
    const [x, y, z] = world.cellAt(p.position), side = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([i, k]) => [x + i, y + 1, z + k]).filter((c) => world.solid(...c))
    if (side.length === 4) m.room = side.find((c) => !/_ore$|old_stone/.test(world.get(...c)))
    if (m.room) { if (walk.dig(m.room, p)) return; const low = [m.room[0], y, m.room[2]]; if (world.solid(...low) && walk.dig(low, p)) return; m.room = null }
    if (now > m.busy) { b.press('make'); m.busy = now + 0.8; if (++m.tries > 3) { m.tries = 0; m.room = side[0] ?? null } }
    return
  }
  if ((goal.id === 'light' || goal.id === 'call') && Math.hypot(goal.at.x - p.position.x, goal.at.z - p.position.z) < 4) { b.aimAt(goal.at, 0.3); if (now > m.busy) { b.press('interact'); m.busy = now + 0.7 } return }
  if (goal.id === 'beast' && beast && walk.go(p, beast.position, 4)) return
  if (goal.id === 'wait') return
  if (goal.at && walk.go(p, goal.at, goal.id === 'light' || goal.id === 'call' ? 3 : 1.5)) return
  // No way found: straight towards it.
  if (goal.at) b.aimAt(spot.set(goal.at.x, p.eye.y, goal.at.z), 0.1); else b.look(0.01, -p.pitch * 0.1)
  b.move(0, 1); walk.hop(p)
}
/** The place to dig: a trunk, an ore near by, or stone at eye height. */
function look(m, land, p, goal) {
  const not = (key) => m.skip.has(key)
  if (goal.id === 'wood') return land.tree(p, not)
  if (goal.at && land.world.get(...land.world.cellAt(goal.at)) === goal.name && !not(land.world.cellAt(goal.at).join())) return goal.at
  return /_ore$/.test(goal.name) ? land.ore(goal.name, p, not) : land.inMine(p) ? land.find(goal.name, p, 9, 3, 1, not) : null
}
