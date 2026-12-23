import { shade, TAU, type ColorLike, type Vec3 } from './math'
import type { SurfaceName } from './materials'
import { bar, INK, kit, plan, plate, rod, sheet, SURFACES, type Builder, type Pen } from './surfaces2'
import type { Sculpt } from './sculpt'

// Streets, buildings and what stands between them.

/** One window: a bevelled frame with a pane in it. 20 triangles, so a tower can have hundreds. Draw it into pen.flat. */
export function pane(s: Sculpt, w: number, h: number, at: Vec3, o: { frame?: ColorLike; lit?: ColorLike | false; sill?: boolean; glass?: ColorLike } = {}) {
  const frame = o.frame ?? INK.white
  plate(s, w + 0.26, h + 0.26, 0.12, { at, color: frame, bevel: 0.05 })
  plate(s, w, h, 0.03, { at: [at[0], at[1], at[2] + 0.115], color: o.lit || (o.glass ?? INK.pane), glow: o.lit ? 1.5 : 0, rough: 0.18, bevel: 0.02 })
  if (o.sill) bar(s, w + 0.42, 0.12, 0.3, { at: [at[0], at[1] - h / 2 - 0.16, at[2] + 0.1], color: shade(frame, -0.08) })
}

/** Runs fn once for each wall of a box, turned so that the wall faces +Z at z = its distance. */
export const walls = (s: Sculpt, w: number, d: number, fn: (len: number, z: number, side: number) => void) => { for (let i = 0; i < 4; i++) s.group({ rot: [0, i * Math.PI / 2, 0] }, () => fn(i % 2 ? d : w, (i % 2 ? w : d) / 2, i)) }

interface House { surface: SurfaceName; trim: ColorLike; lit: number; from: number; floor: number; gap: number; win: [number, number] }
function windows(p: Pen, w: number, h: number, d: number, o: House) {
  const { flat, rng } = p, floors = Math.max(0, Math.floor((h - o.from - 0.5) / o.floor))
  walls(flat, w, d, (len, z) => {
    const n = Math.max(1, Math.floor((len - 0.8) / o.gap))
    for (let f = 0; f < floors; f++) for (let i = 0; i < n; i++) pane(flat, o.win[0], o.win[1], [(i - (n - 1) / 2) * ((len - 0.6) / n), o.from + o.floor * (f + 0.5), z - 0.01], { frame: o.trim, lit: rng.chance(o.lit) ? p.glow : false, sill: o.surface === 'brick' })
  })
}
/** A flat roof with a raised edge and a few boxes. */
function flatRoof(p: Pen, w: number, h: number, d: number, trim: ColorLike, units = 2) {
  const { s, flat, rng } = p
  s.box([w + 0.5, 0.5, d + 0.5], { at: [0, h, 0], color: trim, round: 0.1 })
  plate(flat, w - 0.4, d - 0.4, 0.02, { at: [0, h + 0.245, 0], rot: [-Math.PI / 2, 0, 0], color: shade(trim, -0.3) })
  for (let i = 0; i < units; i++) { const q = rng.range(0.9, 1.6), x = (i - (units - 1) / 2) * w * 0.34, z = rng.range(-0.2, 0.2) * d; s.box([q * 1.3, q * 0.8, q], { at: [x, h + 0.25 + q * 0.4, z], color: INK.steel, round: 0.1 }); rod(flat, q * 0.3, q * 0.3, 0.12, { at: [x, h + 0.3 + q * 0.8, z], color: INK.iron, seg: 12 }) }
}
/** Striped cloth over a shop window: one sloped strip and one round tab per stripe. */
function awning(s: Sculpt, flat: Sculpt, w: number, at: Vec3, color: ColorLike, deep = 1.3) {
  const n = Math.max(4, Math.round(w / 0.62)), k = w / n
  bar(s, w, 0.04, deep, { at: [at[0], at[1] - deep * 0.2 - 0.03, at[2] + deep / 2], rot: [0.42, 0, 0], color })
  for (let i = 0; i < n; i++) { const c = i % 2 ? INK.white : color, x = at[0] - w / 2 + (i + 0.5) * k; bar(flat, k, 0.08, deep + 0.1, { at: [x, at[1] - deep * 0.2, at[2] + deep / 2], rot: [0.42, 0, 0], color: c }); rod(flat, k / 2, k / 2, 0.07, { at: [x, at[1] - deep * 0.42 - 0.06, at[2] + deep * 0.99], rot: [Math.PI / 2, 0, 0], color: c, seg: 10 }) }
}
const wheel = (s: Sculpt, r: number, w: number, at: Vec3) => { const o = Math.sign(at[0]); s.group({ at, rot: [0, 0, -o * Math.PI / 2] }, () => s.lathe([[r, -w * 0.5], [r, w * 0.34], [r * 0.86, w / 2], [r * 0.6, w / 2]], { color: INK.rubber, seg: 12, rough: 0.9, shade: 0 }).lathe([[r * 0.62, w * 0.5], [0, w * 0.56]], { color: INK.steel, seg: 10, metal: 0.4, rough: 0.4, shade: 0 })) }

const ROAD = '#50535c', LINE = '#f2efe6', WALK = '#cfc8ba'

