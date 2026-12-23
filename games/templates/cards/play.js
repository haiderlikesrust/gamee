import { clamp, THREE } from '@coinop/engine'
import { card } from './cards.js'
import { canStrike, cardTargets, copy, doMove, find, hero, strikeTargets, whyNot } from './rules.js'
import { Aim } from './pieces.js'
import { EndPlate, Slip } from './signs.js'

// Your side of the table: mouse, finger, keyboard and gamepad become moves.
//
//   lift    what you picked up: { card or unit, uid, targets, held }. targets is null when the
//           card points at nothing. held is true while the button or finger is down.
//   focus   what the arrow keys point at: { row: 'hand' | 'mine' | 'theirs' | 'end', i }
//   next    a move made while the last one is still being shown. It is done as soon as it can.
//
// pointer.moved keeps its value after a drag has ended, so ask for it only while the pointer is down.

const A = new THREE.Vector3(), B = new THREE.Vector3(), P = { x: 0, y: 0 }
const ROWS = ['theirs', 'mine', 'hand']

export class Play {
  constructor(ctx, layout, stage, reader, hooks) {
    this.ctx = ctx; this.layout = layout; this.stage = stage; this.reader = reader; this.hooks = hooks; this.hand = stage.hand
    this.aim = new Aim(ctx); this.plate = new EndPlate(ctx); this.tell = new Slip(ctx, layout); this.duel = null; this.told = 0; this.telling = this.fate = ''; this.reset()
    ctx.input.bind('choose', { keys: ['Enter', 'Space'], pad: [0] }); ctx.input.bind('back', { keys: ['Backspace', 'KeyX'], pad: [1] }); ctx.input.bind('endTurn', { keys: ['KeyT'], pad: [3] })
    for (let i = 1; i <= 8; i++) ctx.input.bind(`card${i}`, { keys: [`Digit${i}`] })
    this.arrange()
  }
  arrange() { this.plate.place(this.layout.end) }
  reset() { this.lift = this.focus = this.next = this.press = this.calm = null; this.over = 0; this.stay = 0; this.hand.look = this.hand.carry = -1; this.hand.aiming = false; this.aim.hide(); this.tell.hide(); this.reader.hide() }
  /** The press that sent the last words away must not touch the table as well, so it waits for that one to end. */
  begin(duel) { this.duel = duel; this.reset(); this.deaf = true }
  stop() { this.reset(); this.duel = null }

  /** True when a move can be made right now. */
  get free() { return this.mine && !this.stage.busy }
  get mine() { return !!this.duel && this.duel.winner < 0 && this.duel.turn === 0 }
  board(side) { return this.duel.sides[side].board }

  // ---- Moves ------------------------------------------------------------------

  /** Does a move, or keeps it until the table is quiet. Returns false when it is not allowed. */
  act(m) {
    this.drop()
    if (!this.mine) return false
    // The mouse now lies over what you just played. Its card only pops up once you move on.
    this.calm = { x: this.hand.at.x, y: this.hand.at.y }
    if (m.play) this.told++
    if (this.stage.busy) { this.next = m; return true }
    return this.hooks.move(m)
  }
  end() { if (!this.mine) return; this.cancel(); this.next = null; this.focus = null; this.ctx.audio.play('stone', { volume: 0.7, pitch: 0.9 }); this.plate.pulse = 1; if (this.stage.busy) { this.next = 'end'; return } this.hooks.end() }

