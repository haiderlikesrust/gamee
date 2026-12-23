import { shade, TAU, type ColorLike, type Rng, type Vec3 } from './math'
import type { Sculpt } from './sculpt'
import { bar, blade, extrude, fire, INK, kit, plan, plate, rod, slab, SURFACES, type Builder, type Pen } from './surfaces2'

// Inside a house. Furniture faces +Z, its back is at -Z, so it can stand with
// its back to a wall. Cloth follows the theme, wood stays wood.

const HALF = Math.PI / 2
const brass = { color: INK.brass, metal: 0.55, rough: 0.35 } as const
const legs = (s: Sculpt, w: number, d: number, h: number, t: number, color: ColorLike) => { for (const x of [-1, 1]) for (const z of [-1, 1]) rod(s, t * 0.7, t, h, { at: [x * w, h / 2, z * d], color, seg: 6 }) }
const cushion = (s: Sculpt, w: number, h: number, d: number, at: Vec3, color: ColorLike, rot: Vec3 = [0, 0, 0]) => s.box([w, h, d], { at, rot, color, surface: 'fabric', round: Math.min(w, h, d) * 0.42, seg: 2 })
const knob = (s: Sculpt, at: Vec3, r = 0.035) => s.ball(r, { at, ...brass, seg: 6 })
/** Raised panel, as on cupboards and doors. */
const panel = (s: Sculpt, w: number, h: number, at: Vec3, c: ColorLike, deep = 0.03) => plate(s, w, h, deep, { at, color: c, surface: 'wood', bevel: 0.03 })

/** Shapes and lines for a frame on the wall: hills, sun, blocks. Different for every seed. */
function art(p: Pen, s: Sculpt, w: number, h: number, at: Vec3) {
  const r = p.rng, base = r.pick(['#24476b', '#f0c987', '#d96c4f', '#2f6f6a', '#e9e1cf']), kind = r.int(0, 2), put = (pts: [number, number][], c: ColorLike, z: number) => extrude(s, pts, 0.012, { at: [at[0], at[1], at[2] + z], color: c, bevel: 0, shade: 0 })
  bar(s, w, h, 0.02, { at, color: base, shade: 0 })
  if (kind === 0) { const sun = r.range(-0.25, 0.25) * w; put(Array.from({ length: 14 }, (_, i) => [sun + Math.cos((i / 14) * TAU) * h * 0.17, h * 0.14 + Math.sin((i / 14) * TAU) * h * 0.17] as [number, number]), '#ffce4f', 0.014); for (let l = 0; l < 3; l++) { const y = -h * (0.02 + l * 0.15), pts: [number, number][] = [[-w / 2, -h / 2]]; pts.unshift([w / 2, -h / 2]); const top: [number, number][] = []; for (let i = 0; i <= 6; i++) top.push([-w / 2 + (i / 6) * w, y + Math.sin(i * 1.3 + l * 2 + sun) * h * 0.08]); put([...top.reverse(), [-w / 2, -h / 2], [w / 2, -h / 2]], shade(['#c65a4a', '#7d3f5c', '#2b3a55'][l]!, 0), 0.02 + l * 0.006) } } else if (kind === 1) for (let i = 0; i < 5; i++) { const bw = w * r.range(0.18, 0.45), bh = h * r.range(0.18, 0.45), x = r.range(-0.5, 0.5) * (w - bw), y = r.range(-0.5, 0.5) * (h - bh); put([[x - bw / 2, y - bh / 2], [x + bw / 2, y - bh / 2], [x + bw / 2, y + bh / 2], [x - bw / 2, y + bh / 2]], ['#e8553f', '#ffce4f', '#2f6fb0', '#f4f0e6', '#2c2f38'][i]!, 0.014 + i * 0.004) } else for (let i = 4; i > 0; i--) { const q = (i / 4) * Math.min(w, h) * 0.44; put(Array.from({ length: 16 }, (_, k) => [Math.cos((k / 16) * TAU) * q, Math.sin((k / 16) * TAU) * q] as [number, number]), ['#ffce4f', '#e8553f', '#f4f0e6', '#2f6f6a'][i - 1]!, 0.014 + (4 - i) * 0.005) }
}

