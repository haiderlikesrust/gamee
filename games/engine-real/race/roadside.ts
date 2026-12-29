import * as THREE from 'three'
import { clamp, lerp, noise, Rng, smooth } from '../../engine/math'
import { loadTexture, shared } from '../../engine/materials'
import type { Ctx } from '../../engine/types'
import { foliage } from '../grass'
import { sharedUniforms, surface } from '../surface'
import { LEAF_LIGHT } from '../trees'
import type { Cliffs } from './cliffs'
import type { CoastLand } from './coast'
import { EDGES, Edge, type RoadCourse } from './course'
import { finish, type LiveMirror } from './mirror'
import { Scrub, type Growing } from './scrub'
import { BRIDGES, wall } from './strip'

// What lives and stands between the road and the rock: pines that the wind from the
// sea has bent, scrub in the gullies, dry grass on every ledge, a line of poles with
// its wires, signs, reflectors, drains, old walls, paths of goats. Every thing beside
// the road is also written into a list, so that a script can check the rule of
// PLAN 1.2: something near every 0.4 s, something large every 4 s.

export type ItemKind = 'post' | 'sign' | 'pole' | 'tree' | 'rock' | 'drain' | 'trace' | 'bush' | 'tuft' | 'stone'
export interface Item { kind: ItemKind; s: number; /** Metres left of the middle. */ side: number; tall: number }
export interface Roadside { object: THREE.Object3D; items: Item[]; stats: Record<string, number>; relight(): void; update(): void; dispose(): void }

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), W = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0)

// ---- Tufts ------------------------------------------------------------------

/** Dry grass and weeds where the carpet of the land does not reach: on ledges, behind the rail, between the stones. Two crossed cards each, out of the photos of grass.ts. */
interface Tuft { x: number; y: number; z: number; size: number; kind: number; warm: number }
const LEAN = new THREE.Quaternion(), SIDE = new THREE.Vector3(0.35, 0, 0.94)
const CARD = [[0.5, 0.46], [0.5, 0.5], [0.42, 0.72], [0.42, 0.5]] as const
class Tufts {
  readonly object = new THREE.Group(); private readonly pieces: { at: THREE.Vector3; mesh: THREE.InstancedMesh }[] = []; readonly count: number; private readonly mat: THREE.MeshStandardMaterial
  constructor(list: readonly Tuft[], private readonly reach: number) {
    this.count = list.length; const m = (this.mat = new THREE.MeshStandardMaterial({ map: loadTexture('/game-assets/real/nature/meadow.webp', { repeat: false }), alphaTest: 0.36, side: THREE.DoubleSide, roughness: 0.85, alphaToCoverage: true }))
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uGlow: { value: 0.2 }, uTime: shared.time, uWind: shared.wind })
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 iTuft; varying float vUpT; uniform float uTime; uniform vec3 uWind;').replace('#include <begin_vertex>', 'vec3 transformed = position; vUpT = position.y; { vec3 root = instanceMatrix[3].xyz; float a = sin(uTime * 2.1 + root.x * .7 + root.z * .5) * .06 + sin(uTime * 5.3 + root.x * 3.) * .025; transformed.xz += normalize(uWind.xy + 1e-4) * a * position.y * position.y * min(uWind.z, 2.); }').replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = vec2((iTuft.x + clamp(uv.x, .02, .98)) * .25, .5 + clamp(uv.y, .012, .98) * .5);')
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vUpT;').replace('#include <map_fragment>', '#include <map_fragment>\n{ vec2 d = fwidth(vMapUv) * 1024.; diffuseColor.a *= 1. + max(0., log2(max(d.x, d.y))) * .24; diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(.3, .6, .1))) * vec3(1.14, 1.02, .74), diffuseColor.rgb, .4) * mix(.42, 1.05, smoothstep(0., .55, vUpT)); }').replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;').replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${LEAF_LIGHT}`).replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= mix(.45, 1., smoothstep(0., .5, vUpT)); reflectedLight.indirectSpecular *= .2;')
    }
    m.customProgramCacheKey = () => 'realtuft'
    const base = new THREE.BufferGeometry(), pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = []; for (let k = 0; k < 3; k++) { const a = k * 1.047, c = Math.cos(a), s = Math.sin(a), o = k * 4; for (const [x, y] of [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]] as const) { pos.push(c * x - s * 0.08 * y, y, s * x + c * 0.08 * y); uv.push(x + 0.5, y); nor.push(-s * 0.25, 1, c * 0.25) } idx.push(o, o + 1, o + 2, o, o + 2, o + 3) }
    base.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); base.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); base.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); base.setIndex(idx)
    const cells = new Map<string, Tuft[]>(); for (const t of list) { const k = `${Math.floor(t.x / 40)},${Math.floor(t.z / 40)}`; const l = cells.get(k); if (l) l.push(t); else cells.set(k, [t]) }
    for (const l of cells.values()) {
      const g = base.clone(), x = new THREE.InstancedMesh(g, m, l.length), a = new Float32Array(l.length * 4), c = new Float32Array(l.length * 3)
      l.forEach((t, i) => { const [w, h] = CARD[t.kind]!; M.compose(P.set(t.x, t.y - 0.03, t.z), Q.setFromAxisAngle(UP, (t.x * 7.3 + t.z * 3.1) % 6.28).premultiply(LEAN.setFromAxisAngle(SIDE, 0.12 + 0.22 * t.warm)), W.set(t.size * w * 2.1, t.size * h * 1.7, t.size * w * 2.1)); x.setMatrixAt(i, M); a[i * 4] = t.kind; const b = 0.78 + 0.34 * ((t.x * 13.7 + t.z * 5.1) % 1 + 1) % 1; c.set([(0.8 + t.warm * 0.12) * b, 0.84 * b, (0.76 - t.warm * 0.12) * b], i * 3) })
      g.setAttribute('iTuft', new THREE.InstancedBufferAttribute(a, 4)); x.instanceColor = new THREE.InstancedBufferAttribute(c, 3); x.receiveShadow = true; x.castShadow = false; x.userData.noBounce = true; x.computeBoundingSphere(); x.visible = false; this.object.add(x); this.pieces.push({ at: x.boundingSphere!.center.clone(), mesh: x })
    }
  }
  update(eye: THREE.Vector3) { for (const p of this.pieces) p.mesh.visible = p.at.distanceTo(eye) < this.reach }
  dispose() { this.mat.dispose(); for (const p of this.pieces) { p.mesh.geometry.dispose(); p.mesh.dispose() } }
}

