import { creature, humanoid, THREE, weapon } from '@coinop/engine'

// The arena: one place, built once in setup(). Metres, y is up, the player
// starts in the south (negative z) and looks north (positive z).

/** Where walkers enter. They come out of the lit gates in the cliffs. */
export const GATES = [[0, 21.5], [-26.5, 1], [26.5, 1]]
/** Where things can be picked up. */
export const SPOTS = { health: [[-18, 1.6, 12], [21, 0, 16]], ammo: [[18, 1.6, -9], [-21, 0, -14]], shield: [[0, 3, 3]], shotgun: [[0, 0, 3]] }
/** Fuel barrels. They return at every wave. */
const FUEL = [[-9.5, 9], [10.5, 10.5], [-13, -4.5], [12.6, -1.6], [4.6, -7.4], [-6.2, 15.4]]
export const SPAWN = [0, 0, -16.5]

export function buildLevel(ctx) {
  const { world, sky, theme } = ctx
  world.ground({ size: 260, surface: 'sand' })
  const rock = world.palette.rock

  // Canyon walls, with a gap for each gate.
  const wall = (from, to, height, seed) => world.cliff({ from, to, height, depth: 6, seed, layers: 3 })
  wall([-31, 25], [-5.4, 25], 12, 1); wall([5.4, 25], [31, 25], 14, 2)
  wall([-31, -25], [31, -25], 9, 3)
  wall([-30, -25], [-30, -3.6], 10, 4); wall([-30, 5.6], [-30, 25], 13, 5)
  wall([30, -25], [30, -3.6], 11, 6); wall([30, 5.6], [30, 25], 12, 7)
  for (const [x, z, h, s] of [[-39, 38, 24, 8], [36, 41, 28, 9], [-46, 4, 20, 10], [47, 10, 23, 11], [8, 47, 20, 12]]) world.cliff({ from: [x - 8, z], to: [x + 8, z + 2], height: h, depth: 13, seed: s, layers: 4, collide: false })

  // Gates: a lit arch with a dark, closed tunnel behind it.
  const gate = (x, z, turn, width) => {
    const back = (d) => [x + Math.sin(turn) * d, 0, z + Math.cos(turn) * d]
    world.arch({ at: [x, 0, z], turn, width, height: 6.4, depth: 2.4, lights: true })
    world.box({ at: back(4.4), turn, size: [width + 3, 6.6, 1], color: '#2a2329', surface: 'plain' })
    // Rock above the opening, so the wall reads as one piece.
    for (const [d, y, h, k] of [[1.9, 6, 2.6, 1], [2.6, 8.4, 2.4, 0.72]]) world.box({ at: [back(d)[0], y, back(d)[2]], turn, size: [(width + 3.4) * k, h, 5.4 * k], color: rock, surface: 'plain', round: 0.8 })
    for (const s of [1.3, 2.6, 3.7]) world.box({ at: back(s), turn, size: [width - 1.6, 0.05, 0.22], color: theme.accent, glow: 2, surface: 'plain', collide: false })
  }
  gate(0, 23.4, 0, 9); gate(-28.2, 1, -Math.PI / 2, 7.4); gate(28.2, 1, Math.PI / 2, 7.4)

  // The deck in the middle: high ground on top, a short cut below.
  for (const [x, z] of [[-3.9, 0], [3.9, 0], [-3.9, 6], [3.9, 6]]) world.pillar({ at: [x, 0, z], height: 2.6, radius: 0.55 })
  world.box({ at: [0, 2.5, 3], size: [9.6, 0.5, 8], round: 0.2 })
  world.box({ at: [0, 2.42, -1.02], size: [9.2, 0.3, 0.2], color: theme.primary, surface: 'plain', collide: false })
  world.box({ at: [0, 2.52, -1.13], size: [5, 0.1, 0.12], color: theme.accent, glow: 2.6, surface: 'plain', collide: false })
  world.ramp({ at: [-8.6, 0, 3], size: [3.4, 3, 7.6], turn: Math.PI / 2 })
  world.ramp({ at: [8.6, 0, 3], size: [3.4, 3, 7.6], turn: -Math.PI / 2 })
  for (const [a, b, z] of [[-4.6, -1.5, -0.75], [1.5, 4.6, -0.75], [-4.6, -1.5, 6.75], [1.5, 4.6, 6.75]]) world.wall({ from: [a, z], to: [b, z], height: 0.95, thick: 0.4, y: 3 })

  // Two raised corners with their own ramps.
  world.box({ at: [-18.5, 0, 13], size: [9, 1.6, 7], round: 0.2 }); world.ramp({ at: [-18.5, 0, 7.4], size: [3.6, 1.6, 4.4] })
  world.wall({ from: [-14.3, 10], to: [-14.3, 15.6], height: 0.9, thick: 0.4, y: 1.6 }); world.crate({ at: [-21.6, 1.6, 14.8], size: 1.5, turn: 0.2 })
  world.box({ at: [18.5, 0, -10], size: [9, 1.6, 7], round: 0.2 }); world.ramp({ at: [18.5, 0, -4.4], size: [3.6, 1.6, 4.4], turn: Math.PI })
  world.wall({ from: [14.3, -13], to: [14.3, -7.4], height: 0.9, thick: 0.4, y: 1.6 }); world.crate({ at: [21.7, 1.6, -12], size: 1.5, turn: -0.3 })

  // Cover on the floor, spread so that every open stretch is about ten metres.
  const crates = [[-9, -9.5, 0.1], [-7.4, -9.2, 0.5], [-8.3, -9.4, -0.1, 1.55], [9.6, -10.5, -0.3], [11.2, -10.2, 0.2], [-15.6, -9, 0.4], [15.4, 6.6, 0.15], [15.6, 8.3, -0.2], [15.4, 7.4, 0.4, 1.55], [-12.6, 13, 0.3], [8.6, 16.4, 0.5], [22.8, 3.4, 0.2], [-23.4, -6.4, -0.2]]
  for (const [x, z, turn, y = 0] of crates) world.crate({ at: [x, y, z], turn, size: 1.55 })
  for (const [from, to, h] of [[[-3.6, -11], [3.6, -11], 1.15], [[-19, -1.6], [-15, -3], 1.3], [[19.2, 11.6], [21.6, 14.8], 1.3], [[-2.6, 13.2], [3, 13.8], 1.3], [[10.6, -5.4], [13.6, -4.4], 1.15]]) world.wall({ from, to, height: h, thick: 0.7 })
  for (const [x, z, size] of [[-24.4, 17, 2.6], [24.6, -17.6, 2.8], [23.4, 19.6, 2.2], [-24, -20, 2.8], [-10.4, 19.8, 2], [6.6, -18.8, 1.6]]) world.rock({ at: [x, 0, z], size })

  // Dressing.
  world.tower({ at: [-25.2, 0, 22], height: 13, radius: 2.3 })
  world.tower({ at: [25.4, 0, 22.4], height: 10, radius: 2 })
  for (const x of [-4.6, 4.6]) world.banner({ at: [x, 0, -20.6], height: 5 })
  for (const [x, z, light] of [[-5.6, 20.8, true], [5.6, 20.8, true], [-25.6, -3.2], [25.6, -3.2], [-10.8, -19.4], [11.8, -19.6]]) world.lamp({ at: [x, 0, z], height: 3.8, light })
  world.pipe({ at: [-26.4, 0, -12], points: [[0, 0, -9], [0, 2.6, -9], [0, 2.6, 5], [0, 0, 5]], radius: 0.3 })
  world.pipe({ at: [26.4, 0, 12], points: [[0, 0, -4], [0, 3, -4], [0, 3, 6], [0, 0, 6]], radius: 0.3 })
  world.scatter('pebbles', { count: 70, area: [-26, -21, 26, 21], seed: 5, collide: false })
  world.scatter('rock', { count: 30, area: [-90, 32, 90, 95], seed: 9, scale: [1.5, 4.5], gap: 7, collide: false })
  world.horizon({ kind: 'mesas', distance: 170, height: 40 })
  sky.set({ sunTurn: -2.35, sunHeight: theme.time === 'day' ? 0.72 : undefined })
}

