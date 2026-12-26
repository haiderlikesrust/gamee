import { sculpt, THREE } from '@ploot/engine'
import { ALARM, BRASS, EMPTY, FAINT, FOIL, INK, NOTE, PAPER, RULE } from './colors.js'
import { count, fit, picture, say, Sheet, star, tick, wrap, write } from './ink.js'

// The order card beside the tray. It carries everything a player has to know during a tray: moves
// left, what is still to do, how many stars there are so far, and one line of advice.

export class Card {
  constructor(ctx, layout) {
    this.ctx = ctx; this.layout = layout; this.root = new THREE.Group(); ctx.scene.add(this.root); ctx.smooth(this.root)
    this.clip = sculpt().box([1.5, 0.12, 0.5], { at: [0, 0.1, 0], ...BRASS }).cylinder(0.12, 0.12, 1.5, { at: [0, 0.18, -0.22], rot: [0, 0, Math.PI / 2], ...BRASS, seg: 14 }).tube([[-0.42, 0.18, -0.24], [-0.4, 0.42, -0.62], [0.4, 0.42, -0.62], [0.42, 0.18, -0.24]], 0.045, { ...BRASS, seg: 8 }).mesh()
    this.root.add(this.clip); this.state = null; this.key = ''; this.wait = 0; this.spots = new Map()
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
  /** s: { name, moves, lines (of the order), points, stars: [second, third], note, set } */
  show(s) { if (s.lines !== this.state?.lines) this.spots.clear(); this.state = s }
  /** Lights up a line of the order for a moment. */
  bump(line) { line.lit = 0.22; this.ctx.fx.burst({ at: this.spot(line), count: 4, color: '#ffe9bd', color2: '#d9a441', speed: 1.7, spread: 1, size: 0.08, life: 0.35, gravity: 3, glow: 1.6, shape: 'star' }) }
  /** The picture of a line, as a point in the world. */
  spot(line, out = new THREE.Vector3()) {
    const [x, y] = this.spots.get(line) ?? [this.sheet.w / 2, this.sheet.h / 2]
    return this.root.localToWorld(out.set(x - this.sheet.w / 2, 0.1, y - this.sheet.h / 2))
  }
  update(dt) {
    this.wait -= dt
    for (const l of this.state?.lines ?? []) if (l.lit > 0) l.lit -= dt
    if (this.state && this.wait <= 0) this.paint()
  }
  paint() {
    const s = this.state, key = JSON.stringify([s.name, s.place, s.of, s.moves, s.lines.map((l) => [l.have, l.flying, l.lit > 0]), s.points, s.note, s.set, s.stars])
    if (key === this.key) return
    this.key = key; this.wait = 0.07
    this.sheet.draw((g, w, h) => (this.side ? this.upright(g, w, h, s) : this.across(g, w, h, s)))
  }
  upright(g, w, h, s) {
    // The name of the tray stands here when there is no plate for it.
    const down = this.layout.named ? 0 : 0.5
    if (down) write(g, s.name, w / 2, 0.68, 0.4, { color: NOTE, max: w - 0.6 })
    write(g, s.place ? `Of ${s.of} you are` : 'Moves', w / 2, 0.7 + down, 0.4, { color: FAINT, max: w - 0.6 }); write(g, s.place ?? String(s.moves), w / 2, 1.42 + down, 1.3, { color: !s.place && short(s) ? ALARM : INK, weight: 700 })
    rule(g, 0.4, 2.16 + down, w - 0.4)
    // A low screen shows the card small, so its note is written larger there.
    const note = s.note && fit(g, s.note, this.layout.low ? 0.41 : 0.33, w - 0.5, 3)
    const n = s.lines.length, two = n > 3, rows = two ? Math.ceil(n / 2) : n, top = 2.3 + down, room = h - top - 1 - (note ? note.height + 0.24 : 0), step = Math.min(1, room / rows), size = Math.min(n === 1 && s.lines[0].kind !== 'score' ? 1.1 : 0.82, step * 0.94)
    s.lines.forEach((l, i) => { const x = two ? (i % 2 ? w * 0.52 : 0.26) : w * 0.17, y = top + step * ((two ? i >> 1 : i) + 0.5) + (room - step * rows) / 2; this.line(g, l, x, y, size, two ? 1 : 2.2, s.set) })
    if (note) say(g, note, w / 2, h - 0.98 - note.height / 2, { color: NOTE })
    rule(g, 0.4, h - 0.84, w - 0.4); if (s.place) this.pays(g, w / 2, h - 0.42, w - 0.8, s); else this.stars(g, 0.5, h - 0.42, w - 1, s)
  }
  /** With others there are no stars. What a filled order brings stands there instead. */
  pays(g, x, y, w, s) { write(g, `Filled: ${count(s.bonus)} points`, x, y, 0.36, { color: NOTE, max: w }) }
  /** The same facts side by side, for a card above the tray. k is how much taller than usual it is. */
  across(g, w, h, s) {
    const k = h / 3.1, n = s.lines.length, two = n > 3, cols = two ? 3 : n, wide = (w - 2.7) / cols
    write(g, s.place ? `Place of ${s.of}` : 'Moves', 1.2, 0.42 * k, 0.38 * k, { color: FAINT, max: 2 })
    write(g, s.place ?? String(s.moves), 1.2, 1.2 * k, 1.25 * k, { color: !s.place && short(s) ? ALARM : INK, weight: 700, max: 1.9 })
    g.strokeStyle = RULE; g.lineWidth = 0.025; g.beginPath(); g.moveTo(2.4, 0.25); g.lineTo(2.4, 1.95 * k); g.stroke()
    const size = (two ? 0.74 : n > 2 ? 0.8 : 0.95) * Math.min(k, two ? 1.1 : 1.2)
    s.lines.forEach((l, i) => {
      const x = 2.55 + wide * (i % cols) + (two ? 0.1 : Math.max(0, (wide - size * 2.6) / 2)), y = (two ? 0.62 + 0.95 * Math.floor(i / 3) : 1.08) * k
      this.line(g, l, x, y, size, Math.min(1.8, 2.3 + wide * (i % cols + 1) - x - size * 1.22), s.set)
    })
    rule(g, 0.3, 2.12 * k, w - 0.3)
    if (s.note) wrap(g, s.note, w / 2, 2.6 * k, 0.38 * k, w - 0.7, { color: NOTE }); else if (s.place) this.pays(g, w / 2, 2.58 * k, w - 1, s); else this.stars(g, 1.2, 2.58 * k, w - 2.4, s)
  }
  line(g, l, x, y, size, max, set) {
    const left = l.need - l.have + (l.flying ?? 0), lit = l.lit > 0
    this.spots.set(l, [x + size / 2, y])
    if (lit) { g.fillStyle = 'rgba(217,164,65,.45)'; g.beginPath(); g.arc(x + size / 2, y, size * 0.62, 0, 7); g.fill() }
    picture(g, l.kind === 'gems' ? l.shape : l.kind, x + size / 2, y, size, set)
    if (left <= 0) return tick(g, x + size * 1.75, y, size * 0.85)
    const word = l.kind === 'score', color = lit ? FOIL : INK
    write(g, count(left), x + size * 1.22, y - (word ? size * 0.12 : 0), size * 0.82, { align: 'left', max, weight: 700, color })
    if (word) write(g, 'points', x + size * 1.24, y + size * 0.5, size * 0.38, { align: 'left', max, color: NOTE })
  }
  /** A line that fills up, with a star at each mark. */
  stars(g, x, y, w, s) {
    const [two, three] = s.stars, full = three * 1.04, at = (p) => x + w * Math.min(1, p / full), had = at(s.points)
    g.lineCap = 'round'; g.lineWidth = 0.13; g.strokeStyle = EMPTY[0]; g.beginPath(); g.moveTo(x, y); g.lineTo(x + w, y); g.stroke()
    if (s.points > 0) { g.strokeStyle = FOIL; g.beginPath(); g.moveTo(x, y); g.lineTo(Math.max(x + 0.01, had), y); g.stroke() }
    g.lineCap = 'butt'
    for (const mark of [two, three]) star(g, at(mark), y - 0.02, 0.29, s.points >= mark ? '#d9a441' : EMPTY[0], EMPTY[1])
  }
}
const PLAIN = new THREE.MeshStandardMaterial({ color: PAPER, roughness: 0.9 })
/** Few moves left and something still to do. */
const short = (s) => s.moves <= 3 && s.lines.some((l) => l.have < l.need)
function rule(g, x, y, to) { g.strokeStyle = RULE; g.lineWidth = 0.025; g.beginPath(); g.moveTo(x, y); g.lineTo(to, y); g.stroke() }
