import { clamp, mix, noise, Rng, shade, smooth, TAU, THREE, toColor } from '@ploot/engine'
import { windmill, lighthouse, observatory, house, balloon, boat, seaArch, sunRing, gantry, stand } from './landmarks.js'
import { hangPosters } from './posters.js'

// Puts the landmarks, plants and moving bits around the course. Every corner has
// something of its own, so a player always knows where they are.

export function buildScenery(ctx, track, land, c) {
  const { world, scene, theme } = ctx, moving = [], rng = new Rng(20), { main } = track
  /** A place beside the road: point number (see POINTS), metres from the middle, left is positive. */
  const by = (key, side, lift = 0) => { const s = track.s(key), p = main.point(s, 0), yaw = main.heading(s), x = p.x + Math.cos(yaw) * side, z = p.z - Math.sin(yaw) * side; return { x, z, yaw, road: p.y, y: land.height(x, z) + lift } }
  const put = (draw, p, turn, scale = 1) => world.piece('landmark', draw, [], { at: [p.x, p.y, p.z], turn, scale, collide: false })
  const loose = (draw, p, turn, scale = 1) => world.piece('moving part', draw, [], { at: [p.x, p.y, p.z], turn, scale, collide: false, dynamic: true }).object, far = (o) => { o.traverse((m) => { m.castShadow = false }); return o }
  const pal = { ...c, main: toColor(theme.primary), trim: mix(theme.secondary, '#ffffff', 0.25), glow: toColor(theme.accent), roof: mix(theme.primary, '#d9734f', 0.4), dark: shade(mix(theme.primary, '#3d3a4c', 0.8), -0.1), pane: '#ffd89a', leaf: mix(theme.ground, '#4c7d46', 0.62) }
  world.palette.leaf.copy(pal.leaf)

  // 0 to 2: the harbour straight.
  { const p = by(0, 0); put((s) => gantry(s, pal, track.width + 5), { ...p, y: p.road }, p.yaw) }
  for (const [i, key] of [0.35, 0.85, 1.35].entries()) { const p = by(key, -15.5); put((s) => stand(s, pal, i), { ...p, y: p.road - 0.4 }, p.yaw + Math.PI / 2) }
  for (const key of [0.5, 1, 1.5, 2, 22.4, 23, 23.7, 29.4, 30]) bunting(world, track, track.s(key), pal, key)
  for (const [x, z, turn, k, sail] of [[72, 141, 0.4, 1.3, 1], [38, 150, -0.5, 1.7, 1], [6, 139, 0.9, 1.1, 0], [-30, 152, 0.2, 1.9, 1], [-86, 160, -0.7, 2.2, 1], [112, 150, 1.2, 1.5, 1], [235, 60, 0.3, 2.4, 1], [-205, 40, 1, 2.3, 1], [-196, 78, 2, 1.8, 1]]) {
    const o = far(loose((s) => boat(s, pal, sail, x), { x, y: 0, z }, turn, k)), seed = x * 0.3
    moving.push((t) => { o.position.y = Math.sin(t * 0.9 + seed) * 0.16 - 0.05; o.rotation.z = Math.sin(t * 0.7 + seed) * 0.05; o.rotation.x = Math.sin(t * 0.8 + seed * 2) * 0.03 })
  }

  hangPosters(ctx, track, land)

  // 3 to 5: the lighthouse.
  {
    const x = -148, z = 106, y = land.height(x, z) - 0.2
    put((s) => lighthouse(s, pal), { x, y, z }, 0)
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 0.5, 60, 20, 1, true).translate(0, 30, 0).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: toColor('#fff0c0').multiplyScalar(0.5), transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }))
    beam.position.set(x, y + 25.2, z); beam.userData.ownMaterial = true; scene.add(beam)
    moving.push((t) => { beam.rotation.y = t * 0.45 })
  }

  // 6 and 7: a stone arch out at sea, with loose stacks along the coast.
  put((s) => seaArch(s, c, 1), { x: -196, y: -2, z: -22 }, 1.35)
  put((s) => seaArch(s, c, 4), { x: 212, y: -2, z: -40 }, 1.9, 0.75)
  for (const [x, z, h, seed] of [[-176, 20, 15, 3], [-186, -62, 22, 5], [-172, -84, 11, 8], [-30, -118, 14, 9], [-8, -104, 9, 11], [58, -140, 18, 12], [84, -148, 10, 14], [186, -96, 19, 15], [198, -10, 12, 17], [204, 18, 8, 18], [150, 150, 9, 21]]) put((s) => { s.rock([h * 0.62, h * 1.7, h * 0.56], { at: [0, h * 0.3, 0], seed, color: shade(c.rock, noise(seed, 1) * 0.1), surface: 'rock' }); s.puff([h * 0.3, h * 0.1, h * 0.27], { at: [0, h * 1.11, 0], seed, color: pal.leaf, surface: 'rock', detail: 2 }) }, { x, y: -2, z }, seed)

  // 8 to 11: windmill hill.
  for (const [x, z, k, turn] of [[-140, -114, 1.15, 0.75], [-104, -132, 1.35, 0.1], [-65, -123, 1.1, -0.45]]) {
    const y = land.height(x, z) - 0.2
    put((s) => windmill(s, pal), { x, y, z }, turn, k)
    const o = loose((s) => { s.cylinder(0.32, 0.26, 0.7, { rot: [Math.PI / 2, 0, 0], color: pal.dark }); for (let i = 0; i < 4; i++) s.group({ rot: [0, 0, (i / 4) * TAU] }, () => { s.box([0.16, 6.8, 0.14], { at: [0, 3.6, 0.1], color: pal.dark, round: 0.05, seg: 1 }); s.box([1.35, 5, 0.07], { at: [0.72, 4.2, 0.1], rot: [0, 0.16, 0], color: i % 2 ? pal.main : pal.trim, round: 0.03, seg: 1, shade: 0 }); for (let j = 0; j < 4; j++) s.box([1.4, 0.08, 0.12], { at: [0.72, 2.3 + j * 1.25, 0.1], rot: [0, 0.16, 0], color: pal.dark, round: 0.03, seg: 1 }) }) }, { x: x + Math.sin(turn) * 2.95 * k, y: y + 9.4 * k, z: z + Math.cos(turn) * 2.95 * k }, turn, k)
    moving.push((t) => { o.rotation.z = -t * (0.62 + k * 0.1) - x })
  }

  // 13: the star dome on the inside hill.
  { const p = by(13, -30); put((s) => observatory(s, pal), { ...p, y: p.y - 0.4 }, p.yaw + Math.PI / 2 - 0.2, 1.15) }

  // 17: the sun ring over the gorge, and the waterfall at its end.
  {
    const g = land.gorge, yaw = Math.atan2(g.fx, g.fz)
    put((s) => sunRing(s, pal, 12.5), { x: g.x, y: g.y + 5.2, z: g.z }, yaw)
    const fall = waterfall(theme, 13, 19), back = g.head - 3.5
    fall.position.set(g.x - g.fz * back + g.fx * back * 0.18, g.y + 1.2 - 9.5, g.z + g.fx * back + g.fz * back * 0.18); fall.rotation.y = yaw - Math.PI / 2 + Math.PI
    scene.add(fall); moving.push((t) => { fall.material.uniforms.uTime.value = t })
    const foam = new THREE.Vector3(fall.position.x + g.fz * 1.5, 0.5, fall.position.z - g.fx * 1.5); let wait = 0
    moving.push((t, dt) => { if ((wait -= dt) < 0) { wait = 0.22; ctx.fx.burst({ at: foam, count: 3, radius: 5, dir: { x: 0, y: 1, z: 0 }, spread: 0.7, color: '#ffffff', speed: 2.2, size: 1.5, grow: 2.2, shape: 'smoke', life: 2, alpha: 0.28, gravity: 0.3, drag: 1 }) } })
  }

  // 18 to 20: the sea gallery. Its beams throw stripes of shade over the road.
  for (let s = track.s(18.75), end = track.s(20.25); s < end; s += 6.2) {
    const p = main.point(s), yaw = main.heading(s), i = main.at(Math.round(s / main.step)), L = main.half + main.left[i] + 1.7, R = main.half + main.right[i] + 1.7
    world.piece('gallery', (k) => {
      const w = L + R, mid = (L - R) / 2
      for (const x of [L, -R]) { k.lathe([[0.62, -3], [0.62, 0.3], [0.44, 0.44], [0.38, 5.2], [0.6, 5.55], [0.62, 5.75]], { at: [x, 0, 0], color: pal.trim, seg: 10, shade: 0.2 }); k.lathe([[0.5, 0.44], [0.52, 0.6], [0.44, 0.72]], { at: [x, 0, 0], color: pal.main, seg: 10 }) }
      k.box([w + 2, 0.75, 1.15], { at: [mid, 6.1, 0], color: pal.trim, round: 0.18, seg: 1 })
      k.box([w + 2.4, 0.22, 1.5], { at: [mid, 6.55, 0], color: pal.roof, round: 0.09, seg: 1 })
      k.ball(0.22, { at: [mid, 5.5, 0], color: pal.pane, glow: 2.4, seg: 10 })
      for (const x of [L, -R]) k.box([0.75, 0.55, 6.4], { at: [x, 6.1, 3.1], color: pal.trim, round: 0.16, seg: 1 })
    }, [], { at: [p.x, p.y, p.z], turn: yaw, collide: false })
  }

  // 21 to 25: the village. Houses fill every free spot around the bend and the alley.
  const homes = []
  for (let tries = 0; homes.length < 26 && tries < 1400; tries++) {
    const x = rng.range(88, 172), z = rng.range(-2, 92), d = track.outside(x, z), nearS = track.near.s
    if (d < 5.4 || d > 26 || homes.some((h) => (h[0] - x) ** 2 + (h[1] - z) ** 2 < 88) || track.delta(track.s(20.3), nearS) < 0 || track.delta(track.s(25.6), nearS) > 0) continue
    const y = land.height(x, z)
    if (y < 5 || [[5, 5], [5, -5], [-5, 5], [-5, -5]].some(([a, b]) => Math.abs(land.height(x + a, z + b) - y) > 1.3)) continue
    const q = main.locate(x, z, -1, {}), face = Math.atan2(main.x[q.i] - x, main.z[q.i] - z)
    homes.push([x, z]); put((s) => house(s, pal, homes.length), { x, y: y - 0.5, z }, Math.round(face / (Math.PI / 4)) * (Math.PI / 4) + rng.range(-0.1, 0.1), rng.range(0.92, 1.2))
  }

  // 26 to 28: hot-air balloons over the bowl.
  for (const [i, [x, y, z, k]] of [[214, 13, 112, 1.25], [176, 27, 96, 0.9], [214, 34, 60, 1.05], [-60, 58, -170, 1.6], [60, 48, 20, 1.2]].entries()) {
    const o = far(loose((s) => balloon(s, pal, i), { x, y, z }, i, k))
    moving.push((t) => { o.position.y = y + Math.sin(t * 0.35 + i * 2) * 1.3; o.position.x = x + Math.sin(t * 0.2 + i) * 1.6; o.rotation.y = t * 0.05 + i })
  }

  // ---- Plants and stones -----------------------------------------------------
  const box = [-172, -146, 224, 142], free = (gap) => (x, z) => track.outside(x, z) < gap || land.height(x, z) < 1.6 || land.cut(x, z) > 0.02
  const near = (x, z, r) => homes.some((h) => (h[0] - x) ** 2 + (h[1] - z) ** 2 < r * r) || Math.hypot(x + 148, z - 106) < 9 || Math.hypot(x - by13.x, z - by13.z) < 13, by13 = by(13, -30)
  const slope = (x, z) => Math.abs(land.height(x + 1.5, z) - land.height(x - 1.5, z)) + Math.abs(land.height(x, z + 1.5) - land.height(x, z - 1.5))
  const grows = (gap, homesGap, steep) => { const a = free(gap); return (x, z) => a(x, z) || near(x, z, homesGap) || slope(x, z) > steep }
  const inStand = (x, z) => z > 86 && x > -20 && x < 62
  const cypress = (s, seed) => { const r = new Rng(seed), h = 7.5 + r.range(-1, 1.6); s.cylinder(0.16, 0.12, 1.2, { at: [0, 0.5, 0], color: '#7a523c', surface: 'leaf', seg: 5 }); s.lathe([[0, 0.6], [0.6, 0.95], [0.86, 2.2], [0.72, h * 0.5], [0.42, h * 0.78], [0, h]], { color: shade(mix(pal.leaf, '#1f4d3c', 0.5), r.range(-0.05, 0.05)), surface: 'leaf', seg: 9, shade: 0.45, rough: 0.95 }) }
  const olive = (s, seed) => { const r = new Rng(seed * 3), g = shade(mix(pal.leaf, '#8d9c62', 0.35), r.range(-0.06, 0.06)); s.tube([[0, -0.2, 0], [0.2, 0.9, 0.1], [-0.1, 1.9, 0]], (t) => 0.26 - t * 0.12, { color: '#84624a', seg: 5, steps: 3, surface: 'leaf' }); s.puff([3.4, 2.3, 3.2], { at: [0, 2.9, 0], seed, color: g, surface: 'leaf', detail: 2, shade: 0.45 }); s.puff([2, 1.5, 2], { at: [1.1, 2.4, 0.6], seed: seed + 4, color: shade(g, 0.06), surface: 'leaf', detail: 1, shade: 0.4 }) }
  const off = (a, b) => (x, z) => a(x, z) || b(x, z)
  world.scatter(cypress, { count: 120, variants: 1, area: box, gap: 4.2, scale: [0.75, 1.35], seed: 5, collide: false, avoid: off(grows(3, 6, 2.4), inStand) })
  world.scatter(olive, { count: 100, variants: 1, area: box, gap: 5.4, scale: [0.7, 1.3], seed: 8, collide: false, avoid: off(grows(4, 7, 2), inStand) })
  const bloom = [mix(pal.main, '#ff9db0', 0.45), mix(pal.trim, '#ffd76b', 0.5), mix(theme.sky, '#c79af0', 0.6)]
  world.scatter((s, seed) => { const r = new Rng(seed * 11); s.puff([1.6, 0.95, 1.5], { at: [0, 0.35, 0], seed, color: shade(pal.leaf, r.range(-0.05, 0.08)), surface: 'leaf', detail: 1, shade: 0.4 }); for (let i = 0; i < 7; i++) { const a = r.range(0, TAU), q = r.range(0.2, 0.75); s.ball(0.13, { at: [Math.sin(a) * q, 0.8 - q * 0.45, Math.cos(a) * q], color: bloom[i % 3], seg: 4, surface: 'leaf', shade: 0 }) } }, { shadow: false, variants: 1, count: 260, area: box, gap: 1.6, scale: [0.6, 1.3], seed: 13, collide: false, avoid: (x, z) => { const d = track.outside(x, z); return d < 1.3 || d > 13 || land.height(x, z) < 1.6 || land.cut(x, z) > 0.02 || near(x, z, 5) } })
  world.scatter((s, seed) => s.rock([2.4, 1.7, 2.1], { at: [0, 0.35, 0], seed, detail: 1, color: shade(c.rock, noise(seed, 5) * 0.12), surface: 'rock' }), { variants: 1, shadow: false, count: 90, area: box, gap: 4, scale: [0.5, 1.5], seed: 17, collide: false, avoid: grows(2.4, 6, 9) })
  // Big blocks give the cliffs an edge.
  world.scatter((s, seed) => s.rock([8.5, 6.5, 7], { seed: seed + 30, detail: 2, rugged: 1.35, color: shade(c.rock, noise(seed, 9) * 0.1), surface: 'rock' }), { count: 130, area: [-190, -165, 236, 165], gap: 6.5, scale: [0.5, 1.4], seed: 23, collide: false, variants: 1, shadow: false, avoid: (x, z) => { const y = land.height(x, z), d = track.outside(x, z); return y < -2.5 || d < 6.5 || slope(x, z) < 3.2 || track.near.y - y < 5 || land.inLoop(x, z) } })
  world.scatter((s, seed) => { s.rock([3.2, 2, 3], { seed: seed + 60, detail: 1, color: shade(c.rock, -0.16), surface: 'rock' }) }, { count: 130, variants: 1, shadow: false, area: [-190, -165, 240, 165], gap: 3, scale: [0.5, 1.8], seed: 29, collide: false, y: 0, avoid: (x, z) => { const y = land.height(x, z); return y > 0.4 || y < -4.6 } })
  fields(world, track, land, pal, homes)
  // Tufts right behind the rails make the speed visible.
  world.grass({ count: 1500, area: box, height: 0.75, color: shade(mix(theme.ground, pal.leaf, 0.35), 0.06), avoid: (x, z) => { const d = track.outside(x, z); return d < 0.7 || d > 7 || land.cut(x, z) > 0.02 } })
  world.horizon({ kind: 'hills', distance: 520, height: 46, count: 13, color: mix(mix(theme.sky, theme.fog, 0.5), c.rock, 0.3), seed: 6 })
  return { update(t, dt) { for (const m of moving) m(t, dt) } }
}

