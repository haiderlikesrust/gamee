import * as THREE from 'three'
import { shade, TAU, type ColorLike, type Vec3 } from './math'
import type { Sculpt } from './sculpt'
import { bar, extrude, INK, kit, plan, rod, sheet, shove, spotMatrix, SURFACES, type Pen } from './surfaces2'

// Sport: pitches and courts, what stands on them and who watches.

const HALF = Math.PI / 2, LINE = '#f6f6ee'
const metal = { color: INK.steel, metal: 0.35, rough: 0.45 } as const

/** Net of thin bars facing +Z. at is its left bottom corner. */
function mesh(s: Sculpt, w: number, h: number, gap: number, o: { at?: Vec3; rot?: Vec3 } = {}, t = 0.018) {
  s.group(o, () => { const n = Math.max(1, Math.round(w / gap)), m = Math.max(1, Math.round(h / gap)); for (let i = 0; i <= n; i++) bar(s, t, h, t, { at: [(i / n) * w, h / 2, 0], color: INK.white, shade: 0 }); for (let i = 0; i <= m; i++) bar(s, w, t, t, { at: [w / 2, (i / m) * h, 0], color: INK.white, shade: 0 }) })
}
/** One fan. Vertices with metal 1 take the colour of their copy, the rest stays. */
const fan = (skin: string, hair: string) => (s: Sculpt) => {
  s.loft([{ at: [0, 0, 0.06], w: 0.17, d: 0.2, n: 3 }, { at: [0, 0.34, 0], w: 0.22, d: 0.14, n: 3 }, { at: [0, 0.58, 0], w: 0.1, d: 0.09 }], { color: '#ffffff', metal: 1, seg: 6, shade: 0.25 }); s.mirror((k) => s.group({ at: [k * 0.2, 0.46, 0], rot: [0, 0, -k * 0.5] }, () => { bar(s, 0.08, 0.34, 0.08, { at: [0, 0.16, 0], color: '#ffffff', metal: 1 }); bar(s, 0.075, 0.09, 0.075, { at: [0, 0.37, 0], color: skin }) }))
  s.geometry(HEAD, { at: [0, 0.74, 0.01], scale: [0.15, 0.17, 0.15], color: skin }); s.geometry(HEAD, { at: [0, 0.8, -0.035], scale: [0.16, 0.14, 0.15], color: hair })
}
/** A block of seats seen from +Z, first row in front. */
function seats(p: Pen, w: number, rows: number, deep: number, rise: number, fill: number) {
  const { flat, rng } = p, c = p.main(), at: THREE.Matrix4[][] = [[], []], n = Math.max(1, Math.floor((w - 0.4) / 0.62))
  for (let r = 0; r < rows; r++) {
    const z = -deep * (r + 0.5), y = 0.55 + rise * r
    bar(flat, w, y, deep, { at: [0, y / 2, z], color: shade('#b9bcc4', (r % 2) * -0.05), surface: 'concrete', shade: 0.05 }); bar(flat, w - 0.4, 0.1, 0.4, { at: [0, y + 0.32, z - 0.05], color: r % 2 ? shade(c, -0.08) : c }); bar(flat, w - 0.4, 0.42, 0.08, { at: [0, y + 0.52, z - 0.28], color: r % 2 ? shade(c, -0.08) : c })
    for (let i = 0; i < n; i++) if (rng.chance(fill)) at[(i + r) % 2]!.push(spotMatrix((i - (n - 1) / 2) * 0.62 + rng.range(-0.05, 0.05), y + 0.36, z, rng.range(-0.25, 0.25), rng.range(0.92, 1.1)))
  }
  const shirts = [c, p.trim(INK.white), c, p.palette.glow, '#e8e4da', shade(c, 0.15), '#3f5f8d', '#d9503f']
  for (const [i, m] of at.entries()) if (m.length) p.many(m, (q) => q.group({}, () => fan(['#e8b48c', '#8a5a3c'][i]!, ['#4a3226', '#23201f'][i]!)(q)), m.map(() => rng.pick(shirts)))
  for (const x of [-1, 1]) bar(flat, 0.2, 0.55 + rise * rows, deep * rows, { at: [x * (w / 2 + 0.1), (0.55 + rise * rows) / 2 - rise / 2, -deep * rows / 2], color: '#9a9ea8', surface: 'concrete' })
}

