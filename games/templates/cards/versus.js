import { ponder } from './ai.js'
import { card } from './cards.js'
import { DUELS, list } from './decks.js'
import { LADDER } from './ladder.js'
import { doMove, endTurn, newDuel } from './rules.js'
import { TEMPERS } from './words.js'

// Two people at one table. rules.js runs on both screens and gets the same moves in the same order, so both have the same
// duel without anybody telling the other how it stands. Nobody holds the cards of the other one: the program between the
// browsers shuffles, gives each his own pile, and names a card for both only when it is played.
//
// On each screen its own player is side 0. A move travels as [step, kind, uid, target], `step` counts the moves of the duel,
// so a move that comes twice or too late does nothing.

const PLAY = 0, STRIKE = 1, END = 2, PASS = 3
const NAMES = Object.keys(TEMPERS)
/** Seconds to choose a deck, and so many turns in a row somebody may let pass before he has given up. */
const CHOICE = 20, PASSES = 3
/** Without a word from the other one for this long after his time, this screen says that his turn is over. */
const GRACE = 10
/** Seconds without an answer until a move is said again: the connection was gone for a moment. */
const AGAIN = 3
/** Seconds until nobody hopes for cards any more. */
const UNDEALT = 25
/** So many events may wait to be shown. */
const BEHIND = 60
/** Points: as in a night alone, and for the win. The winner has more than the one who has lost. */
const POINTS = { damage: 5, fall: 25, win: 1000, health: 5 }
/** Computers play well, but not without mistakes. */
const STYLE = { board: 1, fear: 1, face: 1, skin: 0.9, slip: 0.22 }
/** The two name plates have the numbers -1 and -2, and the own one is always -1. */
const turned = (uid) => (uid < 0 ? -3 - uid : uid)
const whole = (n) => Number.isInteger(n)

export class Match {
  /** faces: one card for each deck, for the choice. */
  constructor(night, faces) { this.night = night; this.ctx = night.ctx; this.faces = faces; this.on = false }

  start() {
    const { ctx, night } = this, { room, rng } = ctx
    /** Nobody else came, so a computer sits there. When somebody comes, a new match begins. */
    this.machine = room.seats.length < 2
    this.on = true; this.live = this.said = this.shown = false; this.seats = room.fill(2).slice(0, 2)
    // The same dice on both screens: who begins, and which two of the six sit there.
    this.first = rng.int(0, 1); this.figures = [rng.int(0, 5)]; this.figures.push((this.figures[0] + rng.int(1, 5)) % 6)
    this.chosen = [null, null]; this.asked = false; this.duel = null; this.step = 0; this.since = 0; this.passes = [0, 0]; this.tally = [0, 0]; this.dealt = [0, 0]; this.why = ''
    this.places = new Map(); this.drawn = [0, 0]; this.unseen = []
    this.sent = null; this.next = null; this.head = this.mind = null; this.pause = 0; this.over = this.seen = 0; this.thought = -1; this.tried = -9; this.told = null
    this.away = false
    room.count((seat) => this.tally[this.sideOf(seat)] ?? 0)
    room.on('temper', (n, from) => { if (NAMES[n]) this.chooses(this.sideOf(from), NAMES[n]) })
    room.on('dealt', (piles) => this.deal(piles))
    room.on('move', (what, from, name, place) => this.move(this.sideOf(from), what, name, place))
    room.on('late', (step, from) => this.late(1 - this.sideOf(from), step))
    room.on('left', (_, from) => this.sees(from, false)); room.on('joined', (_, from) => this.sees(from, true))
    night.temper = null; night.sit(this.figures[this.seats.indexOf(this.rival)])
    // Already in the countdown the plate has the name of the one who sits there.
    night.stage.reset(this.people(), night.gold); night.stage.hand.away = night.stage.hand.down = 1; night.play.plate.root.visible = false; night.seat.go('meet', true)
  }
  get rival() { return this.seats.find((s) => !s.me) ?? this.seats[1] }
  /** 0 for this player, 1 for the other one. */
  sideOf(seat) { return seat.me ? 0 : 1 }
  seatOf(side) { return side ? this.rival : this.ctx.room.me }
  /** The side that begins, seen from here. */
  get begins() { return this.sideOf(this.seats[this.first]) }
  /** The connection of the other one is gone or back. After a minute without it the program ends the duel, and whoever stayed has won. */
  sees(from, there) {
    if (from.me || this.machine || this.away === !there) return
    this.away = !there
    if (!this.live) return
    const { stage } = this.night
    stage.info[1].sub = this.people()[1].sub; stage.show(); this.night.note(there ? `${from.name} is back.` : `${from.name} has no connection. The turns run on.`)
  }
  get health() { return Math.max(5, Math.round(this.ctx.num('health'))) }
  people() {
    const hp = this.health, sub = (side) => (side && this.away ? 'No connection' : this.chosen[0] && this.chosen[1] ? `${TEMPERS[this.chosen[side]].name} deck` : side ? 'Chooses a deck' : 'Your deck')
    return [{ name: 'You', sub: sub(0), hp, max: hp, deck: 20 }, { name: this.rival.name, sub: sub(1), hp, max: hp, deck: 20 }]
  }