kit('home', {
  bed(p) {
    const { s } = p, w = p.num('width', 1.7), c = p.main(), wood = p.trim(INK.wood), L = 2.2
    s.box([w + 0.12, 1.15, 0.12], { at: [0, 0.62, -L / 2], color: wood, surface: 'wood', round: 0.05 }); s.box([w + 0.12, 0.62, 0.12], { at: [0, 0.34, L / 2], color: wood, surface: 'wood', round: 0.05 }); bar(s, w, 0.22, L - 0.1, { at: [0, 0.27, 0], color: shade(wood, -0.08), surface: 'wood' }); s.mirror((k) => { for (const z of [-1, 1]) s.ball(0.085, { at: [k * (w / 2 + 0.02), z < 0 ? 1.24 : 0.7, z * L / 2], color: wood, seg: 8 }) })
    cushion(s, w - 0.04, 0.3, L - 0.16, [0, 0.46, 0], INK.white); cushion(s, w + 0.1, 0.24, L * 0.62, [0, 0.57, L * 0.15], c); s.box([w + 0.12, 0.12, 0.34], { at: [0, 0.66, -L * 0.13], color: INK.paper, surface: 'fabric', round: 0.05 }); for (const x of w > 1.3 ? [-w * 0.24, w * 0.24] : [0]) cushion(s, Math.min(0.68, w * 0.7), 0.2, 0.42, [x, 0.7, -L * 0.35], INK.paper, [-0.25, 0, 0])
    p.solid(w + 0.1, 0.7, L).solid(w + 0.12, 1.2, 0.14, [0, 0, -L / 2])
  },
  table(p) {
    const { s } = p, [w, h, d] = p.size(1.9, 0.8, 1.1), c = p.main(INK.wood)
    if (p.pick('kind', ['square', 'round'] as const) === 'round') { rod(s, w / 2, w / 2, 0.08, { at: [0, h - 0.04, 0], color: c, surface: 'wood', seg: 24 }); s.lathe([[w * 0.22, 0], [w * 0.2, 0.06], [0.08, 0.14], [0.06, h * 0.5], [0.1, h - 0.1]], { color: shade(c, -0.1), surface: 'wood', seg: 12 }); p.hit({ kind: 'cylinder', radius: w / 2, height: h }); return }
    s.box([w, 0.09, d], { at: [0, h - 0.045, 0], color: c, surface: 'wood', round: 0.035 }); bar(s, w - 0.2, 0.13, d - 0.2, { at: [0, h - 0.15, 0], color: shade(c, -0.1), surface: 'wood' }); legs(s, w / 2 - 0.12, d / 2 - 0.12, h - 0.08, 0.055, shade(c, -0.08)); p.solid(w, h, d)
  },
  chair(p) {
    const { s } = p, c = p.main(INK.wood)
    legs(s, 0.19, 0.19, 0.46, 0.035, c); s.box([0.5, 0.07, 0.5], { at: [0, 0.47, 0], color: c, surface: 'wood', round: 0.03 }); cushion(s, 0.44, 0.08, 0.42, [0, 0.53, 0.01], p.trim(p.palette.main)); s.mirror((k) => bar(s, 0.06, 0.6, 0.05, { at: [k * 0.2, 0.78, -0.25], rot: [-0.12, 0, 0], color: c })); for (const y of [0.76, 0.97]) s.box([0.46, 0.12, 0.05], { at: [0, y, -0.24 - (y - 0.7) * 0.12], rot: [-0.12, 0, 0], color: c, surface: 'wood', round: 0.02 }); p.solid(0.5, 0.52, 0.5).solid(0.5, 1.05, 0.1, [0, 0, -0.25])
  },
  sofa(p) {
    const { s } = p, w = p.num('width', 2.3), c = p.main(), n = Math.max(1, Math.round((w - 0.5) / 0.9)), q = (w - 0.52) / n
    for (const x of [-1, 1]) for (const z of [-1, 1]) rod(s, 0.03, 0.05, 0.14, { at: [x * (w / 2 - 0.14), 0.07, z * 0.36], color: INK.dark, seg: 6 }); s.box([w - 0.1, 0.26, 0.9], { at: [0, 0.27, 0], color: shade(c, -0.12), surface: 'fabric', round: 0.08 }); s.box([w - 0.2, 0.72, 0.3], { at: [0, 0.62, -0.34], rot: [-0.1, 0, 0], color: shade(c, -0.06), surface: 'fabric', round: 0.13 })
    s.mirror((k) => s.box([0.28, 0.5, 0.94], { at: [k * (w / 2 - 0.14), 0.42, 0], color: c, surface: 'fabric', round: 0.13 })); for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * q; cushion(s, q - 0.02, 0.2, 0.66, [x, 0.46, 0.08], shade(c, 0.05)); cushion(s, q - 0.04, 0.44, 0.2, [x, 0.74, -0.2], shade(c, 0.08), [-0.16, 0, 0]) } if (n > 1) cushion(s, 0.4, 0.38, 0.15, [-w / 2 + 0.52, 0.72, 0.02], p.trim(p.palette.glow), [-0.35, 0.35, 0.12])
    p.solid(w, 0.54, 0.95).solid(w, 1, 0.35, [0, 0, -0.33])
  },
  // Wardrobe with doors that open, or a low sideboard.
  cupboard(p) {
    const low = p.pick('kind', ['tall', 'low'] as const) === 'low', { s, flat } = p, [w, h, d] = p.size(1.5, low ? 0.95 : 2.15, 0.62), c = p.main(INK.wood), z = d / 2
    bar(s, w - 0.08, 0.12, d - 0.08, { at: [0, 0.06, -0.01], color: shade(c, -0.2) }); s.mirror((k) => bar(s, 0.06, h - 0.12, d, { at: [k * (w / 2 - 0.03), 0.12 + (h - 0.12) / 2, 0], color: c, surface: 'wood' })); bar(s, w, h - 0.12, 0.04, { at: [0, 0.12 + (h - 0.12) / 2, -z + 0.02], color: shade(c, -0.12), surface: 'wood' }); bar(s, w, 0.05, d, { at: [0, 0.145, 0], color: c, surface: 'wood' }); s.box([w + 0.12, 0.1, d + 0.08], { at: [0, h, 0], color: shade(c, 0.05), surface: 'wood', round: 0.035 }); bar(flat, w - 0.12, 0.04, d - 0.08, { at: [0, h * 0.62, 0], color: shade(c, -0.05) })
    for (let i = 0; i < 5; i++) bar(flat, 0.16, (low ? 0.2 : 0.62), 0.3, { at: [-w * 0.34 + i * w * 0.17, h * 0.62 - (low ? -0.13 : 0.34), 0], color: [p.palette.main, '#b8574a', '#5b7a9a', p.palette.trim, '#d9a441'][i]! })
    const leaf = (k: 1 | -1) => (q: Sculpt) => { const dw = w / 2 - 0.02; bar(q, dw, h - 0.24, 0.04, { at: [-k * dw / 2, h / 2 + 0.05, 0], color: c, surface: 'wood' }); for (const [y, ph] of low ? [[0.5, h - 0.46]] as const : [[h * 0.3, h * 0.36], [h * 0.73, h * 0.36]] as const) panel(q, dw - 0.16, ph, [-k * dw / 2, y + 0.04, 0.02], shade(c, 0.05)); knob(q, [-k * (dw - 0.06), h * 0.52, 0.05]) }
    p.part('left', [-w / 2, 0, z], leaf(-1)).part('right', [w / 2, 0, z], leaf(1)); p.swing(0.5, (k, q) => { q.parts.left!.rotation.y = -k * 1.9; q.parts.right!.rotation.y = k * 1.9 }).solid(w, h, d)
  },
  // Tall clock with a swinging pendulum. It shows the time of the run.
  clock(p) {
    const { s, flat } = p, c = p.main(INK.dark)
    s.box([0.66, 0.5, 0.42], { at: [0, 0.25, 0], color: c, surface: 'wood', round: 0.04 }); s.mirror((k) => bar(s, 0.1, 1.1, 0.34, { at: [k * 0.2, 1.05, 0], color: c, surface: 'wood' })); bar(s, 0.4, 1.1, 0.05, { at: [0, 1.05, -0.14], color: shade(c, -0.15) }); s.box([0.68, 0.7, 0.44], { at: [0, 1.93, 0], color: c, surface: 'wood', round: 0.05 }); extrude(s, [[-0.38, 0], [0.38, 0], [0.2, 0.16], [0, 0.24], [-0.2, 0.16]], 0.46, { at: [0, 2.27, 0], color: shade(c, 0.05), surface: 'wood' })
    flat.group({ at: [0, 1.93, 0.22], rot: [HALF, 0, 0] }, () => { rod(flat, 0.27, 0.27, 0.03, { ...brass, seg: 20 }); rod(flat, 0.235, 0.235, 0.05, { color: INK.paper, seg: 20 }) }); for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; bar(flat, 0.018, i % 3 ? 0.03 : 0.055, 0.01, { at: [Math.sin(a) * 0.195, 1.93 + Math.cos(a) * 0.195, 0.25], rot: [0, 0, -a], color: INK.black }) }
    const hand = (len: number, w: number, z: number) => (q: Sculpt) => bar(q, w, len, 0.012, { at: [0, len * 0.42, z], color: INK.black })
    p.part('hour', [0, 1.93, 0.255], hand(0.12, 0.03, 0)).part('minute', [0, 1.93, 0.255], hand(0.19, 0.02, 0.014)).part('pendulum', [0, 1.52, 0], (q) => { bar(q, 0.025, 0.72, 0.02, { at: [0, -0.36, 0], ...brass }); q.group({ at: [0, -0.72, 0.01], rot: [HALF, 0, 0] }, () => rod(q, 0.1, 0.1, 0.03, { ...brass, seg: 14 })) })
    p.live((q) => (_dt, _c, t) => { q.parts.pendulum!.rotation.z = Math.sin(t * 3.14) * 0.16; q.parts.minute!.rotation.z = -t * TAU / 60; q.parts.hour!.rotation.z = -0.9 - t * TAU / 720 }); p.solid(0.68, 2.4, 0.44)
  },
  painting(p) {
    const { s, flat } = p, [w, h] = p.size(1.2, 0.9, 0.06), y = p.num('up', 1.75), c = p.main(INK.brass), f = 0.09
    for (const k of [-1, 1]) { s.box([w + f * 2, f, 0.09], { at: [0, y + k * (h + f) / 2, 0.045], color: c, surface: 'wood', round: 0.025 }); s.box([f, h, 0.09], { at: [k * (w + f) / 2, y, 0.045], color: c, surface: 'wood', round: 0.025 }) } art(p, flat, w, h, [0, y, 0.03])
  },
  lamp(p) {
    const { s, flat } = p, kind = p.pick('kind', ['floor', 'table', 'ceiling'] as const), c = p.main('#ffdc9e'), h = kind === 'floor' ? 1.65 : 0.55
    if (kind === 'ceiling') { const y = p.num('up', 3.2); rod(s, 0.02, 0.02, 0.7, { at: [0, y - 0.35, 0], color: INK.iron, seg: 5 }); s.torus(0.5, 0.035, { at: [0, y - 0.72, 0], ...brass, seg: 14 }); for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU, x = Math.sin(a) * 0.5, z = Math.cos(a) * 0.5; rod(s, 0.05, 0.06, 0.12, { at: [x, y - 0.64, z], color: INK.paper, seg: 6 }); fire(s, 0.15, [x, y - 0.58, z], { tongues: 1 }); if (i < 3) bar(s, 0.03, 0.03, 1, { at: [0, y - 0.72, 0], rot: [0, a, 0], ...brass }) } p.lamp([0, y - 0.7, 0], 18, 13); return }
    s.lathe([[0.17 + h * 0.03, 0], [0.16 + h * 0.03, 0.05], [0.03, 0.09], [0.022, h - 0.25]], { ...brass, color: p.trim(INK.brass), seg: 10 }); flat.lathe([[0.27, h - 0.3], [0.17, h + 0.05]], { color: c, glow: 0.8, seg: 14 }); flat.lathe([[0.17, h + 0.05], [0.27, h - 0.3]], { color: c, glow: 1.1, seg: 14 }); for (const [r, y] of [[0.275, h - 0.3], [0.175, h + 0.05]] as const) flat.torus(r, 0.012, { at: [0, y, 0], color: p.palette.main, seg: 14 })
    p.lamp([0, h - 0.1, 0], 12, 11); if (kind === 'floor') p.hit({ kind: 'cylinder', radius: 0.16, height: h })
  },
  stove(p) {
    const { s, flat } = p, c = p.main('#e9e6dd'), w = 0.95, d = 0.7
    s.box([w, 0.9, d], { at: [0, 0.47, 0], color: c, round: 0.04 }); bar(s, w, 0.06, d, { at: [0, 0.93, 0], color: INK.black, rough: 0.25 }); s.box([w, 0.3, 0.08], { at: [0, 1.08, -d / 2 + 0.05], color: c, round: 0.03 }); for (const [x, z, r] of [[-0.24, -0.13, 0.13], [0.24, -0.13, 0.1], [-0.24, 0.17, 0.1], [0.24, 0.17, 0.13]] as const) flat.torus(r, 0.014, { at: [x, 0.97, z], color: x > 0 && z > 0 ? '#ff5a2a' : '#8b8f99', glow: x > 0 && z > 0 ? 2.5 : 0, seg: 14 })
    plate(flat, w - 0.14, 0.5, 0.04, { at: [0, 0.4, d / 2], color: shade(c, -0.08) }); plate(flat, w - 0.36, 0.3, 0.02, { at: [0, 0.38, d / 2 + 0.04], color: '#3a2620', glow: 0 }); bar(flat, w - 0.24, 0.035, 0.04, { at: [0, 0.62, d / 2 + 0.07], color: INK.steel, metal: 0.4 }); for (let i = 0; i < 4; i++) flat.group({ at: [(i - 1.5) * 0.19, 0.8, d / 2 + 0.03], rot: [HALF, 0, 0] }, () => rod(flat, 0.045, 0.045, 0.06, { color: INK.iron }))
    s.lathe([[0.13, 0.97], [0.15, 1.02], [0.15, 1.17], [0.16, 1.19], [0.04, 1.23], [0, 1.23]], { at: [-0.24, 0, 0.12], color: p.trim(p.palette.main), seg: 12 }); s.ball(0.03, { at: [-0.24, 1.25, 0.12], color: INK.black, seg: 6 }); p.solid(w, 0.96, d)
  },
  fridge(p) {
    const { s } = p, c = p.main('#cfe0dc'), w = 0.88, h = 1.9, d = 0.72
    s.box([w, h, d - 0.08], { at: [0, h / 2 + 0.04, -0.04], color: shade(c, -0.05), round: 0.07 }); p.flat.box([w - 0.16, h * 0.6, 0.02], { at: [0, h * 0.35, d / 2 - 0.08], color: '#f3f7fa', glow: 0.5, round: 0.008 }); for (let i = 0; i < 3; i++) p.flat.box([0.5, 0.14, 0.02], { at: [0, 0.32 + i * 0.32, d / 2 - 0.065], color: ['#e8734a', '#7dbb5a', '#f0c04a'][i]!, round: 0.008 })
    const door = (y0: number, y1: number) => (q: Sculpt) => { q.box([w, y1 - y0, 0.09], { at: [w / 2, (y0 + y1) / 2, 0], color: c, round: 0.035 }); q.box([0.05, Math.min(0.4, (y1 - y0) * 0.5), 0.06], { at: [w - 0.1, y0 + (y1 - y0) * 0.5, 0.07], color: INK.steel, metal: 0.4, round: 0.02 }) }
    p.part('door', [-w / 2, 0, d / 2 - 0.03], door(0.08, 1.26)).part('top', [-w / 2, 0, d / 2 - 0.03], door(1.29, h + 0.02)); p.swing(0.5, (k, q) => { q.parts.door!.rotation.y = -k * 1.9 }).solid(w, h, d)
  },
  sink(p) {
    const { s, flat } = p, [w, h, d] = p.size(1.8, 0.92, 0.66), c = p.main('#e6e2d6'), n = Math.max(2, Math.round(w / 0.6)), basin = p.o.basin !== false
    bar(s, w - 0.04, 0.1, d - 0.1, { at: [0, 0.05, -0.03], color: INK.black }); s.box([w, h - 0.14, d - 0.04], { at: [0, 0.1 + (h - 0.14) / 2, -0.02], color: c, round: 0.02 }); s.box([w + 0.04, 0.08, d + 0.04], { at: [0, h, 0], color: p.trim('#8f8a82'), surface: 'marble', round: 0.025 }); for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * (w / n); plate(flat, w / n - 0.05, h - 0.26, 0.04, { at: [x, 0.5, d / 2 - 0.04], color: shade(c, 0.05) }); bar(flat, 0.16, 0.03, 0.04, { at: [x, 0.76, d / 2 + 0.02], ...brass }) }
    if (basin) { plate(flat, 0.62, 0.42, 0.02, { at: [0, h + 0.035, 0.02], rot: [-HALF, 0, 0], color: INK.steel, metal: 0.4 }); plate(flat, 0.54, 0.34, 0.01, { at: [0, h + 0.052, 0.02], rot: [-HALF, 0, 0], color: '#6f7a88' }); s.tube([[0, h, -0.24], [0, h + 0.3, -0.24], [0, h + 0.36, -0.12], [0, h + 0.26, -0.02]], 0.022, { color: INK.steel, metal: 0.5, seg: 6, steps: 6 }) } p.solid(w, h + 0.04, d)
  },
  bath(p) {
    const { s, flat } = p, c = p.main(INK.white), t = p.trim(INK.brass)
    s.loft([{ at: [0, 0.16, 0], w: 0.34, d: 0.72, n: 3 }, { at: [0, 0.3, 0], w: 0.42, d: 0.84, n: 3 }, { at: [0, 0.62, 0], w: 0.47, d: 0.94, n: 3 }, { at: [0, 0.68, 0], w: 0.52, d: 1, n: 3 }, { at: [0, 0.7, 0], w: 0.5, d: 0.98, n: 3 }, { at: [0, 0.66, 0], w: 0.44, d: 0.9, n: 3 }, { at: [0, 0.5, 0], w: 0.41, d: 0.86, n: 3 }], { color: c, rough: 0.25, seg: 24, open: true }); flat.group({ at: [0, 0.56, 0], scale: [0.43, 1, 0.88] }, () => rod(flat, 1, 1, 0.02, { color: '#8fd3e2', surface: 'pool', seg: 20 })); for (let i = 0; i < 9; i++) flat.ball(p.rng.range(0.07, 0.13), { at: [p.rng.range(-0.26, 0.26), 0.58, 0.35 + p.rng.range(-0.3, 0.35)], color: '#ffffff', rough: 0.2, seg: 7 })
    for (const x of [-1, 1]) for (const z of [-1, 1]) s.ball([0.07, 0.1, 0.07], { at: [x * 0.3, 0.1, z * 0.62], color: t, metal: 0.5, seg: 7 }); s.tube([[0, 0.3, -1.02], [0, 0.95, -1.02], [0, 1, -0.9], [0, 0.9, -0.82]], 0.03, { color: t, metal: 0.5, rough: 0.35, seg: 6, steps: 6 }); s.mirror((k) => s.ball(0.05, { at: [k * 0.13, 0.86, -1.02], color: t, metal: 0.5, seg: 6 })); bar(s, 0.28, 0.03, 0.03, { at: [0, 0.86, -1.02], color: t }); p.solid(1.02, 0.7, 2)
  },
  // Stands in a hole of its size, or in front of a wall. up is the height of the sill.
  window(p) {
    const { s, flat } = p, [w, h] = p.size(1.4, 1.5, 0.2), y = p.num('up', 0.95), c = p.main(INK.white), my = y + h / 2
    s.mirror((k) => bar(s, 0.1, h, 0.22, { at: [k * (w / 2 - 0.05), my, 0], color: c })); bar(s, w, 0.1, 0.22, { at: [0, y + h - 0.05, 0], color: c }); s.box([w + 0.24, 0.09, 0.42], { at: [0, y, 0], color: c, round: 0.03 }); bar(flat, 0.05, h - 0.1, 0.07, { at: [0, my, 0], color: c }); bar(flat, w - 0.1, 0.05, 0.07, { at: [0, my + h * 0.14, 0], color: c })
    if (p.o.lit) bar(flat, w - 0.1, h - 0.1, 0.02, { at: [0, my, 0], color: p.glow, glow: 1.4 }); else bar(s, w - 0.1, h - 0.1, 0.03, { at: [0, my, 0], color: '#b7dcec', surface: 'glass', rough: 0.05 })
  },
  // Two curtains on a rod. open() pulls them aside.
  curtain(p) {
    const { s } = p, w = p.num('width', 1.9), h = p.num('height', 2.3), y = p.num('up', 2.75), c = p.main(), half = w / 2
    s.group({ at: [0, y, 0.12], rot: [0, 0, HALF] }, () => rod(s, 0.03, 0.03, w + 0.4, { ...brass })); s.mirror((k) => s.ball(0.06, { at: [k * (w / 2 + 0.22), y, 0.12], ...brass, seg: 8 }))
    const cloth = (k: 1 | -1) => (q: Sculpt) => { const n = 7, pts: [number, number][] = []; for (let i = 0; i <= n * 2; i++) pts.push([(-k * i * half) / (n * 2), i % 2 ? 0.055 : -0.055]); const g: [number, number][] = [...pts, ...pts.slice().reverse().map(([x, z]) => [x, z - 0.03] as [number, number])]; q.group({ at: [0, y - h / 2 - 0.03, 0.12], rot: [HALF, 0, 0] }, () => extrude(q, k > 0 ? g.reverse() : g, h, { color: c, surface: 'fabric', bevel: 0 })) }
    p.part('left', [-half, 0, 0], cloth(-1)).part('right', [half, 0, 0], cloth(1)); p.swing(0.9, (k, q) => { q.parts.left!.scale.x = q.parts.right!.scale.x = 1 - k * 0.72 })
  },
  staircase(p) {
    const { s, flat } = p, [w, h, d] = p.size(1.8, 3, 4.2), c = p.main(INK.dark), t = p.trim(INK.white), n = Math.max(3, Math.round(h / 0.22)), rise = h / n, run = d / n
    for (let i = 0; i < n; i++) { bar(s, w - 0.12, (i + 1) * rise - 0.04, run, { at: [0, ((i + 1) * rise - 0.04) / 2, -d / 2 + (i + 0.5) * run], color: t }); bar(s, w, 0.05, run + 0.05, { at: [0, (i + 1) * rise - 0.025, -d / 2 + (i + 0.5) * run - 0.03], color: c, surface: 'wood' }); bar(flat, w * 0.55, 0.012, run + 0.052, { at: [0, (i + 1) * rise + 0.004, -d / 2 + (i + 0.5) * run - 0.032], color: p.palette.main, surface: 'carpet' }); bar(flat, w * 0.55, rise, 0.012, { at: [0, (i + 0.5) * rise, -d / 2 + i * run - 0.01], color: shade(p.palette.main, -0.06), surface: 'carpet' }); s.mirror((k) => bar(flat, 0.045, 0.85, 0.045, { at: [k * (w / 2 - 0.08), (i + 1) * rise + 0.42, -d / 2 + (i + 0.5) * run], color: t })) }
    const a = Math.atan2(h, d); s.mirror((k) => { s.box([0.1, 0.09, Math.hypot(h, d)], { at: [k * (w / 2 - 0.08), h / 2 + rise + 0.86, 0], rot: [-a, 0, 0], color: c, surface: 'wood', round: 0.03 }); for (const [z, y] of [[-d / 2 + 0.06, 0], [d / 2 - 0.06, h - rise]] as const) { s.box([0.16, 1.25 + (y ? 0 : rise), 0.16], { at: [k * (w / 2 - 0.08), y + (1.25 + rise) / 2, z], color: c, surface: 'wood', round: 0.04 }); s.ball(0.11, { at: [k * (w / 2 - 0.08), y + 1.33 + rise, z], color: c, seg: 9 }) } p.hit({ kind: 'ramp', size: [0.12, h, d], at: [k * (w / 2 - 0.08), 0.9, 0] }) }); p.hit({ kind: 'ramp', size: [w, h, d] })
  },
  fireplace(p) {
    const { s, flat } = p, w = p.num('width', 2.2), c = p.main(SURFACES.brick.color), t = p.trim(INK.white), h = 1.35
    s.mirror((k) => s.box([w * 0.26, h, 0.6], { at: [k * w * 0.37, h / 2, 0], color: c, surface: 'brick', round: 0.03 })); s.box([w, 0.36, 0.6], { at: [0, h - 0.1, 0], color: c, surface: 'brick', round: 0.03 }); bar(s, w * 0.52, h, 0.08, { at: [0, h / 2, -0.26], color: '#3a302e', surface: 'brick' }); s.box([w + 0.34, 0.14, 0.78], { at: [0, h + 0.14, 0.03], color: t, round: 0.05 }); s.box([w + 0.2, 0.1, 1], { at: [0, 0.05, 0.16], color: INK.stone, surface: 'marble', round: 0.03 }); if (p.o.chimney !== false) s.box([w * 0.7, p.num('height', 3.4) - h - 0.2, 0.44], { at: [0, (p.num('height', 3.4) + h + 0.2) / 2, -0.06], color: c, surface: 'brick', round: 0.03 })
    for (const [x, a] of [[-0.14, 0.3], [0.14, -0.35], [0, 0.1]] as const) s.group({ at: [x, 0.18 + (x ? 0 : 0.12), 0], rot: [0, a, HALF] }, () => rod(s, 0.075, 0.075, w * 0.34, { color: INK.dark, surface: 'bark', seg: 7 })); fire(s, 0.62, [0, 0.24, 0.02], { spread: 0.24 }); s.mirror((k) => { rod(flat, 0.035, 0.035, 0.24, { at: [k * w * 0.42, h + 0.33, 0.1], color: INK.paper, seg: 6 }); flat.ball(0.03, { at: [k * w * 0.42, h + 0.48, 0.1], color: INK.gold, glow: 3, seg: 5 }) }); s.box([0.36, 0.4, 0.14], { at: [0, h + 0.4, 0.02], color: INK.dark, surface: 'wood', round: 0.06 }); flat.group({ at: [0, h + 0.42, 0.1], rot: [HALF, 0, 0] }, () => rod(flat, 0.12, 0.12, 0.02, { color: INK.paper, seg: 14 }))
    p.lamp([0, 0.8, 0.7], 18, 12, '#ff9a4c').solid(w, h + 0.2, 0.6)
  },
  // Fits a hole of width + 0.2 and height + 0.1 in a wall 0.3 thick.
  door(p) {
    const { s } = p, w = p.num('width', 1.15), h = p.num('height', 2.3), c = p.main(INK.wood), t = p.trim(INK.white)
    s.mirror((k) => bar(s, 0.14, h + 0.1, 0.42, { at: [k * (w / 2 + 0.07), (h + 0.1) / 2, 0], color: t })); s.box([w + 0.42, 0.18, 0.46], { at: [0, h + 0.09, 0], color: t, round: 0.04 })
    p.part('door', [-w / 2, 0, 0], (q) => { bar(q, w - 0.02, h - 0.02, 0.07, { at: [w / 2, h / 2, 0], color: c, surface: 'wood' }); for (const r of [0, Math.PI]) q.group({ at: [w / 2, 0, 0], rot: [0, r, 0] }, () => { for (const x of [-1, 1]) for (const [y, ph] of [[h * 0.27, h * 0.36], [h * 0.72, h * 0.4]] as const) panel(q, w * 0.36, ph, [x * w * 0.22, y, 0.035], shade(c, 0.06), 0.025); knob(q, [r ? -w * 0.4 : w * 0.4, h * 0.45, 0.075], 0.045) }) }, [{ size: [w - 0.04, h - 0.04, 0.12], at: [w / 2, 0, 0] }])
    p.swing(0.55, (k, q) => { q.parts.door!.rotation.y = -k * 1.75 }); p.solid(0.08, h, 0.36, [w / 2 + 0.13, 0, 0]).solid(0.08, h, 0.36, [-w / 2 - 0.13, 0, 0])
  },
  piano(p) {
    const { s, flat } = p, c = p.main('#2e2a30'), shine = { color: c, rough: 0.22 }
    s.box([1.6, 1.25, 0.42], { at: [0, 0.72, -0.18], ...shine, round: 0.05 }); s.box([1.72, 0.07, 0.52], { at: [0, 1.37, -0.17], ...shine, round: 0.025 }); s.box([1.6, 0.14, 0.42], { at: [0, 0.74, 0.18], ...shine, round: 0.04 }); s.mirror((k) => { bar(s, 0.1, 0.74, 0.1, { at: [k * 0.72, 0.36, 0.32], ...shine }); s.box([0.1, 0.24, 0.4], { at: [k * 0.76, 0.84, 0.18], ...shine, round: 0.035 }) }); bar(s, 1.6, 0.12, 0.42, { at: [0, 0.06, -0.18], color: shade(c, -0.2) })
    for (let i = 0; i < 20; i++) { bar(flat, 0.064, 0.03, 0.28, { at: [-0.665 + i * 0.07, 0.825, 0.22], color: INK.paper }); if (![2, 6].includes(i % 7) && i < 19) bar(flat, 0.036, 0.04, 0.17, { at: [-0.63 + i * 0.07, 0.85, 0.16], color: INK.black }) } plate(flat, 0.66, 0.34, 0.02, { at: [0, 1.1, 0.035], rot: [-0.18, 0, 0], color: INK.paper }); for (let i = 0; i < 4; i++) bar(flat, 0.54, 0.008, 0.005, { at: [0, 1.01 + i * 0.06, 0.06 - i * 0.01], color: INK.black }); s.mirror((k) => { bar(flat, 0.03, 0.2, 0.03, { at: [k * 0.6, 1.14, 0.06], ...brass }); flat.ball(0.03, { at: [k * 0.6, 1.27, 0.06], color: INK.gold, glow: 3, seg: 5 }) })
    s.group({ at: [0, 0, 0.86] }, () => { legs(s, 0.36, 0.14, 0.44, 0.035, shade(c, 0.1)); cushion(s, 0.86, 0.13, 0.38, [0, 0.49, 0], p.trim(p.palette.main)) }); p.solid(1.65, 1.4, 0.8).solid(0.86, 0.55, 0.38, [0, 0, 0.86])
  },
  rug(p) {
    const { flat: s } = p, [w, , d] = p.size(3, 0.02, 2), c = p.main(), t = p.trim(p.palette.trim)
    if (p.pick('kind', ['square', 'round'] as const) === 'round') { for (const [i, k] of [1, 0.82, 0.6, 0.34].entries()) rod(s, (w / 2) * k, (w / 2) * k, 0.02 + i * 0.006, { at: [0, 0.012 + i * 0.003, 0], color: i % 2 ? t : i ? shade(c, 0.1) : c, surface: 'carpet', seg: 28 }); return }
    const lay = (kw: number, kd: number, y: number, col: ColorLike) => bar(s, kw, 0.02, kd, { at: [0, y, 0], color: col, surface: 'carpet', shade: 0 }); lay(w, d, 0.012, c); lay(w - 0.3, d - 0.3, 0.018, t); lay(w - 0.5, d - 0.5, 0.024, shade(c, 0.06)); extrude(s, [[-w * 0.22, 0], [0, -d * 0.24], [w * 0.22, 0], [0, d * 0.24]], 0.02, { at: [0, 0.03, 0], rot: [-HALF, 0, 0], color: t, surface: 'carpet', bevel: 0 }); extrude(s, [[-w * 0.12, 0], [0, -d * 0.13], [w * 0.12, 0], [0, d * 0.13]], 0.02, { at: [0, 0.036, 0], rot: [-HALF, 0, 0], color: c, surface: 'carpet', bevel: 0 }); s.mirror((k) => { for (let i = 0; i < Math.round(d / 0.12); i++) bar(s, 0.1, 0.01, 0.03, { at: [k * (w / 2 + 0.05), 0.01, -d / 2 + 0.06 + i * 0.12], color: INK.paper }) })
  },
  plant(p) {
    const { s, rng } = p, h = p.num('height', 1.2), c = p.main('#c8683f')
    s.lathe([[0.17, 0], [0.24, 0.36], [0.27, 0.36], [0.27, 0.42], [0.22, 0.42], [0.21, 0.36]], { color: c, seg: 12 }); rod(s, 0.21, 0.21, 0.02, { at: [0, 0.37, 0], color: '#5a4030', seg: 10 }); for (let i = 0; i < 13; i++) blade(s, h * rng.range(0.55, 0.95), h * 0.15, { at: [0, 0.36, 0], turn: i * 2.4, lean: 0.12 + (i % 4) * 0.2, bend: 0.75, color: shade(INK.leaf, (i % 3) * 0.06 - 0.06) }); p.hit({ kind: 'cylinder', radius: 0.27, height: 0.6 })
  },
})