// ---- Things people put there ------------------------------------------------

/** Joins boxes, tubes and plates into one shape with colours. */
class Parts {
  p: number[] = []; n: number[] = []; uv: number[] = []; c: number[] = []; idx: number[] = []
  add(g: THREE.BufferGeometry, m: THREE.Matrix4, color: readonly [number, number, number]) { const q = g.getAttribute('position'), r = g.getAttribute('normal'), t = g.getAttribute('uv'), o = this.p.length / 3, nm = new THREE.Matrix3().getNormalMatrix(m); for (let i = 0; i < q.count; i++) { P.fromBufferAttribute(q, i).applyMatrix4(m); this.p.push(P.x, P.y, P.z); P.fromBufferAttribute(r, i).applyMatrix3(nm).normalize(); this.n.push(P.x, P.y, P.z); this.uv.push(t ? t.getX(i) : 0, t ? t.getY(i) : 0); this.c.push(...color) } const x = g.getIndex(); if (x) for (let i = 0; i < x.count; i++) this.idx.push(o + x.getX(i)); else for (let i = 0; i < q.count; i++) this.idx.push(o + i) }
  build() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setIndex(this.idx); g.computeBoundingSphere(); return g }
  /** Cut into squares of so many metres, so that only what is near and in the picture is drawn. */
  pieces(size: number) {
    const by = new Map<string, Parts>(); for (let t = 0; t < this.idx.length; t += 3) { const a = this.idx[t]!, k = `${Math.floor(this.p[a * 3]! / size)},${Math.floor(this.p[a * 3 + 2]! / size)}`; let q = by.get(k); if (!q) by.set(k, q = new Parts()); for (let j = 0; j < 3; j++) { const i = this.idx[t + j]!; let to = q.known.get(i); if (to === undefined) { to = q.p.length / 3; q.known.set(i, to); for (const [l, m, w] of [[this.p, q.p, 3], [this.n, q.n, 3], [this.uv, q.uv, 2], [this.c, q.c, 3]] as const) for (let e = 0; e < w; e++) m.push(l[i * w + e]!) } q.idx.push(to) } }
    return [...by.values()].map((q) => q.build())
  }
  private known = new Map<number, number>()
}
const BOX = new THREE.BoxGeometry(1, 1, 1), ROD = new THREE.CylinderGeometry(1, 1, 1, 9, 1), THIN = new THREE.CylinderGeometry(1, 1, 1, 4, 1, true), DOME = new THREE.SphereGeometry(1, 7, 5)

