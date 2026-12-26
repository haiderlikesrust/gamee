import { THREE } from '@ploot/engine'
import { Board, deal, Dice, pack, unpack } from './board.js'
import { Round } from './round.js'
import { Scores } from './scores.js'

// Up to eight at the same trays, each on his own board, until the time is up. A filled order pays and the next tray comes
// at once, so nobody runs out of moves. What the others do is seen on the paper with the scores and as a wave of light
// from there. It never stops a hand.
//
// A swap travels as [number, cells, second]. board.js plays it again on every screen, so all count the same points for
// everybody, and the match believes those.

/** So many sit at the table at least. Computers fill the places. */
const TABLE = 4
/** Seconds without an answer until something is said again: the connection was gone for a moment. After LOST seconds the tray waits for it. */
const AGAIN = 3, LOST = 5
/** Somebody who comes back within this many seconds goes on where he was. Later his place is free for others. */
const BACK = 62
/** A computer goes on for somebody who has been gone this long. */
const WAIT = 10
/** Not all computers are equally good, so there is one to beat and one to chase: how long they think, and how often they see the best swap. */
const KINDS = [{ slow: 1, sees: 0.5 }, { slow: 1.35, sees: 0.35 }, { slow: 1.8, sees: 0.2 }]
/** Points of one swap that all others see and hear, and the least time between two such waves of light. */
const BIG = 2400, QUIET = 0.7
const AT = new THREE.Vector3()
const num = (n) => n.toLocaleString('en-US')
const ORDINAL = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th']
/** A name as a number, because text cannot travel. */
const sign = (name) => { let h = 7; for (const c of name) h = Math.imul(h ^ c.codePointAt(0), 0x01000193); return h & 0x3fffffff }

/** One tray of a match: every swap is told to the others, and there is no end but a filled order. */
class Race extends Round {
  constructor(ctx, o) {
    super(ctx, { ...o, name: `${o.n + 1}   ${o.line.name}`, power: () => 1, pace: () => ctx.manifest.params.pace })
    this.moves = Infinity; this.points = o.points
  }
  swap(a, b) { const { used } = this, ok = super.swap(a, b); if (this.used > used) this.told(a, b); return ok }
  finish() { this.state = 'over'; this.wish = null; this.pay(this.params.orderPoints); this.onEvent({ type: 'filled' }, this) }
}

export class Match {
  constructor(game) { this.game = game; this.ctx = game.ctx; this.scores = new Scores(game.ctx, game.layout) }

  start() {
    const { ctx, game } = this, { room } = ctx
    this.seed = ctx.rng.int(1, 2 ** 30); this.luck = new Dice(this.seed ^ 0x5bd1); this.boards = []; this.minds = []
    /** Swaps that are on their way, oldest first. */
    this.sent = []
    /** Points that were only made here, while the connection was gone. The others have never seen them. */
    this.lone = 0
    this.live = this.seated = false; this.satAt = -9; this.next = null; this.wave = -9; this.place = 1; this.wasPlace = null; this.leads = null
    game.round = null; game.n = 1
    room.fill(TABLE)
    room.count((seat) => this.boards[seat.n]?.points ?? 0, { shown: true })
    room.on('sit', (id, from) => this.sits(from, id))
    room.on('cut', (what, from) => this.cut(from, what))
    room.on('left', (_, from) => { this.of(from).left = room.at })
    room.on('joined', (_, from) => { if (from.me) this.seated = false })
    this.scores.clear(); this.scores.place()
  }
  /** The board of a seat. A place that nobody had yet gets a new one. */
  of(seat) { return (this.boards[seat.n] ??= new Board(this.seed, this.ctx.manifest.params)) }
  get mine() { return this.of(this.ctx.room.me) }

  // ---- What all screens hear in the same order -------------------------------

