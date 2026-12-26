import { THREE } from '@ploot/engine'
import { makeBench } from './bench.js'
import { Card } from './card.js'
import { LAMPLIGHT } from './colors.js'
import { Flight } from './flight.js'
import { Gems } from './gems.js'
import { Hands } from './hands.js'
import { Layout } from './layout.js'
import { Pieces } from './pieces.js'
import { CHAIN, Round } from './round.js'
import { Slip } from './slip.js'
import { Stage } from './stage.js'
import { Tray } from './tray.js'
import { TRAYS, trayAt } from './trays.js'
import { Match } from './versus.js'

// A run: tray after tray until the moves and the spare trays are gone. With others versus.js takes over.

const num = (n) => n.toLocaleString('en-US')

export class Game {
  constructor(ctx) {
    this.ctx = ctx; this.params = ctx.manifest.params
    /** The tray every run from the start begins with. */
    this.go = Math.max(1, this.params.firstTray)
    // What the player keeps until next time. start: the tray that is next, and how often it went wrong, which brings more moves.
    // A run that counts begins with these defaults, and "Continue" with what was reached. keep: tray to 1 to 3 stars.
    this.save = ctx.save({ start: { reached: this.go, tries: {} }, keep: { stars: {} } })
    this.layout = new Layout(ctx)
    this.gems = new Gems(ctx)
    this.bench = makeBench(ctx, this.gems, this.params.lampPower)
    this.tray = new Tray(ctx)
    this.pieces = new Pieces(ctx, this.gems)
    this.stage = new Stage(ctx, this.pieces, this.tray)
    this.card = new Card(ctx, this.layout)
    this.flight = new Flight(ctx, this.pieces, this.card)
    this.slip = new Slip(ctx, this.layout)
    this.hands = new Hands(ctx)
    this.round = null; this.lean = 0
    /** Only when people play together. */
    this.match = ctx.room.together ? new Match(this) : null
  }

  /** On an upright screen the lamp would hang over the card, so it stands back there. */
  arrange() {
    const { side, named } = this.layout
    this.bench.lamp.position.z = side ? 0 : -9; this.tray.name.mesh.visible = named
    // Messages lie on the near rail and prompts on the far one, not on the stones.
    this.ctx.hud.layout({ messages: side ? 0.94 : null, prompt: side ? 0.06 : 0.2 })
    // A stand for card packs goes to this.layout.stand, see TEMPLATE.md. From here it moves along when a phone is turned.
  }

  // ---- The run --------------------------------------------------------------

