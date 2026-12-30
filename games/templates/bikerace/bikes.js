import { BikeAir, BikeRide, bike, loadBike, loadRider, PLOOT_BIKE, PLOOT_RIDER, rider, THREE } from '@ploot/engine'
import { coinOf, ownLivery } from './paint.js'

// What the bikes look like. Eight of them are made once, each with its rider, and wear a new number for every race.
// They stand beside the riding, not inside it: after each step they hear where their craft is, once a picture they are drawn between two steps.

/** One for each seat, in the colour its name says (Red, Blue, Green ...). The own bike is black and yellow, so the yellow seat rides a white one: title and paint say so. Own colours, no real team and no real make. */
export const LIVERIES = [
  { base: 0x9c1c1f, second: 0xe9e4d8, number: 7 }, { base: 0x173f9c, second: 0xe6e8ee, number: 23 }, { base: 0xe8e4d6, second: 0x23262c, number: 41, title: 'White computer', paint: '#f4f0e2' }, { base: 0x0f6a44, second: 0xf0d9a4, number: 88 },
  { base: 0x55307a, second: 0xe8e2ee, number: 64 }, { base: 0xd9571a, second: 0x14233f, number: 12 }, { base: 0xc9407f, second: 0x1b1a20, number: 5 }, { base: 0x0f7f86, second: 0x101a24, number: 31 },
]
const css = (n) => `#${n.toString(16).padStart(6, '0')}`
const F = new THREE.Vector3(), P = new THREE.Vector3()
/** Boxes that the blur of the picture knows. More than these it does not take. */
const BOXES = 9

export async function createBikes(ctx, scene) {
  const [shape, body] = await Promise.all([loadBike(ctx), loadRider(ctx)]), pool = [], air = new BikeAir(ctx, ctx.renderer.quality, 8)
  const make = (own, look, suit) => {
    const b = bike(ctx, shape, { livery: { band: 0, number: 0, ...look }, own, mirror: scene.mirror }), r = rider(ctx, body, { livery: { band: 0, number: 0, ...suit }, own, mirror: scene.mirror }), index = pool.length
    b.object.visible = false; ctx.scene.add(b.object); return { hero: b, rider: r, ride: null, index, own, craft: null, far: 999, wait: index * 3, title: look.title, paint: look.paint ?? css(look.base) }
  }
  const own = make(true, PLOOT_BIKE, PLOOT_RIDER); own.paint = '#ffcf4a'; pool.push(own)
  const rivals = new Map(), rival = (n) => { let c = rivals.get(n); if (!c) { const l = LIVERIES[n % LIVERIES.length]; c = make(false, l, l); rivals.set(n, c); pool.push(c) } return c }
  const coin = coinOf(ctx); let worn = 0, gold = false
  /** The logo can come when the bike stands there already, and somebody can buy enough coins for the gold one between two races. */
  const wear = () => { const g = ctx.coin.unlocked('gold'), v = coin.here ? coin.version : 0; if (v === worn && g === gold) return; worn = v; gold = g; const l = v || g ? ownLivery(coin, g) : null; own.hero.paint(l ?? PLOOT_BIKE); own.rider.paint(l ?? PLOOT_RIDER) }
  const bikes = {
    pool, air, /** Those in this race. */ on: [],
    /** The rivals of these seats, before the race. */
    ready(seats) { for (const n of seats) rival(n) },
    /** craft, me, n: number and color: colour of the seat. */
    dress(list) {
      wear()
      bikes.on = list.map(({ craft, me, n, color }) => { const c = me ? own : rival(n); if (!me && color && !c.title) c.paint = color; c.craft = craft; /** For the camera: his eyes. */ craft.sitter = c.rider; return c })
      for (const c of pool) {
        const on = bikes.on.includes(c); c.hero.object.visible = on; if (!on) { c.craft = null; continue }
        // The shape stays, the ride under it is another one in every race.
        if (!c.ride) c.ride = new BikeRide(ctx, c.craft.ride, c.hero, c.rider, { air, own: c.own, index: c.index }); else { c.ride.move = c.craft.ride; air.lift(c.index); c.ride.follow(); c.ride.follow(); c.ride.jumped = true }
      }
      return bikes.on
    },
    /** After every step of the race, when nobody moves a bike any more. */
    step(dt) { air.tick(dt); for (const c of bikes.on) c.ride.follow() },
    /** Once a picture, before the camera. alpha: how far between the last two steps. Camera, names and map read the place that is drawn. */
    show(dt, alpha, inside = false) { own.rider.bare = inside; if (coin.here && coin.version !== worn) wear(); for (const c of bikes.on) { c.ride.show(alpha, dt); const o = c.craft.model.object, h = c.hero.object; o.position.copy(h.position); o.quaternion.copy(h.quaternion) } },
    /** Once a picture, after the camera: what flies off them, how fine they are, and who is not to be seen. */
    seen(alpha, camera) {
      air.show(alpha, camera, 1 / 90); const boxes = ctx.renderer.post.boxes; boxes.length = 0
      for (const c of [...bikes.on].sort((a, b) => (b.own ? 1 : 0) - (a.own ? 1 : 0) || a.ride.far - b.ride.far)) {
        const h = c.hero.object, g = c.craft.ghost; c.far = c.ride.far; if (++c.wait % 10 === 0) c.ride.fit(ctx.renderer.quality)
        // Whoever was just put back blinks: nobody can touch him yet.
        h.visible = c.own || !(g > 0) || Math.floor(g * 7) % 2 === 0
        // Who rides through the camera is not seen from inside.
        if (!c.own && c.far < 2.6) { P.copy(camera.position); h.worldToLocal(P); if (Math.abs(P.x) < 0.6 && P.y < 1.6 && Math.abs(P.z) < 1.4) h.visible = false }
        c.rider.object.visible = h.visible; if (h.visible && boxes.length + c.ride.boxes.length <= BOXES) boxes.push(...c.ride.boxes)
      }
    },
    nose: (c, out = F) => out.set(0, 0, 1).applyQuaternion(c.hero.object.quaternion),
  }
  return bikes
}