// ---- The mansion ------------------------------------------------------------

interface Hole { at: number; w: number; y0: number; y1: number }
const DOOR = { w: 1.6, h: 2.42 }, TALL = 3.4, THICK = 0.3

/** Solid pieces of a wall around its holes, as [from, to, low, high]. */
function pieces(len: number, holes: Hole[], h: number) {
  const out: [number, number, number, number][] = []
  let u = -len / 2
  for (const k of [...holes].sort((a, b) => a.at - b.at)) { if (k.at - k.w / 2 > u) out.push([u, k.at - k.w / 2, 0, h]); if (k.y0 > 0) out.push([k.at - k.w / 2, k.at + k.w / 2, 0, k.y0]); if (k.y1 < h) out.push([k.at - k.w / 2, k.at + k.w / 2, k.y1, h]); u = k.at + k.w / 2 }
  if (u < len / 2) out.push([u, len / 2, 0, h])
  return out
}

plan('mansion', (b) => {
  const { rng, world } = b, W = b.size * 0.9, D = b.size * 0.76, roof = !!b.options.roof, X = [-W / 2, -W / 6, W / 6, W / 2], Z = [-D / 2, -D / 6, D / 6, D / 2], outer = SURFACES.plaster.color
  const uses = rng.shuffle(['living', 'kitchen', 'library', 'bedroom', 'bathroom', 'music']), papers = rng.shuffle<ColorLike>(['#8fa895', '#c98f74', '#7f93ad', '#b7a06a', '#a27a8c', '#6f8f8c', '#c9b08a', '#94a06f', '#8c7fa8'])
  world.ground({ size: b.size + 120, surface: 'grass', color: '#6ea552', at: b.at(0, 0, -0.12) }); world.piece('step', (s) => bar(s, W + 0.7, 0.12, D + 0.7, { at: [0, -0.061, 0], color: INK.stone, surface: 'cobble' }), [{ size: [W + 0.7, 0.12, D + 0.7], at: [0, -0.12, 0] }], { at: b.at(0, 0) })
  // Walls run along X (rows) and Z (columns). Holes are shared by both sides.
  const holes = new Map<string, Hole[]>(), cut = (key: string, h: Hole) => { const l = holes.get(key); if (l) l.push(h); else holes.set(key, [h]) }, cw = W / 3, rd = D / 3
  const door = (key: string, at: number, x: number, z: number, turn: number, o = {}) => { cut(key, { at, w: DOOR.w, y0: 0, y1: DOOR.h }); b.spot('doors', 'door', x, z, turn); if (b.options.doors !== false) b.keepProp('doors', 'home/door', x, z, turn, { auto: 2.2, width: 1.3, ...o }) }
  for (let r = 0; r < 3; r++) for (const c of [1, 2]) { const at = rng.range(-0.18, 0.18) * rd; door(`z${c},${r}`, -at, X[c]!, (Z[r]! + Z[r + 1]!) / 2 + at, HALF) }
  for (let r = 1; r < 3; r++) { cut(`x${r},1`, { at: 0, w: 3.2, y0: 0, y1: 2.8 }); for (const c of [0, 2]) if (rng.chance(0.55)) { const at = rng.range(-0.2, 0.2) * cw; door(`x${r},${c}`, at, (X[c]! + X[c + 1]!) / 2 + at, Z[r]!, 0) } }
  door('x0,1', 0, 0, Z[0]!, 0, { color: b.p.main, auto: 2.4 })
  const win = (key: string, at: number, x: number, z: number, turn: number) => { cut(key, { at, w: 1.4, y0: 0.95, y1: 2.45 }); b.prop('home/window', x, z, turn, { lit: roof ? undefined : false }); b.keepProp('curtains', 'home/curtain', x + Math.sin(turn) * 0.15, z + Math.cos(turn) * 0.15, turn, { open: true }); b.spot('windows', 'window', x, z, turn, 0.95) }
  for (let r = 0; r < 3; r++) for (const c of [0, 3]) for (const k of [-0.24, 0.24]) win(`z${c},${r}`, -k * rd, X[c]!, (Z[r]! + Z[r + 1]!) / 2 + k * rd, c ? -HALF : HALF)
  for (let c = 0; c < 3; c++) for (const r of [0, 3]) for (const k of [-0.27, 0.27]) win(`x${r},${c}`, k * cw, (X[c]! + X[c + 1]!) / 2 + k * cw, Z[r]!, r ? Math.PI : 0)
  const wall = (key: string, x: number, z: number, along: boolean, len: number, sides: [ColorLike | null, ColorLike | null]) => {
    // Pieces are measured along +X, or along -Z for walls that run down the house.
    const list = pieces(len, holes.get(key) ?? [], TALL)
    world.piece('wall', (s) => { for (const [u0, u1, y0, y1] of list) { const w = u1 - u0, m = (u0 + u1) / 2; bar(s, w, y1 - y0, THICK, { at: [m, (y0 + y1) / 2, 0], color: outer, surface: 'plaster', shade: 0.06 }); for (const [i, c] of sides.entries()) { if (!c) continue; const e = (i ? 1 : -1) * (THICK / 2 + 0.012), cap = Math.min(y1, 1); if (y0 < 1) { bar(s, w, cap - y0, 0.03, { at: [m, (cap + y0) / 2, e], color: '#7a5236', surface: 'planks', shade: 0.05 }); if (cap === 1) bar(s, w, 0.09, 0.07, { at: [m, 1, e], color: '#8d6242', shade: 0 }) } if (y0 === 0) bar(s, w, 0.16, 0.07, { at: [m, 0.08, e], color: '#5d3f2a', shade: 0 }); const lo = Math.max(1, y0); if (y1 > lo) bar(s, w, y1 - lo, 0.024, { at: [m, (y1 + lo) / 2, e], color: c, surface: 'plaster', shade: 0.05 }); if (y1 === TALL) bar(s, w, 0.13, 0.09, { at: [m, TALL - 0.07, e], color: INK.white, shade: 0 }) } } }, list.map(([u0, u1, y0, y1]) => ({ size: [u1 - u0, y1 - y0, THICK] as Vec3, at: [(u0 + u1) / 2, y0, 0] as Vec3 })), { at: b.at(x, z), turn: along ? 0 : HALF })
  }
  for (let r = 0; r <= 3; r++) for (let c = 0; c < 3; c++) wall(`x${r},${c}`, (X[c]! + X[c + 1]!) / 2, Z[r]!, true, cw - THICK, [r ? papers[c * 3 + r - 1]! : null, r < 3 ? papers[c * 3 + r]! : null])
  for (let c = 0; c <= 3; c++) for (let r = 0; r < 3; r++) wall(`z${c},${r}`, X[c]!, (Z[r]! + Z[r + 1]!) / 2, false, rd + THICK * 0.98, [c ? papers[(c - 1) * 3 + r]! : null, c < 3 ? papers[c * 3 + r]! : null])
  let lit = 0, k = 0
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) {
    const x = (X[c]! + X[c + 1]!) / 2, z = (Z[r]! + Z[r + 1]!) / 2, w = cw - THICK, d = rd - THICK, use = c === 1 ? ['hall', 'gallery', 'dining'][r]! : uses[k++]!, wet = use === 'kitchen' || use === 'bathroom'
    world.piece('floor', (s) => { bar(s, w, 0.04, d, { at: [0, 0, 0], color: wet ? '#d7dfe0' : c === 1 ? INK.dark : INK.wood, surface: wet ? 'tiles' : 'planks', shade: 0 }); if (roof) bar(s, cw, 0.14, rd, { at: [0, TALL + 0.07, 0], color: '#d9d2c3', surface: 'plaster', shade: 0 }) }, roof ? [{ size: [cw, 0.3, rd], at: [0, TALL, 0] }] : [], { at: b.at(x, z, -0.012) })
    b.spot('rooms', use, x, z, 0, 0.01, [w, d]); for (const [sx, sz] of [[-0.3, -0.22], [0.3, 0.25]]) b.spot('spawns', use, x + sx! * w, z + sz! * d, 0, 0.01)
    room(b, use, x, z, w, d, c === 1 ? 0 : c === 0 ? 1 : -1, rng, () => lit++ < 5)
    if (c === 1) b.prop('home/lamp', x, z, 0, { kind: 'ceiling', up: TALL, light: lit++ < 5 })
  }
  for (const r of [1, 2]) b.site.roads.push({ from: b.at(0, Z[r - 1]! + rd / 2), to: b.at(0, Z[r]! + rd / 2), width: 3 })
  if (roof) world.piece('roof', (s) => { const top = TALL + 0.1, ridge = TALL + D * 0.3; s.group({ rot: [0, HALF, 0] }, () => { s.mirror((q) => slab(s, q * (D / 2 + 0.9), top - 0.35, 0, ridge, 0.3, W + 1.6, { color: b.p.main, surface: 'roof' })); for (const e of [-1, 1]) extrude(s, [[-D / 2, top], [D / 2, top], [0, ridge - 0.2]], 0.3, { at: [0, 0, e * (W / 2 - 0.02)], color: outer, surface: 'plaster', bevel: 0 }) }); for (const e of [-1, 1]) s.box([1.3, D * 0.2 + 2, 1.3], { at: [e * W * 0.3, ridge - 0.6, D * 0.12], color: SURFACES.brick.color, surface: 'brick', round: 0.05 }) }, [], { at: b.at(0, 0) })
  // The garden in front.
  const z0 = Z[0]!; world.piece('path', (s) => bar(s, 2.6, 0.06, 14, { at: [0, -0.1, 0], color: '#cdbb97', surface: 'cobble', shade: 0 }), [], { at: b.at(0, z0 - 7.3) }); b.road(0, z0 - 14, 0, z0, 2.6); for (const q of [-1, 1]) { for (const g of [3, 7.5]) b.prop('city/hedge', q * 3, z0 - 2 - g, HALF, { size: [4, 0.8, 0.8] }, -0.12); world.lamp({ at: b.at(q * 2, z0 - 13, -0.12) }); b.prop('home/plant', q * 1.6, z0 - 1.1, 0, { height: 1.5 }); b.spot('spawns', 'garden', q * W * 0.35, z0 - 7, 0, -0.12) } b.spot('entrance', 'front door', 0, z0 - 1.6, 0, -0.12); b.reserve(X[0]! - 1, Z[0]! - 1, X[3]! + 1, Z[3]! + 1)
  b.spawn(0, Z[0]! + rd * 0.66, 0, 0.01); b.scatter('tree', 26, b.size * 0.95, { gap: 6, scale: [1, 1.5], avoid: (x, z) => Math.abs(x) < W / 2 + 5 && Math.abs(z) < D / 2 + 5 || Math.abs(x) < 4 && z < 0 }); b.scatter('bush', 16, b.size * 0.8, { gap: 4, collide: false }); world.horizon({ kind: 'hills', distance: b.size + 70, height: 28, color: '#5f7f63' })
})