  start() {
    const { ctx } = this
    this.arrange()
    this.hands.bind(); this.hands.reset(true); this.slip.close(); this.slip.root.visible = false
    ctx.pointer.plane = 0.34
    // A gamepad moves the brass frame, so the free cursor of the engine stays away.
    ctx.pointer.cursor = false
    this.done = 0; this.lean = 1; this.over = false
    if (this.match) return this.match.start()
    ctx.run.lives += this.params.spareTrays
    /** The best try at every tray of this run, in points. */
    this.best = {}
    /** The most stars for every tray of this run. */
    this.ranks = {}
    this.open(Math.max(this.go, Math.min(9999, Math.floor(this.save.start.reached))))
  }
  /** Lays out tray n. What a player owns counts from here on, so something bought between trays works at once. again: it is played for a better result. */
  open(n, again = false) {
    const { coin, audio, hud, run } = this.ctx
    // Whoever is stuck on a tray gets a few moves more every time. Nobody has to buy anything to go on.
    const { mercyMoves, mercyTimes, healthPerMove } = this.params, { reached, tries } = this.save.start, mercy = n === reached ? Math.min(mercyTimes, Math.max(0, Math.floor(tries[n]) || 0)) * mercyMoves : 0
    const own = Math.ceil(coin.bonus('health') / healthPerMove)
    this.dress()
    this.n = n; this.again = again; this.hands.reset(); this.flight.clear()
    this.round = new Round(this.ctx, {
      n, stage: this.stage, tray: this.tray, paid: this.best[n], onEvent: (e, r) => this.heard(e, r),
      moves: mercy + own,
      // What a player owns, and what a rule of the creator gives for a few seconds.
      power: () => coin.effect('damage') * run.boost('damage'), pace: () => this.params.pace * coin.effect('speed') * run.boost('speed'),
    })
    this.advice = null
    if (mercy) this.say(`${mercy} moves on top this time.`)
    else if (!this.done && !again) this.boast(own)
    if (again) this.round.note = `Only points above ${num(this.best[n])} count this time.`
    this.card.show(this.facts()); hud.lives(this.ctx.run.lives)
    audio.music(n % 5 === 0 ? 'tense' : 'calm', 0.4)
  }
  /** Says at the start of a run what the things from the shop do here. */
  boast(moves) {
    const more = (key) => Math.round((this.ctx.coin.effect(key) - 1) * 100), strong = more('damage'), fast = more('speed')
    const all = [moves && `${moves} more ${moves === 1 ? 'move' : 'moves'}`, strong && `special stones ${strong}% stronger`, fast && `everything ${fast}% faster`].filter(Boolean)
    if (all.length) this.say(`Yours: ${all.join(', ')}.`)
  }
  /** Colours of the stones and the gold on the tray. */
  dress() { const { coin } = this.ctx; this.gems.dress(coin.bonus('skin')); this.tray.gild(coin.unlocked('gold')) }
  facts() { const r = this.round; return { name: r.name, moves: r.moves, lines: r.order.lines, points: r.points, stars: r.stars, note: this.advice ?? (r.used < 3 ? r.note : null), set: this.gems.set } }

  /** Everything that happens on the tray comes by here: sounds, light, and what the card says. */
  heard(e, round) {
    const { audio, fx } = this.ctx
    this.report(e)
    if (e.type === 'land') audio.play('land', { pitch: 0.92 + e.col * 0.025, vary: 0.06 })
    if (e.type === 'line') { audio.play('chime', { pitch: 2 ** ([0, 2, 4, 7, 9, 12, 14, 16][Math.min(7, e.step - 1)] / 12) }); audio.combo(e.step) }
    if (e.type === 'make') { audio.play(e.cut === 'opal' ? 'magic' : 'star', { volume: 0.7 }); this.teach(e.cut) }
    if (e.type === 'blast') audio.play(e.kind === 'star' || e.kind === 'all' ? 'burst' : e.kind === 'opal' ? 'magic' : 'ray', { vary: 0.08, pitch: e.kind === 'all' ? 0.7 : 1 })
    if (e.type === 'ice') audio.play('frost', { vary: 0.25 })
    if (e.type === 'split') audio.play('stone', { pitch: e.open ? 1 : 1.3, volume: 0.8 })
    if (e.type === 'key') audio.play('key')
    if (e.type === 'gift') audio.play('star', { pitch: 1 + e.k * 0.05, volume: 0.6 })
    if (e.type === 'mix') { this.say('No swap was left, so the stones are dealt again.'); audio.play('card') }
    if (e.type === 'nofit') this.tell('nofit', 'Nothing lines up there. That was free.')
    if (e.type === 'stuck') this.tell('stuck', e.rough ? 'A rough stone stays put. Make a line beside it.' : 'That does not move.')
    if (e.type === 'done') { audio.play('levelup'); this.say(e.moves ? `Done. Every move left pays ${num(this.params.movePoints)} points.` : 'Done with the very last move.'); fx.flashLight(new THREE.Vector3(0, 4, 0), LAMPLIGHT, 40, 0.6) }
    if (e.type === 'count') this.flight.send(e.cell, e.line, e.shape)
    if (e.type === 'still') this.calm(round, e.waves)
  }
  /** What can start a rule of the creator. Every key is in the manifest. */
  report(e) {
    const { ctx } = this
    if (e.type === 'line') ctx.moment('line-made', e.cells.length)
    if (e.type === 'make') ctx.moment({ row: 'four-alike', col: 'four-alike', star: 'star-stone', opal: 'opal-made' }[e.cut])
    if (e.type === 'pair') ctx.moment('stones-paired')
    if (e.type === 'chain') ctx.moment('chain-reaction')
    if (e.type === 'ice' && e.left === 0) ctx.moment('ice-cleared')
    if (e.type === 'split' && e.open) ctx.moment('rough-split')
    if (e.type === 'key') ctx.moment('key-delivered')
  }
  /** The tray lies still after a swap. The music knows when moves run short. */
  calm(round, waves) {
    if (waves >= CHAIN) this.say(`${waves} waves from one swap.`)
    else if (round.moves === 3 && !round.order.done(round.points)) this.say('Three moves left.')
    this.ctx.audio.intensity(round.moves <= 3 ? 0.8 : Math.min(0.7, 0.35 + waves * 0.08))
  }
  /** A line on the card for a moment. */
  say(text) { this.advice = text; this.adviceLeft = 4.5 }
  /** The same, but only the first three times. */
  tell(key, text) { this.told ??= {}; if ((this.told[key] = (this.told[key] ?? 0) + 1) <= 3) this.say(text) }
  /** What a special stone is good for, the first time one is made. */
  teach(cut) {
    this.taught ??= new Set(); const key = cut === 'col' ? 'row' : cut; if (this.taught.has(key)) return
    this.taught.add(key)
    this.say({ row: 'Use the banded stone in a line. It clears all the way along its band.', star: 'Use the star stone in a line. It clears everything around it.', opal: 'Swap the opal with any stone. It takes all of that kind.' }[key]); this.adviceLeft = 8
  }

