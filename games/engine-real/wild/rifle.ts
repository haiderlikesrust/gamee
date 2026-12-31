import * as THREE from 'three'
import { clamp } from '../../engine/math'
import type { Vec3 } from '../../engine/math'
import { Field, Forge, gunMaterial, gunUniforms, type Built, type Corner } from '../gunparts'
import { grasp, handTurn, POSES, press } from '../hands'
import { finish } from '../later'

// The hunter's rifle: bolt action, walnut, blued steel, a small telescope, a leather sling. Our own design, after no maker.
// It points along +z, +y is up, +x is its left. The origin lies at the trigger. Metres.

export const BORE = 0.055, MUZZLE = new THREE.Vector3(0, BORE, 0.618), PORT = new THREE.Vector3(-0.018, 0.07, 0.045), BUTT = new THREE.Vector3(0, -0.035, -0.362)
/** Axis of the telescope, its eye end, and where the eye belongs. */
export const SCOPE = { y: 0.0985, back: -0.112, front: 0.212, eye: new THREE.Vector3(0, 0.0985, -0.195) }
/** Where the cheek lies on the comb. */
export const COMB = new THREE.Vector3(0.012, 0.036, -0.2)
const FRONT = new THREE.Vector3(0, 0.0125, 0.262), REAR = new THREE.Vector3(0, -0.086, -0.262)

interface Ring { z: number; y: number; w: number; d: number; n: number }
/** The stock from the butt to the tip: middle, half width, half depth, squareness. */
const STOCK: Ring[] = [
  { z: -0.348, y: -0.041, w: 0.0205, d: 0.0625, n: 2.35 }, { z: -0.31, y: -0.0365, w: 0.0212, d: 0.0605, n: 2.3 }, { z: -0.25, y: -0.022, w: 0.0212, d: 0.054, n: 2.25 }, { z: -0.19, y: -0.008, w: 0.0202, d: 0.0435, n: 2.2 }, { z: -0.148, y: -0.0015, w: 0.0188, d: 0.0365, n: 2.15 }, { z: -0.118, y: -0.0055, w: 0.0178, d: 0.0375, n: 2.1 },
  { z: -0.094, y: -0.0085, w: 0.0172, d: 0.0385, n: 2.1 }, { z: -0.072, y: -0.003, w: 0.0172, d: 0.0345, n: 2.15 }, { z: -0.052, y: 0.011, w: 0.0178, d: 0.026, n: 2.3 }, { z: -0.03, y: 0.0255, w: 0.0195, d: 0.0205, n: 2.8 }, { z: 0.0, y: 0.0285, w: 0.0208, d: 0.0205, n: 3.2 }, { z: 0.06, y: 0.0275, w: 0.0212, d: 0.0215, n: 3.3 }, { z: 0.125, y: 0.029, w: 0.0208, d: 0.0205, n: 3 },
  { z: 0.17, y: 0.0315, w: 0.0192, d: 0.0185, n: 2.6 }, { z: 0.23, y: 0.034, w: 0.0176, d: 0.0165, n: 2.4 }, { z: 0.29, y: 0.0375, w: 0.0156, d: 0.014, n: 2.3 }, { z: 0.322, y: 0.0395, w: 0.0143, d: 0.0125, n: 2.25 },
]
const cr = (a: number, b: number, c: number, d: number, t: number) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t)
function ring(z: number): Ring { let i = 0; while (i < STOCK.length - 2 && STOCK[i + 1]!.z < z) i++; const g = (k: number) => STOCK[clamp(i + k, 0, STOCK.length - 1)]!, t = (z - g(0).z) / (g(1).z - g(0).z), f = (k: keyof Ring) => cr(g(-1)[k], g(0)[k], g(1)[k], g(2)[k], t); return { z, y: f('y'), w: f('w'), d: f('d'), n: f('n') } }
/** Place on the wood: height angle a from the side (0) to the top (1.57). */
const wood = (z: number, a: number, out = 0): Vec3 => { const r = ring(z), c = Math.cos(a), s = Math.sin(a); return [(r.w + out) * Math.sign(c) * Math.abs(c) ** (2 / r.n), r.y + (r.d + out) * Math.sign(s) * Math.abs(s) ** (2 / r.n), z] }

