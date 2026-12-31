import { bits, blastSound, clamp, effects, gunSound, impact, nearMiss, realLight, Rng, sound, sparks, THREE } from '@ploot/engine'
import { HUNT } from './hunt.js'

// What one sees and hears of the guns: the two barrels beside the bonnet, flash, tracers, sparks, smoke and fire, and on the screen the sight,
// the rounds and the armour. Nothing in here decides anything: on our server, where nobody looks, this file is never started.

const V3 = () => new THREE.Vector3(), A = V3(), B = V3(), C = V3(), D = V3(), N = V3(), P = V3(), W = V3(), M = new THREE.Matrix4(), M2 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), ONE = V3().set(1, 1, 1), NONE = new THREE.Matrix4().makeScale(0, 0, 0)
/** Chance of its own: Math.random() belongs to the run. */
const own = new Rng(3), r = () => own.next(), either = (n) => (r() - 0.5) * 2 * n
/** In the axes of the car, from the ground between the axles: where a gun turns, how long it is, and how far it turns to somebody (radians). */
const PIVOT = [0.73, 1, 1.2], LONG = 0.99, TURN = [0.2, 0.1]
/** Pictures a second at which smoke of a hurt car comes, and the share of its armour below which it does. */
const SMOKE = { hurt: 20, out: 42, from: 0.5 }

// ---- The gun -------------------------------------------------------------------

/** Many small shapes as one: list of [shape, colour, x, y, z, turned about x, y, z]. */
function weld(list) {
  const pos = [], nor = [], col = [], c = new THREE.Color()
  for (const [shape, colour, x = 0, y = 0, z = 0, a = 0, b = 0, d = 0] of list) {
    const g = shape.index ? shape.toNonIndexed() : shape, p = g.getAttribute('position'), n = g.getAttribute('normal'); M.compose(A.set(x, y, z), Q.setFromEuler(E.set(a, b, d)), ONE); c.set(colour)
    for (let i = 0; i < p.count; i++) { A.fromBufferAttribute(p, i).applyMatrix4(M); B.fromBufferAttribute(n, i).applyQuaternion(Q); pos.push(A.x, A.y, A.z); nor.push(B.x, B.y, B.z); col.push(c.r, c.g, c.b) }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); return g
}
/** A block with broken edges, so that the evening runs along them. */
function block(w, h, l, edge = 0.008) {
  const s = new THREE.Shape(), x = w / 2 - edge, y = h / 2 - edge; s.moveTo(-x, -y - edge); s.lineTo(x, -y - edge); s.lineTo(x + edge, -y); s.lineTo(x + edge, y); s.lineTo(x, y + edge); s.lineTo(-x, y + edge); s.lineTo(-x - edge, y); s.lineTo(-x - edge, -y); s.closePath()
  const g = new THREE.ExtrudeGeometry(s, { depth: l - 2 * edge, bevelEnabled: true, bevelThickness: edge, bevelSize: edge * 0.7, bevelOffset: -edge * 0.7, bevelSegments: 1 }); g.translate(0, 0, -l / 2 + edge); return g
}
/** A tube along the gun. */
const tube = (a, l, b = a, n = 16, open = false) => new THREE.CylinderGeometry(b, a, l, n, 1, open).rotateX(Math.PI / 2)
const bolt = (a, l) => new THREE.CylinderGeometry(a, a, l, 6).rotateZ(Math.PI / 2)
const STEEL = '#43474c', DARK = '#26282b', WORN = '#6d7175', BLACK = '#0b0b0c', BRASS = '#8f7440'

