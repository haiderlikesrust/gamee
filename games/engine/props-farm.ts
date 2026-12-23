import * as THREE from 'three'
import { shade, TAU, type ColorLike, type Vec3 } from './math'
import { pane } from './props-city'
import type { Sculpt } from './sculpt'
import { bar, blade, extrude, INK, kit, plan, plate, rod, sheet, slab, spotMatrix, SURFACES, type Pen } from './surfaces2'

// The farm: buildings, crops in four stages, and what stands in a yard.

const RED = '#c4503e', SOIL = '#7a5238'
export type Crop = 'wheat' | 'corn' | 'carrot' | 'tomato' | 'pumpkin' | 'sunflower'
export const CROPS: readonly Crop[] = ['wheat', 'corn', 'carrot', 'tomato', 'pumpkin', 'sunflower']

let gourd: THREE.BufferGeometry | null = null
/** Ball with ribs: pumpkins, cushions, lanterns. */
function ribbed(s: Sculpt, r: number, squash: number, at: Vec3, color: ColorLike) {
  if (!gourd) { gourd = new THREE.SphereGeometry(1, 18, 7); const p = gourd.getAttribute('position'); for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getX(i), p.getZ(i)), y = p.getY(i), k = (0.78 + 0.22 * Math.abs(Math.cos(a * 4.5))) * (1 - 0.12 * Math.max(0, y)); p.setXYZ(i, p.getX(i) * k, y * (1 - 0.25 * Math.max(0, 1 - Math.hypot(p.getX(i), p.getZ(i)) * 2.4)), p.getZ(i) * k) } gourd.computeVertexNormals() }
  s.geometry(gourd, { at, scale: [r, r * squash, r], color, shade: 0.3 })
}

/** Draws one plant. stage 0 seedling, 1 young, 2 grown, 3 ripe. */
export function crop(s: Sculpt, kind: Crop, stage: number, seed = 1) {
  const g = INK.leaf, st = Math.max(0, Math.min(3, Math.round(stage))), a0 = seed * 2.4
  if (st === 0) { for (let i = 0; i < 2; i++) blade(s, 0.2, 0.11, { turn: a0 + i * Math.PI, lean: 0.5, bend: 0.7, color: '#7cc25a' }); s.cylinder(0.02, 0.012, 0.09, { at: [0, 0.04, 0], color: '#9ccf76', seg: 4, round: 0 }); return }
  const k = [0, 0.45, 0.85, 1][st]!, fan = (n: number, len: number, w: number, lean: number, bend: number, y: number, color: ColorLike = g, off = 0) => { for (let i = 0; i < n; i++) blade(s, len * (0.88 + ((i * 7) % 5) * 0.06), w, { at: [0, y, 0], turn: a0 + off + (i / n) * TAU, lean: lean + (i % 2) * 0.12, bend, color: shade(color, ((i % 3) - 1) * 0.05) }) }
  if (kind === 'wheat') {
    const gold = st === 3 ? '#e6b83e' : st === 2 ? '#b9b94c' : '#83bb55'
    for (let i = 0; i < 8; i++) { const a = a0 + i * 2.356, r = 0.07 + (i % 3) * 0.06, x = Math.sin(a) * r, z = Math.cos(a) * r, h = 0.95 * k * (0.9 + (i % 3) * 0.08); blade(s, h, 0.05, { at: [x, 0, z], turn: a, lean: 0.06, bend: 0.12, color: gold }); if (st > 1) s.geometry(OCTA, { at: [x * 1.9, h * 1.02, z * 1.9], rot: [Math.cos(a) * 0.25, 0, -Math.sin(a) * 0.25], scale: [0.045, 0.16 * k, 0.045], color: shade(gold, 0.05), shade: 0.3 }) }
  } else if (kind === 'corn') {
    s.cylinder(0.05 * k + 0.004, st === 1 ? 0.004 : 0.025, 1.9 * k, { at: [0, 0.95 * k, 0], color: '#7fae4c', seg: 5, round: 0 })
    for (let i = 0; i < (st === 1 ? 5 : 8); i++) blade(s, 0.8 * k * (1 - i * 0.04), 0.12 * k + 0.02, { at: [0, (0.2 + i * 0.19) * k, 0], turn: a0 + i * 2.6, lean: 0.35, bend: 1.05, color: shade('#62a944', (i % 3) * 0.05 - 0.05) })
    if (st > 1) { for (let i = 0; i < 5; i++) blade(s, 0.34, 0.035, { at: [0, 1.86 * k, 0], turn: a0 + i * 1.25, lean: 0.2, bend: 0.5, color: '#d9b45e' }); for (const [i, y] of [0.8, 1.12].entries()) { const a = a0 + i * 2.8 + 0.6; s.group({ at: [Math.sin(a) * 0.05, y * k, Math.cos(a) * 0.05], rot: [0, a, 0] }, () => { if (st === 3) s.capsule(0.07, 0.2, { at: [0, 0.18, 0.09], rot: [0.35, 0, 0], color: '#ffcf3f', seg: 7 }); for (const q of [-1, 1, 0]) blade(s, st === 3 ? 0.3 : 0.4, 0.13, { at: [0, 0, 0.02], turn: q * 1.5, lean: 0.3, bend: q ? -0.1 : 0.5, color: '#8cc055' }) }) } }
  } else if (kind === 'carrot') {
    fan(st === 1 ? 4 : 8, 0.52 * k, 0.09 * k + 0.02, 0.15, 0.8, st === 3 ? 0.1 : 0, '#58b04c'); if (st > 1) fan(4, 0.34 * k, 0.08, 0.05, 0.3, 0.06, '#74c25c', 0.5)
    if (st === 3) s.lathe([[0.02, -0.14], [0.085, 0.02], [0.09, 0.07], [0.05, 0.11], [0, 0.12]], { color: '#f5862e', seg: 8, shade: 0.1 })
  } else if (kind === 'tomato') {
    if (st > 1) rod(s, 0.025, 0.025, 1.15, { at: [0.02, 0.57, -0.05], color: INK.plank, seg: 5 })
    s.cylinder(0.022, 0.004, 0.8 * k, { at: [0, 0.4 * k, 0], color: '#5f9c42', seg: 5, round: 0 })
    for (let i = 0; i < (st === 1 ? 5 : 11); i++) blade(s, 0.36 * k * (1.1 - i * 0.03), 0.2 * k, { at: [0, (0.14 + i * 0.075) * k, 0], turn: a0 + i * 2.4, lean: 0.8, bend: 0.8, color: shade('#4f9f45', (i % 3) * 0.05) })
    if (st > 1) for (let i = 0; i < 6; i++) { const a = a0 + 1 + i * 2.1; s.ball(st === 3 ? 0.085 : 0.05, { at: [Math.sin(a) * 0.2, 0.26 + i * 0.1, Math.cos(a) * 0.2], color: st === 3 ? '#e8432f' : '#9cc24e', seg: 7, rough: 0.35 }) }
  } else if (kind === 'pumpkin') {
    for (let i = 0; i < (st === 1 ? 3 : 6); i++) { const a = a0 + i * (TAU / (st === 1 ? 3 : 6)), r = 0.34 * k; blade(s, 0.34 * k, 0.34 * k, { at: [Math.sin(a) * r * 0.5, 0.01, Math.cos(a) * r * 0.5], turn: a, lean: 0.75, bend: 0.75, color: shade('#559c42', (i % 2) * 0.07) }) }
    if (st > 1) { const r = st === 3 ? 0.31 : 0.15; ribbed(s, r, 0.8, [0.05, r * 0.72, 0.04], st === 3 ? '#f08a2c' : '#8bb14a'); s.cylinder(0.05, 0.03, r * 0.5, { at: [0.05, r * 1.42, 0.04], rot: [0.25, 0, 0.2], color: '#6f8f3c', seg: 5, round: 0 }) }
  } else {
    s.cylinder(0.035 * k + 0.004, st === 1 ? 0.004 : 0.028, 1.6 * k, { at: [0, 0.8 * k, 0], color: '#6a9f45', seg: 5, round: 0 })
    for (let i = 0; i < (st === 1 ? 4 : 6); i++) blade(s, 0.42 * k, 0.24 * k, { at: [0, (0.25 + i * 0.2) * k, 0], turn: a0 + i * 2.4, lean: 0.7, bend: 0.8, color: shade('#57a147', (i % 2) * 0.06) })
    if (st > 1) s.group({ at: [0, 1.6 * k, 0.03], rot: [st === 3 ? 1.25 : 0.6, 0, 0] }, () => { const r = st === 3 ? 0.17 : 0.1; if (st === 3) for (let i = 0; i < 13; i++) blade(s, 0.24, 0.12, { at: [Math.sin((i / 13) * TAU) * r * 0.8, 0.02, Math.cos((i / 13) * TAU) * r * 0.8], turn: (i / 13) * TAU, lean: 1.35, bend: -0.35, color: i % 2 ? '#ffcb2f' : '#ffb81f' }); s.lathe([[0, -0.05], [r, -0.03], [r * 1.02, 0.03], [r * 0.6, 0.07], [0, 0.05]], { color: st === 3 ? '#6b4326' : '#7fae4c', seg: 12 }) })
  }
}
const OCTA = new THREE.OctahedronGeometry(1, 0)

