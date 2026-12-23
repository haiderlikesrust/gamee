import * as THREE from 'three'
import { shade, TAU, type ColorLike, type Rng, type Vec3 } from './math'
import type { Sculpt } from './sculpt'
import { bar, extrude, fire, harm, INK, kit, plan, plate, rod, SURFACES, type Builder, type Pen } from './surfaces2'

// The dungeon: doors, traps, treasure and light. Stone follows the world's
// dungeon colour, cloth and gems follow the theme.

const STONE = SURFACES.dungeon.color, HALF = Math.PI / 2
const iron = { color: INK.iron, metal: 0.35, rough: 0.5 } as const

/** Pointed arch outline of a doorway, from the left foot round to the right one. */
function archLine(w: number, h: number, n = 7): [number, number][] {
  const out: [number, number][] = [[-w / 2, 0]], spring = h - w * 0.55
  for (let i = 0; i <= n; i++) { const a = Math.PI - (i / n) * Math.PI; out.push([Math.cos(a) * w * 0.5, spring + Math.sin(a) ** 0.85 * w * 0.55]) }
  out.push([w / 2, 0])
  return out
}
/** Stone frame of a door: posts, arch and keystone. */
function frame(p: Pen, w: number, h: number, c: ColorLike) {
  const { s } = p, spring = h - w * 0.55
  s.mirror((k) => { s.box([0.42, spring, 0.7], { at: [k * (w / 2 + 0.2), spring / 2, 0], color: c, surface: 'dungeon', round: 0.06 }); s.box([0.56, 0.3, 0.84], { at: [k * (w / 2 + 0.2), 0.15, 0], color: shade(c, -0.08), surface: 'dungeon', round: 0.05 }); p.solid(0.42, h + 0.3, 0.7, [k * (w / 2 + 0.21), 0, 0]) })
  const n = 7
  for (let i = 0; i < n; i++) { const a = Math.PI * ((i + 0.5) / n), r = w * 0.5 + 0.2; s.box([0.42, (Math.PI * r) / n + (i === 3 ? 0.06 : 0.02), i === 3 ? 0.86 : 0.72], { at: [Math.cos(a) * r, spring + Math.sin(a) * (w * 0.55 + 0.2) - 0.02, 0], rot: [0, 0, a], color: shade(c, i === 3 ? 0.12 : (i % 2) * 0.06), surface: 'dungeon', round: 0.05 }) }
  p.hit({ size: [w + 0.8, 0.5, 0.7], at: [0, h, 0] })
}
const flame = (p: Pen, size: number, at: Vec3, spread?: number) => { fire(p.s, size, at, { color: p.o.flame as ColorLike | undefined, core: p.o.flame ? shade(p.o.flame as ColorLike, 0.35) : undefined, spread }); p.lamp([at[0], at[1] + size * 0.8, at[2]], 16, 14, (p.o.flame as ColorLike | undefined) ?? '#ff9a3c') }

/** What lies on the floor. Kept small so rooms can be full of it. */
const skull = (s: Sculpt, r: number, at: Vec3, rot: Vec3 = [0, 0, 0]) => s.group({ at, rot }, () => { s.ball([r, r * 0.92, r * 1.08], { at: [0, r, 0], color: INK.bone, seg: 9 }); s.box([r * 1.1, r * 0.5, r * 0.8], { at: [0, r * 0.32, r * 0.5], color: shade(INK.bone, -0.05), round: r * 0.16 }); s.mirror((k) => s.ball([r * 0.27, r * 0.3, r * 0.14], { at: [k * r * 0.4, r * 0.98, r * 0.92], color: '#3a3434', seg: 6 })) })
const bone = (s: Sculpt, len: number, at: Vec3, turn: number, tilt = 0) => s.group({ at, rot: [0, turn, tilt] }, () => { s.group({ rot: [0, 0, HALF] }, () => rod(s, 0.035, 0.035, len, { color: INK.bone, seg: 6 })); for (const k of [-1, 1]) for (const z of [-0.035, 0.035]) s.geometry(STUD, { at: [k * len * 0.5, 0, z], scale: 0.05, color: INK.bone }) })

