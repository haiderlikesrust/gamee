import * as THREE from 'three'
import type { Vec3 } from '../engine/math'
import type { Weapon } from '../engine/models'
import { Forge, gunMaterial, gunUniforms, type Corner } from './gunparts'

// Ten original weapons, drawn part by part in real size. The same drawing makes
// the detailed first-person gun and the light one that soldiers carry.
// Guns point along +Z, the right hand holds them at [0, -0.03, -0.05].

/** Hull of a shotgun shell. */
export const SHELL = '#272d20'
export const GUN_KINDS = ['pistol', 'smg', 'rifle', 'marksman', 'shotgun', 'sniper', 'lmg', 'launcher', 'knife', 'grenade'] as const
export type GunKind = (typeof GUN_KINDS)[number]

/** Draws one part. Parts named mag, bolt, pump, lever, cover, trigger, charge, round and pin can move. at is the point they move around. */
type Part = (name: string, at: Vec3, draw: () => void) => void
export interface GunDesign {
  stance: Weapon['stance']
  /** Muzzle, and where shells leave. */
  tip: Vec3; port?: Vec3
  /** Where the left hand holds it. */
  fore: Vec3
  /** Line of sight: height over the hand, distance of the rear sight, and what to look through. */
  sight: { y: number; z: number; kind: 'iron' | 'dot' | 'scope'; lens?: { at: Vec3; r: number; shape?: 'round' | 'square' }; zoom?: number }
  draw(f: Forge, part: Part): void
}

const B = 0.058
/** Dry earth, the usual colour of plastic furniture on a dark receiver. */
const EARTH = '#6d604d'
/** Points along an arc, for curved magazines: [z, y] at a distance down the curve. */
const arc = (z: number, y: number, lean: number, bend: number, down: number): [number, number] => { const a = lean + bend * down * 0.5; return [z + Math.sin(a) * down, y - Math.cos(a) * down] }

/** Curved box magazine hanging from the origin of its part. */
function boxMag(f: Forge, o: { w: number; d: number; h: number; lean?: number; bend?: number; stuff?: 'polymer' | 'parkerized'; color?: string; ribs?: number; round?: number; window?: boolean }) {
  const { w, d, h } = o, lean = o.lean ?? 0.06, bend = o.bend ?? 1.6, side = (k: number, from: number, to: number, grow = 0): Corner[] => { const out: Corner[] = [], n = to - from < 0.03 || !bend ? 1 : f.fine ? 7 : 3; for (let i = 0; i <= n; i++) { const s = from + ((to - from) * i) / n, a = lean + bend * s, [z, y] = arc(0, 0, lean, bend, s); out.push([z + Math.cos(a) * (d / 2 + grow) * k, y + Math.sin(a) * (d / 2 + grow) * k, i === 0 || i === n ? 0.003 : undefined]) } return out }
  const plate = (from: number, to: number, g: number) => [...side(1, from, to, g), ...side(-1, from, to, g).reverse()]
  f.use(o.stuff ?? 'polymer', o.color ? { color: o.color } : {})
  f.prism(plate(-0.02, h, 0), w, { bevel: 0.0016 })
  f.detail(() => {
    // Raised frame and ribs on the flanks.
    f.both(() => {
      const strip = (k0: number, k1: number, s0: number, s1: number) => { const P: Corner[] = [], m = 6; for (const [k, dir] of [[k0, 1], [k1, -1]] as const) for (let j = 0; j <= m; j++) { const i = dir > 0 ? j : m - j, s = s0 + ((s1 - s0) * i) / m, a = lean + bend * s, [z, y] = arc(0, 0, lean, bend, s); P.push([z + Math.cos(a) * d * k, y + Math.sin(a) * d * k, j === 0 || j === m ? 0.0015 : 0]) } return P }
      const x = w / 2 + 0.0002
      f.prism(strip(-0.42, -0.3, 0.035, h - 0.012), 0.0016, { at: [x, 0, 0], bevel: 0.0005 }); f.prism(strip(0.3, 0.42, 0.035, h - 0.012), 0.0016, { at: [x, 0, 0], bevel: 0.0005 })
      const c = o.ribs ?? 5
      for (let i = 0; i < c; i++) { const s = 0.045 + ((h - 0.07) * i) / Math.max(1, c - 1); f.prism(strip(-0.27, 0.27, s, s + 0.0075), 0.0015, { at: [x, 0, 0], bevel: 0.0005 }) }
    })
    for (const k of [1, -1]) for (let i = 0; i < 7; i++) { const s = 0.05 + i * (h - 0.075) / 7, a = lean + bend * s, [z, y] = arc(0, 0, lean, bend, s); f.box([w * 0.8, 0.003, 0.002], { at: [0, y + Math.sin(a) * (d / 2) * k, z + Math.cos(a) * (d / 2) * k], rot: [-a, 0, 0], bevel: 0.0008 }) }
  })
  // Floor plate.
  f.prism(plate(h - 0.001, h + 0.011, 0.0028), w + 0.0045, { bevel: 0.0018, corner: 0.0025 })
  if (o.window) f.detail(() => f.both(() => { const [z, y] = arc(0, 0, lean, bend, h * 0.62); f.use('plastic', { color: '#3a3327', rough: 0.22 }).prism([[-0.003, -0.022, 0.003], [0.003, -0.022, 0.003], [0.003, 0.022, 0.003], [-0.003, 0.022, 0.003]], 0.0015, { at: [w / 2 + 0.0002, y, z + d * 0.02], rot: [-(lean + bend * h * 0.62), 0, 0] }) }))
  // The next rounds under the lips.
  f.detail(() => { const r = o.round ?? 0.0048; for (const k of [1, -1]) { f.use('brass').turn([[-0.026, 0], [-0.026, r], [-0.0245, r], [-0.024, r * 0.86], [-0.0232, r], [0.012, r * 0.97], [0.0165, r * 0.62], [0.021, r * 0.6]], { at: [k * r * 0.62, 0.0195 - (k < 0 ? r * 1.1 : 0), -d * 0.04], bevel: 0.0002, seg: 16 }); f.use('copper').turn([[0.02, r * 0.6], [0.026, r * 0.52], [0.0325, r * 0.12], [0.033, 0]], { at: [k * r * 0.62, 0.0195 - (k < 0 ? r * 1.1 : 0), -d * 0.04], bevel: 0.0004, seg: 16 }) } })
}

/** Moulded pistol grip from y0 down to y1 along a leaning line. */
function pistolGrip(f: Forge, o: { z0: number; z1: number; y0: number; y1: number; w?: number; d?: number; color?: string; /** The magazine goes in from below. */ open?: boolean }) {
  const { z0, z1, y0, y1 } = o, w = o.w ?? 0.0148, d = o.d ?? 0.0225, at = (t: number): Vec3 => [0, y0 + (y1 - y0) * t, z0 + (z1 - z0) * t]
  f.use('polymer', o.color ? { color: o.color } : {})
  f.loft([{ at: at(0), w: w * 0.96, d: d * 1.06, n: 3.4 }, { at: at(0.12), w: w * 0.9, d: d * 0.94, n: 3 }, { at: at(0.34), w: w * 1.02, d: d * 0.98, n: 2.7 }, { at: at(0.55), w: w * 1.07, d: d * 1.0, n: 2.6 }, { at: at(0.8), w: w * 1.02, d: d * 0.97, n: 2.8 }, { at: at(1), w: w * 1.08, d: d * 1.08, n: 3 }], { seg: 32, steps: 5 })
  f.detail(() => {
    // Finger grooves in front, a ribbed backstrap behind.
    const lean = Math.atan2(z0 - z1, y0 - y1)
    f.use('rubber', o.color ? { color: o.color } : {})
    for (let i = 0; i < 11; i++) { const t = 0.2 + i * 0.06, p = at(t); f.box([w * 1.1, 0.0026, 0.003], { at: [0, p[1], p[2] - d * 0.97 + 0.0009], rot: [-lean, 0, 0], bevel: 0.0009 }) }
    if (o.open) return
    f.use('polymer', o.color ? { color: o.color } : {}); f.box([w * 1.7, 0.0035, d * 1.75], { at: [0, y1 - 0.0024, z1], rot: [0.06, 0, 0], bevel: 0.0012, corner: 0.006 })
    f.screw([0, y1 - 0.0042, z1], [0, -1, 0], 0.004)
  })
}

/** Curved trigger, turning around the origin of its part. */
function triggerBlade(f: Forge, long = 0.024) { f.use('nitride').prism([[-0.005, 0.004], [0.004, 0.004], [0.0052, -long * 0.35, 0.01], [0.0085, -long * 0.85, 0.002], [0.0052, -long, 0.0015], [0.0008, -long * 0.6, 0.012], [-0.003, -long * 0.25, 0.006]], 0.0072, { bevel: 0.0014 }) }

/** Loop around the trigger. */
function guard(f: Forge, z0: number, z1: number, y: number, deep: number, w = 0.0125) {
  const out: Corner[] = [[z0, y], [z0 - 0.002, y - deep * 0.55, 0.01], [z0 + 0.012, y - deep, 0.012], [z1 - 0.012, y - deep - 0.001, 0.01], [z1, y - deep * 0.6, 0.006], [z1, y]]
  f.prism(out, w, { bevel: 0.0014, holes: [[[z0 + 0.004, y + 0.002, 0.001], [z0 + 0.0025, y - deep * 0.5, 0.008], [z0 + 0.0135, y - deep + 0.0034, 0.009], [z1 - 0.0135, y - deep + 0.0026, 0.008], [z1 - 0.0036, y - deep * 0.55, 0.004], [z1 - 0.0036, y + 0.002, 0.001]]] })
}

/** Long slotted tube around the barrel with eight faces. gaps are the slots, as [face, z, length]. */
function slottedGuard(f: Forge, o: { z0: number; z1: number; y: number; r: number; slots: number; faces?: readonly number[]; stuff?: 'anodized' | 'painted'; color?: string; slot?: number }) {
  const { z0, z1, y, r } = o, L = z1 - z0, c = (z0 + z1) / 2, side = r * 2 * Math.tan(Math.PI / 8), p = (L - 0.02) / o.slots, s = o.slot ?? 0.0034
  f.use(o.stuff ?? 'anodized', o.color ? { color: o.color } : {})
  if (!f.fine) { const k = r * Math.tan(Math.PI / 8); f.prism([[-k, -r], [k, -r], [r, -k], [r, k], [k, r], [-k, r], [-r, k], [-r, -k]], L, { axis: 'z', at: [0, y, c] }); return }
  for (let i = 0; i < 8; i++) {
    if (i === 2) continue
    const cut = (o.faces ?? [0, 4, 6, 5, 7]).includes(i), small = i % 2 === 1
    f.group({ at: [0, y, 0], rot: [0, 0, (i * Math.PI) / 4] }, () => {
      const holes: Corner[][] = []
      if (cut) for (let k = 0; k < o.slots; k++) { const a = z0 + 0.01 + p * (k + (small ? 0.24 : 0.12)), b = z0 + 0.01 + p * (k + (small ? 0.76 : 0.88)); holes.push([[a, -s, s * 0.98], [b, -s, s * 0.98], [b, s, s * 0.98], [a, s, s * 0.98]]) }
      f.prism([[z0, -side / 2 - 0.0001, 0], [z1, -side / 2 - 0.0001, 0], [z1, side / 2 + 0.0001, 0], [z0, side / 2 + 0.0001, 0]], 0.0028, { at: [r - 0.0014, 0, 0], holes, bevel: 0.0005 })
    })
  }
  // Inside it is dark, with only the barrel in the slots.
  f.use('dark'); f.tube(z0 + 0.002, z1 - 0.002, r - 0.0031, { inner: r - 0.0036, at: [0, y, 0], seg: 16 })
}

/** Half width and half height of the glass of a reflex sight. */
const GLASS = [0.0186, 0.0158] as const
/** Reflex sight on a riser: one big window in a thin hood, everything with volume below it. y is the rail top, h the height of the middle of the glass. */
function reflex(f: Forge, z: number, y: number, h: number) {
  const [w, t] = GLASS, m = y + h, k = w + 0.0018, floor = -t - 0.0088, foot = h + floor
  f.use('anodized').box([0.0262, 0.009, 0.034], { at: [0, y - 0.0005, z], bevel: 0.0014 })
  f.prism([[z - 0.0165, y + 0.003], [z + 0.0165, y + 0.003], [z + 0.0125, y + foot + 0.001, 0.003], [z - 0.0125, y + foot + 0.001, 0.003]], 0.0132, { bevel: 0.0012, holes: foot > 0.014 ? [[[z - 0.0075, y + 0.0065, 0.002], [z + 0.0075, y + 0.0065, 0.002], [z + 0.0058, y + foot - 0.004, 0.002], [z - 0.0058, y + foot - 0.004, 0.002]]] : [] })
  // Body with the electronics, then the hood.
  f.prism([[-k + 0.0075, floor, 0.002], [k - 0.0075, floor, 0.002], [k, floor + 0.0062, 0.003], [k, -t - 0.0006, 0.0008], [-k, -t - 0.0006, 0.0008], [-k, floor + 0.0062, 0.003]], 0.037, { axis: 'z', at: [0, m, z], bevel: 0.0011 })
  f.prism([[-k, -t - 0.004], [k, -t - 0.004], [k, t - 0.0035, 0.0025], [k - 0.0052, t + 0.0018, 0.0035], [-k + 0.0052, t + 0.0018, 0.0035], [-k, t - 0.0035, 0.0025]], 0.0135, { axis: 'z', at: [0, m, z + 0.0015], bevel: 0.0005, holes: [[[-w, -t, 0.0014], [w, -t, 0.0014], [w, t - 0.0042, 0.0022], [w - 0.0042, t, 0.0032], [-w + 0.0042, t, 0.0032], [-w, t - 0.0042, 0.0022]]] })
  f.detail(() => {
    f.box([0.009, 0.0022, 0.0075], { at: [0, m - t - 0.0002, z - 0.0125], bevel: 0.0007 })
    f.use('nitride').turn([[0, 0.0052], [0.0022, 0.0052, 0.0004], [0.003, 0.0042], [0.003, 0]], { at: [-k + 0.0004, m + floor + 0.0056, z + 0.007], rot: [0, -Math.PI / 2, 0] }); f.use('dark').box([0.0006, 0.0008, 0.0062], { at: [-k - 0.0027, m + floor + 0.0056, z + 0.007], bevel: 0 })
    f.use('rubber'); for (const s of [-0.0095, 0.0015]) f.box([0.0022, 0.0046, 0.0066], { at: [k + 0.0003, m + floor + 0.0055, z + s], bevel: 0.0009 })
    f.use('parkerized'); for (const s of [-0.009, 0.009]) f.screw([0.0134, y, z + s], [1, 0, 0], 0.0033)
    f.stamp('dot', [k + 0.0015, m + floor + 0.0055, z + 0.0015], 0.003, { color: '#8a8a88' }); f.stamp('stamp', [k + 0.0002, m + floor + 0.0055, z + 0.0115], 0.008, { color: '#6d6d6a' })
  })
}