/** Cut checkering: rows of small pyramids that lie on the wood. */
function checkers(f: Forge, edge: (u: number) => [number, number], z0: number, z1: number, nz: number, na: number) {
  const P = (i: number, j: number, h: number) => { const u = i / nz, z = z0 + (z1 - z0) * u, [a0, a1] = edge(u); return wood(z, a0 + (a1 - a0) * (j / na), h) }
  for (let i = 0; i < nz; i++) for (let j = 0; j < na; j++) {
    // Diamonds: every second row is shifted by half a step.
    if ((i + j) % 2) continue; if (!i || !j || i >= nz - 1 || j >= na - 1) continue
    const t = P(i, j, 0.00085), q = [P(i - 1, j, 0), P(i, j - 1, 0), P(i + 1, j, 0), P(i, j + 1, 0)]
    for (let k = 0; k < 4; k++) { const a = q[k]!, b = q[(k + 1) % 4]!, u = [a[0] - t[0], a[1] - t[1], a[2] - t[2]], v = [b[0] - t[0], b[1] - t[1], b[2] - t[2]], n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!], l = Math.hypot(n[0]!, n[1]!, n[2]!) || 1, s = n[0]! * Math.sign(t[0]) + n[1]! * (t[1] - ring(t[2]).y) * 20 < 0 ? -1 : 1, N: Vec3 = [(n[0]! / l) * s, (n[1]! / l) * s, (n[2]! / l) * s]; f.tri(t, a, b, N, N, N) }
  }
}
type Part = (name: string, at: Vec3, draw: () => void) => void
const WALNUT = '#5a3a22', DARK = '#3a2415'
function draw(f: Forge, part: Part) {
  // Stock, dark tip of horn, rubber plate with a thin black line before it.
  f.use('wood', { color: WALNUT, rough: 0.46, wear: 0.4 }).loft(STOCK.map((r) => ({ at: [0, r.y, r.z] as Vec3, w: r.w, d: r.d, n: r.n })), { axis: 'z', seg: f.fine ? 40 : 10, steps: f.fine ? 5 : 1, cap: 0.0004 })
  f.use('plastic', { color: '#16120f', rough: 0.36 }).loft([[0.3222, 0], [0.336, 0.0002], [0.346, 0.0016], [0.3505, 0.0046]].map(([z, s]) => ({ at: [0, 0.0395 + s! * 0.3, z!] as Vec3, w: 0.0143 - s!, d: 0.0125 - s!, n: 2.25 })), { axis: 'z', seg: f.fine ? 40 : 10, steps: 3, cap: 0.0025 })
  f.use('plastic', { color: '#100f0e', rough: 0.5 }).loft([{ at: [0, -0.041, -0.3515], w: 0.0204, d: 0.0624, n: 2.35 }, { at: [0, -0.041, -0.3484], w: 0.0205, d: 0.0625, n: 2.35 }], { axis: 'z', seg: f.fine ? 40 : 10, steps: 1, cap: 0 })
  f.use('rubber', { color: '#2a1a14' }).loft([{ at: [0, -0.0412, -0.3665], w: 0.0197, d: 0.0612, n: 2.35 }, { at: [0, -0.041, -0.3625], w: 0.0204, d: 0.0624, n: 2.35 }, { at: [0, -0.041, -0.3518], w: 0.0204, d: 0.0624, n: 2.35 }], { axis: 'z', seg: f.fine ? 40 : 10, steps: 3, cap: 0.0022 })
  f.detail(() => f.both(() => {
    f.use('wood', { color: DARK, rough: 0.72, wear: 0.5 }); checkers(f, (u) => { const m = Math.sin(Math.PI * clamp(u * 1.0)) ** 0.5; return [-0.95 * m, 0.62 * m] }, -0.118, -0.046, 40, 34)
    checkers(f, (u) => { const m = Math.min(1, Math.min(u, 1 - u) * 7); return [-0.35 - 0.75 * m, -0.35 + 0.5 * m] }, 0.158, 0.292, 74, 26)
    // Two cross screws that hold the recoil.
    f.use('blued'); f.screw([ring(0.125).w - 0.0001, 0.031, 0.132], [1, 0, 0], 0.004, { slot: true }); f.screw([ring(0.0).w - 0.0001, 0.028, 0.006], [1, 0, 0], 0.0036, { slot: true })
  }))
  // Barrel: thick at the chamber, slim at the muzzle, with a crowned end.
  f.use('blued', { color: '#1d2026', rough: 0.27 }).turn([[0.14, 0.0149], [0.176, 0.0149, 0.01], [0.225, 0.0118, 0.05], [0.42, 0.0096, 0.2], [0.6135, 0.0083], [0.618, 0.0072, 0.002], [0.6172, 0.0042], [0.56, 0.0042]], { at: [0, BORE, 0], seg: f.fine ? 40 : 10 })
  f.use('dark').tube(0.55, 0.605, 0.0042, { at: [0, BORE, 0], seg: 14 })
  // Receiver: a tube with a flat bridge, an opening on the right, and the tang behind it.
  f.use('blued', { color: '#22252b', rough: 0.3 })
  const wide = (z0: number, z1: number, a0: number, a1: number, r = 0.0168) => { const n = f.fine ? 18 : 6, P: Corner[] = []; for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n; P.push([Math.cos(a) * r, Math.sin(a) * r, 0]) } for (let i = n; i >= 0; i--) { const a = a0 + ((a1 - a0) * i) / n; P.push([Math.cos(a) * 0.0122, Math.sin(a) * 0.0122, 0]) } f.prism(P, z1 - z0, { axis: 'z', at: [0, BORE, (z0 + z1) / 2], bevel: 0.0007, corner: 0.0003 }) }
  wide(-0.045, -0.006, -0.5, Math.PI + 0.5); wide(0.086, 0.152, -0.6, Math.PI + 0.6); wide(-0.0062, 0.0862, -0.6, 1.62); wide(-0.0062, 0.0862, Math.PI - 0.12, Math.PI + 0.6)
  f.prism([[-0.0075, BORE + 0.013], [0.0075, BORE + 0.013], [0.0062, BORE + 0.0198, 0.001], [-0.0062, BORE + 0.0198, 0.001]], 0.036, { axis: 'z', at: [0, 0, -0.0255], bevel: 0.0007 }); f.prism([[-0.0075, BORE + 0.013], [0.0075, BORE + 0.013], [0.0062, BORE + 0.0198, 0.001], [-0.0062, BORE + 0.0198, 0.001]], 0.052, { axis: 'z', at: [0, 0, 0.119], bevel: 0.0007 })
  f.prism([[-0.082, 0.0355, 0.003], [-0.046, 0.0555, 0.004], [-0.043, 0.049], [-0.05, 0.034], [-0.08, 0.026, 0.002]], 0.0125, { bevel: 0.0016 })
  // Floor plate, guard and trigger.
  f.use('blued', { color: '#1b1d22', rough: 0.34 }).prism([[-0.012, -0.052, 0.006], [0.012, -0.052, 0.006], [0.0118, 0.04, 0.006], [-0.0118, 0.04, 0.006]], 0.0022, { axis: 'y', at: [0, 0.0058, 0.094], bevel: 0.0008 })
  f.prism([[-0.047, 0.0075], [-0.0475, -0.0085, 0.012], [-0.034, -0.0225, 0.013], [0.014, -0.0235, 0.014], [0.0285, -0.0135, 0.012], [0.037, 0.0075]], 0.0118, { bevel: 0.0013, holes: [[[-0.0425, 0.0095, 0.001], [-0.0435, -0.0075, 0.01], [-0.033, -0.0195, 0.011], [0.0132, -0.0205, 0.012], [0.0252, -0.0125, 0.01], [0.032, 0.0095, 0.001]]] })
  f.detail(() => { f.use('dark').box([0.013, 0.003, 0.03], { at: [0, 0.0075, 0.0] }); f.use('blued').screw([0, 0.0046, 0.134], [0, -1, 0], 0.0042, { slot: true, high: 0.0006 }); f.turn([[-0.0012, 0], [-0.0012, 0.0036], [0.0036, 0.0036, 0.001], [0.0036, 0]], { at: [0.0142, 0.03, 0.026], rot: [0, Math.PI / 2, 0], seg: 18 }) })
  part('trigger', [0, 0.009, 0.0], () => f.use('blued', { color: '#2a2c31' }).prism([[-0.0045, 0.004], [0.0045, 0.004], [0.0055, -0.0078, 0.01], [0.0092, -0.0205, 0.002], [0.006, -0.0238, 0.0015], [0.0014, -0.0145, 0.012], [-0.0026, -0.006, 0.006]], 0.0068, { bevel: 0.0015 }))
  // Swivels for the sling.
  f.use('blued', { rough: 0.35 }); for (const [p, k] of [[FRONT, 1], [REAR, 1]] as const) { const y = p.y + 0.0125 * k; f.turn([[-0.001, 0.0055], [0.001, 0.0055, 0.0005], [0.0035, 0.0032], [0.0065, 0.0032, 0.001], [0.0065, 0]], { at: [0, y - 0.002, p.z], rot: [Math.PI / 2, 0, 0], seg: 18 }); f.wire([[0.0035, y - 0.006, p.z], [0.0135, y - 0.0068, p.z], [0.0145, y - 0.0145, p.z], [0, y - 0.0165, p.z], [-0.0145, y - 0.0145, p.z], [-0.0135, y - 0.0068, p.z], [-0.0035, y - 0.006, p.z]], 0.0016, { seg: 9, steps: 34 }) }
  // Telescope with its bases, rings and turrets.
  const { y, back, front } = SCOPE, tube = 0.0129, glass = { color: '#15171a', rough: 0.4, metal: 0.55 }
  f.use('anodized', glass).turn([[back + 0.012, 0.0176], [back, 0.0183], [back, 0.0204, 0.001], [back + 0.026, 0.0204, 0.002], [back + 0.03, 0.0191], [back + 0.044, 0.0191, 0.003], [back + 0.062, tube, 0.01], [front - 0.074, tube, 0.01], [front - 0.04, 0.0232, 0.008], [front - 0.002, 0.0232, 0.0014], [front, 0.0228], [front, 0.0205], [front - 0.013, 0.0199]], { at: [0, y, 0], seg: f.fine ? 48 : 12 })
  f.detail(() => { f.use('anodized', { ...glass, rough: 0.62 }); for (let i = 0; i < 30; i++) { const a = (i / 30) * Math.PI * 2; f.box([0.0017, 0.0012, 0.02], { at: [Math.cos(a) * 0.0204, y + Math.sin(a) * 0.0204, back + 0.0135], rot: [0, 0, a + Math.PI / 2], bevel: 0.0004 }) } })
  f.use('plastic', { color: '#0d1016', rough: 0.05, wear: 0 }).turn([[back + 0.0115, 0.0177], [back + 0.0085, 0.009], [back + 0.0078, 0]], { at: [0, y, 0], seg: 32 }); f.use('plastic', { color: '#171226', rough: 0.05, wear: 0 }).turn([[front - 0.0125, 0.02], [front - 0.0085, 0.011], [front - 0.0072, 0]], { at: [0, y, 0], seg: 36 })
  f.use('anodized', glass); const mid = 0.046; f.box([0.0225, 0.0225, 0.028], { at: [0, y, mid], bevel: 0.003, corner: 0.004 })
  for (const [rot, at] of [[[-Math.PI / 2, 0, 0], [0, y + 0.0105, mid]], [[0, -Math.PI / 2, 0], [-0.0105, y, mid]]] as [Vec3, Vec3][]) f.group({ at, rot }, () => { f.use('anodized', glass).turn([[0, 0.0098], [0.0035, 0.0098, 0.0006], [0.0035, 0.0088], [0.0135, 0.0086, 0.0014], [0.0135, 0]], { seg: f.fine ? 30 : 8 }); f.detail(() => { for (let i = 0; i < 22; i++) { const a = (i / 22) * Math.PI * 2; f.box([0.0012, 0.0012, 0.007], { at: [Math.cos(a) * 0.0087, Math.sin(a) * 0.0087, 0.0085], rot: [0, 0, a], bevel: 0.0003 }) } }) })
  for (const z of [-0.02, 0.108]) { f.use('blued', { rough: 0.36 }).turn([[z - 0.0085, tube - 0.0004], [z - 0.0085, tube + 0.0034, 0.0012], [z + 0.0085, tube + 0.0034, 0.0012], [z + 0.0085, tube - 0.0004]], { at: [0, y, 0], seg: f.fine ? 36 : 10 }); f.box([0.0135, y - tube - BORE - 0.0165, 0.015], { at: [0, (y - tube + BORE + 0.0185) / 2, z], bevel: 0.0014 }); f.detail(() => f.both(() => { f.box([0.0052, 0.0085, 0.0125], { at: [0.0172, y, z], bevel: 0.0011 }); f.screw([0.0172, y + 0.0042, z], [0, 1, 0], 0.0022) })) }
  // The bolt: body, shroud, handle with its ball, small wing of the safety.
  part('bolt', [0, BORE, 0], () => {
    f.use('steel', { color: '#8b8b8e', rough: 0.24 }).tube(-0.046, 0.088, 0.0104, { seg: f.fine ? 30 : 8 }); f.use('blued', { color: '#22252b' }).turn([[-0.086, 0], [-0.086, 0.0052], [-0.083, 0.0098, 0.003], [-0.058, 0.0128, 0.004], [-0.046, 0.0132, 0.001], [-0.046, 0.0104]], { seg: f.fine ? 32 : 8 })
    f.use('steel', { color: '#7d7d81', rough: 0.25 }).wire([[-0.006, -0.0005, -0.0375], [-0.0205, -0.006, -0.0375], [-0.034, -0.0165, -0.0395], [-0.0445, -0.0275, -0.0425]], 0.0044, { seg: 14, steps: 22 }); f.group({ at: [-0.0468, -0.0303, -0.0432] }, () => f.turn([[-0.0088, 0], [-0.0086, 0.0032, 0.002], [-0.0055, 0.0072, 0.004], [0, 0.0089, 0.006], [0.0055, 0.0072, 0.004], [0.0086, 0.0032, 0.002], [0.0088, 0]], { seg: 26, bevel: 0.002 })); f.detail(() => { f.use('dark').box([0.0016, 0.006, 0.036], { at: [-0.0102, 0.0012, 0.05], bevel: 0.0004 }) })
    f.use('steel', { color: '#6f6f73', rough: 0.35 }).prism([[-0.064, 0.009], [-0.052, 0.009], [-0.05, 0.0165, 0.002], [-0.058, 0.018, 0.002]], 0.0042, { at: [-0.0105, 0, 0], bevel: 0.001 })
  })
}
export interface RifleParts { body: Built; bolt: Built; trigger: Built }
let made: { fine: RifleParts; far: THREE.BufferGeometry; field: Field } | null = null
export function rifleParts() {
  if (made) return made
  const f = new Forge(true), later: { name: string; draw: () => void }[] = []; draw(f, (name, _at, d) => later.push({ name, draw: d })); const body = f.build(), out: Record<string, Built> = {}; for (const l of later) { l.draw(); out[l.name] = f.build() }
  const far = new Forge(false); draw(far, (_n, at, d) => far.group({ at }, d)); const fine = { body, bolt: out.bolt!, trigger: out.trigger! }
  return (made = { fine, far: far.build().geometry, field: finish(Field.of([{ positions: body.positions }, { positions: fine.bolt.positions, at: new THREE.Vector3(0, BORE, 0) }])) })
}