/** One gun, from where it turns, the barrel along z. */
function gunShape() {
  const l = [[block(0.115, 0.13, 0.46, 0.01), DARK, 0, 0, -0.03], [block(0.1, 0.034, 0.36, 0.008), STEEL, 0, 0.078, -0.02], [block(0.05, 0.016, 0.1, 0.004), WORN, 0, 0.1, 0.05], [tube(0.034, 0.1), DARK, 0, 0.005, -0.3], [tube(0.041, 0.02), WORN, 0, 0.005, -0.35],
    [tube(0.056, 0.055), STEEL, 0, 0.012, 0.22], [tube(0.049, 0.03), WORN, 0, 0.012, 0.26], [tube(0.021, 0.62, 0.018), DARK, 0, 0.012, 0.56], [tube(0.017, 0.34), WORN, 0, -0.052, 0.37], [tube(0.024, 0.03), STEEL, 0, -0.052, 0.54]]
  // The jacket is a cage of rings and bars, so one sees the barrel in it.
  for (let i = 0; i < 6; i++) l.push([tube(0.043, 0.016), i % 5 ? DARK : STEEL, 0, 0.012, 0.29 + i * 0.066])
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; l.push([new THREE.BoxGeometry(0.012, 0.007, 0.34), DARK, Math.sin(a) * 0.04, 0.012 + Math.cos(a) * 0.04, 0.455, 0, 0, -a]) }
  // The brake at the end of the barrel, with its slots.
  l.push([tube(0.033, 0.045), STEEL, 0, 0.012, 0.86], [tube(0.024, 0.02), BLACK, 0, 0.012, 0.89], [tube(0.033, 0.024), STEEL, 0, 0.012, 0.91], [tube(0.024, 0.018), BLACK, 0, 0.012, 0.93], [tube(0.034, 0.026), STEEL, 0, 0.012, 0.952], [tube(0.019, 0.004), BLACK, 0, 0.012, 0.966])
  for (const s of [-1, 1]) { l.push([block(0.012, 0.08, 0.3, 0.004), STEEL, s * 0.062, -0.004, -0.02], [bolt(0.024, 0.03), WORN, s * 0.082, 0, 0]); for (const z of [-0.14, 0.1]) l.push([bolt(0.008, 0.012), WORN, s * 0.07, 0.02, z]) }
  return weld(l)
}
/** What carries both guns, in the axes of the car. painted: the part that wears the colour of the car. */
function mountShapes() {
  const steel = [], paint = [], beam = (x0, y0, z0, x1, y1, z1, w, h, colour) => { const x = x1 - x0, y = y1 - y0, z = z1 - z0, d = Math.hypot(x, y, z); return [block(w, h, d, 0.006), colour, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, -Math.asin(y / d), Math.atan2(x, z), 0] }
  const [px, py, pz] = PIVOT
  // A low house on the bonnet, where the rounds lie.
  paint.push([block(0.5, 0.11, 0.42, 0.028), '#ffffff', 0, 0.8, 1.27, 0.24]); steel.push([block(0.4, 0.02, 0.3, 0.006), DARK, 0, 0.862, 1.265, 0.24], [block(0.56, 0.05, 0.48, 0.012), DARK, 0, 0.757, 1.28, 0.24])
  for (const s of [-1, 1]) {
    for (const x of [0.13, 0.04]) steel.push([bolt(0.009, 0.01), WORN, s * x * 1.3, 0.87, 1.38, 0, 0, Math.PI / 2])
    for (const z of [-0.12, 0.12]) steel.push(beam(s * 0.22, 0.775 - z * 0.24, pz + 0.05 + z, s * (px - 0.05), py - 0.105, pz + z * 0.8, 0.05, 0.03, STEEL))
    steel.push([block(0.2, 0.02, 0.36, 0.006), STEEL, s * px, py - 0.098, pz]); for (const q of [-1, 1]) steel.push([block(0.016, 0.13, 0.12, 0.005), STEEL, s * px + q * 0.096, py - 0.035, pz], [bolt(0.017, 0.02), WORN, s * px + q * 0.106, py, pz])
    // The belt runs in a bent channel from the house to the gun.
    const at = (t) => { const u = 1 - t; return [s * (u * u * 0.2 + 2 * u * t * 0.36 + t * t * (px - 0.07)), u * u * 0.85 + 2 * u * t * 1.07 + t * t * (py + 0.035), pz + 0.02 - 0.05 * t] }
    for (let i = 0; i < 11; i++) { const a = at(i / 11), b = at((i + 1) / 11), g = beam(...a, ...b, 0.115, 0.034, i % 2 ? DARK : STEEL); g[5] = 0; g[6] = 0; g[7] = Math.atan2(b[1] - a[1], b[0] - a[0]); g[0] = block(Math.hypot(b[0] - a[0], b[1] - a[1]) + 0.004, i % 2 ? 0.03 : 0.036, i % 2 ? 0.1 : 0.112, 0.004); steel.push(g); if (i % 2) steel.push([tube(0.008, 0.112, 0.008, 6), BRASS, g[2], g[3] + 0.013, g[4]]) }
  }
  return { steel: weld(steel), paint: weld(paint) }
}

// ---- Everything together -------------------------------------------------------