/** Flip-up sight lying folded on a rail. */
function foldedSight(f: Forge, z: number, y: number, dir: 1 | -1) {
  f.use('anodized').box([0.021, 0.006, 0.026], { at: [0, y + 0.002, z], bevel: 0.0012 })
  f.detail(() => { f.box([0.016, 0.005, 0.03], { at: [0, y + 0.0068, z + dir * 0.012], bevel: 0.0012 }); f.use('nitride').tube(-0.012, 0.012, 0.003, { at: [0, y + 0.006, z - dir * 0.008], rot: [0, Math.PI / 2, 0], seg: 14 }); f.box([0.006, 0.003, 0.009], { at: [0, y + 0.0095, z + dir * 0.02], bevel: 0.0008 }); f.screw([0.0106, y + 0.002, z + 0.004], [1, 0, 0], 0.0026) })
}

/** Barrel end with real side ports: rings held by two ribs. */
function portedBrake(f: Forge, z: number, y: number, r: number, ports: number, bore = 0.004) {
  const w = 0.005, g = 0.0062
  f.use('nitride').turn([[z, 0], [z, r * 0.86], [z + 0.006, r * 0.86], [z + 0.008, r], [z + 0.0135, r], [z + 0.0135, bore]], { at: [0, y, 0] })
  if (!f.fine) { f.tube(z + 0.013, z + 0.0135 + ports * (w + g), r, { at: [0, y, 0] }); return z + 0.0135 + ports * (w + g) }
  for (let i = 0; i < ports; i++) { const a = z + 0.0135 + i * (w + g) + g; f.turn([[a, bore], [a, r], [a + w, r], [a + w, bore], [a, bore]], { at: [0, y, 0] }) }
  const L = ports * (w + g)
  for (const s of [1, -1]) f.box([r * 1.25, r * 0.55, L], { at: [0, y + s * r * 0.7, z + 0.0135 + L / 2], bevel: 0.0006 })
  f.use('dark').tube(z + 0.012, z + 0.013 + L - 0.002, bore, { at: [0, y, 0], seg: 12 })
  return z + 0.0135 + L
}

const rifle: GunDesign = {
  stance: 'gun', tip: [0, B, 0.535], port: [-0.018, B, 0.045], fore: [0, B - 0.024, 0.262],
  sight: { y: 0.1334, z: 0.04, kind: 'dot', lens: { at: [0, 0.1334, 0.0415], r: 0.0158, shape: 'square' } },
  draw(f, part) {
    // Upper receiver: a flat-top box with broken shoulders. The right side is a plate with the port cut through.
    f.use('anodized')
    f.prism([[-0.0125, B - 0.017, 0.001], [0.0125, B - 0.017, 0.001], [0.0158, B - 0.01, 0.002], [0.0158, B + 0.007, 0.002], [0.0098, B + 0.0185, 0.002], [-0.0098, B + 0.0185, 0.002], [-0.0128, B + 0.011, 0.002], [-0.0128, B - 0.01, 0.002]], 0.213, { axis: 'z', at: [0, 0, 0.0295], bevel: 0.0012 })
    f.prism([[-0.076, B - 0.012], [0.136, B - 0.012], [0.136, B + 0.0085, 0.004], [-0.066, B + 0.0085, 0.004], [-0.076, B - 0.001, 0.003]], 0.0034, { at: [-0.0145, 0, 0], holes: [[[0.012, B - 0.0075, 0.002], [0.076, B - 0.0075, 0.002], [0.076, B + 0.0058, 0.002], [0.012, B + 0.0058, 0.002]]], bevel: 0.0008 })
    f.rail(-0.076, 0.136, B + 0.0185)
    f.detail(() => {
      // Left flank: a milled step, seam pins, marks.
      f.prism([[-0.07, B - 0.0095, 0.002], [0.05, B - 0.0095, 0.002], [0.062, B - 0.002, 0.003], [0.126, B - 0.002, 0.003], [0.126, B + 0.0055, 0.002], [-0.056, B + 0.0055, 0.003], [-0.07, B - 0.003, 0.003]], 0.0016, { at: [0.0162, 0, 0], bevel: 0.0006 })
      f.stamp('rifle', [0.017, B + 0.0005, -0.012], 0.05); f.stamp('serial', [0.0132, 0.0345, 0.083], 0.044)
      f.use('parkerized').prism([[0.008, 0], [0.084, 0], [0.084, 0.0155, 0.002], [0.008, 0.0155, 0.002]], 0.0014, { at: [-0.0188, B - 0.0105, 0], rot: [0, 0, 2.5] })
      f.tube(0.006, 0.086, 0.0021, { at: [-0.0168, B - 0.0108, 0], seg: 12 })
      f.use('anodized').prism([[-0.012, B - 0.008], [0.003, B - 0.008], [0.009, B + 0.004, 0.004], [-0.004, B + 0.007, 0.004], [-0.014, B + 0.003, 0.004]], 0.01, { at: [-0.0205, 0, 0], bevel: 0.002 })
      f.use('nitride').turn([[0, 0.006], [0.013, 0.006], [0.0135, 0.0072], [0.019, 0.0072], [0.02, 0.006], [0.02, 0]], { at: [-0.0165, B + 0.002, -0.036], rot: [0, -Math.PI / 2 - 0.35, 0] })
    })
    // Lower receiver with a flared well.
    f.use('anodized').prism([[-0.079, 0.0405], [-0.079, 0.031, 0.004], [-0.06, 0.0185, 0.006], [0.0475, 0.0185, 0.004], [0.053, -0.0115, 0.002], [0.1145, -0.0175, 0.003], [0.1225, 0.022, 0.004], [0.1225, 0.0405]], 0.0246, { bevel: 0.0014 })
    f.detail(() => {
      f.both(() => { f.prism([[0.0505, 0.036, 0.003], [0.055, -0.008, 0.003], [0.1115, -0.0138, 0.003], [0.119, 0.02, 0.003], [0.119, 0.036, 0.003]], 0.0032, { at: [0.0132, 0, 0], bevel: 0.0009, holes: [[[0.0615, 0.0165, 0.0025], [0.0632, -0.002, 0.0025], [0.0765, -0.0033, 0.0025], [0.0815, 0.0165, 0.0025]], [[0.0875, 0.0165, 0.0025], [0.0825, -0.0039, 0.0025], [0.1045, -0.0062, 0.0025], [0.1095, 0.0165, 0.0025]]] }) })
      f.prism([[0.051, -0.0105, 0.002], [0.1155, -0.017, 0.002], [0.1168, -0.0122, 0.002], [0.0503, -0.0058, 0.002]], 0.0318, { bevel: 0.0014, holes: [[[0.0545, -0.0095, 0], [0.1125, -0.0152, 0], [0.1133, -0.0138, 0], [0.0541, -0.0079, 0]]] })
      f.both(() => { f.use('nitride').pin([0.0124, 0.0315, -0.0625], 0.0042); f.pin([0.0124, 0.0335, 0.1185], 0.0036); f.pin([0.0124, 0.0305, 0.004], 0.0024); f.pin([0.0124, 0.0285, -0.018], 0.0024) })
      // Selector, bolt catch and magazine button.
      f.use('nitride').turn([[0, 0], [0, 0.0062], [0.004, 0.0062], [0.004, 0]], { at: [0.0118, 0.0265, -0.0335], rot: [0, Math.PI / 2, 0] })
      f.prism([[-0.0365, 0.0235, 0.002], [-0.0305, 0.0235, 0.002], [-0.0125, 0.0292, 0.002], [-0.0125, 0.0318, 0.002], [-0.034, 0.0302, 0.002]], 0.0034, { at: [0.0168, 0, 0], bevel: 0.0008 }); f.stamp('modes', [0.0125, 0.0282, -0.0335], 0.026, { color: '#b4b3ac' })
      f.prism([[0.0415, 0.0395, 0.002], [0.0415, 0.026, 0.002], [0.0445, 0.0225, 0.002], [0.0505, 0.0225, 0.002], [0.0505, 0.0395, 0.002]], 0.0036, { at: [0.0145, 0, 0], bevel: 0.0009 }); for (let i = 0; i < 4; i++) f.box([0.0012, 0.0011, 0.0062], { at: [0.0165, 0.0355 - i * 0.0021, 0.046], bevel: 0.0004 })
      f.turn([[0, 0.0048], [0.003, 0.0048], [0.0034, 0.004], [0.0034, 0]], { at: [-0.0122, 0.0272, 0.042], rot: [0, -Math.PI / 2, 0] })
    })
    f.use('anodized'); guard(f, -0.031, 0.0535, 0.0205, 0.034)
    part('trigger', [0, 0.0185, 0.012], () => triggerBlade(f))
    pistolGrip(f, { z0: -0.038, z1: -0.073, y0: 0.022, y1: -0.082, color: EARTH })
    // Buffer tube, castle nut, end plate.
    f.use('anodized').tube(-0.25, -0.07, 0.0148, { at: [0, B, 0], bevel: 0.0015 }); f.use('parkerized').turn([[-0.094, 0.0145], [-0.094, 0.0185], [-0.0835, 0.0185], [-0.0835, 0.0145]], { at: [0, B, 0] })
    f.detail(() => { for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; f.box([0.0035, 0.003, 0.0035], { at: [Math.cos(a) * 0.0186, B + Math.sin(a) * 0.0186, -0.0922], rot: [0, 0, a + Math.PI / 2], bevel: 0.0006 }) } f.use('dark'); for (let i = 0; i < 6; i++) f.tube(-0.001, 0.0002, 0.0026, { at: [0, B - 0.0149, -0.112 - i * 0.0165], rot: [Math.PI / 2, 0, 0], seg: 14 }) })
    f.use('anodized').prism([[-0.0115, 0.032, 0.004], [0.0115, 0.032, 0.004], [0.0172, B - 0.004, 0.008], [0.0172, B + 0.006, 0.008], [0.009, B + 0.0172, 0.006], [-0.009, B + 0.0172, 0.006], [-0.0172, B + 0.006, 0.008], [-0.0172, B - 0.004, 0.008]], 0.004, { axis: 'z', at: [0, 0, -0.0802] })
    // Stock: a hollow frame that slides on the tube.
    f.use('polymer', { color: EARTH }).prism([[-0.306, B + 0.021, 0.006], [-0.306, -0.058, 0.006], [-0.29, -0.06, 0.006], [-0.262, -0.02, 0.02], [-0.158, 0.029, 0.01], [-0.143, 0.032, 0.006], [-0.143, B + 0.0165, 0.006], [-0.16, B + 0.021, 0.01]], 0.031, { bevel: 0.0042, holes: [[[-0.285, 0.028, 0.006], [-0.285, -0.028, 0.006], [-0.262, -0.001, 0.012], [-0.2, 0.028, 0.006]]] })
    f.detail(() => { f.both(() => { f.prism([[-0.296, B + 0.014, 0.004], [-0.296, 0.042, 0.004], [-0.16, 0.042, 0.004], [-0.15, B + 0.012, 0.004]], 0.0024, { at: [0.0158, 0, 0], bevel: 0.0009 }); f.use('nitride').turn([[0, 0.0098], [0.0014, 0.0098], [0.0014, 0.0072], [-0.002, 0.0066], [-0.002, 0]], { at: [0.0155, 0.036, -0.272], rot: [0, Math.PI / 2, 0] }); f.use('polymer', { color: EARTH }) }); f.use('nitride').box([0.01, 0.009, 0.03], { at: [0, 0.0272, -0.185], rot: [-0.42, 0, 0], bevel: 0.0014 }) })
    f.use('rubber').prism([[-0.3185, B + 0.022, 0.005], [-0.3215, 0.0, 0.03], [-0.3185, -0.06, 0.005], [-0.3055, -0.0585, 0.002], [-0.3055, B + 0.0215, 0.002]], 0.033, { bevel: 0.003 })
    f.detail(() => { for (let i = 0; i < 13; i++) f.box([0.03, 0.002, 0.0025], { at: [0, 0.07 - i * 0.0098, -0.32 + Math.abs(i - 6) * 0.00025], bevel: 0.0008 }) })
    part('charge', [0, B + 0.0125, -0.079], () => { f.use('anodized').prism([[-0.008, 0.004, 0.001], [-0.008, -0.004, 0.001], [0.008, -0.004, 0.001], [0.008, 0.004, 0.001]], 0.012, { axis: 'z', at: [0, 0, 0.004] }); f.prism([[-0.0275, -0.0125, 0.004], [-0.0235, -0.004, 0.003], [0.0235, -0.004, 0.003], [0.0275, -0.0125, 0.004], [0.0225, -0.0155, 0.004], [0.007, -0.0088, 0.003], [-0.007, -0.0088, 0.003], [-0.0225, -0.0155, 0.004]], 0.0085, { axis: 'y', bevel: 0.0013 }); f.detail(() => f.both(() => { for (let i = 0; i < 4; i++) f.box([0.0012, 0.0062, 0.0014], { at: [0.0262 - i * 0.0019, 0, -0.0072 + i * 0.0007], bevel: 0.0004 }) })) })
    part('bolt', [-0.0118, B, 0.044], () => { f.use('steel', { color: '#77767a' }).tube(-0.034, 0.034, 0.0072, { seg: 24 }); f.detail(() => { f.use('nitride').box([0.0028, 0.0052, 0.026], { at: [-0.0066, 0.0006, 0.012], bevel: 0.0006 }); for (let i = 0; i < 6; i++) f.box([0.0014, 0.0085, 0.0014], { at: [-0.0068, 0, -0.028 + i * 0.0036], bevel: 0.0003 }) }) })
    part('mag', [0, 0.012, 0.084], () => boxMag(f, { w: 0.0222, d: 0.0585, h: 0.165, lean: 0.1, bend: 1.55, window: true, color: '#63584a' }))
    // Handguard, barrel, muzzle.
    slottedGuard(f, { z0: 0.1385, z1: 0.402, y: B, r: 0.0208, slots: 6, stuff: 'painted', color: '#685c4a' }); f.rail(0.138, 0.402, B + 0.0185)
    f.box([0.0174, 0.003, 0.263], { at: [0, B + 0.0193, 0.27], bevel: 0.0005 })
    f.detail(() => {
      f.use('anodized').prism([[-0.0225, B + 0.006, 0.005], [-0.0225, B - 0.0125, 0.007], [-0.0125, B - 0.0238, 0.006], [0.0125, B - 0.0238, 0.006], [0.0225, B - 0.0125, 0.007], [0.0225, B + 0.006, 0.005], [0.0196, B + 0.006, 0], [0.0196, B - 0.011, 0.005], [0.0112, B - 0.0208, 0.005], [-0.0112, B - 0.0208, 0.005], [-0.0196, B - 0.011, 0.005], [-0.0196, B + 0.006, 0]], 0.024, { axis: 'z', at: [0, 0, 0.1525], bevel: 0.0008 })
      f.both(() => { f.use('nitride').screw([0.0226, B - 0.001, 0.147], [1, 0, 0], 0.0029); f.screw([0.0226, B - 0.001, 0.1585], [1, 0, 0], 0.0029) })
      f.stamp('paint', [0.0234, B - 0.001, 0.1585], 0.005, { color: '#c9b24a', turn: 0.7 })
    })
    f.use('nitride').turn([[0.13, 0.0135], [0.2, 0.0135], [0.205, 0.0098], [0.288, 0.0098], [0.288, 0.0125], [0.312, 0.0125], [0.312, 0.0094], [0.48, 0.0082]], { at: [0, B, 0] })
    portedBrake(f, 0.478, B, 0.0118, 4)
    reflex(f, 0.04, B + 0.0279, 0.0475)
    foldedSight(f, -0.052, B + 0.0279, 1); foldedSight(f, 0.375, B + 0.0279, -1)
    // Aiming laser on the left where it is out of the line of sight, light on the right, hand stop below.
    f.detail(() => {
      f.group({ at: [0, B, 0], rot: [0, 0, -1.4] }, () => {
        f.use('anodized').box([0.02, 0.009, 0.058], { at: [0, 0.0265, 0.318], bevel: 0.0014 })
        f.use('painted').box([0.034, 0.0165, 0.064], { at: [0, 0.0375, 0.318], bevel: 0.0026 }); f.box([0.026, 0.004, 0.044], { at: [0, 0.047, 0.315], bevel: 0.0018 })
        f.use('dark').tube(0, 0.003, 0.0052, { at: [0.008, 0.0375, 0.3485], seg: 18 }); f.tube(0, 0.003, 0.0036, { at: [-0.0085, 0.0375, 0.3485], seg: 18 })
        f.use('anodized').turn([[0, 0.0052], [0, 0.0072], [0.003, 0.0072], [0.003, 0.0052]], { at: [0.008, 0.0375, 0.349] })
        f.use('nitride').screw([0.0172, 0.0355, 0.334], [1, 0, 0], 0.003); f.screw([0.0172, 0.0355, 0.302], [1, 0, 0], 0.003); f.stamp('tag', [0, 0.0492, 0.315], 0.022, { out: 'top', color: '#1c1a16' })
      })
      f.use('rubber').wire([[0.036, B + 0.0125, 0.286], [0.0345, B + 0.016, 0.272], [0.0275, B + 0.0185, 0.255], [0.0235, B + 0.0165, 0.236]], 0.0016)
      f.use('anodized').turn([[0.297, 0], [0.297, 0.0088, 0.001], [0.301, 0.0118, 0.0008], [0.362, 0.0118], [0.366, 0.0142], [0.392, 0.0142], [0.392, 0.0128], [0.386, 0.0118]], { at: [-0.035, B + 0.006, 0] }); f.box([0.012, 0.012, 0.03], { at: [-0.0255, B + 0.004, 0.33], bevel: 0.0014 })
    })
    f.use('polymer', { color: EARTH }).prism([[0.208, B - 0.021], [0.314, B - 0.021], [0.31, B - 0.029, 0.004], [0.3, B - 0.036, 0.008], [0.29, B - 0.03, 0.01], [0.228, B - 0.027, 0.006]], 0.0215, { bevel: 0.0024 })
  },
}

