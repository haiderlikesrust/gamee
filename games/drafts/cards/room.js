import { ROWS } from './layout.js'
import { clamp, sculpt, THREE } from '@coinop/engine'

// The inn at night: a heavy table in lamplight, a room that is mostly dark behind it. One lamp
// throws the shadows, the hearth and the window only tint the edges of things.
// One unit is the width of a card, about eight centimetres.

export const TABLE = { half: 9, back: -5.3, front: 6.4 }
const LAMP = new THREE.Vector3(-3.4, 7.4, -1.5)

/** Boards from a photograph. relief holds roughness, height and shade in red, green and blue. */
function boards(ctx, { tint, rough = [0.35, 0.75], bump = 2.2 }) {
  const map = ctx.texture('assets/planks.webp'), relief = ctx.texture('assets/planks-relief.webp', { color: false })
  map.anisotropy = relief.anisotropy = 8
  const m = new THREE.MeshStandardMaterial({ map, roughnessMap: relief, bumpMap: relief, bumpScale: bump, color: tint, metalness: 0 })
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader
      .replace('#include <roughnessmap_fragment>', `vec3 relief = texture2D(roughnessMap, vRoughnessMapUv).rgb; float roughnessFactor = mix(${rough[0].toFixed(2)}, ${rough[1].toFixed(2)}, relief.r); diffuseColor.rgb *= mix(.35, 1., relief.b);`)
      .replace('#include <bumpmap_pars_fragment>', `uniform sampler2D bumpMap; uniform float bumpScale;
        vec2 dHdxy_fwd(){ vec2 a = dFdx(vBumpMapUv), b = dFdy(vBumpMapUv); float h = bumpScale * texture2D(bumpMap, vBumpMapUv).g; return vec2(bumpScale * texture2D(bumpMap, vBumpMapUv + a).g - h, bumpScale * texture2D(bumpMap, vBumpMapUv + b).g - h); }
        vec3 perturbNormalArb(vec3 p, vec3 n, vec2 d, float f){ vec3 sx = normalize(dFdx(p.xyz)), sy = normalize(dFdy(p.xyz)); vec3 r1 = cross(sy, n), r2 = cross(n, sx); float det = dot(sx, r1) * f; vec3 g = sign(det) * (d.x * r1 + d.y * r2); return normalize(abs(det) * n - g); }`)
  }
  m.customProgramCacheKey = () => `boards${rough.join()}`
  return m
}

/** Box with the grain running along x, or along z with `along` 'z'. tile is how many units one photograph covers. */
function slab(w, h, d, material, at, { tile = 8.6, along = 'x' } = {}) {
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, p = g.attributes.position, n = g.attributes.normal
  for (let i = 0; i < uv.count; i++) { const x = p.getX(i) + at[0], y = p.getY(i) + at[1], z = p.getZ(i) + at[2], [a, b] = Math.abs(n.getY(i)) > 0.5 ? [z, x] : Math.abs(n.getZ(i)) > 0.5 ? [y, x] : [y, z]; if (along === 'x') uv.setXY(i, a / tile, b / tile); else uv.setXY(i, b / tile, a / tile) }
  const m = new THREE.Mesh(g, material)
  m.position.set(...at)
  m.castShadow = m.receiveShadow = true
  return m
}

/** Lines burnt into the wood where the cards go. */
function burntLines() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 768
  const g = c.getContext('2d'), u = 1024 / 9
  g.translate(512, 384); g.lineJoin = 'round'
  const line = (w, a) => { g.lineWidth = w; g.strokeStyle = `rgba(14,7,3,${a})` }
  for (const row of ROWS) {
    const z = row * u
    for (const [grow, w, a] of [[0.12, 5, 0.75], [0.2, 2, 0.5]]) { line(w, a); g.beginPath(); g.roundRect((-2.94 - grow) * u, z - (0.74 + grow) * u, (5.88 + grow * 2) * u, (1.48 + grow * 2) * u, 26); g.stroke() }
    for (const k of [-1, 1]) { line(3, 0.6); g.beginPath(); g.arc(k * 3.42 * u, z, 0.16 * u, 0, 7); g.stroke(); g.beginPath(); g.arc(k * 3.42 * u, z, 0.05 * u, 0, 7); g.stroke(); for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.283; g.beginPath(); g.moveTo(k * 3.42 * u + Math.cos(a) * 0.2 * u, z + Math.sin(a) * 0.2 * u); g.lineTo(k * 3.42 * u + Math.cos(a) * 0.27 * u, z + Math.sin(a) * 0.27 * u); g.stroke() } }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8
  const m = new THREE.Mesh(new THREE.PlaneGeometry(9, 6.75), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false }))
  m.rotation.x = -Math.PI / 2; m.position.y = 0.004; m.renderOrder = 1
  return m
}