const steep = (land, x, z) => Math.abs(land.height(x + 3, z) - land.height(x - 3, z)) + Math.abs(land.height(x, z + 3) - land.height(x, z - 3)) > 3.4

/** Vineyards on the gentle slopes beside the road. */
function fields(world, track, land, pal, homes) {
  const rng = new Rng(77), { main } = track
  for (const [key, side, rows, length] of [[2.7, -15, 7, 26], [5.2, -14, 6, 22], [9.6, -15, 6, 24], [15.6, 14, 6, 20], [19.6, -15, 6, 26], [28.8, -16, 5, 20], [3.9, -26, 6, 22]]) {
    const s = track.s(key), p = main.point(s), yaw = main.heading(s), fx = Math.sin(yaw), fz = Math.cos(yaw)
    for (let r = 0; r < rows; r++) {
      const list = []
      for (let a = -length / 2; a <= length / 2; a += 2.6) { const off = side + Math.sign(side) * r * 2.7, x = p.x + fz * off + fx * a, z = p.z - fx * off + fz * a; if (track.outside(x, z) > 3 && land.height(x, z) > 2 && !steep(land, x, z) && !land.cut(x, z) && !homes.some((h) => (h[0] - x) ** 2 + (h[1] - z) ** 2 < 40)) list.push([x, land.height(x, z), z]) }
      if (list.length) world.piece('vines', (k) => list.forEach(([x, y, z], i) => { const dx = x - p.x, dz = z - p.z; k.puff([1.15, 1.25, 2.9], { at: [dx, y - p.y + 0.62, dz], rot: [0, yaw, 0], seed: r * 7 + i, lumps: 7, detail: 1, color: shade(mix(pal.leaf, '#8fa83c', 0.35), rng.range(-0.05, 0.06)), surface: 'leaf', shade: 0.5 }) }), [], { at: [p.x, p.y, p.z], collide: false })
    }
  }
}