const pistol: GunDesign = {
  stance: 'pistol', tip: [0, 0.036, 0.115], port: [-0.014, 0.05, 0.012], fore: [0.012, -0.04, -0.035],
  sight: { y: 0.0571, z: -0.072, kind: 'iron' },
  draw(f, part) {
    // Frame with a beavertail, a dust cover and a rail below it.
    f.use('polymer').prism([[-0.078, 0.0235], [-0.0925, 0.0145, 0.004], [-0.0905, 0.0085, 0.004], [-0.071, 0.001, 0.008], [-0.02, 0.0035, 0.004], [0.05, 0.0035, 0.002], [0.1, 0.008, 0.004], [0.102, 0.0235, 0.002]], 0.0225, { bevel: 0.0022 })
    guard(f, -0.021, 0.0495, 0.006, 0.0325, 0.0118)
    f.detail(() => {
      for (let i = 0; i < 3; i++) f.box([0.0205, 0.004, 0.0055], { at: [0, 0.0042, 0.064 + i * 0.0105], bevel: 0.0008 })
      f.use('nitride').prism([[-0.018, 0.0165, 0.002], [0.017, 0.0165, 0.003], [0.022, 0.0125, 0.003], [0.012, 0.0105, 0.002], [-0.018, 0.0128, 0.002]], 0.0026, { at: [0.0122, 0, 0], bevel: 0.0007 }); f.pin([0.0113, 0.0125, 0.034], 0.0033); f.pin([0.0113, 0.0085, -0.014], 0.0021); f.pin([0.0113, 0.0105, -0.068], 0.0021)
      f.use('steel').box([0.0012, 0.0052, 0.024], { at: [0.0112, 0.0155, 0.069], bevel: 0.0004 }); f.stamp('serial', [0.0121, 0.0155, 0.0695], 0.021, { color: '#26262a' })
      f.use('polymer'); for (let i = 0; i < 6; i++) f.box([0.0245, 0.0012, 0.0016], { at: [0, 0.0085 - i * 0.0022, 0.0498 + 0.0002 * i], bevel: 0.0004 })
    })
    pistolGrip(f, { z0: -0.0475, z1: -0.0785, y0: 0.008, y1: -0.093, w: 0.0144, d: 0.0252, open: true })
    f.detail(() => f.both(() => { f.use('polymer'); const t = 0.3; for (let i = 0; i < 9; i++) for (let k = 0; k < 6; k++) { const y = -0.022 - i * 0.0064, z = -0.0475 - (0.008 - y) * t + (k - 2.5) * 0.0054 + (i % 2) * 0.0027; f.box([0.0016, 0.0036, 0.0036], { at: [0.0149, y, z], rot: [0.78, 0, 0], bevel: 0.0008 }) } }))
    part('trigger', [0, 0.0045, 0.0125], () => triggerBlade(f, 0.0215))
    part('mag', [0, 0.004, -0.0495], () => boxMag(f, { w: 0.0195, d: 0.0345, h: 0.1005, lean: -0.3, bend: 0, stuff: 'parkerized', ribs: 0, round: 0.0045 }))
    // Barrel under the open slide.
    f.use('steel', { color: '#6c6b6d' }).box([0.0186, 0.0195, 0.0425], { at: [0, 0.0385, 0.0145], bevel: 0.0012 }); f.tube(0.036, 0.112, 0.0069, { inner: 0.0046, at: [0, 0.036, 0], bevel: 0.0008 }); f.use('dark').tube(0.02, 0.1095, 0.0046, { at: [0, 0.036, 0], seg: 12 }); f.use('steel', { color: '#58585b' }).tube(0.03, 0.1, 0.0034, { at: [0, 0.0265, 0], seg: 12 })
    part('slide', [0, 0.036, 0], () => {
      const P: Corner[] = [[-0.0128, -0.0125, 0.001], [0.0128, -0.0125, 0.001], [0.0128, 0.0088, 0.002], [0.0088, 0.0148, 0.002], [-0.0088, 0.0148, 0.002], [-0.0128, 0.0088, 0.002]], top: Corner[] = [[-0.0128, 0.0068, 0], [0.0128, 0.0068, 0], [0.0128, 0.0088, 0.002], [0.0088, 0.0148, 0.002], [-0.0088, 0.0148, 0.002], [-0.0128, 0.0088, 0.002]]
      f.use('nitride').prism(P, 0.0785, { axis: 'z', at: [0, 0, -0.04625], bevel: 0.0011 }); f.prism(top, 0.0665, { axis: 'z', at: [0, 0, 0.0695], bevel: 0.0008 })
      f.both(() => f.prism([[0.0365, -0.0125, 0.001], [0.1025, -0.0125, 0.003], [0.1025, 0.0072, 0], [0.0365, 0.0072, 0]], 0.0032, { at: [0.0112, 0, 0], bevel: 0.0007, holes: [0, 1, 2].map((i) => [[0.044 + i * 0.0165, -0.0062, 0.001], [0.0535 + i * 0.0165, -0.0062, 0.001], [0.0565 + i * 0.0165, 0.0035, 0.001], [0.047 + i * 0.0165, 0.0035, 0.001]] as Corner[]) }))
      f.prism([[-0.0072, -0.0125], [0.0368, -0.0125], [0.0368, 0.009, 0], [-0.0072, 0.009, 0]], 0.0032, { at: [0.0112, 0, 0], bevel: 0.0006 }); f.prism([[-0.0072, -0.0125], [0.0368, -0.0125], [0.0368, -0.0045, 0], [-0.0072, -0.0045, 0]], 0.0032, { at: [-0.0112, 0, 0], bevel: 0.0006 }); f.box([0.0036, 0.0055, 0.0445], { at: [0.0102, 0.0112, 0.0148], rot: [0, 0, 0.35], bevel: 0.0008 })
      f.turn([[0.0995, 0.0076], [0.0995, 0.0122], [0.1035, 0.0122], [0.1035, 0.0076], [0.0995, 0.0076]], { at: [0, 0, 0], seg: 28 })
      f.detail(() => {
        f.both(() => { for (let i = 0; i < 8; i++) f.box([0.0016, 0.0168, 0.0017], { at: [0.0128, -0.0018, -0.0785 + i * 0.0042], rot: [0.14, 0, 0], bevel: 0.0005 }) })
        f.use('nitride').box([0.0022, 0.0052, 0.03], { at: [-0.0125, 0.0045, -0.022], bevel: 0.0005 }); f.turn([[0, 0], [0, 0.0064], [0.0016, 0.0064], [0.0016, 0]], { at: [0, 0.0005, -0.0868] }); f.box([0.006, 0.012, 0.004], { at: [0, -0.006, -0.0868], bevel: 0.001 })
        f.stamp('pistol', [0.0129, 0.0005, 0.006], 0.026); f.stamp('serial', [-0.0129, -0.0085, 0.016], 0.03, { out: 'right' })
        f.use('nitride').box([0.0022, 0.0026, 0.052], { at: [0, 0.0151, -0.03], bevel: 0.0004 })
      })
      // Sights with three pale dots.
      f.use('nitride').prism([[-0.0105, -0.0012], [0.0105, -0.0012], [0.0098, 0.0064, 0.001], [0.0021, 0.0064, 0.0003], [0.0021, 0.0026, 0.0003], [-0.0021, 0.0026, 0.0003], [-0.0021, 0.0064, 0.0003], [-0.0098, 0.0064, 0.001]], 0.0095, { axis: 'z', at: [0, 0.0147, -0.0745], bevel: 0.0005 }); f.prism([[0.0905, 0.0135], [0.0985, 0.0135], [0.0985, 0.0208, 0.0006], [0.094, 0.0208, 0.0006]], 0.0032, { bevel: 0.0004 })
      f.detail(() => { f.use('paint', { color: '#cfe0b8', rough: 0.4 }); for (const x of [-0.0058, 0.0058]) f.tube(-0.0002, 0.0004, 0.0011, { at: [x, 0.0177, -0.0793], seg: 14 }); f.tube(-0.0002, 0.0004, 0.0011, { at: [0, 0.0185, 0.0927], rot: [-0.45, 0, 0], seg: 14 }) })
    })
    // Small light on the rail.
    f.detail(() => { f.use('anodized').box([0.024, 0.02, 0.043], { at: [0, -0.0095, 0.0785], bevel: 0.003, corner: 0.004 }); f.turn([[0.098, 0.0085], [0.098, 0.0112], [0.112, 0.0118], [0.112, 0.0095], [0.108, 0.0088]], { at: [0, -0.0095, 0] }); f.use('plastic', { color: '#9aa4a8', rough: 0.12 }).turn([[0.1075, 0], [0.108, 0.0092]], { at: [0, -0.0095, 0], seg: 24 }); f.use('nitride').screw([0.012, -0.0045, 0.078], [1, 0, 0], 0.0032, { slot: true }); f.use('polymer'); f.both(() => f.box([0.006, 0.005, 0.009], { at: [0.0098, -0.008, 0.0535], bevel: 0.0014 })) })
  },
}