export interface Grip { at: THREE.Vector3; turn: THREE.Quaternion; fingers: number[] }
/** The hands on the rifle, in its space: right at the wrist of the stock with the finger off and on the trigger, left under the fore-end, right at the bolt. */
export function grips() {
  const { field } = rifleParts(), spot = (at: Vec3, z: Vec3, y: Vec3) => ({ at: new THREE.Vector3(...at), turn: handTurn(z, y) })
  const g = spot([-0.0215, 0.0045, -0.1555], [0.16, -0.23, 0.96], [-0.93, 0.32, 0.18]), shut = grasp(field, -1, g.at, g.turn, POSES.open, { first: 2 }), straight = press(-1, g.at, g.turn, [...shut], 1, new THREE.Vector3(-0.0215, 0.0135, 0.028)), ready = press(-1, g.at, g.turn, [...shut], 1, new THREE.Vector3(-0.0015, -0.004, 0.0115)), pulled = press(-1, g.at, g.turn, [...shut], 1, new THREE.Vector3(-0.0015, -0.004, 0.005))
  const l = spot([0.062, -0.022, 0.165], [-0.72, 0.12, 0.68], [0.3, -0.93, 0.2]), under = grasp(field, 1, l.at, l.turn, POSES.open), k = spot([-0.088, -0.012, -0.112], [0.32, 0.34, 0.885], [-0.8, -0.5, 0.33])
  // The wood lies in the palm, the fingers come up on the far side, the thumb rests along the near one.
  under.splice(0, 5, 0.4, 0.5, 0, 0.3, 0.4)
  // Standing on its butt: the right hand goes round the fore-end from behind.
  const u = spot([-0.052, 0.005, 0.135], [0.62, 0.05, 0.62], [-0.72, 0.1, 0.68]), tall = grasp(field, -1, u.at, u.turn, POSES.open)
  return { tall: { ...u, fingers: tall } as Grip, grip: { ...g, fingers: straight } as Grip, ready: { ...g, fingers: ready } as Grip, pulled: { ...g, fingers: pulled } as Grip, fore: { ...l, fingers: under } as Grip, knob: { ...k, fingers: [...POSES.pinch] } as Grip }
}

