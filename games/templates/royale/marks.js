import { surface, THREE } from '@ploot/engine'
import manifest from './manifest.json'

// The things that show from the air where somebody is: the mast on the hill, the
// lighthouse, the pier with its ship, the tanks of the depot, the bales of the farm,
// and the posts where the coin is spent. A few shapes each, one draw call for a skin.

/** Collects boxes and tubes of one skin and makes one mesh of them. */
class Shape {
  constructor() { this.parts = [] }
  add(g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(1, 1, 1))); this.parts.push(g.index ? g.toNonIndexed() : g); return this }
  box(w, h, d, ...at) { return this.add(new THREE.BoxGeometry(w, h, d), ...at) }
  tube(r0, r1, h, seg, ...at) { return this.add(new THREE.CylinderGeometry(r1, r0, h, seg), ...at) }
  /** A bar from one point to another. */
  bar(a, b, w) { const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), l = d.length(), g = new THREE.BoxGeometry(w, w, l); g.applyMatrix4(new THREE.Matrix4().compose(A.addScaledVector(d, 0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), d.normalize()), new THREE.Vector3(1, 1, 1))); this.parts.push(g.toNonIndexed()); return this }
  mesh(ctx, material, at, turn = 0) {
    const names = ['position', 'normal', 'uv'], g = new THREE.BufferGeometry()
    for (const n of names) { const all = this.parts.map((p) => p.attributes[n].array), size = this.parts[0].attributes[n].itemSize, out = new Float32Array(all.reduce((a, b) => a + b.length, 0)); let i = 0; for (const a of all) { out.set(a, i); i += a.length } g.setAttribute(n, new THREE.BufferAttribute(out, size)) }
    const m = new THREE.Mesh(g, material); m.position.set(...at); m.rotation.y = turn; m.castShadow = m.receiveShadow = true; m.updateMatrixWorld(); m.matrixAutoUpdate = false; ctx.scene.add(m)
    return m
  }
}
const paint = (tint, o = {}) => surface('metal-painted', { tint, wear: 0.45, dirt: 0.4, ...o })