const smg: GunDesign = {
  stance: 'gun', tip: [0, 0.052, 0.308], port: [-0.017, 0.052, 0.05], fore: [0, 0.018, 0.2],
  sight: { y: 0.1277, z: 0.022, kind: 'dot', lens: { at: [0, 0.1277, 0.0235], r: 0.0158, shape: 'square' } },
  draw(f, part) {
    const b = 0.052
    f.use('anodized').prism([[-0.0125, 0.0305, 0.002], [0.0125, 0.0305, 0.002], [0.0158, 0.037, 0.003], [0.0158, 0.0605, 0.004], [0.0095, 0.0712, 0.003], [-0.0095, 0.0712, 0.003], [-0.0158, 0.0605, 0.004], [-0.0158, 0.037, 0.003]], 0.268, { axis: 'z', at: [0, 0, 0.034], bevel: 0.0014 }); f.rail(-0.094, 0.162, 0.0708)
    f.detail(() => {
      // Slot of the charging handle, port, pressed grooves, end cap.
      f.use('dark').box([0.0012, 0.0052, 0.084], { at: [0.0157, 0.0565, 0.109], bevel: 0.0004 }); f.use('dark').box([0.0012, 0.0165, 0.05], { at: [-0.0157, 0.0515, 0.05], bevel: 0.0004 })
      f.use('anodized'); f.both(() => { f.box([0.0018, 0.0024, 0.07], { at: [0.0158, 0.0425, 0.09], bevel: 0.0007 }); f.box([0.0018, 0.0024, 0.07], { at: [0.0158, 0.0425, -0.05], bevel: 0.0007 }); f.box([0.0018, 0.0024, 0.055], { at: [0.0158, 0.0515, -0.055], bevel: 0.0007 }) })
      f.use('nitride').box([0.0016, 0.0022, 0.054], { at: [-0.0164, 0.0612, 0.05], bevel: 0.0005 }); f.box([0.0016, 0.0022, 0.054], { at: [-0.0164, 0.0418, 0.05], bevel: 0.0005 })
      f.stamp('serial', [0.0161, 0.0473, 0.005], 0.05); f.stamp('stamp', [0.0161, 0.0565, -0.018], 0.009)
      for (const z of [-0.09, 0.156]) f.both(() => f.use('nitride').pin([0.0158, 0.037, z], 0.0032))
    })
    part('bolt', [-0.0148, 0.0515, 0.05], () => { f.use('steel', { color: '#77767a' }).box([0.004, 0.0142, 0.047], { bevel: 0.001 }); f.detail(() => { f.use('dark').box([0.0012, 0.004, 0.014], { at: [-0.0018, 0.003, 0.012] }) }) })
    part('charge', [0.0166, 0.0565, 0.142], () => { f.use('nitride').box([0.006, 0.0046, 0.013], { bevel: 0.001 }); f.turn([[0, 0], [0, 0.0045], [0.004, 0.0056], [0.014, 0.0056], [0.0155, 0.0045], [0.0155, 0]], { rot: [0, Math.PI / 2, 0], bevel: 0.0008 }) })
    // Moulded lower with the well for the magazine.
    f.use('polymer').prism([[-0.099, 0.0345], [-0.1, 0.0255, 0.005], [-0.074, 0.0125, 0.008], [0.046, 0.0125, 0.005], [0.0525, -0.046, 0.004], [0.108, -0.046, 0.004], [0.113, 0.0165, 0.008], [0.164, 0.024, 0.005], [0.166, 0.0345]], 0.027, { bevel: 0.0024 })
    f.detail(() => { f.both(() => { for (let i = 0; i < 6; i++) f.box([0.0018, 0.0022, 0.036], { at: [0.0136, -0.008 - i * 0.0062, 0.0805], bevel: 0.0008 }); f.prism([[0.0535, 0.03, 0.004], [0.0585, 0.004, 0.003], [0.103, 0.004, 0.003], [0.108, 0.03, 0.004]], 0.0022, { at: [0.0134, 0, 0], bevel: 0.0009 }); f.use('nitride'); f.pin([0.0136, 0.0245, -0.018], 0.0026); f.pin([0.0136, 0.0245, 0.006], 0.0026); f.use('polymer') }); f.use('nitride').turn([[0, 0], [0, 0.006], [0.0035, 0.006], [0.0035, 0]], { at: [0.0132, 0.0225, -0.036], rot: [0, Math.PI / 2, 0] }); f.prism([[-0.038, 0.0205, 0.002], [-0.034, 0.02, 0.002], [-0.014, 0.0255, 0.002], [-0.0145, 0.0282, 0.002], [-0.037, 0.0262, 0.002]], 0.003, { at: [0.0174, 0, 0], bevel: 0.0008 }); f.stamp('modes', [0.0138, 0.0242, -0.036], 0.025, { color: '#b4b3ac' }); f.prism([[0.0455, 0.006, 0.002], [0.05, -0.03, 0.002], [0.0465, -0.031, 0.002], [0.041, 0.004, 0.002]], 0.012, { bevel: 0.001 }) })
    guard(f, -0.03, 0.0475, 0.0145, 0.0325); part('trigger', [0, 0.0125, 0.012], () => triggerBlade(f))
    pistolGrip(f, { z0: -0.0385, z1: -0.069, y0: 0.0165, y1: -0.084 })
    part('mag', [0, 0.004, 0.0805], () => boxMag(f, { w: 0.0205, d: 0.0385, h: 0.182, lean: 0.03, bend: 0.55, stuff: 'parkerized', ribs: 6, round: 0.0046 }))
    // Short shroud, barrel, nut.
    slottedGuard(f, { z0: 0.168, z1: 0.268, y: b, r: 0.0192, slots: 3, faces: [0, 4, 5, 7] }); f.use('nitride').turn([[0.16, 0.0082], [0.284, 0.0082], [0.284, 0.0104, 0.001], [0.306, 0.0104, 0.0015], [0.306, 0.0046], [0.298, 0.0046]], { at: [0, b, 0] }); f.use('dark').tube(0.29, 0.2985, 0.0046, { at: [0, b, 0], seg: 12 })
    f.detail(() => { f.use('nitride'); for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; f.box([0.0014, 0.0014, 0.016], { at: [Math.cos(a) * 0.0104, b + Math.sin(a) * 0.0104, 0.295], rot: [0, 0, a], bevel: 0.0004 }) } })
    // Angled hand stop.
    f.use('polymer').prism([[0.172, 0.0335], [0.262, 0.0335], [0.258, 0.0245, 0.004], [0.248, -0.002, 0.008], [0.238, -0.008, 0.005], [0.226, -0.002, 0.008], [0.2, 0.0165, 0.02], [0.176, 0.022, 0.005]], 0.0225, { bevel: 0.0034 }); f.detail(() => { for (let i = 0; i < 6; i++) f.box([0.0205, 0.0016, 0.0022], { at: [0, 0.0145 - i * 0.0032, 0.2045 + i * 0.0045], rot: [0.95, 0, 0], bevel: 0.0006 }) })
    // Folding stock: two struts and a plate.
    f.use('parkerized'); f.both(() => f.tube(-0.292, -0.092, 0.0048, { at: [0.0132, 0.055, 0], seg: 18 })); f.box([0.034, 0.034, 0.012], { at: [0, 0.05, -0.105], bevel: 0.002 })
    f.use('nitride').turn([[-0.022, 0], [-0.022, 0.0062], [0.022, 0.0062], [0.022, 0]], { at: [0.0185, 0.05, -0.107], rot: [Math.PI / 2, 0, 0] })
    f.use('polymer').prism([[-0.303, 0.071, 0.006], [-0.303, -0.052, 0.008], [-0.288, -0.05, 0.005], [-0.283, 0.02, 0.02], [-0.262, 0.042, 0.01], [-0.262, 0.066, 0.005]], 0.031, { bevel: 0.004 }); f.use('rubber').prism([[-0.312, 0.07, 0.004], [-0.314, 0.01, 0.03], [-0.312, -0.054, 0.004], [-0.302, -0.052, 0.002], [-0.302, 0.071, 0.002]], 0.032, { bevel: 0.0028 })
    f.detail(() => { for (let i = 0; i < 11; i++) f.box([0.028, 0.002, 0.0024], { at: [0, 0.06 - i * 0.0102, -0.3135], bevel: 0.0008 }); f.use('nitride').wire([[0.0175, 0.036, -0.112], [0.024, 0.031, -0.114], [0.0245, 0.022, -0.112], [0.018, 0.024, -0.11]], 0.0016, { closed: true }) })
    reflex(f, 0.022, 0.0802, 0.0475); foldedSight(f, -0.078, 0.0802, 1); foldedSight(f, 0.146, 0.0802, -1)
  },
}

/** Telescopic sight along Z with rings and turrets. Returns nothing; y is its middle. */
function scopeSight(f: Forge, o: { z0: number; z1: number; y: number; r: number; eye: number; bell: number; base: number; at: readonly [number, number]; color?: string }) {
  const { z0, z1, y, r, eye, bell, base } = o, mid = (o.at[0] + o.at[1]) / 2
  f.use('anodized', o.color ? { color: o.color } : {}).turn([[z0 + 0.012, eye - 0.0024], [z0, eye - 0.0017], [z0, eye, 0.0008], [z0 + 0.03, eye, 0.002], [z0 + 0.034, eye - 0.0014], [z0 + 0.046, eye - 0.0014], [z0 + 0.066, r, 0.006], [z1 - 0.075, r, 0.006], [z1 - 0.036, bell, 0.006], [z1, bell, 0.0015], [z1, bell - 0.0026], [z1 - 0.012, bell - 0.0034]], { at: [0, y, 0], seg: 40 })
  f.use('dark'); f.turn([[z0 + 0.0085, eye - 0.0021], [z0 + 0.0105, 0]], { at: [0, y, 0], seg: 24 })
  f.use('plastic', { color: '#1a1430', rough: 0.06, wear: 0 }).turn([[z1 - 0.0125, bell - 0.0033], [z1 - 0.009, bell * 0.6], [z1 - 0.0075, 0]], { at: [0, y, 0], seg: 32 })
  // Turrets with a knurled edge.
  const turret = (rot: Vec3, at: Vec3, h: number) => f.group({ at, rot }, () => { f.use('anodized', o.color ? { color: o.color } : {}).turn([[0, r * 0.7], [0.006, r * 0.72], [0.007, r * 0.86, 0.0008], [0.007 + h, r * 0.84, 0.0012], [0.007 + h, 0]], { seg: 32 }); f.detail(() => { for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2; f.box([0.0011, 0.0011, h * 0.62], { at: [Math.cos(a) * r * 0.85, Math.sin(a) * r * 0.85, 0.007 + h * 0.6], rot: [0, 0, a], bevel: 0.0003 }) } }) })
  f.box([r * 1.7, r * 1.7, 0.03], { at: [0, y, mid], bevel: 0.003, corner: 0.004 }); turret([-Math.PI / 2, 0, 0], [0, y + r * 0.62, mid], 0.012); turret([0, -Math.PI / 2, 0], [-r * 0.62, y, mid], 0.01); turret([0, Math.PI / 2, 0], [r * 0.62, y, mid], 0.006)
  f.detail(() => { f.stamp('ladder', [r * 0.62 + 0.0135, y, mid], r * 1.1, { color: '#a9a89f' }); f.stamp('bars', [0, y + eye - 0.0002, z0 + 0.018], 0.018, { out: 'top', color: '#a9a89f' }) })
  // Rings bolted to the rail.
  for (const z of o.at) { f.use('parkerized'); f.turn([[z - 0.0095, r - 0.0005], [z - 0.0095, r + 0.0036, 0.001], [z + 0.0095, r + 0.0036, 0.001], [z + 0.0095, r - 0.0005]], { at: [0, y, 0], seg: 32 }); f.box([0.017, y - r - base + 0.004, 0.0165], { at: [0, (y - r + base) / 2, z], bevel: 0.0012 }); f.box([0.027, 0.0085, 0.019], { at: [0, base + 0.0002, z], bevel: 0.0012 }); f.detail(() => { f.both(() => { f.box([0.0085, 0.011, 0.0175], { at: [r + 0.0045, y, z], bevel: 0.0012 }); f.use('nitride').screw([r + 0.0045, y + 0.0055, z + 0.0045], [0, 1, 0], 0.0022); f.screw([r + 0.0045, y + 0.0055, z - 0.0045], [0, 1, 0], 0.0022); f.use('parkerized') }); f.use('nitride').turn([[0, 0], [0, 0.0058], [0.005, 0.0052], [0.005, 0]], { at: [0.0135, base, z], rot: [0, Math.PI / 2, 0], seg: 6 }) }) }
}

/** Two legs folded forward or back under the front. */
function foldedLegs(f: Forge, z: number, y: number, long: number, dir: 1 | -1) {
  f.use('parkerized').box([0.03, 0.014, 0.024], { at: [0, y, z], bevel: 0.002 })
  f.both(() => { f.tube(0.004, long, 0.0062, { at: [0.0165, y - 0.006, z], rot: dir > 0 ? [0.03, 0.06, 0] : [0.03, Math.PI - 0.06, 0], seg: 16 }); f.group({ at: [0.0165, y - 0.006, z], rot: dir > 0 ? [0.03, 0.06, 0] : [0.03, Math.PI - 0.06, 0] }, () => { f.detail(() => { f.use('nitride').turn([[long * 0.55, 0.0074], [long * 0.6, 0.0074], [long * 0.6, 0.0062]], { seg: 16 }); for (let i = 0; i < 4; i++) f.turn([[long * 0.68 + i * 0.011, 0.005], [long * 0.68 + i * 0.011, 0.0068], [long * 0.68 + i * 0.011 + 0.003, 0.0068], [long * 0.68 + i * 0.011 + 0.003, 0.005]], { seg: 16 }) }); f.use('rubber').turn([[long, 0], [long, 0.0082], [long + 0.02, 0.009], [long + 0.024, 0.006], [long + 0.024, 0]], { seg: 16 }); f.use('parkerized') }) })
}