kit('city', {
  bench(p) {
    const { s } = p, c = p.main(INK.wood), k = p.num('length', 1.9)
    s.mirror((x) => { const X = x * k * 0.38; for (const [z0, y0, z1, y1] of [[0.26, 0, 0.18, 0.44], [-0.28, 0, -0.2, 0.46], [-0.2, 0.44, -0.33, 0.96], [0.2, 0.44, 0.2, 0.7]] as const) { const len = Math.hypot(z1 - z0, y1 - y0); bar(s, 0.08, len + 0.06, 0.08, { at: [X, (y0 + y1) / 2, (z0 + z1) / 2], rot: [Math.atan2(z1 - z0, y1 - y0), 0, 0], color: INK.iron }) } bar(s, 0.09, 0.05, 0.5, { at: [X, 0.71, 0], color: INK.iron }) })
    for (const z of [0.13, -0.13]) s.box([k, 0.08, 0.24], { at: [0, 0.46, z], color: c, surface: 'wood', round: 0.03 })
    for (const y of [0.66, 0.84]) s.box([k, 0.14, 0.07], { at: [0, y, -0.24 - (y - 0.66) * 0.25], rot: [-0.24, 0, 0], color: c, surface: 'wood', round: 0.03 })
    p.solid(k, 0.5, 0.6).solid(k, 0.95, 0.14, [0, 0, -0.27])
  },
  bin(p) {
    const { s } = p, c = p.main(), t = p.trim()
    s.lathe([[0, 0], [0.24, 0], [0.27, 0.05], [0.31, 0.78]], { color: c, seg: 14 })
    for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; bar(p.flat, 0.05, 0.52, 0.03, { at: [Math.sin(a) * 0.295, 0.42, Math.cos(a) * 0.295], rot: [0, a, 0], color: shade(c, -0.22) }) }
    s.lathe([[0.31, 0.74], [0.35, 0.78], [0.35, 0.94], [0.32, 1], [0.2, 1.1], [0, 1.14]], { color: t, seg: 14 }); s.box([0.36, 0.13, 0.1], { at: [0, 0.87, 0.31], color: INK.black, round: 0.03 })
    p.hit({ kind: 'cylinder', radius: 0.33, height: 1.1 })
  },
  hydrant(p) {
    const { s, flat } = p, c = p.main('#e0503c'), t = p.trim(INK.steel)
    s.lathe([[0.24, 0], [0.25, 0.08], [0.17, 0.12], [0.16, 0.58], [0.21, 0.63], [0.17, 0.72], [0.13, 0.84], [0.05, 0.9], [0.05, 0.96], [0, 0.97]], { color: c, seg: 12 })
    for (const [i, r] of [0.1, 0.13, 0.1].entries()) { const a = (i - 1) * Math.PI / 2, x = Math.sin(a), z = Math.cos(a), y = i === 1 ? 0.44 : 0.48; for (const [d, q, h, col, n] of [[0.19, r * 0.82, 0.14, c, 8], [0.27, r, 0.05, t, 6]] as const) rod(flat, q, q, h, { at: [x * d, y, z * d], rot: [Math.PI / 2, 0, -a], color: col, seg: n }) }
    p.hit({ kind: 'cylinder', radius: 0.25, height: 0.95 })
  },
  lamp(p) {
    const { s } = p, h = p.num('height', 5), c = p.main(INK.iron)
    s.lathe([[0, 0], [0.2, 0], [0.21, 0.12], [0.13, 0.34], [0.08, 0.5], [0.06, h - 0.5]], { color: c, seg: 8 })
    s.tube([[0, h - 0.6, 0], [0, h - 0.12, 0.08], [0, h, 0.5], [0, h - 0.03, 1.1]], 0.055, { color: c, seg: 6, steps: 5 })
    s.loft([{ at: [0, h - 0.02, 0.86], w: 0.12, d: 0.07, n: 3 }, { at: [0, h, 1.05], w: 0.2, d: 0.1, n: 3 }, { at: [0, h - 0.02, 1.62], w: 0.15, d: 0.05, n: 3 }], { color: p.trim(p.palette.main), seg: 8 })
    p.flat.ball([0.14, 0.07, 0.26], { at: [0, h - 0.09, 1.24], color: p.glow, glow: 3.4, seg: 7 })
    p.lamp([0, h - 0.4, 1.24], 16, 14).hit({ kind: 'cylinder', radius: 0.14, height: h })
  },
  'traffic-light'(p) {
    const { s, flat } = p, h = p.num('height', 3.6), on = p.pick('kind', ['green', 'amber', 'red'] as const), c = INK.iron
    s.lathe([[0, 0], [0.18, 0], [0.18, 0.12], [0.075, 0.3], [0.065, h - 0.4]], { color: c, seg: 9 })
    s.box([0.46, 1.24, 0.34], { at: [0, h, 0], color: p.main(INK.black), round: 0.1 }); plate(s, 0.62, 1.4, 0.05, { at: [0, h, -0.14], color: INK.gold, bevel: 0.04 }); plate(s, 0.62, 1.4, 0.05, { at: [0, h, -0.14], rot: [0, Math.PI, 0], color: INK.gold, bevel: 0.04 })
    const lights = [['red', 0.38, '#ff4a3a'], ['amber', 0, '#ffb52e'], ['green', -0.38, '#44e07a']] as const
    for (const [name, y, col] of lights) {
      flat.lathe([[0.17, 0], [0.17, 0.06], [0.13, 0.05], [0, 0.07]], { at: [0, h + y, 0.16], rot: [Math.PI / 2, 0, 0], color: shade(col, -0.7), seg: 12 }); bar(flat, 0.34, 0.04, 0.18, { at: [0, h + y + 0.16, 0.25], color: INK.black })
      const lens = (q: Sculpt, at: Vec3) => q.ball([0.13, 0.13, 0.05], { at, color: col, glow: 3.4, seg: 10 })
      if (p.o.every) p.part(name, [0, h + y, 0.21], (q) => lens(q, [0, 0, 0])); else if (name === on) lens(flat, [0, h + y, 0.21])
    }
    if (p.o.every) p.live((q) => { const t = Number(q.options.every), lag = Number(q.options.delay ?? 0); return (_dt, _ctx, time) => { const k = ((time + lag) % (t * 2)) / t; q.parts.green!.visible = k < 0.82; q.parts.amber!.visible = k >= 0.82 && k < 1; q.parts.red!.visible = k >= 1 } })
    p.hit({ kind: 'cylinder', radius: 0.14, height: h + 0.6 })
  },
  'bus-stop'(p) {
    const { s, flat } = p, c = p.main(), t = p.trim(INK.white)
    for (const x of [-1.7, 1.7]) for (const z of [-0.6, 0.6]) if (z < 0 || x < 0) bar(s, 0.12, 2.5, 0.12, { at: [x, 1.25, z], color: INK.iron })
    s.box([3.9, 0.2, 1.9], { at: [0, 2.58, 0.1], color: c, round: 0.09 }); bar(flat, 3.6, 0.1, 1.6, { at: [0, 2.44, 0.1], color: t })
    bar(s, 3.3, 1.75, 0.05, { at: [0, 1.25, -0.6], color: '#a8d6e6', surface: 'glass', rough: 0.1 }); bar(s, 0.05, 1.75, 1.05, { at: [-1.7, 1.25, 0], color: '#a8d6e6', surface: 'glass', rough: 0.1 })
    s.box([2.4, 0.1, 0.46], { at: [0.2, 0.48, -0.32], color: INK.wood, surface: 'wood', round: 0.04 }); for (const x of [-0.7, 1.1]) bar(s, 0.1, 0.46, 0.36, { at: [x, 0.23, -0.32], color: INK.iron })
    rod(s, 0.05, 0.05, 2.9, { at: [2.4, 1.45, 0.7], color: INK.iron, seg: 6 }); rod(s, 0.36, 0.36, 0.08, { at: [2.4, 2.75, 0.7], rot: [Math.PI / 2, 0, 0], color: c, seg: 18 }); rod(flat, 0.24, 0.24, 0.1, { at: [2.4, 2.75, 0.7], rot: [Math.PI / 2, 0, 0], color: t, seg: 18 })
    p.solid(3.5, 2.6, 0.16, [0, 0, -0.6]).solid(0.14, 2.6, 1.3, [-1.7, 0, 0]).hit({ size: [2.4, 0.5, 0.46], at: [0.2, 0, -0.32] }, { size: [3.9, 0.3, 1.9], at: [0, 2.4, 0.1] })
  },
  billboard(p) {
    const { s } = p, [w, h] = p.size(6, 3, 0.3), y = p.num('height', 2.4), c = p.main()
    s.mirror((k) => { s.box([0.26, y + h, 0.26], { at: [k * w * 0.32, (y + h) / 2, -0.2], color: INK.iron, round: 0.07 }); s.box([0.12, 1.2, 0.12], { at: [k * w * 0.32, y - 0.3, 0.15], rot: [-0.9, 0, 0], color: INK.iron, round: 0.04 }) })
    s.box([w + 0.36, h + 0.36, 0.26], { at: [0, y + h / 2, 0.06], color: c, round: 0.1 }); s.box([w + 0.3, 0.1, 0.7], { at: [0, y - 0.24, 0.4], color: INK.iron, round: 0.03 })
    for (let i = 0; i < 3; i++) { const x = (i - 1) * w * 0.32; s.tube([[x, y + h + 0.1, 0], [x, y + h + 0.45, 0.3], [x, y + h + 0.36, 0.75]], 0.04, { color: INK.iron, seg: 6 }); s.lathe([[0.06, 0], [0.18, -0.16], [0, -0.13]], { at: [x, y + h + 0.42, 0.78], color: c, seg: 10 }) }
    p.screen([0, y + h / 2, 0.2], w, h, { color: '#efe9dc' })
    p.hit({ size: [w + 0.3, h + 0.3, 0.4], at: [0, y - 0.1, 0] }, { kind: 'cylinder', radius: 0.2, height: y, at: [w * 0.32, 0, -0.2] }, { kind: 'cylinder', radius: 0.2, height: y, at: [-w * 0.32, 0, -0.2] })
  },
  shop(p) {
    const { s, flat, rng } = p, [w, h, d] = p.size(8, 7.2, 7), brick = rng.chance(0.6), c = p.main(rng.pick(brick ? [SURFACES.brick.color, '#c9785a', '#8f9f93'] : ['#e9d3ae', '#e8b99a', '#b9cfc4'])), t = p.trim(INK.white), a = p.o.trim ?? rng.pick([p.palette.main, p.glow, INK.red]), z = d / 2, dx = w * 0.28, ww = w * 0.56
    s.box([w, h, d], { at: [0, h / 2, 0], color: c, surface: brick ? 'brick' : 'plaster', round: 0.08, shade: 0.12 }); bar(flat, w + 0.2, 0.5, d + 0.2, { at: [0, 0.25, 0], color: INK.stone })
    plate(flat, w - 0.4, 3, 0.14, { at: [0, 1.62, z], color: shade(p.palette.main, -0.25), bevel: 0.06 })
    plate(flat, 1.3, 2.35, 0.1, { at: [dx, 1.32, z + 0.13], color: t }); plate(flat, 0.95, 1.9, 0.05, { at: [dx, 1.38, z + 0.2], color: p.glow, glow: 0.9, rough: 0.2 }); bar(flat, 0.07, 0.4, 0.09, { at: [dx - 0.4, 1.25, z + 0.3], color: INK.brass })
    plate(flat, ww + 0.3, 2.1, 0.1, { at: [-w * 0.15, 1.72, z + 0.13], color: t }); plate(flat, ww, 1.8, 0.04, { at: [-w * 0.15, 1.72, z + 0.2], color: p.glow, glow: 1.1, rough: 0.15 })
    for (let i = 0; i < 4; i++) { const q = rng.range(0.24, 0.42), x = -w * 0.15 + (i - 1.5) * ww * 0.23; if (i % 2) flat.ball(q * 0.62, { at: [x, 0.95 + q * 0.5, z + 0.26], color: a, seg: 8, scale: [1, 1, 0.35] }); else flat.box([q, q * 1.5, 0.12], { at: [x, 0.95 + q * 0.6, z + 0.26], color: p.palette.main, round: 0.05 }) }
    s.box([w + 0.1, 0.72, 0.24], { at: [0, 3.42, z + 0.1], color: shade(p.palette.main, -0.1), round: 0.08 }); plate(flat, w * 0.6, 0.42, 0.05, { at: [0, 3.42, z + 0.21], color: INK.paper, bevel: 0.04 })
    awning(s, flat, w - 0.3, [0, 3.05, z + 0.12], a)
    windows(p, w, h, d, { surface: brick ? 'brick' : 'plaster', trim: t, lit: 0.35, from: 3.9, floor: 2.6, gap: 2, win: [1, 1.35] })
    flatRoof(p, w, h, d, t, 2); p.solid(w, h + 0.25, d)
  },
  apartment(p) {
    const { s, flat, rng } = p, [w, h, d] = p.size(10, 15, 9), c = p.main(rng.pick([SURFACES.brick.color, '#c9785a', '#d8b48a', '#a3705c'])), t = p.trim(INK.white), z = d / 2
    s.box([w, h, d], { at: [0, h / 2, 0], color: c, surface: 'brick', round: 0.08, shade: 0.16 }); s.box([w + 0.36, 0.9, d + 0.36], { at: [0, 0.45, 0], color: INK.stone, round: 0.1 }); bar(flat, w + 0.26, 0.24, d + 0.26, { at: [0, 3.35, 0], color: t })
    windows(p, w, h, d, { surface: 'brick', trim: t, lit: 0.4, from: 3.5, floor: 2.9, gap: 2.1, win: [1, 1.5] })
    for (const x of [-w * 0.3, w * 0.3]) pane(flat, 1.7, 1.5, [x, 2.05, z - 0.01], { frame: t, lit: rng.chance(0.5) ? p.glow : false })
    s.box([2.2, 3, 0.4], { at: [0, 1.5, z + 0.05], color: t, round: 0.1 }); plate(flat, 1.5, 2.4, 0.1, { at: [0, 1.4, z + 0.22], color: p.palette.main }); plate(flat, 0.9, 1, 0.04, { at: [0, 1.95, z + 0.31], color: p.glow, glow: 1.2 })
    s.box([2.7, 0.2, 1.3], { at: [0, 3, z + 0.6], color: p.palette.main, round: 0.09 }); s.box([2.4, 0.2, 1], { at: [0, 0.1, z + 0.6], color: INK.stone, round: 0.05 })
    const floors = Math.floor((h - 4) / 2.9)
    for (let f = 1; f < floors; f++) for (const x of [-w * 0.28, w * 0.28]) { const y = 3.5 + f * 2.9; s.box([2.3, 0.16, 1], { at: [x, y - 0.02, z + 0.45], color: INK.stone, round: 0.05 }); bar(flat, 2.3, 0.1, 0.08, { at: [x, y + 0.85, z + 0.92], color: INK.iron }); for (let i = 0; i < 6; i++) bar(flat, 0.05, 0.85, 0.05, { at: [x - 1.1 + i * 0.44, y + 0.44, z + 0.92], color: INK.iron }); if (rng.chance(0.4)) flat.puff([1.2, 0.5, 0.4], { at: [x, y + 0.95, z + 0.9], color: INK.leaf, detail: 1, seed: f + 3 }) }
    flatRoof(p, w, h, d, t, 2); p.solid(w, h + 0.25, d).hit({ size: [2.4, 0.2, 1], at: [0, 0, z + 0.6] })
  },
  tower(p) {
    const { s, flat, rng } = p, [w, h, d] = p.size(12, 34, 12), c = p.main(rng.pick(['#7f94a8', '#9aa3ad', '#6f8f96'])), t = p.trim(INK.white), glass = shade(c, -0.42)
    const block = (bw: number, bh: number, bd: number, y: number) => {
      s.box([bw - 0.3, bh, bd - 0.3], { at: [0, y + bh / 2, 0], color: glass, rough: 0.16, metal: 0.25, round: 0.1, shade: 0.1 })
      const rows = Math.floor(bh / 2.7)
      walls(flat, bw, bd, (len, z) => {
        const n = Math.max(3, Math.round(len / 1.9)), k = len / n
        for (let i = 0; i <= n; i++) bar(flat, i % n ? 0.16 : 0.4, bh, 0.22, { at: [(i - n / 2) * k * 0.985, y + bh / 2, z - 0.1], color: i % n ? shade(t, -0.05) : t, shade: 0.05 })
        for (let f = 0; f < rows; f++) { bar(flat, len - 0.1, 0.42, 0.16, { at: [0, y + (f + 1) * (bh / rows) - 0.2, z - 0.12], color: t, shade: 0 }); for (let i = 0; i < n; i++) if (rng.chance(0.3)) plate(flat, k * 0.8, bh / rows - 0.75, 0.02, { at: [(i - (n - 1) / 2) * k * 0.985, y + (f + 0.5) * (bh / rows) - 0.18, z - 0.15], color: p.glow, glow: rng.range(0.9, 1.6), rough: 0.2, bevel: 0.01 }) }
      })
      s.box([bw + 0.3, 0.5, bd + 0.3], { at: [0, y + bh, 0], color: t, round: 0.1 })
    }
    s.box([w + 1, 0.4, d + 1], { at: [0, 0.2, 0], color: INK.stone, round: 0.1 }); s.box([w - 1.4, 4, d - 1.4], { at: [0, 2, 0], color: p.glow, glow: 0.55, rough: 0.2, round: 0.1 })
    for (const x of [-1, 1]) for (const z of [-1, 1]) s.box([1.1, 4.2, 1.1], { at: [x * (w / 2 - 0.55), 2.1, z * (d / 2 - 0.55)], color: t, round: 0.1 })
    walls(s, w, d, (_l, z) => { s.box([w * 0.5, 0.26, 1.2], { at: [0, 3.2, z - 0.1], color: p.palette.main, round: 0.1 }); plate(s, 2.4, 2.7, 0.06, { at: [0, 1.6, z - 0.7], color: INK.pane, rough: 0.15 }) })
    const low = h * 0.66; block(w, low, d, 4); block(w * 0.74, h - low - 4, d * 0.74, low + 4)
    s.box([w * 0.3, 1.4, d * 0.3], { at: [0, h + 0.8, 0], color: p.palette.main, round: 0.1 }); rod(s, 0.12, 0.04, 5, { at: [0, h + 3.6, 0], color: INK.iron }).ball(0.2, { at: [0, h + 6.1, 0], color: INK.red, glow: 4, seg: 8 })
    p.solid(w, low + 4.2, d).solid(w * 0.74, h - low - 4, d * 0.74, [0, low + 4, 0])
  },
  car(p) {
    const { s, flat } = p, kind = p.pick('kind', ['hatch', 'saloon', 'van', 'pickup'] as const), c = p.main(p.rng.pick([p.palette.main, '#e05a47', '#f0c04a', '#5b8fd0', '#e8e4da', '#5d6b7d'])), van = kind === 'van', L = van ? 4.7 : kind === 'hatch' ? 3.9 : 4.6, w = 0.92, z = L / 2
    s.loft([{ at: [0, 0.6, -z], w: w * 0.84, d: 0.2, n: 4 }, { at: [0, 0.63, -z + 0.2], w: w * 0.99, d: 0.34, n: 5 }, { at: [0, van ? 0.7 : 0.64, z * 0.4], w, d: van ? 0.44 : 0.37, n: 5 }, { at: [0, 0.6, z - 0.2], w: w * 0.96, d: 0.3, n: 4.5 }, { at: [0, 0.57, z], w: w * 0.82, d: 0.18, n: 4 }], { color: c, rough: 0.35, seg: 18, shade: 0.2 })
    const cab: [number, number] = van ? [-z + 0.15, z - 0.55] : kind === 'pickup' ? [-0.35, 0.95] : kind === 'hatch' ? [-z + 0.3, 0.75] : [-1.15, 0.85], y = van ? 0.96 : 0.86, H = van ? 1.14 : 0.62, m = (cab[0] + cab[1]) / 2, len = cab[1] - cab[0]
    // The cabin is one shell. A pane that is longer and one that is wider leave the pillars standing.
    const slope = van ? 0.88 : 0.66, shell = (q: Sculpt, col: ColorLike, rough: number, kw: number, kd: number, t0: number, t1: number, dz = 0) => q.loft([t0, t1].map((t) => ({ at: [0, y - 0.08 + (H + 0.08) * t, m - 0.1 * t + dz * (1 - (1 - slope) * t)] as Vec3, w: w * (0.96 - 0.15 * t) * kw, d: (len / 2) * (1 - (1 - slope) * t) * kd, n: 6 })), { color: col, rough, seg: q === s ? 20 : 12, shade: 0 })
    shell(s, c, 0.35, 1, 1, 0, 1); shell(flat, '#2f4257', 0.12, 0.84, 1 + 0.03 / len, van ? 0.42 : 0.22, 0.86)
    for (const q of van ? [-0.52, 0.02, 0.56] : [-0.4, 0.38]) shell(flat, '#2f4257', 0.12, 1.012, van ? 0.24 : 0.33, van ? 0.42 : 0.22, 0.86, q * len * 0.5)
    if (kind === 'pickup') { bar(s, w * 1.6, 0.06, 1.7, { at: [0, 1.0, -z + 1.05], color: shade(c, -0.55) }); s.mirror((k) => s.box([0.12, 0.26, 1.8], { at: [k * w * 0.88, 1.05, -z + 1.05], color: c, rough: 0.35, round: 0.05 })); s.box([w * 1.8, 0.26, 0.12], { at: [0, 1.05, -z + 0.16], color: c, rough: 0.35, round: 0.05 }) }
    s.mirror((k) => {
      flat.ball([0.17, 0.11, 0.07], { at: [k * 0.6, 0.72, z - 0.05], color: '#fff3cf', glow: 1.6, seg: 6 }); bar(flat, 0.3, 0.12, 0.08, { at: [k * 0.58, 0.74, -z + 0.02], color: '#ff4a3a', glow: 1.2 })
      bar(flat, 0.1, 0.12, 0.18, { at: [k * (w + 0.07), y + 0.06, cab[1] - 0.3], color: c })
      for (const q of [0.62, -0.62]) { flat.lathe([[0.44, 0.04], [0, 0.05]], { at: [k * (w - 0.05), 0.37, z * q], rot: [0, 0, -k * Math.PI / 2], color: INK.black, seg: 12 }); wheel(flat, 0.36, 0.26, [k * (w - 0.08), 0.36, z * q]) }
    })
    flat.box([w * 1.75, 0.2, 0.2], { at: [0, 0.42, z - 0.04], color: INK.steel, round: 0.08 }); flat.box([w * 1.75, 0.2, 0.2], { at: [0, 0.42, -z + 0.04], color: INK.steel, round: 0.08 }); bar(flat, 0.6, 0.12, 0.05, { at: [0, 0.62, z + 0.03], color: INK.black })
    p.solid(w * 2, 0.95, L).solid(w * 1.7, H + 0.1, len, [0, 0.86, m])
  },
  tree(p) {
    const { s } = p, h = p.num('height', 4.6), c = p.main(INK.leaf), t = p.trim(INK.stone)
    s.box([1.6, 0.56, 1.6], { at: [0, 0.28, 0], color: t, round: 0.09 }); plate(p.flat, 1.3, 1.3, 0.02, { at: [0, 0.56, 0], rot: [-Math.PI / 2, 0, 0], color: '#6b4a33' })
    s.tube([[0, 0.4, 0], [0.05, h * 0.35, 0], [0, h * 0.6, 0.05]], (q) => 0.13 - q * 0.05, { color: INK.dark, seg: 7, steps: 4 })
    for (const [x, y, z, k] of [[0, 0.76, 0, 1], [0.45, 0.6, 0.2, 0.7], [-0.4, 0.62, -0.25, 0.72]] as const) s.puff([2 * k, 1.8 * k, 2 * k], { at: [x, h * y, z], color: shade(c, (k - 0.8) * 0.2), surface: 'leaf', seed: Math.round(k * 20) + (p.o.seed ?? 1), shade: 0.45, detail: k === 1 ? 3 : 2 })
    p.solid(1.6, 0.56, 1.6).hit({ kind: 'cylinder', radius: 0.16, height: h * 0.6 })
  },
  hedge(p) {
    const { s } = p, [w, h, d] = p.size(3, 0.9, 0.8), n = Math.max(2, Math.round(w / 0.8))
    s.box([w, 0.34, d], { at: [0, 0.17, 0], color: p.trim(INK.stone), surface: 'concrete', round: 0.07 })
    for (let i = 0; i < n; i++) s.puff([(w / n) * 1.45, h * 1.05, d * 1.05], { at: [(i - (n - 1) / 2) * (w / n) * 0.94, h * 0.66, 0], color: shade(p.main(INK.leaf), (i % 3) * 0.04 - 0.05), surface: 'leaf', seed: i + 2, detail: 2, shade: 0.45 })
    p.solid(w, h, d)
  },
  fountain(p) {
    const { s } = p, r = p.num('radius', 2.6), c = p.main(INK.white)
    s.lathe([[0, 0], [r, 0], [r * 1.04, 0.08], [r * 1.02, 0.5], [r * 1.06, 0.62], [r * 1.02, 0.7], [r * 0.9, 0.7], [r * 0.86, 0.6], [r * 0.86, 0.3]], { color: c, surface: 'marble', seg: 32 }); s.cylinder(r * 0.88, r * 0.88, 0.1, { at: [0, 0.46, 0], color: INK.water, surface: 'pool', seg: 28 })
    s.lathe([[0.42, 0.4], [0.34, 0.6], [0.2, 1], [0.26, 1.5], [0.9, 1.78], [1.02, 1.86], [0.96, 1.94], [0.8, 1.88], [0, 1.84]], { color: c, surface: 'marble', seg: 22 }); s.cylinder(0.86, 0.86, 0.05, { at: [0, 1.87, 0], color: INK.water, surface: 'pool', seg: 20 })
    s.lathe([[0.14, 1.8], [0.1, 2.3], [0.22, 2.5], [0, 2.62]], { color: p.trim(INK.brass), seg: 14 })
    for (let i = 0; i < 10; i++) s.group({ rot: [0, (i / 10) * TAU, 0] }, () => s.tube([[0, 1.9, 0.94], [0, 1.86, 1.12], [0, 1.4, 1.34], [0, 0.5, 1.46]], (t) => 0.05 + t * 0.03, { color: '#9fdcee', surface: 'flow', seg: 6 }))
    p.hit({ kind: 'cylinder', radius: r * 1.04, height: 0.7 }, { kind: 'cylinder', radius: 0.5, height: 2.6 })
  },
  crossing(p) {
    const [w, , d] = p.size(6, 0.02, 3), n = Math.max(3, Math.round(w / 1.05))
    for (let i = 0; i < n; i++) plate(p.flat, (w / n) * 0.55, d, 0.02, { at: [(i - (n - 1) / 2) * (w / n), 0.02, 0], rot: [-Math.PI / 2, 0, 0], color: p.main(LINE), bevel: 0.01 })
  },
  sidewalk(p) {
    const [w, h, d] = p.size(4, 0.16, 12), c = p.main(WALK)
    bar(p.flat, w - 0.4, h, d, { at: [0, h / 2 + 0.005, 0], color: c, surface: 'tiles', shade: 0 }); p.s.mirror((k) => p.s.box([0.24, h + 0.02, d], { at: [k * (w / 2 - 0.12), h / 2, 0], color: shade(c, 0.35), round: 0.05, shade: 0 })); p.solid(w, h, d)
  },
  // Square road tile with its pavements. The street runs along Z. turn it to join others.
  road(p) {
    const { flat: s } = p, kind = p.pick('kind', ['straight', 'corner', 'tee', 'cross', 'end'] as const), q = p.o.size, k = typeof q === 'number' ? q : 14, road = p.num('width', k * 0.6), side = (k - road) / 2, c = p.main(ROAD), walk = p.trim(WALK)
    bar(s, k, 0.04, k, { color: c, surface: 'asphalt', shade: 0 })
    // Open sides: south, north, west (+X), east.
    const open = { straight: [1, 1, 0, 0], corner: [1, 0, 1, 0], tee: [1, 1, 1, 0], cross: [1, 1, 1, 1], end: [1, 0, 0, 0] }[kind]
    const slab = (w: number, d: number, x: number, z: number) => { s.box([w, 0.16, d], { at: [x, 0.08, z], color: walk, surface: 'tiles', round: 0.05, seg: 1, shade: 0 }); p.solid(w, 0.16, d, [x, 0, z]) }, e = k / 2 - side / 2
    for (const x of [-1, 1]) for (const z of [-1, 1]) slab(side, side, x * e, z * e)
    if (!open[0]) slab(road, side, 0, -e); if (!open[1]) slab(road, side, 0, e); if (!open[2]) slab(side, road, e, 0); if (!open[3]) slab(side, road, -e, 0)
    const dash = (x: number, z: number, along: boolean) => plate(s, along ? 0.16 : 1.4, along ? 1.4 : 0.16, 0.02, { at: [x, 0.02, z], rot: [-Math.PI / 2, 0, 0], color: LINE, bevel: 0.01 })
    if (kind === 'straight') for (let i = 0; i < Math.round(k / 3); i++) dash(0, (i - (Math.round(k / 3) - 1) / 2) * 3, true)
    else for (const [i, x, z] of [[0, 0, -1], [1, 0, 1], [2, 1, 0], [3, -1, 0]] as const) if (open[i]) dash(x * (k / 2 - 1), z * (k / 2 - 1), x === 0)
  },
  'water-tank'(p) {
    const { s } = p, c = p.main(INK.wood)
    for (let i = 0; i < 4; i++) { const a = (i + 0.5) * Math.PI / 2; bar(s, 0.16, 1.7, 0.16, { at: [Math.sin(a) * 0.9, 0.85, Math.cos(a) * 0.9], color: INK.iron }) }
    rod(s, 1.35, 1.35, 0.14, { at: [0, 1.7, 0], color: INK.iron, seg: 18 }); rod(s, 1.25, 1.18, 2, { at: [0, 2.75, 0], color: c, surface: 'planks', seg: 18 }); for (const y of [2.1, 2.75, 3.4]) rod(p.flat, 1.27, 1.26, 0.09, { at: [0, y, 0], color: INK.iron, seg: 18 })
    s.lathe([[1.38, 3.66], [1.42, 3.74], [0.1, 4.6], [0, 4.62]], { color: p.trim(p.palette.main), seg: 18 }); p.hit({ kind: 'cylinder', radius: 1.3, height: 4.4 })
  },
  vent(p) {
    const { s, flat } = p, c = p.main(INK.steel)
    if (p.pick('kind', ['box', 'pipe'] as const) === 'pipe') { rod(s, 0.24, 0.22, 1, { at: [0, 0.5, 0], color: c, seg: 12 }); for (const y of [0.1, 0.62]) rod(flat, 0.27, 0.27, 0.09, { at: [0, y, 0], color: shade(c, -0.2), seg: 12 }); rod(flat, 0.16, 0.16, 0.2, { at: [0, 1.06, 0], color: INK.iron }); s.lathe([[0, 1.14], [0.42, 1.12], [0.43, 1.17], [0.08, 1.36], [0, 1.37]], { color: p.trim(p.palette.main), seg: 14 }); p.hit({ kind: 'cylinder', radius: 0.36, height: 1.3 }); return }
    s.box([1.7, 1.1, 1.3], { at: [0, 0.65, 0], color: c, round: 0.1 }); for (const x of [-0.6, 0.6]) bar(flat, 0.2, 0.2, 1.2, { at: [x, 0.1, 0], color: INK.iron })
    rod(flat, 0.48, 0.48, 0.12, { at: [0, 1.24, 0], color: INK.iron, seg: 16 }); for (let i = 0; i < 5; i++) { const a = i * 1.257; bar(flat, 0.13, 0.03, 0.4, { at: [Math.sin(a) * 0.22, 1.32, Math.cos(a) * 0.22], rot: [0, a, 0], color: shade(c, 0.3) }); bar(flat, 1.2, 0.07, 0.06, { at: [0, 0.4 + i * 0.13, 0.66], rot: [0.5, 0, 0], color: shade(c, -0.25) }) }
    p.solid(1.7, 1.25, 1.3)
  },
  barrier(p) {
    const { s } = p, w = p.num('length', 2.2), c = p.main('#ff8a2e'), n = 6
    s.mirror((k) => { bar(s, 0.1, 1, 0.1, { at: [k * w * 0.38, 0.5, 0], color: INK.iron }); s.box([0.14, 0.1, 0.8], { at: [k * w * 0.38, 0.05, 0], color: INK.iron, round: 0.04 }); s.ball(0.1, { at: [k * w * 0.38, 1.1, 0], color: INK.gold, glow: 2.4, seg: 10 }) })
    for (const y of [0.78, 0.44]) for (let i = 0; i < n; i++) bar(s, w / n + 0.01, 0.24, 0.07, { at: [(i - (n - 1) / 2) * (w / n), y, 0.06], color: i % 2 ? INK.white : c })
    p.solid(w, 1, 0.3)
  },
  /** Washing between two posts. */
  washing(p) {
    const { s } = p, w = p.num('length', 5), h = 2.1
    s.mirror((k) => { rod(s, 0.06, 0.05, h, { at: [k * w / 2, h / 2, 0], color: INK.iron }); bar(s, 0.08, 0.08, 1, { at: [k * w / 2, h, 0], color: INK.iron }) })
    for (const z of [-0.42, 0.42]) { bar(p.flat, w, 0.02, 0.02, { at: [0, h + 0.03, z], color: INK.white }); let x = -w / 2 + 0.3; while (x < w / 2 - 0.7) { const q = p.rng.range(0.6, 1.2), y = p.rng.range(0.7, 1.3); sheet(s, y, q, { at: [x + q, h, z], rot: [0, 0, -Math.PI / 2], color: p.rng.pick([INK.white, p.palette.main, p.palette.trim, p.glow, INK.red]), surface: 'cloth', seg: 6 }); x += q + 0.15 } }
    p.hit({ kind: 'cylinder', radius: 0.12, height: h, at: [w / 2, 0, 0] }, { kind: 'cylinder', radius: 0.12, height: h, at: [-w / 2, 0, 0] })
  },
  skylight(p) {
    const { s } = p, [w, h, d] = p.size(2.4, 0.8, 1.6)
    s.box([w, h * 0.5, d], { at: [0, h * 0.25, 0], color: p.main(INK.white), round: 0.06 })
    s.mirror((k) => { s.group({ at: [0, h * 0.5, k * d * 0.24], rot: [-Math.PI / 2 + k * 0.6, 0, 0] }, () => { plate(s, w - 0.1, d * 0.56, 0.05, { color: INK.iron }); for (const x of [-1, 0, 1]) plate(s, (w - 0.3) / 3 - 0.08, d * 0.44, 0.02, { at: [x * (w - 0.2) / 3, 0, 0.05], color: p.glow, glow: 1.4, rough: 0.2, bevel: 0.01 }) }) })
    p.solid(w, h, d)
  },
})

