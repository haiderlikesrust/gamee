import * as THREE from 'three'
import { clamp, Rng, shade, smooth, TAU, toColor, type ColorLike, type Vec3 } from './math'
import type { SurfaceName } from './materials'
import type { Sculpt } from './sculpt'
import { bar, extrude, INK, kit, plan, plate, rod, slab, type Builder, type Pen } from './surfaces2'

// Out in space: a base on a moon, things that float, and worlds to look at.

const HULL = '#e3e8ef', HALF = Math.PI / 2, ROCK = '#8d8796'

/** Ball pushed in and out by a function of the direction, with soft shading. detail 6 gives about 1,000 triangles. */
function globe(detail: number, radius: (d: THREE.Vector3) => number) {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.getAttribute('position'), v = new THREE.Vector3(), sum = new Map<string, THREE.Vector3>(), keys: string[] = [], a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); keys.push(`${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)}`); v.multiplyScalar(radius(v)); p.setXYZ(i, v.x, v.y, v.z) }
  for (let i = 0; i < p.count; i += 3) { a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a); b.cross(c); for (let k = 0; k < 3; k++) { const q = sum.get(keys[i + k]!); if (q) q.add(b); else sum.set(keys[i + k]!, b.clone()) } }
  const n = new Float32Array(p.count * 3)
  keys.forEach((k, i) => { a.copy(sum.get(k)!).normalize().toArray(n, i * 3) })
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3)); g.deleteAttribute('uv')
  return g
}
/** Smooth hills and valleys over a ball, about -1 to 1. */
const waves = (rng: Rng, rough = 1) => { const w = Array.from({ length: 7 }, (_, i) => ({ d: new THREE.Vector3(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).normalize(), f: (1.6 + i * 1.1) * rough, o: rng.range(0, 6), a: 1 / (1 + i * 0.7) })); return (v: THREE.Vector3) => { let s = 0; for (const q of w) s += Math.sin(v.dot(q.d) * q.f * 2 + q.o) * q.a; return s / 2.6 } }
const dents = (rng: Rng, n: number, size: number) => { const l = Array.from({ length: n }, () => ({ d: new THREE.Vector3(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).normalize(), r: size * rng.range(0.55, 1.2) })); return (v: THREE.Vector3) => { let s = 0; for (const q of l) { const t = Math.acos(clamp(v.dot(q.d), -1, 1)) / q.r; if (t < 1) s -= (1 - t * t) * q.r * 0.34; else if (t < 1.35) s += Math.sin(((t - 1) / 0.35) * Math.PI) * q.r * 0.07 } return s } }

/** Worlds. Radius 1 at the origin, scaled by the caller. */
function world(s: Sculpt, kind: string, seed: number, c: ColorLike | undefined, surface: SurfaceName) {
  s.paint({ surface })
  const rng = new Rng(seed * 53 + 7), put = (g: THREE.BufferGeometry, color: ColorLike, o = {}) => { s.geometry(g, { color, shade: 0.12, rough: 0.9, ...o }); g.dispose() }
  if (kind === 'gas') {
    const base = c ?? rng.pick(['#e0a878', '#c98fb0', '#7fa8d6']), n = 9
    for (let i = 0; i < n; i++) { const a0 = -HALF + (i / n) * Math.PI, a1 = -HALF + ((i + 1) / n) * Math.PI, pts: [number, number][] = []; for (let k = 0; k <= 3; k++) { const a = a0 + ((a1 - a0) * k) / 3; pts.push([Math.max(0.0001, Math.cos(a)), Math.sin(a)]) } s.lathe(pts, { color: shade(base, [0.02, -0.08, 0.1, -0.03, 0.16, -0.1, 0.06, -0.05, 0.03][i]!), seg: 40, shade: 0, rough: 0.8 }) }
    s.ball([0.24, 0.13, 0.05], { at: [0.35, -0.2, 0.9], rot: [0.22, 0.37, 0], color: shade(base, -0.2), seg: 16, shade: 0 }); s.ball([0.15, 0.075, 0.05], { at: [0.355, -0.2, 0.915], rot: [0.22, 0.37, 0], color: shade(base, 0.18), seg: 14, shade: 0 })
  } else if (kind === 'ocean') {
    const h = waves(rng), sea = c ?? '#2f7fc4'
    put(globe(6, () => 1), sea, { rough: 0.35 }); put(globe(9, (v) => 0.985 + clamp(h(v), -0.4, 0.5) * 0.075), '#6fb45a'); put(globe(9, (v) => 0.955 + clamp(h(v), -0.4, 0.55) * 0.115), '#b79a6a'); for (const y of [-1, 1]) s.ball([0.42, 0.13, 0.42], { at: [0, y * 0.93, 0], color: '#f3f8ff', seg: 16, shade: 0 })
    for (let i = 0; i < 9; i++) { const a = rng.range(0, TAU), y = rng.range(-0.6, 0.6), r = Math.sqrt(1 - y * y) * 1.045; s.group({ at: [Math.sin(a) * r, y * 1.045, Math.cos(a) * r], rot: [0, a, 0] }, () => s.ball([rng.range(0.14, 0.26), 0.035, 0.02], { color: '#ffffff', seg: 8, shade: 0 })) }
  } else if (kind === 'lava') { const h = waves(rng, 1.7); put(globe(6, () => 0.985), c ?? '#ff7a22', { glow: 1.9 }); put(globe(10, (v) => 0.985 + (Math.abs(h(v)) * 1.5 - 0.22) * 0.07), '#4a3436') } else {
    const ice = kind === 'ice', d = dents(rng, ice ? 6 : 20, 0.27), h = waves(rng); put(globe(11, (v) => 1 + h(v) * 0.035 + d(v)), c ?? (ice ? '#bfe3f2' : rng.pick(['#b9aa98', '#a9a4b5', '#c08a6a'])), { rough: ice ? 0.35 : 0.95 })
  }
}
const ringed = (s: Sculpt, r: number, c: ColorLike) => s.group({ rot: [0.32, 0, 0.22] }, () => { for (const [a, b, q] of [[1.32, 1.55, 0], [1.58, 1.86, 0.12], [1.9, 2.02, -0.06], [2.08, 2.24, 0.05]] as const) for (const up of [1, -1]) s.lathe(up > 0 ? [[b * r, 0], [a * r, 0.004 * r]] : [[a * r, 0], [b * r, 0]], { color: shade(c, q), seg: 56, shade: 0, rough: 0.8 }) })