const marksman: GunDesign = {
  stance: 'gun', tip: [0, 0.06, 0.765], port: [-0.019, 0.06, 0.05], fore: [0, 0.036, 0.3],
  sight: { y: 0.1285, z: -0.052, kind: 'scope', zoom: 3.4, lens: { at: [0, 0.1285, -0.055], r: 0.019 } },
  draw(f, part) {
    const b = 0.06, sand = '#7a6a50'
    // One long upper made of the receiver and the handguard.
    f.use('painted', { color: sand }).prism([[-0.0135, b - 0.018, 0.001], [0.0135, b - 0.018, 0.001], [0.0178, b - 0.01, 0.002], [0.0178, b + 0.0085, 0.002], [0.0105, b + 0.0195, 0.002], [-0.0105, b + 0.0195, 0.002], [-0.0146, b + 0.012, 0.002], [-0.0146, b - 0.01, 0.002]], 0.238, { axis: 'z', at: [0, 0, 0.037], bevel: 0.0014 })
    f.prism([[-0.081, b - 0.012], [0.156, b - 0.012], [0.156, b + 0.01, 0.004], [-0.07, b + 0.01, 0.004], [-0.081, b, 0.003]], 0.0036, { at: [-0.0162, 0, 0], holes: [[[0.012, b - 0.0085, 0.002], [0.09, b - 0.0085, 0.002], [0.09, b + 0.007, 0.002], [0.012, b + 0.007, 0.002]]], bevel: 0.0009 }); f.use('anodized').rail(-0.08, 0.5, b + 0.0195)
    slottedGuard(f, { z0: 0.158, z1: 0.5, y: b, r: 0.0218, slots: 8, stuff: 'painted', color: sand, faces: [0, 4, 5, 6, 7], slot: 0.0038 })
    f.detail(() => {
      f.use('painted', { color: sand }).prism([[-0.074, b - 0.01, 0.002], [0.146, b - 0.01, 0.002], [0.146, b - 0.0035, 0.002], [-0.02, b - 0.0035, 0.002], [-0.036, b + 0.0055, 0.003], [-0.074, b + 0.0055, 0.003]], 0.0018, { at: [0.0182, 0, 0], bevel: 0.0007 }); f.stamp('heavy', [0.0181, b + 0.003, 0.04], 0.058, { color: '#26231d' }); f.stamp('serial', [0.0142, 0.0355, 0.088], 0.05, { color: '#26231d' })
      f.use('nitride').prism([[0.008, 0], [0.098, 0], [0.098, 0.018, 0.002], [0.008, 0.018, 0.002]], 0.0014, { at: [-0.0205, b - 0.0115, 0], rot: [0, 0, 2.5] })
      f.use('anodized').prism([[-0.0255, b + 0.006, 0.005], [-0.0255, b - 0.0135, 0.007], [-0.0135, b - 0.0252, 0.006], [0.0135, b - 0.0252, 0.006], [0.0255, b - 0.0135, 0.007], [0.0255, b + 0.006, 0.005], [0.0212, b + 0.006, 0], [0.0212, b - 0.0118, 0.005], [0.0119, b - 0.0214, 0.005], [-0.0119, b - 0.0214, 0.005], [-0.0212, b - 0.0118, 0.005], [-0.0212, b + 0.006, 0]], 0.022, { axis: 'z', at: [0, 0, 0.171], bevel: 0.0009 }); f.both(() => { f.use('nitride').screw([0.0256, b - 0.002, 0.166], [1, 0, 0], 0.003); f.screw([0.0256, b - 0.002, 0.1765], [1, 0, 0], 0.003) })
    })
    // Lower.
    f.use('painted', { color: sand }).prism([[-0.083, 0.043], [-0.084, 0.031, 0.004], [-0.06, 0.018, 0.006], [0.0455, 0.018, 0.004], [0.0495, -0.016, 0.003], [0.133, -0.016, 0.003], [0.141, 0.024, 0.004], [0.141, 0.043]], 0.0285, { bevel: 0.0016 })
    f.detail(() => { f.both(() => { f.prism([[0.0525, 0.037, 0.003], [0.0555, -0.0115, 0.003], [0.1285, -0.0115, 0.003], [0.136, 0.022, 0.003], [0.136, 0.037, 0.003]], 0.0032, { at: [0.0151, 0, 0], bevel: 0.0009, holes: [[[0.066, 0.017, 0.003], [0.067, -0.004, 0.003], [0.088, -0.004, 0.003], [0.088, 0.017, 0.003]], [[0.096, 0.017, 0.003], [0.096, -0.004, 0.003], [0.119, -0.004, 0.003], [0.1235, 0.017, 0.003]]] }); f.use('nitride'); f.pin([0.0143, 0.0325, -0.066], 0.0042); f.pin([0.0143, 0.034, 0.136], 0.0038); f.pin([0.0143, 0.03, 0.004], 0.0024); f.pin([0.0143, 0.028, -0.018], 0.0024); f.turn([[0, 0], [0, 0.0062], [0.004, 0.0062], [0.004, 0]], { at: [0.0138, 0.0262, -0.036], rot: [0, Math.PI / 2, 0] }); f.prism([[-0.039, 0.0235, 0.002], [-0.033, 0.0235, 0.002], [-0.015, 0.0292, 0.002], [-0.015, 0.0318, 0.002], [-0.0365, 0.0302, 0.002]], 0.0034, { at: [0.0188, 0, 0], bevel: 0.0008 }); f.use('painted', { color: sand }) }); f.stamp('modes', [0.0145, 0.028, -0.036], 0.026, { color: '#26231d' }); f.use('nitride').prism([[0.037, 0.0395, 0.002], [0.037, 0.026, 0.002], [0.04, 0.0225, 0.002], [0.047, 0.0225, 0.002], [0.047, 0.0395, 0.002]], 0.0036, { at: [0.0164, 0, 0], bevel: 0.0009 }) })
    f.use('painted', { color: sand }); guard(f, -0.031, 0.0495, 0.0205, 0.0345, 0.0135); part('trigger', [0, 0.0185, 0.012], () => triggerBlade(f)); pistolGrip(f, { z0: -0.039, z1: -0.07, y0: 0.022, y1: -0.084, color: '#3a3631' })
    part('bolt', [-0.0136, b, 0.051], () => { f.use('steel', { color: '#77767a' }).tube(-0.04, 0.04, 0.0082, { seg: 24 }); f.detail(() => { f.use('nitride').box([0.0028, 0.006, 0.03], { at: [-0.0076, 0.0006, 0.014], bevel: 0.0006 }) }) })
    part('charge', [0, b + 0.0135, -0.086], () => { f.use('anodized').prism([[-0.0285, -0.0125, 0.004], [-0.0245, -0.004, 0.003], [0.0245, -0.004, 0.003], [0.0285, -0.0125, 0.004], [0.0235, -0.0155, 0.004], [0.007, -0.0088, 0.003], [-0.007, -0.0088, 0.003], [-0.0235, -0.0155, 0.004]], 0.009, { axis: 'y', bevel: 0.0013 }) })
    part('mag', [0, 0.012, 0.0915], () => boxMag(f, { w: 0.0245, d: 0.0765, h: 0.128, lean: 0.07, bend: 0.5, ribs: 4, round: 0.0058, color: '#33312c' }))
    // Heavy barrel with a long brake.
    f.use('nitride').turn([[0.15, 0.0142], [0.23, 0.0142], [0.236, 0.0118], [0.69, 0.0102]], { at: [0, b, 0] }); portedBrake(f, 0.688, b, 0.0148, 5, 0.0048)
    // Stock with a cheek piece on a wheel.
    f.use('anodized').tube(-0.2, -0.078, 0.0152, { at: [0, b, 0], bevel: 0.0015 }); f.use('painted', { color: sand }).prism([[-0.315, b + 0.012, 0.005], [-0.315, -0.062, 0.006], [-0.297, -0.064, 0.006], [-0.262, -0.026, 0.02], [-0.168, 0.026, 0.012], [-0.135, 0.034, 0.006], [-0.135, b + 0.016, 0.006], [-0.15, b + 0.018, 0.004], [-0.158, b + 0.012, 0.004]], 0.032, { bevel: 0.0042, holes: [[[-0.288, 0.024, 0.008], [-0.288, -0.03, 0.008], [-0.262, -0.006, 0.014], [-0.196, 0.026, 0.008]]] })
    f.use('polymer', { color: '#3a3631' }).prism([[-0.302, b + 0.014, 0.002], [-0.302, b + 0.028, 0.01], [-0.172, b + 0.028, 0.01], [-0.165, b + 0.014, 0.002]], 0.036, { bevel: 0.007 }); f.use('rubber').prism([[-0.331, b + 0.016, 0.005], [-0.334, 0.0, 0.03], [-0.331, -0.066, 0.005], [-0.315, -0.064, 0.002], [-0.315, b + 0.014, 0.002]], 0.036, { bevel: 0.003 })
    f.detail(() => { f.both(() => { f.use('nitride').turn([[0, 0.0085], [0.004, 0.0085], [0.004, 0]], { at: [0.0155, 0.045, -0.235], rot: [0, Math.PI / 2, 0], seg: 20 }); f.screw([0.0163, 0.045, -0.29], [1, 0, 0], 0.0035) }) })
    scopeSight(f, { z0: -0.062, z1: 0.205, y: 0.1285, r: 0.0152, eye: 0.0212, bell: 0.0235, base: b + 0.029, at: [0.022, 0.122] })
    foldedLegs(f, 0.462, b - 0.031, 0.15, -1)
  },
}

const shotgun: GunDesign = {
  stance: 'gun', tip: [0, 0.064, 0.585], port: [-0.02, 0.058, 0.055], fore: [0, 0.03, 0.31],
  sight: { y: 0.1, z: -0.02, kind: 'iron' },
  draw(f, part) {
    const b = 0.064, m = 0.0355
    f.use('blued').prism([[-0.066, 0.0775, 0.006], [-0.084, 0.066, 0.01], [-0.087, 0.036, 0.01], [-0.066, 0.0135, 0.012], [-0.046, 0.0095, 0.004], [0.134, 0.0095, 0.003], [0.134, 0.0775, 0.003]], 0.034, { bevel: 0.0022 })
    f.detail(() => {
      f.both(() => { f.prism([[-0.055, 0.068, 0.004], [-0.07, 0.058, 0.006], [-0.07, 0.038, 0.006], [-0.05, 0.019, 0.006], [0.126, 0.019, 0.003], [0.126, 0.068, 0.003]], 0.0012, { at: [0.0172, 0, 0], bevel: 0.0006 }); f.use('nitride'); f.pin([0.0179, 0.024, -0.036], 0.0036); f.pin([0.0179, 0.026, 0.074], 0.0036); f.use('blued') })
      f.use('dark').box([0.0012, 0.0215, 0.07], { at: [-0.0176, 0.0585, 0.056], bevel: 0.0004 }); f.box([0.0205, 0.0012, 0.074], { at: [0, 0.0092, 0.069], bevel: 0.0004 }); f.use('steel', { color: '#6f6e70' }).box([0.018, 0.0016, 0.052], { at: [0, 0.0098, 0.06], rot: [-0.03, 0, 0], bevel: 0.0005 })
      f.stamp('shells', [-0.0179, 0.036, 0.055], 0.06, { out: 'right' }); f.stamp('serial', [0.0179, 0.0605, -0.02], 0.042)
      f.use('nitride').turn([[-0.0185, 0], [-0.0185, 0.0048], [0.0185, 0.0048], [0.0185, 0]], { at: [0, 0.0148, -0.034], rot: [0, Math.PI / 2, 0], seg: 18 })
    })
    part('bolt', [-0.0155, 0.0585, 0.055], () => { f.use('steel', { color: '#8a898b' }).box([0.005, 0.019, 0.066], { bevel: 0.0012 }); f.detail(() => f.use('dark').box([0.001, 0.0035, 0.018], { at: [-0.0024, 0.004, 0.018] })) })
    f.use('blued'); guard(f, -0.036, 0.0485, 0.0115, 0.0335, 0.0115); part('trigger', [0, 0.0095, 0.012], () => triggerBlade(f, 0.023))
    // Walnut stock with a rounded wrist and a rubber pad.
    f.use('wood').loft([{ at: [0, 0.041, -0.078], w: 0.0168, d: 0.0265, n: 2.8 }, { at: [0, 0.0315, -0.094], w: 0.0162, d: 0.021, n: 2.4 }, { at: [0, 0.018, -0.118], w: 0.0158, d: 0.0195, n: 2.2 }, { at: [0, 0.0085, -0.148], w: 0.0165, d: 0.0215, n: 2.2 }, { at: [0, 0.003, -0.19], w: 0.0185, d: 0.031, n: 2.3 }, { at: [0, -0.004, -0.27], w: 0.0205, d: 0.0455, n: 2.5 }, { at: [0, -0.01, -0.36], w: 0.0205, d: 0.0575, n: 2.7 }], { axis: 'z', seg: 36, steps: 7 })
    f.use('rubber').loft([{ at: [0, -0.01, -0.3602], w: 0.0207, d: 0.0578, n: 2.7 }, { at: [0, -0.0105, -0.381], w: 0.0203, d: 0.0572, n: 2.7 }], { axis: 'z', seg: 36, steps: 3, cap: 0.003 })
    f.detail(() => {
      // Cut checkering on the wrist.
      f.both(() => { f.use('wood', { color: '#4d2f1b', rough: 0.75 }); for (let i = 0; i < 13; i++) for (let k = 0; k < 6; k++) { const z = -0.104 - i * 0.0042, t = (-0.104 - z) / 0.055, up = (k - 2.5) * 0.0038 + (i % 2) * 0.0019, mid = 0.0252 - 0.0218 * t + 0.0058 * t * t; f.box([0.0014, 0.0025, 0.0025], { at: [0.0158 * (1 - Math.abs(up / 0.0195) ** 2.2) ** 0.4545, mid + up, z], rot: [0.78, 0, Math.asin(up / 0.0195) * 0.6], bevel: 0.0006 }) } })
      f.use('dark').box([0.0425, 0.002, 0.0012], { at: [0, 0, -0.3602] })
    })
    // Barrel over the tube that holds the shells.
    f.use('blued').turn([[0.125, 0.0128], [0.2, 0.0118], [0.585, 0.0108], [0.585, 0.0093], [0.55, 0.0093]], { at: [0, b, 0], seg: 36 }); f.use('dark').tube(0.52, 0.5515, 0.0093, { at: [0, b, 0], seg: 14 }); f.use('blued').turn([[0.13, 0.0125], [0.492, 0.0125], [0.492, 0.0145, 0.001], [0.518, 0.0145, 0.003], [0.522, 0.006, 0.002], [0.522, 0]], { at: [0, m, 0], seg: 32 }); f.prism([[-0.0125, m], [0.0125, m], [0.0112, b, 0.004], [-0.0112, b, 0.004]], 0.012, { axis: 'z', at: [0, 0, 0.478], bevel: 0.0012 })
    f.detail(() => { f.use('nitride'); for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; f.box([0.0014, 0.0014, 0.019], { at: [Math.cos(a) * 0.0145, m + Math.sin(a) * 0.0145, 0.505], rot: [0, 0, a], bevel: 0.0004 }) } f.wire([[0, m - 0.0135, 0.488], [0, m - 0.023, 0.488], [0.006, m - 0.027, 0.488], [0.006, m - 0.0325, 0.488], [-0.006, m - 0.0325, 0.488], [-0.006, m - 0.027, 0.488]], 0.0015) })
    part('pump', [0, m, 0.318], () => {
      f.use('wood').turn([[-0.082, 0.0135], [-0.082, 0.0212, 0.003], [-0.07, 0.0238, 0.004], [0.07, 0.0238, 0.004], [0.082, 0.0205, 0.004], [0.082, 0.0135]], { seg: 40 })
      f.detail(() => { f.use('wood', { color: '#4a2d1a', rough: 0.72 }); for (let i = 0; i < 11; i++) f.turn([[-0.058 + i * 0.0112, 0.0232], [-0.058 + i * 0.0112, 0.0246, 0.0005], [-0.0528 + i * 0.0112, 0.0246, 0.0005], [-0.0528 + i * 0.0112, 0.0232]], { seg: 40 }) })
      f.use('steel', { color: '#6a696b' }); f.both(() => f.box([0.0022, 0.0075, 0.13], { at: [0.0148, 0.0, -0.137], bevel: 0.0005 }))
    })
    // Ghost ring behind, blade in front.
    f.use('nitride').box([0.02, 0.0075, 0.05], { at: [0, 0.0798, -0.006], bevel: 0.0012 }); f.turn([[-0.0024, 0.0098], [-0.0024, 0.0113, 0.0004], [0.0024, 0.0113, 0.0004], [0.0024, 0.0098], [-0.0024, 0.0098]], { at: [0, 0.1, -0.02], seg: 48 }); f.prism([[-0.0075, 0.082], [0.0075, 0.082], [0.0042, 0.0897, 0.002], [-0.0042, 0.0897, 0.002]], 0.009, { axis: 'z', at: [0, 0, -0.019], bevel: 0.0007 })
    f.box([0.0125, 0.007, 0.026], { at: [0, b + 0.0135, 0.562], bevel: 0.001 }); f.prism([[0.552, b + 0.0155], [0.572, b + 0.0155], [0.572, 0.1, 0.0005], [0.566, 0.1, 0.0005]], 0.0026, { bevel: 0.0004 }); f.detail(() => { f.use('paint', { color: '#c8451f', rough: 0.4 }).tube(0, 0.014, 0.0011, { at: [0, 0.098, 0.5535], seg: 12 }) })
    // Five spare shells on the receiver, brass up: so the hand finds them in the dark.
    f.use('polymer').box([0.0035, 0.034, 0.124], { at: [0.0195, 0.0365, 0.046], bevel: 0.001, corner: 0.004 })
    for (let i = 0; i < 5; i++) { const z = -0.002 + i * 0.0238; f.group({ at: [0.0315, 0.0275 + (i % 2) * 0.0012, z], rot: [Math.PI / 2, 0, 0] }, () => { f.use('plastic', { color: SHELL, rough: 0.55 }).turn([[-0.02, 0.0101], [0.033, 0.0101], [0.0355, 0.0088, 0.001], [0.0345, 0.004], [0.0335, 0]], { seg: 24 }); f.use('brass').turn([[-0.0345, 0], [-0.0345, 0.0112], [-0.0325, 0.0112], [-0.0318, 0.0103], [-0.0195, 0.0103], [-0.019, 0.0101]], { seg: 24 }); f.detail(() => { f.use('polymer').turn([[-0.011, 0.0101], [-0.011, 0.0117, 0.0004], [0.009, 0.0117, 0.0004], [0.009, 0.0101]], { seg: 24 }); f.use('steel', { color: '#7b6a45' }).tube(-0.0349, -0.034, 0.0032, { seg: 14 }) }) }) }
    f.detail(() => { f.use('nitride').screw([0.0213, 0.0485, -0.0125], [1, 0, 0], 0.0028); f.screw([0.0213, 0.0245, 0.104], [1, 0, 0], 0.0028) })
  },
}