// ---- Places -----------------------------------------------------------------

/** Grid of streets. Blocks are the lots between them. Returns the middle of every lot. */
function streets(b: Builder, road: number, block: number) {
  const { world, size } = b, pitch = block + road, n = Math.max(1, Math.round((size - road) / pitch)), half = (n * pitch) / 2, walk = 2.6, lots: { x: number; z: number; i: number; j: number }[] = []
  world.ground({ size: size + 160, surface: 'asphalt', color: ROAD, at: b.at(0, 0) })
  for (let i = 0; i <= n; i++) { const q = -half + i * pitch; b.road(q, -half, q, half, road); b.road(-half, q, half, q, road) }
  const dash = (x: number, z: number, along: boolean) => b.box(x, z, along ? [0.18, 0.03, 1.8] : [1.8, 0.03, 0.18], { color: LINE, round: 0.008, collide: false }, 0.005)
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
    const x = -half + i * pitch, z = -half + j * pitch
    b.spot('crossings', `crossing ${i},${j}`, x, z)
    if (j < n) for (let k = 0; k < Math.floor(block / 5); k++) { const o = road / 2 + 5 + k * 5; if (o < pitch - road / 2 - 4) { dash(x, z + o, true); dash(z + o, x, false) } }
    if (j < n) for (const o of [road / 2 + 1.7, pitch - road / 2 - 1.7]) { b.prop('city/crossing', x, z + o, 0, { size: [road - 1, 2.2] }); b.prop('city/crossing', z + o, x, Math.PI / 2, { size: [road - 1, 2.2] }) }
    if (i < n && j < n) lots.push({ x: x + pitch / 2, z: z + pitch / 2, i, j })
  }
  for (const l of lots) {
    b.box(l.x, l.z, [block, 0.16, block], { color: WALK, surface: 'tiles', round: 0.06 }); b.box(l.x, l.z, [block + 0.3, 0.12, block + 0.3], { color: shade(WALK, 0.4), round: 0.05, collide: false })
    for (const [k, [x, z, t]] of ([[-1, -1, 0], [1, -1, -Math.PI / 2], [1, 1, Math.PI], [-1, 1, Math.PI / 2]] as const).entries()) {
      b.prop('city/lamp', l.x + x * (block / 2 - 0.7), l.z + z * (block / 2 - 5.5) * (k % 2 ? 1 : 1), z < 0 ? -Math.PI / 2 * x * -1 : Math.PI / 2 * x, {}, 0.16)
      if (n > 1) b.prop('city/traffic-light', l.x + x * (block / 2 - 0.6), l.z + z * (block / 2 - 0.6), t, { kind: k % 2 ? 'red' : 'green' }, 0.16)
    }
  }
  return { n, pitch, half, lots, walk }
}