export function createSight(ctx, scene, cars, camera) {
  const fx = effects(ctx, { lamps: 3 }), S = fx.sprites, shapes = mountShapes(), metal = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.72, roughness: 0.42 }), lacquer = new THREE.MeshStandardMaterial({ metalness: 0.15, roughness: 0.3 })
  const many = (g, m, n) => { const o = new THREE.InstancedMesh(g, m, n); o.instanceMatrix.setUsage(THREE.DynamicDrawUsage); o.frustumCulled = false; o.receiveShadow = true; o.castShadow = false; o.userData.noBounce = true; o.name = 'guns'; for (let i = 0; i < n; i++) o.setMatrixAt(i, NONE); ctx.scene.add(o); return o }
  const barrels = many(gunShape(), metal, 16), mounts = many(shapes.steel, metal, 8), houses = many(shapes.paint, lacquer, 8), tint = new THREE.Color(); houses.setColorAt(0, tint)
  shadow(ctx, cars)
  const hud = panel(ctx), shots = [], news = []; let race = null, hunt = null, rides = new Map(), clock = 0, late = 0, rang = -9, used = false, dry = 0
  const ride = (e) => { let q = rides.get(e); if (!q) rides.set(e, (q = { turn: [[0, 0], [0, 0]], kick: [0, 0], owed: 0, hits: 0, muzzle: [V3(), V3()], way: [V3(), V3()] })); return q }
  const light = (e, p) => scene.sunny(p.x, p.y, p.z) * (scene.course.dim(e.craft.spot.s) < 0.5 ? 0.1 : 1), carOf = (e) => cars.on[race.cars.indexOf(e)]

  /** Everything that burns or smokes moves on once before it is drawn: it starts so much further back. */
  const at = (s, p, v, k = 1) => { s.vx = v.x * k; s.vy = v.y * k; s.vz = v.z * k; s.x = p.x - s.vx * late; s.y = p.y - s.vy * late; s.z = p.z - s.vz * late; return s }

  const sight = {
    /** A new race. h: what createHunt() gave. */
    begin(rc, h) {
      race = rc; hunt = h; rides = new Map(); shots.length = news.length = 0; hud.begin(h)
      h.on('shot', (e, to, hits) => shots.push([e, to, hits])).on('out', (e, by) => news.push([e, by])).on('in', (e) => { carOf(e)?.hero.mend(); ride(e).hits = 0 })
        .on('beaten', (e, row, got) => hud.say(row > 1 ? `${e.name} is out, ${row} in a row` : `${e.name} is out`, got)).on('full', () => { sound(ctx, 'reload-rifle', { volume: 0.8, pitch: 1.1 }); hud.full() })
    },
    end() { race = hunt = null; hud.hide() }, /** The player holds the trigger. */ held(on, dt) { if (on) used = true; if (on && hunt?.free && hunt.left <= 0 && (dry -= dt) <= 0) { dry = 0.3; sound(ctx, 'dry-fire', { volume: 1.1 }) } },
    /** Once a picture, after the cars stand. */
    frame(dt, camera3) {
      clock += dt; late = dt; place(dt); if (!race || !hunt) return
      for (const [e, to, hits] of shots) round(e, to, hits); shots.length = 0
      for (const [e] of news) burst(e); news.length = 0
      if (dt > 0) for (const e of race.cars) burn(e, dt)
      hud.frame(dt, camera3, race, hunt, carOf, used)
    },
  }

  /** Both guns of every car, turned to whom they are on. */
  function place(dt) {
    const list = cars.on
    for (let i = 0; i < 8; i++) {
      const c = list[i], on = !!c?.craft && c.hero.object.visible && c.far < 260; if (!on) { barrels.setMatrixAt(i * 2, NONE); barrels.setMatrixAt(i * 2 + 1, NONE); mounts.setMatrixAt(i, NONE); houses.setMatrixAt(i, NONE); if (!c?.craft) continue }
      const o = c.hero.object, e = race?.cars[i], q = e && e.craft === c.craft ? ride(e) : null, to = q && hunt ? hunt.guns.of(e).mark : null, t = to && carOf(to); if (t) { W.copy(t.hero.object.position); W.y += 0.6; o.worldToLocal(W) }
      if (on) { mounts.setMatrixAt(i, o.matrixWorld); houses.setMatrixAt(i, o.matrixWorld); houses.setColorAt(i, tint.set(c.hero.worn?.gold ? '#c9962e' : c.hero.worn?.base ?? c.paint)) }
      for (const k of [0, 1]) {
        const x = (k ? -1 : 1) * PIVOT[0]; let yaw = 0, up = 0; if (t) { yaw = clamp(Math.atan2(W.x - x, W.z - PIVOT[2]), -TURN[0], TURN[0]); up = clamp(Math.atan2(W.y - PIVOT[1], Math.max(1, W.z - PIVOT[2])), -TURN[1], TURN[1]) }
        let kick = 0; if (q) { const s = q.turn[k], j = 1 - Math.exp(-dt * 16); s[0] += (yaw - s[0]) * j; s[1] += (up - s[1]) * j; yaw = s[0]; up = s[1]; kick = q.kick[k] *= Math.exp(-dt * 26) }
        Q.setFromEuler(E.set(-up, yaw, 0)); M2.compose(A.set(x, PIVOT[1], PIVOT[2]).add(B.set(0, 0, -0.05 * kick).applyQuaternion(Q)), Q, ONE); M.multiplyMatrices(o.matrixWorld, M2); if (on) barrels.setMatrixAt(i * 2 + k, M)
        if (q) { q.muzzle[k].set(0, 0.012, LONG).applyMatrix4(M); q.way[k].set(0, 0, 1).transformDirection(M) }
      }
    }
    for (const m of [barrels, mounts, houses]) m.instanceMatrix.needsUpdate = true; houses.instanceColor.needsUpdate = true
  }

  /** One round, from the drawn barrel to the drawn car. */
  function round(e, to, hits) {
    const q = ride(e), k = hunt.guns.of(e).shots & 1, from = q.muzzle[k], way = q.way[k], v = e.craft.velocity, mine = e.me, far = from.distanceTo(fx.eye), inside = mine && camera.view > 0; q.kick[k] = 1; if (far > 260) return
    // Everything that burns at the barrel goes with the car.
    const puff = (frame, size, stands, alpha) => { const s = at(S.next('muzzle'), from, v); if (stands) { s.ax = way.x; s.ay = way.y; s.az = way.z } s.frame = frame; s.size = size; s.grow = 1.25; s.life = 0.042 + r() * 0.014; s.heat = 1.2 + r() * 0.35; s.alpha = alpha; s.fadeIn = 0; s.fadeOut = 0.45; s.drag = s.wind = s.swirl = s.spin = 0; s.soft = 0.03; S.put() }
    const big = (inside ? 0.7 : 1) * (0.8 + r() * 0.5); puff((r() * 8) | 0, (inside ? 0.34 : 0.52) * big, true, 1); puff(8 + ((r() * 8) | 0), (inside ? 0.24 : 0.36) * big, false, 0.9)
    fx.flash(A.copy(from).addScaledVector(way, 0.7).addScaledVector(v, 0.03), '#ffae62', 60, 0.07)
    if (far < 80) { const s = at(S.next('smoke'), from, v, 0.8); s.vx += way.x * 5; s.vy += 0.4; s.vz += way.z * 5; s.size = 0.07; s.grow = 7; s.rush = 2.6; s.life = 0.35 + r() * 0.4; s.alpha = inside ? 0.05 : 0.13; s.drag = 2.4; s.shade = light(e, from); s.color('#b3afa8'); S.put() }
    // Where it ends: in the car, or beside it, or where the road or the rock is.
    const t = to && carOf(to); if (t && hits) strike(to, t, from, e); else miss(e, t, from, way)
    // The streak is on its way for a few pictures, so it ends where the car will be by then.
    if (mine || r() < 0.75) { D.copy(C); if (t && hits) D.addScaledVector(to.craft.velocity, from.distanceTo(C) / 210); ctx.fx.beam(from, D, { color: mine ? '#ffc561' : '#ff8a45', speed: 210, length: 3 + r() * 3, width: 0.035, glow: 14 }) }
    gunSound(ctx, 'lmg', mine ? undefined : from, { volume: mine ? 0.72 : 0.85 }); if (!mine && to?.me) nearMiss(ctx, from, C)
    if (mine && k && fx.eye.distanceTo(from) < 14) { A.copy(from).addScaledVector(way, -0.95); N.set(way.z, 0, -way.x); bits(ctx).add('brass', A.x, A.y + 0.05, A.z, { size: [0.02, 0.052, 0.02], vx: v.x * 0.86 + N.x * either(1.4), vy: 1.6 + r(), vz: v.z * 0.86 + N.z * either(1.4), spin: 34, life: 0.8, color: '#c4b088' }) }
  }
  /** Sets C to a place on the side of the car that the shooter sees, and shows the hit there. */
  function strike(e, c, from, by) {
    const o = c.hero.object, v = e.craft.velocity, q = ride(e), L = o.worldToLocal(C.copy(from)); L.y = 0; L.normalize(); const ends = Math.abs(L.z) > 0.42, x = ends ? either(0.78) : Math.sign(L.x) * 0.99, z = ends ? (L.z > 0 ? 2.05 : -1.98) : either(1.6), y = 0.42 + r() * 0.42
    N.set(L.x, 0.35, L.z).transformDirection(o.matrixWorld); o.localToWorld(C.set(x, y, z)); const far = C.distanceTo(fx.eye), share = fx.share(C.x, C.y, C.z); q.hits++
    D.set(N.x * 0.9 + v.x * 0.045, 0.5, N.z * 0.9 + v.z * 0.045); sparks(ctx, C, D, 5 + 9 * share, 0.95)
    const s = at(S.next('muzzle'), A.copy(C).addScaledVector(N, 0.06), v); s.frame = 8 + ((r() * 8) | 0); s.size = (0.13 + 0.1 * r()) * (1 + Math.min(1.6, far * 0.028)); s.grow = 1.5; s.life = 0.05; s.heat = 1.1; s.alpha = 1; s.fadeIn = 0; s.fadeOut = 0.4; s.drag = s.wind = s.swirl = 0; s.soft = 0.03; S.put()
    if (r() < 0.6) { const p = at(S.next('smoke'), C, v, 0.75); p.vx += N.x; p.vz += N.z; p.vy = 0.7; p.size = 0.09; p.grow = 6; p.life = 0.5 + r() * 0.4; p.alpha = 0.24; p.shade = light(e, C); p.color('#8d8a86'); S.put() }
    if (far < 70 && r() < 0.35) bits(ctx).add('scrap', C.x, C.y, C.z, { size: 0.02 + r() * 0.05, vx: v.x * 0.8 + N.x * 3 + either(2), vy: 1.5 + r() * 3, vz: v.z * 0.8 + N.z * 3 + either(2), spin: 30, life: 1.1, color: r() < 0.5 ? c.paint : '#77746f' })
    if (q.hits % 4 === 1) c.hero.dent(C, 0.25 + r() * 0.35)
    if (e.me) { camera.hit(2.4); hud.hurt(by) } if (clock - rang > 0.05) { rang = clock; sound(ctx, 'hit-metal', { at: C, volume: e.me ? 1.5 : 1.15, vary: 0.12 }) }
  }
  function miss(e, t, from, way) {
    if (t) { const o = t.hero.object, x = (r() < 0.5 ? -1 : 1) * (1.3 + r() * 0.8); C.set(x, 0.1 + r() * 0.9, 0).applyMatrix4(o.matrixWorld); C.sub(from).normalize() } else C.copy(way)
    // Along the shot until the road or the land is in the way.
    N.copy(C); const { course } = scene, spot = (miss.spot ??= { i: -1, s: 0, side: 0, y: 0, yaw: 0, bend: 0, nx: 0, ny: 1, nz: 0, ground: 0, grip: 1 }); spot.i = e.craft.spot.i
    for (let m = 6; m < 150; m += 6) {
      C.copy(from).addScaledVector(N, m); course.at(C.x, C.z, spot); const i = Math.max(0, spot.i), face = spot.side > 0 ? course.faceL[i] : -course.faceR[i], wall = Math.abs(spot.side) > Math.abs(face)
      if (!wall && C.y > spot.y + 0.05) continue; if (!wall) C.y = spot.y + 0.02
      if (m > 9) impact(ctx, { at: C, normal: wall ? A.copy(N).negate() : A.set(spot.nx, spot.ny, spot.nz), kind: 'concrete', size: 1.3, mark: false, sound: m < 60 && r() < 0.5 }); return
    }
  }

  /** Where the bonnet of a drawn car is. */
  const bonnet = (c, out) => out.set(either(0.35), 0.82, 1.2 + either(0.3)).applyMatrix4(c.hero.object.matrixWorld)
  /** The moment in which a car goes out: a flash, fire that rolls up behind it, and pieces. */
  function burst(e) {
    const c = carOf(e); if (!c) return; const v = e.craft.velocity, p = bonnet(c, P), sun = light(e, p), far = p.distanceTo(fx.eye), share = fx.share(p.x, p.y, p.z); if (far > 300) return
    for (let i = 0; i < 3; i++) { const s = at(S.next('muzzle'), p, v); s.y += 0.2; s.frame = 8 + ((r() * 8) | 0); s.size = 0.9 + i * 0.45; s.grow = 1.5; s.life = 0.06 + i * 0.03; s.heat = 1.5; s.alpha = 1; s.fadeIn = 0; s.fadeOut = 0.3; s.drag = s.wind = s.swirl = 0; s.soft = 0.4; S.put() }
    // Fire and smoke fly on with the car and up. Left standing on the road they would blind whoever comes behind.
    for (let i = 0, n = 15 * share; i < n; i++) { const a = r() * 6.283, fire = i % 4 !== 3, s = at(S.next('smoke'), p, v, 0.8 + r() * 0.2); s.x += either(0.4); s.y += r() * 0.3; s.z += either(0.4); s.vx += Math.cos(a) * 2.6; s.vz += Math.sin(a) * 2.6; s.vy = 2.6 + r() * 4; s.size = 0.32 + r() * 0.3; s.grow = 3.6; s.rush = 4; s.life = 0.6 + r() * 0.8; s.drag = 0.9; s.lift = 2.6; s.soft = 2.5; s.alpha = 0.62; s.fadeIn = 0; s.fadeOut = 0.15; if (fire) { s.heat = 1.15; s.cool = 0.2 + r() * 0.25 } s.shade = sun; s.color('#2f2b27', 0.2); S.put() }
    sparks(ctx, p, A.set(v.x * 0.05, 0.9, v.z * 0.05), 46 * share, 1.2); fx.flash(A.copy(p).addScaledVector(v, 0.06), '#ff9a4a', 420, 0.35)
    for (let i = 0; i < 16 * share; i++) bits(ctx).add(i % 4 ? 'scrap' : 'shard', p.x, p.y + 0.1, p.z, { size: 0.04 + r() * 0.12, vx: v.x * 0.85 + either(5), vy: 2.5 + r() * 5, vz: v.z * 0.85 + either(5), spin: 22, life: 1.4, color: i % 4 === 1 ? c.paint : i % 4 ? '#4c4a48' : '#ffffff' })
    c.hero.dent(p, 1); c.hero.dent(C.set(0.7, 0.6, 1.9).applyMatrix4(c.hero.object.matrixWorld), 0.9); c.hero.dent(C.set(-0.75, 0.6, 1.8).applyMatrix4(c.hero.object.matrixWorld), 0.8)
    blastSound(ctx, 'grenade', p); if (e.me) camera.hit(12)
  }
  /** Smoke out of the bonnet, more the less armour is left. Whoever is out burns. */
  function burn(e, dt) {
    const a = hunt.armour(e), out = hunt.out(e) > 0; if (!out && a >= SMOKE.from) return; const c = carOf(e); if (!c || c.far > 240) return
    const q = ride(e), v = e.craft.velocity, share = fx.share(c.hero.object.position.x, c.hero.object.position.y, c.hero.object.position.z), bad = out ? 1 : (SMOKE.from - a) / SMOKE.from; q.owed = Math.min(4, q.owed + dt * share * (out ? SMOKE.out : SMOKE.hurt * (0.3 + bad)))
    // In front of the own eyes it stays thin, or nobody would see the road.
    const thin = e.me ? 0.4 : 1
    while (q.owed >= 1) {
      q.owed--; const p = bonnet(c, P).addScaledVector(v, -dt * r()), s = at(S.next('smoke'), p, v, 0.6 + r() * 0.25); s.vx += either(0.5); s.vy = 1.4 + r() * 1.8; s.vz += either(0.5); s.size = 0.16 + 0.16 * bad; s.grow = 6 + r() * 3; s.rush = 2; s.life = 0.7 + r() * (out ? 1.1 : 0.6); s.alpha = (0.12 + 0.3 * bad) * thin; s.fadeIn = 0.04; s.fadeOut = 0.15; s.drag = 1.1; s.lift = 1.6; s.soft = 1.5; s.wind = 0.9; s.swirl = 0.4; s.shade = light(e, p); s.color(bad > 0.6 ? '#2c2926' : '#7a7671', 0.12); S.put()
      if (out && r() < 0.6) { const f = at(S.next('flame'), bonnet(c, P), v, 0.96); f.vy = 1.4 + r(); f.ax = -v.x * 0.03; f.ay = 1; f.az = -v.z * 0.03; f.size = 0.22 + r() * 0.24; f.grow = 1.7; f.life = 0.18 + r() * 0.16; f.alpha = 0.9 * thin; f.fadeIn = 0.03; f.fadeOut = 0.35; f.drag = 0.4; f.wind = 0; f.heat = 1; f.color('#ffb566', 0.1); S.put() }
    }
    if (out && !e.me) fx.glow(bonnet(c, P), '#ff8a3c', 60)
  }
  return sight
}