// ---- To hold and to look at ----------------------------------------------------

const LINKS = 15, WIDE = 0.026, THICK = 0.0032
export class Rifle {
  readonly object = new THREE.Group(); readonly bolt = new THREE.Group(); readonly trigger = new THREE.Group(); readonly sling: THREE.Mesh; readonly meshes: THREE.Mesh[] = []
  private far: THREE.Mesh; private material = gunMaterial(gunUniforms()); private p = new Float64Array(LINKS * 3); private v = new Float64Array(LINKS * 3); private link: number; private fresh = true; private side = new THREE.Vector3(1, 0, 0)
  constructor() {
    const { fine, far } = rifleParts(), add = (g: THREE.BufferGeometry, to: THREE.Object3D) => { const m = new THREE.Mesh(g, this.material); m.castShadow = m.receiveShadow = true; m.userData.sharedGeometry = true; to.add(m); this.meshes.push(m); return m }
    this.object.name = 'rifle'; add(fine.body.geometry, this.object); this.bolt.position.set(0, BORE, 0); this.trigger.position.set(0, 0.009, 0); add(fine.bolt.geometry, this.bolt); add(fine.trigger.geometry, this.trigger); this.far = add(far, this.object); this.far.visible = false; this.object.add(this.bolt, this.trigger)
    this.link = 0.63 / (LINKS - 1); this.sling = new THREE.Mesh(strap(), this.material); this.sling.castShadow = this.sling.receiveShadow = true; this.sling.frustumCulled = false; this.meshes.push(this.sling)
  }
  level(n: number) { const near = n < 1; this.meshes[0]!.visible = near; this.bolt.visible = this.trigger.visible = near; this.far.visible = !near; this.sling.visible = n < 2 }
  /** open: 0 shut, 1 handle up, 2 drawn back. */
  action(open: number, pull = 0) { this.bolt.rotation.z = -1.13 * clamp(open); this.bolt.position.z = -0.082 * clamp(open - 1); this.trigger.rotation.x = 0.22 * pull }
  loose() { this.fresh = true }
  /** Lets the sling hang and swing. at and turn: where the rifle is, in the space the sling is drawn in. rods: what it lies on, as from, to, radius. */
  /** over: the shoulder it hangs from, or null while he holds it. */
  swing(dt: number, at: THREE.Vector3, turn: THREE.Quaternion, rods: readonly { a: THREE.Vector3; b: THREE.Vector3; r: number }[] = [], over: THREE.Vector3 | null = null) {
    const p = this.p, v = this.v, a = A.copy(FRONT).setY(FRONT.y - 0.004).applyQuaternion(turn).add(at), b = B.copy(REAR).setY(REAR.y - 0.004).applyQuaternion(turn).add(at), n = LINKS, was0 = [p[0]!, p[1]!, p[2]!], was1 = [p[n * 3 - 3]!, p[n * 3 - 2]!, p[n * 3 - 1]!]
    if (this.fresh || Math.hypot(a.x - was0[0]!, a.y - was0[1]!, a.z - was0[2]!) > 0.8) { this.fresh = false; for (let i = 0; i < n; i++) { const t = i / (n - 1); C.lerpVectors(a, b, t); p[i * 3] = C.x; p[i * 3 + 1] = C.y - 0.22 * Math.sin(Math.PI * t); p[i * 3 + 2] = C.z } v.fill(0); was0[0] = a.x; was0[1] = a.y; was0[2] = a.z; was1[0] = b.x; was1[1] = b.y; was1[2] = b.z }
    const steps = Math.max(1, Math.round(dt * 600)), h = dt / steps, last = new Float64Array(n * 3), drag = Math.exp(-h * 1.6); if (h > 0) for (let q = 1; q <= steps; q++) {
      const t = q / steps; last.set(p); for (let i = 1; i < n - 1; i++) { v[i * 3 + 1]! -= 9.81 * h; for (let c = 0; c < 3; c++) { v[i * 3 + c]! *= drag; p[i * 3 + c]! += v[i * 3 + c]! * h } }
      for (let c = 0; c < 3; c++) { const e = ['x', 'y', 'z'][c] as 'x'; p[c] = was0[c]! + (a[e] - was0[c]!) * t; p[n * 3 - 3 + c] = was1[c]! + (b[e] - was1[c]!) * t }
      const tie = (i: number, j: number, l: number, s: number, least = false) => { const x = p[j * 3]! - p[i * 3]!, y = p[j * 3 + 1]! - p[i * 3 + 1]!, z = p[j * 3 + 2]! - p[i * 3 + 2]!, d = Math.hypot(x, y, z) || 1e-9; if (least && d > l) return; const wi = i ? 1 : 0, wj = j < n - 1 ? 1 : 0, e = ((d - l) / d / Math.max(1, wi + wj)) * s; p[i * 3]! += x * e * wi; p[i * 3 + 1]! += y * e * wi; p[i * 3 + 2]! += z * e * wi; p[j * 3]! -= x * e * wj; p[j * 3 + 1]! -= y * e * wj; p[j * 3 + 2]! -= z * e * wj }
      if (over) { const m = 9 * 3; for (let c = 0; c < 3; c++) p[m + c]! += (over.getComponent(c) - p[m + c]!) * 0.06 }
      // Leather bends in wide curves only.
      for (let r = 0; r < 4; r++) { for (let i = 0; i < n - 1; i++) tie(i, i + 1, this.link, 1); for (let i = 0; i < n - 3; i++) tie(i, i + 3, this.link * 2.8, 0.25, true) }
      for (const r of rods) for (let i = 1; i < n - 1; i++) { const ax = r.a.x, ay = r.a.y, az = r.a.z, bx = r.b.x - ax, by = r.b.y - ay, bz = r.b.z - az, x = p[i * 3]! - ax, y = p[i * 3 + 1]! - ay, z = p[i * 3 + 2]! - az, k = clamp((x * bx + y * by + z * bz) / (bx * bx + by * by + bz * bz)), dx = x - bx * k, dy = y - by * k, dz = z - bz * k, d = Math.hypot(dx, dy, dz) || 1e-9; if (d < r.r) { const e = (r.r - d) / d; p[i * 3]! += dx * e; p[i * 3 + 1]! += dy * e; p[i * 3 + 2]! += dz * e } }
      for (let i = 0; i < n * 3; i++) v[i] = (p[i]! - last[i]!) / h
    }
    // The band: flat, its broad side turned step by step between the two swivels, which lie across the rifle.
    const g = this.sling.geometry, P = g.getAttribute('position') as THREE.BufferAttribute, N = g.getAttribute('normal') as THREE.BufferAttribute, X = this.side.set(1, 0, 0).applyQuaternion(turn), rows = P.count / 8, get = (i: number, o: THREE.Vector3) => { i = clamp(i, 0, n - 1); return o.set(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!) }
    for (let r = 0; r < rows; r++) {
      const u = (r / (rows - 1)) * (n - 1), i = Math.min(n - 2, Math.floor(u)), t = u - i; get(i - 1, D[0]!); get(i, D[1]!); get(i + 1, D[2]!); get(i + 2, D[3]!); if (!i) D[0]!.copy(D[1]!).multiplyScalar(2).sub(D[2]!); if (i > n - 3) D[3]!.copy(D[2]!).multiplyScalar(2).sub(D[1]!)
      const f = (k: 'x' | 'y' | 'z') => cr(D[0]![k], D[1]![k], D[2]![k], D[3]![k], t); C.set(f('x'), f('y'), f('z')); const T = A.copy(D[2]!).sub(D[1]!).normalize(), S = B.copy(X).addScaledVector(T, -X.dot(T)).normalize(), U = D[4]!.crossVectors(T, S)
      for (let k = 0; k < 8; k++) { const [s, w, ns, nu] = EDGE[k]!, o = r * 8 + k; P.setXYZ(o, C.x + S.x * s * WIDE * 0.5 + U.x * w * THICK * 0.5, C.y + S.y * s * WIDE * 0.5 + U.y * w * THICK * 0.5, C.z + S.z * s * WIDE * 0.5 + U.z * w * THICK * 0.5); N.setXYZ(o, S.x * ns + U.x * nu, S.y * ns + U.y * nu, S.z * ns + U.z * nu) }
    }
    P.needsUpdate = N.needsUpdate = true
  }
  dispose() { this.object.removeFromParent(); this.sling.removeFromParent(); this.sling.geometry.dispose(); this.material.dispose() }
}
/** Cross-section of the strap: across, thick, and the way the light sees it. */
const EDGE: readonly [number, number, number, number][] = [[-1, 0.5, -0.8, 0.6], [-0.9, 1, -0.2, 0.98], [0.9, 1, 0.2, 0.98], [1, 0.5, 0.8, 0.6], [1, -0.5, 0.8, -0.6], [0.9, -1, 0.2, -0.98], [-0.9, -1, -0.2, -0.98], [-1, -0.5, -0.8, -0.6]]
function strap() {
  const rows = 57, g = new THREE.BufferGeometry(), n = rows * 8, uv: number[] = [], mat: number[] = [], col: number[] = [], c = new THREE.Color('#5b3521'), idx: number[] = [], f = new Forge(true); f.use('suede', { color: '#5b3521', rough: 0.62, wear: 0.2 }).box([0.01, 0.01, 0.01]); const m = f.build().geometry.getAttribute('aMat').array as Uint8Array
  for (let r = 0; r < rows; r++) for (let k = 0; k < 8; k++) { const [s, w] = EDGE[k]!, e = Math.abs(s) > 0.95 ? 0.62 : 1; uv.push((s * WIDE) / 2 + w * 0.02, (r / (rows - 1)) * 0.63); mat.push(m[0]!, m[1]!, 0, 0); col.push(c.r * e, c.g * e, c.b * e); if (r) { const a = (r - 1) * 8 + k, b = (r - 1) * 8 + ((k + 1) % 8); idx.push(a, a + 8, b, b, a + 8, b + 8) } }
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('aMat', new THREE.BufferAttribute(Uint8Array.from(mat), 4, true)); g.setAttribute('aEdge', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3)); g.setIndex(idx); return g
}
const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), D = Array.from({ length: 5 }, () => new THREE.Vector3())