const cropProp = (kind: Crop) => (p: Pen) => { const st = p.num('stage', 3); crop(p.s, kind, st, p.o.seed ?? 1); if (kind === 'pumpkin' && st === 3) p.hit({ kind: 'cylinder', radius: 0.26, height: 0.45, seeThrough: true }) }
/** White crossed boards on a barn door, a gate or a lid. at is the middle. */
function crossed(s: Sculpt, w: number, h: number, at: Vec3, color: ColorLike, t = 0.16) {
  const a = Math.atan2(h, w), l = Math.hypot(w, h) - t
  for (const q of [a, -a]) bar(s, l, t, 0.05, { at: [at[0], at[1], at[2] + 0.02], rot: [0, 0, q], color })
  for (const k of [-1, 1]) { bar(s, w, t, 0.07, { at: [at[0], at[1] + k * (h - t) / 2, at[2] + 0.03], color }); bar(s, t, h, 0.07, { at: [at[0] + k * (w - t) / 2, at[1], at[2] + 0.03], color }) }
}

kit('farm', {
  ...(Object.fromEntries(CROPS.map((c) => [c, cropProp(c)])) as Record<Crop, (p: Pen) => void>),
  barn(p) {
    const { s, flat } = p, [w, h, d] = p.size(9, 8, 11), c = p.main(RED), t = p.trim(INK.white), y = h * 0.5, k = 0.3, y2 = h * 0.82, z = d / 2
    extrude(s, [[-w / 2, 0], [w / 2, 0], [w / 2, y], [w * k, y2], [0, h], [-w * k, y2], [-w / 2, y]], d, { color: c, surface: 'planks', bevel: 0.05 })
    bar(flat, w + 0.2, 0.4, d + 0.2, { at: [0, 0.2, 0], color: INK.stone })
    s.mirror((q) => { slab(s, q * w * 0.54, y - 0.15, q * w * k, y2 + 0.08, 0.24, d + 0.9, { color: '#6a5753', surface: 'roof' }); slab(s, q * (w * k + 0.1), y2, 0, h + 0.1, 0.24, d + 0.9, { color: '#6a5753', surface: 'roof' }) })
    for (const q of [-1, 1]) flat.group({ rot: [0, q < 0 ? Math.PI : 0, 0] }, () => {
      flat.group({ at: [0, 0, z + 0.36] }, () => flat.mirror((m) => { slab(flat, m * w * 0.54, y - 0.12, m * w * k, y2 + 0.06, 0.3, 0.1, { color: t }); slab(flat, m * (w * k + 0.06), y2 + 0.02, 0, h + 0.08, 0.3, 0.1, { color: t }) }))
      for (const m of [-1, 1]) { bar(flat, 1.75, 3.1, 0.12, { at: [m * 0.9, 1.6, z + 0.06], color: shade(c, -0.14), surface: 'planks' }); crossed(flat, 1.75, 3.1, [m * 0.9, 1.6, z + 0.1], t) }
      bar(flat, 4.4, 0.16, 0.16, { at: [0, 3.3, z + 0.14], color: INK.iron }); plate(flat, 1.7, 1.5, 0.1, { at: [0, h * 0.68, z], color: t }); plate(flat, 1.35, 1.15, 0.05, { at: [0, h * 0.68, z + 0.08], color: '#4a2f28' }); crossed(flat, 1.35, 1.15, [0, h * 0.68, z + 0.1], t, 0.09)
      bar(flat, 0.24, y, 0.1, { at: [w / 2 - 0.12, y / 2, z + 0.02], color: t }); bar(flat, 0.24, y, 0.1, { at: [-w / 2 + 0.12, y / 2, z + 0.02], color: t })
    })
    s.mirror((q) => { for (const m of [-1, 0, 1]) flat.group({ rot: [0, q * Math.PI / 2, 0] }, () => pane(flat, 0.9, 0.9, [m * d * 0.28, y * 0.6, w / 2 - 0.01], { frame: t, lit: m === 0 && p.glow })) })
    s.box([1.1, 1, 1.1], { at: [0, h + 0.4, 0], color: t, round: 0.05 }); s.lathe([[0.95, h + 0.9], [0.05, h + 1.6], [0, h + 1.6]], { color: '#6a5753', seg: 4 }); bar(s, 0.05, 0.9, 0.05, { at: [0, h + 2, 0], color: INK.iron }); bar(s, 0.05, 0.05, 0.9, { at: [0, h + 2.1, 0], color: INK.iron }); extrude(s, [[-0.3, -0.2], [0.35, 0], [-0.3, 0.2]], 0.05, { at: [0, h + 2.1, 0.4], rot: [0, -Math.PI / 2, 0], color: INK.iron, bevel: 0.01 })
    p.solid(w, y + 0.6, d).solid(w * 0.62, h * 0.4, d, [0, y + 0.6, 0])
  },
  house(p) {
    const { s, flat } = p, [w, h, d] = p.size(8, 6.4, 6.6), c = p.main(p.rng.pick(['#f0e2c4', '#e9c99a', '#cfe0d6'])), t = p.trim(INK.white), y = h * 0.52, z = d / 2, r = p.palette.main
    s.group({ rot: [0, Math.PI / 2, 0] }, () => { extrude(s, [[-d / 2, 0], [d / 2, 0], [d / 2, y], [0, h], [-d / 2, y]], w, { color: c, surface: 'plaster', bevel: 0.05 }); s.mirror((q) => slab(s, q * d * 0.6, y - (h - y) * 0.2 + 0.1, 0, h + 0.12, 0.26, w + 0.9, { color: r, surface: 'roof' })); for (const e of [-1, 1]) s.group({ at: [0, 0, e * (w / 2 + 0.42)] }, () => flat.group({ rot: [0, Math.PI / 2, 0], at: [e * (w / 2 + 0.42), 0, 0] }, () => flat.mirror((q) => slab(flat, q * d * 0.6, y - (h - y) * 0.2 + 0.1, 0, h + 0.12, 0.3, 0.08, { color: t })))) })
    bar(flat, w + 0.16, 0.5, d + 0.16, { at: [0, 0.25, 0], color: INK.stone })
    const front = (e: number) => flat.group({ rot: [0, e < 0 ? Math.PI : 0, 0] }, () => { for (const x of e > 0 ? [-w * 0.32, w * 0.32] : [-w * 0.28, 0, w * 0.28]) { pane(flat, 1.05, 1.15, [x, y * 0.6, z - 0.01], { frame: t, lit: x < 0 && p.glow, sill: true }); flat.mirror((m) => plate(flat, 0.36, 1.35, 0.08, { at: [x + m * 0.86, y * 0.6, z], color: r })) } })
    front(1); front(-1)
    for (const e of [-1, 1]) flat.group({ rot: [0, e * Math.PI / 2, 0] }, () => { pane(flat, 1, 1.1, [0, y * 0.6, w / 2 - 0.01], { frame: t, lit: e > 0 && p.glow }); pane(flat, 0.8, 0.8, [0, y + (h - y) * 0.4, w / 2 - 0.01], { frame: t, lit: p.glow }) })
    plate(flat, 1.5, 2.45, 0.12, { at: [0, 1.6, z], color: t }); plate(flat, 1.15, 2.1, 0.08, { at: [0, 1.55, z + 0.08], color: r }); plate(flat, 0.6, 0.55, 0.05, { at: [0, 2.05, z + 0.14], color: p.glow, glow: 1.4 }); flat.ball(0.07, { at: [0.4, 1.5, z + 0.18], color: INK.brass, seg: 6, metal: 0.6 })
    // Porch.
    s.box([w * 0.62, 0.36, 1.9], { at: [0, 0.18, z + 0.9], color: INK.plank, surface: 'planks', round: 0.05 }); s.box([1.7, 0.18, 0.5], { at: [0, 0.09, z + 2.05], color: INK.stone, round: 0.05 }); s.group({ at: [0, 2.95, z + 0.95], rot: [0.2, 0, 0] }, () => bar(s, w * 0.68, 0.16, 2.2, { color: r, surface: 'roof' })); s.mirror((q) => { bar(s, 0.16, 2.5, 0.16, { at: [q * w * 0.29, 1.5, z + 1.7], color: t }); bar(s, w * 0.17, 0.09, 0.09, { at: [q * w * 0.205, 1.15, z + 1.72], color: t }); for (let i = 0; i < 4; i++) bar(flat, 0.06, 0.8, 0.06, { at: [q * w * (0.14 + i * 0.042), 0.75, z + 1.72], color: t }) })
    s.box([0.8, 2.4, 0.8], { at: [w * 0.28, h - 0.1, -d * 0.18], color: SURFACES.brick.color, surface: 'brick', round: 0.04 }); s.box([1, 0.2, 1], { at: [w * 0.28, h + 1.1, -d * 0.18], color: INK.stone, round: 0.05 })
    p.solid(w, y + 0.8, d).solid(w, (h - y) * 0.55, d * 0.5, [0, y + 0.8, 0]).hit({ size: [w * 0.62, 0.36, 1.9], at: [0, 0, z + 0.9] }, { kind: 'cylinder', radius: 0.12, height: 2.8, at: [w * 0.29, 0, z + 1.7] }, { kind: 'cylinder', radius: 0.12, height: 2.8, at: [-w * 0.29, 0, z + 1.7] })
  },
  silo(p) {
    const { s, flat } = p, h = p.num('height', 10), r = p.num('radius', 1.9), c = p.main(INK.steel)
    rod(s, r, r, h * 0.8, { at: [0, h * 0.4, 0], color: c, surface: 'metal', seg: 22, shade: 0.2 }); s.lathe([[r * 1.06, h * 0.79], [r * 1.05, h * 0.83], [r * 0.82, h * 0.92], [r * 0.42, h * 0.985], [r * 0.12, h * 1.01], [r * 0.1, h * 1.05], [0, h * 1.055]], { color: p.trim(RED), seg: 22 }); rod(flat, r * 1.05, r * 1.08, 0.4, { at: [0, 0.2, 0], color: INK.stone, seg: 22 })
    for (let i = 1; i < 5; i++) rod(flat, r * 1.025, r * 1.025, 0.12, { at: [0, h * 0.8 * (i / 5), 0], color: shade(c, -0.18), seg: 22 })
    flat.mirror((k) => bar(flat, 0.07, h * 0.78, 0.07, { at: [k * 0.24, h * 0.39 + 0.3, r + 0.16], color: INK.iron })); for (let y = 0.7; y < h * 0.78; y += 0.42) bar(flat, 0.46, 0.05, 0.05, { at: [0, y, r + 0.16], color: INK.iron })
    p.hit({ kind: 'cylinder', radius: r, height: h * 0.95 })
  },
  // Sails turn by themselves: speed is turns per minute.
  windmill(p) {
    const { s, flat } = p, h = p.num('height', 8.5), c = p.main('#f0e6d0'), t = p.trim(RED), y = h * 0.86, z = 1.55
    s.lathe([[2.15, 0], [2.1, 0.5], [1.75, h * 0.45], [1.35, h * 0.78]], { color: c, surface: 'plaster', seg: 12 }); rod(flat, 2.25, 2.2, 0.6, { at: [0, 0.3, 0], color: INK.stone, surface: 'cobble', seg: 12 }); rod(s, 1.5, 1.5, 0.22, { at: [0, h * 0.785, 0], color: INK.dark, seg: 12 })
    s.lathe([[1.45, h * 0.8], [1.3, h * 0.9], [0.75, h * 1.02], [0, h * 1.07]], { color: t, surface: 'roof', seg: 12 }); s.group({ at: [0, y, 0.9], rot: [Math.PI / 2, 0, 0] }, () => rod(s, 0.2, 0.2, 1.2, { color: INK.dark }))
    plate(flat, 1.35, 2.2, 0.2, { at: [0, 1.2, 1.98], rot: [-0.07, 0, 0], color: INK.dark, surface: 'planks' }); for (const [a, q] of [[0.3, 0.42], [2.5, 0.5], [-1.9, 0.6]] as const) { const rr = 2.05 - q * 0.75; flat.group({ rot: [0, a, 0] }, () => pane(flat, 0.6, 0.8, [0, h * q, rr - 0.12], { lit: p.glow })) }
    p.part('sails', [0, y, z], (q) => {
      q.ball(0.32, { at: [0, 0, 0.04], color: t, seg: 10 })
      for (let i = 0; i < 4; i++) q.group({ rot: [0, 0, (i * Math.PI) / 2 + 0.4] }, () => { bar(q, 0.13, h * 0.5, 0.13, { at: [0, h * 0.25, 0], color: INK.dark }); for (let j = 0; j < 5; j++) bar(q, 0.95, 0.06, 0.06, { at: [0.42, h * (0.12 + j * 0.088), 0.02], color: INK.dark }); sheet(q, 0.8, h * 0.36, { at: [0.08, h * 0.115, 0.05], color: INK.paper, surface: 'fabric', seg: 1 }); sheet(q, 0.8, h * 0.36, { at: [0.88, h * 0.115, 0.045], rot: [0, Math.PI, 0], color: INK.paper, surface: 'fabric', seg: 1 }) })
    })
    p.live((q) => { const w = (Number(q.options.speed ?? 5) / 60) * TAU; return (dt) => { q.parts.sails!.rotation.z += dt * w } })
    p.hit({ kind: 'cylinder', radius: 1.95, height: h * 0.8 })
  },
  // One square of soil. wet darkens it.
  plot(p) {
    const [w, , d] = p.size(1, 0.1, 1), c = shade(p.main(SOIL), p.o.wet ? -0.3 : 0), n = Math.max(2, Math.round(w / 0.42))
    bar(p.flat, w - 0.06, 0.08, d - 0.06, { at: [0, 0.04, 0], color: shade(c, -0.1), surface: 'dirt' }); for (let i = 0; i < n; i++) p.flat.loft([-d / 2 + 0.05, -d / 2 + 0.16, d / 2 - 0.16, d / 2 - 0.05].map((z, k) => ({ at: [(i - (n - 1) / 2) * (w / n), 0.07, z] as Vec3, w: (w / n) * (k % 3 ? 0.36 : 0.2), d: k % 3 ? 0.08 : 0.02 })), { color: c, surface: 'dirt', seg: 6 })
  },
  // Long rows, planted when crop is given.
  field(p) {
    const [w, , d] = p.size(8, 0.1, 10), c = p.main(SOIL), rows = Math.max(1, Math.round(w / 1)), gap = w / rows, kind = p.o.crop as Crop | undefined
    bar(p.flat, w, 0.08, d, { at: [0, 0.03, 0], color: shade(c, -0.12), surface: 'dirt' }); for (let i = 0; i < rows; i++) p.flat.loft([-d / 2 + 0.1, -d / 2 + 0.4, d / 2 - 0.4, d / 2 - 0.1].map((z, k) => ({ at: [(i - (rows - 1) / 2) * gap, 0.06, z] as Vec3, w: gap * (k % 3 ? 0.34 : 0.15), d: k % 3 ? 0.16 : 0.03 })), { color: c, surface: 'dirt', seg: 7 })
    if (!kind) return
    if (!CROPS.includes(kind)) throw new Error(`farm/field: crop can be ${CROPS.join(', ')}`)
    const step = kind === 'pumpkin' ? 1.5 : kind === 'wheat' ? 0.6 : 0.85, n = Math.max(1, Math.floor((d - 0.6) / step)), at: THREE.Matrix4[][] = [[], []]
    for (let i = 0; i < rows; i++) for (let j = 0; j < n; j++) at[(i + j) % 2]!.push(spotMatrix((i - (rows - 1) / 2) * gap + p.rng.range(-0.05, 0.05), 0.15, (j - (n - 1) / 2) * step, p.rng.range(-0.5, 0.5) + (j % 2) * 2, p.rng.range(0.88, 1.12)))
    for (const [i, m] of at.entries()) if (m.length) p.many(m, (q) => crop(q, kind, p.num('stage', 3), i + 1))
  },
  hay(p) {
    const { s, flat } = p, c = p.main(SURFACES.hay.color)
    if (p.pick('kind', ['bale', 'round'] as const) === 'round') { s.group({ at: [0, 0.75, 0], rot: [0, 0, Math.PI / 2] }, () => s.lathe([[0, -0.6], [0.5, -0.62], [0.72, -0.56], [0.76, -0.4], [0.76, 0.4], [0.72, 0.56], [0.5, 0.62], [0, 0.6]], { color: c, surface: 'hay', seg: 18 })); flat.mirror((k) => { for (const r of [0.52, 0.3]) flat.torus(r, 0.025, { at: [k * 0.61, 0.75, 0], rot: [0, 0, Math.PI / 2], color: shade(c, -0.18), seg: 14 }) }); p.solid(1.25, 1.45, 1.25); return }
    const n = Math.max(1, Math.round(p.num('stack', 1)))
    let i = 0
    for (let y = 0; i < n; y++) { const row = n <= 2 ? 1 : Math.max(1, Math.min(n - i, 3 - y)); for (let k = 0; k < row; k++, i++) { const x = (k - (row - 1) / 2) * 1.02, turn = y % 2 ? 0.06 : -0.04; s.box([0.94, 0.72, 1.3], { at: [x, 0.36 + y * 0.72, 0], rot: [0, turn, 0], color: shade(c, ((i % 3) - 1) * 0.04), surface: 'hay', round: 0.12, seg: 1 }); for (const z of [-0.36, 0.36]) bar(flat, 0.955, 0.735, 0.05, { at: [x + z * Math.sin(turn), 0.36 + y * 0.72, z], rot: [0, turn, 0], color: '#a8783a' }) } p.solid(row * 1.02 - 0.08, 0.72, 1.3, [0, y * 0.72, 0]) }
  },
  well(p) {
    const { s, flat } = p, c = p.main(INK.stone), t = p.trim(RED)
    s.lathe([[0.95, 0], [1, 0.1], [0.96, 0.78], [1.06, 0.82], [1.06, 0.96], [0.74, 0.96], [0.72, 0.5]], { color: c, surface: 'cobble', seg: 18 }); rod(flat, 0.74, 0.74, 0.05, { at: [0, 0.6, 0], color: INK.water, surface: 'pool', seg: 18 })
    s.mirror((k) => { bar(s, 0.15, 1.9, 0.15, { at: [k * 0.92, 1.65, 0], color: INK.wood, surface: 'wood' }); s.group({ rot: [0, Math.PI / 2, 0] }, () => slab(s, k * 1, 2.3, 0, 3.1, 0.12, 2.5, { color: t, surface: 'roof' })) }); s.group({ at: [0, 2.05, 0], rot: [0, 0, Math.PI / 2] }, () => rod(s, 0.1, 0.1, 1.8, { color: INK.dark })); rod(flat, 0.16, 0.16, 0.5, { at: [0, 2.05, 0], rot: [0, 0, Math.PI / 2], color: INK.straw })
    bar(flat, 0.03, 0.8, 0.03, { at: [0, 1.6, 0.12], color: INK.straw }); s.lathe([[0, 0.95], [0.15, 0.95], [0.2, 1.24], [0.16, 1.24], [0.14, 1.1]], { at: [0, 0, 0.12], color: INK.plank, seg: 10 }); bar(s, 0.07, 0.36, 0.07, { at: [1.05, 1.9, 0], color: INK.iron }); bar(s, 0.22, 0.06, 0.06, { at: [1.14, 1.74, 0], color: INK.iron })
    p.hit({ kind: 'cylinder', radius: 1.02, height: 1 }, { size: [2, 2.1, 0.5], at: [0, 1, 0], seeThrough: true })
  },
  coop(p) {
    const { s, flat } = p, c = p.main(RED), t = p.trim(INK.white)
    for (const x of [-0.95, 0.95]) for (const z of [-0.6, 0.6]) bar(s, 0.14, 0.9, 0.14, { at: [x, 0.4, z], color: INK.wood })
    s.group({ rot: [0, Math.PI / 2, 0] }, () => { extrude(s, [[-0.85, 0.7], [0.85, 0.7], [0.85, 1.75], [0, 2.4], [-0.85, 1.75]], 2.3, { color: c, surface: 'planks', bevel: 0.04 }); s.mirror((k) => slab(s, k * 1.08, 1.6, 0, 2.48, 0.14, 2.75, { color: '#6a5753', surface: 'roof' })) })
    plate(flat, 0.72, 0.8, 0.06, { at: [-0.5, 1.16, 0.85], color: t }); plate(flat, 0.52, 0.64, 0.04, { at: [-0.5, 1.12, 0.89], color: '#3d2a26' }); pane(flat, 0.5, 0.42, [0.55, 1.3, 0.84], { frame: t, lit: p.glow })
    s.group({ at: [-0.5, 0.38, 1.42], rot: [0.62, 0, 0] }, () => { bar(s, 0.5, 0.06, 1.35, { color: INK.plank, surface: 'planks' }); for (let i = 0; i < 5; i++) bar(s, 0.5, 0.05, 0.05, { at: [0, 0.05, -0.5 + i * 0.25], color: INK.dark }) })
    s.box([0.7, 0.5, 0.5], { at: [1.4, 1.05, 0], color: shade(c, -0.1), surface: 'planks', round: 0.03 }); s.group({ at: [1.42, 1.36, 0], rot: [0, 0, -0.35] }, () => bar(s, 0.8, 0.07, 0.6, { color: '#6a5753' }))
    p.solid(2.4, 2.1, 1.7).hit({ kind: 'ramp', size: [0.5, 0.75, 1.1], at: [-0.5, 0, 1.42], turn: Math.PI })
  },
  trough(p) {
    const { s, flat } = p, w = p.num('length', 2.2), c = p.main(INK.wood), food = p.pick('kind', ['water', 'hay'] as const)
    s.mirror((k) => { bar(s, w, 0.42, 0.09, { at: [0, 0.46, k * 0.3], rot: [k * 0.2, 0, 0], color: c, surface: 'planks' }); bar(s, 0.1, 0.55, 0.72, { at: [k * w * 0.46, 0.42, 0], color: shade(c, -0.08), surface: 'planks' }); for (const z of [-0.28, 0.28]) bar(s, 0.12, 0.3, 0.12, { at: [k * w * 0.4, 0.14, z], color: INK.dark }) })
    if (food === 'water') bar(flat, w - 0.12, 0.04, 0.62, { at: [0, 0.56, 0], color: INK.water, surface: 'pool' }); else flat.puff([w * 0.95, 0.5, 0.7], { at: [0, 0.55, 0], color: SURFACES.hay.color, surface: 'hay', detail: 2, seed: 4 })
    p.solid(w, 0.68, 0.72)
  },
  scarecrow(p) {
    const { s, flat } = p, c = p.main(), t = p.trim('#5a7fb0')
    rod(s, 0.06, 0.05, 2.1, { at: [0, 1.05, 0], color: INK.wood, seg: 6 }); s.group({ at: [0, 1.5, 0], rot: [0, 0, Math.PI / 2 + 0.05] }, () => rod(s, 0.045, 0.045, 1.9, { color: INK.wood, seg: 6 }))
    s.loft([{ at: [0, 0.88, 0], w: 0.34, d: 0.2, n: 3 }, { at: [0, 1.2, 0], w: 0.25, d: 0.17, n: 3 }, { at: [0, 1.6, 0], w: 0.3, d: 0.17, n: 3 }], { color: c, surface: 'fabric', seg: 12 }); s.mirror((k) => { s.loft([{ at: [k * 0.2, 1.52, 0], w: 0.12 }, { at: [k * 0.72, 1.49 - k * 0.03, 0], w: 0.15 }], { color: c, surface: 'fabric', seg: 8 }); s.loft([{ at: [k * 0.14, 0.95, 0], w: 0.15 }, { at: [k * 0.17, 0.42, 0.02], w: 0.17 }], { color: t, surface: 'fabric', seg: 8 }); for (let i = 0; i < 5; i++) { blade(flat, 0.22, 0.05, { at: [k * 0.74, 1.49, 0], turn: i * 1.25, lean: 1.2, bend: 0.3, color: INK.straw }); blade(flat, 0.2, 0.05, { at: [k * 0.17, 0.44, 0.02], turn: i * 1.25, lean: 2.6, bend: 0.2, color: INK.straw }) } })
    plate(flat, 0.2, 0.2, 0.03, { at: [0.08, 1.25, 0.165], color: INK.gold, rot: [0, 0, 0.2] })
    s.ball([0.25, 0.27, 0.24], { at: [0, 1.9, 0], color: '#e8d3a2', surface: 'fabric', seg: 12 }); s.lathe([[0.52, 2.02], [0.5, 2.07], [0.25, 2.1], [0.2, 2.36], [0.06, 2.5], [0, 2.5]], { color: INK.straw, surface: 'hay', seg: 14 }); rod(flat, 0.262, 0.25, 0.09, { at: [0, 2.13, 0], color: p.palette.main, seg: 14 })
    flat.mirror((k) => flat.ball([0.035, 0.045, 0.02], { at: [k * 0.09, 1.93, 0.225], color: INK.black, seg: 6 })); extrude(flat, [[-0.04, -0.03], [0.04, -0.03], [0, 0.05]], 0.05, { at: [0, 1.87, 0.24], color: '#d9773c', bevel: 0.01 }); for (let i = -2; i < 3; i++) bar(flat, 0.045, 0.02, 0.02, { at: [i * 0.045, 1.79 + Math.abs(i) * 0.014, 0.215], rot: [0, 0, i * 0.35], color: INK.black })
    p.hit({ kind: 'cylinder', radius: 0.28, height: 2.2 })
  },
  // The deck starts at z 0 and goes out over the water, top at height. Posts go down 3 m.
  pier(p) {
    const { s, flat } = p, w = p.num('width', 2.2), len = p.num('length', 9), y = p.num('height', 0.5), c = p.main(INK.plank), n = Math.round(len / 0.42), posts = Math.max(1, Math.round(len / 2.8))
    for (let i = 0; i < n; i++) bar(s, w + (i % 3) * 0.04, 0.12, (len / n) * 0.88, { at: [0, y - 0.06, (i + 0.5) * (len / n)], rot: [0, ((i * 7) % 5 - 2) * 0.006, 0], color: shade(c, ((i * 5) % 4 - 1.5) * 0.05), surface: 'planks' })
    s.mirror((k) => { bar(s, 0.16, 0.16, len, { at: [k * w * 0.36, y - 0.2, len / 2], color: INK.dark }); for (let i = 0; i <= posts; i++) { const z = 0.3 + (i / posts) * (len - 0.6); rod(s, 0.12, 0.11, 3.7 + y, { at: [k * (w / 2 + 0.04), y / 2 - 1.5 + 0.35, z], color: INK.dark, surface: 'bark', seg: 8 }); rod(flat, 0.135, 0.135, 0.1, { at: [k * (w / 2 + 0.04), y + 0.42, z], color: INK.white, seg: 8 }) } })
    p.solid(w + 0.1, 0.24, len, [0, y - 0.24, len / 2])
  },
  boat(p) {
    const { s, flat } = p, L = 1.7, c = p.main(), t = p.trim(INK.white)
    const ring = (z: number, w: number, y0: number, y1: number) => [[-w, y1], [-w * 0.78, y0 + 0.1], [0, y0], [w * 0.78, y0 + 0.1], [w, y1]].map(([x, y]) => [x!, y!, z] as Vec3)
    const rows = [ring(-L, 0.45, 0.1, 0.62), ring(-L * 0.5, 0.66, 0.02, 0.55), ring(L * 0.25, 0.68, 0, 0.55), ring(L * 0.75, 0.42, 0.08, 0.64), ring(L * 1.08, 0.05, 0.3, 0.8)], pos: number[] = []
    const quad = (a: Vec3, b: Vec3, q: Vec3, d: Vec3) => pos.push(...a, ...b, ...q, ...a, ...q, ...d)
    const inner = (v: Vec3): Vec3 => [v[0] * 0.88, v[1] + 0.07 * (1 - Math.abs(v[0])), v[2] * 0.95]
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { quad(rows[i]![j]!, rows[i]![j + 1]!, rows[i + 1]![j + 1]!, rows[i + 1]![j]!); quad(inner(rows[i]![j]!), inner(rows[i + 1]![j]!), inner(rows[i + 1]![j + 1]!), inner(rows[i]![j + 1]!)) }
    const b = rows[0]!; for (let j = 1; j < 4; j++) { pos.push(...b[0]!, ...b[j + 1]!, ...b[j]!); pos.push(...inner(b[0]!), ...inner(b[j]!), ...inner(b[j + 1]!)) }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); s.geometry(g, { color: c, surface: 'wood', shade: 0.25 }); g.dispose()
    s.mirror((k) => { for (let i = 0; i < 4; i++) { const a = rows[i]![k < 0 ? 0 : 4]!, e = rows[i + 1]![k < 0 ? 0 : 4]!, dx = e[0] - a[0], dy = e[1] - a[1], dz = e[2] - a[2]; bar(s, 0.11, 0.09, Math.hypot(dx, dz) + 0.05, { at: [(a[0] + e[0]) / 2 * 0.96, (a[1] + e[1]) / 2 + 0.02, (a[2] + e[2]) / 2], rot: [-Math.atan2(dy, dz), Math.atan2(dx, dz), 0], color: t }) } }); bar(s, 0.86, 0.09, 0.09, { at: [0, 0.64, -L], color: t })
    for (const z of [-0.75, 0.35]) bar(s, 1.16, 0.07, 0.3, { at: [0, 0.4, z], color: INK.plank, surface: 'planks' })
    flat.mirror((k) => { flat.group({ at: [k * 0.2, 0.5, -0.1], rot: [0, k * 0.12, 0] }, () => { flat.group({ rot: [Math.PI / 2, 0, 0] }, () => rod(flat, 0.03, 0.03, 1.7, { color: INK.wood, seg: 6 })); bar(flat, 0.2, 0.03, 0.55, { at: [0, 0, 1], color: t }) }) })
    p.solid(1.1, 0.5, L * 2)
  },
  // Walk-in glass house with an open door side at +Z.
  greenhouse(p) {
    const { s, flat } = p, [w, h, d] = p.size(4.6, 3.4, 7), c = p.trim(INK.white), y = h * 0.6, glass = '#bfe6e2', n = Math.round(d / 1.75)
    s.mirror((k) => { bar(s, 0.24, 0.5, d, { at: [k * w / 2, 0.25, 0], color: SURFACES.brick.color, surface: 'brick' }); bar(s, 0.05, y - 0.5, d, { at: [k * w / 2, 0.5 + (y - 0.5) / 2, 0], color: glass, surface: 'glass', rough: 0.08 }); slab(s, k * (w / 2 + 0.1), y - 0.04, 0, h, 0.05, d + 0.1, { color: glass, surface: 'glass', rough: 0.08 }); for (let i = 0; i <= n; i++) { const z = -d / 2 + (i / n) * d; bar(flat, 0.1, y, 0.1, { at: [k * w / 2, y / 2, z], color: c }); s.group({ at: [0, 0, z] }, () => slab(s, k * (w / 2 + 0.1), y, 0, h + 0.03, 0.1, 0.1, { color: c })) } bar(s, 0.14, 0.1, d + 0.1, { at: [k * w / 2, y, 0], color: c }) })
    bar(s, 0.14, 0.14, d + 0.2, { at: [0, h + 0.03, 0], color: c })
    extrude(s, [[-w / 2, 0.5], [w / 2, 0.5], [w / 2, y], [0, h], [-w / 2, y]], 0.05, { at: [0, 0, -d / 2], color: glass, surface: 'glass', rough: 0.08, bevel: 0 }); bar(s, w, 0.5, 0.24, { at: [0, 0.25, -d / 2], color: SURFACES.brick.color, surface: 'brick' })
    const dw = 1.6, side = (w - dw) / 2; s.mirror((k) => { bar(s, side, 0.5, 0.24, { at: [k * (dw / 2 + side / 2), 0.25, d / 2], color: SURFACES.brick.color, surface: 'brick' }); const x0 = k * w / 2, x1 = k * dw / 2, top = y + (h - y) * (side / (w / 2)), out: [number, number][] = [[x0, 0.5], [x1, 0.5], [x1, top], [x0, y]]; extrude(s, k > 0 ? out.reverse() : out, 0.05, { at: [0, 0, d / 2], color: glass, surface: 'glass', rough: 0.08, bevel: 0 }); bar(s, 0.12, 2.5, 0.12, { at: [k * dw / 2, 1.25, d / 2], color: c }) }); bar(s, dw, 0.12, 0.12, { at: [0, 2.5, d / 2], color: c })
    if (p.o.empty !== true) s.mirror((k) => { bar(flat, 0.95, 0.1, d - 1.2, { at: [k * (w / 2 - 0.7), 0.82, -0.2], color: INK.plank, surface: 'planks' }); for (let i = 0; i < 3; i++) for (const q of [-0.35, 0.35]) bar(flat, 0.09, 0.78, 0.09, { at: [k * (w / 2 - 0.7) + q, 0.39, (i - 1) * (d - 1.6) / 2 - 0.2], color: INK.dark }); for (let i = 0; i < 5; i++) { const z = (i - 2) * (d - 1.8) / 4 - 0.2, x = k * (w / 2 - 0.7); flat.lathe([[0.12, 0.87], [0.17, 1.1], [0, 1.1]], { at: [x, 0, z], color: '#c8683f', seg: 8 }); flat.group({ at: [x, 1.08, z], scale: 0.7 }, () => crop(flat, (i + k) % 3 ? 'tomato' : 'carrot', 2, i + 1)) } })
    p.solid(0.24, y, d, [-w / 2, 0, 0]).solid(0.24, y, d, [w / 2, 0, 0]).solid(w, y, 0.24, [0, 0, -d / 2]).hit({ size: [side, y, 0.24], at: [-(dw + side) / 2, 0, d / 2] }, { size: [side, y, 0.24], at: [(dw + side) / 2, 0, d / 2] }, { size: [w, 0.2, d], at: [0, y + 0.3, 0], seeThrough: true })
    if (p.o.empty !== true) p.hit({ size: [0.95, 0.9, d - 1.2], at: [w / 2 - 0.7, 0, -0.2], seeThrough: true }, { size: [0.95, 0.9, d - 1.2], at: [-w / 2 + 0.7, 0, -0.2], seeThrough: true })
  },
  // A field gate that swings open. Fits a gap of its width in world.fence().
  gate(p) {
    const { s } = p, w = p.num('width', 2.6), h = 1.15, c = p.main(INK.plank)
    s.mirror((k) => { bar(s, 0.24, h + 0.35, 0.24, { at: [k * (w / 2 + 0.12), (h + 0.35) / 2, 0], color: INK.dark, surface: 'wood' }); plate(s, 0.3, 0.3, 0.08, { at: [k * (w / 2 + 0.12), h + 0.35, 0], rot: [-Math.PI / 2, 0, 0], color: p.trim(INK.white) }) })
    p.part('gate', [-w / 2, 0, 0], (q) => { for (const y of [0.22, 0.55, 0.88, 1.1]) bar(q, w - 0.06, 0.13, 0.07, { at: [w / 2, y, 0], color: shade(c, y * 0.08 - 0.05), surface: 'planks' }); for (const x of [0.08, w - 0.1]) bar(q, 0.13, 1.05, 0.1, { at: [x, 0.62, 0], color: c }); bar(q, Math.hypot(w - 0.2, 0.8), 0.1, 0.05, { at: [w / 2, 0.66, 0.05], rot: [0, 0, Math.atan2(0.8, w - 0.2)], color: shade(c, -0.1) }) }, [{ size: [w - 0.05, 1.2, 0.14], at: [w / 2, 0, 0], seeThrough: true }])
    p.swing(0.6, (k, q) => { q.parts.gate!.rotation.y = -k * 1.75 }); p.hit({ size: [0.24, 1.4, 0.24], at: [w / 2 + 0.12, 0, 0] }, { size: [0.24, 1.4, 0.24], at: [-w / 2 - 0.12, 0, 0] })
  },
  cart(p) {
    const { s, flat } = p, c = p.main(INK.wood), load = p.pick('kind', ['empty', 'hay', 'pumpkins'] as const)
    bar(s, 1.5, 0.1, 2.3, { at: [0, 0.75, 0], color: c, surface: 'planks' }); s.mirror((k) => { for (const y of [0.92, 1.14]) bar(s, 0.07, 0.17, 2.3, { at: [k * 0.76 + k * (y - 0.9) * 0.3, y, 0], color: shade(c, 0.06), surface: 'planks' }); bar(s, 0.09, 0.09, 1.6, { at: [k * 0.5, 0.62, 1.8], rot: [0.18, 0, 0], color: INK.dark }) }); bar(s, 1.5, 0.4, 0.08, { at: [0, 1, -1.14], color: shade(c, 0.03), surface: 'planks' })
    s.mirror((k) => s.group({ at: [k * 0.92, 0.55, -0.25], rot: [0, k * Math.PI / 2, 0] }, () => { s.torus(0.5, 0.055, { rot: [Math.PI / 2, 0, 0], color: INK.dark, seg: 14 }); s.group({ rot: [Math.PI / 2, 0, 0] }, () => rod(s, 0.12, 0.1, 0.22, { color: INK.iron })); for (let i = 0; i < 4; i++) bar(s, 0.06, 0.98, 0.05, { rot: [0, 0, i * Math.PI / 4], color: INK.wood }) }))
    if (load === 'hay') s.puff([1.6, 1.1, 2.2], { at: [0, 1.15, 0], color: SURFACES.hay.color, surface: 'hay', detail: 2, seed: 7 }); if (load === 'pumpkins') for (let i = 0; i < 6; i++) ribbed(s, 0.32, 0.8, [((i % 2) - 0.5) * 0.7, 1.05 + (i > 3 ? 0.3 : 0), (i % 3 - 1) * 0.68], i % 2 ? '#f08a2c' : '#e87a2a')
    p.solid(1.7, 1.25, 2.4)
  },
  hive(p) {
    const { s, flat } = p, c = p.main(INK.straw)
    for (const x of [-0.26, 0.26]) for (const z of [-0.26, 0.26]) bar(s, 0.08, 0.5, 0.08, { at: [x, 0.25, z], color: INK.dark }); bar(s, 0.85, 0.1, 0.85, { at: [0, 0.53, 0], color: INK.wood, surface: 'planks' })
    for (let i = 0; i < 5; i++) s.torus([0.33, 0.35, 0.31, 0.24, 0.13][i]!, 0.085, { at: [0, 0.65 + i * 0.13, 0], color: shade(c, (i % 2) * 0.06), surface: 'hay', seg: 12 }); s.ball(0.12, { at: [0, 1.24, 0], color: c, seg: 8 }); flat.ball([0.09, 0.07, 0.05], { at: [0, 0.68, 0.41], color: '#4a3020', seg: 8 })
    p.hit({ kind: 'cylinder', radius: 0.45, height: 1.3 })
  },
  mailbox(p) {
    const { s, flat } = p, c = p.main()
    bar(s, 0.11, 1.05, 0.11, { at: [0, 0.52, 0], color: INK.wood }); s.group({ at: [0, 1.05, 0] }, () => { extrude(s, [[-0.17, 0], [0.17, 0], [0.17, 0.17], [0.12, 0.29], [0, 0.34], [-0.12, 0.29], [-0.17, 0.17]], 0.55, { color: c, bevel: 0.02 }); s.ball(0.03, { at: [0, 0.18, 0.29], color: INK.brass, seg: 6 }); bar(s, 0.03, 0.26, 0.05, { at: [0.19, 0.24, 0.05], color: INK.red }); bar(s, 0.03, 0.09, 0.14, { at: [0.19, 0.33, 0.1], color: INK.red }) })
    p.hit({ kind: 'cylinder', radius: 0.18, height: 1.35 })
  },
})

