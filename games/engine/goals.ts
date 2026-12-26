import * as THREE from 'three'
import type { SharedBall } from './ball'
import { TICK } from './ball-line'
import type { Room, SeatX } from './room'

// Goals, kick-offs, halves and overtime of a match with a shared ball.
//
// A goal is believed like "beaten" is: whoever TAKES it says so. A person of the side that has to defend that goal, whose own
// screen has seen the ball go over the line. So nobody can give himself a goal. When only computers stand on that side, the
// host says it. All screens hear the goals in one order with the clock of the program on them, and everything else follows
// from those times: kick-off, half-time, the end of the time. So nobody has to tell anybody what the clock says.
//
// WHAT IS SAID DECIDES, never what one screen has seen of the ball: a screen that kept its own opinion about one goal would be
// in another match from then on. Its opinion goes into what it says about the end (worth), and into one word more: "it was not
// in". Somebody who gives goals away with a changed browser has everybody else against him, his friends and his rivals, and
// then the goal is taken back.

/** Where it counts. */
export interface GoalPlace { /** The side that defends it. */ side: number; /** The whole ball is over the line. */ in(p: THREE.Vector3): boolean }
export interface ScoreOptions {
  /** Of the whole match, without the breaks. Default 5. With others the format of the creator decides. 0: only `to` ends it. */ minutes?: number
  /** Whoever has so many first has won. 0: only the time ends it. */ to?: number
  halves?: boolean
  /** A draw goes on until somebody scores. Default true. */ extra?: boolean
  /** Seconds before each kick-off in which nobody moves. Default 3. */ count?: number
  /** Seconds after a goal to be happy. Default 3. */ cheer?: number
  /** At a kick-off. All screens at the same time. Put your own things and, as host, those of the computers in their places. at: the match clock when it begins. */
  onKickoff?(k: { at: number; part: Part; first: boolean }): void
  onGoal?(g: Goal): void
  /** It went over the line on this screen. Whether it counts is not said yet. */ onNet?(side: number): void
  /** The time of a part is up. */ onWhistle?(part: Part): void
  /** Alone: what comes next is the game's decision. With others the room ends the match. winner: null for a draw. */
  onOver?(o: { winner: number | null }): void
}
export type Part = 'whole' | 'first' | 'second' | 'extra'
export type Phase = 'none' | 'count' | 'play' | 'goal' | 'break' | 'over'
export interface Goal { /** The side that has one more now. */ side: number; /** Who has hit it last of that side. null: the others did it themselves. */ by: SeatX | null; /** And the friend who hit it before him. */ assist: SeatX | null; at: THREE.Vector3; speed: number; /** Of the match, from 1. */ n: number }
/** What is said about it. play: which kick-off it belongs to. */
export interface GoalTold { play: number; side: number; k: number; is: number; by: number; assist: number; at: THREE.Vector3; speed: number; came: number }
/** again: it is in, but whoever should say so cannot, or does not. goal: we have taken it. no: it was nowhere near. */
export const SAYS = { again: 0, goal: 1, no: 2 } as const

/** It has been over the line for so many steps before it is said, so that a save that is on its way still counts. And not longer than this. */
const SURE = 8, LONGEST = 40
/** Seconds after the time is up in which the word of a goal from before it can still arrive. */
const GRACE = 0.9
/** So long somebody of the side that has taken it can still say it, when one of them could not. */
const ASKED = 1
/** Metres from the goal at which a screen is sure that it was not one. A hard shot that it has not heard of yet flies this far. */
const NOWHERE = 34
const BREAK = 4

export class Score {
  /** Goals of each side. */
  readonly goals = new Map<number, number>()
  /** Goals this screen has seen and nobody of the other side wanted to have taken. */
  readonly refused = new Map<number, number>()
  /** Goals that were none, as this screen has seen it. */
  readonly doubted = new Map<number, number>()
  readonly list: Goal[] = []
  part: Part = 'whole'
  /** Goes up with every kick-off, so a goal counts once. */
  play = 0
  /** When the ball is free again, and since when it was in play in this part. */
  kick = 0
  private o: Required<Pick<ScoreOptions, 'minutes' | 'to' | 'halves' | 'extra' | 'count' | 'cheer'>> & ScoreOptions = { minutes: 5, to: 0, halves: false, extra: true, count: 3, cheer: 3 }
  private used = 0; private state: 'none' | 'play' | 'goal' | 'break' | 'over' = 'none'; private until = 0; private whistled = false; private asked = -1; private said = -1; private netted = -1; private since = 0; private missed = -1
  /** Somebody has asked for the kick-off without a goal. It comes when nobody says another thing until then. */
  private open: { k: number; until: number; side: number } | null = null
  /** The kick-off in which a side has said "it is not in" once. A second time does not count, or the ball could lie in a goal for ever. */
  private denied = -1
  /** Who has taken the last goal, and who says that it was none. */
  private yes = new Set<number>(); private no = new Set<number>()
  winner: number | null | undefined = undefined

