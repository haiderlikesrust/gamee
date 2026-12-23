import { Slip } from './signs.js'
import { canStrike, whyNot } from './rules.js'

// Short hints. During the first duel each one appears when it is useful and goes away for good once
// you have done what it says. Later they only come back when you have not moved for a while.

const PATIENCE = 14
const canPlay = (d) => d.sides[0].hand.some((h) => !whyNot(d, 0, h)), canHit = (d) => d.sides[0].board.some((u) => canStrike(d, 0, u))

const HINTS = [
  { id: 'play', when: canPlay, done: (n) => n.play, text: (touch) => (touch ? 'Drag a glowing card up onto the table.' : 'Drag a glowing card onto the table.'), foot: 'The number in its corner is its price in candles.' },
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
    const L = this.layout, wide = L.tall ? Math.min(330 * L.ui, L.W * 0.82) : L.low ? 250 : 320 * L.ui
    this.slip.show({ lines: h.text(this.layout.finger), foot: h.foot, wide, dark: true, x: L.tall ? L.W / 2 : L.W * 0.985 - wide / 2, y: L.hand(5).top - (L.tall ? 10 : 4), from: 'bottom' })
  }
}