/** Furniture for a room. inner is the side of the hall: 1 right, -1 left, 0 for the rooms in the middle. */
function room(b: Builder, use: string, x: number, z: number, w: number, d: number, inner: number, rng: Rng, light: () => boolean) {
  const W = w / 2, D = d / 2, o = -inner || 1, put = (name: string, dx: number, dz: number, turn = 0, opt = {}, y = 0) => b.keepProp(name, `home/${name}`, x + dx * o, z + dz, turn * o, opt, y), back = Math.PI
  // dx is measured from the door side (negative) to the outer wall (positive), so a room can lie left or right of the hall.
  const art = (dx: number, dz: number, turn: number, seed: number) => put('painting', dx, dz, turn, { seed, size: [rng.range(0.9, 1.4), 0.9, 0.06] })
  if (use === 'hall') { b.prop('home/rug', x, z, 0, { size: [3.4, 0.02, d * 0.7] }); put('clock', -W + 0.5, D - 1, HALF); put('cupboard', W - 0.42, D - 1.3, -HALF, { kind: 'low' }); put('lamp', W - 0.42, D - 1.3, 0, { kind: 'table' }, 0.98); put('plant', -W + 0.6, -D + 0.6); put('plant', W - 0.6, -D + 0.6); art(-W, -D * 0.5, HALF, 1); art(W, -D * 0.55, -HALF, 2) }
  else if (use === 'gallery') { b.prop('home/rug', x, z, 0, { size: [w * 0.55, 0.02, d * 0.62] }); for (const k of [-1, 1]) { put('chair', k * (W - 0.5), D * 0.72, -k * HALF); art(k * W, -D * 0.7, -k * HALF, 4 + k); put('plant', k * (W - 0.55), -D + 0.6) } put('piano', W * 0.35, D - 0.75, back, { color: '#5a3a2a' }) }
  else if (use === 'dining') { put('rug', 0, 0, 0, { size: [w * 0.62, 0.02, d * 0.56] }); put('table', 0, 0, 0, { size: [w * 0.42, 0.8, 1.5] }); const n = Math.max(2, Math.floor((w * 0.42) / 0.9)); for (let i = 0; i < n; i++) for (const k of [-1, 1]) put('chair', (i - (n - 1) / 2) * 0.95, k * 1.05, k > 0 ? back : 0); put('cupboard', 0, D - 0.36, back, { kind: 'low', size: [2.2, 0.95, 0.6] }); art(0, D, back, 7) }
  else if (use === 'living') { put('rug', 0.4, 0, 0, { size: [w * 0.5, 0.02, d * 0.5] }); put('fireplace', 0.4, D - 0.32, back, { light: light(), height: TALL }); put('sofa', 0.4, -D * 0.32, 0); put('sofa', W * 0.72, D * 0.22, -HALF * 1.15, { width: 1.25 }); put('table', 0.4, D * 0.12, 0, { size: [1.2, 0.45, 0.7] }); put('lamp', -W * 0.45, -D * 0.42); put('plant', W - 0.6, D - 0.6) }
  else if (use === 'kitchen') { put('stove', -0.6, D - 0.37, back); put('sink', 0.85, D - 0.35, back); put('fridge', -1.6, D - 0.38, back); put('sink', W - 0.35, D * 0.02, -HALF, { basin: false, size: [1.6, 0.92, 0.66] }); put('table', 0, -D * 0.3, 0, { size: [1.6, 0.8, 1] }); for (const k of [-1, 1]) put('chair', k * 1.05, -D * 0.3, -k * HALF) }
  else if (use === 'library') { const n = Math.floor((w - 0.8) / 1.85); for (let i = 0; i < n; i++) if (Math.abs((i - (n - 1) / 2) * 1.85) > 0.95 || n % 2 === 0) b.keepProp('bookshelf', 'dungeon/bookshelf', x + (i - (n - 1) / 2) * 1.85, z + D - 0.27, back, { seed: i + 1, size: [1.8, 2.6, 0.5] }); put('rug', 0, -0.3, 0, { kind: 'round', size: Math.min(w, d) * 0.5 }); put('table', 0, -0.3, 0, { size: [1.7, 0.8, 0.9] }); put('lamp', 0.5, -0.4, 0, { kind: 'table', light: light() }, 0.8); put('chair', 0, -1.1, 0); put('sofa', W - 0.75, -D * 0.4, -HALF, { width: 1.25 }) }
  else if (use === 'bedroom') { put('bed', 0.3, D - 1.2, back); put('rug', 0.3, D * 0.05, 0, { size: [2.8, 0.02, 1.7] }); for (const k of [-1, 1]) { put('table', 0.3 + k * 1.35, D - 0.4, 0, { size: [0.6, 0.55, 0.5] }); put('lamp', 0.3 + k * 1.35, D - 0.4, 0, { kind: 'table', light: k > 0 && light() }, 0.55) } put('cupboard', -W * 0.5, -D + 0.36, 0); put('clock', W - 0.35, -D * 0.72, -HALF) }
  else if (use === 'bathroom') { put('bath', W - 1.3, 0, 0.0); put('sink', 0, D - 0.35, back, { size: [1.4, 0.88, 0.6] }); put('painting', 0, D, back, { size: [0.8, 0.9, 0.05], seed: 9, color: INK.steel, up: 1.8 }); put('rug', 0.2, -0.2, 0, { kind: 'round', size: 1.7, color: '#e9f1f2' }); put('cupboard', -W * 0.45, -D + 0.35, 0, { color: '#e6e2d6' }); put('plant', W - 0.5, D - 0.5) }
  else { put('piano', 0.4, D - 0.75, back); put('rug', 0.2, 0, 0, { kind: 'round', size: Math.min(w, d) * 0.55 }); put('sofa', 0.2, -D * 0.55, 0); put('lamp', W - 0.6, -D * 0.55); put('plant', W - 0.6, D - 0.6); put('chair', -W * 0.4, D * 0.4, back * 0.8) }
}