plan('streets', (b) => {
  const { lots, half } = streets(b, b.num('road', 10), b.num('block', 30))
  for (const l of lots) { b.spot('lots', `lot ${l.i},${l.j}`, l.x, l.z, 0, 0.16, [b.num('block', 30) - 5.2, b.num('block', 30) - 5.2]); b.spot('spawns', 'corner', l.x + b.num('block', 30) / 2 - 1.6, l.z, Math.PI / 2, 0.16) }
  b.spawn(-half, -half + 8, 0)
})

plan('town', (b) => {
  const { rng, world } = b, road = b.num('road', 10), block = b.num('block', 28), { lots, half, pitch, n } = streets(b, road, block), edge = block / 2 - 2.6
  const middle = Math.floor((n * n) / 2)
  for (const [k, l] of lots.entries()) {
    const face = (side: number, off: number, deep: number): [number, number, number] => { const a = side * Math.PI / 2, u = Math.cos(a), v = Math.sin(a), d = edge - deep / 2; return [l.x + v * d + u * off, l.z + u * d - v * off, a] }
    const house = (name: string, side: number, off: number, size: Vec3, seed: number) => {
      const [x, z, a] = face(side, off, size[2])
      b.prop(name, x, z, a, { size, seed }, 0.16)
      const door = name === 'city/shop' ? size[0] * 0.28 : 0, [dx, dz] = [x + Math.sin(a) * (size[2] / 2 + 1.4) + Math.cos(a) * door, z + Math.cos(a) * (size[2] / 2 + 1.4) - Math.sin(a) * door]
      b.spot('doors', name.slice(5), dx, dz, a, 0.16)
    }
    const kind = k === middle ? 'park' : rng.weighted({ shops: 4, flats: 3, tower: n > 2 ? 2 : 1, park: 0.8 })
    if (kind === 'park') {
      b.box(l.x, l.z, [block - 5, 0.24, block - 5], { surface: 'grass', color: '#7fbf55', round: 0.05 }); for (const a of [0, 1]) b.box(l.x, l.z, a ? [2.6, 0.27, block - 5] : [block - 5, 0.27, 2.6], { color: '#dcc9a4', surface: 'sand', round: 0.04 })
      b.prop('city/fountain', l.x, l.z, 0, {}, 0.24)
      for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4, r = block * 0.29; world.tree({ at: b.at(l.x + Math.sin(a) * r, l.z + Math.cos(a) * r, 0.24), height: 5.5 + (i % 2), seed: k * 4 + i + 1 }); const q = i * Math.PI / 2, f = block * 0.2; b.prop('city/bench', l.x + Math.sin(q) * f + Math.cos(q) * 2, l.z + Math.cos(q) * f - Math.sin(q) * 2, q + Math.PI, {}, 0.24); b.prop('city/hedge', l.x + Math.sin(q) * block * 0.36 + Math.cos(q) * 4.6, l.z + Math.cos(q) * block * 0.36 - Math.sin(q) * 4.6, q, { size: [4, 0.8, 0.8] }, 0.24) }
      b.spot('parks', 'park', l.x, l.z, 0, 0.24, [block - 5, block - 5])
    } else if (kind === 'tower') { const w = block - 10, h = rng.range(26, 40); house('city/tower', rng.int(0, 3), 0, [w * 0.86, h, w * 0.86], rng.int(1, 4)); for (let i = 0; i < 4; i++) { const [x, z, a] = face(i, block * 0.32, 1.6); b.prop('city/tree', x, z, a, { seed: (i % 2) + 1 }, 0.16) } } else {
      const deep = 7.5, side0 = rng.int(0, 1)
      for (const side of [side0, side0 + 2]) { let x = -edge; while (x < edge - 5) { const w = Math.min(edge - x, rng.pick([7, 8, 9])); if (w < 5.5) break; const shop = kind === 'shops' || rng.chance(0.25), h = shop ? rng.pick([4.4, 7.2, 7.2, 9.8]) : rng.pick([12.5, 15.4, 18.3]); house(shop ? 'city/shop' : 'city/apartment', side, x + w / 2, [w - 0.15, h, deep], rng.int(1, 6)); x += w } }
      // The yard between the two rows.
      for (const side of [side0 + 1, side0 + 3]) { const [x, z, a] = face(side, 0, 1); b.prop('city/tree', x, z, a, { seed: 2 }, 0.16); b.prop('city/bench', x + Math.cos(a) * 2.4, z - Math.sin(a) * 2.4, a, {}, 0.16) }
      b.spot('yards', 'yard', l.x, l.z, side0 * Math.PI / 2, 0.16, [block - 6, block - 20])
    }
    // The pavement: what people leave on it.
    for (let side = 0; side < 4; side++) {
      const put = (name: string, off: number, o = {}, inset = 0.75, turn = 0) => { const a = side * Math.PI / 2, d = block / 2 - inset; b.prop(name, l.x + Math.sin(a) * d + Math.cos(a) * off, l.z + Math.cos(a) * d - Math.sin(a) * off, a + turn, o, 0.16) }
      put(rng.pick(['city/bin', 'city/hydrant', 'city/bin']), rng.range(-9, -6)); if (rng.chance(0.3)) put('city/bus-stop', rng.range(-1, 2), {}, 1.1)
      for (const q of [-0.28, 0.06, 0.3]) if (rng.chance(0.34)) { const a = side * Math.PI / 2, d = block / 2 + 1.25, off = q * block; b.prop('city/car', l.x + Math.sin(a) * d + Math.cos(a) * off, l.z + Math.cos(a) * d - Math.sin(a) * off, a + Math.PI / 2 * (rng.chance(0.5) ? 1 : -1), { kind: rng.pick(['hatch', 'saloon', 'van', 'pickup']), seed: rng.int(1, 8) }) }
      const a = side * Math.PI / 2; b.spot('spawns', 'pavement', l.x + Math.sin(a) * (block / 2 - 1.8) + Math.cos(a) * 3.4, l.z + Math.cos(a) * (block / 2 - 1.8) - Math.sin(a) * 3.4, a, 0.16)
    }
  }
  b.spawn(-half + pitch * Math.floor(n / 2), -half + pitch * 0.5, 0)
  world.horizon({ kind: 'city', distance: b.size * 0.75 + 60, height: 34, color: '#9fb0c2' })
})