const sniper: GunDesign = {
  stance: 'gun', tip: [0, 0.064, 0.858], port: [-0.02, 0.066, 0.03], fore: [0, 0.03, 0.29],
  sight: { y: 0.1345, z: -0.055, kind: 'scope', zoom: 7, lens: { at: [0, 0.1345, -0.059], r: 0.0206 } },
  draw(f, part) {
    const b = 0.064, green = '#4b4d3c'
    // Chassis in one piece, cut open under the barrel.
    f.use('painted', { color: green }).prism([[-0.094, 0.0545, 0.003], [-0.1, 0.032, 0.006], [-0.068, 0.0165, 0.008], [0.038, 0.0165, 0.004], [0.042, -0.012, 0.003], [0.127, -0.012, 0.003], [0.134, 0.0185, 0.006], [0.455, 0.029, 0.008], [0.462, 0.045, 0.004], [0.458, 0.0545, 0.003]], 0.0385, { bevel: 0.0034, holes: [0, 1, 2, 3, 4].map((i) => [[0.185 + i * 0.052, 0.0325, 0.0038], [0.222 + i * 0.052, 0.0338, 0.0038], [0.222 + i * 0.052, 0.0415, 0.0038], [0.185 + i * 0.052, 0.0402, 0.0038]] as Corner[]) })
    f.detail(() => {
      f.use('dark').box([0.022, 0.012, 0.27], { at: [0, 0.0375, 0.315] })
      f.both(() => { f.use('painted', { color: green }).prism([[-0.085, 0.049, 0.003], [-0.09, 0.034, 0.004], [-0.062, 0.0225, 0.006], [0.036, 0.0225, 0.003], [0.036, 0.049, 0.003]], 0.0016, { at: [0.0196, 0, 0], bevel: 0.0007 }); f.prism([[0.05, 0.047, 0.003], [0.05, -0.0075, 0.003], [0.1225, -0.0075, 0.003], [0.13, 0.022, 0.004], [0.16, 0.0245, 0.004], [0.16, 0.047, 0.003]], 0.0016, { at: [0.0196, 0, 0], bevel: 0.0007 }); f.use('nitride'); f.screw([0.0205, 0.034, 0.058], [1, 0, 0], 0.0034); f.screw([0.0205, 0.034, 0.148], [1, 0, 0], 0.0034); f.screw([0.0205, 0.036, -0.08], [1, 0, 0], 0.0034); f.pin([0.0205, 0.028, -0.014], 0.0026); f.pin([0.0205, 0.028, 0.008], 0.0026) })
      f.stamp('heavy', [0.0206, 0.0395, 0.103], 0.05, { color: '#c4c0a8' }); f.stamp('serial', [0.0206, 0.042, -0.03], 0.042, { color: '#c4c0a8' })
      f.use('nitride').prism([[-0.066, 0.0435, 0.002], [-0.062, 0.0375, 0.002], [-0.046, 0.0375, 0.002], [-0.044, 0.044, 0.002]], 0.004, { at: [-0.0205, 0, 0], bevel: 0.0008 })
    })
    // Round action with its port, rail on top.
    f.use('parkerized').turn([[-0.1, 0.0125], [-0.1, 0.0176, 0.001], [0.152, 0.0176, 0.001], [0.152, 0.0125]], { at: [0, b, 0], seg: 40 }); f.box([0.019, 0.011, 0.252], { at: [0, b + 0.0135, 0.026], bevel: 0.0012 }); f.rail(-0.096, 0.17, b + 0.0185); f.detail(() => { f.use('dark').box([0.0045, 0.0165, 0.084], { at: [-0.0162, b + 0.003, 0.034], bevel: 0.0006 }) })
    part('bolt', [0, b, 0], () => {
      f.use('steel', { color: '#8f8e90' }).tube(-0.02, 0.074, 0.0118, { at: [-0.0066, 0.0015, 0], seg: 28 }); f.tube(-0.134, -0.09, 0.0108, { seg: 28 }); f.use('nitride').turn([[-0.152, 0], [-0.152, 0.0095], [-0.148, 0.0135, 0.002], [-0.118, 0.0146, 0.001], [-0.118, 0.0105]], { seg: 32 })
      // Handle and knob on the right.
      f.use('steel', { color: '#7f7e80' }).wire([[-0.0085, -0.002, -0.106], [-0.021, -0.008, -0.106], [-0.034, -0.018, -0.103], [-0.046, -0.029, -0.1]], 0.0048, { seg: 14 }); f.use('polymer').turn([[-0.002, 0.004], [0.003, 0.0078, 0.002], [0.02, 0.0112, 0.004], [0.028, 0.0098, 0.004], [0.031, 0]], { at: [-0.044, -0.0275, -0.1], rot: [0.0, 0, 0], seg: 4 * 7 })
    })
    f.use('painted', { color: green }); guard(f, -0.033, 0.042, 0.018, 0.034, 0.0135); part('trigger', [0, 0.0165, 0.012], () => triggerBlade(f)); pistolGrip(f, { z0: -0.0405, z1: -0.0655, y0: 0.02, y1: -0.087, color: '#33342b' })
    part('mag', [0, 0.004, 0.0855], () => boxMag(f, { w: 0.0245, d: 0.0775, h: 0.0785, lean: 0, bend: 0, stuff: 'parkerized', ribs: 0, round: 0.0062 }))
    // Fluted barrel and a three-chamber brake.
    f.use('nitride').turn([[0.15, 0.0155], [0.205, 0.0155], [0.225, 0.0132, 0.02], [0.76, 0.0112]], { at: [0, b, 0], seg: 36 }); f.detail(() => { f.use('dark', { color: '#17171a', rough: 0.6 }); for (let i = 0; i < 8; i++) { const a = ((i + 0.5) / 8) * Math.PI * 2; f.box([0.0009, 0.0034, 0.4], { at: [Math.cos(a) * 0.0123, b + Math.sin(a) * 0.0123, 0.49], rot: [Math.sin(a) * 0.0024, -Math.cos(a) * 0.0024, a], bevel: 0.0003 }) } }); portedBrake(f, 0.757, b, 0.0172, 7, 0.0052)
    // Stock: thumb hole, cheek piece, pad on two posts.
    f.use('painted', { color: green }).prism([[-0.35, 0.052, 0.006], [-0.35, -0.066, 0.008], [-0.325, -0.068, 0.008], [-0.262, -0.026, 0.02], [-0.158, 0.0145, 0.02], [-0.094, 0.032, 0.004], [-0.094, 0.0545, 0.003], [-0.16, 0.056, 0.006]], 0.034, { bevel: 0.0044, holes: [[[-0.318, 0.026, 0.008], [-0.318, -0.034, 0.01], [-0.262, -0.002, 0.018], [-0.18, 0.028, 0.008]]] })
    f.use('polymer', { color: '#33342b' }).prism([[-0.33, 0.06, 0.003], [-0.33, 0.079, 0.012], [-0.175, 0.079, 0.012], [-0.165, 0.06, 0.003]], 0.038, { bevel: 0.0085 }); f.use('nitride'); f.both(() => f.tube(-0.008, 0.012, 0.0042, { at: [0.007, 0.056, -0.21], rot: [Math.PI / 2, 0, 0], seg: 14 }))
    f.tube(-0.372, -0.345, 0.0045, { at: [0, 0.03, 0], seg: 14 }); f.tube(-0.372, -0.345, 0.0045, { at: [0, -0.035, 0], seg: 14 }); f.use('rubber').prism([[-0.386, 0.058, 0.005], [-0.39, 0, 0.03], [-0.386, -0.076, 0.006], [-0.367, -0.074, 0.003], [-0.367, 0.056, 0.003]], 0.04, { bevel: 0.0036 })
    f.detail(() => { f.use('nitride'); f.turn([[-0.0205, 0], [-0.0205, 0.0088], [0.0205, 0.0088], [0.0205, 0]], { at: [0, 0.043, -0.215], rot: [0, Math.PI / 2, 0], seg: 22 }); for (let i = 0; i < 12; i++) f.use('rubber').box([0.036, 0.0022, 0.003], { at: [0, 0.048 - i * 0.0102, -0.3885], bevel: 0.0008 }) })
    scopeSight(f, { z0: -0.066, z1: 0.268, y: 0.1345, r: 0.017, eye: 0.0228, bell: 0.0318, base: b + 0.0278, at: [0.028, 0.142] })
    foldedLegs(f, 0.43, 0.0225, 0.18, -1)
  },
}

