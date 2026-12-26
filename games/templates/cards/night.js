import { ponder } from './ai.js'
import { Choice } from './choice.js'
import { Seat } from './layout.js'
import { card } from './cards.js'
import { list, offer, plainest, shuffled, STARTERS } from './decks.js'
import { LADDER } from './ladder.js'
import { makePatron } from './patron.js'
import { Play } from './play.js'
import { Reader, Tutor } from './reader.js'
import { doMove, empower, endTurn, hurry, mend, newDuel, SEATS } from './rules.js'
import { Slip } from './signs.js'
import { MOODS } from './sounds.js'
import { Stage } from './stage.js'
import { Match } from './versus.js'
import { TEMPERS } from './words.js'

// One night at the inn, from the first choice to the last rival. `state` says where we are:
//   temper   choosing how you play
//   meet     the next rival sits down
//   duel     the duel itself
//   after    the last words of a duel
//   reward   choosing one of three cards
//   over     nothing more to do
// With somebody else at the table versus.js leads the evening instead: one duel, and no ladder.

/** Points: for every point of damage to a rival, for each of their creatures that falls, for the win
 * itself, for every percent of health you have left and for every round under twelve. The first is
 * divided by rivalHealth, so tougher rivals do not pay more for the same work. */
const POINTS = { damage: 5, fall: 25, win: [500, 800, 1200, 1600, 2000, 3000], health: 5, quick: 50 }
/** What counts as a big blow, a quick win and a late round. The labels in manifest.json say the same. */
const BIG = 30, QUICK = 7, LATE = 10
/** How often a rival takes its second best idea. rivalSkill 1 is as written in ladder.js, 0 a beginner, 2 never wrong. */
const slip = (s, skill) => Math.min(0.9, skill < 1 ? s + (1 - skill) * 0.5 : s * Math.max(0, 2 - skill))
/** One card stands for each temper in the first choice. */
const FACES = { ember: 'kiln-boar', root: 'hollow-stag', dusk: 'night-owl' }

export class Night {
  constructor(ctx, layout, printer, room) {
    this.ctx = ctx; this.layout = layout; this.printer = printer; this.room = room
    // What the player keeps until next time: whether he knows the rules, and whom he has beaten. Every night starts with the first rival.
    this.keep = ctx.save({ keep: { taught: false, beaten: {} } }).keep
    this.seat = new Seat(ctx, layout)
    this.stage = new Stage(ctx, layout, printer, this.hooks())
    ctx.onHeal((share) => this.heal(share))
    this.reader = new Reader(ctx, layout, printer)
    this.play = new Play(ctx, layout, this.stage, this.reader, { move: (m) => this.move(m), end: () => this.endTurn(), note: (text, bad) => this.note(text, bad), hush: () => this.hush(), rule: () => (this.match.on ? 'Has a deck of 20 cards, like you.' : this.foe.rule), clock: () => this.match.sign })
    this.choice = new Choice(ctx, layout, printer); this.tutor = new Tutor(ctx, layout)
    this.speech = new Slip(ctx, layout); this.small = new Slip(ctx, layout); this.smallFor = 0
    this.patrons = new Map(); this.rival = null; this.state = 'over'; this.duel = null; this.facts = {}; this.rung = this.first = 0; this.last = LADDER.length - 1; this.spare = 0
    this.match = new Match(this, FACES)
  }

  // ---- The people ---------------------------------------------------------------

  /** Builds a rival's figure the first time it is needed. */
  patron(i) { const r = LADDER[i]; if (!this.patrons.has(r.id)) { const p = makePatron(r); this.ctx.scene.add(p.object); this.ctx.smooth(p.object); p.object.visible = false; this.patrons.set(r.id, p) } return this.patrons.get(r.id) }
  sit(i) { for (const p of this.patrons.values()) p.object.visible = false; this.rival = this.patron(i); this.rival.object.visible = true; this.rival.mood.lost = false; this.rival.mood.k = 0 }

