import { Rng, surface, THREE } from '@ploot/engine'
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

/** Kerbs along the streets of the village: [road, from, to] as a share of the road. Old stones, some sunk, some gone. So low that nobody trips: only a picture. */
const STREETS = [[0, 0.055, 0.2], [1, 0.045, 0.16]]
export function kerbs(ctx, land) {
  const s = new Shape(), r = new Rng(61), clear = (x, z, own) => land.roads.every((o, i) => i === own || o.nearest(x, z).distance > o.width / 2 + 0.7)
  for (const [k, from, to] of STREETS) for (const side of [-1, 1]) {
    const road = land.roads[k], out = road.width / 2 + 0.24
    for (let d = from * road.length; d < to * road.length;) {
      const l = r.range(0.7, 1.05), u = (d + l / 2) / road.length, a = road.heading(u), [x, y, z] = road.point(u, side * (out + r.range(-0.015, 0.015))), sunk = r.chance(0.12) ? 0.045 : r.range(0, 0.018), gone = r.chance(0.05); d += l + r.range(0.012, 0.03)
      if (gone || !clear(x, z, k)) continue
      // The upper edges are worn round.
      const g = new THREE.BoxGeometry(0.17, 0.3, l, 1, 2, 1), p = g.attributes.position; for (let i = 0; i < p.count; i++) { if (Math.abs(p.getY(i)) < 0.01) p.setY(i, 0.118); else if (p.getY(i) > 0.1) { p.setX(i, p.getX(i) * 0.72); p.setZ(i, p.getZ(i) * 0.965) } } g.computeVertexNormals()
      // Dust and bright grit lie at its foot and light the side that the sun does not reach.
      const n = g.attributes.normal; for (let i = 0; i < n.count; i++) if (n.getY(i) < 0.5) { const l = Math.hypot(n.getX(i), 0.62, n.getZ(i)); n.setXYZ(i, n.getX(i) / l, 0.62 / l, n.getZ(i) / l) }
      s.add(g, x, Math.min(land.height(x, z) + 0.06, y + 0.085) - 0.15 - sunk, z, r.range(-0.012, 0.012), a, r.range(-0.03, 0.03))
    }
  }
  const m = s.mesh(ctx, surface('concrete', { tint: '#8d877b', wear: 0.8, dirt: 0.55, scale: 0.7 }), [0, 0, 0]); m.name = 'kerbs'; m.castShadow = false
  return m
}
/** 1 where a kerb runs: grass stands behind it, not on it. */
export function kerbed(land, x, z) {
  let most = 0
  if (z > 28 && z < 74 && x > -114 && x < -34) for (const [k, from, to] of STREETS) { const q = land.roads[k].nearest(x, z), d = q.distance - land.roads[k].width / 2; if (q.u > from && q.u < to && d < 1.4) most = Math.max(most, 1 - Math.max(0, Math.min(1, (d - 0.38) / 0.7))) }
  return most
}