const lmg: GunDesign = {
  stance: 'gun', tip: [0, 0.07, 0.655], port: [-0.024, 0.044, 0.09], fore: [0, 0.03, 0.27],
  sight: { y: 0.1335, z: -0.05, kind: 'iron' },
  draw(f, part) {
    const b = 0.07
    f.use('parkerized').prism([[-0.0205, 0.028, 0.002], [0.0205, 0.028, 0.002], [0.0225, 0.034, 0.002], [0.0225, 0.086, 0.002], [0.0195, 0.09, 0.002], [-0.0195, 0.09, 0.002], [-0.0225, 0.086, 0.002], [-0.0225, 0.034, 0.002]], 0.335, { axis: 'z', at: [0, 0, 0.0525], bevel: 0.0014 })
    f.detail(() => {
      f.both(() => { f.box([0.0018, 0.009, 0.2], { at: [0.0226, 0.043, -0.005], bevel: 0.0008 }); f.box([0.0018, 0.0045, 0.3], { at: [0.0226, 0.0765, 0.05], bevel: 0.0008 }); f.use('nitride'); for (const [z, y] of [[-0.1, 0.06], [-0.1, 0.04], [-0.03, 0.062], [0.2, 0.052], [0.2, 0.066], [0.03, 0.062]] as const) f.turn([[-0.0004, 0], [-0.0004, 0.0032], [0.0008, 0.0026], [0.0014, 0]], { at: [0.0225, y, z], rot: [0, Math.PI / 2, 0], seg: 14 }); f.use('parkerized') })
      f.stamp('heavy', [0.0227, 0.0585, -0.065], 0.06); f.stamp('serial', [0.0227, 0.0505, 0.165], 0.044); f.use('dark').box([0.0012, 0.016, 0.052], { at: [-0.0226, 0.044, 0.09] })
    })
    // Feed tray and the cover that swings up over it.
    f.use('steel', { color: '#5d5c5f' }).box([0.052, 0.003, 0.07], { at: [0.004, 0.0905, 0.1], bevel: 0.0006 })
    part('cover', [0, 0.094, 0.19], () => {
      f.use('parkerized').prism([[-0.27, -0.004], [0.004, -0.004], [0.006, 0.006, 0.004], [-0.02, 0.0165, 0.006], [-0.2, 0.0165, 0.006], [-0.262, 0.0095, 0.006], [-0.274, 0.002, 0.003]], 0.044, { bevel: 0.0024 })
      f.detail(() => { f.box([0.024, 0.002, 0.13], { at: [0, 0.0168, -0.105], bevel: 0.0008 }); f.use('nitride').tube(-0.0245, 0.0245, 0.0046, { at: [0, -0.0005, 0], rot: [0, Math.PI / 2, 0], seg: 16 }); f.box([0.052, 0.006, 0.012], { at: [0, 0.0015, -0.2585], bevel: 0.0014 }); f.stamp('arrow', [0.0, 0.018, -0.18], 0.012, { out: 'top' }); f.use('dark').box([0.03, 0.002, 0.075], { at: [0, -0.0045, -0.09] }) })
      f.use('anodized').rail(-0.19, -0.05, 0.0165)
    })
    // Lower: grip frame, guard, trigger.
    f.use('polymer').prism([[-0.115, 0.032], [-0.116, 0.02, 0.005], [-0.076, 0.011, 0.008], [0.05, 0.011, 0.004], [0.062, 0.02, 0.006], [0.064, 0.032]], 0.031, { bevel: 0.0024 }); guard(f, -0.033, 0.049, 0.013, 0.0345, 0.0135); part('trigger', [0, 0.0115, 0.012], () => triggerBlade(f, 0.025)); pistolGrip(f, { z0: -0.0405, z1: -0.071, y0: 0.015, y1: -0.088 })
    part('charge', [0.0235, 0.054, 0.125], () => { f.use('nitride').box([0.004, 0.009, 0.02], { bevel: 0.001 }); f.turn([[0, 0], [0, 0.0052], [0.005, 0.0062], [0.02, 0.0062], [0.022, 0.005], [0.022, 0]], { rot: [0, Math.PI / 2, 0], bevel: 0.0008 }) })
    // Box of rounds hanging on the left, with the belt running up into the tray.
    part('mag', [0.012, 0.028, 0.105], () => {
      f.use('painted', { color: '#4a4b3a' }).box([0.082, 0.106, 0.128], { at: [0.012, -0.0555, 0], bevel: 0.0045, corner: 0.008 })
      f.detail(() => { f.both((k) => { for (const i of [-1, 1]) f.box([0.0024, 0.074, 0.008], { at: [(k > 0 ? 0.053 : 0.029), -0.058, i * 0.044], bevel: 0.001 }) }); f.stamp('tag', [0.0535, -0.056, 0], 0.064, { color: '#c9b04a' }); f.use('parkerized').box([0.04, 0.008, 0.03], { at: [0.0, 0.0005, 0.03], bevel: 0.002 }); f.use('webbing', { color: '#3c3a2c' }).box([0.088, 0.02, 0.004], { at: [0.012, -0.02, -0.0645], bevel: 0.001 }) })
      const P: Vec3[] = [[0.034, -0.012, 0], [0.0385, -0.001, 0], [0.0405, 0.0108, 0], [0.0405, 0.0226, 0], [0.0388, 0.0344, 0], [0.0352, 0.0456, 0], [0.0292, 0.0556, 0], [0.0205, 0.0634, 0], [0.0095, 0.0675, 0], [-0.0022, 0.0682, 0], [-0.0138, 0.0682, 0]]
      for (const p of P) { f.group({ at: [p[0], p[1], -0.004] }, () => { f.use('brass').turn([[-0.026, 0], [-0.026, 0.0056], [-0.0245, 0.0056], [-0.024, 0.0049], [-0.0232, 0.0056], [0.014, 0.0054], [0.0185, 0.0036], [0.023, 0.0035]], { bevel: 0.0002, seg: 14 }); f.use('copper').turn([[0.0225, 0.0035], [0.029, 0.003], [0.037, 0.0008], [0.0375, 0]], { bevel: 0.0003, seg: 14 }); f.detail(() => { f.use('parkerized').turn([[-0.012, 0.0056], [-0.012, 0.0063], [0.006, 0.0063], [0.006, 0.0056]], { seg: 14 }) }) }) }
    })
    // Barrel, gas tube, heat shield, handle.
    f.use('nitride').turn([[0.215, 0.0165], [0.255, 0.0165], [0.258, 0.0112], [0.6, 0.0102]], { at: [0, b, 0] }); f.turn([[0.215, 0.0105], [0.45, 0.0105], [0.45, 0.013, 0.001], [0.48, 0.013, 0.002], [0.484, 0]], { at: [0, 0.0425, 0] }); f.box([0.02, 0.044, 0.026], { at: [0, 0.058, 0.468], bevel: 0.0024 })
    f.turn([[0.598, 0.0102], [0.6, 0.0128, 0.001], [0.652, 0.0138, 0.001], [0.655, 0.0118], [0.62, 0.0096]], { at: [0, b, 0] }); f.detail(() => { f.use('dark'); for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; f.box([0.001, 0.0032, 0.032], { at: [Math.cos(a) * 0.0134, b + Math.sin(a) * 0.0134, 0.629], rot: [0, 0, a], bevel: 0.0003 }) } })
    f.use('parkerized'); if (f.fine) for (const i of [0, 1, 2, 3, 4]) { const a = 0.45 + (i / 4) * (Math.PI - 0.9); f.group({ at: [0, b, 0.36], rot: [0, 0, a - Math.PI / 2] }, () => f.prism([[-0.094, -0.0062, 0], [0.094, -0.0062, 0], [0.094, 0.0062, 0], [-0.094, 0.0062, 0]], 0.0014, { at: [0, 0.0198, 0], rot: [0, 0, Math.PI / 2], bevel: 0.0003, holes: [0, 1, 2, 3, 4].map((k) => [[-0.083 + k * 0.034, -0.0032, 0.003], [-0.059 + k * 0.034, -0.0032, 0.003], [-0.059 + k * 0.034, 0.0032, 0.003], [-0.083 + k * 0.034, 0.0032, 0.003]] as Corner[]) })) } else f.tube(0.266, 0.454, 0.0195, { at: [0, b, 0] })
    f.use('nitride').wire([[0.004, b + 0.018, 0.29], [0.012, b + 0.036, 0.292], [0.017, b + 0.044, 0.302], [0.018, b + 0.045, 0.36]], 0.0036); f.use('polymer').tube(0.312, 0.4, 0.0098, { at: [0.018, b + 0.045, 0], seg: 22, bevel: 0.003 }); f.detail(() => { for (let i = 0; i < 8; i++) f.turn([[0.32 + i * 0.0095, 0.0095], [0.32 + i * 0.0095, 0.0106], [0.3245 + i * 0.0095, 0.0106], [0.3245 + i * 0.0095, 0.0095]], { at: [0.018, b + 0.045, 0], seg: 22 }) })
    f.use('polymer').prism([[0.224, 0.0385], [0.43, 0.0385], [0.428, 0.02, 0.006], [0.412, 0.0095, 0.01], [0.244, 0.0095, 0.01], [0.226, 0.018, 0.006]], 0.038, { bevel: 0.0065 }); f.detail(() => { f.both(() => { for (let i = 0; i < 9; i++) f.box([0.0024, 0.018, 0.0042], { at: [0.0188, 0.0235, 0.252 + i * 0.0188], rot: [0.25, 0, 0], bevel: 0.0011 }) }) })
    // Stock.
    f.use('polymer').prism([[-0.33, 0.082, 0.008], [-0.33, -0.046, 0.01], [-0.3, -0.05, 0.01], [-0.215, 0.014, 0.03], [-0.114, 0.03, 0.006], [-0.114, 0.086, 0.004], [-0.2, 0.088, 0.02]], 0.036, { bevel: 0.0062 }); f.use('rubber').prism([[-0.346, 0.082, 0.005], [-0.349, 0.02, 0.03], [-0.346, -0.05, 0.006], [-0.329, -0.046, 0.003], [-0.329, 0.082, 0.003]], 0.038, { bevel: 0.0036 }); f.detail(() => { f.both(() => { f.use('polymer').prism([[-0.318, 0.072, 0.006], [-0.318, -0.026, 0.01], [-0.222, 0.036, 0.02], [-0.135, 0.044, 0.006], [-0.135, 0.074, 0.006]], 0.0022, { at: [0.0182, 0, 0], bevel: 0.001 }) }); for (let i = 0; i < 12; i++) f.use('rubber').box([0.034, 0.0022, 0.003], { at: [0, 0.074 - i * 0.0102, -0.3478], bevel: 0.0008 }) })
    // Sights: a notch on the receiver, a post in a ring on the gas block.
    f.use('nitride').prism([[-0.112, 0.0885, 0.001], [-0.112, 0.0945, 0.002], [-0.098, 0.0995, 0.003], [-0.086, 0.0995, 0.003], [-0.076, 0.0885, 0.001]], 0.0225, { bevel: 0.0012 })
    f.prism([[-0.0058, 0.096], [0.0058, 0.096], [0.003, 0.111, 0.002], [0.0026, 0.1242], [-0.0026, 0.1242], [-0.003, 0.111, 0.002]], 0.0036, { axis: 'z', at: [0, 0, -0.092], bevel: 0.0005 })
    f.turn([[-0.0019, 0.0088], [-0.0019, 0.0102, 0.0004], [0.0019, 0.0102, 0.0004], [0.0019, 0.0088], [-0.0019, 0.0088]], { at: [0, 0.1335, -0.092], seg: 44 })
    f.detail(() => {
      f.both((k) => { f.turn([[0.0068, 0], [0.0068, 0.0052, 0.0006], [0.0115, 0.0052, 0.0008], [0.0115, 0]], { at: [0, 0.1035, -0.092], rot: [0, Math.PI / 2, 0], seg: 20 }); for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; f.box([0.0044, 0.0011, 0.0011], { at: [0.0092, 0.1035 + Math.cos(a) * 0.0052, -0.092 + Math.sin(a) * 0.0052], rot: [-a, 0, 0], bevel: 0.0003 }) } if (k > 0) f.use('nitride').screw([0.0113, 0.093, -0.082], [1, 0, 0], 0.0022) })
    })
    f.use('nitride').prism([[-0.0095, 0.079], [0.0095, 0.079], [0.0065, 0.119, 0.002], [-0.0065, 0.119, 0.002]], 0.013, { axis: 'z', at: [0, 0, 0.468], bevel: 0.0012 }); f.tube(0, 0.017, 0.0013, { at: [0, 0.1165, 0.468], rot: [-Math.PI / 2, 0, 0], seg: 12 }); f.both(() => f.prism([[0.0062, 0.117, 0.001], [0.0095, 0.117, 0.001], [0.0135, 0.129, 0.002], [0.0125, 0.139, 0.001], [0.0105, 0.139, 0.001], [0.0108, 0.13, 0.002]], 0.01, { axis: 'z', at: [0, 0, 0.468], bevel: 0.0007 }))
    foldedLegs(f, 0.5, 0.0405, 0.2, -1)
  },
}

const launcher: GunDesign = {
  stance: 'gun', tip: [0, 0.078, 0.46], fore: [0, 0.006, 0.19],
  sight: { y: 0.1715, z: -0.008, kind: 'dot', lens: { at: [0, 0.1715, -0.0065], r: 0.0158, shape: 'square' } },
  draw(f, part) {
    const b = 0.078, olive = '#4d4e3b'
    f.use('painted', { color: olive }).turn([[-0.49, 0.036], [-0.49, 0.05, 0.002], [-0.478, 0.0515, 0.002], [-0.41, 0.0395, 0.012], [0.33, 0.0395], [0.33, 0.0435, 0.002], [0.352, 0.0435, 0.002], [0.352, 0.036], [0.3, 0.0355]], { at: [0, b, 0], seg: 56 }); f.use('dark').turn([[0.34, 0.0358], [0.2, 0.0355], [0.19, 0]], { at: [0, b, 0], seg: 32 }); f.turn([[-0.485, 0], [-0.47, 0.036]], { at: [0, b, 0], seg: 28 })
    f.detail(() => {
      // Bands, warning marks, seams, sling loops.
      for (const z of [-0.36, -0.16, 0.1, 0.245]) { f.use('parkerized').turn([[z, 0.0393], [z, 0.0418, 0.0006], [z + 0.017, 0.0418, 0.0006], [z + 0.017, 0.0393]], { at: [0, b, 0], seg: 56 }); f.box([0.012, 0.009, 0.0185], { at: [0.0, b - 0.0445, z + 0.0085], bevel: 0.0014 }); f.use('nitride').screw([0.006, b - 0.0445, z + 0.0085], [1, 0, 0], 0.0026) }
      f.use('paint', { color: '#b8912c', rough: 0.72, wear: 1 }).turn([[0.29, 0.0394], [0.29, 0.03975], [0.308, 0.03975], [0.308, 0.0394]], { at: [0, b, 0], seg: 56 })
      f.stamp('tag', [0.0397, b + 0.002, -0.05], 0.085, { color: '#c4bea2' }); f.stamp('heavy', [0.0397, b + 0.004, 0.18], 0.075, { color: '#c4bea2' }); f.stamp('arrow', [0.0396, b + 0.002, 0.075], 0.024, { color: '#c4bea2', turn: Math.PI / 2 }); f.stamp('serial', [0.0397, b - 0.012, -0.26], 0.07, { color: '#c4bea2' })
      f.use('nitride').wire([[0.0395, b - 0.012, -0.34], [0.051, b - 0.013, -0.336], [0.051, b - 0.013, -0.312], [0.0395, b - 0.012, -0.308]], 0.0019)
    })
    // Trigger group on a rail, front handle, shoulder pad.
    f.use('polymer').prism([[-0.082, 0.0405], [-0.084, 0.02, 0.005], [-0.062, 0.0125, 0.006], [0.052, 0.0125, 0.004], [0.07, 0.024, 0.006], [0.074, 0.0405]], 0.03, { bevel: 0.0026 }); guard(f, -0.033, 0.0475, 0.0145, 0.0345, 0.0135); part('trigger', [0, 0.013, 0.012], () => triggerBlade(f, 0.025)); pistolGrip(f, { z0: -0.04, z1: -0.0665, y0: 0.0165, y1: -0.088 })
    f.detail(() => { f.both(() => { f.use('nitride'); f.screw([0.0153, 0.0295, -0.066], [1, 0, 0], 0.0034); f.screw([0.0153, 0.0295, 0.052], [1, 0, 0], 0.0034) }); f.use('paint', { color: '#8d2a1d', rough: 0.5 }).box([0.008, 0.0075, 0.014], { at: [0.0175, 0.0245, -0.03], bevel: 0.0014 }); f.stamp('modes', [0.0153, 0.0265, -0.008], 0.022, { color: '#b4b3ac' }) })
    f.use('polymer').prism([[0.158, 0.0405], [0.232, 0.0405], [0.228, 0.03, 0.004], [0.215, 0.024, 0.006], [0.176, 0.024, 0.006], [0.162, 0.03, 0.004]], 0.026, { bevel: 0.0022 }); pistolGrip(f, { z0: 0.197, z1: 0.187, y0: 0.027, y1: -0.07, w: 0.0152, d: 0.0205 })
    f.use('rubber').loft([{ at: [0, 0.031, -0.33], w: 0.026, d: 0.008, n: 3 }, { at: [0, 0.026, -0.3], w: 0.034, d: 0.015, n: 3 }, { at: [0, 0.028, -0.25], w: 0.035, d: 0.0135, n: 3 }, { at: [0, 0.026, -0.2], w: 0.034, d: 0.015, n: 3 }, { at: [0, 0.031, -0.17], w: 0.026, d: 0.008, n: 3 }], { axis: 'z', seg: 28, steps: 4 })
    f.use('webbing').turn([[-0.44, 0.0412], [-0.44, 0.0435, 0.001], [-0.375, 0.0432, 0.001], [-0.375, 0.0408]], { at: [0, b, 0], seg: 48 })
    f.use('anodized').box([0.022, 0.012, 0.08], { at: [0, b + 0.043, -0.005], bevel: 0.0016 }); f.rail(-0.045, 0.035, b + 0.0485); reflex(f, -0.008, b + 0.0575, 0.036)
    // The rocket that is loaded from the front.
    part('round', [0, b, 0.335], () => {
      f.use('painted', { color: '#545640' }).turn([[-0.12, 0], [-0.12, 0.031], [0.004, 0.0335], [0.026, 0.0342, 0.003], [0.056, 0.0335, 0.02], [0.092, 0.0225, 0.03], [0.112, 0.0118, 0.006]], { seg: 48 }); f.use('raw', { color: '#8f8d86' }).turn([[0.111, 0.0118], [0.118, 0.0102, 0.002], [0.129, 0.0066, 0.002], [0.133, 0]], { seg: 32 })
      f.detail(() => { f.use('paint', { color: '#b8912c', rough: 0.72, wear: 1 }).turn([[0.031, 0.0341], [0.031, 0.0345], [0.042, 0.0345], [0.042, 0.0341]], { seg: 48 }); f.use('parkerized').turn([[0.0045, 0.0337], [0.0045, 0.0353, 0.0005], [0.013, 0.0353, 0.0005], [0.013, 0.0337]], { seg: 48 }); f.stamp('bars', [0.0333, 0, 0.022], 0.03, { color: '#c4bea2' }) })
    })
  },
}

