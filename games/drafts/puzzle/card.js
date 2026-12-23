import { sculpt, THREE } from '@coinop/engine'
import { BRASS } from './bench.js'
import { count, FAINT, GOLD, INK, picture, Sheet, star, tick, wrap, write } from './ink.js'

// The order card beside the tray. It carries everything a player has to know during a tray: moves
// left, what is still to do, how many stars there are so far, and one line of advice.

export class Card {
  constructor(ctx, layout) {
    this.ctx = ctx; this.layout = layout; this.root = new THREE.Group(); ctx.scene.add(this.root); ctx.smooth(this.root)
    this.clip = sculpt().box([1.5, 0.12, 0.5], { at: [0, 0.1, 0], ...BRASS }).cylinder(0.12, 0.12, 1.5, { at: [0, 0.18, -0.22], rot: [0, 0, Math.PI / 2], ...BRASS, seg: 14 }).tube([[-0.42, 0.18, -0.24], [-0.4, 0.42, -0.62], [0.4, 0.42, -0.62], [0.42, 0.18, -0.24]], 0.045, { ...BRASS, seg: 8 }).mesh()
    this.root.add(this.clip); this.state = null; this.key = ''; this.wait = 0; this.pulse = 0
    this.place()
  }
  /** Lays the card where the layout wants it, in the shape it wants. */
  place() {
    const { card, side } = this.layout, [w, h] = card.size
    this.paper?.removeFromParent(); this.paper?.geometry.dispose(); this.sheet?.texture.dispose()
    this.side = side; this.sheet = new Sheet(w, h, side ? 168 : 150)
    const m = new THREE.MeshStandardMaterial({ map: this.sheet.texture, roughness: 0.86, envMapIntensity: 0.25, emissiveMap: this.sheet.texture, emissive: '#ffffff', emissiveIntensity: 0.3 })
    this.paper = new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, h), [PLAIN, PLAIN, m, PLAIN, PLAIN, PLAIN])
    this.paper.castShadow = this.paper.receiveShadow = true; this.root.add(this.paper)
    this.root.position.copy(card.at); this.root.rotation.y = card.turn; this.clip.position.set(0, 0, -h / 2 + 0.16); this.clip.visible = side
    this.key = ''; if (this.state) this.paint()
  }
  /** s: { moves, lines (of the order), points, stars: [second, third], note, set } */
  show(s) { this.state = s }
  bump() { this.pulse = 1 }
  update(dt) {
    this.wait -= dt; this.pulse = Math.max(0, this.pulse - dt * 3)
    if (this.state && this.wait <= 0) this.paint()
  }
  paint() {
    const s = this.state, key = JSON.stringify([s.moves, s.lines.map((l) => l.have), s.points, s.note, s.set, s.stars])
    if (key === this.key) return
    this.key = key; this.wait = 0.07
    this.sheet.draw((g, w, h) => (this.side ? this.upright(g, w, h, s) : this.across(g, w, h, s)))
  }
  upright(g, w, h, s) {
    write(g, 'Moves', w / 2, 0.7, 0.4, { color: FAINT }); write(g, String(s.moves), w / 2, 1.42, 1.3, { color: s.moves <= 3 ? '#a3271c' : INK, weight: 700 })
    rule(g, 0.4, 2.16, w - 0.4)
    const n = s.lines.length, two = n > 3, rows = two ? Math.ceil(n / 2) : n, top = 2.3, room = h - top - (s.note ? 1.72 : 1), step = Math.min(1, room / rows), size = Math.min(0.82, step * 0.94)
    s.lines.forEach((l, i) => { const x = two ? (i % 2 ? w * 0.52 : 0.26) : w * 0.17, y = top + step * ((two ? i >> 1 : i) + 0.5) + (room - step * rows) / 2; this.line(g, l, x, y, size, two ? 1 : 2.2, s.set) })
    if (s.note) wrap(g, s.note, w / 2, h - 1.3, 0.315, w - 0.5, { color: '#5b4a33' })
    rule(g, 0.4, h - 0.84, w - 0.4); this.stars(g, 0.5, h - 0.42, w - 1, s)
  }
  across(g, w, h, s) {
    write(g, 'Moves', 1.15, 0.42, 0.38, { color: FAINT }); write(g, String(s.moves), 1.15, 1.2, 1.3, { color: s.moves <= 3 ? '#a3271c' : INK, weight: 700 })
    g.strokeStyle = 'rgba(120,90,50,.45)'; g.lineWidth = 0.025; g.beginPath(); g.moveTo(2.3, 0.25); g.lineTo(2.3, 1.95); g.stroke()
    const n = s.lines.length, two = n > 3, cols = two ? 3 : n, wide = (w - 2.6) / cols
    s.lines.forEach((l, i) => { const x = 2.45 + wide * (i % cols) + (two ? 0.1 : Math.max(0, (wide - 2.5) / 2)), y = two ? 0.62 + 0.95 * Math.floor(i / 3) : 1.08; this.line(g, l, x, y, two ? 0.74 : 0.95, two ? 1.1 : Math.min(1.7, wide - 1.1), s.set) })
    rule(g, 0.3, 2.12, w - 0.3)
    if (s.note) wrap(g, s.note, w / 2, 2.6, 0.36, w - 0.7, { color: '#5b4a33' }); else this.stars(g, 1.2, 2.58, w - 2.4, s)
  }
  line(g, l, x, y, size, max, set) {
    picture(g, l.kind === 'gems' ? l.shape : l.kind, x + size / 2, y, size, set)
    if (l.have >= l.need) tick(g, x + size * 1.75, y, size * 0.85); else write(g, count(l.need - l.have), x + size * 1.22, y, size * 0.82, { align: 'left', max, weight: 700 })
  }
  /** A line that fills up, with a star at each mark. */
  stars(g, x, y, w, s) {
    const [two, three] = s.stars, full = three * 1.04, at = (p) => x + w * Math.min(1, p / full), had = at(s.points)
    g.lineCap = 'round'; g.lineWidth = 0.13; g.strokeStyle = 'rgba(90,66,30,.28)'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + w, y); g.stroke()
    if (s.points > 0) { g.strokeStyle = GOLD; g.beginPath(); g.moveTo(x, y); g.lineTo(Math.max(x + 0.01, had), y); g.stroke() }
    g.lineCap = 'butt'
    for (const mark of [two, three]) star(g, at(mark), y - 0.02, 0.29, s.points >= mark ? '#d9a441' : '#cfc3a8', '#6b4d1c')
  }
}
const PLAIN = new THREE.MeshStandardMaterial({ color: '#cfc4aa', roughness: 0.9 })
function rule(g, x, y, to) { g.strokeStyle = 'rgba(120,90,50,.45)'; g.lineWidth = 0.025; g.beginPath(); g.moveTo(x, y); g.lineTo(to, y); g.stroke() }