kit('dungeon', {
  // Double door in a stone arch. open() swings both halves away from +Z.
  door(p) {
    const w = p.num('width', 2.2), h = p.num('height', 3.2), c = p.main(INK.dark), line = archLine(w - 0.06, h - 0.04)
    frame(p, w, h, p.trim(STONE))
    const leaf = (k: 1 | -1) => (s: Sculpt) => {
      const pts = line.filter(([x]) => x * k > -0.001).map(([x, y]) => [x - (k * w) / 2, y] as [number, number]), top = Math.max(...pts.map((q) => q[1])), edge = -(k * w) / 2 + k * 0.015
      const out: [number, number][] = k > 0 ? [[edge, 0], [edge, top], ...pts] : [...pts, [edge, top], [edge, 0]]
      extrude(s, out.reverse(), 0.16, { color: c, surface: 'planks', bevel: 0.02 })
      for (const y of [0.5, h * 0.56]) { bar(s, w / 2 - 0.12, 0.15, 0.22, { at: [-k * (w / 4 - 0.04), y, 0], ...iron }); for (let i = 0; i < 3; i++) s.geometry(STUD, { at: [-k * (0.16 + i * (w / 2 - 0.36) / 2), y, 0], scale: [0.045, 0.045, 0.14], color: INK.steel }) }
      s.group({ at: [-k * (w / 2 - 0.2), h * 0.36, 0.14] }, () => s.torus(0.11, 0.025, { rot: [HALF, 0, 0], color: INK.brass, metal: 0.6, rough: 0.35, seg: 12 }))
    }
    const hits = (k: 1 | -1) => [{ size: [w / 2 - 0.02, h, 0.18] as Vec3, at: [(-k * w) / 4, 0, 0] as Vec3 }]
    p.part('left', [-w / 2, 0, 0], leaf(-1), hits(-1)).part('right', [w / 2, 0, 0], leaf(1), hits(1))
    p.swing(0.8, (k, q) => { q.parts.left!.rotation.y = k * 1.65; q.parts.right!.rotation.y = -k * 1.65 })
  },
  // Iron bars that sink into the floor.
  gate(p) {
    const w = p.num('width', 2.6), h = p.num('height', 3.4), n = Math.max(4, Math.round(w / 0.4))
    frame(p, w, h, p.main(STONE))
    p.part('bars', [0, 0, 0], (s) => { for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * (w / n), top = Math.min(h, h - w * 0.55 + Math.sqrt(Math.max(0, 1 - (x / (w / 2)) ** 2)) * w * 0.55); bar(s, 0.09, top - 0.2, 0.09, { at: [x, top / 2 + 0.1, 0], ...iron }); s.geometry(SPIKE, { at: [x, 0.12, 0], rot: [Math.PI, 0, 0], scale: [0.08, 0.2, 0.08], color: INK.steel, metal: 0.4 }) } for (let y = 0.7; y < h - w * 0.4; y += 0.75) bar(s, w - 0.06, 0.09, 0.13, { at: [0, y, 0], ...iron }) }, [{ size: [w - 0.02, h - 0.1, 0.16], seeThrough: true }])
    p.swing(1, (k, q) => { q.parts.bars!.position.y = -k * (h + 0.1) })
  },
  // Treasure chest. Pass glow: false for an empty one.
  chest(p) {
    const { s, flat } = p, c = p.main(INK.wood), t = p.trim(INK.brass), gold = { color: t, metal: 0.55, rough: 0.35 }
    s.box([1.1, 0.5, 0.72], { at: [0, 0.27, 0], color: c, surface: 'planks', round: 0.03 }); for (const x of [-0.42, 0, 0.42]) bar(s, x ? 0.12 : 0.0001, 0.54, 0.76, { at: [x, 0.28, 0], ...gold }); bar(flat, 1.14, 0.09, 0.77, { at: [0, 0.06, 0], ...gold }); bar(flat, 1.14, 0.07, 0.77, { at: [0, 0.5, 0], ...gold })
    if (p.o.glow !== false) { flat.puff([0.92, 0.3, 0.54], { at: [0, 0.5, 0], color: INK.gold, glow: 0.3, metal: 0.4, rough: 0.35, detail: 1, seed: 3 }); flat.geometry(STUD, { at: [0.2, 0.66, 0.08], scale: 0.1, color: p.palette.main, glow: 0.6 }); flat.geometry(STUD, { at: [-0.22, 0.65, 0.05], scale: 0.085, color: INK.red, glow: 0.6 }) } else bar(flat, 0.98, 0.02, 0.6, { at: [0, 0.54, 0], color: '#2c2320' })
    p.part('lid', [0, 0.54, -0.36], (q) => {
      const arc = (r: number) => Array.from({ length: 7 }, (_, i) => [Math.cos((i / 6) * Math.PI) * r, Math.sin((i / 6) * Math.PI) * r * 0.86] as [number, number])
      q.group({ at: [0, 0, 0.36], rot: [0, HALF, 0] }, () => { extrude(q, arc(0.36), 1.1, { color: c, surface: 'planks', bevel: 0.02 }); for (const x of [-0.42, 0.42]) extrude(q, arc(0.385), 0.12, { at: [0, 0, x], ...gold, bevel: 0.015 }) })
      q.box([0.2, 0.26, 0.08], { at: [0, 0, 0.74], ...gold, round: 0.03 }); q.geometry(STUD, { at: [0, 0, 0.785], scale: [0.035, 0.05, 0.02], color: INK.black })
    })
    p.swing(0.5, (k, q) => { q.parts.lid!.rotation.x = -k * 1.9 }); p.solid(1.12, 0.86, 0.74).lamp([0, 0.9, 0.1], 5, 5)
  },
  // Wall torch: at is the wall, the flame leans to +Z. height is where it hangs.
  torch(p) {
    const { s } = p, y = p.num('height', 1.9)
    plate(s, 0.2, 0.46, 0.06, { at: [0, y - 0.1, 0], ...iron }); s.tube([[0, y - 0.2, 0.04], [0, y - 0.24, 0.16], [0, y - 0.1, 0.2]], 0.03, { ...iron, seg: 5, steps: 4 }); s.group({ at: [0, y, 0.22], rot: [0.22, 0, 0] }, () => { rod(s, 0.05, 0.07, 0.62, { at: [0, -0.1, 0], color: INK.wood, surface: 'wood', seg: 7 }); s.lathe([[0.07, 0.12], [0.13, 0.2], [0.12, 0.3], [0, 0.3]], { ...iron, seg: 8 }) })
    flame(p, 0.5, [0, y + 0.24, 0.28], 0.14)
  },
  brazier(p) {
    const { s } = p, c = p.main(INK.iron), h = p.num('height', 1)
    s.lathe([[0.16, h * 0.7], [0.42, h * 0.8], [0.5, h], [0.44, h], [0.36, h * 0.86], [0, h * 0.84]], { color: c, metal: 0.35, rough: 0.5, seg: 12 }); s.torus(0.48, 0.04, { at: [0, h, 0], color: p.trim(INK.brass), metal: 0.5, seg: 12 })
    for (let i = 0; i < 3; i++) s.group({ rot: [0, (i / 3) * TAU, 0] }, () => s.tube([[0, h * 0.76, 0.2], [0, h * 0.4, 0.16], [0, 0.03, 0.42]], 0.04, { color: c, seg: 5, steps: 4 })); for (let i = 0; i < 5; i++) s.rock(0.2, { at: [Math.sin(i * 1.3) * 0.22, h * 0.95, Math.cos(i * 1.3) * 0.22], seed: i + 1, color: i % 2 ? '#ff7a2a' : '#4a3430', glow: i % 2 ? 2 : 0, detail: 0 })
    flame(p, 0.85, [0, h * 0.94, 0], 0.2); p.hit({ kind: 'cylinder', radius: 0.46, height: h })
  },
  altar(p) {
    const { s, flat } = p, c = p.main(STONE), [w, h, d] = p.size(2.2, 1.05, 1.1)
    s.box([w * 1.2, 0.2, d * 1.4], { at: [0, 0.1, 0], color: shade(c, -0.08), surface: 'dungeon', round: 0.05 }); s.box([w * 0.8, h - 0.4, d * 0.75], { at: [0, h / 2, 0], color: c, surface: 'dungeon', round: 0.05 }); s.box([w, 0.22, d], { at: [0, h - 0.11, 0], color: shade(c, 0.1), surface: 'marble', round: 0.06 })
    s.box([w * 0.42, 0.03, d + 0.06], { at: [0, h + 0.01, 0], color: p.trim(p.palette.main), surface: 'fabric', round: 0.01 }); for (const k of [-1, 1]) { bar(s, w * 0.42, 0.5, 0.03, { at: [0, h - 0.24, k * (d / 2 + 0.02)], color: p.trim(p.palette.main), surface: 'fabric' }); bar(flat, w * 0.42, 0.06, 0.035, { at: [0, h - 0.46, k * (d / 2 + 0.022)], color: INK.gold }) }
    extrude(flat, star(5, 0.14, 0.06), 0.03, { at: [0, h - 0.22, d / 2 + 0.05], color: INK.gold, glow: 0.7, bevel: 0.01 })
    for (const k of [-1, 1]) for (const [i, q] of [0.34, 0.24, 0.16].entries()) { const x = k * w * (0.32 + i * 0.065), z = (i - 1) * d * 0.2; rod(s, 0.05, 0.045, q, { at: [x, h + q / 2, z], color: INK.paper, seg: 7 }); fire(s, 0.16, [x, h + q, z], { tongues: 1 }) }
    p.lamp([0, h + 0.7, 0], 10, 9).solid(w, h, d).hit({ size: [w * 1.2, 0.2, d * 1.4] })
  },
  pillar(p) {
    const { s } = p, h = p.num('height', 4), r = p.num('radius', 0.45), c = p.main(STONE)
    for (const [y, k, t] of [[0.14, 2.7, 0.28], [0.36, 2.3, 0.18], [h - 0.12, 2.7, 0.24], [h - 0.32, 2.3, 0.18]] as const) s.box([r * k, t, r * k], { at: [0, y, 0], color: shade(c, y > 1 ? 0.06 : -0.06), surface: 'dungeon', round: 0.04 })
    rod(s, r, r * 0.92, h - 0.8, { at: [0, h / 2, 0], color: c, surface: 'dungeon', seg: 8, shade: 0.2 }); rod(p.flat, r * 1.06, r * 1.06, 0.16, { at: [0, h * 0.62, 0], color: p.trim(p.palette.main), seg: 8 }); p.hit({ kind: 'cylinder', radius: r * 1.2, height: h })
  },
  // Spikes that come out of the floor every few seconds. They hurt while they are up.
  spikes(p) {
    const { flat } = p, [w, , d] = p.size(2, 0.4, 2), nx = Math.max(2, Math.round(w / 0.5)), nz = Math.max(2, Math.round(d / 0.5)), at = (i: number, j: number): Vec3 => [(i - (nx - 1) / 2) * (w / nx), 0, (j - (nz - 1) / 2) * (d / nz)]
    bar(flat, w, 0.08, d, { at: [0, 0.03, 0], color: p.main('#565b69'), surface: 'dungeon' }); for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const [x, , z] = at(i, j); rod(flat, 0.13, 0.13, 0.02, { at: [x, 0.075, z], color: '#23262f', seg: 8 }) } flat.mirror((k) => { bar(flat, 0.1, 0.12, d, { at: [k * (w / 2 - 0.05), 0.05, 0], ...iron }); bar(flat, w, 0.12, 0.1, { at: [0, 0.05, k * (d / 2 - 0.05)], ...iron }) })
    p.part('spikes', [0, 0, 0], (s) => { for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const [x, , z] = at(i, j); s.geometry(SPIKE, { at: [x, 0.45, z], scale: [0.105, 0.9, 0.105], color: p.trim('#d5dbe6'), metal: 0.35, rough: 0.35, shade: 0.35 }) } }).zone([w - 0.2, 0.9, d - 0.2])
    p.live((q) => { harm(20, 4)(q); const every = Number(q.options.every ?? 3), lag = Number(q.options.delay ?? 0), up = q.parts.spikes!; let k = 0; q.hot = false; return (dt, _c, time) => { const t = every > 0 ? (time + lag) % every : q.isOpen ? every + 1 : 0, out = every > 0 ? t > every * 0.6 : q.isOpen, warn = every > 0 && !out && t > every * 0.6 - 0.45; k += ((out ? 1 : warn ? 0.16 + Math.sin(time * 60) * 0.03 : 0) - k) * Math.min(1, dt * (out ? 26 : 9)); up.position.y = -0.92 + k * 0.92; q.hot = out && k > 0.5 } })
  },
  // Goes down while someone stands on it. onPress(on) is called for each change, isOpen tells the state.
  plate(p) {
    const { flat } = p, w = p.num('size', 1.4), c = p.main(STONE)
    bar(flat, w + 0.24, 0.07, w + 0.24, { at: [0, 0.03, 0], color: shade(c, -0.25), surface: 'dungeon' }); p.part('plate', [0, 0, 0], (s) => { plate(s, w, w, 0.16, { rot: [-HALF, 0, 0], color: shade(c, 0.12), surface: 'dungeon', bevel: 0.06 }); s.group({ at: [0, 0.165, 0], rot: [-HALF, 0, 0] }, () => extrude(s, star(4, w * 0.28, w * 0.13), 0.02, { color: p.trim(p.palette.glow), glow: 1.6, bevel: 0.005 })) }).zone([w, 0.4, w])
    p.live((q) => { let k = 0; return (dt, ctx) => { let on = !!ctx.player && !ctx.player.dead && q.touches(ctx.player.position, 0.1); for (const m of ctx.mobs.list) if (!on && !m.dead) on = q.touches(m.position, 0.1); if (on !== q.isOpen) { q.open(on); (q.options.onPress as ((on: boolean) => void) | undefined)?.(on) } k += ((on ? 1 : 0) - k) * Math.min(1, dt * 16); q.parts.plate!.position.y = -k * 0.11 } })
  },
  cage(p) {
    const { s, flat } = p, r = p.num('radius', 0.8), h = p.num('height', 2), n = 12, c = p.main(INK.iron), look = { color: c, metal: 0.35, rough: 0.5 }
    rod(s, r * 1.08, r * 1.08, 0.14, { at: [0, 0.07, 0], color: INK.wood, surface: 'planks', seg: 12 }); s.torus(r, 0.05, { at: [0, h, 0], ...look, seg: 14 }); s.torus(r, 0.04, { at: [0, h * 0.5, 0], ...look, seg: 14, arc: 0.79, rot: [0, 0.98, 0] })
    for (let i = 0; i < n; i++) { const a = (i / n) * TAU; if (i !== 0 && i !== 1 && i !== n - 1) rod(s, 0.035, 0.035, h, { at: [Math.sin(a) * r, h / 2, Math.cos(a) * r], ...look, seg: 5 }) } for (let i = 0; i < 6; i++) s.group({ rot: [0, (i / 6) * TAU, 0] }, () => s.tube([[0, h, r], [0, h + r * 0.45, r * 0.7], [0, h + r * 0.62, 0]], 0.03, { ...look, seg: 5, steps: 4 })); s.torus(0.13, 0.035, { at: [0, h + r * 0.62 + 0.13, 0], rot: [HALF, 0, 0], ...look, seg: 10 }); flat.puff([r * 1.2, 0.12, r * 1.2], { at: [0, 0.16, 0], color: SURFACES.hay.color, surface: 'hay', detail: 1 })
    const dw = r * 1.02
    p.part('door', [-dw / 2, 0.14, r * 0.94], (q) => { for (let i = 0; i < 4; i++) rod(q, 0.035, 0.035, h - 0.22, { at: [(i / 3) * dw, h / 2 - 0.06, 0], ...look, seg: 5 }); for (const y of [0.05, h * 0.45, h - 0.24]) bar(q, dw, 0.07, 0.07, { at: [dw / 2, y, 0], ...look }); q.box([0.2, 0.24, 0.12], { at: [dw - 0.06, h * 0.45, 0.03], color: p.trim(INK.brass), metal: 0.5, round: 0.03 }) }, [{ size: [dw, h - 0.1, 0.1], at: [dw / 2, 0, 0], seeThrough: true }])
    p.swing(0.5, (k, q) => { q.parts.door!.rotation.y = -k * 2 }); for (let i = 2; i < 11; i++) { const a = (i / n) * TAU; p.hit({ size: [r * 0.55, h + 0.3, 0.1], at: [Math.sin(a) * r, 0, Math.cos(a) * r], turn: a, seeThrough: true }) }
  },
  bones(p) {
    const { s, rng } = p, n = p.num('amount', 5)
    skull(s, 0.17, [0.05, 0, 0.1], [0, 0.4, 0.12]); for (let i = 0; i < n; i++) bone(s, rng.range(0.35, 0.6), [rng.range(-0.45, 0.45), 0.05 + (i % 2) * 0.06, rng.range(-0.4, 0.4)], rng.range(0, 3), (i % 2) * 0.15)
    s.group({ at: [-0.32, 0.02, -0.16], rot: [0, 0.6, 0] }, () => { for (let i = 0; i < 4; i++) s.torus(0.2 - i * 0.012, 0.022, { at: [0, 0.02, i * 0.1 - 0.15], rot: [HALF, 0, 0], color: INK.bone, seg: 6, arc: 0.5 }) })
  },
  bookshelf(p) {
    const { s, flat, rng } = p, [w, h, d] = p.size(1.8, 2.4, 0.5), c = p.main(INK.dark), rows = Math.max(2, Math.round(h / 0.56)), colors = [p.palette.main, '#8d3f3a', '#3f5f8d', '#5b7a48', '#c9973f', '#6a4a7a', p.palette.trim]
    s.mirror((k) => bar(s, 0.09, h, d, { at: [k * (w / 2 - 0.045), h / 2, 0], color: c, surface: 'wood' })); bar(s, w, h - 0.05, 0.05, { at: [0, h / 2, -d / 2 + 0.03], color: shade(c, -0.12) }); s.box([w + 0.14, 0.14, d + 0.1], { at: [0, h, 0], color: shade(c, 0.05), surface: 'wood', round: 0.04 }); bar(s, w, 0.14, d, { at: [0, 0.07, 0], color: c, surface: 'wood' })
    for (let r = 0; r < rows; r++) { const y = 0.14 + r * ((h - 0.2) / rows); if (r) bar(s, w - 0.12, 0.05, d - 0.04, { at: [0, y - 0.025, 0], color: c, surface: 'wood' }); let x = -w / 2 + 0.13; while (x < w / 2 - 0.16) { if (rng.chance(0.07)) { x += rng.range(0.12, 0.3); continue } const bw = rng.range(0.05, 0.12), bh = ((h - 0.2) / rows) * rng.range(0.62, 0.86); bar(flat, bw - 0.008, bh, d * 0.62, { at: [x + bw / 2, y + bh / 2, 0.04], rot: [0, 0, rng.chance(0.08) ? 0.12 : 0], color: shade(rng.pick(colors), rng.range(-0.06, 0.06)) }); x += bw } }
    p.solid(w, h, d)
  },
  barrels(p) {
    const { s, flat } = p, c = p.main(INK.wood), one = (at: Vec3, rot: Vec3 = [0, 0, 0], h = 0.96) => { s.group({ at, rot }, () => s.lathe([[0, 0], [0.3, 0], [0.39, h * 0.3], [0.4, h * 0.5], [0.39, h * 0.7], [0.3, h], [0.27, h], [0.26, h - 0.05], [0, h - 0.05]], { color: c, surface: 'planks', seg: 12 })); flat.group({ at, rot }, () => { for (const y of [0.16, 0.84]) rod(flat, y < 0.5 ? 0.36 : 0.385, y < 0.5 ? 0.385 : 0.36, 0.08, { at: [0, h * y, 0], ...iron, seg: 12 }) }) }
    one([-0.42, 0, 0]); one([0.42, 0, 0.05]); if (p.num('amount', 4) > 2) one([0, 0, -0.72]); if (p.num('amount', 4) > 3) { one([-0.46, 1.3, -0.32], [HALF, 0, 0.0]); p.hit({ size: [0.8, 0.8, 1], at: [-0.46, 0.96, 0.16] }) }
    p.solid(1.64, 0.96, 0.84).hit({ kind: 'cylinder', radius: 0.4, height: 0.96, at: [0, 0, -0.72] })
  },
  stairs(p) {
    const { s } = p, [w, h, d] = p.size(2.6, 2.4, 3.6), c = p.main(STONE), n = Math.max(2, Math.round(h / 0.26))
    for (let i = 0; i < n; i++) { const y = ((i + 1) / n) * h; bar(s, w, y - (i > 1 ? ((i - 1) / n) * h : 0), d / n + 0.01, { at: [0, (y + (i > 1 ? ((i - 1) / n) * h : 0)) / 2, -d / 2 + ((i + 0.5) / n) * d], color: shade(c, (i % 2) * 0.06), surface: 'dungeon' }) }
    s.mirror((k) => { extrude(s, [[-d / 2, 0], [d / 2, 0], [d / 2, h + 0.35], [d / 2 - 0.3, h + 0.35], [-d / 2, 0.35]], 0.3, { at: [k * (w / 2 + 0.12), 0, 0], rot: [0, -HALF, 0], color: shade(c, -0.05), surface: 'dungeon', bevel: 0.03 }) })
    p.hit({ kind: 'ramp', size: [w, h, d] })
  },
  // Axe that swings across the way (along X). Stands on two posts.
  trap(p) {
    const w = p.num('width', 4), h = p.num('height', 4.4), c = p.main(STONE), len = h - 1.15
    p.s.mirror((k) => { p.s.box([0.5, h, 0.6], { at: [k * (w / 2 + 0.25), h / 2, 0], color: c, surface: 'dungeon', round: 0.05 }); p.solid(0.5, h, 0.6, [k * (w / 2 + 0.25), 0, 0]) }); p.s.box([w + 1.2, 0.4, 0.7], { at: [0, h, 0], color: shade(c, 0.06), surface: 'dungeon', round: 0.05 })
    p.part('axe', [0, h - 0.25, 0], (s) => { rod(s, 0.06, 0.06, len, { at: [0, -len / 2, 0], ...iron, seg: 6 }); s.box([0.3, 0.3, 0.34], { at: [0, 0, 0], ...iron, round: 0.05 }); const pts: [number, number][] = [[-0.12, 0.34]]; for (let i = 0; i <= 8; i++) { const a = Math.PI * 1.1 + (i / 8) * Math.PI * 0.8; pts.push([Math.cos(a) * 0.78, Math.sin(a) * 0.62 + 0.12]) } pts.push([0.12, 0.34]); extrude(s, pts, 0.1, { at: [0, -len, 0], color: p.trim('#cfd6e2'), metal: 0.4, rough: 0.3, bevel: 0.045 }) })
    p.zone([1.3, 0.8, 0.3], [0, -len - 0.5, 0], 'axe'); p.live((q) => { harm(30, 9)(q); const every = Number(q.options.every ?? 2.4), lag = Number(q.options.delay ?? 0); return (_dt, _c, time) => { q.parts.axe!.rotation.z = Math.sin(((time + lag) / every) * TAU) * 1.05 } })
  },
  // Ring with a turning gate of light. onTouch sends people on.
  portal(p) {
    const { s } = p, r = p.num('radius', 1.5), c = p.main(STONE), y = r + 0.35, n = 14
    s.box([r * 2.1, 0.32, 1.5], { at: [0, 0.16, 0], color: shade(c, -0.05), surface: 'dungeon', round: 0.06 }); for (let i = 0; i < n; i++) { const a = (i / n) * TAU + 0.224; s.box([0.44, (TAU * (r + 0.1)) / n + 0.02, i % 2 ? 0.5 : 0.62], { at: [Math.cos(a) * (r + 0.1), y + Math.sin(a) * (r + 0.1), 0], rot: [0, 0, a], color: shade(c, (i % 2) * 0.08), surface: 'dungeon', round: 0.05 }); if (i % 2 === 0) for (const k of [-1, 1]) p.flat.geometry(STUD, { at: [Math.cos(a) * (r + 0.1), y + Math.sin(a) * (r + 0.1), k * 0.32], scale: [0.09, 0.09, 0.05], color: p.trim(p.palette.glow), glow: 3 }) }
    p.part('gate', [0, y, 0], (q) => { for (const t of [0, Math.PI]) q.geometry(new THREE.CircleGeometry(r * 0.99, 28), { rot: [0, t, 0], at: [0, 0, t ? -0.02 : 0.02], color: p.trim(p.palette.glow), surface: 'swirl', shade: 0 }) }).zone([r * 1.3, r * 1.9, 0.5], [0, 0.35, 0])
    p.lamp([0, y, 0.6], 18, 12, p.trim(p.palette.glow)).solid(r * 2.1, 0.32, 1.5).solid(0.5, r * 2, 0.6, [-r - 0.15, 0, 0]).solid(0.5, r * 2, 0.6, [r + 0.15, 0, 0])
  },
  // A hooded guard of stone with a sword.
  statue(p) {
    const { s } = p, c = p.main('#a3a7b2'), look = { color: c, surface: 'marble' as const }
    s.box([1.5, 0.3, 1.5], { at: [0, 0.15, 0], color: STONE, surface: 'dungeon', round: 0.05 }); s.box([1.2, 0.5, 1.2], { at: [0, 0.55, 0], color: shade(STONE, 0.08), surface: 'dungeon', round: 0.05 })
    s.loft([{ at: [0, 0.8, 0], w: 0.46, d: 0.4, n: 2.6 }, { at: [0, 1.5, 0], w: 0.36, d: 0.3, n: 2.6 }, { at: [0, 2.05, 0], w: 0.42, d: 0.29, n: 3 }, { at: [0, 2.35, 0], w: 0.3, d: 0.24, n: 2.6 }, { at: [0, 2.44, 0], w: 0.16, d: 0.16 }], { ...look, seg: 14, shade: 0.3 }); s.loft([{ at: [0, 2.38, -0.02], w: 0.2 }, { at: [0, 2.62, 0], w: 0.27, d: 0.28 }, { at: [0, 2.84, -0.03], w: 0.2, d: 0.23 }, { at: [0, 2.98, -0.1], w: 0.05 }], { ...look, seg: 12 }); s.ball([0.18, 0.2, 0.1], { at: [0, 2.62, 0.21], color: shade(c, -0.5), seg: 10 })
    s.mirror((k) => { s.tube([[k * 0.38, 2.2, 0], [k * 0.46, 1.85, 0.14], [k * 0.1, 1.72, 0.4]], (t) => 0.13 - t * 0.04, { ...look, seg: 8, steps: 5 }); s.ball(0.035, { at: [k * 0.07, 2.65, 0.31], color: p.trim(p.palette.glow), glow: 3.5, seg: 6 }) }); s.ball(0.12, { at: [0, 1.72, 0.42], ...look, seg: 8 })
    s.group({ at: [0, 0, 0.44] }, () => { extrude(s, [[-0.09, 1.55], [-0.09, 1], [0, 0.82], [0.09, 1], [0.09, 1.55]], 0.06, { color: shade(c, 0.12), metal: 0.2, bevel: 0.025 }); bar(s, 0.5, 0.09, 0.11, { at: [0, 1.58, 0], color: shade(c, -0.1) }); rod(s, 0.04, 0.04, 0.32, { at: [0, 1.76, 0], color: shade(c, -0.2) }); s.ball(0.075, { at: [0, 1.95, 0], color: shade(c, -0.1), seg: 8 }) })
    p.solid(1.5, 0.3, 1.5).solid(1.2, 0.8, 1.2).hit({ kind: 'cylinder', radius: 0.45, height: 3 })
  },
  banner(p) {
    const { s, flat } = p, w = p.num('width', 1), h = p.num('height', 2.2), y = p.num('up', 3.4), c = p.main()
    s.group({ at: [0, y, 0.12], rot: [0, 0, HALF] }, () => rod(s, 0.04, 0.04, w + 0.3, { color: INK.brass, metal: 0.5 })); extrude(s, [[-w / 2, 0], [w / 2, 0], [w / 2, -h], [0, -h + w * 0.32], [-w / 2, -h]].reverse() as [number, number][], 0.04, { at: [0, y, 0.12], color: c, surface: 'fabric', bevel: 0.008 }); extrude(flat, star(4, w * 0.3, w * 0.1), 0.03, { at: [0, y - h * 0.42, 0.15], color: p.trim(INK.gold), bevel: 0.01 }); s.mirror((k) => bar(flat, 0.05, h - 0.06, 0.05, { at: [k * (w / 2 - 0.05), y - h / 2, 0.12], color: p.trim(INK.gold) }))
  },
  crystal(p) {
    const { s, rng } = p, c = p.main(p.palette.glow), k = p.num('size', 1)
    for (let i = 0; i < 6; i++) { const a = i * 1.15 + 0.3, h = k * (i ? rng.range(0.5, 1) : 1.6), lean = i ? 0.45 : 0.08; s.group({ at: [Math.sin(a) * k * (i ? 0.24 : 0), 0, Math.cos(a) * k * (i ? 0.24 : 0)], rot: [Math.cos(a) * lean, 0, -Math.sin(a) * lean] }, () => s.lathe([[h * 0.12, -0.1], [h * 0.17, h * 0.62], [0, h]], { color: shade(c, (i % 3) * 0.08 - 0.08), glow: 0.55, rough: 0.15, seg: 5, shade: 0.3 })) } p.lamp([0, k, 0], 9, 9, c).hit({ kind: 'cylinder', radius: 0.4 * k, height: 1.1 * k })
  },
})
const STUD = new THREE.OctahedronGeometry(1, 1), SPIKE = new THREE.ConeGeometry(1, 1, 6, 1)
/** Star outline with n points. */
export const star = (n: number, r: number, inner: number, turn = HALF): [number, number][] => Array.from({ length: n * 2 }, (_, i) => { const a = turn + (i / (n * 2)) * TAU, q = i % 2 ? inner : r; return [Math.cos(a) * q, Math.sin(a) * q] })

