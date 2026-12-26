import { sculpt, THREE } from '@ploot/engine'
import { hangPosters } from './posters.js'
import { BRASS, DRAWER, EBONY, LAMPLIGHT, LEATHER, STEEL, WALL, WINDOW } from './colors.js'

// The jeweller's bench at night: green leather, a brass lamp, a cabinet of small drawers in the dark
// behind it. One lamp makes the light, a cold window and the far wall only tint the edges.
// One unit is one cell of the tray, about a thumbnail.

const LAMP = new THREE.Vector3(-3.1, 6.6, -5.4)

/** What the metal mirrors: a dark room with a few bright shapes in it. Without it brass looks like mud. */
function mirrorRoom(ctx) {
  const room = new THREE.Scene(), add = (w, h, color, power, at) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }))
    m.position.set(...at); m.lookAt(0, 0, 0); room.add(m)
  }
  room.background = new THREE.Color('#0a0b0c')
  add(6, 6, '#ffd9a4', 9, [-4, 8, -4]); add(3, 7, '#9fc0e8', 2.4, [9, 4, 4]); add(14, 2.4, '#7a5a34', 1.6, [0, 2, -10]); add(9, 5, '#c79a63', 0.8, [0, 5, 10]); add(20, 20, '#14241f', 0.9, [0, -6, 0])
  const pm = new THREE.PMREMGenerator(ctx.renderer.three), env = pm.fromScene(room, 0.03)
  pm.dispose(); room.traverse((o) => { o.geometry?.dispose(); o.material?.dispose() })
  ctx.scene.environment = env.texture; ctx.scene.environmentIntensity = 0.55
}

function lights(ctx, power) {
  const { scene, sky, renderer } = ctx
  sky.set({ sky: '#0d1012', horizon: '#0b0d0f', ground: '#08090a', fog: 0, clouds: 0 })
  sky.sun.visible = false; sky.hemi.intensity = 0.16
  mirrorRoom(ctx)
  const lamp = new THREE.SpotLight(LAMPLIGHT, 640 * power, 60, 0.86, 0.75, 2)
  lamp.position.copy(LAMP).add(new THREE.Vector3(0.12, -0.7, 0.35)); lamp.target.position.set(1.1, 0, 1.4)
  lamp.castShadow = true; lamp.shadow.mapSize.setScalar(renderer.touch ? 1024 : 2048); lamp.shadow.bias = -0.0004; lamp.shadow.normalBias = 0.03; lamp.shadow.camera.near = 1.5; lamp.shadow.camera.far = 34; lamp.shadow.radius = 4
  const cold = new THREE.PointLight(WINDOW, 95, 44, 2); cold.position.set(13, 9, 5)
  const wall = new THREE.PointLight('#e0a868', 70, 26, 2); wall.position.set(3, 5, -13)
  scene.add(lamp, lamp.target, cold, wall)
  // A brighter lamp is a brighter picture, down to what the brass mirrors. The stones make their own light, see gems.js.
  scene.environmentIntensity *= 0.5 + 0.5 * power; renderer.post.exposure *= 0.62 + 0.38 * power
  return lamp
}

/** Leather with a fine pebbled grain. */
function leather() {
  const n = 512, c = document.createElement('canvas'); c.width = c.height = n
  const g = c.getContext('2d'), im = g.createImageData(n, n), cells = 46, at = []
  for (let i = 0; i < cells * cells; i++) at.push([Math.random(), Math.random(), Math.random()])
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = (x / n) * cells, v = (y / n) * cells, cx = Math.floor(u), cy = Math.floor(v)
    let one = 9, two = 9
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const k = at[((cy + b + cells) % cells) * cells + ((cx + a + cells) % cells)], d = Math.hypot(cx + a + k[0] - u, cy + b + k[1] - v); if (d < one) { two = one; one = d } else if (d < two) two = d }
    const h = Math.min(1, (two - one) * 2.6), i = (y * n + x) * 4; im.data[i] = im.data[i + 1] = im.data[i + 2] = 60 + h * 190; im.data[i + 3] = 255
  }
  g.putImageData(im, 0, 0)
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(20, 12); t.anisotropy = 8
  return new THREE.MeshStandardMaterial({ color: LEATHER, bumpMap: t, bumpScale: 0.4, roughnessMap: t, roughness: 0.95, envMapIntensity: 0.5 })
}