const knife: GunDesign = {
  stance: 'melee', tip: [0, 0.232, 0.006], fore: [0, 0, 0], sight: { y: 0.1, z: 0, kind: 'iron' },
  draw(f) {
    // Blade: flat spine half and a hollow ground edge, drawn as faces so that the bevel catches the light.
    const S: readonly (readonly [number, number, number, number])[] = [[0.052, -0.0135, 0.0015, 0.0148], [0.075, -0.0135, 0.0012, 0.0165], [0.12, -0.0135, 0.0005, 0.0172], [0.16, -0.0133, 0.0002, 0.0165], [0.19, -0.0095, 0.0014, 0.0142], [0.212, -0.0035, 0.0036, 0.0105], [0.226, 0.0018, 0.005, 0.0074], [0.2325, 0.0053, 0.0056, 0.0059]], T = 0.00235
    f.use('steel', { color: '#5a5b5d', rough: 0.42, wear: 0.9 })
    f.both(() => { for (let i = 0; i < S.length - 1; i++) { const [y0, a0, m0, e0] = S[i]!, [y1, a1, m1, e1] = S[i + 1]!, t0 = T * (1 - i * 0.04), t1 = T * (1 - (i + 1) * 0.06) * (i === S.length - 2 ? 0.2 : 1), n: Vec3 = [1, 0, 0], g: Vec3 = [0.99, 0, 0.142]
      f.use('steel', { color: '#4b4c4e', rough: 0.46, wear: 0.9 }).quad([t0, y0, a0], [t1, y1, a1], [t1, y1, m1], [t0, y0, m0], n, n, n, n, [1, 0, 1, 0]); f.use('raw', { color: '#a3a4a6', rough: 0.26 }).quad([t0, y0, m0], [t1, y1, m1], [0.00012, y1, e1], [0.00012, y0, e0], g, g, g, g, [0, 0, 1, 0]); f.use('steel', { color: '#4b4c4e' }).quad([0, y0, a0], [0, y1, a1], [t1, y1, a1], [t0, y0, a0], [0, 0, -1], [0, 0, -1], [0, 0, -1], [0, 0, -1], [0, 0, 1, 0]) } })
    f.detail(() => { f.use('dark', { color: '#1d1d1f', rough: 0.5 }); f.both(() => f.box([0.0006, 0.074, 0.0042], { at: [0.0022, 0.11, -0.0065], bevel: 0.0002, corner: 0.002 })); f.use('steel', { color: '#4b4c4e' }); for (let i = 0; i < 7; i++) f.box([0.0046, 0.0022, 0.0026], { at: [0, 0.062 + i * 0.0048, -0.0138], rot: [0.5, 0, 0], bevel: 0.0005 }) })
    // Guard, moulded handle with rings, steel butt.
    f.use('nitride').prism([[-0.02, 0.0465, 0.002], [0.019, 0.0465, 0.002], [0.024, 0.0435, 0.002], [0.0245, 0.049, 0.002], [0.019, 0.0535, 0.002], [-0.0185, 0.0535, 0.002]], 0.0165, { bevel: 0.002 })
    f.use('rubber', { color: '#232423' }).loft([{ at: [0, 0.0465, 0.0005], w: 0.0102, d: 0.0148, n: 2.8 }, { at: [0, 0.034, 0], w: 0.0094, d: 0.0132, n: 2.6 }, { at: [0, 0.01, 0.001], w: 0.0116, d: 0.0158, n: 2.4 }, { at: [0, -0.018, 0.001], w: 0.0112, d: 0.0152, n: 2.4 }, { at: [0, -0.042, 0], w: 0.0098, d: 0.0138, n: 2.6 }, { at: [0, -0.056, 0], w: 0.011, d: 0.0158, n: 2.8 }], { seg: 32, steps: 6 })
    f.detail(() => { for (let i = 0; i < 12; i++) { const y = 0.03 - i * 0.0068, k = 1 + 0.16 * Math.sin(((0.034 - y) / 0.08) * Math.PI); f.loft([{ at: [0, y, 0.0008], w: 0.0099 * k, d: 0.0138 * k, n: 2.5 }, { at: [0, y - 0.0032, 0.0008], w: 0.0099 * k, d: 0.0138 * k, n: 2.5 }], { seg: 30, steps: 1, cap: 0.0008 }) } })
    f.use('nitride').loft([{ at: [0, -0.056, 0], w: 0.0108, d: 0.0156, n: 2.9 }, { at: [0, -0.066, 0], w: 0.0096, d: 0.0142, n: 2.9 }], { seg: 30, steps: 2, cap: 0.0018 }); f.detail(() => { f.use('webbing', { color: '#4a4636' }).wire([[0, -0.063, -0.006], [0.004, -0.074, -0.008], [0.0095, -0.088, -0.004], [0.008, -0.103, 0.002], [0.0005, -0.108, 0.0025], [-0.0045, -0.098, -0.001], [-0.001, -0.08, -0.006], [0, -0.063, -0.0045]], 0.0019, { seg: 8 }) })
  },
}

const grenade: GunDesign = {
  stance: 'upright', tip: [0, 0.07, 0], fore: [0, 0, 0], sight: { y: 0.1, z: 0, kind: 'iron' },
  draw(f, part) {
    // Turned around Y: a segmented steel body, neck and fuse.
    const up: Vec3 = [-Math.PI / 2, 0, 0]
    f.use('painted', { color: '#4c4f39' })
    f.group({ rot: up }, () => {
      f.turn([[-0.041, 0], [-0.041, 0.016, 0.003], [-0.036, 0.0262, 0.004], [-0.027, 0.0304, 0.002], [0.024, 0.0304, 0.002], [0.034, 0.0252, 0.005], [0.0405, 0.0148, 0.003], [0.0445, 0.0142]], { seg: 44 })
      f.detail(() => { for (let r = 0; r < 5; r++) for (let i = 0; i < 12; i++) { const a = ((i + 0.5) / 12) * Math.PI * 2, z = -0.0225 + r * 0.0112; f.box([0.0026, 0.0136, 0.0092], { at: [Math.cos(a) * 0.0309, Math.sin(a) * 0.0309, z], rot: [0, 0, a], bevel: 0.0011, corner: 0.0014 }) } f.use('paint', { color: '#b8912c', rough: 0.7, wear: 1 }).turn([[0.0338, 0.0256], [0.0345, 0.0258], [0.038, 0.0202], [0.0376, 0.0198]], { seg: 44 }) })
      f.use('parkerized').turn([[0.043, 0.0128], [0.043, 0.0142, 0.0008], [0.052, 0.0142, 0.0008], [0.052, 0.0098], [0.062, 0.0098, 0.0012], [0.064, 0.0084], [0.064, 0]], { seg: 32 })
    })
    f.box([0.013, 0.01, 0.016], { at: [0, 0.0655, 0.004], bevel: 0.0014 })
    // Lever: over the fuse and down the back of the body.
    f.use('painted', { color: '#565a42' }).prism([[-0.0095, 0.0698, 0.002], [0.0135, 0.0705, 0.002], [0.024, 0.0675, 0.008], [0.0345, 0.052, 0.012], [0.0375, 0.03, 0.01], [0.0375, -0.018, 0.002], [0.0362, -0.0185, 0.001], [0.0362, 0.0295, 0.01], [0.0331, 0.0512, 0.011], [0.0232, 0.0658, 0.007], [0.0133, 0.0686, 0.002], [-0.0095, 0.068, 0.002]], 0.0125, { bevel: 0.0004 })
    f.detail(() => { f.box([0.0142, 0.03, 0.0012], { at: [0, 0.008, 0.0374], bevel: 0.0004 }); f.stamp('serial', [0.0311, 0.0282, 0.0], 0.026, { color: '#c4bea2' }) })
    part('pin', [0.0, 0.0655, 0.001], () => { f.use('steel', { color: '#a7a5a0' }).tube(-0.0125, 0.0125, 0.0011, { rot: [0, Math.PI / 2, 0], seg: 10 }); f.wire(Array.from({ length: 14 }, (_, i): Vec3 => { const a = (i / 14) * Math.PI * 2; return [0.0128 + 0.0016 * Math.sin(a), -0.0118 + Math.cos(a) * 0.0122, Math.sin(a) * 0.0122] }), 0.0011, { closed: true, seg: 8 }) })
  },
}

export const DESIGNS: Record<GunKind, GunDesign> = { pistol, smg, rifle, marksman, shotgun, sniper, lmg, launcher, knife, grenade }

// ---- Building ----------------------------------------------------------------

export interface PartMesh { name: string; at: THREE.Vector3; geometry: THREE.BufferGeometry; marks: THREE.BufferGeometry | null; positions: Float32Array }
const detailed = new Map<GunKind, PartMesh[]>()
/** The detailed gun, one entry per moving part. Made once per kind and shared. */
export function gunParts(kind: GunKind): PartMesh[] {
  let parts = detailed.get(kind)
  if (parts) return parts
  parts = []
  const f = new Forge(true), extra: { name: string; at: Vec3; draw: () => void }[] = []
  DESIGNS[kind].draw(f, (name, at, draw) => extra.push({ name, at, draw }))
  parts.push({ name: 'body', at: new THREE.Vector3(), ...f.build() })
  for (const e of extra) { e.draw(); parts.push({ name: e.name, at: new THREE.Vector3(...e.at), ...f.build() }) }
  detailed.set(kind, parts)
  return parts
}

const light = new Map<GunKind, THREE.BufferGeometry>()
let unseen: THREE.Material | null = null, worldMaterial: THREE.Material | null = null, worldMarks: THREE.Material | null = null
const close = new Map<GunKind, { gun: THREE.BufferGeometry; marks: THREE.BufferGeometry | null }>()
/** The detailed gun as one shape, for soldiers a few steps away. */
function whole(kind: GunKind) {
  let w = close.get(kind)
  if (!w) {
    const parts = gunParts(kind), join = (list: { at: THREE.Vector3; g: THREE.BufferGeometry }[]) => {
      const out = new THREE.BufferGeometry()
      for (const [name, a] of Object.entries(list[0]!.g.attributes)) {
        const all = new (a.array.constructor as Float32ArrayConstructor)(list.reduce((n, p) => n + p.g.attributes[name]!.array.length, 0)); let i = 0
        for (const p of list) { const v = p.g.attributes[name]!.array; all.set(v, i); if (name === 'position') for (let k = 0; k < v.length; k += 3) { all[i + k]! += p.at.x; all[i + k + 1]! += p.at.y; all[i + k + 2]! += p.at.z } i += v.length }
        out.setAttribute(name, new THREE.BufferAttribute(all, a.itemSize, a.normalized))
      }
      return out
    }, marks = parts.filter((p) => p.marks).map((p) => ({ at: p.at, g: p.marks! }))
    close.set(kind, (w = { gun: join(parts.map((p) => ({ at: p.at, g: p.geometry }))), marks: marks.length ? join(marks) : null }))
  }
  return w
}
/** Throws the shadow of the light model and is not seen itself. The detailed one would be drawn again for every shadow map, and nobody can tell them apart on the ground. */
function shadowOf(light: THREE.BufferGeometry) {
  const g = new THREE.BufferGeometry(), range = g.drawRange, m = new THREE.Mesh(g, (unseen ??= new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })))
  g.setAttribute('position', light.getAttribute('position')); g.setIndex(light.index); g.computeBoundingSphere(); range.count = -1
  m.name = 'shade'; m.castShadow = true; m.userData.sharedGeometry = m.userData.sharedMaterial = true
  // three.js leaves out a negative range.
  m.onBeforeShadow = () => { range.count = Infinity }; m.onAfterShadow = () => { range.count = -1 }
  return m
}
/** Swaps the light model of a weapon for the one from the player's hands and back. Phones keep the light one. The first call per gun makes everything, so nothing is built while people fight. */
export function closeUp(w: Weapon, on: boolean) {
  const kind = w.kind as GunKind, far = light.get(kind), body = w.object.children.find((c) => (c as THREE.Mesh).isMesh) as THREE.Mesh | undefined
  if (!far || !body || (body.geometry !== far && body.geometry !== close.get(kind)?.gun) || matchMedia('(pointer: coarse)').matches) return
  const near = whole(kind); let marks = w.object.getObjectByName('marks') as THREE.Mesh | undefined
  body.geometry = on ? near.gun : far
  if (near.marks && !marks) { marks = new THREE.Mesh(near.marks, (worldMarks ??= gunMaterial(gunUniforms(), { marks: true }))); marks.name = 'marks'; marks.receiveShadow = true; marks.userData.sharedGeometry = marks.userData.sharedMaterial = true; w.object.add(marks) }
  if (marks) marks.visible = on
  let shade = w.object.getObjectByName('shade'); if (on && !shade) w.object.add((shade = shadowOf(far)))
  if (shade) shade.visible = on
  body.castShadow = !on
}
/** Light model of a weapon for soldiers and pickups: body.hold(gun('rifle')). Copies share one shape and one material. fine is the model from the player's hands, for one gun close to the camera. */
export function gun(kind: GunKind, o: { fine?: boolean } = {}): Weapon {
  const d = DESIGNS[kind]
  if (!d) throw new Error(`Unknown gun "${kind}". Kinds: ${GUN_KINDS.join(', ')}`)
  let g = o.fine ? undefined : light.get(kind)
  if (!g && !o.fine) { const f = new Forge(false); d.draw(f, (_, at, draw) => f.group({ at }, draw)); g = f.build().geometry; light.set(kind, g) }
  worldMaterial ??= gunMaterial(gunUniforms())
  const object = new THREE.Group(), mark = (at: Vec3) => { const o = new THREE.Object3D(); o.position.set(...at); object.add(o); return o }
  const show = (shape: THREE.BufferGeometry, material: THREE.Material, at?: THREE.Vector3) => { const m = new THREE.Mesh(shape, material); if (at) m.position.copy(at); m.castShadow = material === worldMaterial; m.receiveShadow = true; m.userData.sharedGeometry = m.userData.sharedMaterial = true; object.add(m) }
  if (g) show(g, worldMaterial); else for (const p of gunParts(kind)) { show(p.geometry, worldMaterial, p.at); if (p.marks) show(p.marks, (worldMarks ??= gunMaterial(gunUniforms(), { marks: true })), p.at) }
  return { kind, object, tip: mark(d.tip), root: mark([0, 0, 0]), fore: new THREE.Vector3(...d.fore), stance: d.stance, clips: ['shoot'] }
}
