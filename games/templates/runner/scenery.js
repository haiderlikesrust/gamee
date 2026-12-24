import { clamp, clayMaterial, damp, lerp, mix, Rng, Sculpt, shade, smooth, TAU, THREE } from '@ploot/engine'
import { colors } from './looks.js'
import { hangPosters } from './posters.js'

// The sky around the course: a sea of clouds that rises and turns into the
// storm, drifting clouds and islands far to the side, and the time of day.

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0)

/** Camps move the clock on. The first entry is the theme itself. */
const SKIES = [
  // The course runs along +Z, so a sun behind the shoulder lights the faces the player sees.
  { sunHeight: 0.82, sunTurn: 2.35 },
  { time: 'day', sky: '#5d97f2', horizon: '#e6cdf3', sunHeight: 0.6, sunTurn: 2.05, cloud: '#fff4f6' },
  { time: 'dusk', sky: '#6c78e6', horizon: '#ffa98c', sunHeight: 0.34, sunTurn: 1.45, cloud: '#ffd9cc' },
  { time: 'night', sky: '#22356f', horizon: '#6a78bd', sunHeight: 0.8, sunTurn: -2.3, cloud: '#aab4e6' },
  { time: 'dawn', sky: '#5fc0e6', horizon: '#ffc4c4', sunHeight: 0.4, sunTurn: -1.6, cloud: '#ffe9e6' },
]

function cloud(seed, wide, detail) {
  const s = new Sculpt(), rng = new Rng(seed)
  for (let i = 0; i < wide; i++) {
    const x = (i - (wide - 1) / 2) * 0.5, big = 1.05 - Math.abs(i - (wide - 1) / 2) * 0.24
    s.puff([big * 1.3, big * 0.95, big * 1.15], { at: [x, big * 0.12, rng.range(-0.28, 0.28)], seed: seed + i * 3, lumps: 9, detail, color: '#ffffff', shade: 0.3, rough: 1 })
  }
  return s.build()
}