  /** Picks up a card or creature. Says why when it cannot be used. */
  pick(kind, uid, held) {
    const d = this.duel, me = d.sides[0]
    this.reader.hide()
    if (kind === 'card') {
      const h = me.hand.find((c) => c.uid === uid), why = h ? whyNot(d, 0, h) : ''
      // On a phone the large card already says why, so the sound is enough.
      if (!h || why) { if (h) this.hooks.note(this.layout.finger && this.hand.cards[this.hand.look]?.uid === uid ? '' : why, true); return false }
      const t = cardTargets(d, 0, card(h.id))
      this.lift = { kind, uid, targets: t?.length ? t : null, held }
    } else {
      const u = find(d, uid)?.unit
      if (!u || !canStrike(d, 0, u)) { if (u && this.mine) this.hooks.note(u.asleep ? 'It is asleep.' : u.struck ? 'It has already struck this turn.' : u.fresh ? 'It can strike from your next turn.' : 'It cannot strike.', true); return false }
      this.lift = { kind, uid, targets: strikeTargets(d, 0, u), held }
    }
    this.hooks.hush()
    this.ctx.audio.play('flip', { volume: 0.5, pitch: kind === 'card' ? 1.1 : 0.9 })
    return true
  }
  drop() { this.lift = null; this.hand.look = this.hand.carry = -1; this.hand.aiming = false; this.aim.hide() }
  cancel() { if (this.lift) this.ctx.audio.play('card', { volume: 0.4, pitch: 0.8 }); this.drop() }
  use(target) { const l = this.lift; return this.act(l.kind === 'card' ? { play: l.uid, target } : { strike: l.uid, target }) }
  /** Shows a move without doing it. For the test bot. */
  point(m) { this.focus = null; if (this.pick(m.play ? 'card' : 'unit', m.play ?? m.strike, false)) this.lift.show = m.target ?? 0 }

  /** What the move you are aiming would do, in a few words. It is played on a copy, so it is always right. */
  forecast(l, at) {
    const d = this.duel, now = copy(d), out = []
    if (!doMove(now, 0, l.kind === 'card' ? { play: l.uid, target: at } : { strike: l.uid, target: at }, out)) return ''
    if (now.winner === 0) return 'This wins the duel.'
    if (at < 0) return `${this.stage.info[1].name} drops to ${now.sides[1].hp}.`
    const was = find(d, at), fate = (uid, name) => { if (out.some((e) => e.t === 'fall' && e.uid === uid)) return `${name} falls.`; const a = find(d, uid)?.unit, b = find(now, uid)?.unit; return a && b && b.health < a.health ? `${name} keeps ${b.health}.` : '' }
    const theirs = was.side === 1 ? fate(at, 'It') : '', mine = l.kind === 'unit' ? fate(l.uid, 'Yours') : ''
    return theirs === 'It falls.' && mine === 'Yours falls.' ? 'Both fall.' : `${theirs} ${mine}`.trim()
  }

  // ---- What is under the pointer ----------------------------------------------

  /** Width of a card on the table in pixels, near a point. */
  wide(v) { const L = this.layout; L.pixel(A.copy(v), P); const x = P.x; L.pixel(A.setX(v.x + 1), P); return Math.abs(P.x - x) }
  middle(uid) { const L = this.layout, u = this.stage.units.get(uid); if (uid < 0) return L.pixel(A.copy(this.stage.plates[-1 - uid].root.position), {}); return u ? L.pixel(A.copy(u.home).setY(0.25), {}) : { x: -1e4, y: 0 } }
  plateAt(p, x, y) { const L = this.layout, m = L.pixel(p.root.position, P), w = this.wide(p.root.position) * p.base * 1.55, dx = Math.abs(x - m.x), dy = Math.abs(y - m.y); return dx < w && dy < Math.max(24, w * 0.34) }
  /** The closest of some uids to a pixel, within reach. */
  nearest(uids, x, y, reach) {
    let best = null, near = reach
    for (const uid of uids) { const m = this.middle(uid), w = this.wide(uid < 0 ? this.stage.plates[-1 - uid].root.position : this.stage.units.get(uid)?.home ?? A.set(0, 0, 0)), dx = Math.abs(x - m.x) / w, dy = Math.abs(y - m.y) / w, r = uid < 0 ? Math.hypot(Math.max(0, dx - 1.2), Math.max(0, dy - 0.3)) : Math.hypot(dx, dy * 0.8); if (r < near) { near = r; best = uid } }
    return best
  }
  /** What a lifted card or creature would meet here. Over a plate that is out of reach it is nothing, not the guard next to it. */
  aimAt(x, y) { const t = this.lift.targets; return !t.includes(hero(1)) && this.plateAt(this.stage.plates[1], x, y) ? null : this.nearest(t, x, y, 0.95) }
  what(x, y) {
    const i = this.hand.find(x, y)
    if (i >= 0) return { row: 'hand', i, uid: this.hand.cards[i].uid }
    if (this.plateAt(this.plate, x, y)) return { row: 'end' }
    const uid = this.nearest([...this.stage.units.keys()], x, y, 0.72)
    if (uid) return { row: this.stage.units.get(uid).side ? 'theirs' : 'mine', uid }
    for (const s of [0, 1]) if (this.plateAt(this.stage.plates[s], x, y)) return { row: 'hero', side: s, uid: hero(s) }
    return { row: 'table' }
  }