  // ---- Between trays --------------------------------------------------------

  /** The round is over, so its points are in. */
  close() { this.best[this.n] = Math.max(this.best[this.n] ?? 0, this.round.points) }
  won() {
    const { ctx, round, n } = this, rank = round.rank, last = n === TRAYS.length && !this.again
    const before = this.best[n] ?? 0; this.close()
    if (!this.again) this.done++
    const { start, keep } = this.save
    if (n >= start.reached) { start.reached = n + 1; start.tries = {} }
    keep.stars[n] = Math.max(keep.stars[n] || 0, rank)
    // A tray that is set again for more counts only for stars it did not have in this run, so nobody plays an easy one for a rule.
    if (!this.again) { ctx.moment('tray-done', n); if (round.spare === 0) ctx.moment('last-move', n) }
    if (rank === 3 && (this.ranks[n] ?? 0) < 3) ctx.moment('three-stars', n)
    this.ranks[n] = Math.max(this.ranks[n] ?? 0, rank)
    if (last) ctx.moment('order-finished', this.done)
    ctx.audio.play('win', { volume: 0.7 })
    const more = rank < 3 ? `${num(round.stars[rank - 1] - round.points)} points more for the next star.` : 'All three stars.', gain = round.points - before
    this.slip.ask({
      title: last ? `All ${TRAYS.length} trays are set` : `Tray ${n} is set`, stars: rank,
      text: last ? 'The order is finished. The bench stays open for as long as you like.' : this.again ? `${gain > 0 ? `${num(gain)} points better than before.` : `Your best here stays ${num(before)}.`} ${more}` : more,
      buttons: [this.next(), ...(rank < 3 ? [this.repeat(rank === 1 ? 'For two stars' : 'For all three stars')] : []), ...this.shop()],
    })
  }
  next() { const n = this.n + 1; return { label: 'Next tray', small: trayAt(n).name, act: () => { this.slip.close(); this.open(n) } } }
  repeat(small) { return { label: 'Play it again', small, act: () => { this.slip.close(); this.open(this.n, true) } } }
  /** The shop is part of the engine. Here it opens over the tray and comes back to it. */
  shop() {
    const { coin, hud } = this.ctx
    return hud.hasShop ? [{ label: 'Shop', small: `Pay with ${coin.symbol}`, act: () => hud.openShop(() => this.dress()) }] : []
  }
  out() {
    const { run, audio } = this.ctx, { spareMoves } = this.params, short = this.round.order.missing()
    audio.play('lose', { volume: 0.5 })
    // A tray that was set before is only played for more. Nothing is lost there, and the run goes on.
    if (this.again) { this.close(); return this.slip.ask({ title: 'Not this time', text: `You were ${short} short. Your best here stays ${num(this.best[this.n])}.`, buttons: [this.next(), this.repeat('One more try')] }) }
    if (run.lives <= 0) return this.end()
    this.slip.ask({
      title: 'No moves left', text: `You are ${short} short. You have ${run.lives === 1 ? 'one spare tray' : `${run.lives} spare trays`}.`,
      buttons: [{ label: `${spareMoves} more moves`, small: 'Use a spare tray', act: () => { if (!run.useLife()) return; this.ctx.moment('spare-tray'); this.slip.close(); this.hands.reset(); this.round.more(spareMoves) } }, { label: 'Stop here', small: 'End the run', act: () => { this.slip.close(); this.end() } }],
    })
  }
  end() {
    if (this.over) return
    this.over = true
    const { start, keep } = this.save, trays = Math.max(TRAYS.length, ...Object.keys(keep.stars).map((n) => Number(n) || 0))
    if (this.n === start.reached) start.tries = { [this.n]: (Math.floor(start.tries[this.n]) || 0) + 1 }
    const stars = Object.values(keep.stars).reduce((a, b) => a + (Number(b) || 0), 0)
    this.ctx.run.end({ title: `Tray ${this.n}: ${this.round.order.missing()} short`, facts: { 'Trays set': this.done, Stars: `${stars} of ${trays * 3}` } })
  }