// ---- Rooms and corridors ----------------------------------------------------

interface Room { id: number; x: number; y: number; w: number; h: number; links: number[]; far: number }
const CELL = 4, WALL = 3.6

/** Nine rooms on a grid of 4 m squares, joined by corridors. Every room can be reached. */
function layout(rng: Rng, n: number) {
  const across = Math.max(2, Math.round(n / 6)), step = Math.floor(n / across), cells = new Int8Array(n * n), rooms: Room[] = [], doors = new Map<string, { x: number; y: number; vertical: boolean; room: Room }>()
  for (let j = 0; j < across; j++) for (let i = 0; i < across; i++) { const big = rng.chance(0.3) ? 1 : 0, w = Math.min(step - 2, rng.int(3, 4) + big), h = Math.min(step - 2, rng.int(3, 4) + (big ? 0 : rng.int(0, 1))); rooms.push({ id: rooms.length + 1, x: i * step + 1 + rng.int(0, step - 2 - w), y: j * step + 1 + rng.int(0, step - 2 - h), w, h, links: [], far: 0 }) }
  for (const r of rooms) for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) cells[y * n + x] = r.id
  const join = (a: Room, b: Room, sideways: boolean) => {
    a.links.push(b.id); b.links.push(a.id)
    // Read the grid turned for corridors that run along Y, so one piece of code digs both.
    const set = (u: number, v: number) => { const k = sideways ? v * n + u : u * n + v; if (!cells[k]) cells[k] = -1 }, A = sideways ? [a.x + a.w, a.y, a.h] : [a.y + a.h, a.x, a.w], B = sideways ? [b.x, b.y, b.h] : [b.y, b.x, b.w]
    const v0 = A[1]! + rng.int(0, A[2]! - 1), v1 = B[1]! + rng.int(0, B[2]! - 1), bend = rng.int(A[0]!, B[0]! - 1)
    for (let u = A[0]!; u <= bend; u++) set(u, v0); for (let v = Math.min(v0, v1); v <= Math.max(v0, v1); v++) set(bend, v); for (let u = bend; u < B[0]!; u++) set(u, v1)
    for (const [u, v, room] of [[A[0]!, v0, a], [B[0]!, v1, b]] as const) { const x = sideways ? u : v, y = sideways ? v : u; doors.set(`${x},${y},${sideways}`, { x, y, vertical: sideways, room }) }
  }
  const seen = new Set([0]), order = [0], near = (k: number) => [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => { const x = (k % across) + dx!, y = Math.floor(k / across) + dy!; return x < 0 || y < 0 || x >= across || y >= across ? -1 : y * across + x }).filter((q) => q >= 0)
  const link = (k: number, q: number) => { const [a, b] = k < q ? [k, q] : [q, k]; join(rooms[a]!, rooms[b]!, b - a === 1) }
  while (seen.size < rooms.length) { const from = order.filter((k) => near(k).some((q) => !seen.has(q))), k = rng.pick(from), q = rng.pick(near(k).filter((x) => !seen.has(x))); seen.add(q); order.push(q); link(k, q); rooms[q]!.far = rooms[k]!.far + 1 }
  for (let i = 0; i < across - 1; i++) { const k = rng.int(0, rooms.length - 1), q = near(k).find((x) => !rooms[k]!.links.includes(x + 1)); if (q !== undefined) link(k, q) }
  return { cells, rooms, doors }
}

