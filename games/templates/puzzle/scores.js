import { sculpt, THREE } from '@ploot/engine'
import { BRASS, FAINT, FOIL, INK, NOTE, PAPER, RULE } from './colors.js'
import { count, Sheet, star, write } from './ink.js'

// The second paper on the bench, only in a match: who sits at the table and what everybody has. It lies on the other side
// of the tray, on an upright screen below it. A line lights up in the colour of its player when he gets something.

const LIT = 1.4
/** The lines keep their order for so long at least, or two who are close to each other would change places all the time. */
const KEPT = 1
/** A column that has no room for a name and points next to each other. */
const NARROW = 3
const plain = new THREE.MeshStandardMaterial({ color: PAPER, roughness: 0.9 })

export class Scores {
  constructor(ctx, layout) {
    this.ctx = ctx; this.layout = layout; this.root = new THREE.Group(); this.root.visible = false; ctx.scene.add(this.root)
    // Two brass pins hold it.
    this.pins = [-1, 1].map(() => { const m = sculpt().cylinder(0.05, 0.15, 0.07, { at: [0, 0.05, 0], ...BRASS, seg: 20 }).ball(0.1, { at: [0, 0.12, 0], ...BRASS, seg: 16 }).mesh(); this.root.add(m); return m })
    this.clear()
  }
  /** lines: seat to { shown (points on the paper), y (row), lit, plus }. */
  clear() { this.lines = new Map(); this.rows = []; this.sided = false; this.key = ''; this.wait = 0; this.spots = new Map(); this.order = []; this.kept = -9 }
  place() {
    const { scores, side } = this.layout
    this.root.visible = !!scores
    if (!scores) return
    const [w, h] = scores.size
    this.paper?.removeFromParent(); this.paper?.geometry.dispose(); this.sheet?.texture.dispose()
    this.side = side; this.sheet = new Sheet(w, h, side ? 150 : 140)
    const m = new THREE.MeshStandardMaterial({ map: this.sheet.texture, roughness: 0.86, envMapIntensity: 0.25, emissiveMap: this.sheet.texture, emissive: '#ffffff', emissiveIntensity: 0.3 })
    this.paper = new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, h), [plain, plain, m, plain, plain, plain])
    this.paper.castShadow = this.paper.receiveShadow = true; this.root.add(this.paper)
    this.root.position.copy(scores.at); this.root.rotation.y = scores.turn; this.key = ''
    this.pins.forEach((p, i) => { p.position.set((w / 2 - 0.2) * (i ? 1 : -1), 0.02, side ? 0.2 - h / 2 : 0); p.visible = side })
  }
  hide() { this.root.visible = false }
  line(n) { let l = this.lines.get(n); if (!l) this.lines.set(n, l = { shown: 0, y: null, lit: 0, plus: 0 }); return l }
  /** Somebody got points with one swap. */
  gain(n, points) { const l = this.line(n); l.plus = (l.lit > 0.2 ? l.plus : 0) + points; l.lit = LIT }
  /** Where the line of a seat is in the world, at the edge towards the tray. */
  spot(n) {
    const [x, y] = this.spots.get(n) ?? [this.sheet.w / 2, this.sheet.h / 2]
    return this.root.localToWorld(new THREE.Vector3(x - this.sheet.w / 2, 0.55, y - this.sheet.h / 2))
  }
  /** rows: { n, name, color, me, side, points, sum (of the side), filled }. */
  show(rows, sided) {
    const { order } = this, { now } = this.ctx.time
    this.sided = sided
    this.rows = rows.sort((a, b) => b.sum - a.sum || a.side - b.side || b.points - a.points || a.n - b.n)
    if (rows.every((r, i) => r.n === order[i])) return
    if (now - this.kept < KEPT && rows.length === order.length && rows.every((r) => order.includes(r.n))) rows.sort((a, b) => order.indexOf(a.n) - order.indexOf(b.n))
    else { this.order = rows.map((r) => r.n); this.kept = now }
  }
  /** The end: everything stands where it belongs, with nothing on its way. */
  settle() { for (const r of this.rows) Object.assign(this.line(r.n), { shown: r.points, at: null, lit: 0 }) }
  update(dt) {
    if (!this.root.visible) return
    this.wait -= dt
    for (const r of this.rows) {
      const l = this.line(r.n); l.lit = Math.max(0, l.lit - dt)
      const d = r.points - l.shown; l.shown = Math.abs(d) < 15 || d < 0 ? r.points : l.shown + d * Math.min(1, dt * 7)
    }
    if (this.wait <= 0) this.paint()
  }

  paint() {
    // Lines change places by walking there.
    const spots = this.arrange()
    for (const s of spots) if (s.row) { const l = this.line(s.row.n); l.at ??= [s.x, s.y]; l.at = l.at.map((v, i) => { const to = i ? s.y : s.x; return Math.abs(to - v) < 0.03 ? to : v + (to - v) * 0.35 }) }
    const key = JSON.stringify(spots.map((s) => (s.row ? [s.row.n, s.row.name, s.row.filled, Math.round(this.line(s.row.n).shown), this.line(s.row.n).at, Math.ceil(this.line(s.row.n).lit * 8)] : [s.side.color, Math.round(s.side.sum)])))
    this.wait = 0.07
    if (key === this.key) return
    this.key = key
    this.sheet.draw((g, w, h) => {
      if (this.side) { write(g, 'At the table', w / 2, 0.42, 0.36, { color: FAINT }); rule(g, 0.3, 0.72, w - 0.3) }
      for (const s of spots) if (!s.row) this.head(g, s)
      // Those on their way lie on top of the others, and the own line above all.
      const far = (s) => { const [x, y] = this.line(s.row.n).at; return (x !== s.x || y !== s.y ? 1 : 0) + (s.row.me ? 0.5 : 0) }
      for (const s of spots.filter((s) => s.row).sort((a, b) => far(a) - far(b))) this.one(g, s, far(s) >= 1)
    })
  }
  /** Where every line goes: [{ row or side, x, y, w, h }]. */
  arrange() {
    const { w, h } = this.sheet, { rows } = this, out = [], groups = this.sided ? [...new Set(rows.map((r) => r.side))].map((side) => rows.filter((r) => r.side === side)) : [rows]
    if (this.side) {
      // One under the other. The head of a side takes as much room as a player.
      const n = rows.length + (this.sided ? groups.length : 0), top = 0.84, step = Math.min(0.84, (h - top - 0.14) / Math.max(1, n)); let y = top
      const add = (o) => { out.push({ ...o, x: 0.14, y, w: w - 0.28, h: step }); y += step }
      for (const g of groups) { if (this.sided) add({ side: { color: g[0].color, sum: g.reduce((s, r) => s + this.line(r.n).shown, 0), me: g.some((r) => r.me) } }); g.forEach((row) => add({ row })) }
      return out
    }
    if (this.sided) {
      const wide = (w - 0.2) / groups.length, step = Math.min(wide < NARROW ? 0.84 : 0.62, (h - 0.2) / Math.max(...groups.map((g) => g.length + 1)))
      groups.forEach((g, i) => { const x = 0.1 + i * wide; out.push({ side: { color: g[0].color, sum: g.reduce((s, r) => s + this.line(r.n).shown, 0), me: g.some((r) => r.me) }, x, y: 0.1, w: wide, h: step }); g.forEach((row, k) => out.push({ row, x, y: 0.1 + (k + 1) * step, w: wide, h: step })) })
      return out
    }
    const cols = rows.length > 4 ? 4 : 2, lines = Math.ceil(rows.length / cols), wide = (w - 0.2) / cols, step = (h - 0.16) / Math.max(1, lines)
    rows.forEach((row, i) => out.push({ row, x: 0.1 + (i % cols) * wide, y: 0.08 + Math.floor(i / cols) * step, w: wide, h: step }))
    return out
  }
  /** A side: its colour and what all of it have together. */
  head(g, { side, x, y, w, h }) {
    g.save(); g.globalAlpha = 0.2; g.fillStyle = side.color; g.beginPath(); g.roundRect(x, y + 0.03, w - 0.06, h - 0.06, 0.1); g.fill(); g.restore()
    dot(g, x + 0.28, y + h / 2, Math.min(0.15, h * 0.24), side.color)
    // In a narrow column the colour says whose side it is.
    if (w < NARROW) return void write(g, count(side.sum), x + 0.54, y + h / 2, h * 0.62, { align: 'left', weight: 700, max: w - 0.72 })
    write(g, side.me ? 'Your side' : 'Together', x + 0.56, y + h / 2, h * 0.4, { align: 'left', color: NOTE, max: w * 0.42 })
    write(g, count(side.sum), x + w - 0.16, y + h / 2, h * 0.58, { align: 'right', weight: 700, max: w * 0.46 })
  }
  one(g, { row, x: tx, y: ty, w, h }, moves) {
    const l = this.line(row.n), [x, y] = l.at ?? [tx, ty], flat = h < 0.72, lit = Math.min(1, l.lit * 1.6), mid = y + h / 2
    this.spots.set(row.n, this.side ? [0, mid] : [x + w / 2, 0])
    // A line that passes over another one is a slip of paper, or nobody could read either.
    if (moves) { g.fillStyle = PAPER; g.strokeStyle = RULE; g.lineWidth = 0.02; g.beginPath(); g.roundRect(x + 0.02, y + 0.04, w - 0.1, h - 0.08, 0.12); g.fill(); g.stroke() }
    if (lit > 0) { g.save(); g.globalAlpha = lit * 0.42; g.fillStyle = row.color; g.beginPath(); g.roundRect(x, y + 0.03, w - 0.06, h - 0.06, 0.12); g.fill(); g.restore() }
    if (row.me) { g.strokeStyle = INK; g.lineWidth = 0.03; g.beginPath(); g.roundRect(x + 0.02, y + 0.05, w - 0.1, h - 0.1, 0.12); g.stroke() }
    dot(g, x + 0.28, mid, Math.min(0.17, h * 0.22), row.color)
    const plus = l.lit > 0 && l.plus > 0 ? `+${count(l.plus)}` : ''
    if (w < NARROW && this.sided) {
      // The name small above the points. Its first word is the colour of the side, and that is there already.
      write(g, plus || row.name.replace(/^\S+ (?=\S)/, ''), x + 0.54, mid - h * 0.22, h * 0.36, { align: 'left', color: plus ? FOIL : NOTE, max: w - 0.72 })
      return void write(g, count(l.shown), x + 0.54, mid + h * 0.17, h * 0.5, { align: 'left', weight: 700, max: w - 0.72 })
    }
    if (flat) {
      write(g, plus || row.name, x + 0.54, mid, h * 0.44, { align: 'left', color: plus ? FOIL : NOTE, max: w * 0.42 })
      return void write(g, count(l.shown), x + w - 0.18, mid, h * 0.52, { align: 'right', weight: 700, max: w * 0.4 })
    }
    write(g, row.name, x + 0.58, mid - h * 0.2, Math.min(0.3, h * 0.34), { align: 'left', color: NOTE, max: w - (row.filled ? 1.25 : 0.75) })
    write(g, count(l.shown), x + 0.58, mid + h * 0.19, Math.min(0.42, h * 0.48), { align: 'left', weight: 700, max: w * 0.5 })
    if (plus) write(g, plus, x + w - 0.18, mid + h * 0.19, Math.min(0.32, h * 0.36), { align: 'right', weight: 700, color: FOIL, max: w * 0.34 })
    // A star for every filled order, and a number when there are many.
    if (row.filled) { star(g, x + w - 0.3, mid - h * 0.2, Math.min(0.13, h * 0.16), '#d9a441', '#6b4d1c'); if (row.filled > 1) write(g, String(row.filled), x + w - 0.48, mid - h * 0.2, Math.min(0.26, h * 0.3), { align: 'right', color: NOTE }) }
  }
}
function rule(g, x, y, to) { g.strokeStyle = RULE; g.lineWidth = 0.025; g.beginPath(); g.moveTo(x, y); g.lineTo(to, y); g.stroke() }
/** A round stone in the colour of a player. */
function dot(g, x, y, r, color) {
  g.fillStyle = color; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.lineWidth = r * 0.16; g.strokeStyle = 'rgba(30,20,10,.55)'; g.stroke()
  g.fillStyle = 'rgba(255,255,255,.5)'; g.beginPath(); g.ellipse(x - r * 0.28, y - r * 0.36, r * 0.34, r * 0.2, -0.6, 0, 7); g.fill()
}