/** A lattice mast with dishes and a red lamp. */
export function mast(ctx, x, y, z, high = 36) {
  const s = new Shape(), w = (k) => 1.5 * (1 - k * 0.72), corner = (i, k) => [(i & 1 ? 1 : -1) * w(k), k * high, (i & 2 ? 1 : -1) * w(k)], n = 12, order = [0, 1, 3, 2]
  for (let j = 0; j < n; j++) for (let q = 0; q < 4; q++) { const a = order[q], b = order[(q + 1) % 4]; s.bar(corner(a, j / n), corner(a, (j + 1) / n), 0.13); s.bar(corner(a, j / n), corner(b, (j + 1) / n), 0.06); s.bar(corner(a, (j + 1) / n), corner(b, (j + 1) / n), 0.06) }
  s.box(0.08, 5, 0.08, 0, high + 2.5, 0)
  s.mesh(ctx, paint('#a34a38'), [x, y, z])
  const d = new Shape(); for (const [h, a, r] of [[high * 0.72, 0.6, 1.1], [high * 0.8, 2.9, 0.8], [high * 0.62, 4.4, 0.7]]) d.add(new THREE.CylinderGeometry(r, r * 0.55, 0.45, 20), Math.sin(a) * 1.1, h, Math.cos(a) * 1.1, Math.PI / 2, a, 0)
  d.mesh(ctx, paint('#d8d6cd', { wear: 0.15 }), [x, y, z])
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), new THREE.MeshBasicMaterial({ color: '#ff4a32', toneMapped: false })); lamp.position.set(x, y + high + 5.1, z); ctx.scene.add(lamp)
  for (const i of [-1, 1]) for (const k of [-1, 1]) ctx.physics.add({ kind: 'box', at: [x + i * 1.45, y, z + k * 1.45], size: [0.3, 6, 0.3], tag: 'metal' })
}
export function lighthouse(ctx, x, y, z) {
  const white = new Shape(), red = new Shape(), dark = new Shape(), r = (h) => 2.7 - h * 0.075
  for (let i = 0; i < 6; i++) (i % 2 ? red : white).tube(r(i * 3), r(i * 3 + 3), 3, 28, 0, i * 3 + 1.5, 0)
  dark.tube(2.3, 2.3, 0.3, 28, 0, 18.1, 0).tube(1.7, 0.2, 1.5, 20, 0, 22.2, 0).box(1, 2.1, 0.12, 0, 1.05, r(0.6) - 0.02); for (let i = 0; i < 14; i++) { const a = (i / 14) * 6.283; dark.box(0.05, 1, 0.05, Math.sin(a) * 2.2, 18.7, Math.cos(a) * 2.2) }
  dark.add(new THREE.TorusGeometry(2.2, 0.035, 5, 30), 0, 19.2, 0, Math.PI / 2)
  white.mesh(ctx, surface('plaster', { tint: '#d9d5ca', wear: 0.3 }), [x, y, z]); red.mesh(ctx, surface('plaster', { tint: '#a5432f', wear: 0.35 }), [x, y, z]); dark.mesh(ctx, paint('#2f3638'), [x, y, z])
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, 3.2, 16), new THREE.MeshStandardMaterial({ color: '#cfe3df', emissive: '#ffe2a6', emissiveIntensity: 0.6, transparent: true, opacity: 0.55, roughness: 0.1 })); glass.position.set(x, y + 19.9, z); ctx.scene.add(glass)
  ctx.physics.add({ kind: 'cylinder', at: [x, y, z], radius: 2.7, height: 18, tag: 'concrete' })
}
/** A pier out into the bay, a small freighter alongside. People can walk on both of them. Returns where things may lie on it. */
export function pier(ctx, x, z, length = 46) {
  const con = new Shape(), iron = new Shape(), top = 1.75
  con.box(length, 0.5, 7, length / 2, top - 0.25, 0); for (let i = 1; i < 9; i++) for (const k of [-2.7, 2.7]) con.tube(0.36, 0.36, 7, 10, (i / 9) * length, top - 3.9, k)
  for (let i = 0; i < 7; i++) { iron.tube(0.16, 0.2, 0.5, 10, 6 + i * 6, top + 0.25, 3); iron.tube(0.42, 0.42, 0.9, 12, 3 + i * 6.6, top - 0.75, 3.62, 0, 0, 0) }
  con.mesh(ctx, surface('concrete', { dirt: 0.55, wear: 0.5 }), [x, 0, z]); iron.mesh(ctx, paint('#2e3335', { wear: 0.7 }), [x, 0, z])
  ctx.physics.add({ kind: 'box', at: [x + length / 2, top - 0.5, z], size: [length, 0.5, 7], tag: 'concrete' })
  // The ship lies on the south side, its bow to the sea.
  const L = 31, B = 7.2, deck = 2.05, sx = x + 25, sz = z + 3.9 + B / 2, form = new THREE.Shape(); form.moveTo(-L / 2, -B / 2 + 0.5); form.quadraticCurveTo(-L / 2, -B / 2, -L / 2 + 1, -B / 2); form.lineTo(L * 0.24, -B / 2); form.quadraticCurveTo(L * 0.42, -B / 2, L / 2, 0); form.quadraticCurveTo(L * 0.42, B / 2, L * 0.24, B / 2); form.lineTo(-L / 2 + 1, B / 2); form.quadraticCurveTo(-L / 2, B / 2, -L / 2, B / 2 - 0.5); form.closePath()
  const plate = (h, y, scale = 1) => new THREE.ExtrudeGeometry(form, { depth: h, bevelEnabled: false, curveSegments: 10 }).rotateX(-Math.PI / 2).scale(1, 1, scale).translate(0, y, 0)
  const hull = new Shape().add(plate(4, deck - 4)), rail = new Shape(), house = new Shape(), glass = new Shape(), low = new Shape().add(plate(1.3, -1.05, 1.004))
  for (let i = 0; i < 15; i++) for (const k of [-1, 1]) if (!(k < 0 && i > 4 && i < 8)) rail.box(0.06, 0.95, 0.06, -L / 2 + 0.8 + i * 1.6, deck + 0.47, k * (B / 2 - 0.15))
  for (const k of [-1, 1]) if (k > 0) rail.box(22.4, 0.05, 0.05, -4.3, deck + 0.95, k * (B / 2 - 0.15)); else rail.box(6.6, 0.05, 0.05, -11.5, deck + 0.95, -B / 2 + 0.15).box(9.8, 0.05, 0.05, 2.6, deck + 0.95, -B / 2 + 0.15)
  house.box(6, 2.6, 5, -11, deck + 1.3, 0).box(4.4, 2.3, 4.4, -11.2, deck + 3.7, 0).box(5, 0.16, 5.2, -11.1, deck + 4.92, 0).tube(0.6, 0.55, 2, 14, -13.2, deck + 5.9, 0); glass.box(0.05, 0.9, 3.8, -8.97, deck + 4, 0).box(3.4, 0.9, 4.46, -11, deck + 4, 0)
  rail.bar([5, deck, 0], [5, deck + 8, 0], 0.26).bar([5, deck + 7.6, 0], [-3.4, deck + 5.4, 0], 0.16).bar([5, deck + 7.6, 0], [11.4, deck + 1, 0], 0.05).bar([-3.4, deck + 5.4, 0], [-3.4, deck + 1.7, 0], 0.04)
  hull.mesh(ctx, paint('#2f4a55', { wear: 0.6, dirt: 0.6 }), [sx, 0, sz]); low.mesh(ctx, paint('#74382b', { wear: 0.7, dirt: 0.6 }), [sx, 0, sz]); rail.mesh(ctx, paint('#c9c5b8'), [sx, 0, sz]); house.mesh(ctx, paint('#cfcbbf', { dirt: 0.5 }), [sx, 0, sz]); glass.mesh(ctx, new THREE.MeshStandardMaterial({ color: '#1b2a2e', roughness: 0.15, metalness: 0.3 }), [sx, 0, sz])
  const solid = (w, h, d, dx, y, dz, tag = 'metal') => ctx.physics.add({ kind: 'box', at: [sx + dx, y, sz + dz], size: [w, h, d], tag })
  solid(L * 0.74, 4, B, -L * 0.13, deck - 4, 0); solid(L * 0.13, 4, B * 0.8, L * 0.305, deck - 4, 0); solid(L * 0.1, 4, B * 0.42, L * 0.42, deck - 4, 0); solid(6, 4.9, 5, -11, deck, 0); solid(0.3, 8, 0.3, 5, deck, 0); solid(22.4, 0.95, 0.12, -4.3, deck, B / 2 - 0.15); solid(6.6, 0.95, 0.12, -11.5, deck, -B / 2 + 0.15); solid(9.8, 0.95, 0.12, 2.6, deck, -B / 2 + 0.15)
  return { deck, spots: [[sx - 5.6, deck, sz], [sx + 2.4, deck, sz + 1.6], [sx + 8, deck, sz - 0.6], [x + length - 4, top, z], [x + 17, top, z - 1.6]], box: [sx, sz, deck] }
}
/** Two steel tanks with a stair of rungs. */
export function tanks(ctx, list, ground) {
  const s = new Shape(), t = new Shape(); const [x0, z0] = list[0]
  for (const [x, z, r, h] of list) { const y = ground(x, z) - 0.2; s.tube(r, r, h, 36, x - x0, y + h / 2, z - z0).tube(r, r * 0.2, 0.7, 36, x - x0, y + h + 0.35, z - z0); for (const k of [0.25, 0.5, 0.75]) t.tube(r + 0.03, r + 0.03, 0.07, 36, x - x0, y + h * k, z - z0); for (const k of [-0.25, 0.25]) t.box(0.05, h, 0.05, x - x0 + k, y + h / 2, z - z0 + r + 0.2); for (let i = 0; i < h / 0.35; i++) t.box(0.5, 0.035, 0.035, x - x0, y + i * 0.35 + 0.2, z - z0 + r + 0.2); ctx.physics.add({ kind: 'cylinder', at: [x, y, z], radius: r, height: h + 0.5, tag: 'metal' }) }
  s.mesh(ctx, paint('#b9b7ac', { wear: 0.55, dirt: 0.6 }), [x0, 0, z0]); t.mesh(ctx, paint('#6b5f50', { wear: 0.8 }), [x0, 0, z0])
}
export function bales(ctx, list, ground) {
  const g = new THREE.CylinderGeometry(0.72, 0.72, 1.25, 22).rotateZ(Math.PI / 2), m = new THREE.InstancedMesh(g, surface('fabric', { tint: '#b29a5e', scale: 0.6, space: 'object' }), list.length), M = new THREE.Matrix4()
  list.forEach(([x, z, turn], i) => { const y = ground(x, z); M.makeRotationY(turn).setPosition(x, y + 0.66, z); m.setMatrixAt(i, M); ctx.physics.add({ kind: 'box', at: [x, y, z], size: [1.25, 1.36, 1.3], turn, tag: 'dirt' }) })
  m.castShadow = m.receiveShadow = true; m.computeBoundingSphere(); ctx.scene.add(m)
}
/** A small steel hut with a hatch and the coin above it. */
export function post(ctx, x, y, z, turn) {
  const s = new Shape().box(2.3, 1.05, 1.3, 0, 0.52, 0).box(2.3, 0.16, 1.5, 0, 2.45, 0.1).box(0.12, 1.4, 1.3, -1.09, 1.7, 0).box(0.12, 1.4, 1.3, 1.09, 1.7, 0).box(2.3, 1.4, 0.1, 0, 1.7, -0.6), c = new Shape().box(2.42, 0.07, 0.5, 0, 1.08, 0.62).box(2.5, 0.05, 0.9, 0, 2.3, 1.1, 0.35)
  s.mesh(ctx, paint('#4b564f', { space: 'object' }), [x, y, z], turn); c.mesh(ctx, paint(manifest.theme.accent, { space: 'object', wear: 0.3 }), [x, y, z], turn)
  const d = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.07, 32).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#d9a944', metalness: 0.75, roughness: 0.35 })); d.position.set(x + Math.sin(turn) * 0.86, y + 2.95, z + Math.cos(turn) * 0.86); d.rotation.y = turn; d.castShadow = true; ctx.scene.add(d)
  ctx.physics.add({ kind: 'box', at: [x, y, z], size: [2.3, 2.5, 1.3], turn, tag: 'metal' })
  return { x: x + Math.sin(turn) * 1.5, y, z: z + Math.cos(turn) * 1.5, coin: d }
}