/** The bench lamp: a heavy foot, two arms with springs and a bell of brass. */
function lampModel() {
  const s = sculpt().paint(BRASS), foot = [-6.6, 0, -8.6], knee = [-8.2, 5.2, -9.4], head = [LAMP.x, LAMP.y + 0.55, LAMP.z - 0.2]
  s.lathe([[0, 0], [1.25, 0], [1.3, 0.08], [1.24, 0.2], [0.7, 0.34], [0.34, 0.5], [0.26, 0.9], [0, 0.92]], { at: foot, seg: 36 })
  for (const o of [-0.13, 0.13]) { s.tube([[foot[0] + o, 0.8, foot[2]], [knee[0] + o, knee[1], knee[2]]], 0.07, { seg: 10 }); s.tube([[knee[0], knee[1], knee[2] + o], [head[0], head[1], head[2] + o]], 0.07, { seg: 10 }) }
  s.ball(0.3, { at: knee }); s.ball(0.26, { at: head })
  s.group({ at: [LAMP.x, LAMP.y, LAMP.z], rot: [0.34, 0, 0.12] }, (k) => {
    k.lathe([[1.4, -0.7], [1.36, -0.62], [0.95, -0.2], [0.46, 0.2], [0.34, 0.5], [0.2, 0.62]], { seg: 44 }); k.lathe([[0.1, 0.4], [0.43, 0.14], [0.92, -0.24], [1.36, -0.71]], { color: '#ffe3b4', metal: 0, rough: 0.6, glow: 0.7, seg: 44 })
    k.torus(1.39, 0.035, { at: [0, -0.68, 0], seg: 44 }); k.ball(0.34, { at: [0, -0.26, 0], color: '#fff3dc', metal: 0, glow: 9 }); k.cylinder(0.12, 0.12, 0.3, { at: [0, 0.7, 0] })
  })
  return s
}

/** Small drawers with brass knobs, wall to wall. It stands in the dark and gives the room a back. */
function cabinet(ctx) {
  const s = sculpt(), w = 2.5, h = 1.5, W = 21
  s.box([260, 70, 1], { at: [0, 10, -19], color: WALL, rough: 0.95 })
  s.box([W * w + 1, 9.6, 1], { at: [0, 3.9, -17.4], color: '#0f0b08', rough: 0.6 })
  for (let r = 0; r < 6; r++) for (let c = 0; c < W; c++) {
    const x = (c - (W - 1) / 2) * w, y = -0.2 + r * h
    s.box([w - 0.14, h - 0.14, 0.3], { at: [x, y, -16.86], color: DRAWER[(r * 7 + c * 3) % 5 ? 0 : 1], rough: 0.42, round: 0.05 })
    s.ball(0.11, { at: [x, y - 0.18, -16.58], ...BRASS, seg: 10 }); s.box([0.86, 0.34, 0.04], { at: [x, y + 0.26, -16.68], color: '#b9a98a', rough: 0.8 })
  }
  s.box([W * w + 1.4, 0.3, 1.5], { at: [0, 8.8, -17.2], color: '#22160e', rough: 0.4 })
  // A few glass jars of polish and spirit on top.
  for (const [x, r, k] of [[-9, 0.6, 1.8], [-7.4, 0.45, 1.3], [2, 0.7, 1.5], [5.4, 0.42, 2.1], [6.6, 0.42, 2.1]]) s.lathe([[0, 0], [r, 0], [r, k * 0.7], [r * 0.45, k * 0.85], [r * 0.45, k], [0, k]], { at: [x, 8.95, -17], color: '#5a6b62', rough: 0.15, metal: 0.2, seg: 16 })
  return s
}

