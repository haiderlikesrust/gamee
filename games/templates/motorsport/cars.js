import { HeroCar, loadHero, PLOOT, THREE } from '@ploot/engine'
import { CAR } from './tune.js'
import { coinOf, ownLivery, signTail } from './paint.js'

// What the cars look like. Eight of them are made once and wear a new number for every race.
// They stand beside the driving, not inside it: once a picture each goes to where its craft is drawn.

/** One for each seat, in the colour its name says (Red, Blue, Green ...). The own car is black and yellow, so the yellow seat drives a white one: title and paint say so. Own colours and numbers, no real team and no real make. */
export const LIVERIES = [
  { base: 0x9c1c1f, second: 0xe9e4d8, band: 4, number: 7 }, { base: 0x173f9c, second: 0xe6e8ee, band: 2, number: 23 }, { base: 0xe8e4d6, second: 0xe0a800, band: 4, number: 41, title: 'White computer', paint: '#f4f0e2' }, { base: 0x0f6a44, second: 0xf0d9a4, band: 1, number: 88 },
  { base: 0x55307a, second: 0xe8e2ee, band: 1, number: 64 }, { base: 0xd9571a, second: 0x14233f, band: 4, number: 12 }, { base: 0xc9407f, second: 0xf0e6ea, band: 2, number: 5 }, { base: 0x0f7f86, second: 0x101a24, band: 3, number: 31 },
]
const css = (n) => `#${n.toString(16).padStart(6, '0')}`
/** Metres to the camera up to which a rival keeps its first, second and third shape, by quality of the picture. */
const NEAR = [[0, 0, 22], [0, 6, 52], [0, 14, 80]]
const O = new THREE.Vector3(...CAR.origin).negate(), P = new THREE.Vector3(), F = new THREE.Vector3()

export async function createCars(ctx, scene) {
  const data = await loadHero(ctx, 'car'), pool = []
  const make = (own, livery) => { const h = new HeroCar(ctx, data, { livery, own, mirror: scene.mirror }); h.object.visible = false; h.caster.visible = false; ctx.scene.add(h.object); return { hero: h, own, level: -1, spots: data.sockets, box: { object: h.object, half: h.half, middle: h.middle, own }, craft: null, drawn: null, title: livery.title, paint: livery.paint ?? css(livery.base) } }
  const own = make(true, PLOOT), rivals = new Map(), rival = (n) => { let c = rivals.get(n); if (!c) { c = make(false, LIVERIES[n % LIVERIES.length]); rivals.set(n, c); pool.push(c) } return c }
  own.paint = '#ffcf4a'; pool.push(own)
  const coin = coinOf(ctx); let worn = 0, gold = false
  signTail(own.hero, coin)
  /** The logo can come when the car stands there already, and somebody can buy enough coins for the gold one between two races. */
  const wear = () => { const g = ctx.coin.unlocked('gold'), v = coin.here ? coin.version : 0; if (v === worn && g === gold) return; worn = v; gold = g; own.hero.paint(ownLivery(coin, g)) }
  // The player looks at this tail all the time, and the evening sun is in front of it.
  own.hero.rig.tail.value = 1.5
  const cars = {
    pool, /** Those in this race. */ on: [], sockets: data.sockets,
    /** The rivals of these seats, before the race. */
    ready(seats) { for (const n of seats) rival(n) },
    /** craft, me, n: number and color: colour of the seat. */
    dress(list) {
      wear()
      cars.on = list.map(({ craft, me, n, color }) => { const c = me ? own : rival(n); if (!me && color && !c.title) c.paint = color; c.craft = craft; c.level = -1; c.drawn = null; return c })
      for (const c of pool) { const on = cars.on.includes(c); c.hero.object.visible = on; c.hero.mend(); if (!on) c.craft = null }
      ctx.renderer.post.boxes = cars.on.map((c) => c.box)
      return cars.on
    },
    /** Once a picture, after the steps: everything goes where the engine draws the craft. */
    frame(dt, eye) {
      if (coin.here && coin.version !== worn) wear()
      const q = Math.min(2, Math.max(0, ctx.renderer.quality)), boxes = ctx.renderer.post.boxes; let n = 0; boxes.length = 0
      for (let i = 0; i < cars.on.length; i++) {
        const c = cars.on[i], h = c.hero, from = c.craft.model.object; h.object.quaternion.copy(from.quaternion); h.object.position.copy(from.position).add(P.copy(O).applyQuaternion(from.quaternion))
        const far = eye.distanceTo(h.object.position)
        if (!c.own) { const n = NEAR[q], was = c.level, at = (k) => n[k] * (was > k ? 0.92 : 1.08), l = far < at(0) ? 0 : far < at(1) ? 1 : far < at(2) ? 2 : 3; if (l !== was) { c.level = l; h.level(l) } }
        // Whoever was just put back blinks: nobody can touch him yet.
        h.object.visible = c.own || !(c.craft.ghost > 0) || Math.floor(c.craft.ghost * 7) % 2 === 0
        h.object.updateWorldMatrix(true, false)
        // Who drives through the camera is not seen from inside.
        if (!c.own && far < 5) { P.copy(eye); h.object.worldToLocal(P); if (Math.abs(P.x) < 1.35 && P.y < 1.75 && Math.abs(P.z) < 3.1) h.object.visible = false }
        if (far < 420 || c.own) h.update(dt, flow(c, dt))
        if (c.own) h.skins['lamp-tail'].power = Math.max(0.62, h.skins['lamp-tail'].power)
        // Who is not to be seen has no shadow under him and no blur around him.
        if (h.object.visible) { scene.road.contact.set(n++, h.object, h.half, [], 0); boxes.push(c.box) } c.far = far
      }
      scene.road.contact.count = n
    },
    /** A point of a car in the world, as it is drawn. */
    point(c, name, out) { const p = data.sockets[name]; return out.set(p[0], p[1], p[2]).applyMatrix4(c.hero.object.matrixWorld) },
    nose: (c, out = F) => out.set(0, 0, 1).applyQuaternion(c.hero.object.quaternion),
  }
  return cars
}

/** The body is drawn between two steps of the engine, so its wheels, springs and steering must flow too. Taken as they are they would
 *  turn sixty times a second under a car that moves 143 times: spokes sharp in one picture, blurred in the next. */
function flow(c, dt) {
  const s = c.craft.state(), t = c.craft.treads, d = (c.drawn ??= { own: { spin: [...s.spin], travel: [...s.travel], steer: s.steer }, out: {} }), o = d.own, k = 1 - Math.exp(-dt * 55)
  for (let i = 0; i < 4; i++) { o.spin[i] = t ? o.spin[i] + (t[i] / CAR.radius) * dt : s.spin[i]; o.travel[i] += (s.travel[i] - o.travel[i]) * k }
  o.steer += (s.steer - o.steer) * k; return Object.assign(d.out, s, o)
}