/** Strings of little flags from one side of the road to the other. */
function bunting(world, track, s, pal, seed) {
  const { main } = track, i = main.at(Math.round(s / main.step)), a = main.half + main.left[i] + 0.9, b = -(main.half + main.right[i] + 0.9), p = main.point(s), bank = main.bank[i]
  world.piece('bunting', (k) => {
    for (const x of [a, b]) { k.cylinder(0.09, 0.07, 6.4, { at: [x, 2.7 + x * bank, 0], color: pal.dark, seg: 7 }); k.ball(0.16, { at: [x, 5.95 + x * bank, 0], color: pal.glow, glow: 1.8, seg: 8 }) }
    const n = 15, y = (t) => 5.8 + lerpBank(a, b, t) * bank - Math.sin(t * Math.PI) * 0.9
    k.tube(Array.from({ length: 7 }, (_, q) => [a + (b - a) * (q / 6), y(q / 6), 0]), 0.025, { color: pal.dark, seg: 4, steps: 12 })
    for (let q = 1; q < n; q++) { const t = q / n, g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-0.3, 0, 0, 0.3, 0, 0, 0, -0.72, 0.06, 0.3, 0, 0, -0.3, 0, 0, 0, -0.72, 0.06], 3)); k.geometry(g, { at: [a + (b - a) * t, y(t), 0], color: [pal.main, pal.trim, pal.glow][(q + Math.round(seed)) % 3], shade: 0 }) }
  }, [], { at: [p.x, p.y, p.z], turn: main.heading(s), collide: false })
}
const lerpBank = (a, b, t) => a + (b - a) * smooth(clamp(t))

function waterfall(theme, w, h) {
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uTime: { value: 0 }, uA: { value: mix('#ffffff', theme.fog, 0.18) }, uB: { value: mix(theme.sky, '#bfeef2', 0.6) } },
    vertexShader: 'varying vec2 vU; void main(){ vU = uv; vec3 p = position; p.z += sin(uv.x * 9.) * .35 + (1. - uv.y) * (1. - uv.y) * -1.4; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }',
    fragmentShader: `varying vec2 vU; uniform float uTime; uniform vec3 uA, uB;
      float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1., 0.)), f.x), mix(h(i + vec2(0., 1.)), h(i + vec2(1.)), f.x), f.y); }
      void main(){ float y = vU.y + (1. - vU.y) * .2, a = n(vec2(vU.x * 22., y * 3.2 + uTime * 1.5)), b = n(vec2(vU.x * 52., y * 7. + uTime * 2.6));
        float s = a * .6 + b * .4, edge = smoothstep(0., .14, vU.x) * smoothstep(1., .86, vU.x);
        gl_FragColor = vec4(mix(uB, uA * 1.15, smoothstep(.3, .75, s)), edge * (.62 + s * .38)); 
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h, 20, 12), m)
}
