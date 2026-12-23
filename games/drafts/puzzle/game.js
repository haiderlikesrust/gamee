import { THREE } from '@coinop/engine'
import { makeBench } from './bench.js'
import { Card } from './card.js'
import { Gems } from './gems.js'
import { Hands } from './hands.js'
import { Layout } from './layout.js'
import { Pieces } from './pieces.js'
import { Round } from './round.js'
import { Slip } from './slip.js'
import { Stage } from './stage.js'
import { Tray } from './tray.js'
import { TRAYS, trayAt } from './trays.js'

// A run: tray after tray until the moves and the spare trays are gone.

/** What a player keeps while the page is open. All of it is here, so it is easy to store somewhere. */
export const progress = { reached: 1, stars: {} }

export class Game {
  constructor(ctx) {
    this.ctx = ctx; this.params = ctx.manifest.params
    this.layout = new Layout(ctx); this.gems = new Gems(ctx); this.pieces = new Pieces(ctx, this.gems)
    this.bench = makeBench(ctx, this.gems, this.params.lampPower); this.tray = new Tray(ctx); this.stage = new Stage(ctx, this.pieces, this.tray)
    this.card = new Card(ctx, this.layout); this.slip = new Slip(ctx, this.layout); this.hands = new Hands(ctx); this.round = null; this.lean = 0; this.lead = 0
  }

  /** On an upright screen the lamp would hang over the card, so it stands back there. */
  arrange() { this.bench.lamp.position.z = this.layout.side ? 0 : -9 }

  // ---- The run --------------------------------------------------------------

  start() {
    const { ctx } = this
    this.arrange()
    this.hands.bind(); this.hands.reset(); this.slip.close(); this.slip.root.visible = false
    ctx.run.lives += this.params.spareTrays; ctx.pointer.plane = 0.34
    this.done = 0; this.best = 0; this.lean = 1; this.over = false
    // The engine makes a sound the first time it is played. The long ones are made now, too quiet to hear.
    if (!this.tuned) { this.tuned = true; ['magic', 'levelup', 'win', 'lose', 'key', 'burst'].forEach((name, i) => ctx.time.after(0.1 + i * 0.12, () => ctx.audio.play(name, { volume: 0.001 }))) }
    const go = this.params.firstTray > 1 ? this.params.firstTray : 1
    if (progress.reached <= go) return this.open(go)
    this.open(progress.reached)
    this.slip.ask({ title: `Tray ${progress.reached} is next`, text: 'You can go on where you stopped, or play the order from the start.', buttons: [{ label: 'Go on', small: trayAt(progress.reached).name, act: () => this.slip.close() }, { label: 'From the start', small: trayAt(1).name, act: () => { this.slip.close(); this.open(1) } }] })
  }
  /** Lays out tray n. What a player owns counts from here on, so something bought between trays works at once. */
  open(n) {
    const { coin, audio, hud } = this.ctx, power = coin.effect('damage')
    this.dress()
    this.n = n; this.hands.reset(); this.hints = 0
    this.round = new Round(this.ctx, {
      n, stage: this.stage, tray: this.tray, onEvent: (e, r) => this.heard(e, r),
      // Special stones that are stronger pay more, and from a fifth stronger on they break two layers at once.
      power, strike: power >= 1.2 ? 2 : 1, moves: Math.ceil(coin.bonus('health') / this.params.healthPerMove), pace: this.params.pace * coin.effect('speed'),
    })
    this.card.show(this.facts()); hud.lives(this.ctx.run.lives)
    audio.music(n % 5 === 0 ? 'tense' : 'calm', 0.4)
  }
  /** Colours of the stones and the gold on the tray. */
  dress() { const { coin } = this.ctx; this.gems.dress(coin.bonus('skin')); this.tray.gild(coin.unlocked('gold')) }
  facts() { const r = this.round; return { moves: r.moves, lines: r.order.lines, points: r.points, stars: r.stars, note: this.advice ?? (r.used < 3 ? r.note : null), set: this.gems.set } }

  /** Everything that happens on the tray comes by here: sounds, light, and what the card says. */
  heard(e, round) {
    const { audio, fx } = this.ctx
    if (e.type === 'land') audio.play('land', { pitch: 0.92 + e.col * 0.025, vary: 0.06 })
    if (e.type === 'line') { audio.play('chime', { pitch: 2 ** ([0, 2, 4, 7, 9, 12, 14, 16][Math.min(7, e.step - 1)] / 12) }); audio.combo(e.step) }
    if (e.type === 'make') { audio.play(e.cut === 'opal' ? 'magic' : 'star', { volume: 0.7 }); this.teach(e.cut) }
    if (e.type === 'blast') audio.play(e.kind === 'star' || e.kind === 'all' ? 'burst' : e.kind === 'opal' ? 'magic' : 'ray', { vary: 0.08, pitch: e.kind === 'all' ? 0.7 : 1 })
    if (e.type === 'ice') audio.play('frost', { vary: 0.25 })
    if (e.type === 'split') audio.play('stone', { pitch: e.open ? 1 : 1.3, volume: 0.8 })
    if (e.type === 'key') audio.play('key')
    if (e.type === 'gift') audio.play('star', { pitch: 1 + e.k * 0.05, volume: 0.6 })
    if (e.type === 'mix') { this.say('No swap was left, so the stones are dealt again.'); audio.play('card') }
    if (e.type === 'done') { audio.play('levelup'); this.say('The order is filled.'); fx.flashLight(new THREE.Vector3(0, 4, 0), '#ffe2ad', 40, 0.6) }
    if (e.type === 'still' && e.waves >= 4) this.say(`${e.waves} waves from one swap.`)
  }
  /** A line on the card for a moment. */
  say(text) { this.advice = text; this.adviceLeft = 4.5 }
  teach(cut) {
    this.taught ??= new Set(); const key = cut === 'col' ? 'row' : cut; if (this.taught.has(key)) return
    this.taught.add(key)
    this.say({ row: 'A cat\'s eye clears the way its band lies.', star: 'A star stone clears everything around it.', opal: 'Swap the opal with a stone to take all like it.' }[key]); this.adviceLeft = 8
  }