  // ---- Pointer ------------------------------------------------------------------

  pointer(dt) {
    const { pointer: p } = this.ctx, { x, y } = p.pixel, touch = p.kind === 'touch', hand = this.hand
    if (this.deaf) { if (p.pressed || p.down || p.released) return; this.deaf = false }
    if (p.kind === 'pad' && this.focus) return
    if (p.pressed || (p.down && p.moved.lengthSq() > 4) || (p.present && !touch && (x !== this.lx || y !== this.ly))) { if (this.lx !== undefined) this.focus = null }
    this.lx = x; this.ly = y
    if (this.focus) return
    if (p.alt) { this.cancel(); this.reader.hide(); return }
    const top = this.layout.hand(hand.cards.length).top, w = p.present || p.released ? this.what(x, y) : { row: 'none' }
    hand.at.x = x; hand.at.y = y

    if (p.pressed) {
      // A quick hand is already somewhere else when the press arrives, so ask where it began.
      const bx = x - p.moved.x, by = y - p.moved.y, b = this.what(bx, by)
      const large = touch && !this.lift && hand.look >= 0 && hand.onLarge(bx, by)
      if (b.row === 'end' && !large) { this.end(); return }
      if (this.lift && !this.lift.held) {
        if (!touch) { this.finish(bx, by, b); return }
        // A finger shows first what the blow would do. It lands when the finger lets go.
        this.lift.held = this.lift.second = true; this.press = { row: 'aim', x: bx, y: by }
        if (!p.released) return
      }
      else if (large) { this.press = { ...this.rest(hand.look), x: bx, y: by, again: true }; return }
      else this.press = { ...b, x: bx, y: by, again: touch && b.row === 'hand' && hand.look === b.i }
      if (touch && !this.lift) { if (b.row === 'hand') { hand.look = b.i; this.ctx.audio.play('card', { volume: 0.4 }) } else hand.look = -1; this.reader.hide() }
      // A quick click goes down and up in the same update.
      if (!p.released) return
    }
    const s = this.press
    if (s && p.down) {
      const far = Math.hypot(x - s.x, y - s.y)
      if (!this.lift) {
        // A finger that goes up pulls out the card it started on, one that goes sideways leafs through the hand.
        if (s.row === 'hand' && touch) { if (s.y - y > (s.again ? 28 : 18) && s.y - y > Math.abs(x - s.x) * 0.55) { if (!this.pick('card', s.uid, true)) this.press = null } else if (w.row === 'hand' && !s.again && hand.look !== w.i) { hand.look = w.i; Object.assign(s, { i: w.i, uid: w.uid, x, y }); this.ctx.audio.play('card', { volume: 0.3 }) } }
        else if (s.row === 'hand' && far > 12) { if (!this.pick('card', s.uid, true)) this.press = null }
        else if (s.row === 'mine' && far > (touch ? 16 : 12)) { if (!this.pick('unit', s.uid, true)) this.press = null }
      }
    }
    if (p.released && s) {
      this.press = null
      if (this.lift?.held) { if (this.lift.kind === 'card' && y > top) this.cancel(); else this.finish(x, y, w); return }
      if (s.row === 'hand') { if (touch && !s.again) return; if (!touch || s.again) this.tapCard(s.uid, touch); return }
      if (s.row === 'mine') { if (canStrike(this.duel, 0, find(this.duel, s.uid)?.unit ?? { health: 0 }) && this.mine) this.pick('unit', s.uid, false); else this.read(s.uid); return }
      if (s.row === 'theirs') this.read(s.uid)
      if (s.row === 'hero') this.about(s.side)
      return
    }
    // Hovering with a mouse: cards in the hand grow, creatures show their card after a moment.
    if (!touch && !p.down && !this.lift) {
      const was = this.over; this.over = w.uid ?? 0; this.stay = this.over === was ? this.stay + dt : 0
      if (w.row === 'hand') { if (hand.look !== w.i) { hand.look = w.i; this.ctx.audio.play('card', { volume: 0.22, pitch: 1.2 }) } } else hand.look = -1
      if (this.calm && Math.hypot(x - this.calm.x, y - this.calm.y) > 14) this.calm = null
      const rested = this.stay > 0.32 && !this.calm
      if (rested && (w.row === 'mine' || w.row === 'theirs')) this.read(w.uid); else if (rested && w.row === 'hero' && !this.stage.busy) this.about(w.side); else if (this.reader.on) this.reader.hide()
    }
  }
  rest(i) { const c = this.hand.cards[i]; return { row: 'hand', i, uid: c?.uid } }
  /** A click on a card, or the second tap: lifts it. On a phone a card without a target is played at once. */
  tapCard(uid, touch) { if (!this.pick('card', uid, false)) { if (touch) this.hand.look = -1; return } if (touch && !this.lift.targets) this.use() }
  /** Letting go, or the second click. */
  finish(x, y, w) {
    const l = this.lift, top = this.layout.hand(this.hand.cards.length).top
    if (!l.targets) { if (y < top) this.use(); else this.cancel(); return }
    const t = this.aimAt(x, y)
    if (t) { this.use(t); return }
    this.cancel()
    if ((!l.held || l.second) && w.row === 'mine' && w.uid !== l.uid) this.pick('unit', w.uid, false)
    else if (l.kind === 'unit' && (w.row === 'theirs' || (w.row === 'hero' && w.side))) this.hooks.note('A guard stands in the way.', true)
  }
  read(uid) { const u = this.stage.units.get(uid); if (!u) return; const m = this.duel && find(this.duel, uid)?.unit; this.reader.unit(u, u.side === 0 && this.mine && m?.fresh && !canStrike(this.duel, 0, m) ? 'It can strike from your next turn.' : '') }