/** Barrels that blow up when shot. Returns { reset, hit }. */
export function fuelBarrels(ctx) {
  const live = new Map()
  const reset = () => {
    for (const [x, z] of FUEL) {
      const key = `${x},${z}`
      if (live.has(key)) continue
      const prop = ctx.world.barrel({ at: [x, 0, z], dynamic: true, color: ctx.theme.accent, turn: x })
      prop.collider.tag = 'fuel'; prop.collider.owner = key
      live.set(key, prop)
    }
  }
  const hit = (key) => {
    const prop = live.get(key)
    if (!prop) return
    live.delete(key)
    const at = prop.object.position.clone().setY(0.8)
    prop.remove()
    ctx.fx.explosion(at, { size: 1.5, color: ctx.theme.accent, shake: 0.6 }); ctx.fx.debris(at, { color: ctx.theme.secondary, count: 14, size: 0.24, speed: 9 }); ctx.fx.decal(at.clone().setY(0.03), new THREE.Vector3(0, 1, 0), { size: 2.2, life: 20, alpha: 0.55 }); ctx.audio.play('explosion', { at })
    const alive = ctx.mobs.count()
    ctx.mobs.blast(at, 5.5, 110)
    if (ctx.mobs.count() < alive) ctx.moment('barrel-kill')
    const p = ctx.player, d = p ? p.position.distanceTo(at) : 99
    if (p && d < 4.5) p.hurt(30 * (1 - d / 5.5), { from: at, knock: 7 })
    // One barrel sets off its neighbours a moment later.
    for (const [other, q] of live) if (q.object.position.distanceTo(at) < 5) ctx.time.after(0.16, () => hit(other))
  }
  return { reset, hit }
}

/** Characters that pose on the title screen only. */
export function titleCast(ctx) {
  const group = new THREE.Group(), cast = [], glow = { glow: ctx.theme.accent }
  const add = (body, x, y, z, yaw, act) => { body.object.position.set(x, y, z); body.object.rotation.y = yaw; group.add(body.object); cast.push({ body, x, y, z, act }) }
  const guard = humanoid({ look: 'trooper', colors: { trim: ctx.theme.primary, ...glow } }); guard.hold(weapon('rifle', { trim: ctx.theme.primary, ...glow }))
  add(guard, 1.1, 0, -14.6, Math.PI + 0.55)
  const second = humanoid({ look: 'trooper', colors: { main: ctx.theme.primary, trim: ctx.theme.secondary, ...glow } }); second.hold(weapon('shotgun', { trim: ctx.theme.primary, ...glow }))
  add(second, -2.6, 0, -12.6, Math.PI - 0.1)
  for (const [x, y, z, size] of [[3.7, 2.7, -13.2, 1], [-4.4, 4.4, -8, 1], [6.4, 4.6, -5, 1.1]]) add(creature({ kind: 'drone', size, colors: { trim: ctx.theme.primary, ...glow } }), x, y, z, Math.PI + x * 0.06, 'float')
  ctx.scene.add(group)
  let t = 0
  return {
    show(on) { group.visible = on },
    update(dt) { t += dt; for (const c of cast) { if (c.act) c.body.object.position.y = c.y + Math.sin(t * 1.5 + c.x) * 0.16; c.body.move(0, 0); c.body.update(dt) } },
  }
}
