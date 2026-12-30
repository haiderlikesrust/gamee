import { loadPlane, PLOOT_PLANE, RacePlane, THREE } from '@ploot/engine'
import { coinOf, ownLivery } from './paint.js'

// What the planes look like. Eight of them are made once and wear their colours for every race.
// They stand beside the flying, not inside it: once a picture each goes to where its craft is drawn.

/** One for each seat, in the colour its name says (Red, Blue, Green ...). The own plane is yellow, so the yellow seat flies a white one: title and paint say so. */
export const LIVERIES = [
  { base: 0x9c1c1f, second: 0xe9e4d8 }, { base: 0x173f9c, second: 0xe6e8ee }, { base: 0xe8e4d6, second: 0x2a3038, title: 'White computer', paint: '#f4f0e2' }, { base: 0x0f6a44, second: 0xf0d9a4 },
  { base: 0x55307a, second: 0xe8e2ee }, { base: 0xd9571a, second: 0x14233f }, { base: 0xc9407f, second: 0xf0e6ea }, { base: 0x0f7f86, second: 0x101a24 },
].map((l) => ({ band: 0, number: 0, ...l }))
const css = (n) => `#${n.toString(16).padStart(6, '0')}`
/** Metres to the camera up to which a rival keeps its first, second and third shape, by quality of the picture. */
const NEAR = [[0, 0, 40], [0, 26, 90], [24, 65, 210]]
const F = new THREE.Vector3()

export async function createPlanes(ctx, scene) {
  const data = await loadPlane(ctx), pool = []
  const make = (own, livery) => { const h = new RacePlane(ctx, data, { livery, own, mirror: scene.mirror }); h.object.visible = false; ctx.scene.add(h.object); const c = { hero: h, own, index: pool.length, level: -1, box: { object: h.object, half: h.half, middle: h.middle, own }, craft: null, seen: null, title: livery.title ?? '', paint: livery.paint ?? css(livery.base) }; pool.push(c); return c }
  const own = make(true, PLOOT_PLANE), rivals = new Map(), rival = (n) => { let c = rivals.get(n); if (!c) { c = make(false, LIVERIES[n % LIVERIES.length]); rivals.set(n, c) } return c }
  own.paint = '#ffcf4a'
  const coin = coinOf(ctx); let worn = 0, gold = false
  /** The logo can come when the plane is there already, and somebody can buy enough coins for the gold one between two races. */
  const wear = () => { const g = ctx.coin.unlocked('gold'), v = coin.here ? coin.version : 0; if (v === worn && g === gold) return; worn = v; gold = g; own.hero.paint(ownLivery(coin, g)) }
  const planes = {
    pool, /** Those in this race, the own one first. */ on: [], coin,
    /** The rivals of these seats, before the race: everything is ready then. */
    ready(seats) { for (const n of seats.slice(0, 7)) rival(n) },
    /** craft, me, n: number and color: colour of the seat. The list keeps its order. */
    dress(list) {
      wear(); const free = pool.filter((c) => !c.own && !list.some((q) => !q.me && rivals.get(q.n) === c))
      planes.on = list.map(({ craft, me, n, color }) => { const c = me ? own : (rivals.get(n) ?? (pool.length < 8 ? rival(n) : free.pop())); if (!me && color && !c.title) c.paint = color; c.craft = craft; c.level = -1; c.seen = Object.create(craft.fly); return c })
      for (const c of pool) { const on = planes.on.includes(c); c.hero.object.visible = on; if (!on) { c.craft = null; c.hero.object.position.y = -900; c.hero.object.updateMatrixWorld(true) } }
      ctx.renderer.post.boxes = planes.on.map((c) => c.box); return planes.on
    },
    /** Once a picture, after the steps: everything goes where the engine draws the craft. air: who puts flaps, propeller and smoke to it. */
    frame(dt, eye, air) {
      if (coin.here && coin.version !== worn) wear()
      const q = Math.min(2, Math.max(0, Math.round(ctx.renderer.quality))), boxes = ctx.renderer.post.boxes; boxes.length = 0
      for (const c of planes.on) {
        const h = c.hero, from = c.craft.model.object, p = from.position, t = from.quaternion, s = c.seen, far = (c.far = eye.distanceTo(p))
        if (!c.own) { const n = NEAR[q], was = c.level, at = (k) => n[k] * (was > k ? 0.92 : 1.08), l = far < at(0) ? 0 : far < at(1) ? 1 : far < at(2) ? 2 : 3; if (l !== was) { c.level = l; h.level(l) } }
        // The flight as the picture shows it: between two steps.
        s.x = p.x; s.y = p.y; s.z = p.z; s.qx = t.x; s.qy = t.y; s.qz = t.z; s.qw = t.w; s.gas = c.craft.weak > 0 ? 0.3 : c.craft.fly.gas; air.show(c.index, s, dt)
        // Whoever was just put back blinks: nobody can touch him yet.
        h.object.visible = c.own || !(c.craft.ghost > 0) || Math.floor(c.craft.ghost * 7) % 2 === 0
        if (h.object.visible) boxes.push(c.box)
      }
    },
    /** A point of a plane in the world, as it is drawn. */
    point(c, name, out) { const p = data.sockets[name]; return out.set(p[0], p[1], p[2]).applyMatrix4(c.hero.object.matrixWorld) },
    nose: (c, out = F) => out.set(0, 0, 1).applyQuaternion(c.hero.object.quaternion),
  }
  return planes
}