  constructor(private readonly room: Room, private readonly ball: SharedBall, readonly places: readonly GoalPlace[]) {}
  get sides(): number[] { return [...new Set(this.places.map((p) => p.side))].sort((a, b) => a - b) }
  of(side: number) { return this.goals.get(side) ?? 0 }
  /** Seconds one part lasts. */
  private get length() { return this.part === 'extra' || !this.o.minutes ? Infinity : (this.o.minutes * 60) / (this.o.halves ? 2 : 1) }
  private get now() { return this.room.ctx.time.now }
  private get end() { return this.kick + this.length - this.used }
  get phase(): Phase { return this.state === 'play' ? this.now < this.kick ? 'count' : this.now >= this.end ? 'break' : 'play' : this.state }
  /** Seconds until the kick-off. */
  get starts() { return this.state === 'play' ? Math.max(0, this.kick - this.now) : 0 }
  /** What the clock of the match shows: seconds left, or seconds played where there is no end. */
  get clock(): number { const t = this.used + Math.max(0, this.state === 'play' ? this.now - this.kick : 0); return this.length === Infinity ? t : Math.max(0, this.length - t) }
  get counts() { return this.length !== Infinity }

  begin(o: ScoreOptions) {
    const { format } = this.room, g = format?.goal
    this.o = { ...this.o, ...o, ...(this.room.together && this.room.settingMinutes ? { minutes: this.room.settingMinutes } : {}), ...(format && { to: g?.is === 'first' ? g.to : 0, halves: !!format.time.halves, extra: format.time.extra !== false }) }
    for (const s of this.room.seats) s.goals = 0
    this.goals.clear(); this.refused.clear(); this.doubted.clear(); this.list.length = 0; this.winner = undefined; this.play = 0; this.denied = this.said = this.asked = this.netted = this.missed = -1; this.saw = null
    this.part = this.o.halves ? 'first' : 'whole'; this.used = 0; this.whistled = false
    this.kickoff(this.now, true)
  }
  private kickoff(from: number, first = false) {
    this.play++; this.cross = null; this.open = null; this.state = 'play'; this.kick = from + this.o.count; this.whistled = false
    const k = Math.ceil(this.kick / TICK - 0.01)
    this.ball.line.hold(Math.floor(from / TICK + 0.01), k, this.ball.home)
    this.ball.still()
    this.o.onKickoff?.({ at: this.kick, part: this.part, first })
  }
  /** Everything the clock alone decides, until this moment. */
  until_(t: number) {
    for (let i = 0; i < 8; i++) {
      if ((this.state === 'goal' || this.state === 'break') && t >= this.until) { if (this.state === 'goal') this.takeBack(); if (this.winner !== undefined) this.over(this.winner); else this.kickoff(this.until) }
      else if (this.open && t >= this.open.until) { if (this.saw?.play === this.play) this.misses(this.saw.side); this.used += Math.max(0, this.open.k * TICK - this.kick); this.kickoff(this.open.until) }
      else if (this.state === 'play' && t >= this.end && !this.whistled) { this.whistled = true; this.o.onWhistle?.(this.part) }
      else if (this.state === 'play' && t >= this.end + GRACE) this.ends()
      else return
    }
  }
  /** The time of a part is up, and every goal of it has been heard. */
  private ends() {
    const at = this.end + GRACE, best = this.best(), draw = best === null
    if (this.part === 'first') this.part = 'second'
    else if (draw && this.o.extra) this.part = 'extra'
    else { this.over(best); return }
    this.used = 0
    this.state = 'break'; this.winner = undefined; this.until = at + BREAK - this.o.count
    this.ball.line.hold(Math.floor(at / TICK), Math.ceil((this.until + this.o.count) / TICK) + 2, this.ball.home)
  }
  private best(): number | null { const l = this.sides.map((s) => this.of(s)), most = Math.max(...l); return l.filter((n) => n === most).length === 1 ? this.sides[l.indexOf(most)]! : null }
  private over(winner: number | null) {
    if (this.state === 'over') return
    this.state = 'over'; this.winner = winner
    this.ball.line.hold(this.ball.line.now, this.ball.line.now + 1e7, this.ball.home)
    if (this.room.together) { if (!this.room.quiet) this.room.finishes() } else this.o.onOver?.({ winner })
  }