  // ---- The decks -------------------------------------------------------------------

  /** Opens the choice on this screen. */
  ask() {
    this.night.choice.ask({ title: 'Choose your deck', text: ' ', cards: Object.entries(TEMPERS).map(([value, t]) => ({ id: this.faces[value], value, name: t.name, say: t.say })), done: (temper) => this.say('temper', NAMES.indexOf(temper)) })
  }
  chooses(side, temper) {
    if (this.duel || this.chosen[side]) return
    this.chosen[side] = temper
    if (side === 0) { this.sent = null; this.night.temper = temper }
    if (!this.chosen[0] || !this.chosen[1] || this.asked) return
    this.asked = true
    const { ctx } = this, decks = this.seats.map((s) => list(DUELS[this.chosen[this.sideOf(s)]])), cheap = [...new Set(decks.flat())].filter((id) => card(id).cost <= 2)
    this.wished = ctx.time.now; ctx.room.deal(decks, { cards: this.open, least: 2, of: cheap })
  }
  get open() { return Math.max(1, Math.min(7, Math.round(this.ctx.num('openingCards')))) }

  /** Everybody has his cards. The one who goes second lights one candle more, or the first would win nearly nine of ten duels. */
  deal(piles) {
    if (this.duel || !this.chosen[0] || !this.chosen[1]) return
    const { ctx, night } = this, out = [], health = this.health
    const sides = [0, 1].map((side) => ({ health, opening: this.open, deck: [...piles[this.seats.indexOf(this.seatOf(side))]], house: { candles: side === this.begins ? 0 : 1 } }))
    // What the other one may hold: his deck, as everybody knows it. Whatever he plays is taken out.
    this.unseen = [0, 1].map((side) => list(DUELS[this.chosen[side]]))
    this.duel = night.duel = newDuel(sides, { firstCandles: ctx.num('firstCandles'), maxCandles: ctx.num('maxCandles'), nightDamage: ctx.num('nightDamage'), cardsPerTurn: Math.round(ctx.num('cardsPerTurn')), first: this.begins }, out)
    this.step = 1; this.since = ctx.room.at; this.happens(out)
    if (this.live) this.lay(out)
  }

  // ---- What both screens hear in the same order --------------------------------------