/** Faces of the signs, painted once: bend to the left, bend to the right, falling stones, speed, arrow board, kilometre stone. */
function signSheet() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const g = c.getContext('2d')!; g.clearRect(0, 0, 1024, 512)
  const tri = (x: number, draw: () => void) => { g.save(); g.translate(x, 0); g.lineJoin = 'round'; g.beginPath(); g.moveTo(128, 26); g.lineTo(238, 226); g.lineTo(18, 226); g.closePath(); g.lineWidth = 26; g.strokeStyle = '#a3231c'; g.fillStyle = '#e4e0d4'; g.stroke(); g.fill(); g.fillStyle = g.strokeStyle = '#17171a'; draw(); g.restore() }
  const bend = (f: number) => () => { g.lineWidth = 17; g.lineCap = 'butt'; g.beginPath(); g.moveTo(128 - 16 * f, 208); g.lineTo(128 - 16 * f, 168); g.quadraticCurveTo(128 - 14 * f, 142, 128 + 14 * f, 124); g.stroke(); g.beginPath(); g.moveTo(128 + 34 * f, 104); g.lineTo(128 + 2 * f, 108); g.lineTo(128 + 26 * f, 142); g.closePath(); g.fill() }
  tri(0, bend(-1)); tri(256, bend(1)); tri(512, () => { g.beginPath(); g.moveTo(66, 208); g.lineTo(66, 150); g.lineTo(92, 132); g.lineTo(100, 160); g.lineTo(120, 170); g.lineTo(126, 208); g.fill(); for (const [x, y, r] of [[142, 150, 9], [160, 176, 11], [146, 196, 8], [178, 200, 9], [128, 128, 6]] as const) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill() } })
  g.save(); g.translate(896, 128); g.beginPath(); g.arc(0, 0, 108, 0, 7); g.fillStyle = '#a3231c'; g.fill(); g.beginPath(); g.arc(0, 0, 82, 0, 7); g.fillStyle = '#e4e0d4'; g.fill(); g.fillStyle = '#17171a'; g.font = 'bold 104px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('70', 0, 6); g.restore()
  // Arrow board, and the same the other way round by its picture coordinates.
  g.fillStyle = '#121214'; g.fillRect(0, 256, 512, 128); g.fillStyle = '#e2ded2'; for (let k = 0; k < 4; k++) { const x = 22 + k * 126; g.beginPath(); g.moveTo(x, 266); g.lineTo(x + 46, 266); g.lineTo(x + 92, 320); g.lineTo(x + 46, 374); g.lineTo(x, 374); g.lineTo(x + 46, 320); g.fill() }
  g.fillStyle = '#ddd8ca'; g.fillRect(512, 256, 256, 256); g.fillStyle = '#9c2a20'; g.fillRect(512, 256, 256, 74); g.fillStyle = '#1b1b1d'; g.textAlign = 'center'; g.font = 'bold 84px Arial, sans-serif'; g.fillText('SS 7', 640, 430)
  g.fillStyle = '#8d8f8d'; g.fillRect(0, 384, 256, 128); g.fillStyle = '#d8d4c8'; g.fillRect(768, 256, 256, 256)
  // Years of sun, dust and rust.
  const d = g.getImageData(0, 0, 1024, 512); for (let y = 0; y < 512; y++) for (let x = 0; x < 1024; x++) { const i = (y * 1024 + x) * 4, n = noise(x / 34, y / 34, 3) * 0.5 + noise(x / 9, y / 60, 4) * 0.5, k = 0.86 + n * 0.16; for (let q = 0; q < 3; q++) d.data[i + q] = lerp(d.data[i + q]! * k, [132, 118, 96][q]!, clamp(0.1 + n * 0.14)) }
  g.putImageData(d, 0, 0); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t
}

