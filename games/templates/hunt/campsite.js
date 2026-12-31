import { burning, Rng, surface, THREE } from '@ploot/engine'
import { BED, CAMP } from './camp.js'

// What the camp looks like: a bed of spruce twigs between poles, a sheet of canvas for the rain, a small fire. Looks only: where things
// stand comes from camp.js.

const CLEAR = 6.2, r0 = 0.075
/** The same land with the camp in it: no ferns where he works, poles round the bed and twigs on it. */
export function camped(land) {
  const rng = new Rng(77), mid = BED.x + (BED.step * (BED.row - 1)) / 2, wide = BED.step * BED.row + 0.6, log = (x, z, turn, long) => ({ kind: 'log', x, z, y: land.height(x, z) - 0.02, size: long / 4.6, turn, variant: rng.int(0, 7), age: 0.3 })
  const plants = land.plants.filter((p) => !(p.kind === 'fern' && Math.hypot(p.x - CAMP.x, p.z - CAMP.z) < CLEAR)); plants.push(log(mid, BED.z - 1.85, Math.PI / 2, wide), log(mid + 0.15, BED.z + 1.85, Math.PI / 2 + 0.03, wide), log(mid - wide / 2 - 0.05, BED.z, 0.02, 3.9))
  const boughs = []; for (let i = 0; i < 170; i++) { const x = mid + rng.range(-0.5, 0.5) * (wide - 0.5), z = BED.z + rng.range(-1.6, 1.6); boughs.push({ kind: 'log', x, z, y: land.height(x, z) + rng.range(0, 0.07), size: rng.range(0.7, 1.15), turn: rng.range(0, 6.28), variant: rng.int(0, 1), age: rng.range(0, 0.5) }) }
  return { ...land, plants, boughs }
}

export function pitch(ctx, land) {
  const g = new THREE.Group(), rng = new Rng(5), { x, z } = CAMP.shelter, h = land.height, bark = surface('bark', { space: 'object', dirt: 0.4, scale: 0.6 }), canvas = surface('canvas', { space: 'object', tint: '#77705a', dirt: 0.45, wear: 0.4 }), rock = surface('rock', { space: 'object', tint: '#6f6c66', dirt: 0.5 }), black = surface('bark', { space: 'object', tint: '#1d1916', dirt: 1 })
  canvas.side = THREE.DoubleSide; const add = (geo, mat) => { const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; g.add(m); return m }, A = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0)
  /** A round pole from one place to another. */
  const pole = (a, b, r = r0, mat = bark) => { const long = a.distanceTo(b), m = add(new THREE.CylinderGeometry(r * 0.82, r, long, 9, 1), mat); m.position.lerpVectors(a, b, 0.5); m.quaternion.setFromUnitVectors(Y, A.subVectors(b, a).normalize()); return m }
  const p = (dx, up, dz) => new THREE.Vector3(x + dx, h(x + dx, z + dz) + up, z + dz), W = 1.75
  // Two forked posts, a ridge, a sheet that slopes down behind and hangs a little between its ropes.
  for (const s of [-1, 1]) { pole(p(s * W, -0.3, 0.75), p(s * W * 0.99, 1.78, 0.72), 0.05); pole(p(s * W, 1.6, 0.72), p(s * (W + 0.1), 1.95, 0.7), 0.028); pole(p(s * W, 1.1, 0.72), p(s * (W + 0.85), -0.1, 1.5), 0.006) } pole(p(-W - 0.35, 1.74, 0.72), p(W + 0.35, 1.72, 0.72), 0.045)
  const cols = 20, rows = 14, sheet = new THREE.PlaneGeometry(1, 1, cols, rows), P = sheet.getAttribute('position'), U = sheet.getAttribute('uv'), back = -1.15
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) { const k = j * (cols + 1) + i, u = i / cols, v = j / rows, dx = (u - 0.5) * 2 * (W + 0.12), dz = 0.8 + (back - 0.8) * v, top = 1.8, sag = Math.sin(Math.PI * u) * Math.sin(Math.PI * v) * 0.13 + 0.025 * Math.sin(u * 19 + v * 5) * Math.sin(Math.PI * v), y = v < 0.04 ? top - 0.13 * (1 - v / 0.04) : top + (0.06 - top) * ((v - 0.04) / 0.96); P.setXYZ(k, dx, h(x + dx, z + dz) - h(x, z) + y - sag, dz); U.setXY(k, u * 3.6, v * 2.4) }
  sheet.computeVertexNormals(); add(sheet, canvas).position.set(x, h(x, z), z)
  // Inside: a rolled blanket on twigs and a box.
  const roll = add(new THREE.CylinderGeometry(0.15, 0.15, 0.85, 16, 3), surface('canvas', { space: 'object', tint: '#4d5540', dirt: 0.3 })); roll.rotation.z = Math.PI / 2; roll.position.copy(p(-0.7, 0.16, -0.15)); const box = add(new THREE.BoxGeometry(0.62, 0.34, 0.38, 2, 2, 2), surface('planks', { space: 'object', dirt: 0.4, wear: 0.5, scale: 0.5 })); box.position.copy(p(0.75, 0.17, -0.1)); box.rotation.y = 0.2
  // A ring of stones, half-burnt wood, a kettle on a stick.
  const f = CAMP.fire, y = h(f.x, f.z); for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.283 + rng.range(-0.15, 0.15), s = rng.range(0.09, 0.15), geo = new THREE.IcosahedronGeometry(s, 2), Q = geo.getAttribute('position'); for (let k = 0; k < Q.count; k++) { A.fromBufferAttribute(Q, k); const n = 1 + 0.16 * Math.sin(A.x * 31 + i) * Math.sin(A.y * 27 + i * 2) + 0.1 * Math.sin(A.z * 43 + i); Q.setXYZ(k, A.x * n * 1.2, A.y * n * 0.75, A.z * n) } geo.computeVertexNormals(); const m = add(geo, rock), sx = f.x + Math.sin(a) * 0.42, sz = f.z + Math.cos(a) * 0.42; m.position.set(sx, h(sx, sz) + s * 0.35, sz); m.rotation.y = a }
  for (let i = 0; i < 5; i++) { const a = i * 1.3 + 0.4; pole(new THREE.Vector3(f.x + Math.sin(a) * 0.3, y + 0.04, f.z + Math.cos(a) * 0.3), new THREE.Vector3(f.x - Math.sin(a) * 0.08, y + 0.2, f.z - Math.cos(a) * 0.08), 0.035, black) }
  // Wood for the evening.
  for (let i = 0; i < 9; i++) { const row = i < 5 ? 0 : i < 8 ? 1 : 2, n = i - [0, 5, 8][row], dx = 2.55 + n * 0.12 + row * 0.06; pole(p(dx, 0.05 + row * 0.1, -0.7), p(dx + 0.02, 0.05 + row * 0.1, -0.12), rng.range(0.045, 0.06)) }
  g.name = 'camp'; ctx.scene.add(g); const fire = burning(ctx, { at: [f.x, y - 0.13, f.z], size: 0.14, smoke: 0.12, light: false }); fire.strength = 0.6; return { object: g, fire }
}