// ---- The farm yard ----------------------------------------------------------

plan('farm', (b) => {
  const { rng, world } = b, S = b.size / 90, px = 26 * S, pz = 24 * S, pr = 12 * S
  // Flat where people work, a pond in one corner, hills all around.
  const pond = (x: number, z: number) => Math.hypot(x - px, (z - pz) * 1.2) / pr
  b.land({ height: (x, z) => { const q = pond(x, z), out = Math.max(0, Math.max(Math.abs(x), Math.abs(z)) / (b.size / 2) - 1); return -1.9 * smoothAt(1.12, 0.6, q) + out * out * 26 + smoothAt(0, 0.4, out) * (Math.sin(x * 0.07) * Math.cos(z * 0.06) + 1) * 2.2 }, paint: (x, z, y) => (pond(x, z) < 1.14 && y > -1.2 ? '#cdb184' : y < -1 ? '#9a8a64' : PATHS.some(([x0, z0, x1, z1]) => x > x0 * S && x < x1 * S && z > z0 * S && z < z1 * S) ? '#b98f63' : null) })
  world.water({ size: [pr * 2.5, pr * 2.3], at: b.at(px, pz, -0.55), color: '#4fb0c8', wave: 0.5 })
  for (const [x0, z0, x1, z1] of PATHS) { const along = z1 - z0 > x1 - x0, mx = ((x0 + x1) / 2) * S, mz = ((z0 + z1) / 2) * S; b.road(along ? mx : x0 * S, along ? z0 * S : mz, along ? mx : x1 * S, along ? z1 * S : mz, (along ? x1 - x0 : z1 - z0) * S) }
  const put = (list: string, name: string, x: number, z: number, turn = 0, o = {}, r = 0) => { const q = b.keepProp(list, name, x * S, z * S, turn, o); if (r) b.reserve(x * S - r, z * S - r, x * S + r, z * S + r); return q }
  put('buildings', 'farm/barn', -25, 15, Math.PI / 2, {}, 7); b.spot('doors', 'barn', -25 * S + 7.5, 15 * S, Math.PI / 2)
  put('buildings', 'farm/house', -20, -20, Math.PI / 2, {}, 6); b.spot('doors', 'house', -20 * S + 6.6, -20 * S, Math.PI / 2)
  put('buildings', 'farm/silo', -31, 25, 0, {}, 3); put('buildings', 'farm/windmill', 33, -33, -2.4, {}, 4); put('buildings', 'farm/greenhouse', -34, -4, Math.PI / 2, {}, 5); b.spot('doors', 'greenhouse', -34 * S + 5, -4 * S, Math.PI / 2)
  put('yard', 'farm/coop', -10, 31, Math.PI, {}, 2.4); put('yard', 'farm/well', -10, -9, 0.4, {}, 1.8); put('yard', 'farm/cart', -13, 14, 0.7, { kind: 'pumpkins' }, 2); put('yard', 'farm/hay', -12, 21.5, 0.2, { stack: 6 }, 2.2); put('yard', 'farm/hay', -8, 24, 1, { kind: 'round' }, 1.4); put('yard', 'farm/scarecrow', 14, -13.4, Math.PI, {}); put('yard', 'farm/mailbox', -9, -25, Math.PI / 2, {}); put('yard', 'farm/hive', -31, -27, 0.5, {}, 1); put('yard', 'farm/hive', -29, -29, 0.9, {}, 1)
  // Fields: planted ones to look at, empty plots for the game.
  const beds: [number, number, Crop, number][] = [[12, -30, 'wheat', 3], [22, -30, 'corn', 3], [12, -18, 'sunflower', 3], [22, -18, 'pumpkin', 3]]
  for (const [x, z, c, st] of beds) { put('fields', 'farm/field', x, z, 0, { size: [8, 9], crop: b.options.crops === false ? undefined : c, stage: st }); b.reserve(x * S - 4.4, z * S - 5, x * S + 4.4, z * S + 5); b.spot('fields', c, x * S, z * S, 0, 0.15, [8, 9]) }
  for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) { const x = 9 * S + i * 1.5, z = -4 * S + j * 1.5; b.prop('farm/plot', x, z, 0, { size: 1.4 }); b.spot('plots', `plot ${i},${j}`, x, z, 0, 0.12, [1.4, 1.4]) } b.reserve(9 * S - 1, -4 * S - 1, 9 * S + 8.6, -4 * S + 5.6)
  // The animals' meadow.
  const [x0, z0, x1, z1] = [-6 * S, 12 * S, 12 * S, 34 * S], mid = (z0 + z1) / 2
  for (const [a, c] of [[[x0, z0], [x1, z0]], [[x0, z1], [x1, z1]], [[x1, z0], [x1, z1]], [[x0, z0], [x0, mid - 1.55]], [[x0, mid + 1.55], [x0, z1]]] as const) world.fence({ from: [a[0] + b.o[0], a[1] + b.o[2]], to: [c[0] + b.o[0], c[1] + b.o[2]], y: b.o[1], color: INK.plank })
  b.keepProp('gates', 'farm/gate', x0, mid, Math.PI / 2); b.spot('meadow', 'meadow', (x0 + x1) / 2, mid, 0, 0, [x1 - x0 - 2, z1 - z0 - 2]); b.prop('farm/trough', x1 - 3, z0 + 1.2, 0); b.prop('farm/trough', x0 + 5, z1 - 1.2, 0, { kind: 'hay' }); b.reserve(x0, z0, x1, z1)
  const pierZ = pz, pierX = px - pr * 1.12
  b.keepProp('pier', 'farm/pier', pierX - 1, pierZ, Math.PI / 2, { height: 0.35, length: 9 * S }); b.spot('fishing', 'pier end', pierX + 7.2 * S, pierZ, Math.PI / 2, 0.35); b.prop('farm/boat', px + 1, pz + 5 * S, 1.2, {}, -0.72); b.reserve(px - pr * 1.25, pz - pr * 1.1, px + pr * 1.25, pz + pr * 1.1)
  for (let i = 0; i < 26; i++) { const a = rng.range(0, TAU), k = rng.range(0.92, 1.06); world.piece('reed', (s) => { for (let j = 0; j < 5; j++) blade(s, rng.range(0.7, 1.3), 0.07, { at: [rng.range(-0.3, 0.3), 0, rng.range(-0.3, 0.3)], turn: rng.range(0, TAU), lean: 0.12, bend: 0.25, color: '#7fae58' }) }, [], { at: [px + Math.sin(a) * pr * k + b.o[0], b.y(px + Math.sin(a) * pr * k, pz + Math.cos(a) * pr * k / 1.2), pz + Math.cos(a) * pr * k / 1.2 + b.o[2]] }) }
  b.spawn(-4 * S, -14 * S, 0)
  for (const [n, x, z, t] of [['yard', -14, 4, 0], ['lane', 2, 2, 0], ['orchard', -36, 34, 2], ['field', 17, -11, 0], ['pond', 9, 8.5, 0], ['road', 0, -38, 0], ['mill', 28, -28, 0]] as const) b.spot('spawns', n, x * S, z * S, t)
  for (let i = 0; i < 6; i++) { const x = -38 + (i % 3) * 5.5, z = 33 + Math.floor(i / 3) * 6; if (x * S < -b.size / 2 + 2 || z * S > b.size / 2 - 2) continue; world.tree({ at: b.at(x * S, z * S), height: 4.4, seed: i + 1 }); b.reserve(x * S - 1.4, z * S - 1.4, x * S + 1.4, z * S + 1.4) }
  const inside = b.size / 2
  b.scatter('tree', 60, b.size * 0.75, { gap: 4.5, scale: [0.9, 1.5], shadow: false, avoid: (x, z) => Math.max(Math.abs(x), Math.abs(z)) < inside - 1 }); b.scatter('bush', 26, inside, { gap: 3, collide: false }); b.scatter('flower', 70, inside, { gap: 1.2 })
  b.grass(1500, inside, undefined, '#6fb24c'); world.horizon({ kind: 'hills', distance: b.size * 0.75 + 70, height: 30, color: '#7fae72' })
})
const PATHS: readonly (readonly [number, number, number, number])[] = [[-6, -45, -2, 11], [-18, 0.5, 8, 4.5], [-17, -22, -5, -18], [-17, 5, -14, 17]]
const smoothAt = (a: number, c: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (c - a))); return t * t * (3 - 2 * t) }