  // ---- The night ------------------------------------------------------------------

  start() {
    const { ctx } = this
    this.health = ctx.num('health'); this.bonus = this.spare = 0; this.equip()
    this.rung = this.first = Math.max(0, Math.min(LADDER.length, Math.round(ctx.num('firstRival'))) - 1); this.last = Math.min(LADDER.length, this.rung + Math.max(1, Math.round(ctx.num('rivals')))) - 1
    this.facts = { won: 0, dealt: 0, best: 0 }; this.deck = null; this.duel = null; this.play.stop(); this.tutor.stop(); this.choice.close(); this.reader.hide(); this.speech.hide(); this.small.hide()
    this.stage.reset(this.people(), this.gold); this.stage.hand.away = 1; this.stage.hand.down = 1
    this.play.plate.root.visible = true; this.sit(this.rung); this.seat.go('meet', true); this.room.hour(0, 1, true); this.music(0.35)
    this.state = 'temper'; this.t = 0
    this.match.on = false; if (ctx.room.together) { this.match.start(); return }
    this.choice.ask({ title: 'Choose your deck', cards: Object.entries(TEMPERS).map(([value, t]) => ({ id: FACES[value], value, name: t.name, say: t.say })), done: (temper) => { this.deck = list(STARTERS[temper]); this.temper = temper; this.meet() } })
  }
  /** What the player owns. Read again before every duel, because the shop is open between them. */
  equip() {
    const { ctx } = this, { coin } = ctx, speed = coin.effect('speed'), more = coin.bonus('health')
    this.power = coin.effect('damage'); this.gold = coin.unlocked('gold'); this.health += more - this.bonus; this.bonus = more
    // Quick hands: one to three more cards to begin with, and the table moves faster.
    this.extra = speed > 1 ? Math.max(1, Math.min(3, Math.round((speed - 1) * 10))) : 0; this.pace = ctx.num('pace') * Math.min(1.3, speed); this.stage.speed = this.pace
    this.printer.setPower(this.power); this.printer.dress(Math.round(coin.bonus('skin')), this.gold); this.room.gild(this.gold)
  }
  music(k) { this.ctx.audio.music(MOODS[this.rung], k) }
  /** Who sits opposite, with the health the creator wants. */
  get foe() { const { ctx } = this, r = LADDER[this.rung]; return { ...r, health: Math.max(5, Math.round(r.health * ctx.num('rivalHealth'))), style: { ...r.style, slip: slip(r.style.slip, ctx.num('rivalSkill')) } } }
  get place() { return `${this.rung - this.first + 1} of ${this.last - this.first + 1}` }
  /** Your health at the start of a duel. */
  get strong() { return this.health + Math.round(this.health * this.spare) }
  people() { const r = this.foe; return [{ name: 'You', sub: this.temper ? `${TEMPERS[this.temper].name} deck` : 'Your deck', hp: this.strong, max: this.strong, deck: 20 }, { name: r.name, sub: `${r.trade}, ${this.place}`, hp: r.health, max: r.health, deck: 20 }] }

  // ---- The creator's rules ----------------------------------------------------------

  /** A rule gives health back. Between duels nobody is hurt, so it is kept for the next one. */
  heal(share) {
    const d = this.duel
    if (this.match.on) return
    if (this.state === 'duel' && d?.winner < 0) { const out = []; mend(d, 0, Math.round(d.sides[0].max * share), out); this.stage.push(out); return }
    if (this.state === 'after' && this.won && this.rung >= this.last) return
    this.spare = Math.min(1, this.spare + share); this.ctx.hud.toast(`You start the next duel with ${Math.round(this.health * this.spare)} more health`, { tone: 'good' })
  }
  /** Boosts: your creatures hit harder, and quick hands draw one more card each turn. */
  boosts() {
    const { run } = this.ctx, d = this.duel, power = this.power * run.boost('damage'), quick = run.boost('speed'), out = []
    this.stage.speed = Math.min(3, this.pace * quick)
    if (this.state !== 'duel' || !d || d.winner >= 0) return
    if (power !== d.sides[0].power) empower(d, 0, power, out)
    if (quick > 1 !== d.sides[0].quick > 0) hurry(d, 0, quick > 1 ? 1 : 0, out)
    if (out.length) this.stage.push(out)
  }