  move(side, what, name, place) {
    const d = this.duel
    if (!d || d.winner >= 0 || !Array.isArray(what)) return
    const [step, kind, uid = 0, at = 0] = what
    if (step !== this.step || side !== d.turn || ![kind, uid, at].every(whole)) return
    if (side === 0) this.sent = null
    const out = [], target = at ? (side ? turned(at) : at) : undefined
    if (kind === PLAY) {
      // The program says which card it is and from which place of the pile. It has to be the one that was drawn there.
      const held = d.sides[side].hand.find((h) => h.uid === uid)
      if (!held || name === null || this.places.get(uid) !== place || (held.id ?? name) !== name || (!held.id && !this.unseen[side].includes(name))) return
      if (!held.id) { held.id = name; this.unseen[side].splice(this.unseen[side].indexOf(name), 1) }
      if (!doMove(d, side, { play: uid, target }, out)) return
    } else if (kind === STRIKE) { if (!doMove(d, side, { strike: uid, target }, out)) return }
    else if (kind === END || kind === PASS) { this.ends(side, kind === PASS, out); return }
    else return
    this.passes[side] = 0
    this.did(out)
  }
  /** The other screen says that the time of this side has run out. It counts when it is so, and both screens ask the same clock. */
  late(side, step) {
    const waited = this.ctx.room.at - this.since - GRACE + 1
    if (step !== this.step) return
    if (!this.duel) { if (waited >= CHOICE) this.chooses(side, NAMES[this.figures[0] % 3]); return }
    if (side === this.duel.turn && this.duel.winner < 0 && waited >= this.clock) this.ends(side, true, [])
  }
  ends(side, passed, out) {
    const d = this.duel, name = side ? this.rival.name : 'You'
    this.passes[side] = passed ? this.passes[side] + 1 : 0
    if (this.passes[side] >= PASSES) { d.winner = 1 - side; this.why = `${name} let ${PASSES} turns pass`; out.push({ t: 'end', winner: d.winner }) }
    else { if (passed && this.live) this.night.note(side ? `${name} ran out of time.` : 'Your time is up.'); endTurn(d, out) }
    this.did(out)
  }
  did(out) {
    const turn = out.some((e) => e.t === 'turn')
    this.step++; this.head = this.mind = null
    if (turn) this.since = this.ctx.room.at
    this.happens(out)
    if (!this.live) return
    // Far behind, after a break or in another tab: then the table is laid as it is now.
    if (this.night.stage.queue.length > BEHIND) { this.lay(null); return }
    this.night.stage.push(out); if (turn) this.shown = false
  }
  /** Counts what has happened, for both sides and on both screens. */
  happens(out) {
    const d = this.duel
    for (const e of out) {
      if (e.t === 'draw') this.places.set(e.uid, this.drawn[e.side]++)
      else if (e.t === 'hurt' && e.uid < 0) { this.dealt[1 - e.side] += e.n; this.tally[1 - e.side] += e.n * POINTS.damage }
      else if (e.t === 'fall') this.tally[1 - e.side] += POINTS.fall
      else if (e.t === 'end') {
        const w = e.winner, { hp, max } = d.sides[w], t = this.tally
        t[w] = Math.max(t[w] + POINTS.win + Math.round((Math.max(0, hp) / max) * 100) * POINTS.health, t[1 - w] + POINTS.win); this.why ||= `Decided in round ${d.round}`
      }
    }
  }

  // ---- What this screen says -----------------------------------------------------------

  /** Said again until the answer is here. Only one thing is on its way at a time. */
  say(name, data, open) { this.sent = { name, data, open, at: this.ctx.time.now }; this.ctx.room.send(name, data, open === undefined ? {} : { open }) }
  /** Your own move, from play.js. It happens when it comes back from the program, a moment later. */
  play(m) {
    if (this.sent || !this.duel) return false
    if (m.play) this.say('move', [this.step, PLAY, m.play, m.target ?? 0], this.places.get(m.play)); else this.say('move', [this.step, STRIKE, m.strike, m.target])
    return true
  }
  done(passed = false) { if (!this.sent && this.duel) this.say('move', [this.step, passed ? PASS : END]) }

  get clock() { return Math.max(10, Math.round(this.ctx.num('turnSeconds'))) }
  /** Seconds this side still has, as shown. */
  left(side) { const w = this.duel && this.duel.turn === side ? this.clock - (this.ctx.time.now - this.seen) : 0; return Math.max(0, w) }

