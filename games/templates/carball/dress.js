import { effects, sparks, surface, THREE, toColor } from '@ploot/engine'
import { SKINS, skinParts } from './skins.js'

// What a match car has that a street car has not: two nozzles with fire in them, a wing, and a line of light in the colour of its side.

let parts = null
/** Shapes and materials are made once and shared by all cars. */
function shared(ctx, look) {
  if (parts?.ctx === ctx) return parts
  const nozzle = new THREE.LatheGeometry([[0.07, 0.16], [0.1, 0.16], [0.105, 0.02], [0.135, -0.16], [0.125, -0.165], [0.085, 0]].map(([r, y]) => new THREE.Vector2(r, y)), 18).rotateX(Math.PI / 2)
  const heat = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 2.2, 0.7), toneMapped: false })
  const jets = new Map(), jetOf = (fire = '') => { if (!jets.has(fire)) jets.set(fire, jetMaterial(look, fire)); return jets.get(fire) }
  const flame = new THREE.CylinderGeometry(0.02, 0.115, 1, 14, 6, true).rotateX(-Math.PI / 2).translate(0, 0, -0.5)
  const steel = surface('steel', { space: 'object', wear: 0.4 })
  return (parts = { ctx, nozzle, heat, jetOf, flame, steel })
}

/** The jet: white and blue at the mouth, amber at the end, with the bright knots of a real one. */
function jetMaterial(look, fire) {
  const jet = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false, toneMapped: false })
  jet.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uClock: look.uniforms.uClock, uFire: { value: new THREE.Vector4(...new THREE.Color(fire || '#fff'), fire ? 1 : 0) } })
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vJ; varying float vSide;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvJ = vec3(uv, position.x); { vec4 w = modelMatrix * vec4(position, 1.); vec3 n = normalize(mat3(modelMatrix) * vec3(position.xy, 0.)); vSide = abs(dot(n, normalize(cameraPosition - w.xyz))); }')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uClock; uniform vec4 uFire; varying vec3 vJ; varying float vSide;').replace('#include <map_fragment>', `
      float along = vJ.y, knots = .65 + .35 * sin(along * 34. - uClock * 3.), flick = .82 + .18 * sin(uClock * 71. + vJ.x * 9.) * sin(uClock * 43.);
      vec3 c = mix(vec3(.75, .9, 1.6), vec3(1.5, .62, .18), smoothstep(.02, .42, along)); c = mix(c, vec3(.9, .22, .05), smoothstep(.4, 1., along));
      // Another fire: as bright, in the colour of the skin, white at the mouth.
      c = mix(c, mix(vec3(1.1), uFire.rgb * 1.9, smoothstep(0., .3, along)) * mix(1., .45, along), uFire.w);
      diffuseColor.rgb = c * (pow(max(0., 1. - along), 1.7) * 3.2 * mix(1., knots, 1. - along) + .1 * (1. - along)) * flick * smoothstep(.05, .75, vSide);`)
  }
  jet.customProgramCacheKey = () => 'jet'
  return jet
}

