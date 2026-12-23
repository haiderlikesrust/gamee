import { clamp, damp } from '@coinop/engine'
import { card } from './cards.js'
import { cardMesh, Glow } from './pieces.js'
import { ShopPlate, Slip } from './signs.js'
import { meaning, printed, WORDS, wordsOf } from './words.js'

// Three cards held up in front of you, one may be taken. Used for the temper at the start and
// for the card after each win. On a phone the first tap looks closer, the second takes. After a
// win the sign of the shop hangs beside them.

const DEPTH = 4.6

export class Choice {
  constructor(ctx, layout, printer) {
    this.ctx = ctx; this.layout = layout; this.printer = printer; this.items = []; this.open = false; this.i = -1
    this.title = new Slip(ctx, layout); this.note = new Slip(ctx, layout); this.sign = new ShopPlate(ctx, layout)
  }
  /**
   * o: { title, text, shop (true shows the sign), cards: [{ id, value, name, say }], done(value) }.
   * name and say describe a choice in place of the words on its card.
   * The cards come from the player's side of the table.
   */
  ask(o) {
    this.close(); this.o = o; this.open = true; this.age = 0; this.taken = -1; this.i = this.layout.tall ? 1 : -1; this.atSign = false; this.deep = 260
    this.items = o.cards.map((c, i) => {
      const mesh = cardMesh(this.printer.face(c.id, true), this.printer.back, false); mesh.renderOrder = 8; mesh.visible = false; this.ctx.camera.add(mesh); this.ctx.smooth(mesh)
      return { ...c, mesh, glow: new Glow(mesh, -0.02), x: this.layout.W / 2, y: this.layout.H * 1.35, w: 60, turn: 2.6, wait: 0.12 + i * 0.13 }
    })
  }
  close() { for (const c of this.items) { c.mesh.removeFromParent(); c.glow.m.dispose() } this.items = []; this.open = false; this.title.hide(); this.note.hide(); this.sign.hide() }

  /** Pixel place and width of card i. */
  spot(i) {
    const { W, H, tall, low } = this.layout, n = this.items.length, off = i - (n - 1) / 2, on = i === this.i
    if (!tall) { const w = Math.min(H * (low ? 0.335 : 0.36), W * 0.2, 440); return { x: (this.shop ? Math.min(W / 2, W - 132 - w * 1.7) : W / 2) + off * w * 1.16, y: low ? H - w * 0.73 - 4 : H * (this.o.text ? 0.51 : 0.475) - (on ? w * 0.05 : 0), w: w * (on ? (low ? 1.03 : 1.08) : 1) } }
    // From top to bottom: title, large card, its words, the two small cards. The words may be long, so everything makes room for them.
    const wide = (slip) => (slip.o?.wide ?? W - 20) * ((slip === this.note ? this.deep : slip.high) / 1024), over = 68 + wide(this.title) + 4, words = wide(this.note), small = Math.min(W * 0.22, 140)
    const big = clamp((H - over - words - small * 1.48 - 22) / 1.4, W * 0.44, Math.min(W * 0.66, 420)), spare = Math.max(0, H - over - words - small * 1.48 - 22 - big * 1.4), top = over + spare * 0.4, rest = this.items.map((_, k) => k).filter((k) => k !== this.i), k = rest.indexOf(i), mid = W / 2 - (this.shop ? W * 0.12 : 0)
    return on ? { x: W / 2, y: top + big * 0.7, w: big } : { x: mid + (k - (rest.length - 1) / 2) * small * 1.35, y: Math.min(top + big * 1.4 + words + small * 0.74 + 10 + spare * 0.2, H - small * 0.74 - 6), w: small }
  }
  find(x, y) { return this.items.findIndex((_, i) => { const s = this.spot(i); return Math.abs(x - s.x) < s.w * 0.54 && Math.abs(y - s.y) < s.w * 0.76 }) }

  /** The sign only hangs there when something is for sale. */
  get shop() { return !!this.o?.shop && this.ctx.hud.hasShop }
  openShop() { if (!this.ctx.hud.openShop()) return; this.ctx.audio.play('flip', { volume: 0.5 }); this.sign.pulse = 1 }

  look(i) { if (i === this.i) return; this.i = i; if (i >= 0) this.ctx.audio.play('flip', { volume: 0.5 }) }
  take(i) {
    // Someone who taps the last words away must not take a card that is still on its way.
    if (this.taken >= 0 || this.age < 1 || !this.items[i]) return
    this.i = i; this.taken = i; this.age = 0; this.ctx.audio.play('slide', { pitch: 1.1 }); this.ctx.audio.play('magic', { volume: 0.4 })
  }

