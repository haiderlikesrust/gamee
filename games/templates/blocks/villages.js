import { boxBody, THREE } from '@ploot/engine'

const TOWNS = [
  { name: 'Reedbank', roof: 'green_wool', wall: 'birch_plank', lines: ['Hold wheat or gold by the trader.', 'Follow the amber to the deep caves.'] },
  { name: 'Clay Hill', roof: 'red_wool', wall: 'sandstone', lines: ['The bright tiles are traps.', 'Look for ladders by the beacons.'] },
]

// Find two dry, gently sloped sites with room for the houses and the street.
export function settle(world, sites, ground, level) {
  const towns = [], avoid = [...Object.values(sites).map((s) => s.at), ...Object.values(world.places)]
  for (const town of TOWNS) {
    let best = Infinity, chosen
    for (let x = 32; x <= 128; x += 4) for (let z = 32; z <= 128; z += 4) {
      const r = Math.hypot(x - 80, z - 80)
      if (r < 24 || r > 50) continue
      const at = world.center(x, 0, z)
      if (avoid.some((a) => Math.hypot(at.x - a.x, at.z - a.z) < 21)) continue
      const heights = []
      for (const i of [-7, 0, 7]) for (const j of [-7, 0, 7]) heights.push(ground(x + i, z + j))
      const lo = Math.min(...heights), hi = Math.max(...heights)
      const cost = Math.abs(r - (towns.length ? 39 : 25)) + (hi - lo) * 3 + Math.max(0, 25 - lo) * 12
      if (cost >= best) continue
      best = cost
      const y = Math.max(25, heights[4])
      chosen = { ...town, x, y, z, at: at.setY(y + 1) }
    }
    if (!chosen) continue
    towns.push(chosen); avoid.push(chosen.at)
    const { x, y, z } = chosen
    level(x, z, 10, y, 'grass')
    const put = (i, v, j, block, facing) => world.set(x + i, y + v, z + j, block, facing)
    for (let i = -7; i <= 7; i++) for (let j = -2; j <= 2; j++) put(i, 0, j, Math.abs(j) === 2 ? 'cobble' : 'plank')
    for (const s of [-1, 1]) {
      // A ridge, inset glass, a chimney, two high door cells and a work table.
      for (let i = -6; i <= 0; i++) for (let d = 3; d <= 7; d++) {
        put(i, 0, d * s, 'stone_brick')
        const edge = i === -6 || !i, face = d === 3 || d === 7
        for (let v = 1; v <= 3; v++) {
          const pane = v === 2 && (face && Math.abs(i + 3) === 2 || edge && d === 5)
          put(i, v, d * s, edge && face ? 'wood' : pane ? 'glass' : edge || face ? town.wall : null)
        }
      }
      for (let i = -7; i <= 1; i++) for (let d = 2; d <= 8; d++) {
        const high = 7 - Math.abs(d - 5)
        put(i, high, d * s, town.roof)
        if (i === -6 || !i) for (let k = 4; k < high; k++) put(i, k, d * s, town.wall)
      }
      put(-3, 1, 3 * s, 'door', s > 0 ? 3 : 2)
      put(-3, 2, 3 * s, 'door', (s > 0 ? 3 : 2) + 4)
      put(-3, 3, 3 * s, 'lamp')
      put(-5, 1, s * 6, 'workbench')
      put(-1, 1, s * 6, 'furnace')
      for (let v = 2; v <= 7; v++) put(-1, v, s * 6, 'brick')
      put(5, 1, s * 2, 'fence'); put(5, 2, s * 2, 'fence'); put(5, 3, s * 2, 'lamp')
    }
    for (let i = 3; i <= 6; i++) for (let j = -2; j <= 2; j++) put(i, 4, j, i % 2 ? town.roof : 'wool')
    for (let j = -1; j <= 1; j++) put(4, 1, j, 'birch_plank')
  }
  return towns
}

const offers = { wheat: [2, 'arrow', 12, '2 wheat for 12 arrows'], gold: [4, 'iron_armor', 1, '4 gold for iron armor'] }