const hull = (p: Pen) => ({ color: p.main(HULL), surface: 'panel' as const, rough: 0.45 })
/** Round window with a light behind it. at is the wall, out the way it looks. */
const port = (s: Sculpt, r: number, at: Vec3, turn: number, lit: ColorLike | false) => s.group({ at, rot: [0, turn, 0] }, () => s.group({ rot: [HALF, 0, 0] }, () => { s.lathe([[r * 1.3, -0.04], [r * 1.3, 0.07], [r, 0.1]], { color: '#8b94a3', seg: 12 }); rod(s, r, r, 0.1, { color: lit || '#22364f', glow: lit ? 1.5 : 0, rough: 0.15, seg: 12 }) }))
const lampRow = (s: Sculpt, n: number, r: number, y: number, c: ColorLike) => { for (let i = 0; i < n; i++) { const a = (i / n) * TAU; s.ball(0.075, { at: [Math.sin(a) * r, y, Math.cos(a) * r], color: c, glow: 3.2, seg: 6 }) } }

kit('space', {
  // Turns slowly by itself. spin: 0 stops it.
  asteroid(p) {
    const k = p.num('size', 3), rng = new Rng((p.o.seed ?? 1) * 91), h = waves(rng, 0.8), d = dents(rng, 7, 0.5), g = globe(5, (v) => 0.5 + h(v) * 0.13 + d(v) * 0.5), sx = rng.range(0.85, 1.25), sz = rng.range(0.8, 1.1), draw = (s: Sculpt) => { s.geometry(g, { scale: [k * sx, k * 0.85, k * sz], color: p.main(ROCK), surface: 'rock', shade: 0.3 }); if (p.o.ore) for (let i = 0; i < 6; i++) { const a = i * 2.4, y = rng.range(-0.3, 0.35); s.geometry(GEM, { at: [Math.sin(a) * k * 0.42 * sx, y * k, Math.cos(a) * k * 0.42 * sz], rot: [a, i, 0], scale: k * rng.range(0.06, 0.11), color: p.palette.glow, glow: 1.4 }) } }
    if (p.o.spin && !p.o.dynamic) { p.part('rock', [0, 0, 0], draw); p.live((q) => (dt) => { q.parts.rock!.rotateY(dt * Number(q.options.spin)); q.parts.rock!.rotateX(dt * Number(q.options.spin) * 0.4) }) } else draw(p.s)
    p.hit({ kind: 'sphere', radius: k * 0.47 })
  },
  // A world to look at, middle at \`at\`. kind: rock, ocean, lava, ice, gas.
  planet(p) { p.s.group({ scale: p.num('radius', 8), rot: [0.2, 0, 0.15] }, () => world(p.s, p.pick('kind', ['rock', 'ocean', 'lava', 'ice', 'gas'] as const), p.o.seed ?? 1, p.o.color, p.o.far ? 'far' : 'plain')); if (p.o.ring) ringed(p.s, p.num('radius', 8), p.trim('#d9c3a0')); if (p.num('radius', 8) < 60) p.hit({ kind: 'sphere', radius: p.num('radius', 8) }) },
  giant(p) { const r = p.num('radius', 14); p.s.group({ scale: r, rot: [0.32, 0, 0.22] }, () => world(p.s, 'gas', p.o.seed ?? 1, p.o.color, p.o.far ? 'far' : 'plain')); ringed(p.s, r, p.trim('#d9c3a0')); if (r < 60) p.hit({ kind: 'sphere', radius: r }) },
  // Living quarters. kind: tube (door at both ends of Z), dome, tower.
  module(p) {
    const { s, flat } = p, kind = p.pick('kind', ['tube', 'dome', 'tower'] as const), look = hull(p), t = p.trim(p.palette.main), lit = p.glow
    if (kind === 'tube') {
      const L = p.num('length', 8), r = 1.9, y = 2.15
      s.group({ at: [0, y, 0], rot: [HALF, 0, 0] }, () => { s.lathe([[r * 0.6, -L / 2], [r * 0.92, -L / 2 + 0.25], [r, -L / 2 + 0.6], [r, L / 2 - 0.6], [r * 0.92, L / 2 - 0.25], [r * 0.6, L / 2]], { ...look, seg: 20 }); for (const z of [-0.36, 0, 0.36]) s.lathe([[r * 1.01, z * L - 0.14], [r * 1.06, z * L - 0.1], [r * 1.06, z * L + 0.1], [r * 1.01, z * L + 0.14]], { color: t, seg: 20 }) })
      for (const e of [-1, 1]) { s.group({ at: [0, y - 0.35, e * L / 2], rot: [0, e > 0 ? 0 : Math.PI, 0] }, () => { extrude(s, oct(1.12, 1.3), 0.5, { color: '#8b94a3', bevel: 0.08 }); extrude(flat, oct(0.9, 1.08), 0.06, { at: [0, y - 0.35, e * (L / 2 + 0.28)], rot: [0, e > 0 ? 0 : Math.PI, 0], color: '#3b4658', bevel: 0.02 }) }); s.mirror((k) => { s.box([0.3, 1.1, 0.5], { at: [k * 1.25, 0.5, e * L * 0.32], color: '#6d7686', round: 0.08 }); s.box([0.7, 0.16, 0.9], { at: [k * 1.3, 0.08, e * L * 0.32], color: '#5a6271', round: 0.06 }) }) }
      for (const k of [-1, 1]) for (let i = 0; i < 3; i++) port(flat, 0.38, [k * (r - 0.02), y + 0.2, (i - 1) * L * 0.18], k * HALF, i !== 1 && lit); s.box([1.2, 0.35, 1.8], { at: [0, y + r + 0.05, L * 0.15], color: '#b8c0cc', round: 0.1 }); rod(s, 0.03, 0.02, 1.6, { at: [0.3, y + r + 0.9, -L * 0.2], color: '#6d7686', seg: 5 }); flat.ball(0.08, { at: [0.3, y + r + 1.7, -L * 0.2], color: INK.red, glow: 3, seg: 6 }); p.solid(r * 1.9, y + r, L)
    } else if (kind === 'dome') {
      const r = p.num('radius', 4)
      s.lathe([[r * 1.06, 0], [r * 1.08, 0.5], [r, 0.7]], { color: '#8b94a3', seg: 24 }); s.lathe([[r, 0.65], [r * 0.985, r * 0.3], [r * 0.86, r * 0.58], [r * 0.6, r * 0.83], [r * 0.25, r * 0.97], [0, r]], { ...look, seg: 24 }); for (let i = 0; i < 6; i++) s.group({ rot: [0, (i / 6) * TAU + 0.52, 0] }, () => s.tube([[0, 0.5, r * 1.02], [0, r * 0.45, r * 0.92], [0, r * 0.82, r * 0.63], [0, r * 1.01, 0]], 0.1, { color: t, seg: 5, steps: 7 })); rod(s, 0.6, 0.45, 0.4, { at: [0, r + 0.1, 0], color: '#6d7686', seg: 12 }); flat.ball(0.16, { at: [0, r + 0.4, 0], color: lit, glow: 3, seg: 8 })
      for (let i = 1; i < 6; i++) port(flat, 0.5, [Math.sin(i * TAU / 6) * r * 0.955, r * 0.38, Math.cos(i * TAU / 6) * r * 0.955], i * TAU / 6, i % 2 ? lit : false); s.group({ at: [0, 1.3, r * 0.96] }, () => extrude(s, oct(1.12, 1.3), 1, { color: '#8b94a3', bevel: 0.08 })); extrude(flat, oct(0.88, 1.06), 0.08, { at: [0, 1.3, r * 0.96 + 0.5], color: '#3b4658', bevel: 0.02 }); bar(flat, 1.5, 0.08, 0.1, { at: [0, 2.72, r * 0.96 + 0.5], color: lit, glow: 2 }); p.hit({ kind: 'cylinder', radius: r * 1.04, height: r * 0.6 }, { kind: 'cylinder', radius: r * 0.7, height: r })
    } else {
      s.lathe([[1.9, 0], [1.9, 0.4], [1.1, 0.8], [0.95, 5.4], [1.7, 6.2]], { ...look, seg: 14 }); s.lathe([[1.75, 6.2], [2.5, 6.9]], { color: '#6d7686', seg: 14 }); flat.lathe([[2.5, 6.9], [2.8, 8]], { color: lit, glow: 0.9, rough: 0.15, seg: 14 }); s.lathe([[2.95, 7.95], [2.9, 8.2], [1.2, 8.7], [0, 8.75]], { color: t, seg: 14 }); for (let i = 0; i < 7; i++) { const a = (i / 7) * TAU; bar(flat, 0.12, 1.15, 0.12, { at: [Math.sin(a) * 2.68, 7.45, Math.cos(a) * 2.68], rot: [0.26 * Math.cos(a), 0, -0.26 * Math.sin(a)], color: '#6d7686' }) } rod(s, 0.05, 0.03, 2.2, { at: [0, 9.8, 0], color: '#6d7686' }); flat.ball(0.13, { at: [0, 10.95, 0], color: INK.red, glow: 3.4, seg: 6 }); plate(flat, 1.1, 1.9, 0.2, { at: [0, 1.4, 1.02], color: '#3b4658' }); p.hit({ kind: 'cylinder', radius: 1.5, height: 6.2 }, { kind: 'cylinder', radius: 2.7, height: 2.5, at: [0, 6.2, 0] })
    }
  },
  // Round pad with lights that run around it.
  pad(p) {
    const { s, flat } = p, r = p.num('radius', 5), c = p.main('#6b7382'), y = 0.4
    s.lathe([[r * 1.08, 0], [r, y], [0, y]], { color: c, surface: 'panel', seg: 24, shade: 0 }); for (const [a, b, col] of [[0.86, 0.94, INK.white], [0.42, 0.5, p.trim(p.palette.main)]] as const) flat.lathe([[r * b, y + 0.012], [r * a, y + 0.012]], { color: col, seg: 28, shade: 0 }); for (let i = 0; i < 4; i++) flat.group({ rot: [0, i * HALF, 0] }, () => extrude(flat, [[-0.4, 0], [0, -0.45], [0.4, 0], [0.4, 0.3], [0, -0.15], [-0.4, 0.3]].map(([x, z]) => [x! * r * 0.22, z! * r * 0.22] as [number, number]), 0.02, { at: [0, y + 0.01, r * 0.67], rot: [-HALF, 0, 0], color: INK.gold, bevel: 0 })); lampRow(flat, 12, r * 1.02, y + 0.05, p.glow)
    for (let i = 0; i < 3; i++) s.group({ rot: [0, i * TAU / 3 + 0.5, 0] }, () => { bar(s, 0.18, 1.5, 0.18, { at: [0, 0.75, r * 1.2], color: '#6d7686' }); s.box([0.5, 0.3, 0.4], { at: [0, 1.6, r * 1.18], rot: [0.5, 0, 0], color: '#8b94a3', round: 0.06 }); flat.box([0.4, 0.2, 0.06], { at: [Math.sin(0) * r, 1.5, r * 1.18 - 0.2], rot: [0.5, 0, 0], color: p.glow, glow: 2.4, round: 0.02 }) })
    p.hit({ kind: 'cylinder', radius: r * 1.02, height: y })
  },
  antenna(p) {
    const { s } = p, h = p.num('height', 3.4), r = p.num('radius', 1.9)
    s.lathe([[0.9, 0], [0.85, 0.35], [0.4, 0.5], [0.24, h * 0.5], [0.3, h]], { color: p.main('#aeb6c2'), surface: 'panel', seg: 10 }); for (let i = 0; i < 3; i++) s.group({ rot: [0, i * TAU / 3, 0] }, () => s.tube([[0, 0.05, 1.25], [0, h * 0.6, 0.2]], 0.06, { color: '#6d7686', seg: 5, steps: 2 }))
    p.part('dish', [0, h, 0], (q) => { q.box([0.8, 0.5, 0.6], { color: '#6d7686', round: 0.1 }); q.group({ at: [0, 0.35, 0.2], rot: [HALF - 0.6, 0, 0] }, () => { q.lathe([[0.12, 0], [r * 0.45, 0.16], [r * 0.8, 0.52], [r, 0.92], [r * 0.97, 0.95], [r * 0.76, 0.6], [r * 0.42, 0.26], [0, 0.14]], { color: HULL, seg: 20 }); for (let i = 0; i < 3; i++) q.group({ rot: [0, i * TAU / 3, 0] }, () => q.tube([[0, 0.6, r * 0.72], [0, 1.5, 0]], 0.035, { color: '#6d7686', seg: 4, steps: 2 })); rod(q, 0.13, 0.1, 0.34, { at: [0, 1.55, 0], color: p.trim(p.palette.main), seg: 8 }); q.ball(0.09, { at: [0, 1.75, 0], color: INK.red, glow: 3.4, seg: 6 }) }) })
    p.live((q) => (_dt, _c, t) => { q.parts.dish!.rotation.y = Math.sin(t * 0.25 + q.position.x) * 1.4 }); p.hit({ kind: 'cylinder', radius: 0.8, height: h })
  },
  solar(p) {
    const { s, flat } = p, w = p.num('width', 5), n = Math.max(1, Math.round(w / 1.7)), d = 2.3
    rod(s, 0.16, 0.11, 1.7, { at: [0, 0.85, 0], color: '#6d7686' }); s.box([0.9, 0.16, 0.9], { at: [0, 0.08, 0], color: '#5a6271', round: 0.05 })
    s.group({ at: [0, 1.85, 0], rot: [0.5, 0, 0] }, () => { bar(s, w, 0.1, 0.12, { color: '#8b94a3' }); for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * (w / n); s.box([w / n - 0.1, 0.1, d], { at: [x, 0.09, 0], color: '#cfd6e0', round: 0.03 }) } }); flat.group({ at: [0, 1.85, 0], rot: [0.5, 0, 0] }, () => { for (let i = 0; i < n; i++) for (let j = 0; j < 4; j++) for (const k of [-1, 1]) plate(flat, w / n / 2 - 0.12, d / 4 - 0.06, 0.02, { at: [(i - (n - 1) / 2) * (w / n) + (k * w) / n / 4.2, 0.145, (j - 1.5) * (d / 4 - 0.01)], rot: [-HALF, 0, 0], color: shade('#24489c', ((i + j) % 3) * 0.05), rough: 0.12, metal: 0.3 }) })
    p.hit({ size: [w, 0.5, d * 0.9], at: [0, 1.6, 0] }, { kind: 'cylinder', radius: 0.35, height: 1.7 })
  },
  crate(p) {
    const { s, flat } = p, k = p.num('size', 1.3), c = p.main('#aeb6c2'), t = p.trim(p.palette.glow)
    s.box([k * 0.94, k * 0.94, k * 0.94], { at: [0, k / 2, 0], color: shade(c, -0.12), surface: 'panel', round: k * 0.05 }); for (const x of [-1, 1]) for (const z of [-1, 1]) s.box([k * 0.2, k, k * 0.2], { at: [x * k * 0.41, k / 2, z * k * 0.41], color: c, round: k * 0.045 }); for (let i = 0; i < 4; i++) flat.group({ rot: [0, i * HALF, 0] }, () => { plate(flat, k * 0.44, k * 0.1, 0.02, { at: [0, k * 0.66, k * 0.47], color: t, glow: 2.2, bevel: 0.01 }); plate(flat, k * 0.44, k * 0.28, 0.03, { at: [0, k * 0.36, k * 0.47], color: shade(c, 0.1) }) }); plate(flat, k * 0.5, k * 0.5, 0.03, { at: [0, k * 0.97, 0], rot: [-HALF, 0, 0], color: shade(c, 0.1) }); p.solid(k, k, k)
  },
  // Desk with a screen: console.show('HULL', 80) writes on it.
  console(p) {
    const { s, flat } = p, c = p.main(HULL), t = p.trim(p.palette.main)
    s.group({ rot: [0, -HALF, 0] }, () => extrude(s, [[-0.45, 0], [0.28, 0], [0.42, 0.78], [0.1, 1], [-0.12, 1.62], [-0.45, 1.62]], 1.7, { color: c, bevel: 0.05 })); s.mirror((k) => s.group({ at: [k * 0.88, 0, 0], rot: [0, -HALF, 0] }, () => extrude(s, [[-0.5, 0], [0.33, 0], [0.48, 0.82], [0.14, 1.06], [-0.08, 1.68], [-0.5, 1.68]], 0.12, { color: t, bevel: 0.03 })))
    const cols = ['#ff5a4a', '#ffc53a', '#5fe07a', '#5fd0ff']; for (let i = 0; i < 8; i++) flat.group({ at: [(i - 3.5) * 0.18, 0.905, 0.27], rot: [0.6, 0, 0] }, () => { bar(flat, 0.12, 0.05, 0.1, { color: cols[i % 4]!, glow: i % 3 ? 1.4 : 0.3 }); if (i % 2) bar(flat, 0.03, 0.03, 0.03, { at: [0, 0.03, -0.13], color: INK.white }) })
    p.screen([0, 1.31, 0.05], 1.4, 0.5, { rot: [-0.34, 0, 0], color: '#14324a' }).solid(1.85, 1.65, 0.95)
  },
  // Two halves that slide into the frame. Give auto: 3 to let people through.
  airlock(p) {
    const { s, flat } = p, w = p.num('width', 2.2), h = p.num('height', 2.8), c = p.main(HULL), t = p.trim(p.palette.main), a = 0.45
    const inner: [number, number][] = [[-w / 2, 0], [w / 2, 0], [w / 2, h - a], [w / 2 - a, h], [-w / 2 + a, h], [-w / 2, h - a]], o = 0.55, outer: [number, number][] = [[-w / 2 - o, 0], [-w / 2, 0], [-w / 2, h - a], [-w / 2 + a, h], [w / 2 - a, h], [w / 2, h - a], [w / 2, 0], [w / 2 + o, 0], [w / 2 + o, h - 0.1], [w / 2 - a + 0.3, h + o], [-w / 2 + a - 0.3, h + o], [-w / 2 - o, h - 0.1]]
    extrude(s, outer.reverse(), 0.7, { color: c, bevel: 0.07 }); for (const e of [-1, 1]) { s.mirror((k) => { s.box([0.18, 1.5, 0.08], { at: [k * (w / 2 + 0.28), 1.3, e * 0.37], color: t, round: 0.03 }) }); bar(flat, w * 0.5, 0.12, 0.05, { at: [0, h + 0.27, e * 0.37], color: p.glow, glow: 2.6 }) } bar(flat, w, 0.05, 0.7, { at: [0, 0.02, 0], color: '#6d7686' })
    const half = (k: 1 | -1) => (q: Sculpt) => { const cutX = (x: number) => (k > 0 ? Math.max(0, x) : Math.min(0, x)), pts = inner.map(([x, y]) => [cutX(x), y] as [number, number]).filter((v, i, l) => i === 0 || v[0] !== l[i - 1]![0] || v[1] !== l[i - 1]![1]); extrude(q, pts, 0.2, { color: '#97a1b0', surface: 'panel', bevel: 0.03 }); for (const e of [-1, 1]) { bar(q, 0.1, h * 0.62, 0.05, { at: [k * 0.12, h * 0.45, e * 0.1], color: INK.gold }); plate(q, w * 0.26, 0.5, 0.05, { at: [k * w * 0.27, h * 0.58, e * 0.09], rot: [0, e > 0 ? 0 : Math.PI, 0], color: '#22364f', rough: 0.15 }) } }
    const hit = (k: number) => [{ size: [w / 2, h, 0.24] as Vec3, at: [(k * w) / 4, 0, 0] as Vec3 }]
    p.part('left', [0, 0, 0], half(-1), hit(-1)).part('right', [0, 0, 0], half(1), hit(1)); p.swing(0.45, (k, q) => { q.parts.left!.position.x = -k * (w / 2 - 0.05); q.parts.right!.position.x = k * (w / 2 - 0.05); q.parts.left!.scale.x = q.parts.right!.scale.x = 1 - k * 0.45 })
    p.solid(o, h + 0.4, 0.7, [w / 2 + o / 2, 0, 0]).solid(o, h + 0.4, 0.7, [-w / 2 - o / 2, 0, 0]).solid(w, o, 0.7, [0, h, 0])
  },
  crater(p) {
    const { s, rng } = p, r = p.num('radius', 2.6), c = p.main(p.palette.ground), h = r * 0.16
    s.lathe([[r * 1.55, -0.02], [r * 1.25, h * 0.35], [r * 1.05, h], [r * 0.92, h * 0.95], [r * 0.72, h * 0.3], [r * 0.4, 0.03], [0, 0.02]], { color: c, surface: 'rock', seg: 22, shade: 0 }); rod(p.flat, r * 0.62, r * 0.62, 0.02, { at: [0, 0.07, 0], color: shade(c, -0.18), surface: 'rock', seg: 18 }); for (let i = 0; i < 6; i++) { const a = rng.range(0, TAU), q = rng.range(1.2, 1.6) * r; s.rock(rng.range(0.15, 0.45), { at: [Math.sin(a) * q, 0.06, Math.cos(a) * q], seed: i + 1, color: shade(c, -0.1), detail: 1 }) }
    for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU, len = r * 0.42; p.hit({ kind: 'ramp', size: [r * 0.78, h * 0.95, len], at: [Math.sin(a) * r * 1.24, 0, Math.cos(a) * r * 1.24], turn: a + Math.PI }) }
  },
  crystals(p) {
    const { s, rng } = p, k = p.num('size', 2.2), c = p.main(p.palette.glow)
    for (let i = 0; i < 9; i++) { const a = i * 2.4, q = i ? rng.range(0.16, 0.42) * k : 0, h = k * (i ? rng.range(0.35, 0.8) : 1.15), w = h * 0.15; s.group({ at: [Math.sin(a) * q, -0.05, Math.cos(a) * q], rot: [Math.cos(a) * q / k * 1.3, 0, -Math.sin(a) * q / k * 1.3] }, () => s.lathe([[w * 0.8, 0], [w, h * 0.7], [0, h]], { color: shade(c, ((i % 3) - 1) * 0.1), glow: 0.5, rough: 0.12, seg: 6, shade: 0.35 })) } for (let i = 0; i < 5; i++) s.rock(k * 0.24, { at: [Math.sin(i * 1.3) * k * 0.42, 0.05, Math.cos(i * 1.3) * k * 0.42], seed: i + 2, color: ROCK, detail: 1 }); p.lamp([0, k * 0.8, 0], 14, 12, c).hit({ kind: 'cylinder', radius: k * 0.36, height: k })
  },
  tank(p) {
    const { s, flat } = p, r = p.num('radius', 1), h = p.num('height', 3), c = p.main(HULL)
    s.lathe([[0, 0.35], [r * 0.7, 0.42], [r, 0.8], [r, h - 0.45], [r * 0.7, h - 0.07], [0, h]], { color: c, surface: 'panel', seg: 16 }); flat.lathe([[r * 1.01, h * 0.42], [r * 1.02, h * 0.62]], { color: p.trim(p.palette.main), seg: 16 }); for (let i = 0; i < 4; i++) { const a = i * HALF + 0.78; bar(s, 0.14, 0.95, 0.14, { at: [Math.sin(a) * r * 0.86, 0.47, Math.cos(a) * r * 0.86], color: '#6d7686' }) } s.tube([[r * 0.9, 0.9, 0.2], [r * 1.35, 0.9, 0.2], [r * 1.35, 0.1, 0.2]], 0.08, { color: '#6d7686', seg: 6, steps: 5 }); p.hit({ kind: 'cylinder', radius: r, height: h })
  },
  beacon(p) { const { s, flat } = p, h = p.num('height', 2.2); s.lathe([[0.32, 0], [0.28, 0.16], [0.08, 0.3], [0.06, h - 0.3]], { color: p.main('#6d7686'), seg: 8 }); s.lathe([[0.16, h - 0.3], [0.18, h - 0.22]], { color: INK.iron, seg: 8 }); flat.lathe([[0.13, h - 0.22], [0.14, h], [0, h + 0.1]], { color: p.trim(p.palette.glow), glow: 3, seg: 8 }); p.lamp([0, h, 0], 10, 10).hit({ kind: 'cylinder', radius: 0.2, height: h }) },
  satellite(p) {
    const { s, flat } = p, c = p.main(HULL), k = p.num('size', 1), blue = '#24489c'
    s.group({ scale: k }, () => { s.box([1, 1, 1.5], { color: c, surface: 'panel', round: 0.08 }); s.box([1.06, 0.3, 1.56], { color: INK.gold, round: 0.06 }); s.mirror((q) => { bar(s, 1.1, 0.08, 0.08, { at: [q * 1, 0, 0], color: '#6d7686' }); for (const i of [0, 1]) s.box([1.4, 0.06, 1.2], { at: [q * (2.1 + i * 1.5), 0, 0], color: blue, rough: 0.15, metal: 0.3, round: 0.02 }) }); s.group({ at: [0, 0.5, 0.2] }, () => s.lathe([[0.05, 0], [0.4, 0.2], [0.6, 0.5], [0.36, 0.24], [0, 0.12]], { color: c, seg: 14 })); s.ball(0.07, { at: [0, 1, 0.2], color: INK.red, glow: 3, seg: 6 }) }); flat.group({ scale: k }, () => { for (const q of [-1, 1]) for (const i of [0, 1]) for (const e of [-1, 0, 1]) bar(flat, 0.03, 0.075, 1.2, { at: [q * (2.1 + i * 1.5) + e * 0.36, 0, 0], color: '#cfd6e0' }) }); p.hit({ size: [5.4 * k, k, 1.5 * k], at: [0, -k / 2, 0] })
  },
  // Hoop to fly through. onTouch(who) tells who did.
  ring(p) {
    const { s, flat } = p, r = p.num('radius', 4), c = p.main(HULL), t = p.trim(p.palette.glow), n = 12
    for (let i = 0; i < n; i++) { const a = (i / n) * TAU; s.box([0.7, (TAU * r) / n - 0.12, 0.8], { at: [Math.cos(a) * (r + 0.3), Math.sin(a) * (r + 0.3), 0], rot: [0, 0, a], color: i % 2 ? c : p.palette.main, round: 0.12 }) } flat.group({ rot: [HALF, 0, 0] }, () => flat.torus(r - 0.06, 0.07, { color: t, glow: 3.2, seg: 36 })); p.zone([r * 1.5, r * 1.5, 1.2], [0, -r * 0.75, 0]).live((q) => { q.react = () => {} })
  },
  rocket(p) {
    const { s, flat } = p, h = p.num('height', 9), r = h * 0.13, c = p.main(INK.white), t = p.trim(p.palette.main)
    s.lathe([[r * 0.62, h * 0.12], [r * 0.95, h * 0.24], [r, h * 0.45], [r * 0.82, h * 0.7]], { color: c, surface: 'panel', seg: 18 }); s.lathe([[r * 0.82, h * 0.7], [r * 0.52, h * 0.87], [r * 0.14, h * 0.985], [0, h]], { color: t, seg: 18 }); s.lathe([[r * 0.35, h * 0.12], [r * 0.62, h * 0.035], [r * 0.5, h * 0.035], [r * 0.3, h * 0.11]], { color: '#5a6271', seg: 14 }); flat.lathe([[r * 1.01, h * 0.34], [r * 1.02, h * 0.39]], { color: t, seg: 18 })
    for (let i = 0; i < 3; i++) s.group({ rot: [0, i * TAU / 3 - HALF, 0] }, () => extrude(s, [[r * 0.8, h * 0.12], [r * 1.9, 0], [r * 2.1, 0], [r * 2, h * 0.1], [r * 1.3, h * 0.27], [r * 0.9, h * 0.32]], 0.2, { color: t, bevel: 0.06 })); port(flat, r * 0.34, [0, h * 0.58, r * 0.88], 0, p.glow); p.hit({ kind: 'cylinder', radius: r * 1.1, height: h * 0.9 })
  },
})
const GEM = new THREE.OctahedronGeometry(1, 0)
/** Upright outline with cut corners: hatches. */
const oct = (w: number, h: number, a = 0.35): [number, number][] => [[-w, -h + a], [-w + a, -h], [w - a, -h], [w, -h + a], [w, h - a], [w - a, h], [-w + a, h], [-w, h - a]]