kit('sport', {
  // The ball is in when goal.touches(ball.position). kind: big, small.
  goal(p) {
    const small = p.pick('kind', ['big', 'small'] as const) === 'small', { s, flat } = p, [w, h, d] = p.size(small ? 3 : 7.3, small ? 2 : 2.45, small ? 1.1 : 2), c = p.main(INK.white), t = small ? 0.07 : 0.1, post = { color: c, rough: 0.35 }
    s.mirror((k) => { rod(s, t, t, h, { at: [k * w / 2, h / 2, 0], ...post, seg: 10 }); s.tube([[k * w / 2, h, 0], [k * w / 2, h - 0.05, -d * 0.45], [k * w / 2, 0.05, -d]], t * 0.5, { color: shade(c, -0.25), seg: 6, steps: 5 }) }); s.group({ at: [0, h, 0], rot: [0, 0, HALF] }, () => rod(s, t, t, w + t * 2, { ...post, seg: 10 })); bar(s, w, t, t, { at: [0, 0.05, -d], color: shade(c, -0.25) })
    const g = small ? 0.3 : 0.42, a = Math.atan2(d * 0.55, h - 0.1), l = Math.hypot(d * 0.55, h - 0.1); mesh(flat, w, l, g, { at: [-w / 2, 0.05, -d], rot: [a, 0, 0] }); mesh(flat, w, d * 0.45, g, { at: [-w / 2, h - 0.05, -d * 0.45], rot: [HALF - 0.06, 0, 0] }); s.mirror((k) => mesh(flat, d * 0.7, h * 0.94, g, { at: [k * w / 2, 0.03, -d * 0.72], rot: [0, -HALF, 0] }))
    p.solid(t * 2, h, t * 2, [w / 2, 0, 0]).solid(t * 2, h, t * 2, [-w / 2, 0, 0]).solid(w, t * 2, t * 2, [0, h - t, 0]).hit({ size: [w, h, 0.12], at: [0, 0, -d], seeThrough: true }, { size: [0.12, h, d], at: [w / 2, 0, -d / 2], seeThrough: true }, { size: [0.12, h, d], at: [-w / 2, 0, -d / 2], seeThrough: true }).zone([w - 0.2, h - 0.1, d - 0.25], [0, 0.1, -d / 2 - 0.12])
  },
  // Across a court. height 1 for tennis, 2.4 for volleyball.
  net(p) {
    const { s, flat } = p, w = p.num('width', 10), h = p.num('height', 1.05), low = h > 1.5 ? h - 1 : 0.05, c = p.main()
    s.mirror((k) => { rod(s, 0.08, 0.07, h + 0.12, { at: [k * w / 2, (h + 0.12) / 2, 0], color: c }); rod(s, 0.3, 0.26, 0.08, { at: [k * w / 2, 0.04, 0], color: shade(c, -0.2), seg: 12 }) }); mesh(flat, w, h - low, 0.3, { at: [-w / 2, low, 0] }); bar(s, w, 0.1, 0.05, { at: [0, h, 0], color: INK.white }); if (low > 0.1) bar(s, w, 0.07, 0.04, { at: [0, low, 0], color: INK.white }); p.hit({ size: [w, h, 0.12], seeThrough: true })
  },
  hoop(p) {
    const { s, flat } = p, h = p.num('height', 3.05), c = p.main(), rim = 0.32, z = 0.42
    s.box([1.1, 0.24, 1.3], { at: [0, 0.12, -1.35], color: INK.iron, round: 0.08 }); s.tube([[0, 0.2, -1.4], [0, h * 0.7, -1.4], [0, h + 0.35, -1], [0, h + 0.4, -0.12]], 0.1, { color: INK.iron, seg: 8, steps: 8 }); s.box([1.85, 1.2, 0.09], { at: [0, h + 0.4, 0], color: INK.white, round: 0.04 }); const e = 0.05; for (const [w, q, y, t] of [[1.85, 1.2, h + 0.4, 0.07], [0.62, 0.46, h + 0.25, 0.05]] as const) for (const k of [-1, 1]) { bar(flat, w, t, 0.02, { at: [0, y + k * (q / 2 - t / 2), e], color: c }); bar(flat, t, q, 0.02, { at: [k * (w / 2 - t / 2), y, e], color: c }) }
    s.torus(rim, 0.028, { at: [0, h, z], color: '#ff6a2a', seg: 18 }); bar(s, 0.16, 0.05, 0.12, { at: [0, h, 0.09], color: '#ff6a2a' }); for (let i = 0; i < 10; i++) for (const k of [-1, 1]) { const a = (i / 10) * TAU, b = a + k * 0.7; flat.tube([[Math.sin(a) * rim, h - 0.02, z + Math.cos(a) * rim], [Math.sin(b) * rim * 0.62, h - 0.46, z + Math.cos(b) * rim * 0.62]], 0.011, { color: INK.white, seg: 3, steps: 1 }) }
    p.solid(1.85, 1.2, 0.12, [0, h - 0.2, 0]).solid(1.1, 0.24, 1.3, [0, 0, -1.35]).hit({ kind: 'cylinder', radius: 0.12, height: h, at: [0, 0, -1.4] }); for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; p.hit({ kind: 'sphere', radius: 0.035, at: [Math.sin(a) * rim, h, z + Math.cos(a) * rim], seeThrough: true }) } p.zone([rim * 1.5, 0.25, rim * 1.5], [0, h - 0.42, z])
  },
  // kind: pin (golf), corner, finish.
  flag(p) {
    const { s } = p, kind = p.pick('kind', ['pin', 'corner', 'finish'] as const), h = p.num('height', kind === 'corner' ? 1.5 : 2.4), c = p.main(kind === 'finish' ? INK.white : p.palette.glow), w = kind === 'pin' ? 0.8 : kind === 'corner' ? 0.5 : 1.1, k = w * 0.66
    rod(s, 0.032, 0.026, h, { at: [0, h / 2, 0], color: p.trim(INK.white), seg: 7 }); s.ball(0.05, { at: [0, h + 0.03, 0], color: INK.brass, seg: 7 })
    if (kind === 'finish') for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) sheet(s, w / 5, k / 3, { at: [0.03 + (i * w) / 5, h - k + (j * k) / 3 - 0.04, 0], color: (i + j) % 2 ? INK.black : c, surface: 'cloth', seg: 2 }); else { const g = new THREE.PlaneGeometry(1, 1, 8, 1).translate(0.5, 0, 0), q = g.getAttribute('position'); for (let i = 0; i < q.count; i++) q.setY(i, q.getY(i) * (1 - q.getX(i) * 0.96)); g.computeVertexNormals(); s.geometry(g, { at: [0.03, h - k / 2 - 0.04, 0], scale: [w, k, 1], color: c, surface: 'cloth', shade: 0 }); g.dispose() }
    if (p.o.collide !== false && kind !== 'pin') p.hit({ kind: 'cylinder', radius: 0.05, height: h, seeThrough: true })
  },
  // Golf hole: a dark cup with a rim. touches(ball) is true over it.
  hole(p) { const { flat } = p, r = p.num('radius', 0.28); rod(flat, r, r, 0.02, { at: [0, 0.012, 0], color: '#15181f', seg: 20, shade: 0 }); flat.torus(r, 0.022, { at: [0, 0.016, 0], color: p.main(INK.white), seg: 20 }); if (p.o.flag !== false) { rod(p.s, 0.02, 0.018, 2, { at: [0, 1, 0], color: INK.white, seg: 6 }); sheet(p.s, 0.62, 0.4, { at: [0.02, 1.56, 0], color: p.trim(p.palette.glow), surface: 'cloth', seg: 6 }) } p.zone([r * 1.6, 0.5, r * 1.6]).live((q) => { q.react = () => {} }) },
  // Throws back whoever touches it. knock sets how hard.
  bumper(p) {
    const r = p.num('radius', 0.8), h = p.num('height', 0.9), c = p.main(), { s } = p
    s.lathe([[r * 1.05, 0], [r * 1.05, 0.12], [r * 0.7, 0.16], [r * 0.7, h * 0.4]], { color: p.trim(INK.white), seg: 18 }); p.part('ring', [0, h * 0.45, 0], (q) => { q.torus(r * 0.82, r * 0.24, { color: c, rough: 0.35, seg: 20 }) }); p.part('cap', [0, h * 0.7, 0], (q) => { q.lathe([[r * 0.7, -h * 0.3], [r * 0.95, 0], [r * 0.9, h * 0.16], [r * 0.5, h * 0.28], [0, h * 0.3]], { color: p.trim(INK.white), seg: 18 }); extrude(q, Array.from({ length: 10 }, (_, i) => { const a = HALF + (i / 10) * TAU, k = r * (i % 2 ? 0.2 : 0.46); return [Math.cos(a) * k, Math.sin(a) * k] as [number, number] }), 0.03, { at: [0, h * 0.295, 0], rot: [-HALF, 0, 0], color: p.glow, glow: 1.6, bevel: 0.01 }) })
    p.hit({ kind: 'cylinder', radius: r, height: h }).zone([r * 2 + 0.3, h + 0.25, r * 2 + 0.3]); p.live((q) => { let k = 0; q.react = (who) => { shove(who, q.position, Number(q.options.knock ?? 11), 3); k = 1 }; return (dt) => { k = Math.max(0, k - dt * 3); const w = Math.sin(k * 22) * k; q.parts.ring!.scale.set(1 + w * 0.22, 1, 1 + w * 0.22); q.parts.cap!.position.y = h * 0.7 + k * 0.16 } })
  },
  ramp(p) {
    const { s, flat } = p, [w, h, d] = p.size(3, 1.2, 3.4), c = p.main(), a = Math.atan2(h, d), l = Math.hypot(h, d)
    s.group({ rot: [0, -HALF, 0] }, () => extrude(s, [[-d / 2, 0], [d / 2, 0], [d / 2, h]], w, { color: c, bevel: 0.03 })); for (let i = 0; i < 3; i++) flat.group({ at: [0, h * (0.22 + i * 0.26), d * (-0.28 + i * 0.26)], rot: [-HALF - a, 0, 0] }, () => extrude(flat, [[-w * 0.3, -l * 0.07], [0, l * 0.03], [w * 0.3, -l * 0.07], [w * 0.3, l * 0.0], [0, l * 0.1], [-w * 0.3, 0]], 0.03, { at: [0, 0, 0.02], color: INK.white, bevel: 0 })); s.mirror((k) => s.box([0.12, 0.14, l], { at: [k * w / 2, h / 2 + 0.05, 0], rot: [-a, 0, 0], color: p.trim(INK.white), round: 0.05 })); p.hit({ kind: 'ramp', size: [w, h, d] })
  },
  // Rows of seats full of people who jump. crowd is how full, 0 to 1. The front row starts at z 0.
  stands(p) { const w = p.num('width', 14), rows = p.num('rows', 6); seats(p, w, rows, 0.95, 0.55, p.num('crowd', 0.85)); p.s.box([w + 0.4, 1, 0.16], { at: [0, 0.5, 0.05], color: p.trim(INK.white), round: 0.04 }); if (p.o.roof) { const d = rows * 0.95, y = 0.55 * rows + 3.4; p.s.group({ at: [0, y, -d * 0.55], rot: [-0.12, 0, 0] }, () => p.s.box([w + 0.8, 0.22, d * 1.1], { color: p.trim(INK.white), round: 0.08 })); for (const x of [-1, 1]) bar(p.s, 0.28, y, 0.28, { at: [x * (w / 2 - 0.4), y / 2, -d - 0.1], color: INK.iron }) } p.hit({ kind: 'ramp', size: [w, 0.55 * rows + 0.4, 0.95 * rows], at: [0, 0, -0.95 * rows / 2], turn: Math.PI }, { size: [w + 0.4, 1, 0.2] }, { size: [w, 0.55 * rows + 1.2, 0.2], at: [0, 0, -0.95 * rows] }) },
  floodlight(p) {
    const { s, flat } = p, h = p.num('height', 12), c = p.main(INK.iron)
    s.lathe([[0.55, 0], [0.5, 0.5], [0.24, 0.8], [0.15, h]], { color: c, seg: 8 }); s.group({ at: [0, h, 0.1], rot: [0.42, 0, 0] }, () => { s.box([3.6, 1.9, 0.25], { color: c, round: 0.06 }); for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) s.group({ at: [(i - 1.5) * 0.85, (j - 0.5) * 0.86, 0.14], rot: [HALF, 0, 0] }, () => s.lathe([[0.32, 0], [0.38, 0.16], [0.32, 0.16]], { color: INK.steel, seg: 10 })) }); flat.group({ at: [0, h, 0.1], rot: [0.42, 0, 0] }, () => { for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) flat.group({ at: [(i - 1.5) * 0.85, (j - 0.5) * 0.86, 0.22], rot: [HALF, 0, 0] }, () => rod(flat, 0.31, 0.31, 0.06, { color: '#fff6dc', glow: 4.5, seg: 10 })) }); p.lamp([0, h - 1, 1.5], 60, 40, '#fff2d6').hit({ kind: 'cylinder', radius: 0.4, height: h })
  },
  // board.show('2 : 1', '12:40') writes on it.
  scoreboard(p) { const { s, flat } = p, [w, h] = p.size(6, 2.6, 0.5), y = p.num('up', 3), c = p.main(INK.black); s.box([w + 0.5, h + 0.5, 0.5], { at: [0, y + h / 2, 0], color: c, round: 0.12 }); s.mirror((k) => { rod(s, 0.16, 0.14, y, { at: [k * w * 0.36, y / 2, -0.05], ...metal }); s.box([0.7, 0.16, 0.7], { at: [k * w * 0.36, 0.08, -0.05], color: INK.stone, round: 0.05 }) }); s.box([w * 0.5, 0.34, 0.4], { at: [0, y + h + 0.36, 0], color: p.trim(p.palette.main), round: 0.12 }); for (let i = 0; i < 9; i++) flat.ball(0.07, { at: [(i - 4) * (w / 9), y + h + 0.13, 0.27], color: p.glow, glow: 3, seg: 6 }); p.screen([0, y + h / 2, 0.262], w, h, { color: '#141a26' }).solid(w + 0.5, h + 0.6, 0.5, [0, y - 0.2, 0]).solid(0.3, y, 0.3, [w * 0.36, 0, 0]).solid(0.3, y, 0.3, [-w * 0.36, 0, 0]) },
  // Bowling lane along +Z with gutters. Pins stand at length - 1.6.
  lane(p) {
    const { s, flat } = p, w = p.num('width', 1.6), l = p.num('length', 18), c = p.main('#d9a86a'), n = 9
    for (let i = 0; i < n; i++) bar(flat, w / n, 0.12, l, { at: [(i - (n - 1) / 2) * (w / n), 0.06, l / 2], color: shade(c, ((i * 5) % 4 - 1.5) * 0.035), surface: 'wood', rough: 0.25, shade: 0 }); s.mirror((k) => { flat.mirror(() => {}); bar(flat, 0.4, 0.03, l, { at: [k * (w / 2 + 0.2), 0.015, l / 2], color: '#3a3f4c' }); s.box([0.2, 0.26, l], { at: [k * (w / 2 + 0.5), 0.13, l / 2], color: p.trim(p.palette.main), round: 0.05 }); p.solid(0.2, 0.26, l, [k * (w / 2 + 0.5), 0, l / 2]) }); for (let i = -2; i <= 2; i++) extrude(flat, [[-0.06, 0], [0.06, 0], [0, 0.34]], 0.01, { at: [i * w * 0.18, 0.123, l * 0.24 + (2 - Math.abs(i)) * 0.35], rot: [HALF, 0, 0], scale: [1, 1, -1], color: '#8a4a2a', bevel: 0 }); for (let i = -3; i <= 3; i++) rod(flat, 0.03, 0.03, 0.01, { at: [i * w * 0.12, 0.124, l * 0.1], color: '#8a4a2a', seg: 8 }); bar(flat, w, 0.01, 0.06, { at: [0, 0.123, 0.4], color: INK.black })
    p.solid(w, 0.12, l, [0, 0, l / 2])
  },
  pin(p) { pinAt(p, 0, 0); p.hit({ kind: 'cylinder', radius: 0.11, height: 0.76 }) },
  // Ten pins in their triangle, tip toward -Z. For pins that fall make ten sport/pin with dynamic: true.
  pins(p) { for (const [x, z] of PINS) { pinAt(p, x, z); p.hit({ kind: 'cylinder', radius: 0.11, height: 0.76, at: [x, 0, z] }) } },
  cone(p) { const { s } = p, c = p.main('#ff7a2a'), k = p.num('size', 0.7); s.group({ scale: k }, () => { s.box([0.7, 0.07, 0.7], { at: [0, 0.035, 0], color: c, round: 0.03 }); s.lathe([[0.27, 0.06], [0.15, 0.55]], { color: c, seg: 12, shade: 0 }); s.lathe([[0.215, 0.32], [0.155, 0.56]], { color: INK.white, seg: 12, shade: 0 }); s.lathe([[0.152, 0.55], [0.06, 0.96], [0, 0.98]], { color: c, seg: 12, shade: 0 }) }); p.hit({ kind: 'cylinder', radius: 0.24 * k, height: 0.95 * k }) },
  hurdle(p) { const { s } = p, w = p.num('width', 1.6), h = p.num('height', 0.85), c = p.main(); s.mirror((k) => { bar(s, 0.07, h, 0.07, { at: [k * w * 0.42, h / 2, 0], ...metal }); bar(s, 0.07, 0.06, 0.7, { at: [k * w * 0.42, 0.03, -0.25], ...metal }) }); for (let i = 0; i < 5; i++) bar(s, w / 5 + 0.002, 0.2, 0.06, { at: [(i - 2) * (w / 5), h, 0], color: i % 2 ? INK.white : c }); p.solid(w, h + 0.1, 0.14) },
  // 6 x 4 m minigolf piece on turf with wooden edges. kind: straight, end, corner, open.
  fairway(p) {
    const { s, flat } = p, kind = p.pick('kind', ['straight', 'end', 'corner', 'open'] as const), [w, , d] = p.size(4, 0.2, 4), c = p.main(SURFACES.turf.color), wood = p.trim(INK.plank), t = 0.22, H = 0.42, edge = (x: number, z: number, along: boolean) => { const l = along ? d + t * 2 : w; s.box(along ? [t, H, l] : [l, H, t], { at: [x, H / 2 - 0.02, z], color: wood, surface: 'planks', round: 0.05 }); p.solid(along ? t : l, H, along ? l : t, [x, 0, z]) }
    bar(flat, w, 0.1, d, { at: [0, 0.05, 0], color: c, surface: 'turf', shade: 0 }); for (let i = 0; i < 4; i += 2) bar(flat, w, 0.004, d / 4, { at: [0, 0.102, (i - 1.5) * (d / 4)], color: shade(c, 0.07), surface: 'turf', shade: 0 }); p.solid(w, 0.1, d); if (kind !== 'open') { edge(-w / 2 - t / 2, 0, true); if (kind !== 'corner') edge(w / 2 + t / 2, 0, true); if (kind === 'end' || kind === 'corner') edge(0, d / 2 + t / 2, false) }
  },
  podium(p) { const { s, flat } = p, c = p.main(), step = (x: number, h: number, col: ColorLike, n: number) => { s.box([1.4, h, 1.4], { at: [x, h / 2, 0], color: c, round: 0.08 }); s.box([1.5, 0.12, 1.5], { at: [x, h, 0], color: col, round: 0.05 }); for (let i = 0; i < n; i++) bar(flat, 0.09, 0.42, 0.04, { at: [x + (i - (n - 1) / 2) * 0.2, h * 0.5, 0.71], color: INK.white }); p.solid(1.45, h + 0.06, 1.45, [x, 0, 0]) }; step(0, 1.2, INK.gold, 1); step(-1.45, 0.85, '#cfd6e0', 2); step(1.45, 0.6, '#c98a55', 3) },
  trophy(p) { const { s } = p, c = p.main(INK.gold), look = { color: c, metal: 0.55, rough: 0.3 }, k = p.num('size', 0.8); s.group({ scale: k }, () => { s.box([0.5, 0.2, 0.5], { at: [0, 0.1, 0], color: INK.dark, surface: 'marble', round: 0.04 }); s.lathe([[0.16, 0.2], [0.06, 0.3], [0.05, 0.42], [0.18, 0.5], [0.29, 0.72], [0.31, 1], [0.27, 1], [0.24, 0.74], [0, 0.56]], { ...look, seg: 18 }); s.mirror((q) => s.tube([[q * 0.28, 0.92, 0], [q * 0.46, 0.9, 0], [q * 0.42, 0.66, 0], [q * 0.22, 0.6, 0]], 0.028, { ...look, seg: 6, steps: 7 })); extrude(s, Array.from({ length: 10 }, (_, i) => { const a = HALF + (i / 10) * TAU, q = i % 2 ? 0.045 : 0.1; return [Math.cos(a) * q, Math.sin(a) * q] as [number, number] }), 0.03, { at: [0, 0.8, 0.3], color: INK.white, bevel: 0.008 }) }) },
})
const HEAD = new THREE.SphereGeometry(1, 6, 4)
const PINS: readonly (readonly [number, number])[] = [[0, 0], [-0.17, 0.3], [0.17, 0.3], [-0.34, 0.6], [0, 0.6], [0.34, 0.6], [-0.51, 0.9], [-0.17, 0.9], [0.17, 0.9], [0.51, 0.9]]
function pinAt(p: Pen, x: number, z: number) { p.s.lathe([[0.06, 0], [0.105, 0.16], [0.115, 0.26], [0.07, 0.44], [0.045, 0.53], [0.062, 0.65], [0.04, 0.74], [0, 0.76]], { at: [x, 0, z], color: p.main(INK.white), rough: 0.3, seg: 12, shade: 0.08 }); for (const y of [0.49, 0.54]) rod(p.s, 0.056, 0.054, 0.022, { at: [x, y, z], color: p.trim(INK.red), seg: 12 }) }