/** Only the own guns throw a shadow, on the own car and beside it: a few boxes are enough. */
function shadow(ctx, cars) {
  const mine = cars.pool.find((c) => c.own); if (!mine) return
  const list = [[block(0.5, 0.12, 0.42), '#fff', 0, 0.8, 1.27]]; for (const s of [-1, 1]) list.push([block(0.12, 0.16, 0.5), '#fff', s * PIVOT[0], PIVOT[1], PIVOT[2] - 0.05], [tube(0.04, 0.8, 0.04, 6), '#fff', s * PIVOT[0], PIVOT[1], PIVOT[2] + 0.55], [block(0.4, 0.05, 0.12), '#fff', s * 0.45, 0.93, PIVOT[2]])
  const m = new THREE.Mesh(weld(list), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })); m.castShadow = true; m.visible = false; m.userData.noBounce = true; mine.hero.object.add(m); realLight(ctx).sky.shadow.movers.push(m)
}

// ---- On the screen -------------------------------------------------------------

const CSS = `
.sg{position:absolute;inset:0;font-size:clamp(12px,1.85vmin,25px);color:#fff;font-weight:650;line-height:1.1;font-variant-numeric:tabular-nums;text-shadow:0 1px 3px rgba(0,0,0,.5),0 0 14px rgba(0,0,0,.25)}.sg>*{position:absolute}.sg [hidden]{display:none!important}.cg-hud.under .sg{visibility:hidden}
.sg-aim{left:0;top:0;width:3.4em;height:3.4em;margin:-1.7em 0 0 -1.7em;opacity:.85;filter:drop-shadow(0 1px 2px rgba(0,0,0,.6))}.sg-aim path,.sg-aim circle{fill:none;stroke:#fff;stroke-width:2}.sg-aim.on path{stroke:#ffcf4a}.sg-aim .dot{fill:#fff;stroke:none}.sg-aim.on .dot{fill:#ffcf4a}.sg-aim.off{opacity:.28}
.sg-box{left:0;top:0;filter:drop-shadow(0 1px 2px rgba(0,0,0,.6))}.sg-box i{position:absolute;width:.75em;height:.75em;border:0 solid #ffcf4a}.sg-box i:nth-child(1){left:0;top:0;border-width:2px 0 0 2px}.sg-box i:nth-child(2){right:0;top:0;border-width:2px 2px 0 0}.sg-box i:nth-child(3){left:0;bottom:0;border-width:0 0 2px 2px}.sg-box i:nth-child(4){right:0;bottom:0;border-width:0 2px 2px 0}.sg-box.hit i{border-color:#ff5a3c}
.sg-bar{height:.42em;background:rgba(12,13,16,.6);border-radius:2px;overflow:hidden}.sg-bar u{display:block;height:100%;width:100%;transform-origin:0 50%;background:#fff}.sg-bar.low u{background:#ff5a3c}.sg-box .sg-bar{position:absolute;left:50%;top:calc(100% + .5em);width:max(4.6em,100%);transform:translateX(-50%)}.sg-box .sg-bar u{background:#ffcf4a}.sg-box .sg-bar.low u{background:#ff5a3c}
.sg-bl{left:calc(max(24px,calc((100vw - 238vh)/2)) + env(safe-area-inset-left));bottom:calc(22px + env(safe-area-inset-bottom));display:grid;gap:.5em;width:15.5em}.sg-row{display:flex;justify-content:space-between;align-items:baseline;font-size:.92em}.sg-row span{opacity:.88;font-weight:600}
.sg-ammo{display:flex;align-items:flex-end;gap:.35em}.sg-ammo b{font-size:3.3em;line-height:.8;font-weight:800;letter-spacing:-.03em}.sg-ammo span{font-size:1.15em;font-weight:700;opacity:.82}.sg-ammo.low b{color:#ff7a5c}.sg-ammo.new b{color:#ffcf4a}.sg-armour .sg-bar{height:.6em}
.sg-news{left:50%;top:27%;transform:translateX(-50%);display:flex;gap:.6em;align-items:baseline;font-size:1.35em;font-weight:750;white-space:nowrap;opacity:0}.sg-news em{font-style:normal;color:#ffcf4a}
.sg-red{inset:0;opacity:0;box-shadow:inset 0 0 9em 1em rgba(214,40,20,.75)}.cg.touch .sg-bl{display:none}
`
function panel(ctx) {
  const style = document.createElement('style'); style.textContent = CSS; document.head.append(style); const root = document.createElement('div'); root.className = 'sg'; root.hidden = true
  root.innerHTML = `<div class="sg-red" data-e="red"></div><svg class="sg-aim" data-e="aim" viewBox="0 0 68 68"><path d="M34 6v12M34 50v12M6 34h12M50 34h12"/><circle class="dot" cx="34" cy="34" r="2.4"/></svg><div class="sg-box" data-e="box" hidden><i></i><i></i><i></i><i></i><div class="sg-bar" data-e="his"><u></u></div></div>
<div class="sg-news" data-e="news"><b data-e="what"></b><em data-e="got"></em></div><div class="sg-bl"><div class="sg-ammo" data-e="ammo"><b data-e="left"></b><span data-e="most"></span></div><div class="sg-row"><span data-e="fill"></span></div><div class="sg-armour"><div class="sg-row"><span data-e="how">Armour</span></div><div class="sg-bar" data-e="mine"><u></u></div></div></div>`
  ctx.hud.root.querySelector('.cg-hud').append(root); const el = {}; for (const e of root.querySelectorAll('[data-e]')) el[e.dataset.e] = e
  const said = {}, put = (k, v) => { if (said[k] !== v) { said[k] = v; el[k].textContent = v } }, name = (k, c, on) => { const id = `${k}.${c}`; if (said[id] !== on) { said[id] = on; el[k].classList.toggle(c, on) } }, bar = (k, v) => { const n = Math.round(clamp(v) * 200) / 200; if (said[k] === n) return; said[k] = n; el[k].firstChild.style.transform = `scaleX(${n})`; name(k, 'low', n < 0.35) }
  let news = 0, red = 0, hit = 0, fresh = 0, slow = 0, last = 1
  return {
    begin() { root.hidden = false; news = red = hit = fresh = slow = 0; last = 1; for (const k in said) delete said[k]; for (const k of ['aim', 'ammo', 'his', 'mine', 'box']) el[k].classList.remove('on', 'off', 'low', 'new', 'hit'); el.news.style.opacity = '0'; el.red.style.opacity = '0'; el.box.hidden = true },
    hide() { root.hidden = true },
    say(text, got) { news = 2.2; put('what', text); put('got', got > 0 ? `+${got}` : '') }, full() { fresh = 1.2 }, hurt() { red = 1 },
    frame(dt, camera, race, hunt, carOf, used) {
      const e = race.own, c = e && carOf(e); if (!c) return; const W0 = root.clientWidth, H = root.clientHeight, out = hunt.out(e) > 0, over = race.state === 'done'; root.style.visibility = race.state === 'race' ? '' : 'hidden'; if (over) return
      const screen = (p) => { p.project(camera); return p.z < 1 ? [((p.x + 1) / 2) * W0, ((1 - p.y) / 2) * H] : null }
      // The sight lies where the nose points. It goes to the rival that the guns are on.
      const m = hunt.mark, t = m && carOf(m), ahead = screen(A.set(0, 0.95, 62).applyMatrix4(c.hero.object.matrixWorld)); el.aim.style.opacity = ahead && !out && camera.position.distanceTo(c.hero.object.position) < 14 ? '' : '0'
      name('aim', 'off', !hunt.free || hunt.left <= 0); name('aim', 'on', !!t); if (ahead) el.aim.style.transform = `translate(${ahead[0].toFixed(1)}px,${ahead[1].toFixed(1)}px)`
      let shown = false; if (t && t.hero.object.visible) {
        let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, ok = true; for (let i = 0; i < 8; i++) { const p = screen(A.set(i & 1 ? 1.05 : -1.05, i & 2 ? 1.15 : 0, i & 4 ? 2.5 : -2.15).applyMatrix4(t.hero.object.matrixWorld)); if (!p) { ok = false; break } x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]) }
        if (ok) { shown = true; const g = 7; el.box.style.transform = `translate(${(x0 - g).toFixed(1)}px,${(y0 - g).toFixed(1)}px)`; el.box.style.width = `${(x1 - x0 + 2 * g).toFixed(1)}px`; el.box.style.height = `${(y1 - y0 + 2 * g).toFixed(1)}px`; const a = hunt.armour(m); if (a < last - 0.001) hit = 0.09; last = a; bar('his', a); name('box', 'hit', hit > 0) }
      }
      if (el.box.hidden === shown) el.box.hidden = !shown; hit = Math.max(0, hit - dt)
      news = Math.max(0, news - dt); el.news.style.opacity = clamp(Math.min((2.2 - news) * 9, news * 3)).toFixed(2); red = Math.max(0, red - dt * 2.2); el.red.style.opacity = out ? '0.8' : (red * 0.42).toFixed(2); fresh = Math.max(0, fresh - dt)
      put('left', String(hunt.left)); put('most', `/${hunt.guns.rounds}`); name('ammo', 'low', hunt.left <= hunt.guns.rounds * 0.2); name('ammo', 'new', fresh > 0); bar('mine', hunt.armour(e)); if ((slow -= dt) > 0) return; slow = 0.1
      const soon = Math.ceil(HUNT.free - race.t); put('fill', soon > 0 ? `Guns are free in ${soon}` : !used ? (ctx.input.device === 'pad' ? 'Hold the right bumper to fire' : 'Hold F or the left mouse button') : fresh > 0 ? 'Full again' : `Full again in ${Math.max(10, Math.round(hunt.guns.togo(e) / 10) * 10)} m`)
      put('how', out ? 'Out, back in a moment' : 'Armour')
    },
  }
}