// ---- Places -----------------------------------------------------------------

plan('space', (b) => {
  const { rng, world } = b, S = b.size / 100
  // Worlds in the sky. They stand still, far outside.
  const sky = (name: string, x: number, y: number, z: number, o: object) => b.prop(name, x, z, 0, { collide: false, far: true, ...o }, y)
  world.sky?.set({ clouds: 0, fog: 0.004 })
  if (b.options.kind === 'belt') { belt(b, S, sky); return }
  const holes = Array.from({ length: 9 }, (_, i) => { const a = i * 2.4 + rng.next(), q = b.size * rng.range(0.4, 0.72); return [Math.sin(a) * q, Math.cos(a) * q, rng.range(5, 11) * S] as const }), rock = (b.options.color as ColorLike | undefined) ?? '#9a93a6'
  b.land({ surface: 'rock', color: rock, size: b.size * 1.9, detail: 110, height: (x, z) => { const q = Math.hypot(x, z) / (b.size / 2), out = smooth((q - 0.62) / 0.5); let y = out * (Math.sin(x * 0.09) * Math.cos(z * 0.08) * 1.6 + Math.sin(x * 0.23 + 1) * Math.sin(z * 0.2) * 0.5) + smooth((q - 1.05) / 0.8) * 9; for (const [hx, hz, r] of holes) { const t = Math.hypot(x - hx, z - hz) / r; if (t < 1) y -= (1 - t * t) * r * 0.3; else if (t < 1.5) y += Math.sin(((t - 1) / 0.5) * Math.PI) * r * 0.07 } return y }, paint: (x, z, _y, slope) => { for (const [hx, hz, r] of holes) if (Math.hypot(x - hx, z - hz) < r * 0.75) return shade(rock, -0.1); return slope > 0.12 ? shade(rock, -0.05) : null } })
  // The base: a hall in the middle, wings around it, the pad in front.
  const put = (list: string, name: string, x: number, z: number, turn = 0, o = {}, r = 2) => { const q = b.keepProp(list, `space/${name}`, x * S, z * S, turn, o); b.reserve(x * S - r, z * S - r, x * S + r, z * S + r); return q }
  put('modules', 'module', 0, 14, Math.PI, { kind: 'dome', radius: 5 }, 6.5); b.spot('doors', 'hall', 0, 14 * S - 6.6, Math.PI)
  for (const k of [-1, 1]) { put('modules', 'module', k * 13, 15, HALF, { length: 9 }, 5); b.spot('doors', 'wing', k * 13 * S + k * 5.6, 15 * S, k * HALF); put('modules', 'module', k * 24, 6, k * 0.5, { kind: 'dome', radius: 3.4 }, 4.4); b.spot('doors', 'dome', k * 24 * S + Math.sin(k * 0.5) * 4.6, 6 * S + Math.cos(k * 0.5) * 4.6, k * 0.5) }
  put('modules', 'module', 9, 26, 0, { kind: 'tower' }, 2.6); put('modules', 'module', -8, 27, 0.1, { length: 7 }, 4)
  for (const [i, [x, z]] of ([[0, -16], [-22, -24]] as const).entries()) { put('pads', 'pad', x, z, 0.3, { radius: i ? 4.4 : 5.6 }, 7.5); b.spot('pads', i ? 'rocket' : 'pad', x * S + (i ? 3 : 0), z * S, 0, 0.4) } put('ships', 'rocket', -22, -24, 0.4, {}, 0)
  for (let i = 0; i < 6; i++) put('solar', 'solar', 26 + (i % 2) * 7.5, -10 - Math.floor(i / 2) * 5.5, 0, {}, 2.8)
  put('machines', 'antenna', -31, 20, 0, {}, 2); put('machines', 'antenna', 20, 30, 0, { height: 4.4, radius: 2.3 }, 2); for (const [x, z] of [[-14, 5], [-17, 5], [-15.5, 7.6]] as const) put('machines', 'tank', x, z, x, {}, 1.4); put('machines', 'console', 5, -5.5, Math.PI, {}, 1.2)
  for (const [x, z, t] of [[7, 2, 0.2], [8.6, 2.6, 0.9], [7.7, 4.2, 0.1], [-6, 4, 0.5], [12, -20, 0.4], [13.6, -19, 1.1], [-12, -20, 0.2]] as const) put('crates', 'crate', x, z, t, { size: x > 8 && x < 9 ? 1.6 : 1.3 }, 1.1)
  for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU, q = b.size * 0.4; b.prop('space/beacon', Math.sin(a) * q, Math.cos(a) * q, 0, {}, b.y(Math.sin(a) * q, Math.cos(a) * q)); if (i % 2 === 0) b.spot('spawns', 'edge', Math.sin(a) * q * 0.9, Math.cos(a) * q * 0.9, a + Math.PI, b.y(Math.sin(a) * q * 0.9, Math.cos(a) * q * 0.9)) }
  for (let i = 0; i < 5; i++) { const a = i * 1.26 + 0.6, q = b.size * rng.range(0.32, 0.44), x = Math.sin(a) * q, z = Math.cos(a) * q; if (!b.site.free(x + b.o[0], z + b.o[2], 2)) continue; const y = b.y(x, z); b.keepProp('crystals', 'space/crystals', x, z, a, { size: rng.range(1.8, 2.8) }, y); b.spot('crystals', 'crystals', x, z, a, y); b.reserve(x - 1.5, z - 1.5, x + 1.5, z + 1.5) }
  for (const [n, x, z] of [['yard', 0, 1], ['yard', -10, -8], ['yard', 14, -6], ['back', 0, 34], ['pad', 8, -28]] as const) b.spot('spawns', n, x * S, z * S, 0)
  b.site.roads.push({ from: b.at(0, -16 * S), to: b.at(0, 7 * S), width: 5 }, { from: b.at(-24 * S, 0), to: b.at(24 * S, 0), width: 5 }); b.spawn(0, -5 * S, 0); b.reserve(-2.5, -11 * S, 2.5, 7 * S)
  b.scatter('rock', 60, b.size * 0.62, { gap: 3, color: shade(rock, -0.05), scale: [0.4, 1.5], variants: 2 }); b.scatter('pebbles', 60, b.size * 0.5, { gap: 1, color: shade(rock, -0.08) })
  world.horizon({ kind: 'mountains', distance: b.size * 0.95 + 60, height: 26, color: shade(rock, -0.08) }); sky('space/giant', -150, 95, 210, { radius: 38 }); sky('space/planet', 190, 120, 120, { radius: 13, kind: 'ocean' }); for (let i = 0; i < 7; i++) sky('space/asteroid', rng.range(-60, 60), rng.range(26, 46), rng.range(20, 90), { size: rng.range(3, 8), seed: i % 3 + 1 })
})