plan('dungeon', (b) => {
  const { rng, world } = b, n = Math.max(12, Math.floor(b.size / CELL)), { cells, rooms, doors } = layout(rng, n), c = (b.options.color as ColorLike | undefined) ?? STONE, at = (g: number) => (g - n / 2) * CELL, cell = (x: number, y: number) => (x < 0 || y < 0 || x >= n || y >= n ? 0 : cells[y * n + x]!)
  const roof = !!b.options.roof, open = b.options.doors === false
  world.ground({ size: b.size + 80, surface: 'plain', color: shade(c, -0.36), at: b.at(0, 0) })
  const slabAt = (x: number, z: number, w: number, d: number, col: ColorLike, name: 'dungeon' | 'cobble' | 'marble') => world.piece('floor', (s) => { bar(s, w, 0.06, d, { at: [0, 0, 0], color: col, surface: name, shade: 0 }); if (roof) bar(s, w + 0.6, 0.3, d + 0.6, { at: [0, WALL + 0.15, 0], color: shade(c, -0.2), surface: 'dungeon', shade: 0 }) }, roof ? [{ size: [w, 0.4, d], at: [0, WALL, 0] }] : [], { at: b.at(x, z, 0.005) })
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (cells[y * n + x] === -1) slabAt(at(x + 0.5), at(y + 0.5), CELL, CELL, shade(c, -0.1), 'cobble')
  // Walls stand on every line between floor and rock, or between a room and a corridor.
  const wall = (x: number, y: number, vertical: boolean) => { const p = cell(x, y), q = vertical ? cell(x - 1, y) : cell(x, y - 1); return (p || q) && p !== q && !doors.has(`${x},${y},${vertical}`) }
  for (const vertical of [false, true]) for (let line = 0; line <= n; line++) for (let k = 0; k < n; k++) {
    let e = k
    while (e < n && (vertical ? wall(line, e, true) : wall(e, line, false))) e++
    if (e === k) continue
    const len = (e - k) * CELL + (vertical ? -0.6 : 0.6), mid = at((k + e) / 2), l = at(line), [x, z] = vertical ? [l, mid] : [mid, l]
    world.piece('wall', (s) => { bar(s, vertical ? 0.6 : len, WALL, vertical ? len : 0.6, { at: [0, WALL / 2, 0], color: c, surface: 'dungeon', shade: 0.22 }); if (!roof) s.box([vertical ? 0.72 : len + 0.1, 0.24, vertical ? len + 0.1 : 0.72], { at: [0, WALL, 0], color: shade(c, 0.14), surface: 'dungeon', round: 0.05, shade: 0 }); bar(s, vertical ? 0.74 : len, 0.28, vertical ? len : 0.74, { at: [0, 0.14, 0], color: shade(c, -0.12), surface: 'dungeon', shade: 0 }) }, [{ size: [vertical ? 0.6 : len, WALL, vertical ? len : 0.6] }], { at: b.at(x, z) })
    k = e
  }
  for (const d of doors.values()) {
    const x = d.vertical ? at(d.x) : at(d.x + 0.5), z = d.vertical ? at(d.y + 0.5) : at(d.y), turn = d.vertical ? HALF : 0
    b.spot('doors', `room ${d.room.id}`, x, z, turn)
    // The frame fills the opening, up to the height of the wall.
    if (open) { for (const k of [-1, 1]) b.prop('dungeon/pillar', x + (d.vertical ? 0 : k * 1.75), z + (d.vertical ? k * 1.75 : 0), 0, { height: WALL + 0.25, radius: 0.3 }); continue }
    b.keepProp('doors', 'dungeon/door', x, z, turn, { width: 2.7, height: 3.1, auto: 3.2 })
    world.piece('lintel', (s) => { s.box([CELL - 0.6, 0.4, 0.6], { at: [0, WALL - 0.12, 0], color: shade(c, 0.08), surface: 'dungeon', round: 0.05 }); for (const k of [-1, 1]) extrude(s, corner(k, 1.75, 3.45, 1.4, 2.0), 0.5, { color: c, surface: 'dungeon', bevel: 0.01 }) }, [], { at: b.at(x, z), turn })
  }
  // What each room is for: the first is empty and lit, the farthest is the lair, the rest take turns.
  const byFar = [...rooms].sort((p, q) => q.far - p.far || q.w * q.h - p.w * p.h), lair = byFar[0]!, uses = rng.shuffle(['library', 'crypt', 'store', 'shrine', 'traps', 'prison', 'store', 'crypt'])
  let lit = 0, k = 0
  for (const r of rooms) {
    const w = r.w * CELL, d = r.h * CELL, x = at(r.x) + w / 2, z = at(r.y) + d / 2, first = r === rooms[0], use = first ? 'start' : r === lair ? 'lair' : r.links.length === 1 ? 'treasure' : uses[k++ % uses.length]!
    slabAt(x, z, w, d, use === 'shrine' || use === 'lair' ? shade(c, 0.12) : c, use === 'library' ? 'cobble' : 'dungeon'); b.spot('rooms', use, x, z, 0, 0, [w - 0.8, d - 0.8])
    furnish(b, use, x, z, w - 0.6, d - 0.6, rng, () => lit++ < 5)
    // Torches between the doors, one for every second square.
    for (let side = 0; side < 4; side++) for (let i = side % 2; i < (side % 2 ? r.h : r.w); i += 2) { const gx = side === 1 ? r.x + r.w : side === 3 ? r.x : r.x + i, gy = side === 0 ? r.y + r.h : side === 2 ? r.y : r.y + i, up = side % 2 === 1; if (doors.has(`${gx},${gy},${up}`)) continue; const tx = up ? at(gx) + (side === 1 ? -0.32 : 0.32) : at(gx + 0.5), tz = up ? at(gy + 0.5) : at(gy) + (side === 0 ? -0.32 : 0.32); b.prop('dungeon/torch', tx, tz, side * HALF + Math.PI); b.spot('torches', 'torch', tx, tz, side * HALF + Math.PI, 2.2) }
    if (first) b.spawn(x, z, 0); else for (const [sx, sz] of [[-0.28, -0.28], [0.28, 0.28], [-0.28, 0.28], [0.28, -0.28]]) b.spot('spawns', use, x + sx! * w, z + sz! * d, Math.atan2(-sx!, -sz!))
  }
  for (const r of rooms) for (const id of r.links) if (id > r.id) { const q = rooms[id - 1]!; b.site.roads.push({ from: b.at(at(r.x + r.w / 2), at(r.y + r.h / 2)), to: b.at(at(q.x + q.w / 2), at(q.y + q.h / 2)), width: CELL - 0.7 }) }
})
/** Fills the corner between the door's arch and the wall. */
const corner = (k: number, x: number, y: number, x1: number, y1: number): [number, number][] => { const p: [number, number][] = [[k * x, 0], [k * x, y], [0, y], [0, y - 0.1], [k * x1 * 0.7, y - 0.5], [k * x1, y1], [k * x1, 0]]; return k > 0 ? p : p.reverse() }