  /** Who sits there: the rival's own rule and what is left of the deck. */
  about(side) {
    const d = this.duel, L = this.layout, m = this.middle(hero(side)), n = d.sides[side].deck.length, left = n === 1 ? 'One card is' : `${n || 'No'} cards are`
    const text = side ? this.hooks.rule() : 'Creatures of your rival may strike you here. At 0 health you lose.'
    // On a phone on its side the pause button is above your plate.
    this.reader.person([{ word: this.stage.info[side].name, text }], `${left} left in ${side ? 'their' : 'your'} deck. Without cards, every draw hurts.`, L.low && !side ? Math.max(m.x, 234) : m.x, side || L.tall ? m.y + (side ? 1 : -1) * this.wide(this.stage.plates[side].root.position) * 0.62 : m.y - this.wide(this.stage.plates[side].root.position) * 0.62, side ? 'top' : 'bottom')
  }

  // ---- Keys and gamepad ---------------------------------------------------------

  row(name) { return name === 'hand' ? this.hand.cards.map((c) => c.uid) : name === 'end' ? [0] : this.stage.line(name === 'mine' ? 0 : 1) }
  keys() {
    const { input } = this.ctx, dx = (input.pressed('right') ? 1 : 0) - (input.pressed('left') ? 1 : 0), dy = (input.pressed('down') ? 1 : 0) - (input.pressed('up') ? 1 : 0)
    if (input.pressed('endTurn')) { this.end(); return }
    for (let i = 0; i < 8; i++) if (input.pressed(`card${i + 1}`) && this.hand.cards[i]) { const again = this.focus?.row === 'hand' && this.focus.i === i; this.drop(); this.focus = { row: 'hand', i }; if (again) this.choose() }
    if (input.pressed('back')) { if (this.lift) { this.cancel() } else { this.focus = null; this.reader.hide() } }
    if (dx || dy) {
      this.ctx.audio.play('card', { volume: 0.25, pitch: 1.2 })
      if (this.lift?.targets) { const list = this.sorted(this.lift.targets), i = Math.max(0, list.indexOf(this.lift.show)); this.lift.show = dy < 0 && list.includes(hero(1)) ? hero(1) : dy > 0 ? list.find((u) => u > 0) ?? list[i] : list[(i + (dx || 0) + list.length) % list.length]; return }
      this.cancelQuietly(); this.move(dx, dy)
    }
    if (input.pressed('choose') && (this.focus || this.lift?.show !== undefined)) this.choose()
    else if (input.pressed('choose') && !this.ctx.pointer.pressed) this.move(0, 0)
  }
  cancelQuietly() { if (this.lift && !this.lift.held) this.drop() }
  sorted(uids) { return [...uids].sort((a, b) => this.middle(a).x - this.middle(b).x) }
  move(dx, dy) {
    const f = this.focus
    if (!f) { this.focus = { row: this.hand.cards.length ? 'hand' : 'mine', i: Math.floor(Math.max(0, this.hand.cards.length - 1) / 2) }; return }
    if (f.row === 'end') { if (dx < 0) this.focus = { row: this.row('mine').length ? 'mine' : 'hand', i: 9 }; else if (dy > 0) this.focus = { row: 'hand', i: 9 }; else if (dy < 0) this.focus = { row: 'theirs', i: 9 } }
    else if (dy) { let k = ROWS.indexOf(f.row) + dy; while (ROWS[k] && !this.row(ROWS[k]).length) k += dy; if (ROWS[k]) { const n = this.row(f.row).length, m = this.row(ROWS[k]).length; this.focus = { row: ROWS[k], i: Math.round(((f.i + 0.5) / n) * m - 0.5) } } }
    else if (f.i + dx >= this.row(f.row).length) this.focus = { row: 'end', i: 0 }
    else f.i += dx
    this.focus.i = clamp(this.focus.i, 0, Math.max(0, this.row(this.focus.row).length - 1))
  }
  choose() {
    if (this.lift) { const l = this.lift; if (!l.targets) this.use(); else if (l.show) this.use(l.show); return }
    const f = this.focus, uid = this.row(f.row)[f.i]
    if (f.row === 'end') { this.end(); return }
    if (f.row === 'theirs' || !uid) return
    if (!this.pick(f.row === 'hand' ? 'card' : 'unit', uid, false)) return
    if (!this.lift.targets) { this.use(); return }
    const list = this.sorted(this.lift.targets); this.lift.show = this.lift.kind === 'unit' && list.includes(hero(1)) && list.length === 1 ? hero(1) : list.find((u) => u > 0) ?? list[0]
  }