  // ---- Between trays --------------------------------------------------------

  won() {
    const { ctx, round, n } = this, rank = round.rank, last = n === TRAYS.length
    this.done++; this.best = Math.max(this.best, n); progress.reached = Math.max(progress.reached, n + 1); progress.stars[n] = Math.max(progress.stars[n] ?? 0, rank)
    const next = trayAt(n + 1), go = () => { this.slip.close(); this.advice = null; this.open(n + 1) }
    ctx.audio.play('win', { volume: 0.7 })
    this.slip.ask({
      title: last ? 'All thirty trays are set' : `Tray ${n} is set`, stars: rank,
      text: last ? 'The order is finished. The bench stays open for as long as you like.' : rank < 3 ? `${(round.stars[rank - 1] - round.points).toLocaleString('en-US')} points more for the next star.` : 'Three stars. It does not get better than this.',
      buttons: [{ label: 'Next tray', small: next.name, act: go }, ...this.shop()],
    })
  }
  /** The shop is part of the engine. Here it opens over the tray and comes back to it. */
  shop() {
    const { coin, hud, input } = this.ctx
    if (!coin.items.length) return []
    return [{ label: 'Shop', small: `Pay with ${coin.symbol}`, act: () => {
      const show = hud.show
      hud.pauseTap?.(); show.call(hud, 'shop')
      hud.show = (s) => { delete hud.show; show.call(hud, s); if (s === 'pause') input.onPause?.(); this.dress(); hud.lives(this.ctx.run.lives) }
    } }]
  }
  out() {
    const { run, hud, audio } = this.ctx, { spareMoves } = this.params, left = this.round.order.lines.filter((l) => l.have < l.need).length
    audio.play('lose', { volume: 0.5 })
    if (run.lives <= 0) return this.end()
    this.slip.ask({
      title: 'No moves left', text: `${left > 1 ? `${left} things are` : 'One thing is'} still open on the card. You have ${run.lives === 1 ? 'one spare tray' : `${run.lives} spare trays`}.`,
      buttons: [{ label: `${spareMoves} more moves`, small: 'Use a spare tray', act: () => { run.useLife(); hud.lives(run.lives); this.slip.close(); this.round.more(spareMoves) } }, { label: 'Stop here', small: 'End the run', act: () => { this.slip.close(); this.end() } }],
    })
  }
  end() {
    if (this.over) return
    this.over = true
    const stars = Object.values(progress.stars).reduce((a, b) => a + b, 0)
    this.ctx.run.end({ title: this.done ? `You set ${this.done} ${this.done === 1 ? 'tray' : 'trays'}` : 'The order stays open', facts: { 'Last tray': this.n, Stars: stars } })
  }

  // ---- Every update ---------------------------------------------------------

  update(dt) {
    const { round, slip } = this, asked = slip.open
    if (this.layout.refresh()) { this.card.place(); slip.build(); this.arrange() }
    this.animate(dt)
    if (!round || this.over) return
    // The press that closes a slip is not a press on the tray below it.
    if (!slip.open && !asked) {
      this.hands.update(dt, round)
      const wait = this.n === 1 && round.used === 0 ? 1.4 : this.params.hintSeconds
      if (round.quiet > wait && !round.stage.hint) { round.hint(); this.hints++ }
    } else this.hands.set(this.hands.frame, -1)
    // Nobody has to watch the last fireworks to the end.
    if (round.finishing && (this.ctx.pointer.pressed || this.ctx.input.pressed('take'))) this.stage.pace = round.pace * 3
    round.update(dt)
    if (!slip.open && round.state === 'won') { round.state = 'over'; this.ctx.time.after(0.35, () => this.won()) }
    if (!slip.open && round.state === 'out') { round.state = 'over'; this.ctx.time.after(0.5, () => this.out()) }
    if (this.advice && (this.adviceLeft -= dt) <= 0) this.advice = null
    this.card.show(this.facts())
    this.lean += (0 - this.lean) * Math.min(1, dt * 2.6); this.layout.apply(this.ctx.camera, this.lean)
  }
  /** Things that move on the title screen as well. */
  animate(dt) { this.gems.update(dt); this.stage.update(dt); this.tray.update(dt); this.card.update(dt); this.slip.update(dt) }
  leave() { this.slip.close(); this.hands.reset(); this.stage.hint = null }
}
