import { THREE } from '@ploot/engine'
import { NEEDS, tierOf } from './make.js'

// How the test player gets around: along a way that may lead through rock. It digs
// what stands in the way, jumps up steps, and plans again when it does not get on.

const spot = new THREE.Vector3()

export function createWalker(ctx, g) {
  const b = ctx.bot, { bag, land } = g, { world } = land, goal = new THREE.Vector3(1e9, 0, 0), last = new THREE.Vector3()
  let path = null, step = 0, plan = 0, look = 0, tier = 0, dead = 0, exit = null, until = 0
  const cost = (name) => (name === 'old_stone' || /^heart|_cold$|_fire$|^core$|workbench|furnace|chest/.test(name) || (NEEDS[name] ?? 0) > tier ? Infinity : /leaves$|dirt$|grass$|sand$|gravel$/.test(name) ? 2.5 : tier ? 4 : 14)
  const tool = (kind) => { let at = -1, best = -1; for (let i = 0; i < bag.bar.length; i++) { const id = bag.slots[i]?.id ?? ''; if (id.endsWith(kind) && tierOf(id) >= best) { best = tierOf(id); at = i } } if (at >= 0 && bag.selected !== at) bag.select(at); return at >= 0 }

  /** In the rock or in a pit. */
  const deep = (p) => { if (land.inCave(p.eye)) return true; let high = 0; for (let i = 0; i < 4; i++) if (world.top(p.position.x + Math.sin(i * 1.57) * 3, p.position.z + Math.cos(i * 1.57) * 3, spot).y > p.position.y + 1.5) high++; return high > 2 }
  /** The way out of the rock: a stair to dry ground near by, the lowest first. It is kept until the player stands there. */
  function out(p) {
    if (exit) { const way = world.route(p, exit, 1.5, cost); if (way) return way }
    const list = []
    for (let i = 0; i < 16; i++) { const r = i < 8 ? 10 : 18, t = world.top(p.x + Math.sin(i * 0.785) * r, p.z + Math.cos(i * 0.785) * r, new THREE.Vector3()); if (t.y > p.y + 2 && !world.inLiquid({ x: t.x, y: t.y + 0.5, z: t.z })) list.push(t) }
    list.sort((a, b) => a.y - b.y)
    for (const t of list.slice(0, 4)) { const way = world.route(p, t, 1.5, cost); if (way) { exit = t; until = ctx.time.now + 30; return way } }
    return null
  }

  const walker = {
    get path() { return path }, get step() { return step },
    /** Takes a tool of a kind in the hand, the best pick first. */
    tool,
    forget() { path = null },
    /** Digs one cell. True while it is still there and in reach. */
    dig(cell, p) {
      world.center(cell[0], cell[1], cell[2], spot)
      if (!world.solid(...cell) || spot.distanceTo(p.eye) > 4.8) return false
      const name = world.get(...cell)
      tool(name.endsWith('wood') || name.endsWith('plank') ? '_axe' : '_pick') || tool('_pick')
      // Straight above: a little to the front, else the view would spin.
      if (Math.hypot(spot.x - p.eye.x, spot.z - p.eye.z) < 0.5) spot.set(p.eye.x + Math.sin(p.yaw) * 0.16, spot.y, p.eye.z + Math.cos(p.yaw) * 0.16)
      const off = b.aimAt(spot, 0.32), h = world.aimed
      b.hold('fire', off < 0.14 || (!!h && h.x === cell[0] && h.y === cell[1] && h.z === cell[2])); if (Math.abs(spot.y - p.eye.y) < 0.9) b.move(0, 0)
      return true
    },
    /** Goes to a place until it is as near as that. Returns false when there is no way. */
    go(p, to, near) {
      const now = ctx.time.now
      if (now < dead && goal.distanceTo(to) < 1.2) return false
      if (goal.distanceTo(to) > 1.2 || now > plan || !path) {
        goal.copy(to); plan = now + 8; step = 0; tier = 0; dead = 0
        for (const s of bag.slots) if (s) tier = Math.max(tier, tierOf(s.id))
        const wide = Math.hypot(to.x - p.position.x, to.z - p.position.z) > 26
        if (exit && (!wide || now > until || p.position.distanceTo(exit) < 2)) exit = null
        path = world.route(p.position, to, near) ?? (wide && (exit || deep(p)) ? out(p.position) : null) ?? world.route(p.position, to, near, cost)
        if (!path) dead = now + 3
      }
      if (now > look) { if (last.distanceTo(p.position) < 0.5 && !ctx.input.down('fire')) path = null; last.copy(p.position); look = now + 1.6 }
      if (!path) return false
      while (step < path.length - 1 && Math.hypot(path[step].x - p.position.x, path[step].z - p.position.z) < 0.42 && Math.abs(path[step].y - p.position.y) < 1.2) step++
      if (step === path.length - 1 && Math.hypot(path[step].x - p.position.x, path[step].z - p.position.z) < 0.42) path = null
      if (!path) return true
      const next = path[step], [x, y, z] = world.cellAt(next), [px, py, pz] = world.cellAt(spot.set(p.position.x, p.position.y + 0.1, p.position.z))
      if (Math.hypot(next.x - p.position.x, next.z - p.position.z) > 3) { path = null; return true }
      // Room first: over the own head for a step up, then head and feet in front.
      if (y > py && world.solid(px, py + 2, pz) && walker.dig([px, py + 2, pz], p)) return true
      for (let j = Math.max(y, py) + 1; j >= y; j--) if (world.solid(x, j, z) && !(x === px && z === pz) && walker.dig([x, j, z], p)) return true
      const far = path[Math.min(step + 3, path.length - 1)]
      b.aimAt(spot.set(far.x, far.y + 1.3, far.z), 0.14); b.goTo(next); b.hold('sprint', path.length - step > 8)
      if (y > py) walker.hop(p)
      return true
    },
    hop(p) { if (p.grounded && Math.hypot(p.velocity.x, p.velocity.z) < 2.6 && ctx.time.now % 0.4 < ctx.time.dt) b.press('jump') },
  }
  return walker
}