/** Open space for flying: rocks to dodge, hoops, a station. The middle is at height 0. */
function belt(b: Builder, S: number, sky: (name: string, x: number, y: number, z: number, o: object) => unknown) {
  const night = toColor(b.world.theme.sky).lerp(new THREE.Color('#05070f'), 0.55)
  // No ground out here, so the lower half of the sky is as dark as the upper one.
  b.world.sky?.set({ clouds: 0, fog: 0.0022, horizon: shade(night, 0.05), ground: night })
  const { rng } = b, half = b.size * 1.5, near = (x: number, z: number, r: number) => Math.hypot(x, z) < r, H = b.size * 0.35
  const n = Math.round(b.num('rocks', 90))
  for (let i = 0; i < n; i++) { const x = rng.range(-half, half), z = rng.range(-half, half), y = rng.range(-H, H), k = rng.next() ** 2 * 14 + 2.5; if (near(x, z, 16 + k)) continue; b.prop('space/asteroid', x, z, rng.range(0, TAU), { size: Math.round(k * 2) / 2 > 6 ? 9 : 3.5, seed: (i % 4) + 1, scale: k > 6 ? k / 9 : k / 3.5 }, y); if (i % 6 === 0) b.spot('rocks', 'rock', x, z, 0, y, [k, k]) }
  const L = Math.max(5, Math.round(b.num('rings', 8))), ring: [number, number, number][] = Array.from({ length: L }, (_, i) => { const a = (i / L) * TAU, q = b.size * (0.95 + 0.2 * Math.sin(a * 3)); return [Math.sin(a) * q, Math.sin(a * 2 + 1) * H * 0.45, Math.cos(a) * q] })
  ring.forEach(([x, y, z], i) => { const [nx, ny, nz] = ring[(i + 1) % L]!, a = Math.atan2(nx - x, nz - z); b.keepProp('rings', 'space/ring', x, z, a, { radius: 6 * Math.max(0.8, S) }, y); b.spot('rings', `ring ${i}`, x, z, a, y); b.site.roads.push({ from: b.at(x, z, y), to: b.at(nx, nz, ny), width: 12 }) })
  // The station: a hub with a wheel around it.
  const c = HULL, st = b.world.piece('station', (s) => { s.group({ rot: [HALF, 0, 0] }, () => { s.lathe([[1.4, -11], [2.6, -9.5], [2.6, -4], [3.6, -3], [3.6, 3], [2.6, 4], [2.6, 9], [1, 11]], { color: c, surface: 'panel', seg: 18 }); s.torus(12, 1.5, { color: c, surface: 'panel', seg: 36 }); s.torus(12, 1.56, { color: b.p.main, seg: 36, arc: 0.12 }); for (let i = 0; i < 4; i++) s.group({ rot: [0, i * HALF, 0] }, () => { s.group({ at: [0, 0, 7], rot: [HALF, 0, 0] }, () => rod(s, 0.7, 0.7, 9, { color: '#aeb6c2', seg: 10 })) }) }); for (const k of [-1, 1]) for (const e of [-1, 1]) { bar(s, 0.3, 0.3, 0.3, { at: [k * 3, 0, e * 8], color: '#6d7686' }); bar(s, 9, 0.12, 2.6, { at: [k * 7.2, 0, e * 8], color: '#24489c', rough: 0.15, metal: 0.3 }) } for (let i = 0; i < 24; i++) { const a = (i / 24) * TAU; s.ball(0.32, { at: [Math.cos(a) * 12, Math.sin(a) * 12, i % 2 ? 1.45 : -1.45], color: b.p.glow, glow: 2.4, seg: 6 }) } }, [{ size: [7, 7, 22], at: [0, -3.5, 0] }, { size: [27, 27, 3], at: [0, -13.5, 0], seeThrough: true }], { at: b.at(-34 * S, 46 * S, 6), turn: 0.6 })
  void st; b.spot('station', 'station', -34 * S, 46 * S, 0.6, 6); for (let i = 0; i < 4; i++) b.prop('space/satellite', rng.range(-60, 60) * S, rng.range(-60, 60) * S, rng.range(0, 6), {}, rng.range(-12, 12))
  for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU, q = b.size * (0.5 + (i % 3) * 0.3); b.spot('spawns', 'deep', Math.sin(a) * q, Math.cos(a) * q, a + Math.PI, rng.range(-H, H) * 0.6) }
  b.site.area = [b.o[0] - half, b.o[2] - half, b.o[0] + half, b.o[2] + half]; b.spawn(0, 0, 0, 0)
  sky('space/giant', -260, 60, 420, { radius: 90 }); sky('space/planet', 330, 40, 180, { radius: 34, kind: 'ocean' }); sky('space/planet', 160, -90, -360, { radius: 26, kind: 'lava' })
}