  /** Somebody sits down. Whoever is new begins with nothing, also at the place of a computer. Whoever was gone for a moment goes on. */
  sits(from, id) {
    const b = this.of(from), now = this.ctx.room.at, same = b.who === id && (b.left === null || now - b.left < BACK) && (!this.live || id === sign(from.name))
    if (b.k && !same) this.boards[from.n] = new Board(this.seed, this.ctx.manifest.params)
    const own = this.of(from); own.who = id; own.left = null
    if (!from.me) return
    this.seated = true
    if (own !== b || !this.game.round) this.adopt()
  }
  cut(from, what) {
    if (!Array.isArray(what)) return
    const [k, m, t] = what, b = this.of(from), now = this.ctx.room.at
    if (![k, m, t].every((x) => Number.isInteger(x) && x >= 0) || m > 255 || k !== (b.k & 255)) return
    // Nobody can have swapped at a time that has not come yet.
    const [x, y] = unpack(m), done = t / 10 > now + 2 ? null : b.play(x, y, t / 10)
    const mind = (this.minds[from.n] ??= { next: 0, k: -1, asked: 0 }); mind.next = b.last + 0.5 + (done?.waves ?? 0) * 0.62 + (done?.filled ? 1.6 : 0) + this.rests(from)
    if (from.me) {
      // My own swap is confirmed. Something else in my name was a computer that sat here while I was gone, so its tray is the right one.
      const p = this.sent[0], mineToo = p && p.k === k && p.m === m
      if (done && mineToo) this.sent.shift(); else if (done || mineToo) this.adopt()
      return
    }
    if (done && this.live) this.felt(from, done)
  }

  // ---- The own tray ------------------------------------------------------------

  /** Lays out the tray as all others know it. */
  adopt() {
    const { ctx, game } = this, b = this.mine
    this.sent.length = 0; this.lay(b.copy())
    const lack = b.points - ctx.run.score; if (lack > 0) ctx.run.add(lack)
    this.lone = Math.max(0, -lack)
  }
  lay(tray) {
    const { game, ctx } = this
    game.dress(); game.hands.reset(); game.flight.clear(); this.next = null
    game.n = tray.n + 1
    game.round = new Race(ctx, { ...tray, paid: 0, stage: game.stage, tray: game.tray, onEvent: (e, r) => this.heard(e, r), told: (a, b) => this.tell(a, b) })
    game.advice = null
    ctx.audio.music(tray.n % 4 === 3 ? 'tense' : 'calm', 0.4)
  }
  tell(a, b) {
    const { ctx } = this, k = (this.mine.k + this.sent.length) & 255
    this.sent.push({ k, m: pack(a, b), t: Math.round(ctx.time.now * 10), first: ctx.time.now, at: ctx.time.now }); this.say(this.sent.at(-1))
  }
  say({ k, m, t }) { this.ctx.room.send('cut', [k, m, t]) }
  heard(e, round) {
    const { ctx, game } = this
    game.heard(e, round)
    if (e.type !== 'filled') return
    const { orderPoints } = ctx.manifest.params
    ctx.audio.play('stamp', { volume: 0.8 }); ctx.audio.play('levelup', { volume: 0.5 })
    ctx.fx.number(AT.set(0, 1, 0), orderPoints, { big: true, color: '#ffe0a0' })
    ctx.moment('tray-done', round.n + 1); game.done++
    game.say(`Order filled. ${num(orderPoints)} points, and here is the next tray.`)
    this.next = { at: ctx.time.now + 0.95, tray: { ...deal(this.seed, round.n + 1, ctx.manifest.params), n: round.n + 1, points: 0 } }
  }

  // ---- The others --------------------------------------------------------------

  kind(seat) { return KINDS[(this.seed + seat.n) % KINDS.length] }
  rests(seat) { return ((1 + this.luck.next() * 1.7) * this.kind(seat).slow) / this.ctx.manifest.params.rivalPace }
  /** The host makes the swaps of the computers. A new host goes on where the last one was. */
  think() {
    const { room, time: { now } } = this.ctx
    for (const s of room.seats) {
      if (!s.bot || !room.mine(s)) continue
      const b = this.of(s), w = (this.minds[s.n] ??= { next: now + 1.5 + this.luck.next() * 2, k: -1, asked: 0 })
      if ((b.left !== null && now - b.left < WAIT) || now < Math.max(w.next, b.free) || (w.k === b.k && now < w.asked + AGAIN)) continue
      w.k = b.k; w.asked = now
      room.send('cut', [b.k & 255, pack(...this.choose(b, this.kind(s).sees)), Math.round(now * 10)], { as: s })
    }
  }
  /** What a person would see: often the best swap, sometimes only a good one. */
  choose({ grid, order }, sees) {
    const all = grid.moves().map((m) => ({ m, w: order.worth(grid, m) })).sort((a, b) => b.w - a.w)
    return (this.luck.next() < sees ? all[0] : this.luck.pick(all.slice(0, Math.ceil(all.length / 2)))).m
  }
  /** Something of somebody else. A big thing sends a wave of light over the bench, from his line on the paper, and is heard softly. */
  felt(from, { points, waves, opal, filled }) {
    const { ctx, game } = this, { now } = ctx.time
    this.scores.gain(from.n, points)
    if (!(points >= BIG || waves >= 4 || opal || filled) || now - this.wave < QUIET) return
    this.wave = now
    const at = this.scores.spot(from.n)
    game.stage.ripples.add(at, { color: from.color, radius: filled ? 7 : 4.6, life: 0.9, power: filled ? 1.5 : 1.1 })
    ctx.audio.play(filled ? 'stamp' : 'chime', { volume: 0.32, pitch: filled ? 1.25 : 0.62 })
  }