export function createScenery(ctx, stock) {
  const { scene, theme, camera, sky, fx, audio } = ctx, C = colors(theme), rng = new Rng(77)
  const swarm = (geo, material, count) => { const m = new THREE.InstancedMesh(geo, material, count); m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(m); return m }

  // ---- The cloud sea ----------------------------------------------------------
  const SIZE = 330, N = 13, seaMat = clayMaterial(), seaA = swarm(cloud(5, 3, 3), seaMat, 85), seaB = swarm(cloud(23, 4, 3), seaMat, 85), puffs = []
  for (let i = 0; i < N * N; i++) { const big = rng.range(19, 33); puffs.push({ x: ((i % N) + rng.range(0.1, 0.9)) * SIZE / N, z: (Math.floor(i / N) + rng.range(0.1, 0.9)) * SIZE / N, y: rng.range(-4, 1.5) - big * 0.3, k: big, turn: rng.range(0, TAU), wave: rng.range(0, TAU), mesh: i % 2 ? seaA : seaB }) }
  const bed = new THREE.Mesh(new THREE.CircleGeometry(520, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff' }))
  scene.add(bed)

  // ---- Far cloud banks, always around the view ---------------------------------
  const farMat = clayMaterial(); farMat.fog = false
  const banks = swarm(cloud(41, 6, 3), farMat, 16), far = []
  for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU + rng.range(-0.12, 0.12), k = rng.range(55, 105); far.push({ x: Math.sin(a), z: Math.cos(a), d: rng.range(400, 520), y: rng.range(-46, 6) + (i % 3 === 0 ? 55 : 0), k, turn: a + rng.range(-0.3, 0.3), flat: rng.range(0.42, 0.62) }) }

  // ---- Clouds and islands beside the course -------------------------------------
  const midMat = clayMaterial(), mids = swarm(cloud(61, 5, 3), midMat, 16), drift = [], isles = []
  for (let i = 0; i < 16; i++) drift.push({ x: 0, y: 0, z: 0, k: 0, turn: 0, show: 0 })
  stock.model('far', 12, (s) => {
    s.cylinder(4.7, 5, 1.1, { at: [0, -0.55, 0], color: C.grass, surface: 'grass', round: 0.5, seg: 24 })
    for (let i = 0; i < 9; i++) { const a = i * 0.7, k = [3.6, 2.8, 2][i % 3]; s.rock([k, k * 1.5, k], { at: [Math.sin(a) * (3.2 - i * 0.3), -2 - i * 0.55, Math.cos(a) * (3.2 - i * 0.3)], seed: i + 2, color: shade(C.rock, (i % 3) * 0.04 - 0.06), detail: 2, shade: 0.35 }) }
    for (const [x, z, k, c] of [[-1.6, 0.8, 3.1, -0.12], [1.2, -1, 3.8, -0.1], [2.4, 1.6, 2.2, 0], [-0.4, -2.4, 2.4, -0.05]]) s.puff([k, k * 0.95, k], { at: [x, k * 0.42, z], seed: Math.round(k * 7), color: shade(C.grass, c), surface: 'leaf', lumps: 12, detail: 2, shade: 0.45 })
    s.rock([2.2, 2.6, 2.2], { at: [2.6, 1, -1.6], seed: 21, color: C.rock, detail: 2, shade: 0.3 })
  }, { fine: 0.8, shadow: false })
  for (let i = 0; i < 11; i++) isles.push({ x: 0, y: 0, z: 0, copy: null })

  let look = 0, cloudColor = new THREE.Color('#ffffff'), dark = 0, darkGoal = 0, flash = 0, nextFlash = 3, level = -20, clock = 0
  const stormy = mix('#5a5f86', theme.primary, 0.06), bright = new THREE.Color(), horizon = new THREE.Color()

  /** Puts a cloud or an island beside a point of the course, never on it. */
  function beside(o, path, near, wide, low, high) {
    const a = path[Math.min(path.length - 1, Math.floor(rng.next() * path.length))], side = rng.sign(), out = rng.range(near, wide)
    o.x = a.x + side * out; o.y = a.y + rng.range(low, high); o.z = a.z + rng.range(-25, 25) + 10
  }
  /** Moves what is behind the view to the far end of the course. */
  function recycle(path, all) {
    const end = all ? path : path.slice(-9), cz = camera.position.z
    for (const o of drift) if (all || o.z < cz - 70) { beside(o, end, 42, 130, -16, 26); o.k = rng.range(9, 24); o.turn = rng.range(-0.4, 0.4); o.show = all ? 1 : 0 }
    for (const o of isles) if (all || o.z < cz - 80) { beside(o, end, 48, 150, -14, 30); o.copy?.free(); o.copy = stock.take('far', o.x, o.y, o.z, rng.range(0, TAU), rng.range(1.1, 2.7)); if (!all) o.copy.grow() }
  }

  /** The colours for a time the creator picked. The theme's own are made for its own time. */
  const first = sky.fixed && theme.time !== 'day' ? SKIES.findIndex((s) => s.time === theme.time) : 0
  function setSky(i) {
    look = i % SKIES.length || first
    const s = SKIES[look]
    sky.set({ time: theme.time, ...(look === 0 ? { ...s, sunHeight: theme.time === 'day' ? s.sunHeight : undefined, sky: theme.sky, horizon: theme.fog } : s), ground: mix(look === 0 ? theme.fog : s.horizon, look === 0 ? theme.sky : s.sky, 0.45), clouds: 0, fog: theme.weather === 'clear' ? 0.005 : 0.009 })
    cloudColor.set(s.cloud ?? '#ffffff'); farMat.color.copy(cloudColor); midMat.color.copy(cloudColor); horizon.copy(sky.fog.color)
  }

  /** storm.y is the top of the clouds, gap how far the explorer is above it. */
  function update(dt, storm, path) {
    level = storm.y; darkGoal = smooth(1 - (storm.gap - 5) / 11); recycle(path, false)
    if (dark > 0.35 && (nextFlash -= dt) < 0) { nextFlash = rng.range(1.4, 5) / dark; flash = 1; audio.play('explosion', { volume: 0.25 + dark * 0.35, pitch: 0.45 }); fx.tint('#dfe6ff', 0.16 * dark, 0.22) }
  }

  function frame(dt) {
    clock += dt; dark = damp(dark, darkGoal, 1.6, dt); flash = damp(flash, 0, 7, dt)
    const cam = camera.position, counts = new Map([[seaA, 0], [seaB, 0]])
    bright.copy(cloudColor).lerp(stormy, dark); seaMat.color.copy(bright); seaMat.flash.value.set(0.82, 0.86, 1, flash * 0.55)
    for (const p of puffs) {
      const x = p.x + Math.round((cam.x - p.x) / SIZE) * SIZE, z = p.z + Math.round((cam.z - p.z) / SIZE) * SIZE, up = Math.sin(clock * (0.25 + dark * 0.5) + p.wave) * (0.8 + dark * 1.1), i = counts.get(p.mesh)
      M.compose(P.set(x, level + p.y + up, z), Q.setFromAxisAngle(UP, p.turn + clock * 0.012), S.set(p.k, p.k * 0.62, p.k)); p.mesh.setMatrixAt(i, M); counts.set(p.mesh, i + 1)
    }
    for (const [m, c] of counts) { m.count = c; m.instanceMatrix.needsUpdate = true }
    bed.position.set(cam.x, level - 5, cam.z); bed.material.color.copy(bright).multiply(horizon).multiplyScalar(0.86)
    for (const [i, f] of far.entries()) { M.compose(P.set(cam.x + f.x * f.d, Math.max(cam.y * 0.94, level + 8) + f.y, cam.z + f.z * f.d), Q.setFromAxisAngle(UP, f.turn), S.set(f.k, f.k * f.flat, f.k * 0.7)); banks.setMatrixAt(i, M) }
    banks.instanceMatrix.needsUpdate = true
    for (const [i, o] of drift.entries()) { o.show = Math.min(1, o.show + dt * 0.6); const k = Math.max(0.001, o.k * smooth(o.show)); M.compose(P.set(o.x + Math.sin(clock * 0.05 + i) * 3, o.y, o.z), Q.setFromAxisAngle(UP, o.turn), S.set(k, k * 0.6, k * 0.8)); mids.setMatrixAt(i, M) }
    mids.instanceMatrix.needsUpdate = true
  }

  function reset(path, storm) { level = storm.y; dark = darkGoal = flash = 0; recycle(path, true) }
  setSky(0)
  return { setSky, next: () => { if (!sky.fixed) setSky(look + 1) }, update, frame, reset, get dark() { return dark }, get look() { return look } }
}

/** The first camp: tent, fire and luggage on the home island. It never moves, so it is static. */
export function homeCamp(ctx) {
  const { world, theme } = ctx, C = colors(theme)
  world.piece('tent', (s) => {
    // Two striped cloth walls that meet at a ridge.
    s.mirror((q) => { for (let i = 0; i < 6; i++) s.box([0.07, 2.55, 0.5], { at: [q * 0.86, 0.98, -1.25 + i * 0.5], rot: [0, 0, q * 0.72], color: i % 2 ? C.cream : C.primary, round: 0.03, shade: 0.1 }) })
    s.cylinder(0.05, 0.05, 3.3, { at: [0, 1.96, 0], rot: [Math.PI / 2, 0, 0], color: C.wood })
    for (const z of [-1.5, 1.5]) s.mirror((q) => s.cylinder(0.045, 0.045, 2.75, { at: [q * 0.88, 1.03, z], rot: [0, 0, q * 0.72], color: C.wood }))
    s.box([1.3, 0.14, 2.3], { at: [0, 0.08, 0], color: C.accent, round: 0.06 }); s.capsule(0.17, 0.9, { at: [0, 0.27, -0.8], rot: [0, 0, Math.PI / 2], color: C.cream })
  }, [{ size: [2.4, 1.9, 3] }], { at: [-3.5, 0, 4.7], turn: -0.6 })
  world.piece('fire', (s) => {
    for (let i = 0; i < 7; i++) { const a = (i / 7) * TAU; s.rock(0.3, { at: [Math.sin(a) * 0.48, 0.06, Math.cos(a) * 0.48], seed: i, color: shade(C.band, -0.2), detail: 1 }) }
    for (let i = 0; i < 3; i++) s.capsule(0.07, 0.75, { at: [0, 0.14, 0], rot: [Math.PI / 2 - 0.25, i * 2.1, 0], color: C.bark })
    s.loft([{ at: [0, 0.1, 0], w: 0.17 }, { at: [0.02, 0.34, 0], w: 0.13 }, { at: [0, 0.66, 0.02], w: 0.015 }], { color: '#ffb347', glow: 3.2, seg: 8 })
  }, [], { at: [-1.95, 0, 3.1] })
  hangPosters(ctx)
  world.crate({ at: [-5.1, 0, 2.4], turn: 0.4, size: 0.8 }); world.crate({ at: [-4.3, 0, 1.9], turn: 1.1, size: 0.6 }); world.barrel({ at: [-5.4, 0, 1.4], scale: 0.7, glow: false })
}