  /** The next rival sits down and says something. */
  meet() {
    const r = this.foe
    this.equip(); this.sit(this.rung); this.stage.reset(this.people(), this.gold); this.stage.hand.away = 1; this.seat.go('meet'); this.room.hour(this.rung * 0.09); this.music(0.35)
    this.state = 'meet'; this.t = 0; this.ctx.audio.play('door', { volume: 0.4 }); this.line(r.hello, r.name, `Rival ${this.place}. ${this.keep.beaten[r.id] ? 'You have beaten them before. ' : ''}${this.rung || this.keep.taught ? r.rule : `Take away all ${r.health} health and you win.`}`)
    this.ctx.moment('rival-sits', this.rung - this.first + 1)
  }
  line(text, title, foot) { this.said = [text, title, foot]; const L = this.layout, wide = L.tall ? Math.min(L.W - 28, 380 * L.ui) : 380 * L.ui; this.speech.show({ title, lines: `“${text}”`, foot, wide, x: L.tall ? L.W / 2 : L.W * 0.21, y: L.tall ? L.H * 0.8 : L.H * (L.low ? 0.6 : 0.55) }) }
  /** Goes on without waiting. */
  skip() { if (this.t > 0.4) this.t = 99 }

  deal() {
    const { ctx } = this, r = this.foe, open = Math.round(ctx.num('openingCards')), mine = Math.min(7, open + this.extra), theirs = open + (r.house.opening ?? 0), out = []
    this.speech.hide(); this.stage.reset(this.people(), this.gold); this.stage.hand.away = 0; this.seat.go('table')
    this.head = this.mind = null
    this.duel = newDuel([
      { health: this.strong, deck: shuffled(this.deck, ctx.rng, mine), opening: mine, power: this.power },
      { health: r.health, deck: shuffled(list(r.deck), ctx.rng, theirs), opening: theirs, power: r.house.power ?? 1, house: r.house },
    ], { firstCandles: ctx.num('firstCandles'), maxCandles: ctx.num('maxCandles'), nightDamage: ctx.num('nightDamage'), cardsPerTurn: Math.round(ctx.num('cardsPerTurn')) }, out)
    this.spare = 0; this.stage.wait = 0.55; this.stage.push(out)
    this.state = 'duel'; this.t = 0; this.pause = ctx.num('rivalThinkSeconds'); this.play.begin(this.duel)
    this.tutor.begin(this.rung === 0 && !this.keep.taught)
    this.music(0.45)
  }

  // ---- Moves -----------------------------------------------------------------------

  move(m) {
    const out = []
    if (this.match.on ? !this.match.play(m) : !doMove(this.duel, 0, m, out)) return false
    this.stage.push(out)
    if (this.tutor.on) this.tutor.seen[m.play ? 'play' : 'strike']++
    return true
  }
  endTurn() { const out = []; if (this.tutor.on) this.tutor.seen.end++; if (this.match.on) { this.match.done(); return } endTurn(this.duel, out); this.pause = this.ctx.num('rivalThinkSeconds'); this.stage.push(out) }

  rivalTurn(dt) {
    const d = this.duel
    if (this.stage.busy) return
    this.pause -= dt * this.stage.speed
    this.head ??= ponder(d, 1, this.foe.style, this.ctx.rng)
    if (!this.mind) { const s = this.head.next(); if (s.done) this.mind = { move: s.value } }
    if (this.pause > 0 || !this.mind) return
    const m = this.mind.move, out = []
    this.head = this.mind = null
    if (!m || !doMove(d, 1, m, out)) endTurn(d, out)
    // The longer he has been at it, the quicker he goes on.
    this.pause = this.ctx.num('rivalThinkSeconds') * (m ? 0.6 : 0.2)
    this.stage.push(out)
  }