  // ---- Every update ------------------------------------------------------------

  update(dt) {
    const { ctx, game } = this, { room, time: { now } } = ctx
    // Whatever happened before somebody came late has been played by now.
    if (!this.live) { this.live = true; if (!this.mine.k) this.adopt() }
    if (!this.seated && now - this.satAt > AGAIN) { this.satAt = now; room.send('sit', sign(room.me.name)) }
    if (this.sent.length && now - this.sent[0].at > AGAIN) for (const s of this.sent) { s.at = now; this.say(s) }
    if (room.host) this.think()
    if (this.next && now >= this.next.at) this.lay(this.next.tray)
    const { round } = game
    this.lost = this.sent.length > 0 && now - this.sent[0].first > LOST
    if (round) {
      if (this.lost) { game.hands.reset(); round.wish = null; round.quiet = 0 } else game.hands.update(dt, round)
      if (round.quiet > ctx.manifest.params.hintSeconds && !round.stage.hint) round.hint()
      round.update(dt)
    }
    this.stand(); this.scores.update(dt)
  }
  /** Who is where. With sides the points of a side count together. */
  stand(last = false) {
    const { room, run, audio } = this.ctx, seats = room.seats.filter((s) => s.bot || s.me || this.person(s)), sum = new Map()
    // What the own stones pay shows at once, and not when the others have confirmed it.
    const points = (s) => (s.me && this.live && !last ? Math.max(run.score - this.lone, 0) : s.score)
    for (const s of seats) sum.set(s.side, (sum.get(s.side) ?? 0) + points(s))
    const sided = sum.size < seats.length, own = sum.get(room.me.side) ?? 0
    this.place = 1 + [...sum.values()].filter((n) => n > own).length; this.places = sum.size
    this.scores.show(seats.map((s) => ({ n: s.n, name: s.me ? 'You' : s.name, color: s.color, me: s.me, side: s.side, points: points(s), sum: sum.get(s.side), filled: this.boards[s.n]?.n ?? 0 })), sided)
    if (last) return
    const leads = this.places > 1 && this.place === 1 && own > 0
    if (this.leads === false && leads) { this.game.say(sided ? 'Your side is in front.' : 'You are in front.'); audio.play('star', { volume: 0.5 }) }
    // Not true any more, so it does not stay there.
    if (this.leads && !leads && this.game.advice?.endsWith('in front.')) this.game.advice = null
    if (own > 0) this.leads = leads
  }
  /** Somebody sits there. A place that was left and has no computer is empty. */
  person(s) { return !s.bot && this.boards[s.n]?.left == null }
  facts() {
    const { game } = this, r = game.round
    if (!r) return null
    return { name: r.name, place: ORDINAL[this.place - 1], of: this.places, bonus: r.params.orderPoints, moves: 0, lines: r.order.lines, points: r.points, stars: [], note: this.lost ? 'No connection. Your tray waits for it.' : game.advice ?? (r.n === 0 && r.used < 2 ? 'Everybody has this tray. Most points win.' : r.used < 2 ? r.note : null), set: game.gems.set }
  }
  /** After the end, behind the table of the places: the papers say the same as it does. */
  rest(dt) { if (!this.game.round) return; this.scores.kept = -9; this.stand(true); this.scores.settle(); this.scores.update(dt); this.game.card.show(this.facts()) }
  end() { return { 'Orders filled': this.mine.n } }
}