/** Tools and stones around the tray. They stay out of the places where the card and the buttons go. */
/** together: papers with scores lie where the tools would be, so these make room, see layout.js. */
function tools(gems, together) {
  const s = sculpt(), side = together ? 3.4 : 0, front = together ? 3.6 : 0
  // Tweezers.
  s.group({ at: [7.75, 0.1, 2.9 + side], rot: [0, 0.4, 0] }, (k) => k.mirror((d) => k.tube([[0.02 * d, 0.04, -2.1], [0.24 * d, 0.05, -1.2], [0.26 * d, 0.05, 0.4], [0.03 * d, 0.03, 2]], (t) => 0.1 - t * 0.07, { ...STEEL, seg: 8 })))
  // A folding loupe with its case swung open.
  s.group({ at: together ? [12.6, 0.12, -4.4] : [7.3, 0.12, -3.6], rot: [0, -0.5, 0] }, (k) => {
    k.torus(0.72, 0.13, { ...STEEL, seg: 40 }); k.torus(0.6, 0.05, { at: [0, 0.08, 0], color: '#111', rough: 0.4, seg: 36 }); k.cylinder(0.56, 0.56, 0.1, { color: '#26343a', rough: 0.04, metal: 0.5, seg: 34 })
    k.box([0.26, 0.12, 0.5], { at: [0, 0, 0.95], ...STEEL }); k.cylinder(0.13, 0.13, 0.26, { at: [0, 0.02, 1.2], ...BRASS })
    k.box([1.05, 0.24, 1.9], { at: [0.62, 0.02, 2], rot: [0, 0.5, 0], ...EBONY, round: 0.1 }); k.box([0.5, 0.26, 0.9], { at: [0.62, 0.02, 2], rot: [0, 0.5, 0], ...BRASS, round: 0.04 })
  })
  // Folded papers in which stones travel, one of them open.
  for (const [x, z, turn, c] of [[11.4, 4.6, 0.5, '#c8d6de'], [-9.6, 7.4, -0.25, '#dfe6ea'], [11.6, 0.2, 0.9, '#d9dfe0']]) s.group({ at: [x, 0.05, z], rot: [0, turn, 0] }, (k) => { k.box([2.3, 0.07, 1.4], { color: c, rough: 0.85, round: 0.02 }); k.box([2.3, 0.05, 0.62], { at: [0, 0.055, -0.36], rot: [0.05, 0, 0], color: c, rough: 0.85, round: 0.02 }) })
  // Weights for the scale, in a row.
  for (let i = 0; i < 4; i++) { const r = 0.34 - i * 0.06; s.cylinder(r, r, r * 1.5, { at: [6.3 + i * 0.75, r * 0.75, -8.6 - i * 0.12], ...BRASS, seg: 24 }); s.ball(r * 0.36, { at: [6.3 + i * 0.75, r * 1.75, -8.6 - i * 0.12], ...BRASS, seg: 12 }) }
  // The balance scale at the back.
  s.group({ at: [8.8, 0, -9.6], rot: [0, -0.25, 0] }, (k) => {
    k.box([4.4, 0.4, 2], { at: [0, 0.2, 0], ...EBONY }); k.lathe([[0, 0.4], [0.5, 0.4], [0.3, 0.6], [0.13, 1], [0.12, 4.4], [0.2, 4.6], [0, 4.9]], { ...BRASS, seg: 22 })
    k.tube([[-2, 4.12, 0], [0, 4.42, 0], [2, 4.3, 0]], (t) => 0.06 + 0.07 * Math.sin(t * Math.PI), { ...BRASS, seg: 8 })
    for (const [x, y] of [[-2, 4.12], [2, 4.3]]) { const p = y - 2.5; for (let i = 0; i < 3; i++) { const a = i * 2.09 + 0.4; k.tube([[x, y, 0], [x + Math.cos(a) * 0.8, p, Math.sin(a) * 0.8]], 0.016, { ...BRASS, seg: 5 }) } k.lathe([[0, p - 0.2], [0.5, p - 0.14], [0.84, p + 0.02], [0.84, p + 0.05], [0.5, p - 0.1], [0, p - 0.16]], { at: [x, 0, 0], ...BRASS, seg: 28 }) }
  })
  const lying = [[0, 7.95 + side * 1.05, 0.2, 1.05 + side * 0.2, 0.6], [3, 8.4 - side * 0.78, 0.2, 0.2 + side * 1.22, 1.2], [5, 7.6 - side * 0.75, 0.2, 0.15 + side * 1.75, 2.1], [1, 11.3, 0.2, 4.5, 0.4], [2, -9.6, 0.2, 7.2, 0.4], [1, -7.7, 0.2, 8.4, 1.5], [0, -11.2, 0.2, 6.2, 2.5], [4, 11.5, 0.2, 0.1, 0.2]]
  // In front of the tray, where an upright phone still has room.
  s.group({ at: [0, 0.1, 8.3 + front], rot: [0, 1.75, 0] }, (k) => k.mirror((d) => k.tube([[0.02 * d, 0.04, -2.1], [0.24 * d, 0.05, -1.2], [0.26 * d, 0.05, 0.4], [0.03 * d, 0.03, 2]], (t) => 0.1 - t * 0.07, { ...STEEL, seg: 8 })))
  s.group({ at: [3, 0.05, 7.5 + front], rot: [0, -0.3, 0] }, (k) => { k.box([2, 0.07, 1.25], { color: '#d6e0e6', rough: 0.85, round: 0.02 }); k.box([2, 0.05, 0.55], { at: [0, 0.055, -0.33], rot: [0.05, 0, 0], color: '#d6e0e6', rough: 0.85, round: 0.02 }) })
  for (const [shape, x, y, z, turn] of [...lying, [4, 3.1, 0.28, 7.7 + front, 0.7], [3, 1.1, 0.2, 6.9 + front, 2], [0, -0.9, 0.2, 6.5 + front, 1.1], [1, 2.6, 0.2, 9.6 + front, 0.4], [5, -3.6, 0.2, 9.3 + front, 2.4]]) { const g = gems.add(shape, [x, y + 0.08, z]); g.rotation.set(0.55, turn, 0.2) }
  return s
}

/** Builds everything around the tray. Returns the parts that change later. */
export function makeBench(ctx, gems, power) {
  const { scene } = ctx, light = lights(ctx, power)
  const add = (mesh, shadow = true) => { mesh.traverse((o) => { if (o.isMesh) { o.castShadow = shadow; o.receiveShadow = true } }); scene.add(mesh); return mesh }
  const top = new THREE.Mesh(new THREE.BoxGeometry(50, 1.2, 30), leather())
  top.position.set(0, -0.6, 1); add(top, false)
  const line = sculpt(); for (const z of [-11.4, 13.4]) line.box([44, 0.02, 0.07], { at: [0, 0.005, z], ...BRASS }); for (const x of [-22, 22]) line.box([0.07, 0.02, 24.8], { at: [x, 0.005, 1], ...BRASS })
  line.box([47, 1.5, 0.5], { at: [0, -0.68, -14.2], color: '#2c1a10', rough: 0.35 })
  add(line.mesh(), false)
  add(cabinet(ctx).mesh(), false)
  const lamp = add(lampModel().mesh(), false)
  add(tools(gems, ctx.room.together).mesh())
  hangPosters(ctx)
  return { light, lamp }
}