const IRON = '#2b2826', BRASS = '#b58a44'

/** The lamp that stands at the far left corner of the table. Its flame is the light of the game. */
function lampModel(brass) {
  const s = sculpt(), g = { color: brass, metal: 0.85, rough: 0.32 }
  s.lathe([[0, 0], [0.62, 0], [0.66, 0.06], [0.6, 0.14], [0.42, 0.2], [0.36, 0.3], [0.5, 0.42], [0.52, 0.62], [0.4, 0.78], [0.22, 0.84], [0, 0.84]], { ...g, seg: 30 })
  s.lathe([[0.26, 0.82], [0.32, 0.86], [0.32, 0.94], [0.2, 0.98]], { ...g, seg: 24 }); s.torus(0.33, 0.03, { at: [0, 0.95, 0], ...g, seg: 26 })
  s.capsule(0.03, 0.16, { at: [0.4, 0.9, 0], rot: [0, 0, 1.57], ...g }); s.cylinder(0.08, 0.08, 0.03, { at: [0.5, 0.9, 0], rot: [0, 0, 1.57], ...g })
  s.mirror((k) => s.tube([[k * 0.36, 0.92, 0], [k * 0.62, 1.25, 0], [k * 0.6, 1.9, 0], [k * 0.3, 2.36, 0], [0, 2.5, 0]], 0.024, { ...g, seg: 7 }))
  s.lathe([[0.2, 2.18], [0.3, 2.22], [0.24, 2.36], [0.1, 2.44], [0, 2.46]], { ...g, seg: 20 })
  return s.mesh()
}
function lampFlame() {
  const m = sculpt().loft([{ at: [0, 0, 0], w: 0.05 }, { at: [0, 0.12, 0], w: 0.095 }, { at: [0, 0.3, 0], w: 0.07 }, { at: [0, 0.5, 0], w: 0.012 }], { color: '#ffca7a', glow: 9, seg: 12 }).mesh()
  m.position.y = 1.04; m.traverse((o) => { o.castShadow = false })
  return m
}
function lampGlass() {
  const p = [[0.2, 0.98], [0.3, 1.12], [0.32, 1.34], [0.24, 1.66], [0.18, 1.95], [0.19, 2.2]].map(([r, y]) => new THREE.Vector2(r, y))
  return new THREE.Mesh(new THREE.LatheGeometry(p, 28), new THREE.MeshStandardMaterial({ color: '#ffdca8', emissive: '#ff9a3c', emissiveIntensity: 0.35, transparent: true, opacity: 0.16, roughness: 0.08, metalness: 0, side: THREE.DoubleSide, depthWrite: false }))
}