  /** What the stage tells us while it shows the duel. The moments for the creator's rules are here too, so each one happens when it is seen. */
  hooks() {
    const { ctx } = this, { run } = ctx
    return {
      turn: (side, round) => { this.facts.rounds = round; if (this.match.on) this.match.turn(side); if (side === 0) { ctx.audio.play('light', { volume: 0.5 }); if (round === LATE) ctx.moment('late-round', round) } },
      card: (side, id) => { if (side === 0) ctx.moment(card(id).spell ? 'spell' : 'creature-played') },
      seated: (side, n) => { if (side === 0 && n === SEATS) ctx.moment('full-table') },
      kin: (side) => { if (side === 0) ctx.moment('kindred') },
      note: (text) => this.note(text),
      reach: () => this.rival?.attack(0.7),
      hurt: (side, n) => {
        if (side === 0) { ctx.fx.tint('#7a1408', 0.2 + Math.min(0.35, n / 90), 0.5); return }
        run.add(Math.round((n * POINTS.damage) / ctx.num('rivalHealth'))); this.facts.dealt += n; this.facts.best = Math.max(this.facts.best, n); this.rival?.flash('#ff7a4a', 0.25, 0.25)
        if (n >= BIG) ctx.moment('big-blow', n)
      },
      fall: (side, id) => {
        if (side === 0) { ctx.moment('creature-lost'); return }
        run.add(POINTS.fall); ctx.moment('creature-beaten')
        if (card(id).words.includes('guard')) ctx.moment('guard-beaten')
        if (!this.stage.line(1).length) ctx.moment('table-cleared')
      },
      end: (winner) => this.finished(winner),
    }
  }
  note(text, bad = false) { const L = this.layout; if (bad) this.ctx.audio.play('deny', { volume: 0.35 }); if (!text) return; this.smallFor = 1.9; this.small.show({ lines: text, snug: true, wide: Math.min(L.W - 40, 360 * L.ui), x: L.W / 2, y: (L.pixel(L.slot(0, 0, 1), {}).y + L.pixel(L.slot(1, 0, 1), {}).y) / 2, dark: true }) }
  /** Takes a remark away as soon as you do something else. */
  hush() { this.smallFor = 0; this.small.hide() }

  finished(winner) {
    if (this.match.on) { this.match.finished(winner); return }
    const { ctx } = this, r = LADDER[this.rung], d = this.duel, won = winner === 0, left = Math.max(0, d.sides[0].hp) / d.sides[0].max
    this.play.stop(); this.tutor.stop(); this.keep.taught = true; this.small.hide()
    this.state = 'after'; this.t = 0; this.won = won; this.stage.hand.away = 1; this.seat.go('meet')
    if (won) {
      this.facts.won++; this.facts.last = null; this.keep.beaten[r.id] = true; this.rival.mood.lost = true; ctx.audio.play('win'); ctx.audio.music(MOODS[this.rung], 0.2)
      ctx.run.add(POINTS.win[this.rung] + Math.round(left * 100) * POINTS.health + Math.max(0, 12 - d.round) * POINTS.quick)
      if (this.rung === this.last) this.room.hour(1)
      this.line(r.lose, r.name, this.rung < this.last ? 'You win this duel.' : 'Nobody is left at the table.')
      ctx.moment('duel-won', this.facts.won); if (d.round <= QUICK) ctx.moment('quick-win', d.round)
      if (left <= 0.2) ctx.moment('close-win'); if (left >= 1) ctx.moment('full-health-win'); if (this.rung === this.last) ctx.moment('last-rival')
    } else { this.facts.last = { "Rival's health left": d.sides[1].hp }; ctx.audio.play('lose'); ctx.moment('duel-lost'); this.lost() }
  }
  /** The last words after a defeat. A rule may still hand out a fresh start while they are read. */
  lost() { const r = LADDER[this.rung]; this.again = this.ctx.run.lives > 0; this.room.hour(this.rung * 0.09, this.again ? 1 : 0); this.line(r.win, r.name, this.again ? 'You have a fresh start. Sit down again.' : 'The night ends here.') }