  /** The computer's head. The host thinks for it, and a new host goes on where the last one was. */
  think(dt) {
    const { ctx, duel: d } = this, { room } = ctx, seat = this.rival, now = ctx.time.now
    if (!this.machine || !room.mine(seat)) return
    if (!d) { if (!this.chosen[1] && now > 2.2 && now - this.tried > AGAIN) { this.tried = now; room.send('temper', Math.floor(Math.random() * 3), { as: seat }) } return }
    if (d.turn !== 1 || d.winner >= 0 || this.night.stage.busy) { this.pause = ctx.num('rivalThinkSeconds') * 1.6; return }
    this.pause -= dt * this.night.stage.speed
    this.head ??= ponder(d, 1, STYLE, { next: Math.random })
    if (!this.mind) { const s = this.head.next(); if (s.done) this.mind = { move: s.value } }
    if (this.pause > 0 || !this.mind || (this.thought === this.step && now - this.tried < AGAIN)) return
    const m = this.mind.move
    this.thought = this.step; this.tried = now; this.pause = ctx.num('rivalThinkSeconds') * (m ? 1.1 : 0.3)
    if (!m) room.send('move', [this.step, END], { as: seat })
    else if (m.play) room.send('move', [this.step, PLAY, m.play, m.target ? turned(m.target) : 0], { as: seat, open: this.places.get(m.play) })
    else room.send('move', [this.step, STRIKE, m.strike, turned(m.target)], { as: seat })
  }

  // ---- On this screen --------------------------------------------------------------------

  /** Puts the duel on the table. Whoever comes back finds it as it is now, without seeing all of it again. */
  lay(out) {
    const { night, duel: d } = this, { stage } = night
    night.choice.close(); night.speech.hide(); this.dress(); stage.reset(this.people(), night.gold); stage.hand.away = 0; night.seat.go('table', !out)
    if (out) { stage.wait = 0.55; stage.push(out) } else stage.lay(d)
    this.shown = !out; this.seen = out ? this.ctx.time.now : this.since
    night.state = 'duel'; night.t = 0; night.play.begin(d); night.play.plate.root.visible = true; night.tutor.begin(!night.keep.taught); night.music(0.45)
    if (out) return
    if (d.winner >= 0) this.finished(d.winner); else this.shows()
  }
  /** Against each other only the look of what somebody owns counts, and the engine sees to that. */
  dress() { const { night } = this; night.equip(); night.printer.dressRival(Math.round(this.rival.look('skin'))) }
  /** The turn begins when it is seen, after the last moves of the other one. */
  shows() { const { room } = this.ctx, { duel: d } = this; if (!d || d.winner >= 0) return; room.turn(this.seatOf(d.turn), Math.max(1, this.left(d.turn)), false) }
  /** For the sign that ends the turn: how long it still lasts, and whether somebody should hurry. */
  get sign() { const d = this.duel; return this.on && this.shown && d && d.winner < 0 ? Math.ceil(this.left(d.turn)) : null }
  turn(side) { if (this.duel?.turn !== side) return; this.shown = true; this.seen = this.ctx.time.now; this.shows() }

  finished(winner) {
    const { ctx, night, duel: d } = this, won = winner === 0, { rival } = this
    ctx.room.turn(null); night.play.stop(); night.tutor.stop(); night.keep.taught = true; night.small.hide(); night.stage.hand.away = 1; night.seat.go('meet')
    night.state = 'after'; night.t = 0; this.over = ctx.time.now; this.won = won
    ctx.run.add(Math.max(0, this.tally[0] - ctx.run.score))
    if (won) { night.rival.mood.lost = true; ctx.audio.play('win'); night.facts.won = 1; ctx.moment('duel-won', 1); const left = d.sides[0].hp / d.sides[0].max; if (d.round <= 7) ctx.moment('quick-win', d.round); if (left <= 0.2) ctx.moment('close-win'); if (left >= 1) ctx.moment('full-health-win') }
    else { ctx.audio.play('lose'); ctx.moment('duel-lost') }
    this.words({ title: won ? 'You win the duel' : `${rival.name} wins`, lines: `${this.why}.` })
  }
  words(o) { const L = this.night.layout; this.told = o; this.night.speech.show({ ...o, wide: L.tall ? Math.min(L.W - 28, 380 * L.ui) : 380 * L.ui, x: L.tall ? L.W / 2 : L.W * 0.21, y: L.tall ? L.H * 0.8 : L.H * (L.low ? 0.6 : 0.55) }) }