  /** Alone: the next kick-off comes now, whoever has seen enough of his goal does not have to wait. With others all wait together. */
  goOn() { if (this.room.solo && this.state === 'goal') this.until = Math.min(this.until, this.now) }

  /** Once an update, after the ball has moved. */
  step() {
    if (this.state === 'none' || this.state === 'over') return
    this.until_(this.now)
    if (this.state !== 'play' || this.now < this.kick) return
    this.waits()
    const { line } = this.ball, { room } = this, over = this.crossed()
    if (!over) { this.since = 0; return }
    const { place, k } = over
    if (this.netted !== this.play) { this.netted = this.play; if (!room.quiet) this.o.onNet?.(place.side) }
    const age = line.now - k
    if (age < SURE || (line.unsure && age < LONGEST)) return
    // A way that begins in the goal is none: this screen has just come in, or the ball was put there.
    const clean = line.has(k - 1) && k > line.gap + 5 && this.ball.doubt < k
    if (this.said !== this.play || this.now - this.since > 1.5) { const who = this.taker(place.side); if (who) { this.said = this.play; this.since = this.now; this.tell(who, place.side, k, clean ? SAYS.goal : SAYS.again) } }
    if (clean && age >= SURE + 6 && this.saw?.play !== this.play) this.saw = { play: this.play, side: place.side, k }
  }
  private cross: { place: GoalPlace; k: number } | null = null
  private looked = -1
  /**
   * Where the ball went over the line, as this screen knows it now. A ball that jumps out of the goal again has been in it. And
   * when somebody's save arrives, the way of the ball is another one, and it has never been there.
   */
  private crossed() {
    const { line } = this.ball, over = (p: GoalPlace, k: number) => line.has(k) && p.in(line.was(k, A)) && !(line.has(k - 1) && p.in(line.was(k - 1, A)))
    if (this.cross && !over(this.cross.place, this.cross.k)) this.cross = null
    const from = Math.max(this.looked === line.again ? line.now : line.now - 60, Math.ceil(this.kick / TICK), 0)
    this.looked = line.again
    if (this.cross) return this.cross
    for (let k = from; k <= line.now; k++) for (const place of this.places) if (line.has(k) && place.in(line.was(k, A))) {
      let f = k
      while (f > line.now - 200 && line.has(f - 1) && place.in(line.was(f - 1, A))) f--
      return f * TICK > this.end ? null : (this.cross = { place, k: f })
    }
    return null
  }
  /** A goal this screen has seen. */
  private saw: { play: number; side: number; k: number } | null = null
  /** Nobody of that side wants to have taken it. This screen remembers that, and after a while the play begins again without it. */
  private waits() {
    const { saw, room } = this
    if (!saw || saw.play !== this.play || room.solo) return
    const age = this.ball.line.now - saw.k
    if (age > 150) this.misses(saw.side)
    // Still in there: once more a while later.
    const n = this.play * 100 + Math.floor((age - 210) / 240)
    if (age > 210 && this.asked < n && room.acts) { this.asked = n; this.tell(room.me, saw.side, saw.k, SAYS.again) }
  }
  /** Who of that side says it here: the player himself, or a computer of the host when no person is on it. */
  private taker(side: number): SeatX | null {
    const { room } = this, all = room.seats.filter((s) => s.side === side && !s.gone)
    if (all.some((s) => s.there)) return room.solo || (room.me.side === side && room.acts) ? room.me : null
    return room.host ? all[0] ?? null : null
  }
  private tell(who: SeatX, side: number, k: number, is: number) {
    const { ball } = this, mates = ball.touchedBy(k, 6), by = mates.find((s) => s.side !== side) ?? null, before = by ? mates.slice(mates.indexOf(by) + 1).find((s) => s !== by) : null
    const g = { play: this.play, side, k, is, by: by?.n ?? 255, assist: before && by && before.side === by.side ? before.n : 255, at: ball.line.was(k, new THREE.Vector3()), speed: Math.min(200, Math.hypot(...ball.line.state(k).slice(3, 6) as [number, number, number])) }
    if (this.room.solo) this.told(who, { ...g, came: this.now }); else this.room.tellGoal(who, ball.id, g)
  }
  /** I have seen a goal, and the others do not admit it. */
  private misses(side: number) { if (this.missed === this.play || side === this.room.me.side) return; this.missed = this.play; this.count(this.refused, side, 1) }
  /** For everybody who does not defend this goal. */
  private count(what: Map<number, number>, side: number, n: number) { for (const s of this.sides) if (s !== side) what.set(s, (what.get(s) ?? 0) + n) }
  /** More people say that the last goal was none than have taken it, friends of whoever has said it and rivals. Then it was a gift. */
  private takeBack() {
    const g = this.list.at(-1), { room } = this, there = [...this.no].flatMap((n) => { const s = room.seatAt(n); return s ? [s.side === this.took] : [] })
    if (!g || there.length <= this.yes.size || !there.includes(true) || !there.includes(false)) return
    this.list.pop(); this.goals.set(g.side, this.of(g.side) - 1); if (g.by) g.by.goals--
    if (this.doubts) this.count(this.doubted, this.took, -1)
    this.winner = undefined
  }
  /** The side that has taken the last goal, and whether this screen has seen that it was none. */
  private took = 0; private doubts = false