  /** After the last words. */
  goOn() {
    const { ctx } = this
    this.speech.hide()
    if (!this.won) { if (ctx.run.useLife()) { ctx.moment('fresh-start'); this.meet() } else this.close('The lamp goes out'); return }
    if (this.rung >= this.last) { this.close(ctx.sky.time === 'night' ? 'Morning comes' : 'The table is yours'); return }
    this.rung++
    const out = card(plainest(this.deck)), rest = ctx.num('restHealth')
    this.health += rest
    this.state = 'reward'; this.t = 0
    this.choice.ask({ title: 'Take a card', shop: true, text: `It replaces a ${out.name}.${rest > 0 ? ` You rest and gain ${rest} health.` : ''}`, cards: offer(this.rung, this.deck, ctx.rng).map((c) => ({ id: c.id, value: c.id })), done: (id) => { this.deck.splice(this.deck.indexOf(out.id), 1, id); ctx.moment('card-taken'); this.meet() } })
  }
  close(title) { this.state = 'over'; this.duel = null; this.ctx.run.end({ title }) }
  /** The run is over, perhaps from the pause menu: nothing may stay in the air. Returns the lines under the score. */
  leave() {
    this.state = 'over'; this.duel = null; this.play.stop(); this.choice.close(); this.tutor.stop(); this.reader.off()
    for (const s of [this.speech, this.small, this.tutor.slip, this.choice.title, this.choice.note, this.play.tell]) s.off()
    if (this.match.on) return this.match.facts()
    const f = this.facts, ever = LADDER.filter((r) => this.keep.beaten[r.id]).length
    return { 'Rivals beaten': `${f.won} of ${this.last - this.first + 1}`, ...(ever > f.won && { 'On all nights': `${ever} of ${LADDER.length}` }), 'Damage dealt': f.dealt, 'Hardest blow': f.best, ...f.last }
  }

  // ---- Every update ------------------------------------------------------------------

  /** Everything that moves, also behind the title and after the run. */
  animate(dt) {
    this.layout.watch()
    if (this.layout.measure()) { this.stage.arrange(); this.play.arrange(); if (this.speech.on) { if (this.match.on) this.match.words(this.match.told); else this.line(...this.said) } }
    this.room.update(dt); this.stage.update(dt)
    for (const p of this.patrons.values()) if (p.object.visible) p.update(dt)
    this.reader.update(dt); this.speech.update(dt); this.small.update(dt)
    if (this.smallFor > 0 && (this.smallFor -= dt) <= 0) this.small.hide()
  }
  update(dt) {
    if (this.match.on) this.match.update(dt); else this.evening(dt)
    this.seat.update(dt); this.stage.plates[1].root.visible = this.seat.k > 0.3; this.animate(dt)
    this.choice.update(dt); this.play.update(dt)
    if (!this.match.on && this.state === 'duel') { if (this.duel?.turn === 1 && this.duel.winner < 0) this.rivalTurn(dt) }
    this.tutor.update(dt, this.state === 'duel' ? this.duel : null, this.play.free && !this.play.lift && this.stage.hand.look < 0 && !this.reader.on && this.seat.ready)
    this.printer.warm(this.deck ?? [])
  }
  /** Alone: what comes after what. */
  evening(dt) {
    const { ctx } = this, press = this.t > 0.6 && (ctx.pointer.pressed || ctx.input.pressed('choose'))
    this.t += dt; this.boosts()
    if (this.state === 'after' && !this.won && !this.again && ctx.run.lives > 0) this.lost()
    if (this.state === 'meet' && (this.t > 4.2 || press)) this.deal()
    else if (this.state === 'after' && (this.t > 4.2 || (press && this.t > 1))) this.goOn()
  }
}