// ---- The stadium ------------------------------------------------------------

const ringLine = (s: Sculpt, r: number, t: number, at: Vec3, arc = 1, turn = 0) => { const n = Math.max(6, Math.round(r * 7 * arc)); for (let i = 0; i < n; i++) { const a = turn + ((i + 0.5) / n) * TAU * arc; bar(s, t, 0.012, (TAU * arc * r) / n + 0.03, { at: [at[0] + Math.cos(a) * r, at[1], at[2] + Math.sin(a) * r], rot: [0, -a, 0], color: LINE, shade: 0 }) } }

plan('stadium', (b) => {
  const { world, rng } = b, kind = String(b.options.kind ?? 'football'), court = kind === 'court', arena = kind === 'arena', S = b.size, W = S * (court ? 0.34 : 0.44), L = S * (court ? 0.56 : 0.66), w = W / 2, l = L / 2, main = b.p.main, crowd = b.num('crowd', 0.85), T = 0.14
  world.ground({ size: S + 90, surface: 'concrete', color: '#8d929c', at: b.at(0, 0) })
  world.piece('pitch', (s) => {
    const line = (x: number, z: number, a: number, c: number) => bar(s, a, 0.012, c, { at: [x, 0.045, z], color: LINE, shade: 0 }), n = 12
    if (kind === 'football') { bar(s, W + 6, 0.02, L + 6, { at: [0, 0.01, 0], color: shade(SURFACES.turf.color, -0.1), surface: 'turf', shade: 0 }); for (let i = 0; i < n; i++) bar(s, W, 0.02, L / n, { at: [0, 0.025, (i - (n - 1) / 2) * (L / n)], color: shade(SURFACES.turf.color, i % 2 ? 0.03 : -0.03), surface: 'turf', shade: 0 }) } else { bar(s, W + 5, 0.02, L + 5, { at: [0, 0.01, 0], color: arena ? '#c7a878' : main, surface: arena ? 'sand' : 'plain', shade: 0 }); if (!arena) bar(s, W, 0.02, L, { at: [0, 0.025, 0], color: '#d9a86a', surface: 'wood', rough: 0.62, shade: 0 }) }
    if (arena) { ringLine(s, Math.min(w, l) * 0.8, 0.3, [0, 0.03, 0]); return }
    line(0, 0, W, T); for (const k of [-1, 1]) { line(k * w, 0, T, L + T); line(0, k * l, W, T) } ringLine(s, court ? 1.8 : S * 0.085, T, [0, 0.045, 0]); if (!court) rod(s, 0.2, 0.2, 0.012, { at: [0, 0.046, 0], color: LINE, seg: 12, shade: 0 })
    for (const k of [-1, 1]) { const bw = court ? 4.9 : W * 0.56, bd = court ? 5.8 : L * 0.15; line(0, k * (l - bd), bw, T); for (const q of [-1, 1]) line(q * bw / 2, k * (l - bd / 2), T, bd); if (court) { ringLine(s, 1.8, T, [0, 0.045, k * (l - bd)]); ringLine(s, 6.6, T, [0, 0.045, k * (l - 1.4)], 0.5, k > 0 ? Math.PI : 0) } else { line(0, k * (l - bd * 0.4), bw * 0.5, T); for (const q of [-1, 1]) { line(q * bw * 0.25, k * (l - bd * 0.2), T, bd * 0.4); ringLine(s, 1, T, [q * w, 0.045, k * l], 0.25, q > 0 ? (k > 0 ? Math.PI : HALF) : k > 0 ? -HALF : 0) } rod(s, 0.16, 0.16, 0.012, { at: [0, 0.046, k * (l - bd * 0.7)], color: LINE, seg: 10, shade: 0 }) } }
  }, [], { at: b.at(0, 0) })
  if (kind === 'football') for (const k of [-1, 1]) { b.keepProp('goals', 'sport/goal', 0, k * l, k > 0 ? Math.PI : 0, { size: [Math.min(7.3, W * 0.2), 2.45, 2] }); b.spot('goals', k < 0 ? 'home' : 'away', 0, k * l, k > 0 ? Math.PI : 0); for (const q of [-1, 1]) { b.prop('sport/flag', q * w, k * l, 0, { kind: 'corner' }); b.spot('corners', 'corner', q * w, k * l) } }
  if (court) for (const k of [-1, 1]) { b.keepProp('goals', 'sport/hoop', 0, k * (l - 1.1), k > 0 ? Math.PI : 0); b.spot('goals', k < 0 ? 'home' : 'away', 0, k * (l - 1.6), k > 0 ? Math.PI : 0) }
  // Boards around the field, seats behind them, lights in the corners.
  const gx = w + 4.2, gz = l + 4.2, rows = Math.max(3, Math.round(S / 13)), cols = [main, b.p.glow, INK.white, b.p.trim]
  for (const k of [-1, 1]) { for (let i = 0; i < 8; i++) if (kind !== 'arena') b.box(k * (gx - 1), (i - 3.5) * (L / 8), [0.2, 0.85, L / 8 - 0.12], { color: cols[(i + (k > 0 ? 1 : 0)) % 4], round: 0.04 }); for (let i = 0; i < 6; i++) if (kind !== 'arena' && (i < 2 || i > 3 || court)) b.box((i - 2.5) * (W / 6), k * (gz - 1), [W / 6 - 0.12, 0.85, 0.2], { color: cols[(i + 2) % 4], round: 0.04 }) }
  const block = 12, na = Math.max(1, Math.round((L + 5) / block)), nb = Math.max(1, Math.round((W + 5) / block)), away = shade(b.p.glow, -0.05)
  for (const k of [-1, 1]) { for (let i = 0; i < na; i++) b.prop('sport/stands', k * gx, (i - (na - 1) / 2) * ((L + 5) / na), -k * HALF, { width: (L + 5) / na - 0.6, rows, crowd, seed: (i % 2) + 1, roof: true, color: k > 0 ? main : away }); for (let i = 0; i < nb; i++) b.prop('sport/stands', (i - (nb - 1) / 2) * ((W + 5) / nb), k * gz, k > 0 ? Math.PI : 0, { width: (W + 5) / nb - 0.6, rows: rows - 1, crowd, seed: (i % 2) + 3, color: k > 0 ? main : away }) }
  for (const x of [-1, 1]) for (const z of [-1, 1]) b.prop('sport/floodlight', x * (gx + 3), z * (gz + 3), Math.atan2(-x, -z), { height: S * 0.16 })
  b.keepProp('scoreboards', 'sport/scoreboard', 0, gz + (rows - 1) * 0.95 + 1.6, Math.PI, { up: rows * 0.55 + 2.4, size: [9, 3.4, 0.5] }).show('0 : 0'); b.keepProp('scoreboards', 'sport/scoreboard', 0, -gz - (rows - 1) * 0.95 - 1.6, 0, { up: rows * 0.55 + 2.4, size: [9, 3.4, 0.5] }).show('0 : 0')
  b.spot('center', 'center', 0, 0, 0); b.spot('rooms', 'field', 0, 0, 0, 0.04, [W, L]); b.site.roads.push({ from: b.at(0, -l), to: b.at(0, l), width: W })
  const team: [number, number][] = [[0, -0.9], [-0.5, -0.5], [0.5, -0.5], [-0.25, -0.18], [0.25, -0.18]]
  for (const [i, [x, z]] of team.entries()) { b.spot('home', i ? 'player' : 'keeper', x * w, z * l, 0, 0.04); b.spot('away', i ? 'player' : 'keeper', -x * w, -z * l, Math.PI, 0.04); b.spot('spawns', 'field', x * w * 0.9, (i % 2 ? 1 : -1) * z * l * 0.9, rng.range(0, TAU), 0.04) }
  b.spawn(0, -l * 0.35, 0, 0.04); b.site.area = [b.o[0] - w - 2.5, b.o[2] - l - 2.5, b.o[0] + w + 2.5, b.o[2] + l + 2.5]
})