export function roadside(ctx: Ctx, course: RoadCourse, land: CoastLand, mirror: LiveMirror, o: { from: number; to: number; rock: Cliffs | null; /** false: no grass around the camera, for a second piece of the same road. The first one has it for the whole land. */ carpet?: boolean }): Roadside {
  const object = new THREE.Group(), items: Item[] = [], r = new Rng(77), v = new THREE.Vector3(), H = (x: number, z: number) => land.height(x, z), q = (ctx.renderer as unknown as { quality: number }).quality, trash: { dispose(): void }[] = []; object.name = 'roadside'; ctx.scene.add(object)
  const onBridge = (s: number, more = 0) => BRIDGES.some(([a, b]) => s > a - more && s < b + more), edgeOf = (s: number, side: number) => (side > 0 ? EDGES.left : EDGES.right).find((e) => s >= e.from && s < e.to)?.kind ?? Edge.rail, at = (s: number, side: number) => { course.point(s, side, v); return v }, i0 = (s: number) => Math.round(s / course.step) % course.count
  const steep = (x: number, z: number) => Math.hypot(H(x + 3, z) - H(x - 3, z), H(x, z + 3) - H(x, z - 3)) / 6, hollow = (x: number, z: number, d: number) => (H(x + d, z) + H(x - d, z) + H(x, z + d) + H(x, z - d)) / 4 - H(x, z)
  /** Direction into the land, for the lean of the pines: away from the sea. */
  const inland = (s: number) => { const y = course.heading(s); return Math.atan2(-Math.sin(y), -Math.cos(y)) }
  let hung = [0, 0]; const plants: Growing[] = [], tufts: Tuft[] = [], long = o.to - o.from, dusty = [0x87805f, 0x737554, 0x8f8564, 0x6b7053, 0x7d8060].map((c) => new THREE.Color(c))
  const near = new Map<string, number>(), free = (x: number, z: number, d: number) => { const k = `${Math.floor(x / d)},${Math.floor(z / d)},${d}`; if (near.has(k)) return false; near.set(k, 1); return true }

  // Pines: in small groups where the cliff begins, on the walls, and in woods up the gullies.
  const pine = (s: number, side: number, size: number, group = 1) => { for (let k = 0; k < group; k++) { const a = s + (k ? r.range(-9, 9) : 0), b = side + (k ? r.range(-5, 5) : 0); if (onBridge(a, 7)) continue; at(a, b); const { x, z } = v, y = o.rock?.top(x, z, 1.6) ?? H(x, z); if (!(y >= 7) || land.strip(x, z) > -0.9 || !free(x, z, 3) || steep(x, z) > 1.5) continue; plants.push({ kind: 'windpine', x, y: y - 0.12, z, size: size * r.range(0.78, 1.18), turn: inland(a) + r.range(-0.45, 0.45), tint: r.chance(0.5) ? 0x9aa07c : 0xa9a883 }); items.push({ kind: 'tree', s: a, side: b, tall: 5 * size }) } }
  for (let s = o.from; s < o.to; s += r.range(34, 72)) { if (r.chance(0.8)) pine(s, r.range(11, 15.5), r.range(0.62, 0.95), r.int(1, 3)) }
  for (let s = o.from + 12; s < o.to; s += r.range(20, 46)) pine(s, -r.range(17.5, 30), r.range(0.7, 1.15), r.int(1, 4))
  for (let k = 0; k < 2600 && plants.length < 340; k++) { const s = o.from + r.next() * long, side = -(24 + 330 * r.next()); at(s, side); const { x, z } = v, y = H(x, z); if (y < 8 || y > 170) continue; const c = hollow(x, z, 14), wood = smooth((c - 0.4) / 2.4) * 0.8 + smooth((noise(x / 95, z / 95, 41) - 0.12) * 3.4) * 0.6, g = steep(x, z); if (g > 0.95 || r.next() > wood) continue; pine(s, side, r.range(0.75, 1.3), r.int(1, 3)) }
  /** Where the wind blows to: from the sea up the slope. */
  const leeward = (x: number, z: number) => Math.atan2(H(x, z + 25) - H(x, z - 25), H(x + 25, z) - H(x - 25, z))
  // Scrub: dense in hollows and in the shade, thin on ridges, never on bare rock.
  const bush = (x: number, z: number, y: number, size: number, dry: number) => { const c = dusty[Math.floor(r.next() * dusty.length)]!; plants.push({ kind: 'bush', x, y: y - 0.05 * size, z, size: size * 1.12, turn: Math.atan2(-Math.sin(leeward(x, z)), Math.cos(leeward(x, z))) + r.range(-0.5, 0.5), dry, tint: dry > 0.8 ? 0x9c8c68 : (c.getHex() as unknown as number) }) }
  const scrub = q === 0 ? 700 : q === 1 ? 1700 : 3000; let put = 0
  for (let k = 0; k < 26000 && put < scrub; k++) {
    const s = o.from + r.next() * long, left = r.chance(0.28), side = left ? r.range(9.3, 40) : -(8.2 + 260 * r.next() ** 1.7); if (onBridge(s, 1.5) && Math.abs(side) < 16) continue; at(s, side); const { x, z } = v, y = H(x, z); if (y < 4.5 || land.strip(x, z) > -0.5) continue
    const g = steep(x, z), soil = land.soil(x, z), clump = noise(x / 13, z / 13, 43) * 0.6 + noise(x / 46, z / 46, 44) * 0.6, want = clamp(0.1 + soil * 0.55 + clump * 1.1 + clamp(hollow(x, z, 9) * 0.35, -0.3, 0.5)) * smooth((1.35 - g) / 0.5) * (Math.abs(side) < 45 ? 1 : 0.7)
    if (r.next() > want || !free(x, z, 1.1) || o.rock?.covered(x, z)) continue; const size = r.range(0.34, 0.8) * (r.chance(0.22) ? 1.6 : 1) * (Math.abs(side) > 60 ? 1.35 : 1); bush(x, z, y, size, r.next()); put++; if (Math.abs(side) < 16) items.push({ kind: 'bush', s, side, tall: size * 1.5 })
  }
  // Ledges of the rock.
  if (o.rock) for (const l of o.rock.ledges) for (let j = l.wide > 3 && !l.hill ? 7 : l.wide > 1.6 ? 4 : 2; j > 0; j--) { const k = r.next(), seam = noise(l.x / 5, l.z / 5 + l.y, 49) > -0.12, dd = (r.next() - 0.55) * l.wide * 0.8, da = r.range(-0.75, 0.75); if (l.y < 5.5) continue; if (l.wide > 0.9 && k < (l.hill ? 0.11 : 0.06)) { bush(l.x, l.z, l.y, r.range(0.26, 0.5) * Math.min(1.7, l.wide), r.next()) } else if (seam && k < 0.85) tufts.push({ x: l.x + l.nx * dd - l.nz * da, y: l.y - 0.02, z: l.z + l.nz * dd + l.nx * da, size: 0.2 + 0.85 * r.next() ** 2.2, kind: r.chance(0.72) ? 1 : r.chance(0.6) ? 2 : r.chance(0.5) ? 3 : 0, warm: r.next() }) }
  // Verge: behind the rail and along the foot of walls, in patches.
  for (let s = o.from; s < o.to; s += 0.22) for (const g of [1, -1]) { if (onBridge(s, 1)) continue; const i = i0(s), face = (g > 0 ? course.faceL : course.faceR)[i]!, rim = (g > 0 ? course.rimL : course.rimR)[i]!, e = edgeOf(s, g), thick = noise(s / 6.5, g * 7, 45) * 0.8 + noise(s / 23, g * 9, 46) * 0.7 + 0.42; if (r.next() > thick) continue; const before = r.chance(e === Edge.rail ? 0.45 : 0.3), side = before ? face - r.range(0.02, 0.42) : r.range(face + (e === Edge.rail ? 0.05 : 0.65), Math.max(face + 0.7, rim + 0.5)); at(s, g * side); const y = side > rim - 0.15 ? H(v.x, v.z) : v.y; tufts.push({ x: v.x, y, z: v.z, size: r.range(0.35, 0.85) * (before ? 0.7 : 1), kind: r.chance(0.74) ? 1 : r.chance(0.55) ? 2 : 3, warm: r.next() }); if (r.chance(0.3)) items.push({ kind: 'tuft', s, side: g * side, tall: 0.4 }) }
  if (o.rock) for (const t of o.rock.stones) { if (tufts.length > 26000) break; if (r.chance(0.12) && t.y > 6) tufts.push({ x: t.x + r.range(-0.6, 0.6) * t.size, y: H(t.x, t.z), z: t.z + r.range(-0.6, 0.6) * t.size, size: r.range(0.5, 0.9), kind: r.chance(0.7) ? 1 : 2, warm: r.next() }) }
  // Nothing hangs in the air: what was planted on land that the picture lowers under rock comes down to what is drawn there.
  if (o.rock) { const held = <T extends { x: number; y: number; z: number }>(l: T[], deep: number) => { let n = 0; for (const p of l) { const y = o.rock!.stand(p.x, p.z), up = p.y - y; if (up !== up && deep < 1 || up > 6 || up < -deep) continue; if (up > 0.25) p.y = y - 0.03; l[n++] = p } const gone = l.length - n; l.length = n; return gone }; hung = [held(plants, 2.5), held(tufts, 0.9)] }
  const woods = new Scrub(ctx, plants), grass = new Tufts(tufts, q === 2 ? 95 : q === 1 ? 60 : 36), carpet = q > 0 && o.carpet !== false ? foliage(ctx, { terrain: land.terrain, density: 0.85, height: 1.05, look: 'dry', reach: q === 2 ? 39 : 32, avoid: (x, z) => land.strip(x, z) > -1.2 || land.kind(x, z) === 3 && land.soil(x, z) < 0.2 || H(x, z) < 3 }) : null; object.add(grass.object)

  // Wood and paint.
  const wood = new Parts(), metal = new Parts(), faces = new Parts(), wires: THREE.Vector3[] = [], box = (x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw: number, tip = 0) => M.compose(P.set(x, y, z), Q.setFromEuler(new THREE.Euler(tip, yaw, 0, 'YXZ')), W.set(sx, sy, sz)).clone()
  const between = (a: THREE.Vector3, b: THREE.Vector3, rad: number) => { const d = b.clone().sub(a), l = d.length(); return M.compose(a.clone().add(b).multiplyScalar(0.5), Q.setFromUnitVectors(UP, d.normalize()), W.set(rad, l, rad)).clone() }
  // A line of poles over the walls on the land side.
  const poles: { top: THREE.Vector3[]; }[] = []
  for (let s = o.from + 22; s < o.to; s += 44 + r.range(-3, 4)) {
    let side = -(18 + 3 * noise(s / 90, 2, 47)); if (onBridge(s, 6)) continue; at(s, side); if (wall(s, -1) < 5) { side = -11.5; at(s, side) } const x = v.x, z = v.z, y0 = o.rock?.top(x, z, 1e3) ?? H(x, z), y = Math.min(y0, H(x, z) + 1.5), yaw = course.heading(s) + r.range(-0.06, 0.06), h = 7.6, lean = r.range(-0.025, 0.025), tone = r.range(0.75, 1.1), c: [number, number, number] = [0.2 * tone, 0.165 * tone, 0.13 * tone]
    wood.add(ROD, box(x, y + h / 2 - 0.6, z, 0.125, h + 1.2, 0.125, yaw, lean), c); const cy = Math.cos(yaw), sy = -Math.sin(yaw), top: THREE.Vector3[] = []; for (const [up, half] of [[h - 0.35, 0.95], [h - 1.05, 0.75]] as const) { wood.add(BOX, box(x + sy * -0.0, y + up, z, half * 2, 0.11, 0.09, yaw), c); for (const e of [-1, -0.35, 0.35, 1]) { if (up < h - 0.6 && Math.abs(e) < 0.5) continue; const px = x + cy * e * (half - 0.08), pz = z + sy * e * (half - 0.08); metal.add(DOME, box(px, y + up + 0.14, pz, 0.045, 0.085, 0.045, 0), [0.32, 0.36, 0.33]); top.push(new THREE.Vector3(px, y + up + 0.2, pz)) } } poles.push({ top }); items.push({ kind: 'pole', s, side, tall: h })
  }
  for (let k = 1; k < poles.length; k++) { const a = poles[k - 1]!.top, b = poles[k]!.top; if (a[0]!.distanceTo(b[0]!) > 75) continue; for (let i = 0; i < a.length; i++) { const n = 9, sag = 0.75 + 0.1 * i, pt = (t: number) => a[i]!.clone().lerp(b[i]!, t).setY(lerp(a[i]!.y, b[i]!.y, t) - sag * 4 * t * (1 - t)); for (let j = 0; j < n; j++) wires.push(pt(j / n), pt((j + 1) / n)) } }
  // Reflector posts behind the rail, every 25 m, signs before bends, kilometre stones, arrow boards where it bends hard.
  const plate = (s: number, side: number, up: number, w: number, h: number, u: readonly [number, number, number, number], facing: number, round = false) => { at(s, side); const g = round ? new THREE.CircleGeometry(0.5, 28) : new THREE.PlaneGeometry(1, 1), t = g.getAttribute('uv'); for (let i = 0; i < t.count; i++) t.setXY(i, lerp(u[0], u[2], t.getX(i)), lerp(1 - u[3], 1 - u[1], t.getY(i))); const yaw = course.heading(s) + facing; faces.add(g, box(v.x + Math.sin(yaw) * 0.022, v.y + up, v.z + Math.cos(yaw) * 0.022, w, h, 1, yaw), [1, 1, 1]); return yaw }
  for (let s = Math.ceil(o.from / 25) * 25; s < o.to; s += 25) for (const g of [1, -1]) { if (onBridge(s, 2)) continue; const face = (g > 0 ? course.faceL : course.faceR)[i0(s)]!, e = edgeOf(s, g), side = g * (e === Edge.rail ? face + 0.38 : face - 0.17); at(s, side); const y = v.y, yaw = course.heading(s), tip = r.range(-0.05, 0.05); metal.add(BOX, box(v.x, y + 0.5, v.z, 0.11, 1.05, 0.05, yaw, tip), [0.62, 0.6, 0.55]); metal.add(BOX, box(v.x, y + 0.86, v.z, 0.114, 0.2, 0.054, yaw, tip), [0.03, 0.03, 0.03]); metal.add(BOX, box(v.x, y + 0.87, v.z, 0.05, 0.12, 0.06, yaw, tip), g > 0 ? [0.5, 0.5, 0.48] : [0.55, 0.16, 0.03]); items.push({ kind: 'post', s, side, tall: 1 }) }
  for (let s = o.from; s < o.to; s += 4) for (const g of [1, -1]) if (edgeOf(s, g) === Edge.rail || onBridge(s)) items.push({ kind: 'post', s, side: g * (g > 0 ? course.faceL : course.faceR)[i0(s)]!, tall: 0.75 })
  const post = (s: number, side: number, h: number) => { at(s, side); metal.add(ROD, box(v.x, v.y + h / 2 - 0.25, v.z, 0.03, h + 0.5, 0.03, 0), [0.3, 0.31, 0.31]) }
  // 0 bend left, 1 bend right, 2 stones, 3 seventy.
  const U: readonly (readonly [number, number, number, number])[] = [[0.002, 0.004, 0.248, 0.496], [0.252, 0.004, 0.498, 0.496], [0.502, 0.004, 0.748, 0.496], [0.752, 0.004, 0.998, 0.496]]
  const sign = (s: number, g: number, kind: number) => { if (onBridge(s, 2)) return; const face = (g > 0 ? course.faceL : course.faceR)[i0(s)]!, e = edgeOf(s, g), side = g * (e === Edge.rail ? face + 0.55 : face + 0.3); post(s, side, 2.75); const back = g > 0 ? 0 : Math.PI; plate(s, side, 2.4, 0.86, 0.86, U[kind]!, back + (g > 0 ? 0.06 : -0.06), kind === 3); at(s, side); items.push({ kind: 'sign', s, side, tall: 2.8 }) }
  // Right of the road for the cars of this lap: faces look back along it.
  for (const [s, g, k] of [[508, -1, 2], [566, 1, 1], [648, -1, 0], [742, -1, 2], [872, -1, 1], [962, -1, 3], [1142, -1, 0], [1216, 1, 0], [1262, -1, 2], [1348, -1, 1], [1418, 1, 3]] as const) if (s > o.from && s < o.to) sign(s, g, k)
  for (let s = o.from; s < o.to; s += 9) { const b = course.bends[i0(s)]!; if (Math.abs(b) < 1 / 210 || onBridge(s, 4)) continue; const g = b > 0 ? -1 : 1; if (Math.floor(s / 9) % 2) continue; const face = (g > 0 ? course.faceL : course.faceR)[i0(s)]!, side = g * (face + 0.42); for (const e of [-0.42, 0.42]) { at(s, side + e); metal.add(BOX, box(v.x, v.y + 0.62, v.z, 0.05, 1.5, 0.05, 0), [0.28, 0.29, 0.29]) } const flip = b > 0; plate(s, side, 1.12, 1.35, 0.42, flip ? [0.5, 0.502, 0, 0.748] : [0, 0.502, 0.5, 0.748], Math.PI); plate(s, side, 1.12, 1.35, 0.42, [0.01, 0.76, 0.24, 0.99], 0); items.push({ kind: 'sign', s, side, tall: 1.4 }) }
  for (let s = Math.ceil(o.from / 200) * 200; s < o.to; s += 200) { const side = -(course.faceR[i0(s)]! - 0.24); if (onBridge(s, 3)) continue; at(s, side); const yaw = course.heading(s); metal.add(BOX, box(v.x, v.y + 0.3, v.z, 0.34, 0.75, 0.2, yaw), [0.55, 0.53, 0.47]); plate(s - 0.12, side, 0.4, 0.33, 0.5, [0.5, 0.5, 0.75, 1], Math.PI); items.push({ kind: 'sign', s, side, tall: 0.7 }) }
  // Water of the hills: grates in the gutter, and a pipe out of the wall with its dark run.
  // Lanterns of the bridge, on the pillars of its parapet.
  { const [a, b] = BRIDGES[1], n = Math.round((b - a + 6) / 7.2), len = (b - a + 6) / n, c: [number, number, number] = [0.085, 0.1, 0.09]; for (let i = 2; i < n; i += 4) for (const g of [1, -1]) { const s = a - 3 + i * len; if (s < o.from || s > o.to) continue; at(s, g * 5.95); const x = v.x, z = v.z, y = v.y + 1.03, yaw = course.heading(s), ix = -Math.cos(yaw) * g, iz = Math.sin(yaw) * g, p = (d: number, h: number) => new THREE.Vector3(x + ix * d, y + h, z + iz * d)
    metal.add(BOX, box(x, y + 0.02, z, 0.3, 0.04, 0.3, yaw), c); metal.add(ROD, box(x, y + 0.45, z, 0.085, 0.9, 0.085, yaw), c); metal.add(ROD, box(x, y + 2.5, z, 0.05, 3.4, 0.05, yaw), c); const arm = [p(0, 4.1), p(0.05, 4.5), p(0.24, 4.82), p(0.55, 4.96), p(0.95, 4.95)]; for (let k = 1; k < arm.length; k++) metal.add(ROD, between(arm[k - 1]!, arm[k]!, 0.032), c)
    const q = p(1.05, 4.86); metal.add(DOME, box(q.x, q.y + 0.04, q.z, 0.2, 0.13, 0.2, yaw), c); metal.add(DOME, box(q.x, q.y - 0.02, q.z, 0.12, 0.13, 0.12, yaw), [0.62, 0.6, 0.52]); items.push({ kind: 'pole', s, side: g * 5.95, tall: 5 }) } }
  for (let s = o.from + 18; s < o.to; s += 37) for (const g of [1, -1]) { if (BRIDGES.some(([a, b]) => Math.abs(s - a) < 3 || Math.abs(s - b) < 3) || (g > 0 && Math.floor(s / 37) % 2)) continue; const side = g * 5.42, yaw = course.heading(s); at(s, side); const y = v.y + 0.012; for (const [a, b, w, l] of [[-0.2, 0, 0.05, 0.86], [0.2, 0, 0.05, 0.86], [0, -0.4, 0.44, 0.05], [0, 0.4, 0.44, 0.05]] as const) metal.add(BOX, box(v.x + Math.cos(yaw) * a + Math.sin(yaw) * b, y, v.z - Math.sin(yaw) * a + Math.cos(yaw) * b, w, 0.03, l, yaw), [0.13, 0.115, 0.1]); metal.add(BOX, box(v.x, y - 0.012, v.z, 0.4, 0.012, 0.8, yaw), [0.004, 0.004, 0.004]); for (let k = -4; k < 5; k++) metal.add(BOX, box(v.x + Math.sin(yaw) * k * 0.085, y - 0.002, v.z + Math.cos(yaw) * k * 0.085, 0.38, 0.022, 0.032, yaw), [0.12, 0.105, 0.09]); items.push({ kind: 'drain', s, side, tall: 0 }) }
  // Traces of the people of the road: tar, tyre marks and patches lie on the asphalt already (course.ts), here is what they left beside it.
  for (const p of course.patches) for (let s = p.s; s < p.s + Math.max(1, p.long); s += 40) if (s > o.from && s < o.to) items.push({ kind: 'trace', s, side: p.side, tall: 0 })

  // Old walls of dry stone on the hills, and paths that goats have trodden along the slope.
  const stone = new Parts(), ways: [number, number][][] = [], along = (s0: number, side0: number, n: number, climb: number) => { at(s0, side0); let x = v.x, z = v.z; const l: [number, number][] = [[x, z]]; for (let k = 0; k < n; k++) { const gx = H(x + 5, z) - H(x - 5, z), gz = H(x, z + 5) - H(x, z - 5), q1 = 1 / Math.max(0.3, Math.hypot(gx, gz)), wob = noise(k / 7, s0, 48) * 0.5; x += (-gz * q1 + gx * q1 * (climb + wob)) * 3; z += (gx * q1 + gz * q1 * (climb + wob)) * 3; if (H(x, z) < 6 || land.strip(x, z) > -7) break; l.push([x, z]) } return l }
  for (const [s, side, n, c] of [[590, -44, 60, 0.12], [760, -78, 80, -0.1], [905, -46, 60, 0.16], [980, -90, 70, 0.05], [1165, -62, 90, 0.1], [1240, -110, 80, -0.08], [1330, -58, 70, 0.14]] as const) if (s > o.from && s < o.to) { ways.push(along(s, side, n, c), along(s + 30, side - 14, n, -c)) }
  land.tread(ways.filter((l) => l.length > 5))
  const dryBox = new THREE.BoxGeometry(1, 1, 1, 1, 1, 1); for (const [s, side, n, c] of [[640, -52, 26, 0.5], [840, -58, 30, 0.02], [1190, -70, 34, 0.04], [1290, -48, 26, 0.6], [1370, -84, 30, 0]] as const) { if (s < o.from || s > o.to) continue; const l = along(s, side, n, c); for (let i = 1; i < l.length; i++) { const [ax, az] = l[i - 1]!, [bx, bz] = l[i]!, d = Math.hypot(bx - ax, bz - az), m = Math.round(d / 0.46), yaw = Math.atan2(bx - ax, bz - az); for (let k = 0; k < m; k++) { if (noise((i * 3 + k * 0.4) / 9, s, 49) > 0.42) continue; const t = (k + r.next() * 0.4) / m, x = lerp(ax, bx, t), z = lerp(az, bz, t), y = H(x, z), rows = noise((i * 3 + k * 0.4) / 5, s, 50) > 0.1 ? 3 : 4; for (let j = 0; j < rows; j++) { const w = r.range(0.34, 0.6), h = r.range(0.17, 0.26), g = r.range(0.75, 1.15); stone.add(dryBox, M.compose(P.set(x + r.range(-0.05, 0.05), y + 0.08 + j * 0.2, z + r.range(-0.05, 0.05)), Q.setFromEuler(new THREE.Euler(r.range(-0.09, 0.09), yaw + r.range(-0.18, 0.18), r.range(-0.09, 0.09))), W.set(r.range(0.36, 0.52) - j * 0.03, h, w)).clone(), [g, g * 0.97, g * 0.9]) } } } }
  const signs = signSheet(), mats = { wood: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }), metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.15 }), face: new THREE.MeshStandardMaterial({ map: signs, roughness: 0.55, alphaTest: 0.5 }), back: new THREE.MeshStandardMaterial({ map: signs, roughness: 0.6, alphaTest: 0.5, side: THREE.BackSide }), stone: surface('rubble' as never, { size: 1.2 } as never) as THREE.MeshStandardMaterial }
  { const map = loadTexture('/game-assets/real/nature/bark-pine.webp'); mats.wood.map = map; mats.stone.vertexColors = false }
  mats.back.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb = vec3(.2, .205, .2) * (.8 + diffuseColor.g * .3);') }; mats.back.customProgramCacheKey = () => 'signback'
  const show = (p: Parts, m: THREE.Material, name: string, cast = true) => { if (!p.idx.length) return null; const x = new THREE.Mesh(p.build(), m); x.name = name; x.castShadow = cast; x.receiveShadow = true; object.add(x); trash.push(x.geometry); return x }
  // Poles, posts and old walls in squares, each drawn as far as it is more than a dot.
  const squares: { mesh: THREE.Mesh; far: number; cast: boolean }[] = [], split = (p: Parts, m: THREE.Material, name: string, far: number, cast = true) => { for (const g of p.pieces(170)) { const x = new THREE.Mesh(g, m); x.name = name; x.castShadow = cast; x.receiveShadow = true; object.add(x); trash.push(g); squares.push({ mesh: x, far, cast }) } }
  split(wood, mats.wood, 'poles', 900); split(metal, mats.metal, 'posts', 330); show(faces, mats.face, 'signs'); show(faces, mats.back, 'sign backs', false); { // A wire is thinner than a dot of the picture: a line that only gets paler.
    const g = new THREE.BufferGeometry().setFromPoints(wires), m = new THREE.LineBasicMaterial({ color: 0x0b0b0c, transparent: true, depthWrite: false }); m.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vThin;').replace('#include <project_vertex>', '#include <project_vertex>\nvThin = clamp(19. / gl_Position.w, .0, .9);'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vThin;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a = vThin;') }
    const l = new THREE.LineSegments(g, m); l.name = 'wires'; l.matrixAutoUpdate = false; l.castShadow = l.receiveShadow = false; object.add(l); trash.push(m, g) } split(stone, mats.stone, 'old walls', 420, false); trash.push(signs, mats.wood, mats.metal, mats.face); void sharedUniforms

  // Rails for the mirror of the car: posts and the three folds of the beam. It finds the plants by itself.
  const copies: { g: THREE.BufferGeometry; tone: Float32Array }[] = [], cells = new Map<number, Parts>(); for (const i of items) if (i.kind === 'post' && i.tall === 0.75) {
    const k = Math.floor(i.s / 120), p = cells.get(k) ?? new Parts(), g = Math.sign(i.side), yaw = course.heading(i.s + 2); cells.set(k, p); at(i.s, i.side + g * 0.09); p.add(BOX, box(v.x, v.y + 0.33, v.z, 0.12, 0.72, 0.12, yaw), [0.16, 0.16, 0.16]); if (onBridge(i.s)) continue
    at(i.s, i.side); const y0 = v.y; at(i.s + 4, i.side); const tip = Math.atan2(y0 - v.y, 4); at(i.s + 2, i.side - g * 0.03); for (const [y, h, t] of [[0.735, 0.05, 0.5], [0.655, 0.09, 0.3], [0.57, 0.07, 0.09], [0.47, 0.1, 0.24]] as const) p.add(BOX, box(v.x, v.y + y, v.z, 0.05, h, 4.03, yaw, tip), [t, t, t * 1.02])
  }
  for (const p of cells.values()) { const g = p.build(), tone = (g.getAttribute('color').array as Float32Array).slice(); g.deleteAttribute('uv'); copies.push({ g, tone }) }
  const light = () => { for (const { g, tone } of copies) { let k = 0; finish(ctx, g, { albedo: () => [tone[k++]!, tone[k++]!, tone[k++]!], open: 0.8 }); g.getAttribute('color').needsUpdate = true } }; light(); for (const { g } of copies) mirror.add(g, undefined, 60)
  const stats = { plants: plants.length, pines: plants.filter((p) => p.kind === 'windpine').length, tufts: tufts.length, hung: hung[0]! + hung[1]!, items: items.length }
  return { object, items, stats, relight: light, update() {
    const eye = ctx.camera.position, level = Math.round((ctx.renderer as unknown as { quality: number }).quality); grass.update(eye); if (carpet) carpet.object.visible = level > 0
    for (const s of squares) { const b = s.mesh.geometry.boundingSphere!; s.mesh.visible = b.center.distanceTo(eye) - b.radius < s.far * (level > 1 ? 1 : level > 0 ? 0.6 : 0.4); s.mesh.castShadow = s.cast && level > 0 }
  }, dispose() { object.removeFromParent(); woods.dispose(); carpet?.dispose(); grass.dispose(); for (const t of trash) t.dispose(); for (const { g } of copies) g.dispose() } }
}
