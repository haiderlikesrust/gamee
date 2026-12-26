import { clamp, THREE } from '@ploot/engine'
import { LANDS } from './land.js'

// The beacons: what they need, their fire, and what happens when one is lit.

const SPARKS = 34
const COLORS = Object.fromEntries([...LANDS.map((l) => [l.id, new THREE.Color(l.color)]), ['home', new THREE.Color('#ffd27a')]])
const at = new THREE.Vector3()

export function createBeacons(ctx, land) {
  const { world, sites } = land, lit = new Set(), given = {}
  // One model for all fires: glowing cubes that climb and shrink.
  const cubes = ctx.copies((s) => s.box([1, 1, 1], { color: '#ffffff', glow: 1.1, shade: 0, round: 0 }), { max: SPARKS * 5, shadow: false })
  const fires = Object.values(sites).map((site, n) => ({ site, power: 0, list: Array.from({ length: SPARKS }, (_, i) => { const c = cubes.add({ at: site.at.toArray(), scale: 0.01 }); c.visible = false; return { c, seed: (i * 0.618 + n * 0.31) % 1, turn: (i * i * 7.13) % 6.283 } }) }))
  const needs = (id) => Object.entries(LANDS.find((l) => l.id === id).need).map(([name, param]) => ({ name, of: Math.max(1, Math.round(ctx.num(param) * ctx.num('beaconCost') * beacons.crowd())) }))

  /** The posts of a lit beacon stand again and carry torches. */
  const mend = (site, on) => {
    world.set(...site.cell, `${site.id}_${on ? 'fire' : 'cold'}`)
    for (const s of sites.home.sockets) world.set(...s.cell, `${s.id}_${lit.has(s.id) ? 'fire' : 'cold'}`)
    for (const [x, y, z, tall] of site.posts) for (let j = 0; j < 4; j++) { const want = on ? (j < 3 ? 'old_stone' : 'torch') : j < tall ? 'old_stone' : null; if (world.get(x, y + j, z) !== want) world.set(x, y + j, z, want) }
  }
  const beacons = {
    lit, needs,
    /** Together the fires take more. crew.js puts its own function here. */
    crowd: () => 1,
    /** What is still missing: everything that nobody has brought yet. */
    open: (id) => needs(id).map((n) => ({ ...n, of: n.of - (given[id]?.[n.name] ?? 0) })).filter((n) => n.of > 0),
    /** How many of a thing lie at a beacon already. */
    has: (id, name) => given[id]?.[name] ?? 0,
    give(id, name, n) { if (n > 0) (given[id] ??= {})[name] = (given[id][name] ?? 0) + n },
    get all() { return lit.size >= LANDS.length },
    /** The next one to light: the first of the list that is still cold. */
    get next() { return LANDS.find((l) => !lit.has(l.id) && sites[l.id]) ?? null },
    /** Is everything for this one in the bag? */
    ready: (id, bag) => beacons.open(id).every((n) => bag.count(n.name) >= n.of),
    /** The beacon the player stands at, or null. */
    near(p) { for (const k in sites) if (Math.hypot(sites[k].at.x - p.x, sites[k].at.z - p.z) < 5.2 && Math.abs(sites[k].at.y - p.y) < 6) return sites[k]; return null },
    reset() { lit.clear(); beacons.crowd = () => 1; for (const id in given) delete given[id]; for (const f of fires) { f.power = 0; for (const s of f.list) s.c.visible = false; mend(f.site, false) } },
    /** For somebody who comes late: which burn and what lies at the others. */
    save(w) { w.value([[...lit], LANDS.map((l) => needs(l.id).map((n) => given[l.id]?.[n.name] ?? 0))]) },
    load(r) { const [on, has] = r.value(); for (const id of on) lit.add(id); LANDS.forEach((l, i) => needs(l.id).forEach((n, k) => { (given[l.id] ??= {})[n.name] = has[i][k] })) },
    /** Lights it. Everything it needs is taken from the bag, if there is one: together it lies there already. */
    light(id, bag = null) {
      const site = sites[id]
      if (id !== 'home' && bag) for (const n of needs(id)) bag.take(n.name, n.of)
      lit.add(id); mend(site, true)
      const top = at.copy(site.at).setY(site.at.y + 1), color = `#${COLORS[id].getHexString()}`
      ctx.fx.ring(site.at, { color, radius: 9, life: 0.9 }); ctx.fx.burst({ at: top, count: 60, color, color2: '#ffffff', speed: 9, size: 0.22, glow: 3, life: 1.1, gravity: 7 }); ctx.fx.flashLight(top, color, 90, 0.7); ctx.fx.shake(0.3)
      ctx.audio.play('explosion', { at: top, volume: 0.5, pitch: 1.4 }); ctx.audio.play('win', { volume: 0.8 })
    },
    /** Fires burn. Called in every update, also behind the title. */
    update(dt) {
      for (const f of fires) {
        const on = lit.has(f.site.id); f.power = clamp(f.power + (on ? dt * 0.8 : -dt * 3))
        if (f.power <= 0) { if (f.list[0].c.visible) for (const s of f.list) s.c.visible = false; continue }
        const p = f.site.at, color = COLORS[f.site.id], t = ctx.time.real
        for (let i = 0; i < f.list.length; i++) {
          // The first two thirds are the flame, the rest are sparks that fly high.
          const s = f.list[i], high = i > SPARKS * 0.55, k = (t * (high ? 0.13 : 0.55) + s.seed) % 1, a = s.turn + k * (high ? 4 : 0.7), r = (high ? 0.7 + k * 1.1 : 0.46 * (1 - k * 0.8)) * f.power, size = (high ? 0.24 * (1 - k * 0.6) : 0.56 * (1 - k) + 0.05) * f.power
          s.c.visible = true; s.c.position.set(p.x + Math.sin(a) * r, p.y + 0.55 + k * (high ? 17 : 2.1) * f.power, p.z + Math.cos(a) * r); s.c.rotation.set(0, high ? a : 0, 0); s.c.scale.setScalar(Math.max(0.01, size))
          s.c.color.copy(color).lerp(WHITE, high ? 0.1 : clamp(0.5 - k * 1.2))
        }
      }
    },
  }
  return beacons
}
const WHITE = new THREE.Color('#fff6dc')