  /** The word of a goal, on every screen in the same order. */
  told(from: SeatX, g: GoalTold) {
    const { room } = this, { line } = this.ball
    this.until_(g.came)
    if (g.play !== this.play) return
    if (this.state === 'goal' && g.side === this.took) { if (g.is === SAYS.no) this.no.add(from.n); else if (g.is === SAYS.goal && from.side === g.side) this.yes.add(from.n); return }
    if (this.state !== 'play') return
    const place = this.places.find((p) => p.side === g.side), sees = !room.quiet && !room.solo && line.has(g.k) && g.k > line.gap + 5
    if (!place || g.k * TICK > this.end + 0.02 || g.k * TICK < this.kick) return
    // One side wants a new kick-off, and the other one has the ball somewhere else: the play goes on.
    if (g.is === SAYS.no) { if (this.open && from.side !== this.open.side && this.denied !== this.play) { this.open = null; this.denied = this.play } return }
    if (g.is === SAYS.again) {
      // Somebody whose picture was cut says that he cannot say. A friend of his may have seen it. Or nobody says anything, then the other side asks.
      this.open ??= { k: g.k, until: g.came + ASKED, side: from.side }
      if (room.me.side !== from.side && sees && room.acts && !this.crossed()) this.tell(room.me, g.side, g.k, SAYS.no)
      return
    }
    // Only whoever has taken it, and a computer only where no person could.
    if (from.side !== g.side || (!from.there && room.seats.some((s) => s.side === g.side && s.there))) return
    this.took = g.side; this.yes = new Set([from.n]); this.no = new Set()
    this.doubts = sees && line.was(g.k, A).distanceTo(g.at) > NOWHERE
    if (this.doubts) { this.count(this.doubted, g.side, 1); if (room.acts) this.tell(room.me, g.side, g.k, SAYS.no) }
    // Late, but he has said it.
    if (this.missed === this.play) { this.missed = -1; this.count(this.refused, g.side, -1) }
    const by = room.seatAt(g.by), assist = room.seatAt(g.assist), others = this.sides.filter((s) => s !== g.side), side = by && by.side !== g.side ? by.side : others[0]!
    this.goals.set(side, this.of(side) + 1); this.used += Math.max(0, g.k * TICK - this.kick)
    const goal: Goal = { side, by: by && by.side === side && !this.doubts ? by : null, assist: assist && assist !== by && assist.side === side ? assist : null, at: g.at, speed: g.speed, n: this.list.length + 1 }
    this.list.push(goal)
    if (goal.by) goal.by.goals++
    this.state = 'goal'; this.until = g.came + this.o.cheer
    if (this.part === 'extra' || (this.o.to > 0 && this.of(side) >= this.o.to)) this.winner = side
    line.hold(Math.max(g.k + 1, Math.floor(g.came / TICK)), Math.ceil((this.until + this.o.count) / TICK) + 2, this.ball.home)
    this.o.onGoal?.(goal)
  }
  /** What this screen says about the end: goals the other side did not want to have taken count here, and gifts do not. */
  worth(side: number) { return this.of(side) + (this.refused.get(side) ?? 0) - (this.doubted.get(side) ?? 0) }
}
const A = new THREE.Vector3()