/** A lattice mast with dishes and a red lamp. */
export function mast(ctx, x, y, z, high = 36) {
  const s = new Shape(), w = (k) => 1.5 * (1 - k * 0.72), corner = (i, k) => [(i & 1 ? 1 : -1) * w(k), k * high, (i & 2 ? 1 : -1) * w(k)], n = 12, order = [0, 1, 3, 2]
  for (let j = 0; j < n; j++) for (let q = 0; q < 4; q++) { const a = order[q], b = order[(q + 1) % 4]; s.bar(corner(a, j / n), corner(a, (j + 1) / n), 0.13); s.bar(corner(a, j / n), corner(b, (j + 1) / n), 0.06); s.bar(corner(a, (j + 1) / n), corner(b, (j + 1) / n), 0.06) }
  s.box(0.08, 5, 0.08, 0, high + 2.5, 0)
  s.mesh(ctx, paint('#a34a38'), [x, y, z])
  const d = new Shape(); for (const [h, a, r] of [[high * 0.72, 0.6, 1.1], [high * 0.8, 2.9, 0.8], [high * 0.62, 4.4, 0.7]]) { d.add(new THREE.CylinderGeometry(r, r * 0.55, 0.45, 20), Math.sin(a) * 1.1, h, Math.cos(a) * 1.1, Math.PI / 2, a, 0); ctx.physics.add({ kind: 'box', at: [x + Math.sin(a) * 1.1, y + h - r * 0.88, z + Math.cos(a) * 1.1], size: [r * 1.76, r * 1.76, 0.46], turn: a, tag: 'metal' }) }
  d.mesh(ctx, paint('#d8d6cd', { wear: 0.15 }), [x, y, z])
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), new THREE.MeshBasicMaterial({ color: '#ff4a32', toneMapped: false })); lamp.position.set(x, y + high + 5.1, z); ctx.scene.add(lamp)
  // The posts lean inwards, so each is a stack of six.
  for (let j = 0; j < 6; j++) for (const i of [-1, 1]) for (const k of [-1, 1]) { const at = w((j + 0.5) / 6); ctx.physics.add({ kind: 'box', at: [x + i * at, y + (j / 6) * high, z + k * at], size: [0.3, high / 6, 0.3], tag: 'metal' }) }
}
export function lighthouse(ctx, x, y, z) {
  const white = new Shape(), red = new Shape(), dark = new Shape(), r = (h) => 2.7 - h * 0.075
  for (let i = 0; i < 6; i++) (i % 2 ? red : white).tube(r(i * 3), r(i * 3 + 3), 3, 28, 0, i * 3 + 1.5, 0)
  dark.tube(2.3, 2.3, 0.3, 28, 0, 18.1, 0).tube(1.7, 0.2, 1.5, 20, 0, 22.2, 0).box(1, 2.1, 0.12, 0, 1.05, r(0.6) - 0.02); for (let i = 0; i < 14; i++) { const a = (i / 14) * 6.283; dark.box(0.05, 1, 0.05, Math.sin(a) * 2.2, 18.7, Math.cos(a) * 2.2) }
  dark.add(new THREE.TorusGeometry(2.2, 0.035, 5, 30), 0, 19.2, 0, Math.PI / 2)
  white.mesh(ctx, surface('plaster', { tint: '#d9d5ca', wear: 0.3 }), [x, y, z]); red.mesh(ctx, surface('plaster', { tint: '#a5432f', wear: 0.35 }), [x, y, z]); dark.mesh(ctx, paint('#2f3638'), [x, y, z])
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, 3.2, 16), new THREE.MeshStandardMaterial({ color: '#cfe3df', emissive: '#ffe2a6', emissiveIntensity: 0.6, transparent: true, opacity: 0.55, roughness: 0.1 })); glass.position.set(x, y + 19.9, z); ctx.scene.add(glass)
  // Narrowing as it is drawn, with a gallery one can stand on, a rail one can jump over, the lamp and its roof.
  const round = (radius, from, height, tag) => ctx.physics.add({ kind: 'cylinder', at: [x, y + from, z], radius, height, tag })
  for (let i = 0; i < 5; i++) round(r(i * 3.6) - 0.06, i * 3.6, 3.6, 'concrete')
  round(2.3, 17.95, 0.3, 'metal'); round(1.25, 18.25, 3.2, 'metal'); round(1.6, 21.45, 0.5, 'metal'); round(0.95, 21.95, 0.6, 'metal')
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; ctx.physics.add({ kind: 'box', at: [x + Math.sin(a) * 2.2, y + 18.25, z + Math.cos(a) * 2.2], size: [1.16, 0.8, 0.1], turn: a, tag: 'metal', seeThrough: true }) }
}
/** A pier out into the bay, a small freighter alongside. People can walk on both of them. Returns where things may lie on it. */
export function pier(ctx, x, z, length = 46) {
  const con = new Shape(), iron = new Shape(), top = 1.75
  con.box(length, 0.5, 7, length / 2, top - 0.25, 0); for (let i = 1; i < 9; i++) for (const k of [-2.7, 2.7]) con.tube(0.36, 0.36, 7, 10, (i / 9) * length, top - 3.9, k)
  for (let i = 0; i < 7; i++) { iron.tube(0.16, 0.2, 0.5, 10, 6 + i * 6, top + 0.25, 3); iron.tube(0.42, 0.42, 0.9, 12, 3 + i * 6.6, top - 0.75, 3.62, 0, 0, 0) }
  con.mesh(ctx, surface('concrete', { dirt: 0.55, wear: 0.5 }), [x, 0, z]); iron.mesh(ctx, paint('#2e3335', { wear: 0.7 }), [x, 0, z])
  ctx.physics.add({ kind: 'box', at: [x + length / 2, top - 0.5, z], size: [length, 0.5, 7], tag: 'concrete' })
  for (let i = 1; i < 9; i++) for (const k of [-2.7, 2.7]) ctx.physics.add({ kind: 'cylinder', at: [x + (i / 9) * length, top - 7.4, z + k], radius: 0.36, height: 6.9, tag: 'concrete' })
  // The ship lies on the south side, its bow to the sea.
  const L = 31, B = 7.2, deck = 2.05, sx = x + 25, sz = z + 3.9 + B / 2, form = new THREE.Shape(); form.moveTo(-L / 2, -B / 2 + 0.5); form.quadraticCurveTo(-L / 2, -B / 2, -L / 2 + 1, -B / 2); form.lineTo(L * 0.24, -B / 2); form.quadraticCurveTo(L * 0.42, -B / 2, L / 2, 0); form.quadraticCurveTo(L * 0.42, B / 2, L * 0.24, B / 2); form.lineTo(-L / 2 + 1, B / 2); form.quadraticCurveTo(-L / 2, B / 2, -L / 2, B / 2 - 0.5); form.closePath()
  const plate = (h, y, scale = 1) => new THREE.ExtrudeGeometry(form, { depth: h, bevelEnabled: false, curveSegments: 10 }).rotateX(-Math.PI / 2).scale(1, 1, scale).translate(0, y, 0)
  const hull = new Shape().add(plate(4, deck - 4)), rail = new Shape(), house = new Shape(), glass = new Shape(), low = new Shape().add(plate(1.3, -1.05, 1.004))
  for (let i = 0; i < 15; i++) for (const k of [-1, 1]) if (!(k < 0 && i > 4 && i < 8)) rail.box(0.06, 0.95, 0.06, -L / 2 + 0.8 + i * 1.6, deck + 0.47, k * (B / 2 - 0.15))
  for (const k of [-1, 1]) if (k > 0) rail.box(23.2, 0.05, 0.05, -3.9, deck + 0.95, k * (B / 2 - 0.15)); else rail.box(6.6, 0.05, 0.05, -11.5, deck + 0.95, -B / 2 + 0.15).box(10, 0.05, 0.05, 2.7, deck + 0.95, -B / 2 + 0.15)
  house.box(6, 2.6, 5, -11, deck + 1.3, 0).box(4.4, 2.3, 4.4, -11.2, deck + 3.7, 0).box(5, 0.16, 5.2, -11.1, deck + 4.92, 0).tube(0.6, 0.55, 2, 14, -13.2, deck + 5.9, 0); glass.box(0.05, 0.9, 3.8, -8.97, deck + 4, 0).box(3.4, 0.9, 4.46, -11, deck + 4, 0)
  rail.bar([5, deck, 0], [5, deck + 8, 0], 0.26).bar([5, deck + 7.6, 0], [-3.4, deck + 5.4, 0], 0.16).bar([5, deck + 7.6, 0], [11.4, deck + 1, 0], 0.05).bar([-3.4, deck + 5.4, 0], [-3.4, deck + 1.7, 0], 0.04)
  hull.mesh(ctx, paint('#2f4a55', { wear: 0.6, dirt: 0.6 }), [sx, 0, sz]); low.mesh(ctx, paint('#74382b', { wear: 0.7, dirt: 0.6 }), [sx, 0, sz]); rail.mesh(ctx, paint('#c9c5b8'), [sx, 0, sz]); house.mesh(ctx, paint('#cfcbbf', { dirt: 0.5 }), [sx, 0, sz]); glass.mesh(ctx, new THREE.MeshStandardMaterial({ color: '#1b2a2e', roughness: 0.15, metalness: 0.3 }), [sx, 0, sz])
  const solid = (w, h, d, dx, y, dz, tag = 'metal') => ctx.physics.add({ kind: 'box', at: [sx + dx, y, sz + dz], size: [w, h, d], tag })
  solid(L * 0.74, 4, B, -L * 0.13, deck - 4, 0)
  // The bow gets narrower in six steps along its curve. bend: how far along the curve the side is so many metres from the middle.
  const half = [3.6, 3.1, 2.55, 1.95, 1.3, 0.65, 0], bend = (b) => { const t = Math.sqrt(1 - b / (B / 2)); return (1 - t) ** 2 * L * 0.24 + 2 * t * (1 - t) * L * 0.42 + (t * t * L) / 2 }
  for (let i = 0; i < 6; i++) { const from = bend(half[i]), to = bend(half[i + 1]); solid(to - from, 4, 2 * (half[i] - 0.2), (from + to) / 2, deck - 4, 0) }
  solid(6, 2.6, 5, -11, deck, 0); solid(4.4, 2.3, 4.46, -11.2, deck + 2.6, 0); solid(5, 0.16, 5.2, -11.1, deck + 4.84, 0); ctx.physics.add({ kind: 'cylinder', at: [sx - 13.2, deck + 4.9, sz], radius: 0.6, height: 2, tag: 'metal' }); solid(0.3, 8, 0.3, 5, deck, 0); solid(23.2, 0.95, 0.12, -3.9, deck, B / 2 - 0.15); solid(6.6, 0.95, 0.12, -11.5, deck, -B / 2 + 0.15); solid(10, 0.95, 0.12, 2.7, deck, -B / 2 + 0.15)
  return { deck, spots: [[sx - 5.6, deck, sz], [sx + 2.4, deck, sz + 1.6], [sx + 8, deck, sz - 0.6], [Math.min(x + length - 4, 232), top, z], [x + 17, top, z - 1.6]], box: [sx, sz, deck] }
}
/** Two steel tanks with a stair of rungs. */
export function tanks(ctx, list, ground) {
  const s = new Shape(), t = new Shape(); const [x0, z0] = list[0]
  for (const [x, z, r, h] of list) { const y = ground(x, z) - 0.2; s.tube(r, r, h, 36, x - x0, y + h / 2, z - z0).tube(r, r * 0.2, 0.7, 36, x - x0, y + h + 0.35, z - z0); for (const k of [0.25, 0.5, 0.75]) t.tube(r + 0.03, r + 0.03, 0.07, 36, x - x0, y + h * k, z - z0); for (const k of [-0.25, 0.25]) t.box(0.05, h, 0.05, x - x0 + k, y + h / 2, z - z0 + r + 0.2); for (let i = 0; i < h / 0.35; i++) t.box(0.5, 0.035, 0.035, x - x0, y + i * 0.35 + 0.2, z - z0 + r + 0.2); ctx.physics.add({ kind: 'cylinder', at: [x, y, z], radius: r, height: h + 0.5, tag: 'metal' }) }
  s.mesh(ctx, paint('#b9b7ac', { wear: 0.55, dirt: 0.6 }), [x0, 0, z0]); t.mesh(ctx, paint('#6b5f50', { wear: 0.8 }), [x0, 0, z0])
}
/** Straw as a picture: thousands of stalks, most of them lying along u. The upper half is the wound side with its twine, the lower half the cut end. */
function straw() {
  const n = 256, r = new Rng(41), d = new Uint8Array(n * n * 4), put = (x, y, k, warm = 1) => { const i = (((y % n) + n) % n) * n * 4 + (((x % n) + n) % n) * 4; d[i] = Math.min(255, 214 * k); d[i + 1] = Math.min(255, 187 * k * (0.96 + 0.04 * warm)); d[i + 2] = Math.min(255, 134 * k * warm); d[i + 3] = 255 }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) put(x, y, 0.5 + r.next() * 0.14)
  for (let i = 0; i < 5200; i++) { const x0 = r.int(0, n - 1), y0 = r.int(0, n - 1), l = r.int(14, 58), lean = r.range(-0.16, 0.16) * (r.chance(0.12) ? 4 : 1), k = 0.58 + r.next() ** 1.3 * 0.62, w = r.range(0.8, 1.1); for (let j = 0; j < l; j++) put(x0 + j, Math.round(y0 + j * lean), k * (0.86 + 0.14 * Math.sin((j / l) * 3.14)), w) }
  // Twine: a deep line with a pale cord in it.
  for (const at of [0.1, 0.28, 0.46, 0.64, 0.82]) { const y = Math.round(n / 2 + at * n / 2); for (let x = 0; x < n; x++) for (const [o, k] of [[-2, 0.34], [-1, 0.22], [0, 1.05 + 0.2 * Math.sin(x * 0.8)], [1, 0.22], [2, 0.34]]) put(x, y + o, k, 0.9) }
  const t = new THREE.DataTexture(d, n, n); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.needsUpdate = true
  return t
}
/** A round bale: wound straw, soft at the rims, flat where it lies, with stalks that stick out. */
function bale() {
  const S = 18, r = new Rng(7), at = [], uv = [], tone = [], idx = [], R = 0.72, L = 1.25
  // From the middle of one end over the wound side to the middle of the other: how far along, how far out, and where in the picture.
  const row = [[0.03, 0, 0.02], [0, 0.42, 0.26], [0.03, 0.665, 0.47], [0.1, 0.722, 0.55], [0.9, 0.722, 0.95], [0.97, 0.665, 0.47], [1, 0.42, 0.26], [0.97, 0, 0.02]]
  row.forEach(([x, q, v], j) => { for (let i = 0; i <= S; i++) { const a = (i / S) * Math.PI * 2, k = q * (1 + 0.022 * Math.sin(a * 3 + j) + 0.014 * Math.sin(a * 7 + 1)), y = Math.max(-0.66, Math.cos(a) * k); at.push((x - 0.5) * L, y, Math.sin(a) * k); uv.push(a * (v < 0.5 ? 0.42 : 0.7) + (v < 0.5 ? v * 1.4 : 0), v); const s = q < 0.05 ? 0.5 : j > 2 && j < 5 ? 1 : 0.82 + 0.18 * Math.sin(q * 34); tone.push(...Array(3).fill(s * (0.72 + 0.28 * Math.min(1, (y + 0.7) / 0.5)))) } })
  for (let j = 0; j < row.length - 1; j++) for (let i = 0; i < S; i++) { const a = j * (S + 1) + i, b = a + 1, c = a + S + 1, d = c + 1; idx.push(a, c, b, b, c, d) }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals()
  const nor = [...g.attributes.normal.array]; for (let j = 0; j < row.length; j++) for (let k = 0; k < 3; k++) { const a = (j * (S + 1)) * 3 + k, b = a + S * 3; nor[a] = nor[b] = (nor[a] + nor[b]) / 2 }
  for (let i = 0; i < 22; i++) { const a = r.range(0, 6.283), e = r.sign(), x = r.chance(0.7) ? e * r.range(0.56, 0.62) : r.range(-0.6, 0.6), q = r.range(0.66, 0.7), b = at.length / 3, w = r.range(0.004, 0.008), l = r.range(0.05, 0.14), t = r.range(-1.2, 1.2), c = Math.cos(a), s = Math.sin(a); if (c * q < -0.6) continue; at.push(x, c * q, s * q - w, x, c * q, s * q + w, x + Math.sin(t) * l * 0.7 + e * 0.02, c * (q + Math.cos(t) * l), s * (q + Math.cos(t) * l) + r.range(-0.05, 0.05)); for (let k = 0; k < 3; k++) { uv.push(i * 0.13, 0.7 + k * 0.01); tone.push(1.1, 1.08, 1); nor.push(0, c, s) } idx.push(b, b + 1, b + 2, b, b + 2, b + 1) }
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(tone, 3)); g.setIndex(idx)
  return g
}
export function bales(ctx, list, ground) {
  const map = straw(), m = new THREE.InstancedMesh(bale(), new THREE.MeshStandardMaterial({ map, color: new THREE.Color(1.45, 1.4, 1.3), bumpMap: map, bumpScale: 1.3, roughness: 0.94, vertexColors: true }), list.length), M = new THREE.Matrix4(), C = new THREE.Color(), r = new Rng(19)
  list.forEach(([x, z, turn], i) => { const y = ground(x, z); M.makeRotationY(turn).setPosition(x, y + 0.66, z); m.setMatrixAt(i, M); m.setColorAt(i, C.setHSL(r.range(0.105, 0.125), r.range(0.12, 0.3), r.range(0.88, 0.97))); ctx.physics.add({ kind: 'box', at: [x, y, z], size: [1.25, 1.36, 1.3], turn, tag: 'dirt' }) })
  m.castShadow = m.receiveShadow = true; m.computeBoundingSphere(); ctx.scene.add(m)
}
/** A coin as large as a wheel, struck on both sides: a rim, a ring of beads, and a star in the middle. */
function minted(R, thick) {
  const h = thick / 2, side = [[0, 0.3], [0.5, 0.36], [0.53, 0.66], [0.58, 0.66], [0.61, 0.36], [0.85, 0.36], [0.88, 1], [0.97, 1], [1, 0.84]].map(([q, y]) => new THREE.Vector2(q * R, y * h)), s = new Shape().add(new THREE.LatheGeometry([...side.map((p) => new THREE.Vector2(p.x, -p.y)), ...side.slice().reverse()], 30).rotateX(Math.PI / 2))
  const star = new THREE.Shape(); for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2, q = R * (i % 2 ? 0.15 : 0.38); star[i ? 'lineTo' : 'moveTo'](Math.sin(a) * q, Math.cos(a) * q) } star.closePath()
  for (const k of [0, Math.PI]) { const g = new THREE.ExtrudeGeometry(star, { depth: h * 0.2, bevelEnabled: true, bevelThickness: h * 0.24, bevelSize: R * 0.05, bevelSegments: 2, curveSegments: 1 }).translate(0, 0, h * 0.36); s.add(g, 0, 0, 0, 0, k); for (let i = 0; i < 26; i++) { const a = (i / 26) * Math.PI * 2; s.add(new THREE.SphereGeometry(R * 0.04, 5, 2, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).translate(Math.sin(a) * R * 0.725, Math.cos(a) * R * 0.725, h * 0.36), 0, 0, 0, 0, k) } }
  return s
}
/** A small hut of worn metal and boards with an open hatch, and the coin above it. */
export function post(ctx, x, y, z, turn) {
  const s = new Shape(), w = new Shape(), c = new Shape().box(2.5, 0.045, 0.9, 0, 2.3, 1.1, 0.35), r = new Rng(Math.round(x * 7 + z * 3))
  // A frame of angle iron with ribbed sheet in it, and a flat roof with a rim.
  s.box(2.24, 0.98, 1.2, 0, 0.51, 0).box(2.3, 0.1, 1.3, 0, 0.05, 0).box(2.3, 0.1, 1.5, 0, 2.43, 0.1).box(2.3, 1.4, 0.05, 0, 1.7, -0.61)
  for (const k of [-1, 1]) { s.box(0.05, 1.4, 1.24, k * 1.1, 1.7, 0); for (const e of [-0.61, 0.61]) s.box(0.09, 2.4, 0.09, k * 1.1, 1.2, e); for (let i = 0; i < 8; i++) s.box(0.03, 2.2, 0.05, k * 1.135, 1.22, -0.5 + i * 0.143); s.box(0.06, 0.13, 1.54, k * 1.14, 2.47, 0.1); s.bar([k * 1.02, 2.0, 0.66], [k * 1.02, 2.2, 1.4], 0.035) }
  for (let i = 0; i < 14; i++) s.box(0.05, 2.2, 0.03, -1.04 + i * 0.16, 1.22, -0.645); for (const e of [-0.66, 0.86]) s.box(2.34, 0.13, 0.05, 0, 2.47, e)
  // The coin hangs in a fork that stands on the roof.
  for (const k of [-1, 1]) s.bar([k * 0.46, 2.48, 0.86], [k * 0.46, 2.98, 0.86], 0.045); s.box(1.1, 0.05, 0.07, 0, 2.52, 0.86)
  // Boards: the front under the hatch, the counter, a shelf behind it with a few things on it.
  for (let i = 0; i < 15; i++) w.box(0.143, 0.88 + r.range(-0.015, 0.01), 0.03, -1.05 + i * 0.15, 0.56, 0.612 + r.range(-0.004, 0.006)); for (const h of [0.2, 0.86]) w.box(2.16, 0.09, 0.025, 0, h, 0.634)
  for (let i = 0; i < 3; i++) w.box(2.42 - r.range(0, 0.03), 0.045, 0.163, r.range(-0.01, 0.01), 1.09, 0.455 + i * 0.168); w.box(2.1, 0.03, 0.26, 0, 1.62, -0.46).box(0.34, 0.22, 0.2, -0.6, 1.75, -0.45).box(0.26, 0.16, 0.18, 0.1, 1.72, -0.46, 0, 0.3).box(0.4, 0.26, 0.22, 0.66, 1.77, -0.45, 0, -0.1)
  s.mesh(ctx, surface('metal-painted', { tint: '#6d6b59', wear: 0.75, dirt: 0.65, space: 'object' }), [x, y, z], turn); w.mesh(ctx, surface('wood', { tint: '#8d7452', wear: 0.6, dirt: 0.5, space: 'object' }), [x, y, z], turn).castShadow = false; c.mesh(ctx, surface('metal-painted', { tint: new THREE.Color(manifest.theme.accent).lerp(new THREE.Color('#8a7a66'), 0.3), space: 'object', wear: 0.7, dirt: 0.6 }), [x, y, z], turn)
  const d = minted(0.42, 0.1).mesh(ctx, surface('metal-bare', { tint: '#b8924e', wear: 0.5, dirt: 0.55, scale: 0.5, space: 'object' }), [x + Math.sin(turn) * 0.86, y + 2.95, z + Math.cos(turn) * 0.86], turn)
  // The hatch is open: one sees and fires over the counter. px, pz: where a part stands, seen from the hut.
  const sin = Math.sin(turn), cos = Math.cos(turn), part = (w, h, l, px, py, pz) => ctx.physics.add({ kind: 'box', at: [x + px * cos + pz * sin, y + py, z - px * sin + pz * cos], size: [w, h, l], turn, tag: 'metal' })
  part(2.3, 1.05, 1.3, 0, 0, 0); part(2.42, 0.1, 0.5, 0, 1.02, 0.62); for (const k of [-1, 1]) part(0.12, 1.36, 1.3, k * 1.09, 1.02, 0); part(2.3, 1.36, 0.1, 0, 1.02, -0.6); part(2.3, 0.16, 1.5, 0, 2.37, 0.1); part(2.5, 0.12, 0.62, 0, 2.18, 1.14)
  return { x: x + Math.sin(turn) * 1.5, y, z: z + Math.cos(turn) * 1.5, coin: d }
}
