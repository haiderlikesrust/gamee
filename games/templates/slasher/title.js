import { humanoid, THREE, weapon } from '@coinop/engine'
import { createHero } from './hero.js'

/** Characters that pose on the title screen only. */
export function titleCast(ctx) {
  const group = new THREE.Group(), cast = [], cold = ctx.params.foeGlow, stone = ctx.theme.secondary
  const add = (body, x, z, yaw, act) => { body.object.position.set(x, 0, z); body.object.rotation.y = yaw; group.add(body.object); cast.push({ body, act }) }
  const hero = createHero(ctx).body
  hero.define('stand', { seconds: 0.2, hold: true, keys: [0, 1].map((t) => ({ t, pose: { hips: [0, -0.3], chest: [-0.04, -0.15], head: [0, 0.4], armR: [0.5, 0.75], foreR: [1.5], handR: [0.05, 0, 0.12], armL: [0.05, 0.42], foreL: [0.75], legL: [0.22, 0.2], shinL: [0.25], legR: [-0.16, 0.2], shinR: [0.2], root: [0, -0.03, 0] } })) })
  hero.play('stand', { fade: 0.001 })
  add(hero, 0.15, -7.9, Math.PI + 0.3, (b, t) => { b.lookYaw = Math.sin(t * 0.5) * 0.2 })
  const golem = humanoid({ look: 'golem', height: 5.4, colors: { main: stone, trim: stone, dark: '#5d6780', glow: cold } })
  add(golem, -0.5, 1.6, Math.PI + 0.12, (b, t) => { b.lookYaw = Math.sin(t * 0.3) * 0.25 })
  const paint = { main: '#6d7ba0', trim: '#8ea2c4', dark: '#262c40', cloth: '#2f3854', glow: cold }
  for (const [x, z, yaw] of [[0.6, -2.9, 3.4], [-3, -1.1, 3.3]]) add(humanoid({ look: 'skeleton', height: 1.46, heads: 3.7, bulk: 1.05, colors: paint }).hold(weapon('sword', { metal: '#b9e8f7', trim: '#39425c', glow: cold })), x, z, yaw)
  const lamp = new THREE.PointLight(ctx.theme.accent, 5, 7, 1.6); lamp.position.set(0.7, 1.9, -8.7); group.add(lamp)
  ctx.scene.add(group)
  let t = 0
  return { show(on) { group.visible = on }, update(dt) { t += dt; for (const c of cast) { c.act?.(c.body, t); c.body.move(0, 0); c.body.update(dt) } } }
}
export const VIEW = { from: [-1.7, 1.05, -12.3], look: [1.35, 2, -4.4], drift: 0.1, fov: 52, phone: { from: [0.1, 1.5, -13], look: [0.6, 1.82, -7], drift: 0.08, fov: 58 } }
