import { card } from './cards.js'
import { cardMesh } from './pieces.js'
import { Slip } from './signs.js'
import { meaning, printed, WORDS, wordsOf } from './words.js'

// Reading: the slip that explains the words of the card you look at, and the large copy of a
// creature's card when you point at it on the table.

const DEPTH = 4.4

export class Reader {
  constructor(ctx, layout, printer) {
    this.ctx = ctx; this.layout = layout; this.printer = printer; this.slip = new Slip(ctx, layout)
    this.mesh = cardMesh(printer.blank, printer.back, false); this.mesh.visible = false; this.mesh.renderOrder = 7; ctx.scene.add(this.mesh)
    this.k = 0; this.on = this.bare = false; this.id = null
  }
  /** A lone remark is written as large as the rest. */
  put(lines, foot, o) { this.slip.show(lines.length ? { ...o, lines, foot } : { ...o, lines: foot }) }
  explain(words, c) { return words.map((w) => ({ word: WORDS[w].name, text: meaning(w, c) })) }

  /** Explains a card in the hand. x, y, w are its middle and width in pixels. foot is a line in italics. */
  hand(id, x, y, w, foot) {
    this.on = false
    const L = this.layout, c = card(id), known = printed(c), lines = this.explain(wordsOf(c).filter((w) => !known.includes(w)), c)
    if (!lines.length && !foot) { this.slip.hide(); return }
    if (L.tall) this.put(lines, foot, { wide: Math.min(L.W - 24, 340 * L.ui), x: L.W / 2, y: y - w * 0.7 - 6, from: 'bottom' })
    else { const wide = Math.min(300 * L.ui, L.W * 0.27), right = x + w / 2 + wide + 14 < L.W; this.put(lines, foot, { wide, x: right ? x + w / 2 + wide / 2 + 8 : x - w / 2 - wide / 2 - 8, y: y + w * 0.66, from: 'bottom' }) }
  }

  /** Shows the whole card of a creature on the table. */
  unit(u, foot) {
    const L = this.layout, mine = u.side === 0
    if (this.id !== u.uid || !this.on) { this.id = u.uid; this.mesh.material = [this.printer.face(u.id, mine), this.printer.back]; if (!this.on) this.k = 0 }
    this.on = true; this.bare = false
    const w = (this.w = L.tall ? Math.min(L.W * 0.5, 230) : L.low ? L.H * 0.42 : Math.min(L.H * 0.33, 400))
    // On the side of the screen where the creature is not.
    const p = L.pixel(u.home, {}), left = p.x > L.W / 2
    this.x = L.tall ? (left ? w / 2 + 10 : L.W - w / 2 - 10) : left ? w / 2 + L.W * 0.035 : L.W - w / 2 - L.W * 0.035
    this.y = L.tall ? (mine ? L.H * 0.27 : L.H * 0.62) : L.H * 0.4
    const known = printed(u.card), lines = this.explain(wordsOf(u.card, u.v).filter((w) => !known.includes(w)), u.card), wide = L.tall ? Math.min(L.W - 20, 380 * L.ui) : Math.max(w, 230)
    if (!lines.length && !foot) { this.slip.hide(); return }
    if (L.tall) this.put(lines, foot, { wide, x: L.W / 2, y: this.y + w * 0.7 + 4, from: 'top' })
    else this.put(lines, foot, { wide, x: this.x, y: this.y + w * 0.7 + 4, from: 'top' })
  }
  /** Words about one of the two people, without a card. x and y are pixels, from is the edge that y means. */
  person(lines, foot, x, y, from) { const L = this.layout; this.on = this.bare = true; this.id = null; this.put(lines, foot, { wide: Math.min(L.W - 20, 320 * L.ui), x, y, from }) }
  hide() { this.on = false; this.slip.hide() }
  off() { this.on = false; this.k = 0; this.mesh.visible = false; this.slip.off() }

  update(dt) {
    this.slip.update(dt)
    this.k = Math.max(0, Math.min(1, this.k + (this.on && !this.bare ? dt * 9 : -dt * 12)))
    this.mesh.visible = this.k > 0.02
    if (!this.mesh.visible) return
    const L = this.layout
    L.place(this.x, this.y, DEPTH, this.mesh.position); this.mesh.quaternion.copy(L.eye.turn)
    this.mesh.scale.setScalar(L.size(this.w, DEPTH) * (0.72 + 0.28 * this.k)); this.mesh.rotateY((1 - this.k) * 0.7)
  }
}