plan('rooftops', (b) => {
  const { rng, world } = b, n = Math.max(3, Math.round(b.size / 18)), pitch = b.size / n, roofs: { x: number; z: number; y: number; w: number; d: number }[][] = []
  // The street far below is only there to look at.
  world.ground({ size: b.size + 260, surface: 'asphalt', color: '#6d7480', at: b.at(0, 0, -34) })
  for (let i = 0; i < n; i++) { roofs.push([]); for (let j = 0; j < n; j++) {
    const x = (i - (n - 1) / 2) * pitch, z = (j - (n - 1) / 2) * pitch, w = pitch - rng.range(2.6, 4), d = pitch - rng.range(2.6, 4), y = Math.round(rng.range(-1.6, 1.6) * 2) / 2 + (i === Math.floor(n / 2) && j === 0 ? 0 : 0), brick = rng.chance(0.6), c = brick ? rng.pick([SURFACES.brick.color, '#c9785a', '#a3705c']) : rng.pick(['#d8cbb2', '#a9b6bd'])
    roofs[i]!.push({ x, z, y, w, d })
    b.box(x, z, [w, 34 + y, d], { color: c, surface: brick ? 'brick' : 'plaster', round: 0.14 }, -34)
    b.box(x, z, [w - 0.7, 0.06, d - 0.7], { color: rng.pick(['#8b8f96', '#a59c8d', '#7f9a93']), surface: 'concrete', round: 0.02, collide: false }, y - 0.01)
    for (const [bx, bz, sx, sz] of [[0, d / 2 - 0.15, w, 0.3], [0, -d / 2 + 0.15, w, 0.3], [w / 2 - 0.15, 0, 0.3, d], [-w / 2 + 0.15, 0, 0.3, d]] as const) b.box(x + bx, z + bz, [sx + 0.1, 0.42, sz + 0.1], { color: INK.white, round: 0.08 }, y)
    b.spot('roofs', `roof ${i},${j}`, x, z, 0, y, [w, d]); b.spot('spawns', 'roof', x + w * 0.22, z - d * 0.26, rng.range(0, TAU), y)
    const kind = (i * 3 + j * 5 + (b.options.seed ?? 1)) % 5, q = Math.min(w, d) * 0.26
    if (kind === 0) b.prop('city/water-tank', x - q, z + q, 0, {}, y); else if (kind === 1) { b.box(x - q, z + q, [3.4, 2.7, 3], { color: c, surface: brick ? 'brick' : 'plaster', round: 0.12 }, y); b.box(x - q, z + q, [3.8, 0.24, 3.4], { color: INK.white, round: 0.08 }, y + 2.7); b.spot('doors', 'stairs', x - q, z + q - 2.2, Math.PI, y); b.box(x - q, z + q - 1.5, [1.1, 2.1, 0.12], { color: b.p.main, round: 0.04, collide: false }, y) } else if (kind === 2) { b.prop('city/hedge', x, z + d * 0.33, 0, { size: [w * 0.6, 0.9, 0.9] }, y); b.prop('city/bench', x, z + d * 0.18, Math.PI, {}, y) } else if (kind === 3) b.prop('city/billboard', x, z + d * 0.28, Math.PI, { size: [w * 0.55, 2.6, 0.3], height: 1.6 }, y)
    b.prop('city/vent', x + q, z + q * (kind === 3 ? -0.2 : 1), 0, {}, y); b.prop('city/vent', x + q * 1.1, z - q * 0.2, 0, { kind: 'pipe' }, y); if (rng.chance(0.6)) world.crate({ at: b.at(x - q * 1.2, z - q, y), size: 1.2, turn: rng.range(-0.4, 0.4) })
  } }
  // Planks and slopes over every gap, so every roof can be reached.
  const bridge = (a: { x: number; z: number; y: number; w: number; d: number }, c: typeof a, along: boolean) => {
    const off = rng.range(-0.2, 0.2) * pitch * 0.6, x0 = along ? a.x + a.w / 2 - 0.55 : a.x + off, z0 = along ? a.z + off : a.z + a.d / 2 - 0.55, x1 = along ? c.x - c.w / 2 + 0.55 : c.x + off, z1 = along ? c.z + off : c.z - c.d / 2 + 0.55
    const up = c.y >= a.y, len = Math.hypot(x1 - x0, z1 - z0), low = Math.min(a.y, c.y) + 0.42, h = Math.abs(c.y - a.y), t = (along ? Math.PI / 2 : 0) + (up ? 0 : Math.PI), mx = (x0 + x1) / 2, mz = (z0 + z1) / 2
    world.piece('plank', (s) => { for (const k of [-0.5, 0, 0.5]) s.box([0.46, 0.12, Math.hypot(len, h) + 0.5], { at: [k, h / 2 + 0.02, 0], rot: [-Math.atan2(h, len), 0, 0], color: shade(INK.plank, k * 0.12), surface: 'planks', round: 0.03 }); for (const k of [-0.36, 0.36]) s.box([1.6, 0.1, 0.16], { at: [0, h * (k + 0.5) + 0.1, k * len], rot: [-Math.atan2(h, len), 0, 0], color: INK.dark, round: 0.03 }) }, [{ kind: h > 0.05 ? 'ramp' : 'box', size: [1.5, Math.max(h, 0.08), len] }], { at: b.at(mx, mz, low), turn: t })
    // Two steps up to the plank over the raised edge.
    for (const [sx, sz, sy, dir] of [[x0, z0, a.y, -1], [x1, z1, c.y, 1]] as const) b.box(sx + (along ? dir * 0.75 : 0), sz + (along ? 0 : dir * 0.75), along ? [0.7, 0.26, 1.7] : [1.7, 0.26, 0.7], { color: INK.dark, surface: 'planks', round: 0.05 }, sy)
    b.site.roads.push({ from: b.at(x0, z0, a.y), to: b.at(x1, z1, c.y), width: 1.5 })
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { if (i + 1 < n) bridge(roofs[i]![j]!, roofs[i + 1]![j]!, true); if (j + 1 < n) bridge(roofs[i]![j]!, roofs[i]![j + 1]!, false) }
  const r = roofs[Math.floor(n / 2)]![0]!; b.spawn(r.x, r.z - r.d * 0.25, 0, r.y)
  world.horizon({ kind: 'city', distance: b.size * 0.8 + 50, height: 30, color: '#93a5b8' })
})