function furnish(b: Builder, use: string, x: number, z: number, w: number, d: number, rng: Rng, light: () => boolean) {
  const put = (name: string, dx: number, dz: number, turn = 0, o = {}) => b.keepProp(name, `dungeon/${name}`, x + dx, z + dz, turn, o), W = w / 2, D = d / 2, s = rng.pick([-1, 1])
  if (use === 'start') { put('brazier', -W + 1.2, -D + 1.2, 0, { light: light() }); put('brazier', W - 1.2, D - 1.2); put('barrels', W - 1.4, -D + 1.6, 0.3); put('banner', 0, D - 0.12, Math.PI) }
  else if (use === 'lair') { put('portal', 0, D - 1.3, Math.PI, { light: light() }); for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) { put('pillar', i * W * 0.55, j * D * 0.5, 0, { height: 4.4, radius: 0.5 }); put('brazier', i * W * 0.55 + i * 1.5, j * D * 0.5, 0, { height: 1.2, light: i === 1 && j === -1 && light() }) } put('bones', -W * 0.2, -D * 0.4, 1); put('bones', W * 0.3, 0.6, 2.2); put('statue', -W + 1.2, D - 1.3, Math.PI * 0.75); put('statue', W - 1.2, D - 1.3, -Math.PI * 0.75); b.spot('boss', 'boss', x, z, Math.PI) }
  else if (use === 'treasure') { put('chest', 0, 0.4, Math.PI, { light: light() }); put('chest', -W + 1.3, D - 1.1, Math.PI * 0.8, { color: '#7d4b3a' }); put('chest', W - 1.3, D - 1.1, -Math.PI * 0.8, { color: '#5c6d80' }); put('spikes', 0, -D * 0.45, 0, { size: [Math.min(3.6, w * 0.4), 0.4, 2] }); put('pillar', -W * 0.5, 0, 0, { height: 3.6 }); put('pillar', W * 0.5, 0, 0, { height: 3.6 }) }
  else if (use === 'library') { for (let i = 0; i < Math.floor(w / 2.2); i++) if (Math.abs((i + 0.5) * 2.2 - W) > 2) put('bookshelf', -W + (i + 0.5) * 2.2, -D + 0.35, 0, { seed: i % 4 + 1 }); for (const k of [-1, 1]) { put('bookshelf', k * W * 0.4, D * 0.35, HALF * k, { seed: 5, size: [2.6, 2.1, 0.5] }) } put('altar', 0, 0, 0, { size: [1.8, 0.95, 0.9], light: light() }) }
  else if (use === 'crypt') { put('statue', s * (W - 1.2), D - 1.2, Math.PI + s * 0.75); put('altar', 0, 0, HALF, { light: light() }); put('bones', -W * 0.5, D * 0.4, 1); put('bones', W * 0.45, -D * 0.45, 3, { seed: 3 }); put('crystal', -s * (W - 1), D - 1) }
  else if (use === 'shrine') { put('altar', 0, D - 1.6, Math.PI, { light: light() }); put('statue', -W * 0.45, D - 1.4, Math.PI); put('statue', W * 0.45, D - 1.4, Math.PI); for (const k of [-1, 1]) for (const j of [-0.4, 0.15]) put('pillar', k * W * 0.55, j * D, 0, { height: 4 }); put('plate', 0, -D * 0.2) }
  else if (use === 'traps') { put('trap', 0, 0, 0, { width: 3.4, height: 4 }); put('spikes', -W * 0.6, D * 0.3, 0, { delay: 1 }); put('spikes', W * 0.6, -D * 0.3); put('spikes', W * 0.6, D * 0.45, 0, { delay: 2 }); put('chest', 0, D - 1.1, Math.PI) }
  else if (use === 'prison') { put('cage', -W + 1.4, D - 1.4, 2.4); put('cage', W - 1.4, D - 1.4, -2.4, { open: true }); put('cage', -W + 1.4, -D + 1.4, 0.8); put('bones', W - 1.8, -D + 1.6, 1); put('brazier', 0, 0, 0, { light: light() }) }
  else { put('barrels', -W + 1.5, D - 1.2, Math.PI); put('barrels', W - 1.4, -D + 1.6, 0.2, { amount: 3 }); put('barrels', W - 1.5, D - 1.4, 2.6, { amount: 2 }); put('chest', -W + 1.2, -D + 1, 0.4); put('brazier', 0, 0, 0, { light: light() }) }
}