/** Dresses a car. gold: nozzles nobody else has. skin: 1 to 9 from the shop, 0 is what everybody wears. */
export function dressCar(ctx, car, look, { gold = false, skin = 0 } = {}) {
  const p = shared(ctx, look), k = SKINS[Math.round(skin)] ?? SKINS[0], { group, top, back } = skinParts(k), body = car.model.body, extra = group.clone(), flames = [], own = car.home ? 1 : 0
  const metal = gold ? surface('steel', { tint: '#ffc65a', space: 'object', gloss: -0.2 }) : k.metal ? surface('steel', { tint: k.metal, space: 'object', wear: 0.4 }) : p.steel
  for (const x of [-0.42, 0.42]) {
    const n = new THREE.Mesh(p.nozzle, metal), h = new THREE.Mesh(new THREE.CircleGeometry(0.08, 14).rotateY(Math.PI), p.heat), f = new THREE.Mesh(p.flame, p.jetOf(k.fire))
    n.position.set(x, 0.4, -2.12); h.position.set(x, 0.4, -2.1); f.position.set(x, 0.4, -2.24); f.renderOrder = 8; f.visible = h.visible = false; f.userData.noBounce = true
    extra.add(n, h, f); flames.push(f, h)
  }
  const line = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.018, 0.02), look.sides[own]); line.position.set(0, top, back); line.userData.noBounce = true; extra.add(line)
  if (gold) { const strip = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.02, 0.05), metal); strip.position.set(0, top, back + 0.34); extra.add(strip) }
  body.add(extra)
  // Marks in the air behind it at full speed.
  const ends = [-0.8, 0.8].map((x) => { const e = new THREE.Object3D(); e.position.set(x, 0.62, -2.05); body.add(e); return e })
  car.gear = { extra, flames, ends, line, heat: 0, puff: 0 }
  return car
}

/** Fire, spray and sparks of a car, once per picture. near: how close it is to the eye, 1 is right here. */
export function dressFrame(ctx, car, near, dt) {
  const { gear: k } = car, hot = car.burning && !(car.wrecked > 0) ? 1 : 0
  k.heat += (hot - k.heat) * Math.min(1, dt * (hot ? 30 : 14))
  for (const f of k.flames) f.visible = k.heat > 0.04
  k.flames[0].scale.set(1, 1, 0.2 + k.heat * (1.5 + Math.random() * 0.5)); k.flames[2].scale.set(1, 1, 0.2 + k.heat * (1.5 + Math.random() * 0.5))
  if (near <= 0 || ctx.renderer.quality === 0) return
  const v = Math.abs(car.speed), S = effects(ctx).sprites
  k.puff += dt * near * (car.grounded && car.normal.y > 0.7 && v > 12 ? (v - 8) * 0.9 : 0)
  while (k.puff > 1) {
    k.puff--
    // Water that the wheels throw up behind the car.
    const s = S.next('smoke'), side = Math.random() < 0.5 ? -0.72 : 0.72, f = car.forward
    s.x = car.position.x - f.x * 1.6 + f.z * side; s.y = 0.18; s.z = car.position.z - f.z * 1.6 - f.x * side
    s.vx = car.velocity.x * 0.45 + (Math.random() - 0.5) * 2; s.vz = car.velocity.z * 0.45 + (Math.random() - 0.5) * 2; s.vy = 1 + Math.random() * 2
    s.size = 0.22; s.grow = 4.5; s.life = 0.42 + Math.random() * 0.25; s.alpha = 0.13; s.fadeIn = 0.03; s.drag = 2.4; s.lift = -1.5; s.floor = 0; s.color('#c9ced4', 0.1); S.put()
  }
}
const UP = new THREE.Vector3(0, 1, 0), A = new THREE.Vector3()
/** What is left when a car is wrecked: fire for a moment, smoke and hot metal. */
export function burst(ctx, at, color) {
  const S = effects(ctx).sprites, c = toColor(color)
  sparks(ctx, at, UP, 46, 1.5)
  for (let i = 0; i < 16; i++) { const s = S.next('smoke'), a = Math.random() * 6.283, v = 2 + Math.random() * 7; s.x = at.x; s.y = at.y + 0.3; s.z = at.z; s.vx = Math.cos(a) * v; s.vz = Math.sin(a) * v; s.vy = 1 + Math.random() * 5; s.size = 0.8; s.grow = 3.4; s.life = 0.9 + Math.random() * 0.8; s.alpha = 0.55; s.heat = i < 9 ? 1 : 0; s.cool = 0.22; s.drag = 2.6; s.rush = 3; s.floor = 0; s.color(i % 3 ? '#2c2c2e' : A.set(c.r, c.g, c.b) && c, 0.1); S.put() }
}
