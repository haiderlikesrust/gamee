import { blockTool, boxBeast, boxBody, THREE } from '@ploot/engine'

// The picture behind the menu: the camp in the last light, with somebody who waits
// at the old beacon. The camera is set from the start of the land, so it fits every seed.

/** The engine reads this object when the title shows. titleCast fills it in. */
export const VIEW = { from: [0, 30, 0], look: [0, 30, 10], drift: 0.06, fov: 50, phone: { from: [0, 30, 0], look: [0, 30, 10], drift: 0.05, fov: 58 } }

export function titleCast(ctx, land) {
  const { start, sky, world } = land, fx = Math.sin(start.yaw), fz = Math.cos(start.yaw), group = new THREE.Group(), cast = [], y = start.at.y
  const at = (ahead, right, up = 0) => [start.at.x + fx * ahead - fz * right, y + up, start.at.z + fz * ahead + fx * right]
  VIEW.from = at(-3.2, 0.6, 1.9); VIEW.look = at(8, 2.3, 2.5); VIEW.phone.from = at(-2.2, 1.1, 2); VIEW.phone.look = at(8, 2.6, 0.3)
  const add = (body, [x, , z], yaw, act) => { body.object.position.set(x, world.top(x, z).y, z); body.object.rotation.y = start.yaw + yaw; group.add(body.object); cast.push({ body, act }) }
  const hero = boxBody({ look: 'miner' })
  hero.hold(blockTool('torch'))
  add(hero, at(4.4, 1.7), Math.PI - 0.75, (b, t) => { b.lookYaw = Math.sin(t * 0.4) * 0.35; b.move(0, 0) })
  add(boxBeast('woolly', 3), at(9.5, -1.6), 1.9, (b, t) => { b.mood = t % 9 < 5 ? 1 : 0 })
  add(boxBeast('clucker', 2), at(6.6, 6.4), -1.2)
  ctx.scene.add(group)
  sky.minutes = 0
  let t = 0
  return { show(on) { group.visible = on }, update(dt) { if (!group.visible) return; t += dt; for (const c of cast) { c.act?.(c.body, t); c.body.update(dt) } } }
}
/** Behind the menu of a match against each other: over the lake, looking at the middle. */
export function arenaView(ctx, { middle, plots }) {
  const { sin, cos } = plots[0], at = (out, right, up) => [middle.x + sin * out + cos * right, middle.y + up, middle.z + cos * out - sin * right]
  VIEW.from = at(47, 5, 9); VIEW.look = at(0, -9, 0); VIEW.drift = 0.04; VIEW.phone.from = at(50, 0, 12); VIEW.phone.look = at(6, 0, 4)
}
