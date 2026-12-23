import { card } from './cards.js'
import { cardMesh } from './pieces.js'
import { canStrike, hero, strikeTargets, whyNot } from './rules.js'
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

// Short hints. During the first duel each one appears when it is useful and goes away for good once
// you have done what it says. Later they only come back when you have not moved for a while.

const PATIENCE = 14
const canPlay = (d) => d.sides[0].hand.some((h) => !whyNot(d, 0, h)), canHit = (d) => d.sides[0].board.some((u) => canStrike(d, 0, u))
/** Only guards can be reached at the moment. */
const barred = (d) => canHit(d) && !d.sides[0].board.some((u) => canStrike(d, 0, u) && strikeTargets(d, 0, u).includes(hero(1)))

const HINTS = [
  { id: 'play', when: canPlay, done: (n) => n.play, text: (touch) => (touch ? 'Drag a glowing card up onto the table.' : 'Drag a glowing card onto the table.'), foot: 'The number in its corner is its price in candles.' },
  { id: 'guard', when: barred, done: (n) => n.strike, text: () => 'Your creature can strike. Drag it onto the one with the iron frame.', foot: 'That is a guard. It must fall before you can reach the others, unless you have wings.' },
  { id: 'strike', when: canHit, done: (n) => n.strike, text: () => 'Your creature can strike. Drag it onto a rival creature, or onto the name plate behind them.', foot: 'Creatures that meet hurt each other. Empty the heart on the plate and you win.' },
  { id: 'end', when: (d) => !canPlay(d) && !canHit(d), done: (n) => n.end > 1, text: () => 'Nothing left to do. End your turn.', foot: 'You get one more candle every turn.' },
]

export class Tutor {
  constructor(ctx, layout) { this.ctx = ctx; this.layout = layout; this.slip = new Slip(ctx, layout); this.stop() }
  /** teach shows every hint once. seen counts what the player has done: play, strike, end. */
  begin(teach) { this.on = true; this.teach = teach; this.seen = { play: 0, strike: 0, end: 0 }; this.wait = 1; this.idle = 0 }
  stop() { this.on = false; this.slip.hide() }
  /** free is true while the player could move and is not looking at or holding anything. */
  update(dt, duel, free) {
    this.slip.update(dt)
    if (!this.on || !duel) return
    this.wait = free ? this.wait - dt : 0.35; this.idle = free ? this.idle + dt : 0
    const h = !free || this.wait > 0 ? null : (this.teach && HINTS.find((x) => !x.done(this.seen) && x.when(duel))) || (this.idle > PATIENCE ? HINTS.find((x) => x.when(duel)) : null)
    if (!h) { this.slip.hide(); return }
    // Between your plates and the hand, where no creature stands.
    const L = this.layout, wide = L.tall ? Math.min(330 * L.ui, L.W * 0.82, Math.max(250, ((L.gap - 14) * 1024) / (this.slip.high || 300))) : L.low ? 250 : 320 * L.ui
    this.slip.show({ lines: h.text(this.layout.finger), foot: h.foot, wide, dark: true, x: L.tall ? L.W / 2 : L.W * 0.985 - wide / 2, y: L.hand(5).top - (L.tall ? 10 : 4), from: 'bottom' })
  }
}