  update(dt) {
    const { ctx, night, duel: d } = this, { room, time: { now } } = ctx
    if (!this.live) {
      this.live = true; this.dress(); night.stage.reset(this.people(), night.gold); night.stage.hand.away = night.stage.hand.down = 1
      if (d) { this.lay(null); const lack = this.tally[0] - ctx.run.score; if (lack > 0) ctx.run.add(lack) } else if (!this.chosen[0]) this.ask()
      ctx.moment('rival-sits', 1)
    }
    if (this.sent && now - this.sent.at > AGAIN) { const { name, data, open } = this.sent; if (name === 'temper' || data[0] === this.step) this.say(name, data, open); else this.sent = null }
    night.stage.pending = !!this.sent; night.stage.hand.sent = this.sent?.data[1] === PLAY ? this.sent.data[2] : 0
    this.think(dt)
    if (!d) { this.waits(now); return }
    if (night.state === 'after') { if (now - this.over > 3.2 && !this.said) { this.said = true; ctx.run.end({ won: this.won, title: this.why }) } if (now - this.over > 9) this.words({ title: this.won ? 'You win the duel' : `${this.rival.name} wins`, lines: `Waiting for ${this.rival.name}.` }); return }
    if (d.winner >= 0 || !this.shown) return
    const hurry = d.turn === 0 ? this.sign : 99
    if (hurry <= 10 && hurry !== this.ticked) { this.ticked = hurry; ctx.audio.play('tick', { volume: 0.6 }) }
    // The own time is over: this screen says so itself. The other one does it for somebody who does not.
    if (d.turn === 0 && !this.left(0)) { night.play.cancel(); this.done(true) }
    if (d.turn === 1 && now - this.since > this.clock + GRACE && now - this.tried > AGAIN) { this.tried = now; room.send('late', this.step) }
  }
  /** Until both have chosen. */
  waits(now) {
    // The other one asks for other cards than he may have, or his game is broken. Then nobody has won.
    if (this.asked && now - this.wished > UNDEALT && !this.said) { this.said = true; this.ctx.run.end({ title: 'The cards could not be dealt' }) }
    const { night, chosen: [mine, his] } = this, { choice } = night, left = Math.max(0, Math.ceil(CHOICE - now))
    if (!mine && choice.open && choice.taken < 0) {
      choice.o.text = `You have ${left} ${left === 1 ? 'second' : 'seconds'}.`
      if (!left) choice.take(choice.i < 0 ? 1 : choice.i)
    }
    if (mine && !his) this.words({ title: `${TEMPERS[mine].name} deck`, lines: `Waiting for ${this.rival.name} to choose.` })
    else if (mine) this.words({ title: `${TEMPERS[this.chosen[1]].name} against ${TEMPERS[mine].name}`, lines: 'The cards are dealt.' })
    if (mine && !his && now > CHOICE + GRACE && now - this.tried > AGAIN) { this.tried = now; this.ctx.room.send('late', 0) }
  }
  /** Lines under the result. */
  facts() { const d = this.duel; return d ? { Deck: TEMPERS[this.chosen[0]].name, 'Damage dealt': this.dealt[0], ...(d.sides[0].hp > 0 && { 'Health left': d.sides[0].hp }) } : {} }
}