/** Beams, shelves with bottles, a window and the hearth. Far away and dark, so it stays simple. */
function backWall(ctx) {
  const g = new THREE.Group(), s = sculpt(), wood = '#2c1d13', dark = '#1a120d'
  for (const x of [-15, -7.6, 7.6, 15]) s.box([1.1, 36, 1], { at: [x, 11, -15.6], color: wood, rough: 0.9 })
  for (const y of [11.4, -1.6]) s.box([44, 1.1, 1.1], { at: [0, y, -15.5], color: wood, rough: 0.9 })
  for (let i = -3; i <= 3; i++) s.box([0.9, 0.9, 26], { at: [i * 6, 25, -4], color: dark, rough: 0.95 })
  // Shelves on the right of the window.
  for (const y of [2.6, 5.2, 7.8]) { s.box([11, 0.22, 1.6], { at: [1.6, y, -15], color: wood, rough: 0.85 }); for (let i = 0; i < 15; i++) { const x = -3.4 + i * 0.72 + Math.sin(i * 7 + y) * 0.14, h = 0.9 + ((i * 5 + y * 3) % 4) * 0.24, c = ['#28402c', '#4a2c18', '#5a5648', '#3a2430', '#1f3038'][Math.floor(i * 1.7 + y) % 5]; if (Math.sin(i * 3.1 + y * 5) < -0.55) continue; s.lathe([[0, 0], [0.24, 0], [0.25, h * 0.55], [0.1, h * 0.76], [0.09, h], [0.12, h + 0.02], [0, h + 0.02]], { at: [x, y + 0.11, -14.9], color: c, rough: 0.16, metal: 0.1, seg: 10 }) } }
  // Window frame.
  for (const x of [-13.6, -11.2, -8.8]) s.box([0.24, 6.2, 0.4], { at: [x, 6, -15], color: wood }); for (const y of [2.9, 5, 7.1, 9.1]) s.box([5, 0.24, 0.4], { at: [-11.2, y, -15], color: wood }); s.box([5.6, 0.3, 1.2], { at: [-11.2, 2.8, -14.8], color: wood })
  // Hearth.
  s.box([1.3, 7, 2.4], { at: [9.4, 0.5, -14.6], color: '#4a4038', surface: 'cobble', rough: 0.95 }); s.box([1.3, 7, 2.4], { at: [14.6, 0.5, -14.6], color: '#4a4038', surface: 'cobble', rough: 0.95 }); s.box([7.6, 1.2, 2.8], { at: [12, 4.4, -14.5], color: wood, rough: 0.85 })
  for (let i = 0; i < 5; i++) s.capsule(0.28, 2.6, { at: [12 + (i - 2) * 0.35, -2.3 + (i % 2) * 0.5, -14.6], rot: [0, 0.4 * i, 1.4], color: '#1a100b' })
  g.add(s.mesh())
  const plaster = ctx.texture('assets/plaster.webp'); plaster.repeat.set(4, 2)
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(60, 30), new THREE.MeshStandardMaterial({ map: plaster, color: '#6a5a48', roughness: 0.95 })); wall.position.set(0, 4, -16); g.add(wall)
  for (const k of [-1, 1]) { const side = new THREE.Mesh(wall.geometry, wall.material); side.position.set(k * 17.5, 4, 13); side.rotation.y = -k * Math.PI / 2; g.add(side) }
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(5, 6.2), new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uDay: { value: 0 } }, vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec2 v; uniform float uTime, uDay; float h(float n){ return fract(sin(n) * 43758.5); }
      void main(){ vec3 c = mix(vec3(.018, .03, .055), vec3(.05, .085, .15), v.y); c = mix(c, mix(vec3(.95, .42, .16), vec3(.2, .27, .42), smoothstep(.05, .8, v.y)), uDay * uDay); float m = length((v - vec2(.66, .74 - uDay * .8)) * vec2(1., 1.24)); c += vec3(.5, .62, .8) * (smoothstep(.075, .06, m) * .55 + exp(-m * 7.) * .16);
        float wet = 1. - smoothstep(.4, 1., uDay);
        for (int i = 0; i < 26; i++) { float f = float(i), x = h(f), s = .02 + h(f + 9.) * .05, y = fract(h(f + 3.) - uTime * s); float d = length((v - vec2(x + sin(y * 30. + f) * .004, y)) * vec2(1.6, 1.)); c += vec3(.16, .22, .3) * wet * smoothstep(.011, .003, d); float t = smoothstep(.004, .0, abs(v.x - x - sin(v.y * 30. + f) * .004)) * step(y, v.y) * smoothstep(.35, 0., v.y - y); c += vec3(.02, .03, .045) * wet * t; }
        gl_FragColor = vec4(c * 1.5, 1.); }`,
  }))
  pane.position.set(-11.2, 6, -15.3); g.add(pane)
  const ember = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 4.4), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: pane.material.uniforms, vertexShader: pane.material.vertexShader,
    fragmentShader: `varying vec2 v; uniform float uTime; float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); } float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1., 0.)), f.x), mix(h(i + vec2(0., 1.)), h(i + vec2(1.)), f.x), f.y); }
      void main(){ vec2 p = v; float w = 1. - abs(p.x - .5) * 2.2, f = n(vec2(p.x * 5., p.y * 3.5 - uTime * 1.9)) * .6 + n(vec2(p.x * 11., p.y * 7. - uTime * 3.1)) * .4; float k = clamp(w * 1.25 - p.y * 1.35 + f * .75 - .25, 0., 1.); gl_FragColor = vec4(mix(vec3(1.4, .22, .03), vec3(3.4, 1.7, .5), k) * k * k * 1.7, 1.); }`,
  }))
  ember.position.set(12, -0.4, -14.2); g.add(ember)
  g.traverse((o) => { o.castShadow = false })
  return { group: g, uniforms: pane.material.uniforms }
}

export function makeRoom(ctx) {
  const { scene, sky } = ctx
  sky.set({ sky: '#0c0f16', horizon: '#0d0b0a', ground: '#0c0806', fog: 0, clouds: 0 })
  sky.sun.visible = false
  sky.hemi.color.set('#5a6a8c'); sky.hemi.groundColor.set('#3a2213'); sky.hemi.intensity = 0.42
  scene.environmentIntensity = 0.16
  Object.assign(ctx.renderer.post, { vignette: 0.46, exposure: 0.86, saturation: 0.88, contrast: 0.3, bloom: 0.42, ao: 0.85 })
  ctx.renderer.post.lift.set(0.05, 0.05, 0.08)

  const room = new THREE.Group(); scene.add(room)
  const oak = boards(ctx, { tint: '#9a6540' }), depth = TABLE.front - TABLE.back, mid = (TABLE.front + TABLE.back) / 2
  room.add(slab(TABLE.half * 2, 0.62, depth, oak, [0, -0.31, mid]))
  // Boards across the ends hold the long ones together.
  for (const k of [-1, 1]) room.add(slab(1.15, 0.7, depth + 0.24, boards(ctx, { tint: '#7d4f31' }), [k * (TABLE.half + 0.5), -0.31, mid], { along: 'z' }))
  const iron = sculpt()
  for (const k of [-1, 1]) for (const z of [TABLE.back + 0.5, TABLE.front - 0.5]) { iron.box([2.6, 0.05, 0.62], { at: [k * (TABLE.half - 0.2), 0.045, z], color: IRON, metal: 0.8, rough: 0.5, round: 0.02 }); for (const x of [-1, -0.35, 0.3, 1]) iron.ball([0.09, 0.05, 0.09], { at: [k * (TABLE.half - 0.2) + x, 0.08, z], color: IRON, metal: 0.85, rough: 0.35, seg: 10 }) }
  for (const k of [-1, 1]) iron.box([1.1, 9, 1.1], { at: [k * 7.4, -5.1, TABLE.back + 1], color: '#3a2416' })
  room.add(iron.mesh())
  room.add(burntLines())
  room.add(slab(70, 0.4, 50, boards(ctx, { tint: '#4a3324', rough: [0.6, 0.95] }), [0, -9.6, -4], { tile: 13, along: 'z' }))
  const wall = backWall(ctx); room.add(wall.group)

  // Light. The lamp is the only one that throws shadows.
  const lamp = new THREE.SpotLight('#ffcb94', 1, 46, 1.12, 0.75, 1.6); lamp.position.copy(LAMP); lamp.target.position.set(0.9, 0, 0.5); lamp.castShadow = true
  lamp.shadow.mapSize.setScalar(ctx.renderer.touch ? 1024 : 2048); lamp.shadow.bias = -0.0005; lamp.shadow.normalBias = 0.02; lamp.shadow.radius = 3; lamp.shadow.camera.near = 1.5; lamp.shadow.camera.far = 30
  const hearth = new THREE.PointLight('#ff9654', 1, 30, 1.5); hearth.position.set(9.5, 1.8, -9)
  // The flame of the lamp itself, for the faces across the table.
  const flame = new THREE.PointLight('#ffc184', 1, 20, 1.4); flame.position.set(-4.6, 4.6, -1.6)
  const moon = new THREE.DirectionalLight('#6f95d8', 0.5); moon.position.set(-9, 7, -12)
  scene.add(lamp, lamp.target, flame, hearth, moon, moon.target)

  let model = null, gilded = null
  const glass = lampGlass(), stand = new THREE.Group(); stand.position.set(-5.7, 0, -3.5); stand.scale.setScalar(1.12); const fire = lampFlame(); stand.add(glass, fire); scene.add(stand)
  const strength = ctx.num('lampPower')
  const night = moon.color.clone(), dawn = new THREE.Color('#ffb487')
  let t = 0, day = 0, dayGoal = 0, lit = 1, litGoal = 1
  return {
    lamp, stand,
    /** Brass for everyone, gold for the top rank. */
    gild(gold) { if (gold === gilded) return; gilded = gold; if (model) { model.removeFromParent(); model.traverse((o) => o.geometry?.dispose()) } model = lampModel(gold ? '#f0c04e' : BRASS); model.traverse((o) => { o.castShadow = false }); stand.add(model) },
    /** How late it is behind the window, 0 is midnight and 1 the morning, and how bright the lamp burns, 0 to 1. now skips the change. */
    hour(late, lamp = 1, now = false) { dayGoal = late; litGoal = lamp; if (now) { day = late; lit = lamp } },
    update(dt) {
      t += dt; wall.uniforms.uTime.value = t
      day += clamp(dayGoal - day, -dt * 0.3, dt * 0.3); lit += clamp(litGoal - lit, -dt * 0.7, dt * 0.7)
      wall.uniforms.uDay.value = day; moon.color.lerpColors(night, dawn, day * day); moon.intensity = 0.5 + day * day * 1.6
      fire.scale.set(lit, lit * (1 + Math.sin(t * 9.7) * 0.05), lit); fire.visible = lit > 0.03; glass.material.emissiveIntensity = 0.35 * lit
      const flick = 1 + Math.sin(t * 11.3) * 0.012 + Math.sin(t * 7.1 + 1) * 0.016 + Math.sin(t * 2.3) * 0.02
      lamp.intensity = 205 * strength * flick * lit
      flame.intensity = 62 * strength * flick * lit
      hearth.intensity = 95 * strength * (1 + Math.sin(t * 9) * 0.1 + Math.sin(t * 5.3 + 2) * 0.12 + Math.sin(t * 13.7) * 0.06)
    },
  }
}