export function neighbors(ctx, land, bag) {
  const { world, towns, sky } = land, { hud } = ctx, folk = [], eye = new THREE.Vector3()
  for (const [n, town] of towns.entries()) {
    for (let i = 0; i < 3; i++) {
      const body = boxBody(i === 2 ? { look: 'farmer' } : { kind: 'villager', seed: 4 + n * 3 + i })
      // Six more shadows would cost more than they show.
      body.object.traverse((m) => { m.castShadow = false })
      ctx.scene.add(body.object); ctx.smooth(body.object)
      folk.push({ town, body, at: body.object.position, line: town.lines[i], i })
    }
  }
  ctx.run.own({ dispose() { for (const f of folk) { f.body.object.removeFromParent(); f.body.dispose() } } })
  let target = null
  const shop = () => bag.held === 'opal' && hud.hasShop
  return {
    get prompt() {
      if (!target) return null
      if (target.line) return 'Talk'
      if (shop()) return 'Open shop'
      return offers[bag.held]?.[3] ?? 'Talk to trader'
    },
    use() {
      if (!target) return false
      if (target.line) { hud.toast(target.line); return true }
      if (shop()) { hud.openShop(() => {}); return true }
      const item = bag.held, deal = offers[item]
      if (!deal) { hud.toast(hud.hasShop ? 'Hold wheat for arrows, gold for armor, or an opal to open the shop.' : 'Hold wheat for arrows or gold for armor.'); return true }
      const [cost, reward, count, line] = deal
      if (bag.count(item) < cost) { hud.toast(line); return true }
      // Check the entire stack before charging. No partial swaps.
      const stack = bag.info(reward).stack
      const space = bag.slots.reduce((n, s) => n + (!s ? stack : s.id === reward ? stack - s.count : 0), 0)
      if (space < count) { hud.toast('Make room in your bag'); return true }
      bag.take(item, cost); bag.add(reward, count)
      hud.toast('Got ' + count + ' ' + (count === 1 ? 'iron armor' : 'arrows'), { tone: 'good' })
      ctx.audio.play('pickup')
      return true
    },
    update(dt) {
      const p = ctx.player
      target = null
      let nearest = 3.5
      for (const f of folk) {
        const { body, town, at, i } = f, distance = town.at.distanceTo(p.position)
        body.object.visible = distance < 35
        if (distance >= 35) continue
        if (i === 2 && distance < 29 && distance > 10) hud.marker('town', town.at, { label: town.name, icon: 'flag', color: '#ffe096' })
        // A patrol along the street, driven by the shared island clock.
        const t = (sky.hour * 5 + i * 6) % 12, dir = t < 6 ? 1 : -1
        const x = i === 2 ? 5 : -5 + (t < 6 ? t : 12 - t), z = i === 2 ? 0 : i * 2 - 1
        at.copy(town.at); at.z += z
        for (let j = 0; j <= Math.abs(x); j++) {
          const u = town.x + j * Math.sign(x), v = town.z + z
          if (!world.solid(u, town.y, v) || world.solid(u, town.y + 1, v) || world.solid(u, town.y + 2, v)) {
            if (i === 2 && j < 5) continue
            if (j === 0 || i === 2) body.object.visible = false
            break
          }
          at.x = town.at.x + (j === Math.floor(Math.abs(x)) ? x : j * Math.sign(x))
        }
        const d = at.distanceTo(p.position), face = d < 3.6 || i === 2
        body.object.rotation.y = face ? Math.atan2(p.position.x - at.x, p.position.z - at.z) : dir * Math.PI / 2
        body.move(0, face ? 0 : 1); body.update(dt)
        if (!body.object.visible || d >= nearest || p.dead) continue
        eye.copy(at); eye.y += 1.45
        if (eye.sub(p.eye).normalize().dot(p.forward) < 0.79 || !ctx.physics.sees(p.eye, eye.copy(at).setY(at.y + 1.45))) continue
        nearest = d; target = f
      }
    },
  }
}