  // ---- Every update -------------------------------------------------------------

  update(dt) {
    const { stage, hand, lift: l0 } = this, d = this.duel
    this.plate.update(dt); this.aim.update(dt); this.tell.update(dt)
    // A pause: what was in the hand goes back, or it would be played by letting go in the menu.
    const { real } = this.ctx.time, paused = real - (this.clock ?? real) > 0.5
    this.clock = real
    if (!d) return
    if (paused && l0?.held) { this.cancel(); this.press = null }
    if (this.lift && (!this.mine || (this.lift.kind === 'card' ? hand.index(this.lift.uid) < 0 : !stage.units.has(this.lift.uid)))) this.drop()
    if (this.next && this.free) { const m = this.next; this.next = null; if (m === 'end') this.hooks.end(); else this.hooks.move(m) }
    this.keys(); if (this.duel) this.pointer(dt)
    if (!this.duel) return
    if (this.focus) { const n = this.row(this.focus.row).length; if (!n) this.focus = null; else this.focus.i = clamp(this.focus.i, 0, n - 1) }
    this.show()
  }

  /** Lights, the line and the large card follow from lift and focus. */
  show() {
    const { ctx, stage, hand, reader, layout: L, focus: f, lift: l, duel: d } = this, quiet = this.free
    // Cards.
    hand.ready((c) => quiet && !l && whyNot(d, 0, c) === '')
    const i = l?.kind === 'card' ? hand.index(l.uid) : -1
    hand.aiming = i >= 0 && !!l.targets; hand.carry = -1
    if (i >= 0) { if (l.targets || l.show !== undefined || f) hand.look = i; else hand.carry = i }
    else if (l) hand.look = -1
    else if (f) { const was = hand.look; hand.look = f.row === 'hand' ? f.i : -1; if (hand.look !== was && f.row !== 'hand') hand.look = -1 }
    // Creatures and name plates.
    const at = l?.targets ? (l.show || (this.focus ? null : this.aimAt(hand.at.x, hand.at.y))) : null
    for (const u of stage.units.values()) {
      const m = u.side === 0 ? this.board(0).find((x) => x.uid === u.uid) : null, focused = f && !l && ((f.row === 'mine' && u.side === 0) || (f.row === 'theirs' && u.side === 1)) && this.row(f.row)[f.i] === u.uid
      u.mark(l?.targets?.includes(u.uid) ? (u.uid === at ? 'picked' : u.side === 0 ? 'friend' : 'aimed') : l?.kind === 'unit' && l.uid === u.uid ? 'picked' : focused ? 'picked' : quiet && !l && m && canStrike(d, 0, m) ? 'ready' : '')
      if (focused) this.read(u.uid)
    }
    if (f && !l && f.row !== 'mine' && f.row !== 'theirs' && reader.on) reader.hide()
    stage.plates[1].target(!!l?.targets?.includes(hero(1)))
    // The line to the target.
    if (l?.targets) {
      if (l.kind === 'card') L.place(hand.cards[i]?.x ?? 0, (hand.cards[i]?.y ?? 0) - (hand.cards[i]?.w ?? 0) * 0.62, 5.6, A); else { const u = stage.units.get(l.uid); A.copy(u.home).setY(0.3) }
      if (at) stage.point(at, B); else if (ctx.pointer.present && !f) ctx.pointer.onPlane(0.25, B); else B.copy(A)
      if (at && at > 0) B.y = 0.35
      if (A.distanceTo(B) > 0.5) this.aim.show(A, B, l.targets.some((u) => u > 0 && stage.units.get(u)?.side === 0) ? '#ffd76a' : '#ff6a3a'); else this.aim.hide()
    } else this.aim.hide()
    // What the blow would do. Beside the plate on wide screens, above it on phones; a finger hides what is below it.
    const barred = l?.kind === 'unit' && !at && !f && !l.targets.includes(hero(1)) && this.plateAt(stage.plates[1], hand.at.x, hand.at.y), on = barred ? hero(1) : at
    const key = l?.targets && on ? `${l.uid}>${on}` : ''
    if (key !== this.telling) { this.telling = key; this.fate = barred ? 'A guard stands in the way.' : key ? this.forecast(l, at) : '' }
    if (this.fate) { const m = this.middle(on), w = this.wide(on < 0 ? stage.plates[1].root.position : stage.units.get(on).home), wide = 290 * L.ui; this.tell.show({ lines: this.fate, wide, snug: true, dark: true, x: m.x + (on < 0 && !L.tall ? (w * 1.5 + wide * 0.42) * (L.low ? -1 : 1) : 0), y: on < 0 ? (L.tall ? m.y - w * 0.95 : m.y) : L.finger ? m.y - w * 1.25 : m.y + w * 0.85 }) } else this.tell.hide()
    // Words of the card you look at.
    const c = hand.cards[hand.look]
    if (c && !hand.aiming && hand.carry < 0) { const why = this.mine ? whyNot(d, 0, c) : ''; reader.hand(c.id, c.x, c.y, L.hand(hand.cards.length).big, why || (L.finger && this.mine && this.told < 3 ? 'Drag it up to play it, or tap it again.' : '')) }
    else if (!reader.on) reader.slip.hide()
    // The plate that ends the turn.
    const idle = quiet && !d.sides[0].hand.some((h) => !whyNot(d, 0, h)) && !this.board(0).some((u) => canStrike(d, 0, u)), device = ctx.input.device
    this.plate.set(this.mine ? (idle || (f?.row === 'end') ? 'done' : 'mine') : 'theirs', L.finger ? '' : device === 'pad' ? 'Button Y' : 'Key T')
  }
}