  // ---- Every update ---------------------------------------------------------

  update(dt) {
    const { round, slip } = this, asked = slip.open
    if (this.layout.refresh()) { this.card.place(); slip.build(); this.arrange(); this.match?.scores.place() }
    this.animate(dt)
    if (this.match) return this.together(dt)
    if (!round || this.over) return
    // The press that closes a slip is not a press on the tray below it.
    if (!slip.open && !asked) {
      this.hands.update(dt, round)
      const wait = this.n === 1 && round.used === 0 ? 1.4 : this.params.hintSeconds
      if (round.quiet > wait && !round.stage.hint) { round.hint() }
    } else { this.hands.set(this.hands.frame, -1); this.hands.set(this.hands.second, -1) }
    // Nobody has to watch the last fireworks to the end.
    if (round.finishing && (this.ctx.pointer.pressed || this.ctx.input.pressed('take'))) this.stage.pace = round.pace() * 3
    round.update(dt)
    if (!slip.open && round.state === 'won') { round.state = 'over'; this.ctx.time.after(0.35, () => this.won()) }
    if (!slip.open && round.state === 'out') { round.state = 'over'; this.ctx.time.after(0.5, () => this.out()) }
    if (this.advice && (this.adviceLeft -= dt) <= 0) this.advice = null
    this.card.show(this.facts())
    this.lean += (0 - this.lean) * Math.min(1, dt * 2.6); this.layout.apply(this.ctx.camera, this.lean)
  }
  /** The same with others. There is nothing to ask between two trays, and nobody waits. */
  together(dt) {
    this.match.update(dt)
    if (this.advice && (this.adviceLeft -= dt) <= 0) this.advice = null
    const facts = this.match.facts(); if (facts) this.card.show(facts)
    this.lean += (0 - this.lean) * Math.min(1, dt * 2.6); this.layout.apply(this.ctx.camera, this.lean)
  }
  /** Things that move on the title screen as well. */
  animate(dt) { this.gems.update(dt); this.stage.update(dt); this.tray.update(dt); this.flight.update(dt); this.card.update(dt); this.slip.update(dt) }
  leave() { this.slip.close(); this.hands.reset(); this.flight.clear(); this.stage.hint = null }
}