  update(dt) {
    this.title.update(dt); this.note.update(dt)
    if (!this.open) return
    this.deep = Math.max(this.deep, this.note.high)
    const { ctx, layout: L, items } = this, { input, pointer } = ctx, touch = pointer.kind === 'touch'
    this.age += dt

    // The press that ended the last words is still down when the cards come, so they do not listen at once.
    if (this.taken < 0 && this.age > 0.3) {
      const over = pointer.present ? this.find(pointer.pixel.x, pointer.pixel.y) : -1
      if (!touch && over >= 0 && over !== this.last) this.look(over)
      if (!touch) this.last = over
      const sign = this.shop && pointer.present && this.sign.has(pointer.pixel.x, pointer.pixel.y)
      if (!touch && (pointer.pixel.x !== this.px || pointer.pixel.y !== this.py)) this.atSign = sign
      this.px = pointer.pixel.x; this.py = pointer.pixel.y
      if (sign && pointer.pressed && pointer.kind !== 'pad') { this.openShop(); return }
      if (this.shop && input.pressed('down')) this.atSign = true
      if (input.pressed('up') || input.pressed('left') || input.pressed('right')) this.atSign = false
      if (pointer.pressed && pointer.kind !== 'pad' && over >= 0) { if (touch && over !== this.i) this.look(over); else this.take(over) }
      const step = (input.pressed('right') ? 1 : 0) - (input.pressed('left') ? 1 : 0)
      if (step) this.look(clamp((this.i < 0 ? (step > 0 ? -1 : items.length) : this.i) + step, 0, items.length - 1))
      for (let i = 0; i < items.length; i++) if (input.pressed(`card${i + 1}`)) { if (this.i === i) this.take(i); else this.look(i) }
      if (input.pressed('choose')) { if (this.atSign) { this.openShop(); return } if (this.i < 0) this.look(1); else this.take(this.i) }
    }
    items.forEach((c, i) => {
      if (this.age < c.wait && this.taken < 0) return
      const s = this.spot(i), gone = this.taken >= 0
      if (gone && i !== this.taken) s.y = L.H * 1.5
      if (gone && i === this.taken && this.age > 0.55) { s.y = L.H * 1.4; s.w *= 0.5 }
      if (!c.mesh.visible) { c.mesh.visible = true; ctx.audio.play('card', { pitch: 0.9 + i * 0.1 }) }
      c.x = damp(c.x, s.x, 10, dt); c.y = damp(c.y, s.y, 10, dt); c.w = damp(c.w, s.w, 11, dt); c.turn = damp(c.turn, 0, 6, dt)
      const depth = DEPTH - (i === this.i ? 0.5 : 0)
      L.front(c.x, c.y, depth, c.mesh.position); c.mesh.scale.setScalar(L.unit(depth) * c.w); c.mesh.rotation.set(0, c.turn + Math.sin(ctx.time.now * 0.9 + i) * 0.035, 0)
      c.glow.set(i === this.i && (!this.atSign || this.taken >= 0) ? '#ffc466' : null, i === this.taken ? 2 : 1.1); c.glow.update(dt)
    })
    if (this.shop && this.taken < 0) {
      const wide = L.tall ? clamp(L.W * 0.25, 84, 150) : L.low ? 104 : 150 * L.ui
      this.sign.show(L.W - wide * (L.tall ? 0.58 : 0.72), L.tall ? this.spot(this.i === 0 ? 1 : 0).y : L.H - wide * 0.42, wide, this.atSign)
      this.sign.update(dt)
    } else this.sign.hide()
    const c = items[this.i], keys = input.device === 'keys'
    if (this.taken >= 0) { this.title.hide(); this.note.hide(); if (this.age > 0.85) { const { o } = this, v = items[this.taken].value; this.close(); o.done(v) } return }
    // A phone on its side has room for one slip above the cards: the title until you look at a card, then its words.
    if (c && L.low) this.title.hide()
    else this.title.show({ title: this.o.title, lines: this.o.text ?? '', wide: Math.min(L.W - 24, L.low ? 330 : 470 * L.ui), x: L.W / 2, y: L.tall ? 68 : L.low ? 6 : this.o.text ? 14 : 40, from: 'top', dark: true })
    const tap = L.finger, sign = this.atSign && !tap, how = sign ? (keys ? 'Click the sign, or press Enter, to open the shop.' : 'Press A to open the shop.') : tap ? (L.tall ? 'Tap it to take it.' : 'Tap it again to take it.') : keys ? 'Click to take it, or press Enter.' : 'Press A to take it.'
    if (!c) { this.note.show({ lines: items.filter((x) => x.say && !L.low).map((x) => ({ word: x.name, text: x.say })), foot: sign ? how : tap ? 'Tap a card to look at it.' : keys ? 'Point at a card, or use the arrow keys.' : 'Look through them with the stick.', wide: Math.min(420 * L.ui, L.W * 0.4), x: L.W / 2, y: L.low ? this.spot(0).y - this.spot(0).w * 0.7 - 4 : L.H - 14, from: 'bottom' }); return }
    const lines = sign ? [] : c.say ? [{ word: c.name, text: c.say }] : wordsOf(card(c.id)).filter((w) => !printed(card(c.id)).includes(w)).map((w) => ({ word: WORDS[w].name, text: meaning(w, card(c.id)) })), s = this.spot(this.i)
    if (L.tall) this.note.show({ lines, foot: how, wide: Math.min(L.W - 20, 370 * L.ui), x: L.W / 2, y: s.y + s.w * 0.7 + 4, from: 'top' })
    else if (L.low) this.note.show({ lines, foot: how, wide: Math.min(360, L.W * 0.42), x: L.W / 2, y: 4, from: 'top' })
    else this.note.show({ lines, foot: how, wide: Math.min((lines.length > 1 ? 356 : 420) * L.ui, L.W * 0.4), x: L.W / 2, y: L.H - 14, from: 'bottom' })
  }
}
