import * as THREE from 'three'
import { shuffled } from '../../rooms/deal'
import type { Played } from '../../src/lib/bridge'
import { colorOf, minutesOf, type GoMore, type MatchFormat, type Role } from '../../src/lib/match'
import { cameIn } from '../../src/lib/places'
import { computerName, DOUBT, lastLength, lastOf, LIMITS, lateInto, meter, readDown, ROOM_EVENTS, ROOM_FRAME_SAYS, ROOM_MOST, readCard, sideOf, TIMES, TO_ALL, TO_HOST, WIRE_WORD, writeUp, zoneAt, type Down, type Json, type OverWhy, type Person, type Ring, type RoomApi, type RoomFromGame, type RoomInfo, type RoomKind, type RoomProof, type RoomSetup, type RoomToGame, type RoomWay, type Seat, type SendOptions, type StepGame, type Zone } from '../../src/lib/rooms'
import { SharedBall, type SharedBallOptions } from './ball'
import type { GoalTold } from './goals'
import { Character, humanoid } from './character'
import { angleDelta, clamp, dampAngle, toVec, type PointLike } from './math'
import { Late, Remote } from './mate'
import { Mob, Nav, type HitInfo, type Pickup } from './mobs'
import { ThirdPerson, Vehicle, type HurtOptions, type Player } from './players'
import { RoomUi } from './room-ui'
import { Steps } from './steps'
import { tableOf, titleOf, type Table, type Was, type What } from './table'
import type { Ctx, Run } from './types'
import { Reader, sameAs, Writer, type Things } from './wire'

// Playing together. Everybody owns himself, the host's browser runs enemies and computer players, the program between the
// browsers gives everything that happens one order. What comes in was sent by another player's browser: it is checked
// before it counts, and what is not right is left out. Alone it is a room with one seat, and nothing here reaches a wire.

export type { Seat, Zone } from '../../src/lib/rooms'
type Thing = Player | Vehicle
type Fn = (data: any, from: Seat<Player>, card: string | null, place: number | null) => void

/** What boot.ts does for the room. */
export interface Boot {
  /** Clears the last match and runs startRun. False when the game threw. */
  start(): boolean
  /** The match is over on this screen. */
  over(title: string, facts: [string, string][]): void
  /** Nothing runs any more: the picture behind the menu again. */
  home(): void
  /** Runs what time.after and time.every have waiting until then. Only for somebody who comes late. */
  due(at: number): void
  /** Its manifest says that goals decide a match. Then there are two sides from the first line of startRun on. */
  goals: boolean
  report(e: unknown, phase: 'update' | 'event'): void
  /** Everything stands where the last step left it, not where it was drawn in between. */
  rest(): void
  playing(): boolean
  /** What this person did in the match himself. */
  hands(): Played
}
/** What the engine says inside a message. The first byte of each part. */
const T = { send: 1, now: 2, shared: 3, wish: 4, hit: 5, dead: 6, blow: 7, answer: 8, take: 9, call: 10, life: 11, home: 12, seat: 13, touch: 14, wave: 15, act: 16, gone: 17, ball: 18, goal: 19, step: 20 } as const
const LIFE = { down: 0, back: 1, out: 2, ready: 3 } as const
/** Effects a guest sees when an enemy of the host makes them. Only add at the end. */
const FX = ['burst', 'debris', 'beam', 'tracer', 'decal', 'ring', 'warn', 'impact', 'sparks', 'smoke', 'dust', 'muzzle', 'explosion', 'flashLight', 'pickup', 'heal', 'shoot'] as const
const MOVES = ['play', 'attack'] as const
/** What somebody does with his hands besides shooting. Only add at the end, there is room for four. */
export const ACTS = ['reload', 'melee', 'throw'] as const
export type Act = (typeof ACTS)[number]
/** What a look (soft, blocky, real) does for the people in a room. It is set once, before the first run. What it leaves out the engine does the soft way. */
export interface PeopleLook {
  /** The figure of somebody else, when the game gives none. */ body?(s: SeatX): Character
  /** His body stands in the world now. */ dress?(p: Remote): void
  /** One shot of somebody else, everything about it that is seen and heard. */ shoots?(p: Remote, kind: string): void
  acts?(p: Remote, what: Act, kind: string): void
  /** How the gun is carried, once an update. */ stance?(p: Remote, raise: number): void
  /** Moves a computer on foot. Only the host asks it. */ mind?(p: Remote): { step(dt: number): void }
  /** The ring of "last one standing". gone: the run is over. */ ring?(z: Zone | null, dt: number): void
  /** Color of the picture for whoever stands outside the ring. */ tint?: string
  /** Names of opponents only stand over whom the player aims at, as far as the look is concerned. */ quietNames?: boolean
  /** Pictures of what an enemy of the host or somebody else does, by name. m: the enemy, s: the person. */ shows?: Record<string, (a: any[], m: Mob | null, s: SeatX | null) => void>
}
/** So many effects a second go to the others. The rest is left out. */
const EFFECTS = 40
const STEP = 1 / 60
/** Seconds somebody can lie on the ground in a match in which the last side wins, and seconds a friend needs to help him up. */
const BLEED = 20, HELP = 2
/** Everything the program will take is a little more than this. */
const EVENTS = LIMITS.event.perSecond - 2
const round = (x: number) => Math.round(x * 1000) / 1000
const mix = (a: number, b: number, c: number) => { let h = Math.imul(a ^ Math.imul(b + 0x9e37, 0x85ebca6b), 0xc2b2ae35) ^ Math.imul(c + 1, 0x27d4eb2f); h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); return (h ^ (h >>> 13)) >>> 0 }
const V = new THREE.Vector3(), W = new THREE.Vector3(), Q = new THREE.Quaternion()
/** Metres that count as way between two packets. A plane covers 9 where a runner covers 1. */
const reach = (v: THREE.Vector3) => Math.max(8, 0.12 * v.length())

export class SeatX implements Seat<Player> {
  /** Given with room.bind. */
  thing: Player | null = null; also: readonly string[] = []
  /** Made by the engine for people on foot. */
  far: Remote | null = null
  out = false
  /** As a team: waits for help. since: match clock. */
  down = -1; help = 0; helped = -9
  points = 0
  /** Where a vehicle was drawn, minus where it is. It fades. */
  readonly off = new THREE.Vector3(); readonly turn = new THREE.Quaternion(); shift = 0
  /** Newest match clock heard about it, and where it was then. */
  heard = -1; readonly last = new THREE.Vector3()
  /** Of this person's packets. */
  readonly late = new Late()
  /** Health this screen knows it must have lost, for "last". */
  lost = 0
  /** In a format: whom he has beaten, how often he fell, who brought him down, and when this browser last said something about it. */
  beats = 0; falls = 0; /** Goals of a shared ball. */ goals = 0; downBy: number | null = null; due = false; said = -9
  /** Of a computer: the game says when it has come in. */
  came: number | null = null
  constructor(private readonly room: Room, readonly n: number, public side: number, public part: number | null = null) {}
  /** What his role gives him. */
  get powers(): Role | null { return this.part === null ? null : this.room.format?.roles[this.part] ?? null }
  get role() { return this.powers?.name ?? null }
  get me() { return this.n === this.room.seat && !this.room.nobody }
  get person(): Person | null { return this.room.info?.people.find((p) => p.seat === this.n && (p.state === 'playing' || p.state === 'out')) ?? null }
  /** Only in "last": whoever is away is still himself. */
  get there(): boolean { return this.room.solo ? this.n === 0 : this.person !== null || this.room.was(this.n) || (this.room.as === 'last' && this.room.began.includes(this.n)) || (this.n === this.room.seat && this.room.coming) }
  /** In a duel nobody plays for a person who is away, or his rival would. He keeps his name, also when he has gone for good. */
  get stays() { return this.room.as === 'turns' && this.room.began.includes(this.n) }
  get bot() { return !this.there && this.room.bots && !this.stays }
  /** Nobody plays it, and no computer either. */
  get gone() { return !this.there && !this.bot }
  get name() { return this.room.solo && this.n === 0 ? 'You' : this.room.solo && this.called?.name ? this.called.name : this.there || this.stays ? this.room.knownAs.get(this.n) ?? 'Player' : this.room.format ? `${this.shade.name} computer` : computerName(this.n) }
  /** The colour of his side, or his own one. */
  private get shade() { return colorOf(this.room.format, this.n, this.side) }
  get color() { return (this.room.solo && this.called?.color) || this.shade.hex }
  /** Alone against computers a game may say what they are called and which colour they have. */
  called: { name?: string; color?: string } | null = null
  get score() { const { counter } = this.room; return counter ? clamp(Math.floor(Number(counter(this)) || 0), 0, 1e9) : this.me ? this.room.points() : this.points }
  get player(): Player | null { return this.thing ?? (this.n === this.room.seat ? this.room.own : this.far) }
  look(key: string) {
    const { coin } = this.room.ctx
    if (this.room.solo) return this.n === 0 ? coin.bonus(key) : 0
    const looks = this.there ? this.room.info?.people.find((p) => p.seat === this.n)?.looks ?? [] : []
    let sum = 0
    for (const i of coin.items) if (looks.includes(i.id) && i.effect?.key === key) sum += i.effect.value
    return clamp(sum, -1000, 1000)
  }
}

interface Ev { n: number; at: number; from: number; as: number | null; card: number | null; body: Uint8Array }
interface Out { to: number; as: number | null; open: number | null; era: number; w: Writer; story: boolean; low: boolean }
interface Figure { seat: number; kind: number; flags: number; p: THREE.Vector3; v: THREE.Vector3; yaw: number; a: number; b: number; c: number; d: number; e: number; also: unknown[] }

export class Room implements RoomApi<Player, Thing, Character> {
  readonly solo: boolean
  readonly together: boolean
  /** The creator's format, and what the program has drawn for this round. */
  readonly format: MatchFormat | null; private more: GoMore | null = null
  /** Points of the rounds before. */
  private carried = 0
  way: RoomWay | null; as: RoomKind | null
  /** Your own number. */
  seat = 0
  info: RoomInfo | null = null
  /** Which kind of match this is, where a game has several: 'car', 'boat'. null when it has one. */ variant: string | null = null
  bots: boolean
  /** Runs again what happened before somebody came: no sound, no effects, no points, and nobody is "me". */
  quiet = false; nobody = false
  /** The host thinks for an enemy. What it shows then is for everybody. */
  thinking = false
  /** startRun, an event or a shared call: this code runs on every screen. */
  everywhere = false
  get round() { return this.more?.round ?? 0 }
  get won(): readonly (number | null)[] { return this.more?.won ?? [] }
  /** Seconds after which it is over. A fight without an end would never pay anybody. */
  get length() { return this.as === 'last' || (this.scored && (this.together || !this.given.minutes)) ? 0 : (this.minutes ?? 0) * 60 || (this.as === 'fight' ? TIMES.last / 1000 : 0) }
  /** Whose doing the engine is telling the game about. undefined: nobody's in particular, so it counts for everybody. */
  acting: number | null | undefined = undefined
  /** In room.on, a shared call and whatever they start later: whose doing it is, null for the host. All screens run that code, and only his counts the hits. */
  doer: number | null | undefined = undefined
  /** People who were in it from the start. */
  began: number[] = []
  /** What the people are called who sit here or were the last ones to sit here. */
  readonly knownAs = new Map<number, string>()
  /** Comes in, and the room has not said so yet. */
  coming = false
  match = 0
  /** Damage of a computer player's shot. */
  power = 7
  ui: RoomUi | null = null
  look: PeopleLook = {}
  /** What the own hands do, for the others to see: raise 0 gun down, 1 ready, 2 at the eye. The weapon in them keeps it up to date. */
  readonly hands = { raise: 1, slide: false, act: 0, acts: 0 }
  /** The hardest single hit and the longest reach of all weapons of this game, as soon as a weapon has said it. Nothing stronger is believed. */
  private strongest: { hit: number; range: number } | null = null
  /** A match against computers that this browser plays alone, with the rules of one with others. */
  sham = false
  private seed = 1; private begin = 0; private late = false; private runs = false
  private list: SeatX[] = []; private all: SeatX[] = []
  private names = new Map<string, Fn[]>(); private calls = new Map<string, (...a: any[]) => unknown>()
  private maker: ((seat: Seat<Player>) => Character) | null = null
  /** How a game moves its computers on foot, when the way of the engine does not fit it. */
  thinker: ((seat: Seat<Player>, figure: Player) => { step(dt: number): void }) | null = null
  private packets: Down[] = []; private waits: Ev[] = []; private story: Ev[] = []; private reached = 0; private parts: Uint8Array[] = []
  private queue: Out[] = []; private allow = meter(EVENTS, EVENTS); private effects = meter(EFFECTS, EFFECTS); private stateAt = 0; private keepAt = 0; private scoreAt = 0; private kept = ''
  private hosts = new Map<number, number>(); private wasHost = false; private marks = 0
  private things = new Map<number, Mob | Pickup>(); private base = 0; private item = 0
  private wishes = new Map<number, { at: number; net: number; w: Uint8Array }>()
  private grids = new Map<Player, Nav>(); private gridTurn = 0
  private shots = new Map<number, { hit: (seat: number, at: THREE.Vector3) => void; until: number }>(); private shotN = 0
  private inside = 0
  private table: string[] = []; private piles: (string | null)[][] | null = null
  private turnOf: SeatX | null = null; private turnEnd = 0; turnLine = true
  private field: Ring | null = null
  private title = ''; private facts: [string, string][] = []
  /** Shared balls, see ball.ts. */
  private balls: SharedBall[] = []
  /** A shared ball lies between the eye and this place. */
  covered(at: { x: number; y: number; z: number }) { return this.balls.some((b) => b.hides(this.ctx.camera.position, at)) }
  /** Goals decide this match, and the game says itself how it stands. */
  get tellsScore() { return this.balls.some((b) => b.score) && this.ctx.hud.boardOn }
  /** Milliseconds of the match, for everybody who is out. */
  private outs = new Map<number, number>()
  private homes = new Map<number, { t: number; score: number }>(); private wins = new Map<number, number>(); private victor: boolean | null | undefined; private saidDone = false; private saidOver = false
  private joins = new Map<number, boolean>(); private asked = new Map<number, number>()
  private wounds = new Map<string, (now: number, n?: number) => boolean>(); private open = new Map<number, { seat: number; share: number; until: number }>(); private blows = 0
  private respawn = 0; private fell = 0; private watch = 0; private begin_: THREE.Vector3[] = []; private hurtAt = 0
  private over_: { until: number; title: string; table: Table; left: number | null; sent: boolean; match: number; places: number[] | null; why: OverWhy } | null = null
  private wall: THREE.Mesh | null = null; private mark: THREE.Mesh | null = null
  private moved: number[] = Array(ROOM_MOST).fill(0); private heard = 0; private refused = 0; private begun = 0
  private hidden: ReturnType<typeof setInterval> | null = null
  private state_: { [k: string]: Json } = {}
  readonly things_: Things

  constructor(readonly ctx: Ctx, private given: RoomSetup, private boot: Boot, private root: HTMLElement) {
    const r = given.room
    this.solo = !r; this.together = !!r
    this.way = r?.way ?? null; this.as = r?.as ?? null; this.seat = r?.seat ?? 0; this.bots = !r; this.format = r?.format ?? null; this.variant = (r?.format as { variant?: string | null } | undefined)?.variant ?? null
    this.things_ = {
      pack: (v) => v instanceof THREE.Vector3 ? { tag: 0, write: (w) => w.f32(v.x).f32(v.y).f32(v.z) } : v instanceof THREE.Color ? { tag: 1, write: (w) => w.u8(v.r * 255).u8(v.g * 255).u8(v.b * 255) }
        : v instanceof Mob ? { tag: 2, write: (w) => w.u32(v.net) } : v instanceof SeatX ? { tag: 3, write: (w) => w.u8(v.n) } : null,
      unpack: (tag, i) => tag === 0 ? new THREE.Vector3(i.f32(), i.f32(), i.f32()) : tag === 1 ? new THREE.Color(i.u8() / 255, i.u8() / 255, i.u8() / 255) : tag === 2 ? (this.solo ? this.mobOf(i.u32()) : this.things.get(i.u32()) ?? null) : tag === 3 ? this.all[i.u8()] ?? undefined : undefined,
    }
    if (this.solo) { this.list = [this.all[0] = new SeatX(this, 0, 0)]; return }
    // Whoever leaves after the end of his duel has not left early.
    const leave = () => { if (this.as === 'turns' && this.runs && this.saidOver) this.done(); this.say({ t: 'leave' }) }
    this.ui = new RoomUi(root, { start: () => this.say({ t: 'start' }), leave, menu: (open) => { ctx.input.setEnabled(!open && this.runs && !ctx.hud.asking) } }, ctx.hud)
    this.wrap()
    // In a hidden tab nothing is drawn. What is said to this player still counts, and the ring does too.
    document.addEventListener('visibilitychange', () => {
      if (this.hidden) { clearInterval(this.hidden); this.hidden = null }
      if (document.hidden) this.hidden = setInterval(() => { this.boot.rest(); this.read(); if (this.runs) { this.ring(1); this.send_() } }, 1000)
    })
  }
  private mobOf(net: number) { return this.ctx.mobs.list.find((m) => m.net === net) ?? null }

  // ---- What a game sees --------------------------------------------------------------

  get host() { return this.solo || (this.info !== null && this.info.host === this.seat) }
  get era() { return this.info?.era ?? 1 }
  get seats(): readonly SeatX[] { return this.list }
  get me(): SeatX { return this.all[this.seat] ??= new SeatX(this, this.seat, this.seat) }
  get left() {
    if (this.as !== 'last' || !this.runs) return 0
    return new Set(this.list.filter((s) => this.began.includes(s.n) && !s.out).map((s) => s.side)).size
  }
  /** Computers that still play against somebody. They fill places and are never counted as people. */
  get machines() { return this.list.filter((s) => s.bot && !s.out).length }
  /** Whoever is beaten comes back by himself, and after so many seconds. */
  get backs() { return this.again !== null || (this.format ? this.fights && this.format.beaten.then === 'back' : this.as === 'fight') }
  get rests() { return this.format?.beaten.after ?? this.again?.after ?? 3 }
  /** A friend can get him up. */
  get mends() { return this.again && this.way === 'team' ? false : this.way === 'team' || (this.format?.beaten.help ?? false) }
  /** Whether he comes back by himself. With a rule of the game it is no for whoever has lost what brought him back, and then only a friend can help him up. */
  private comes(s: SeatX) { return this.backs && (!this.again || this.returns_(s)) }
  /** Beaten without the rule, but the creator wants friends to help each other up, and one of his stands. */
  private waited(s: SeatX) { return this.mends && this.list.some((o) => o !== s && o.side === s.side && this.stands(o)) }
  /** A rule of the game itself for coming back, see comeBack() in RoomApi. */
  /** Somebody whose own screen does not say what all others count, for a game that counts something of its own like a heart. Whoever more than half of the people doubt does not win. */
  doubt(s: SeatX) { if (s.n !== this.seat) this.doubted.add(s.n) }
  private doubted = new Set<number>()
  /** Out by the rule of the game, and yet his screen has not told the program for a while. */
  private denies(s: SeatX) { return this.doubted.has(s.n) || (this.again !== null && s.out && this.beat_.has(s.n) && this.clock() * 1000 - (this.outs.get(s.n) ?? 0) > 8000 && !!this.info?.people.some((p) => p.seat === s.n && p.state === 'playing')) }
  private again: { after?: number; at?: (seat: Seat<Player>) => PointLike; while?: (seat: Seat<Player>) => boolean } | null = null
  comeBack(o: NonNullable<Room['again']> = {}) { this.only('comeBack()'); this.again = o }
  private returns_(s: SeatX) { return s.falls + 1 < (this.format?.beaten.lives ?? Infinity) && this.again?.while?.(s) !== false }
  /** Plays on the side of the player here. */
  mate(s: SeatX) { return this.way === 'team' || s.side === this.me.side }
  private stands(s: SeatX) { return !s.out && !s.gone && s.down < 0 }
  /** Sides with somebody who can still play, computers too. */
  get standing(): number[] { return [...new Set(this.list.filter((s) => !s.out && !s.gone).map((s) => s.side))] }
  /** All sides in it, and what one of them has reached: people beaten or points, everybody of it together. */
  get sides(): number[] { return [...new Set(this.list.filter((s) => !s.gone).map((s) => s.side))].sort((a, b) => a - b) }
  tally(side: number) { if (this.scored) return this.scored.of(side); const g = this.format?.goal, of = g && 'of' in g ? g.of : 'points'; return this.list.reduce((n, s) => n + (s.side !== side ? 0 : of === 'beaten' ? s.beats : s.score), 0) }
  /** How a side is called: its colour, or the name of the one who is alone on it. */
  sideName(side: number) { const all = this.list.filter((s) => s.side === side); return all.length === 1 ? (all[0]!.me ? 'You' : all[0]!.name) : colorOf(this.format, all[0]?.n ?? 0, side).name }
  get zone(): Zone | null { return this.zoneIn(this.ctx.time.now * 1000) }
  /** The ring at another time of the match clock, in milliseconds. */
  zoneIn(at: number): Zone | null {
    if (this.as !== 'last' || !this.runs || this.format?.ring === null || this.field?.r === Infinity) return null
    const length = lastLength(this.minutes), { field, ringed: { from, middle } } = this, now = Math.max(0, at), quiet = length * from
    // A game with a quiet part of its own: the steps of the ring are pushed together behind it.
    const z = zoneAt(!from ? now : now < quiet ? 0 : length * (0.2 + 0.8 * Math.min(1, (now - quiet) / (length - quiet))), length, this.seed + this.ways * 7919, field ?? { x: 0, z: 0, r: 0 }, from ? 'normal' : this.format?.ring)
    return middle && field ? { ...z, x: field.x, z: field.z, next: { ...z.next, x: field.x, z: field.z } } : z
  }
  private ringed = { from: 0, middle: false }
  get state() { return this.state_ }
  private only(what: string) { if (!this.starting) throw new Error(`ctx.room.${what} belongs into startRun, because every new run begins without it`) }
  private starting = false

  /**
   * Alone this makes the run a match against computers: 'last' with the ring, or 'fight' for points. The same code of the game, the same rules, and
   * run.end() is called by the room. With others it does nothing, there the page has chosen. First in startRun, before fill().
   * minutes: how long, when the creator has set no length. side: so many play on one side, you and your friends from the computer first.
   */
  alone(as: 'last' | 'fight', minutes = 0, side = 1) {
    this.only('alone()')
    if (this.together) return
    this.lasts = minutes; this.aside = Math.max(1, Math.floor(side)); this.sham = this.runs = true; this.way = 'versus'; this.as = as; this.began = [0]; this.seed = this.ctx.rng.int(1, 2 ** 31 - 2); this.hosts.set(1, 0); this.joins.set(0, true)
    this.ui ??= new RoomUi(this.root, { start: () => {}, leave: () => {}, menu: () => {} }, this.ctx.hud)
    this.ui.go(null)
  }
  /**
   * Places where people begin and come back, far from each other. Gives back the one for the player here. Everybody gets another one,
   * as long as there are enough, and two people begin as far from each other as the places allow.
   */
  starts<P extends { at: PointLike; turn?: number }>(list: readonly P[]): P {
    this.only('starts()')
    if (!list.length) throw new Error('ctx.room.starts(list) needs at least one place, better sixteen')
    const at = list.map((p) => toVec(p.at, new THREE.Vector3()).clone()), left = at.map((_, i) => i), order: number[] = [left.splice(this.ctx.rng.int(0, left.length - 1), 1)[0]!]
    // Two who look at each other are closer than the metres say.
    const seen = (a: number, b: number) => this.ctx.physics.sees(V.copy(at[a]!).setY(at[a]!.y + 1.5), W.copy(at[b]!).setY(at[b]!.y + 1.5))
    while (left.length) { let b = 0, d = -1; left.forEach((i, k) => { const e = Math.min(...order.map((j) => at[i]!.distanceTo(at[j]!) * (seen(i, j) ? 0.4 : 1))); if (e > d) { d = e; b = k } }); order.push(left.splice(b, 1)[0]!) }
    this.homes_ = order.map((i) => ({ at: at[i]!, turn: list[i]!.turn }))
    if (this.list.length <= order.length && !this.list.some((s) => this.list.some((o) => o !== s && o.side === s.side))) return list[order[this.seat % order.length]!]!
    // Who wins together begins together: the first of a side has the place, the others stand beside him. More sides than places share them.
    const far = this.homes_, first = new Map<number, number>(), full = far.map(() => 0), own: typeof far = []
    for (const s of this.list) {
      if (!first.has(s.side)) first.set(s.side, first.size % far.length)
      const i = first.get(s.side)!, h = far[i]!, n = full[i]!++
      own[s.n] = n ? { at: this.beside(h.at, n - 1), turn: h.turn } : h
    }
    const rest = far.filter((h) => !own.includes(h))
    this.homes_ = [...Array.from({ length: Math.max(own.length, far.length) }, (_, n) => own[n] ?? rest.shift() ?? far[n % far.length]!), ...rest]
    const { at: p, turn } = this.homes_[this.seat % this.homes_.length]!
    return { ...list[order[0]!]!, at: [p.x, p.y, p.z], turn } as P
  }
  /** Open ground one step away. */
  private beside(p: THREE.Vector3, n: number) {
    const { physics } = this.ctx
    for (let i = 0; i < 16; i++) { const a = (n * 2 + i) * (Math.PI / 4), r = i < 8 ? 1.7 + Math.floor(n / 4) * 1.5 : 1.1, q = new THREE.Vector3(p.x + Math.sin(a) * r, p.y, p.z + Math.cos(a) * r), y = physics.groundAt(q.x, q.z, p.y + 0.6); if (Math.abs(y - p.y) < 0.4 && physics.sees(V.copy(p).setY(p.y + 1.2), W.copy(q).setY(p.y + 1.2)) && !physics.sphereContact(W.copy(q).setY(p.y + 0.95), 0.45)) return q.setY(Math.max(p.y, y + 0.02)) }
    return p.clone()
  }
  /** How many people one match takes, as the creator has chosen it. */
  get most() { return this.given.room?.most ?? ROOM_MOST }
  /** Seconds until the player here comes back, 0 while he plays. */
  get returns() { return this.respawn ? Math.max(0, this.respawn - this.ctx.time.now) : 0 }
  private lasts = 0
  /** Alone with computers: so many play on one side. */
  private aside = 1
  /** Minutes the creator has set for a run. The game may say how long a match alone lasts when he has set none. */
  private get minutes() { return minutesOf(this.format, this.given.minutes) || (this.sham || this.as === 'fight' ? this.lasts : 0) }
  /** How long a match for points is when its creator has set nothing. */
  lasting(minutes: number) { this.only('lasting()'); this.lasts = minutes }
  private homes_: { at: THREE.Vector3; turn?: number }[] = []
  /** Set by a race in startRun: whether this screen believes that somebody else has arrived. Whoever is not believed has no time and no points here. */
  arrived: ((seat: Seat<Player>, time: number) => boolean) | null = null
  /** Minutes the creator has set, with the format before everything else. 0: none. */
  get settingMinutes() { return minutesOf(this.format, this.given.minutes) }
  ground(x: number, z: number, r: number, how: ((x: number, z: number) => boolean) | { from?: number; middle?: boolean } = {}) {
    this.only('ground()'); this.field = { x, z, r }; this.ways = 0
    const on = typeof how === 'function' ? how : null, { from = 0, middle = false } = typeof how === 'function' ? {} : how
    this.ringed = { from: clamp(from, 0, 0.9), middle }
    if (!on || r === Infinity) return
    // The clock and the seed say where the ring goes. When it would close in the sea, the next one that does not is taken, the same on every screen.
    const length = lastLength(this.minutes), ends = (k: number) => [0.55, 0.75, 0.99].every((t) => { const { next } = zoneAt(length * t, length, this.seed + k * 7919, this.field!); return on(next.x, next.z) })
    while (this.ways < 60 && !ends(this.ways)) this.ways++
  }
  private ways = 0
  /** Seconds a "last" takes at most, 0 when nothing ends it. */
  get lastSeconds() { return this.as === 'last' && this.runs ? lastLength(this.minutes) / 1000 : 0 }
  private pack: { save(w: Writer): void; load(r: Reader): void } | null = null; private packed: Reader | null = null
  /**
   * For what changes too often to be told again to somebody who comes late, like a world that people dig in. Everything about it is sent
   * with brief: true, and he gets it as it stands: save() writes it on the host's screen, load() reads it on his, after startRun and all events.
   */
  carry(save: (w: Writer) => void, load: (r: Reader) => void) { this.only('carry()'); this.pack = { save, load } }
  /** In load(): makes an enemy again that already has a number on the other screens. fn makes exactly this one. */
  renew(net: number, fn: () => Mob): Mob { return this.along(net, null, () => { const m = fn(); m.passing = true; return m }, net - 1) }
  fill(n: number) {
    this.only('fill()')
    const most = Math.min(ROOM_MOST, Math.floor(n))
    // In a format the program has drawn how many there are, and on which side.
    if (this.format) { if (this.bots) for (const b of this.more?.bots ?? []) if (!this.list.some((s) => s.n === b.seat)) this.list.push(this.all[b.seat] = new SeatX(this, b.seat, b.side, b.role ?? null)) }
    else if (this.bots) for (let i = 0; i < ROOM_MOST && this.list.length < most; i++) if (!this.list.some((s) => s.n === i)) this.list.push(this.all[i] = new SeatX(this, i, this.solo && !(this.halves_ && this.aside < 2) ? Math.floor(i / this.aside) : this.as === 'last' ? 100 + i : this.halves_ ? this.fewest() : i))
    return this.list as readonly SeatX[]
  }
  bind<X extends Thing>(thing: X, seat: Seat<Player>, also: readonly string[] = []): X {
    this.only('bind()')
    const s = this.all[seat.n]
    if (!s) throw new Error('ctx.room.bind(thing, seat): take the seat from ctx.room.seats, ctx.room.fill() or ctx.room.me')
    for (const k of also) if (!['number', 'boolean'].includes(typeof (thing as any)[k])) throw new Error(`ctx.room.bind: "${k}" is not a number or a boolean of this thing`)
    s.thing = thing; s.also = also
    return thing
  }
  /** The points of a seat as this screen counts them, see count(). Else everybody says his own. */
  counter: ((seat: SeatX) => number) | null = null
  /** shown: the game has a place of its own for the points of the sides, so the engine does not write them over it. */
  ownBoard = false
  count(points: (seat: Seat<Player>) => number, { shown = false } = {}) { this.only('count()'); this.counter = points; this.ownBoard = shown }
  mine(what: Seat<Player> | Thing) {
    if (this.solo) return true
    const s = what instanceof SeatX ? what : this.seatOf(what as Thing)
    if (!s) return what === this.own
    return s.n === this.seat ? s.there && !this.nobody : s.bot && this.host
  }
  seatOf(p: Player | null): SeatX | null { return p === null ? null : p === this.own && !this.list.some((s) => s.thing === p) ? this.me : this.list.find((s) => s.thing === p || s.far === p) ?? null }
  body(make: (seat: Seat<Player>) => Character) { this.only('body()'); this.maker = make }
  /**
   * One ball for everybody: every screen sees it in the same place, and whoever hits it feels it at once. With goals the engine also
   * keeps the score, the clock, kick-offs, halves and overtime, and a goal counts for the prize. In startRun, after everybody has his thing (bind).
   */
  ball(o: SharedBallOptions): SharedBall {
    this.only('ball()')
    // Goals belong to sides. In an old way without a format everybody was a side of his own.
    // They are made in clear(), because a game puts everybody in his place before there is a ball. Here only when there are more than two.
    const n = o.goals && !this.format ? new Set(o.goals.map((g) => g.side)).size : 0
    if (n && n !== this.halves_) { this.halves_ = n; if (this.together || this.aside < 2) this.list.forEach((s, i) => { s.side = i % n }) }
    const b = new SharedBall(this, this.balls.length, o)
    this.balls.push(b)
    return b
  }
  /** So many sides when goals are played without a format. */
  private halves_ = 0
  private sideOfSeat(n: number) { return this.halves_ ? n % this.halves_ : n }
  /** The side with the fewest on it. */
  private fewest() { const n = Array<number>(this.halves_).fill(0); for (const s of this.list) n[s.side]!++; return n.indexOf(Math.min(...n)) }
  brain(make: (seat: Seat<Player>, figure: Player) => { step(dt: number): void }) { this.only('brain()'); this.thinker = make }
  shared<A extends Json[], R>(name: string, fn: (...a: A) => R, { brief = false }: { brief?: boolean } = {}): (...a: A) => R | null {
    this.only('shared()'); this.word(name)
    this.calls.set(name, fn as never)
    return (...a: A) => {
      // Code that runs on every screen anyway only has to go on. What an enemy thinks runs on the host alone, also when a blow from elsewhere made it think.
      if (this.solo || (this.everywhere && !this.thinking)) return fn(...(a.map((x) => sameAs(x, this.things_)) as A))
      if (this.host && this.runs) this.put(TO_ALL, (w) => w.u8(T.shared).u8(this.era).word(name).value(a, this.things_), { era: this.era, story: !brief }, `shared("${name}")`)
      return null
    }
  }
  on(name: string, fn: Fn) { this.only('on()'); this.word(name); this.names.set(name, [...this.names.get(name) ?? [], fn]) }
  private word(name: string) { if (!WIRE_WORD.test(name)) throw new Error(`"${name}" cannot be a name in a room. Use up to 24 small letters, digits and dashes`) }
  send(name: string, data: Json = null, o: SendOptions<Player> = {}) {
    this.word(name)
    if ((ROOM_EVENTS as readonly string[]).includes(name) || name === 'beaten') throw new Error(`"${name}" is an event of the engine. Give yours another name`)
    const from = o.as ? this.all[o.as.n] ?? this.me : this.me
    if (this.solo) { const card = o.open === undefined ? null : this.piles?.[this.list.indexOf(from)]?.[o.open] ?? null; this.emit(name, sameAs(data, this.things_), from, card, card === null ? null : o.open); return }
    if (this.quiet || !this.runs) return
    // The host has just changed, or somebody has come back: this seat is not mine any more.
    if (!this.mine(from)) return
    const as = from.n === this.seat ? null : from.n, mark = this.marks = (this.marks + 1) & 0xffff
    this.put(o.to === 'host' ? TO_HOST : TO_ALL, (w) => { if (o.now) w.u8(T.now).word(name).u16(mark); else w.u8(T.send).word(name); w.value(data, this.things_) }, { as, era: as === null ? 0 : this.era, open: o.open ?? null, story: o.to !== 'host' && !o.brief }, `send("${name}")`)
    if (o.now) this.along(mix(this.seed, 0x4000 + from.n, mark), from.n, () => this.emit(name, sameAs(data, this.things_), from, null), this.early(from.n, mark))
  }
  private emit(name: string, data: unknown, from: SeatX, card: string | null, place: number | null = null) { for (const f of this.names.get(name) ?? []) f(data, from, card, place) }

  deal(piles: string[][], opening?: { cards: number; least: number; of: string[] }) {
    this.table = [...new Set(piles.flat())].sort()
    const no = (l: readonly string[]) => l.map((c) => this.table.indexOf(c)), d = { piles: piles.map(no), ...(opening && { opening: { cards: opening.cards, least: opening.least, of: no(opening.of).filter((n) => n >= 0) } }) }
    if (!this.solo) {
      this.piles = null; this.wants = true
      // Whoever loads his page again gets his cards before his game asks for them. So does whoever is very slow.
      if (this.had) this.ctx.time.after(0, () => this.deals()); else this.say({ t: 'deal', ...d })
      return
    }
    const { rng } = this.ctx, all = shuffled(d, () => rng.next()).map((p) => p.map((n) => this.table[n]!))
    this.piles = all
    // Nobody else is here, but a game that shows a hand it may not see has to look wrong alone as well.
    this.ctx.time.after(0, () => { if (this.piles === all) this.emit('dealt', all, this.me, null) })
  }
  turn(seat: Seat<Player> | null, seconds = 0, line = true) { this.turnLine = line; this.turnOf = seat ? this.all[seat.n] ?? null : null; this.turnEnd = seconds > 0 ? this.ctx.time.now + seconds : 0 }

  /** The game that everybody plays in step, see steps.ts. hushed: it only catches up, so nobody hears or sees anything. */
  steps: Steps<Player> | null = null; private hushed = false; private beatAt = 0
  /** Every event from the start on came with the match, so nobody has to be asked for anything. */
  private whole_ = false
  inStep(game: StepGame<Player>) {
    this.only('inStep()')
    const room = this
    return (this.steps = new Steps<Player>({
      get solo() { return room.solo }, get host() { return room.host }, get seat() { return room.seat },
      now: () => this.ctx.time.now * 1000, clock: () => this.clock() * 1000,
      seatOf: (n) => this.all[n] ?? null,
      people: () => { const all = (this.info?.people ?? []).filter((p) => p.state === 'playing').map((p) => p.seat).sort((a, b) => a - b), h = this.info?.host ?? -1; return all.includes(h) ? [h, ...all.filter((n) => n !== h)] : all },
      along: (a, b, fn) => this.along(mix(this.seed, 0x8000 + b, a), undefined, fn),
      tell: (write, to = TO_ALL) => { if (this.runs && !this.over_) this.put(to, (w) => write(w.u8(T.step)), {}) },
      hush: (on) => { this.hushed = on }, report: (e) => this.boot.report(e, 'update'),
      read: (b) => { const r = new Reader(b), v = r.value(); return r.bad ? undefined : v },
      get most() { return LIMITS.event[room.host ? 'host' : 'person'] - 1 },
    }, game, this.quiet && !this.whole_))
  }

  // ---- For the rest of the engine ------------------------------------------------------

  get own() { return this.ctx.player }
  get playing() { return this.together && this.runs }
  /** Milliseconds for what must not depend on the match clock. Alone everything has to come out the same when the run is played again. */
  private ms() { return this.solo ? this.ctx.time.now * 1000 : performance.now() }
  /** He plays himself: not out, not at the finish, not only watching. */
  get acts() { return this.solo || (this.runs && !this.quiet && !this.saidDone && !this.me.out) }
  get fights() { return this.as === 'fight' || this.as === 'last' }
  points() { return this.ctx.run.score }
  /** After the end nobody "plays" any more, but whoever was in it still has his name. */
  was(n: number) { return this.over_ !== null && this.joins.get(n) === true }
  /** Whether points and moments count here and now. */
  get counts() { return !this.quiet && (this.acting === undefined || this.acting === this.seat) }
  lateOf(s: SeatX) { return (s.there ? s : this.all[this.info?.host ?? -1] ?? s).late.value }
  /** What the frame of a room may say. */
  static says(t: string) { return ROOM_FRAME_SAYS.has(t) }
  private say(m: RoomFromGame) { if (this.together) this.ctx.coin.send(m) }

  /** Runs fn as code of every screen, with the dice that belong to it. */
  private along<R>(seed: number, doer: number | null | undefined, fn: () => R, base = this.base): R {
    const { rng } = this.ctx, was = rng.state, before = this.everywhere, him = this.doer, at = this.base, item = this.item
    rng.seed(seed); this.everywhere = true; this.doer = doer
    if (base !== at) { this.base = base; this.item = 0 }
    try { return fn() } finally { rng.seed(was); this.everywhere = before; this.doer = him; if (base !== at) { this.base = at; this.item = item } }
  }
  /** Numbers for what a call with now makes: alike here at once and later on the other screens. */
  private early(n: number, mark: number) { return 0x8000_0000 + (n * 0x10000 + mark) * 256 }
  private guard(fn: () => void) { try { fn() } catch (e) { this.boot.report(e, 'update') } }

  /** boot: a new run begins. */
  clear() {
    this.steps?.release(); this.steps = null; this.hushed = false
    this.doubted.clear(); this.names.clear(); this.calls.clear(); this.beat_.clear(); this.maker = this.counter = null; this.ownBoard = false; this.field = null; this.ways = 0; this.ringed = { from: 0, middle: false }; this.again = this.pack = null; this.piles = null; this.turnOf = null; this.arrived = null
    for (const k of Object.keys(this.state_)) delete this.state_[k]
    for (const s of this.all) s?.far?.dispose()
    this.balls.length = 0; this.halves_ = this.boot.goals && !this.format && this.as !== 'last' ? 2 : 0; this.aside = 1
    this.waves.length = 0; this.doer = this.acting = undefined; this.thinker = null
    this.homes_ = []; this.trail.length = 0; this.strongest = null; this.hands.raise = 1; this.hands.slide = false; this.look.ring?.(null, 0)
    if (this.solo) {
      this.list = [this.all[0] = new SeatX(this, 0, 0)]; this.all.length = 1
      if (this.sham) { this.sham = this.runs = false; this.way = this.as = null; this.waits = []; this.reached = 0; this.outs.clear(); this.wounds.clear(); this.open.clear(); this.respawn = this.fell = 0; this.begin_ = []; this.outside = false; this.told = false; this.placed = 0; this.wall?.removeFromParent(); this.mark?.removeFromParent(); this.wall = this.mark = null; this.ui?.quiet() }
      return
    }
    this.things.clear(); this.grids.clear(); this.shots.clear(); this.wishes.clear(); this.homes.clear(); this.outs.clear(); this.wins.clear(); this.joins.clear(); this.asked.clear(); this.wounds.clear(); this.open.clear(); this.queue.length = 0
    this.base = this.item = 0; this.saidDone = this.saidOver = false; this.victor = undefined; this.respawn = this.fell = 0; this.kept = ''; this.title = ''; this.facts = []; this.begin_ = []; this.moved.fill(0); this.heard = 0; this.over_ = null; this.taken = null
    this.wall?.removeFromParent(); this.mark?.removeFromParent(); this.wall = this.mark = null
    const { side } = this.given.room!, { sides, roles, you } = this.more ?? {}
    this.all = []; this.list = this.began.map((n, i) => (this.all[n] = new SeatX(this, n, sides ? sides[i] ?? n : side > 1 ? sideOf(i, side) : this.halves_ ? i % this.halves_ : n, roles?.[i] ?? null)))
    if (you !== undefined && !this.list.some((s) => s.n === this.seat)) this.all[this.seat] = new SeatX(this, this.seat, you)
    for (const n of this.began) this.joins.set(n, true)
    void this.me
  }
  /** boot: around startRun. */
  startRun(fn: () => void) {
    this.starting = this.everywhere = true
    if (this.together) this.ctx.rng.seed(mix(this.seed, 0, 0))
    try { fn() } finally { this.starting = this.everywhere = false }
    if (this.sham) this.begins()
    if (this.solo) return
    this.begun = this.sum()
  }
  /** A number made from everything solid, the enemies and the dice. Equal on two screens when startRun is. */
  private sum() {
    let h = 7
    const add = (n: number) => { h = Math.imul(h ^ (Math.round(n * 100) | 0), 0x01000193) >>> 0 }
    add(this.ctx.rng.state % 1e6)
    for (const m of this.ctx.mobs.list) { add(m.position.x); add(m.position.z); add(m.health) }
    for (const p of this.ctx.pickups.list) { add(p.position.x); add(p.position.z) }
    for (const s of this.list) if (s.thing) { add(s.thing.position.x); add(s.thing.position.z); add(s.n) }
    let sum = 0
    // The bodies of people are not the same on two screens, everything else that is solid is.
    for (const c of this.ctx.physics.colliders) if (c.layer !== 'player' && c.layer !== 'enemy') sum = (sum + Math.round(c.pos.x * 10) * 31 + Math.round(c.pos.z * 10) * 17) | 0
    add(sum % 1e6)
    return h
  }

  // ---- The page ------------------------------------------------------------------------

  /** What came before the game was built. */
  private early_: RoomToGame[] = []
  hold(m: RoomToGame, ready: boolean) { if (ready) return false; this.early_.push(m); return true }
  ready() { for (const m of this.early_.splice(0)) this.hear(m) }
  /** Everything the page says to a game in a room. */
  hear(m: RoomToGame) {
    if (this.solo) return
    if (m.t === 'room') this.inform(m.room)
    else if (m.t === 'go') this.go(m)
    else if (m.t === 'net') { const d = m.b instanceof ArrayBuffer ? readDown(new Uint8Array(m.b)) : null; if (!d) { this.refused++; return } this.packets.push(d); if (document.hidden || this.packets.length > 200) this.read() }
    else if (m.t === 'need') this.parcel(m.seat)
    else if (m.t === 'dealt') this.dealt(m.piles)
    else if (m.t === 'over') this.ended(m.match, m.why, m.places)
    else if (m.t === 'prove') this.say({ t: 'proof', ...this.proof() })
  }
  proof(): RoomProof { return { match: this.match, begun: this.begun, alive: this.ctx.mobs.list.filter((m) => !m.dead && !m.seat).length + this.ctx.pickups.list.filter((p) => p.active).length, moved: this.moved.map(round), heard: this.heard, refused: this.refused } }

  private inform(room: RoomInfo) {
    const era = this.info?.era
    this.info = room; this.bots = room.bots
    for (const p of room.people) this.knownAs.set(p.seat, p.name)
    this.seat = room.seat
    if (room.host !== null) this.hosts.set(room.era, room.host)
    if (room.people.some((p) => p.seat === this.seat && (p.state === 'playing' || p.state === 'out'))) this.coming = false
    // Whoever loads the page again is out, and nobody but the program says so.
    if (this.runs && this.as === 'last') for (const p of room.people) { const s = this.all[p.seat]; if (s && p.state === 'out' && !s.out && this.began.includes(p.seat)) this.gone(s) }
    if (era !== undefined && era !== room.era) this.changed()
    // The match has just ended: the next card is the one with the places, and not the one from before it.
    this.ui?.room(room, this.runs || (this.over_ !== null && !this.over_.sent))
  }
  private gone(s: SeatX) {
    s.out = true
    if (!this.outs.has(s.n)) this.outs.set(s.n, Math.max(0, this.clock() * 1000))
    if (s.n !== this.seat) { s.far?.fall(); return }
    this.fell = this.ctx.time.now
    if (this.own) { this.own.health = 0; this.own.dead = true }
  }
  /** Another one leads. Whatever nobody has answered is said again. */
  private changed() {
    for (const [, w] of this.wishes) w.at = -1
    this.asked.clear()
    this.queue = this.queue.filter((q) => q.era === 0)
    if (this.host && !this.wasHost) this.kept = ''
    this.wasHost = this.host
    for (const m of this.ctx.mobs.list) if (!m.seat) m.lead(this.host)
  }

  private go(m: Extract<RoomToGame, { t: 'go' }>) {
    this.carried = m.match === this.match && (m.more?.round ?? 0) > this.round ? this.whole() : 0; this.more = m.more ?? null
    this.stop()
    this.match = m.match; this.seed = m.seed >>> 0 || 1; this.began = m.seats.filter((n) => Number.isInteger(n) && n >= 0 && n < ROOM_MOST); this.begin = performance.now() + m.in
    this.packets.length = 0; this.had = this.piles = null; this.wants = false; this.waits = []; this.story = []; this.parts = []; this.reached = 0; this.late = m.in < 0; this.coming = true
    this.ui?.go(this.info)
    if (!this.late) this.opens([])
  }
  /** Goals of a shared ball decide this match. */
  get scored() { return this.balls.find((b) => b.score)?.score ?? null }
  /** Leaves the match without a word. */
  private stop() { if (!this.runs && !this.over_) return; this.runs = false; this.over_ = null; this.boot.home() }
  /** The match begins here: startRun, then whatever happened before. */
  private opens(before: Ev[], mine = false) {
    const { time } = this.ctx, was = this.late, into = this.format?.late ?? lateInto(this.way!, this.as)
    this.late = false
    // Whoever cannot come in waits for the next one. The list of people may be older than the match, but "you" is only said to whoever has a place in it.
    const again = mine || this.more?.you !== undefined || this.info?.people.some((p) => p.seat === this.seat && (p.state === 'playing' || p.state === 'out'))
    if (was && !again && (into === 'next' || (into === 'seat' && before.some((e) => e.body[0] === 1 && e.body[1] === T.home)))) { this.coming = false; this.ui?.room(this.info!, false); return }
    this.quiet = was
    this.runs = true
    if (!this.boot.start()) { this.quiet = this.runs = false; return }
    if (was) {
      this.nobody = true
      const now = this.clock()
      try {
        this.deals()
        for (const e of before) { this.boot.due(Math.min(now, e.at / 1000)); this.apply(e) }
        this.boot.due(now)
        const { packed, pack } = this
        if (packed && pack) this.along(this.seed, null, () => this.guard(() => { pack.load(packed); if (packed.bad) this.refused++ }))
      } finally { this.quiet = this.nobody = false; this.packed = null }
      time.now = Math.max(time.now, now)
      for (const p of this.ctx.pickups.list) p.past(time.now)
      this.me.heard = -2
      if (this.as === 'last' && this.info?.people.some((p) => p.seat === this.seat && p.state === 'out')) this.gone(this.me)
    }
    this.begins()
    for (const m of this.ctx.mobs.list) if (!m.seat) m.lead(this.host)
    this.wasHost = this.host
    for (const e of this.waits.splice(0)) this.take(e)
    this.ui?.begins(this)
  }

  /** The game has made its world: from here on people can be put into it. */
  private begins() {
    this.strengthen()
    if (this.homes_.length) { this.begin_ = this.homes_.map((p) => p.at); return }
    this.begin_ = this.list.map((s) => s.player?.position.clone()).filter((p) => p !== undefined)
    if (this.own && !(this.own instanceof Vehicle) && this.begin_.length < 2) this.begin_.push(this.own.position.clone())
  }

  /** What the roles of this format give: health and speed here, strength where a blow is dealt. */
  private strengthen() {
    this.plain = this.own?.maxHealth ?? 100
    const { own } = this, r = this.me.powers
    if (!own || !r || own instanceof Vehicle) return
    own.speedScale *= r.speed ?? 1
    if (r.health) { own.health = own.maxHealth *= r.health; this.ctx.hud.health(own.health, own.maxHealth) }
  }
  /** Health of somebody without a role. */
  private plain = 100

  // ---- The clock ------------------------------------------------------------------------

  /** Seconds since the match began. Below 0 it has not. */
  clock() { return (performance.now() - this.begin) / 1000 }
  /**
   * How many seconds to run now, instead of what the picture took. The clock of the match decides: a little faster or slower
   * until both agree. Far behind, the clock jumps, and only the own body stood still for that moment.
   */
  pace(dt: number, waiting: number): number {
    const { time } = this.ctx, want = this.clock(), ahead = want - time.now - waiting
    if (want < 0) return 0
    if (ahead > 0.5) { const jump = ahead - 0.25; time.now += jump; return 0.25 }
    if (ahead < -0.2) return 0
    return Math.max(0, dt * (1 + clamp((ahead - dt) * 3, -0.05, 0.05)) + (ahead - dt > 0.1 ? 0.03 : 0))
  }

  // ---- Coming in ---------------------------------------------------------------------------

  /** boot: once a picture, before anything moves. */
  frame() {
    if (this.solo) return
    this.read()
    if (this.runs) this.send_()
    this.ui?.frame(this)
    const o = this.over_
    if (o && !o.sent && performance.now() > o.until) { o.sent = true; this.finish(o) }
    if (this.as === 'turns' && this.runs && this.saidOver && performance.now() - this.ended_ > TIMES.agree) this.done()
  }
  private read() {
    for (const d of this.packets.splice(0)) {
      const now = performance.now()
      // The way here takes time, so the earliest packet knows best. In the countdown it says 0, which is no time at all.
      if (d.clock > 0 && now - this.begin < d.clock) this.begin = now - d.clock
      for (const i of d.items) {
        if (i.k === 'state') { if (i.from !== this.seat && this.runs) this.guard(() => this.places(i.from, i.body)) }
        else if (i.k === 'keep') this.keep(i.body)
        else if (i.k === 'parcel') this.part(i.part, i.parts, i.body)
        else if (i.k === 'beat') this.steps?.clock(d.clock, !document.hidden)
        else { const e: Ev = { n: i.n, at: i.at, from: i.from, as: i.as, card: i.card, body: i.body }; if (this.late || !this.runs) this.waits.push(e); else this.take(e) }
      }
    }
  }
  private take(e: Ev) { if (e.n <= this.reached || !this.runs) return; this.apply(e) }
  private part(part: number, parts: number, body: Uint8Array) {
    if (!this.late) return
    // Without parts it is for somebody who was in it from the start. The list of people may still say that he is loading.
    if (!parts) { this.reached = 0; this.whole_ = true; this.opens([], true); this.whole_ = false; return }
    if (part === 0) this.parts = []
    this.parts.push(body)
    if (this.parts.length < parts) return
    const all = new Uint8Array(this.parts.reduce((n, p) => n + p.length, 0)); let at = 0
    for (const p of this.parts) { all.set(p, at); at += p.length }
    this.parts = []
    const r = new Reader(all), upto = r.u32(), n = r.u16(), list: Ev[] = []
    for (let i = 0; i < n && !r.bad; i++) { const e = { n: r.u32(), at: r.u32(), from: r.u8(), as: r.u8() as number | null, card: r.u16() as number | null, body: new Uint8Array() as Uint8Array }; if (e.as === 255) e.as = null; if (e.card === 0xffff) e.card = null; e.body = r.raw(r.u16()); list.push(e) }
    if (r.bad) { this.refused++; return }
    this.packed = r.more ? r : null
    this.opens(list)
    this.reached = Math.max(this.reached, upto)
  }
  /** Somebody comes late. He gets everything that happened, and plays it again. */
  private parcel(seat: number) {
    if (!this.host || !this.runs) return
    const w = new Writer(4096).u32(this.reached).u16(this.story.length)
    for (const e of this.story) w.u32(e.n).u32(e.at).u8(e.from).u8(e.as ?? 255).u16(e.card ?? 0xffff).u16(e.body.length).raw(e.body)
    this.pack?.save(w)
    const all = w.bytes(), size = LIMITS.parcel.host, parts = Math.max(1, Math.ceil(all.length / size))
    // Too long a story: he comes in with the next match.
    if (parts > LIMITS.parcel.parts) { this.refused++; return }
    for (let i = 0; i < parts; i++) this.net(writeUp({ k: 'parcel', era: this.era, to: seat, part: i, parts, body: all.slice(i * size, (i + 1) * size) }))
  }
  private net(b: Uint8Array<ArrayBuffer>) { this.say({ t: 'net', b: b.buffer }) }

  /** One message in the order of the room. */
  private apply(e: Ev) {
    this.reached = e.n
    const r = new Reader(e.body), story = this.told_ = r.u8() === 1
    if (story) this.story.push(e)
    if (e.from !== this.seat) this.heard++
    this.base = e.n * 1024; this.item = 0; this.heardAt = e.at / 1000
    for (let i = 0; r.more; i++) {
      const at = r.at
      this.along(mix(this.seed, e.n, i), e.as ?? e.from, () => this.guard(() => this.one(r, e)))
      // A part that cannot be read makes everything behind it unreadable as well.
      if (r.bad || r.at === at) { this.refused++; break }
    }
    this.base = 0; this.heardAt = null
    this.deals()
  }
  /** Match clock at which the event that runs right now reached the program. */
  private heardAt: number | null = null
  get at() { return this.heardAt ?? this.ctx.time.now }
  /** Only the host may say it, and the program lets nobody else say it in his name. */
  private led(r: Reader, e: Ev) { const era = r.u8(); return this.quiet || this.hosts.get(era) === e.from }
  private one(r: Reader, e: Ev) {
    const t = r.u8(), who = this.all[e.as ?? e.from] ?? null
    if (t === T.send || t === T.now) {
      const name = r.word(), mark = t === T.now ? r.u16() : 0, data = r.value(this.things_)
      if (r.bad || !who) return
      const open = e.card === null ? null : readCard(e.card), go = () => this.emit(name, data, who, open && (this.table[open.name] ?? null), open && open.place)
      if (t === T.send) return go()
      // It ran here when it was sent.
      if (e.from === this.seat && !this.quiet) return
      return this.along(mix(this.seed, 0x4000 + who.n, mark), who.n, go, this.early(who.n, mark))
    }
    if (t === T.shared) {
      const ok = this.led(r, e), name = r.word(), a = r.value(this.things_), fn = this.calls.get(name)
      if (!r.bad && ok && fn && Array.isArray(a)) { this.doer = null; fn(...a) }
      return
    }
    if (t === T.wave) { const ok = this.led(r, e), id = r.u8(), n = r.u16(), kind = r.word(/^.{0,24}$/); const w = this.waves[id]; if (!r.bad && ok && w) { this.doer = null; w.told(n, kind) } return }
    if (t === T.wish) return this.wished(r, e)
    if (t === T.hit || t === T.dead) return this.struck(r, e, t === T.dead)
    if (t === T.blow) return this.blown(r, e)
    if (t === T.gone) { const ok = this.led(r, e), m = this.things.get(r.u32()); if (!r.bad && ok && m instanceof Mob && !m.seat) { const i = this.ctx.mobs.list.indexOf(m); if (i >= 0) this.ctx.mobs.list.splice(i, 1); m.dispose() } return }
    if (t === T.answer) { const id = r.u16(), took = r.f32(); const o = this.open.get(id); this.open.delete(id); if (o && took > 0) { const s = this.all[o.seat]; if (s?.player) this.ctx.fx.number(V.copy(s.player.position).setY(s.player.position.y + 2), took) } return }
    if (t === T.take) { const net = r.u32(), p = this.things.get(net); if (p && !(p instanceof Mob) && who) { this.acting = who.n; try { p.taken(who.n === this.seat && !this.nobody) } finally { this.acting = undefined } } return }
    if (t === T.call) return this.called(r, e)
    if (t === T.life) return this.lived(r, e)
    if (t === T.home) { const said = r.f64(), is = !who || who.n === this.seat || !(said >= 0) || !this.arrived || this.arrived(who, said), time = is ? said : -1, score = r.u32() * (is ? 1 : 0); if (!r.bad && who && !this.homes.has(who.n)) { this.homes.set(who.n, { t: time, score }); who.points = score; if (who.n !== this.seat) who.out = true; this.ui?.home(this, who, time) } return }
    if (t === T.seat) {
      const ok = this.led(r, e), n = r.u8(), here = r.u8() === 1, side = r.u8()
      if (r.bad || !ok || n >= ROOM_MOST || this.joins.get(n) === here) return
      this.joins.set(n, here)
      let s = this.all[n]
      // Somebody else in the seat, and on another side: he is a friend now, or none any more.
      if (here && this.format && s && s.side !== side) { s.side = side; if (s.far) { const i = this.ctx.mobs.list.indexOf(s.far.foe!); if (i >= 0) this.ctx.mobs.list.splice(i, 1); s.far.foe?.dispose(); s.far.body.object.removeFromParent(); s.far.dispose(); s.far = null } }
      if (!s || !this.list.includes(s)) { if (!here) return; s ??= this.all[n] = new SeatX(this, n, this.format ? side : this.sideOfSeat(n)); this.list.push(s) }
      // What the computer in this seat has earned was not his.
      if (here) { s.out = false; s.late.value = 0; s.points = 0 } else { s.down = -1; if (s.far?.dead && this.as !== 'last') s.far.rise(); if (this.as === 'last' && !this.outs.has(n)) { this.outs.set(n, e.at); if (this.began.includes(n)) s.out = true } }
      this.emit(here ? 'joined' : 'left', null, s, null)
      this.steps?.put(e, n, here ? 'joined' : 'left')
      return
    }
    if (t === T.step) { const s = this.steps; if (s) s.hear(r, e); else r.at = Infinity; return }
    if (t === T.act) { const name = r.word(), a = r.value(this.things_); if (!r.bad && Array.isArray(a) && who && who.n !== this.seat && !this.quiet && !(who.bot && this.host)) this.look.shows?.[name]?.(a.map((x) => tame(x)), null, who); return }
    if (t === T.touch) { const id = r.u16(), at = V.set(r.f32(), r.f32(), r.f32()); const s = this.shots.get(id); if (!r.bad && s && who && this.host) this.think(() => s.hit(who.n, at)); return }
    if (t === T.ball) { const { id, t: b } = SharedBall.read(r); if (!r.bad && who && !this.quiet) this.balls[id]?.hear(who.n, b, e.at, e.from === this.seat); return }
    if (t === T.goal) {
      const id = r.u8(), play = r.u16(), side = r.u8(), k = r.u32(), is = r.u8(), by = r.u8(), assist = r.u8(), at = new THREE.Vector3(r.f32(), r.f32(), r.f32()), speed = r.f32()
      if (!r.bad && who) { this.doer = undefined; this.balls[id]?.goal(who, { play, side, k, is, by, assist, at, speed, came: e.at / 1000 }) }
      return
    }
    r.bad = true
  }
  // ---- A shared ball ------------------------------------------------------------------------
  seatAt(n: number): SeatX | null { return this.all[n] ?? null }
  /** Somebody I move has hit it. */
  tellBall(seat: number, write: (w: Writer) => void) { if (this.quiet || !this.runs) return; const own = seat === this.seat; this.put(TO_ALL, (w) => { w.u8(T.ball); write(w) }, { as: own ? null : seat, era: own ? 0 : this.era }); this.flushAt = 0 }
  /** Whoever has taken a goal says so. */
  tellGoal(who: SeatX, id: number, g: Omit<GoalTold, 'came'>) {
    if (this.quiet || !this.runs) return
    const own = who.n === this.seat
    this.put(TO_ALL, (w) => w.u8(T.goal).u8(id).u16(g.play).u8(g.side).u32(g.k).u8(g.is).u8(g.by).u8(g.assist).f32(g.at.x).f32(g.at.y).f32(g.at.z).f32(g.speed), { as: own ? null : who.n, era: own ? 0 : this.era, story: true })
  }
  /** The match is decided, as this screen has seen it. */
  finishes() { if (this.runs) this.finishAll() }

  // ---- Going out -----------------------------------------------------------------------------

  private put(to: number, write: (w: Writer) => void, o: { as?: number | null; era?: number; open?: number | null; story?: boolean; low?: boolean }, what = '') {
    const as = o.as ?? null, era = o.era ?? 0, open = o.open ?? null, story = !!o.story, w = new Writer(64), most = LIMITS.event[this.host && this.info?.era === this.era ? 'host' : 'person']
    write(w)
    const b = w.bytes()
    // Alone nothing goes anywhere: it comes back in the next step, in the same order.
    if (this.solo) { if (this.sham && !o.low) this.waits.push({ n: this.reached + this.waits.length + 1, at: Math.round(this.ctx.time.now * 1000), from: 0, as, card: null, body: new Writer(b.length + 1).u8(0).raw(b).bytes() }); return }
    if (b.length + 1 > most) { this.refused++; throw new Error(`ctx.room.${what || 'send()'} has ${b.length} bytes of data, and ${most - 1} are allowed. Send less, or in several parts`) }
    // What happens in the same twentieth of a second for the same people goes into one message.
    const last = this.queue.at(-1)
    if (last && open === null && last.open === null && last.to === to && last.as === as && last.era === era && last.story === story && last.low === !!o.low && last.w.n + b.length <= most) { last.w.raw(b); return }
    if (this.queue.length > 400) { this.refused++; if (o.low) return }
    this.queue.push({ to, as, open, era, story, low: !!o.low, w: new Writer(128).u8(story ? 1 : 0).raw(b) })
  }
  private flushAt = 0
  private flush(now: number) {
    this.flushAt = now
    while (this.queue.length && this.allow(now)) { const q = this.queue.shift()!; if (q.low && this.queue.length > 12) continue; this.net(writeUp({ k: 'event', to: q.to, as: q.as, era: q.era, open: q.open, body: q.w.bytes() })) }
  }
  private send_() {
    const now = performance.now()
    // Before the match has begun the program throws everything away.
    if (now < this.begin) return
    if (now - this.flushAt >= TIMES.gather) this.flush(now)
    if (this.over_) return
    // The program says its clock with every packet once it knows that this game needs it.
    if (this.steps && !this.solo && now - this.beatAt > 1000 && (this.steps.told < 0 || this.clock() * 1000 - this.steps.told > 1000)) { this.beatAt = now; this.net(writeUp({ k: 'beat', body: new Uint8Array([1]) })) }
    if (this.host) this.leads(now)
    if (now >= this.stateAt) { const n = this.states(); this.stateAt = now + (n ? n > 1500 ? 100 : 1000 / 15 : 500) }
    if (now - this.scoreAt > TIMES.score) { this.scoreAt = now; this.say({ t: 'score', score: this.whole(), played: this.boot.hands() }) }
  }
  private whole() { return clamp(Math.floor(this.points()) + this.carried, 0, 1e9) }
  /** What only the host says: room.state, and who has gone or come. */
  private leads(now: number) {
    if (now - this.keepAt > 1000 / LIMITS.keep.perSecond) {
      const w = new Writer(256)
      this.keepAt = now
      try { w.value(this.state_, this.things_); const b = w.bytes(), text = b.join(); if (b.length > LIMITS.keep.host) throw new Error(`ctx.room.state has ${b.length} bytes, and ${LIMITS.keep.host} are allowed`); if (text !== this.kept && Object.keys(this.state_).length) { this.kept = text; this.net(writeUp({ k: 'keep', era: this.era, body: b })) } } catch (e) { this.refused++; this.boot.report(e, 'update') }
    }
    for (let n = 0; n < ROOM_MOST; n++) {
      const here = this.info!.people.some((p) => p.seat === n && (p.state === 'playing' || p.state === 'out')) || (this.as === 'last' && this.info!.people.some((p) => p.seat === n && p.state === 'away' && this.began.includes(n)))
      if (here === (this.joins.get(n) ?? false) || now - (this.asked.get(n) ?? -9999) < 3000) continue
      this.asked.set(n, now)
      this.put(TO_ALL, (w) => w.u8(T.seat).u8(this.era).u8(n).u8(here ? 1 : 0).u8(this.info!.people.find((p) => p.seat === n)?.side ?? this.all[n]?.side ?? n), { era: this.era, story: true })
    }
  }
  private keep(b: Uint8Array) {
    if (this.host) return
    const v = new Reader(b).value(this.things_)
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return
    for (const k of Object.keys(this.state_)) if (!(k in v)) delete this.state_[k]
    Object.assign(this.state_, v)
  }

  // ---- Where everybody is ------------------------------------------------------------------------

  /** Tells the others where my things are. Returns the bytes, 0 when nothing moves. */
  private states(): number {
    const mine = this.list.filter((s) => s.player && this.mine(s)), own = this.me
    if (!mine.includes(own) && own.player && this.mine(own)) mine.push(own)
    const w = new Writer(512).u32(Math.max(0, Math.round(this.ctx.time.now * 1000))).u32(this.whole()).u8(mine.length)
    let moves = this.fired !== this.shot_
    this.shot_ = this.fired
    for (const s of mine) { this.figure(w, s, s.player!); if (s.player!.velocity.lengthSq() > 0.01) moves = true }
    if (this.host) {
      const all = this.ctx.mobs.list.filter((m) => !m.dead && !m.seat && m.net), most = Math.floor((LIMITS.state.host - w.n - 2) / 21)
      const from = all.length > most ? (this.mobTurn = (this.mobTurn + most) % all.length) : 0, n = Math.min(all.length, most)
      w.u8(this.era).u8(Math.min(255, n))
      for (let i = 0; i < Math.min(255, n); i++) { const m = all[(from + i) % all.length]!; w.u32(m.net).i24(m.position.x * 100).i24(m.position.y * 100).i24(m.position.z * 100).i16(m.velocity.x * 100).i16(m.velocity.z * 100).u8(turn8(m.yaw)).u8(clamp(Math.ceil((m.health / m.maxHealth) * 255), 1, 255)); const b = m.body as Pose; w.u8(Math.round(clamp(b.crouch ?? 0) * 3) | ((b.raise ?? 0) & 3) << 2 | (Math.round(clamp(b.lean ?? 0, -1, 1) * 3) + 3) << 4).u8(Math.round(clamp(b.aimPitch ?? 0, -1.2, 1.2) * 100) + 128) }
      if (n) moves = true
      w.u8(this.balls.length)
      for (const b of this.balls) { b.pack(w); if (!b.held) moves = true }
    }
    const b = w.bytes()
    if (b.length > LIMITS.state[this.host ? 'host' : 'person']) { this.refused++; return b.length }
    this.net(writeUp({ k: 'state', body: b }))
    return moves ? b.length : 0
  }
  private mobTurn = 0; private shot_ = 0
  private figure(w: Writer, s: SeatX, p: Player) {
    const car = p instanceof Vehicle, own = p === this.own, f = p as any
    w.u8(s.n).u8(car ? 2 : 1).u8((p.grounded ? 1 : 0) | (p.dead ? 2 : 0) | (p.safe > 0 ? 4 : 0) | (f.crouching ? 8 : 0) | (f.wantDrift ? 16 : 0) | (s.down >= 0 ? 32 : 0))
    w.i24(p.position.x * 100).i24(p.position.y * 100).i24(p.position.z * 100).i16(p.velocity.x * 100).i16(p.velocity.y * 100).i16(p.velocity.z * 100).i16(angleDelta(0, turnOf(p)) * 10000)
    w.u8(clamp(Math.ceil((p.health / p.maxHealth) * 255), 0, 255))
    if (car) w.i16(f.speed * 100).u8(Math.round((f.throttle + 1) * 100)).u8(Math.round((f.turn + 1) * 100))
    else {
      const far = p as Remote, h = (!own && far.pose) || this.hands /* a player of the game itself has no arms to tell of */
      w.i16(p.pitch * 10000).u8(own ? this.fired : far.shots & 255).u8(own ? this.held & 255 : far.held & 255).u8((h.raise & 3) | (h.slide ? 4 : 0) | ((h.act & 3) << 3) | ((h.acts & 7) << 5))
    }
    w.u8(s.also.length)
    for (const k of s.also) { const v = f[k]; w.value(typeof v === 'number' ? (Number.isFinite(v) ? Math.fround(v) : 0) : !!v) }
  }
  private figures(r: Reader): Figure[] {
    const n = r.u8(), out: Figure[] = []
    for (let i = 0; i < n && !r.bad; i++) {
      const seat = r.u8(), kind = r.u8(), flags = r.u8(), p = new THREE.Vector3(r.i24() / 100, r.i24() / 100, r.i24() / 100), v = new THREE.Vector3(r.i16() / 100, r.i16() / 100, r.i16() / 100), yaw = r.i16() / 10000, a = r.u8(), b = r.i16(), c = r.u8(), d = r.u8(), e = kind === 1 ? r.u8() : 0, also: unknown[] = []
      const more = r.u8()
      for (let k = 0; k < more && !r.bad; k++) also.push(r.value())
      if (seat >= ROOM_MOST) r.bad = true
      out.push({ seat, kind, flags, p, v, yaw, a, b, c, d, e, also })
    }
    return out
  }
  /** Where others say they are. A seat is told only by whoever moves it. */
  private places(from: number, body: Uint8Array) {
    const r = new Reader(body), at = r.u32() / 1000, score = r.u32(), list = this.figures(r), now = this.ctx.time.now, sender = this.all[from]
    if (r.bad) { this.refused++; return }
    sender?.late.heard(clamp(now - at, 0, 3), at)
    // Points never get fewer, and an older figure can come behind the last word.
    if (sender) sender.points = Math.max(sender.points, score)
    for (const f of list) {
      const s = this.all[f.seat]
      if (!s) continue
      const lead = from === this.info?.host
      // Somebody who comes late gets the place of the computer he takes over.
      // And while the host drives for him, because his window was away, his own screen follows: he goes on from there and not from where he left.
      if (f.seat === this.seat) { if (lead && s.thing && !s.there && this.runs && !this.over_) { if (at > s.heard) { s.heard = at; this.set(s, s.thing, f, now - at) } } else if (s.heard === -2 && lead) { if (s.thing) { s.heard = at; this.set(s, s.thing, f, 0) } else if (this.own?.onPlaced) { s.heard = at; this.own.onPlaced(f.p) } } continue }
      if (f.seat !== from && !(lead && !s.there)) continue
      if (at <= s.heard || s.out && this.as === 'last') continue
      const p = s.thing ?? this.bodyFor(s)
      if (!p) { s.heard = at; continue }
      if (s.heard >= 0) this.moved[s.n]! += Math.min(reach(f.v), f.p.distanceTo(s.last))
      s.last.copy(f.p); s.heard = at
      if (s.thing) this.set(s, p, f, now - at); else this.walks(p as Remote, f, at)
    }
    if (r.more && from === this.info?.host) {
      this.herd(r, at, from)
      const n = r.more ? r.u8() : 0
      for (let i = 0; i < n && !r.bad; i++) { const m = SharedBall.skip(r); if (m && !r.bad) this.balls[i]?.settled(m) }
    }
  }
  private set(s: SeatX, p: Player, f: Figure, ago: number) {
    const o = (p as { model?: { object: THREE.Object3D } }).model?.object ?? p.body?.object ?? null, any = p as any
    if (o) { V.copy(o.position); Q.copy(o.quaternion) }
    p.position.copy(f.p); p.velocity.copy(f.v); p.yaw = f.yaw; p.grounded = !!(f.flags & 1); p.health = (f.a / 255) * p.maxHealth
    if (p instanceof Vehicle) { p.speed = f.b / 100; p.control(f.c / 100 - 1, f.d / 100 - 1, !!(f.flags & 16)) }
    s.also.forEach((k, i) => { const v = f.also[i]; if (typeof v === typeof any[k]) any[k] = v })
    any.placed?.(ago, this.ctx.time.now - ago)
    // The rest of the way until now, with the same steps as at home.
    const was = this.quiet, n = clamp(Math.round(ago / STEP), 0, 30)
    this.quiet = true
    try { for (let i = 0; i < n; i++) { p.tick(STEP); for (const b of this.balls) b.note(s, n - 1 - i) } } finally { this.quiet = was }
    if (!o || s.n === this.seat) return
    s.off.copy(V).sub(o.position); s.turn.copy(Q).multiply(W4.copy(o.quaternion).invert()); s.shift = 1
    if (s.off.length() > Math.max(6, 0.12 * f.v.length())) { s.off.set(0, 0, 0); s.shift = 0 } else this.drawn(s, o)
  }
  /** Draws a vehicle where it was a moment ago. The difference fades within a fifth of a second. */
  private drawn(s: SeatX, o: THREE.Object3D) { if (s.shift < 0.01) return; o.position.addScaledVector(s.off, s.shift); o.quaternion.premultiply(Q.identity().slerp(s.turn, s.shift)) }
  private walks(p: Remote, f: Figure, at: number) {
    p.seen = true
    p.track.add({ t: at, p: f.p, v: f.v, yaw: f.yaw, pitch: f.b / 10000, grounded: !!(f.flags & 1) })
    p.health = (f.a / 255) * p.maxHealth; p.safe = f.flags & 4 ? 0.2 : 0; p.body.crouch = f.flags & 8 ? 1 : 0
    if (p.foe && !p.dead) p.foe.health = Math.max(1, (f.a / 255) * p.foe.maxHealth)
    if (f.d !== p.held && f.d !== 255) { p.held = f.d; const kind = this.arms()[f.d]; if (kind) this.guard(() => this.arm(p, kind)) }
    p.pose.raise = f.e & 3; p.pose.slide = !!(f.e & 4)
    if (p.shots >= 0 && !p.dead) {
      // Several shots fit between two packets. They are shown when the picture of him has got there, so the flash is where his gun is.
      const n = (f.c - p.shots) & 255, from = Math.max(at - 0.15, p.told); for (let i = 0; i < n && n < 12; i++) p.due.push({ t: from + ((at - from) * (i + 1)) / n, act: -1 })
      if (f.e >> 5 !== p.pose.acts) p.due.push({ t: at, act: (f.e >> 3) & 3 })
    }
    p.pose.act = (f.e >> 3) & 3; p.pose.acts = f.e >> 5; p.shots = f.c; p.told = at
  }
  private herd(r: Reader, at: number, from: number) {
    r.u8()
    const n = r.u8(), lead = this.all[from]
    for (let i = 0; i < n && !r.bad; i++) {
      const net = r.u32(), p = new THREE.Vector3(r.i24() / 100, r.i24() / 100, r.i24() / 100), v = new THREE.Vector3(r.i16() / 100, 0, r.i16() / 100), yaw = (r.u8() / 256) * Math.PI * 2, share = r.u8() / 255, pose = r.u8(), pitch = (r.u8() - 128) / 100, m = this.things.get(net)
      if (r.bad || !(m instanceof Mob) || m.dead) continue
      m.track.add({ t: at, p, v, yaw, pitch, grounded: true }); m.from = lead ?? null
      const b = m.body as Pose; if (b.raise !== undefined) { b.crouch = (pose & 3) / 3; b.raise = (pose >> 2) & 3; b.lean = ((pose >> 4) - 3) / 3; b.aimPitch = pitch }
      // The hits themselves come one by one. This only helps when one of them was before my time.
      const h = share * m.maxHealth; if (Math.abs(h - m.health) > m.maxHealth * 0.02) { if ((m.off += 1) > 8) { m.health = h; m.off = 0 } } else m.off = 0
    }
  }

  // ---- Bodies of people on foot ------------------------------------------------------------------------

  private bodyFor(s: SeatX): Remote | null {
    const own = this.own
    if (s.far || !own || own instanceof Vehicle || s.n === this.seat || this.list.some((x) => x.thing === own)) return s.far
    const body = this.maker?.(s) ?? this.look.body?.(s) ?? humanoid({ look: 'trooper', height: own.height, colors: { trim: s.color, main: '#e9e2d6' } }), far = (s.far = new Remote(this.ctx, s, body, own)), role = s.powers
    if (this.format) { far.health = far.maxHealth = this.plain * (role?.health ?? 1); far.speedScale *= role?.speed ?? 1 }
    // Whoever plays against me is an enemy like any other: every weapon of a game finds and hits it.
    if (this.fights && (s.side !== this.me.side || this.format?.friendlyFire)) { this.making = true; let m: Mob; try { m = this.ctx.mobs.add({ body, at: far.position, kind: 'person', health: far.maxHealth, radius: own.radius, height: own.height, headshot: 1, linger: 1e9 }) } finally { this.making = false } m.seat = s; far.foe = m; m.puppet = () => true }
    else { this.ctx.scene.add(body.object); this.ctx.smooth(body.object) }
    this.look.dress?.(far)
    if (s.bot) { if (this.way === 'team' || this.solo && !this.sham) far.teleport(V.copy(own.position).add(W.set(Math.cos(s.n * 2.4) * 2, 0, Math.sin(s.n * 2.4) * 2))); else this.put_(s, far, this.ctx.time.now < 1) }
    // He stands where he begins until he is heard of.
    else if (this.homes_.length && this.ctx.time.now < 1) this.put_(s, far, true)
    // Until then his enemy body is not where the own one is, or a blow at the first moment would meet everybody.
    far.foe?.position.copy(s.bot || this.homes_.length && this.ctx.time.now < 1 ? far.position : V.set(9999, 0, 9999))
    return far
  }
  /** Puts somebody where he begins, or as far away from the others as he can come back. */
  private put_(s: SeatX, p: Player, first = false) {
    const own = this.again?.at?.(s), home = own ? toVec(own, new THREE.Vector3()).clone() : this.homes_.length && first ? this.homes_[s.n % this.homes_.length]!.at : this.farPlace(s), turn = this.homes_.find((h) => h.at === home)?.turn
    p.teleport(home, turn ?? Math.atan2((this.field?.x ?? 0) - home.x, (this.field?.z ?? 0) - home.z))
  }
  private fired = 0; private held = 255
  private arms() { return this.kinds ??= this.weapons() }
  private kinds: string[] | null = null
  /** Set by boot: the names of all weapons, and one for the hand of somebody else. */
  weapons: () => string[] = () => []; give: (kind: string) => Parameters<Character['hold']>[0] = () => null
  private arm(p: Remote, kind: string) { p.body.hold(this.give(kind)) }
  /** boot: the player holds something else now. */
  holds(kind: string, view: { kick?: (k?: number) => void; attack?: (o?: any) => number }) {
    if (this.solo) return
    this.takes_(kind)
    const { kick, attack } = view
    if (kick) view.kick = (k) => { this.fires(); kick.call(view, k) }
    if (attack) view.attack = (o) => { this.fires(); return attack.call(view, o) }
  }
  /** A look with weapons of its own says it with these three: what the player holds, every shot, and what else his hands do. */
  takes_(kind: string) { if (this.together) this.held = this.arms().indexOf(kind) }
  fires() { this.fired = (this.fired + 1) & 255 }
  does(what: Act) { this.hands.act = ACTS.indexOf(what); this.hands.acts = (this.hands.acts + 1) & 7 }
  /** One weapon of this game: its hardest single hit and its reach. Whoever claims more is not believed. */
  knows(hit: number, range: number) { const s = (this.strongest ??= { hit: 0, range: 0 }); s.hit = Math.max(s.hit, hit); s.range = Math.max(s.range, range) }
  /** Gives a computer the weapon with this name. */
  arms_(p: Remote, kind: string) { const i = this.arms().indexOf(kind); if (i < 0 || i === p.held) return; p.held = i; this.guard(() => this.arm(p, kind)) }
  /** Whoever is beaten lets go of what he holds, when the game lays it on the ground. He has it again when he comes back. */
  drops(seat: Seat<Player>) { const p = (seat as SeatX).far; if (p?.dead) { this.guard(() => p.body.hold(null)); p.bare = true } }
  nameOf(p: Remote) { return this.arms()[p.held] ?? null }
  /** Somebody does something else with his hands. */
  acted(p: Remote, what: number) { const a = ACTS[what]; if (a) this.look.acts?.(p, a, this.arms()[p.held] ?? '') }
  /** Somebody else fires. */
  shown(p: Remote, far: number) {
    if (this.look.shoots) { this.look.shoots(p, this.arms()[p.held] ?? ''); return }
    const { fx, audio } = this.ctx, kind = this.arms()[p.held] ?? 'rifle', from = W.copy(p.position).setY(p.position.y + p.height * 0.72).addScaledVector(p.forward, 0.7)
    if (['melee', 'sword', 'knife', 'axe', 'fists'].includes(kind)) { p.body.attack({ seconds: 0.4 }); audio.play('swing', { at: p.position }); return }
    fx.muzzle(from, p.forward)
    const hit = this.ctx.physics.raycast(from, p.forward, Math.max(8, far + 4), { layers: ['world', 'prop'] })
    fx.tracer(from, hit ? hit.point : V.copy(from).addScaledVector(p.forward, Math.max(8, far + 4)))
    audio.play(kind, { at: p.position })
  }
  /** The start that is farthest from everybody who could hurt this seat. */
  farPlace(s: SeatX): THREE.Vector3 {
    if (this.homes_.length) {
      // Out of sight before far away, and not always the same one.
      const foes = this.list.filter((x) => x !== s && x.side !== s.side && x.player && !x.player.dead && !x.out).map((x) => x.player!)
      let best = this.homes_[0]!.at, most = -Infinity
      for (const { at } of this.homes_) { const e = Math.min(60, ...foes.map((o) => o.position.distanceTo(at) * (this.ctx.physics.sees(V.copy(at).setY(at.y + 1.5), o.eye) ? 0.4 : 1))) + this.ctx.rng.next() * 14; if (e > most) { most = e; best = at } }
      return best
    }
    let best = this.begin_[0] ?? this.own?.position ?? new THREE.Vector3(), d = -1
    const others = this.list.filter((x) => x !== s && x.player && !x.player.dead && !x.out).map((x) => x.player!.position), all = [...this.begin_]
    for (let i = 0; i < 12; i++) { const p = this.ctx.navGrid?.point(this.ctx.rng); if (p) all.push(p.clone()) }
    if (all.length < 4 && this.field) for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2, x = this.field.x + Math.cos(a) * this.field.r * 0.6, z = this.field.z + Math.sin(a) * this.field.r * 0.6; all.push(new THREE.Vector3(x, Math.max(0, this.ctx.physics.groundAt(x, z, 60)), z)) }
    for (const p of all) { const e = Math.min(999, ...others.map((o) => o.distanceTo(p))); if (e > d) { d = e; best = p } }
    return best
  }

  // ---- Every step ------------------------------------------------------------------------------------------

  /** boot: after the own body has moved. */
  step(dt: number) {
    if (this.sham) for (const e of this.waits.splice(0)) this.apply(e)
    for (const s of this.list) {
      if (this.runs) s.late.step()
      const t = s.thing
      if (t && s.n !== this.seat) { const o = (t as { model?: { object: THREE.Object3D } }).model?.object; if (o) { o.visible = !s.gone; if (!this.mine(s)) { s.shift *= Math.exp(-9 * dt); this.drawn(s, o) } else s.shift = 0 } }
      if (!t && s.n !== this.seat) { this.bodyFor(s)?.show(dt) }
    }
    for (const b of this.balls) if (this.solo || this.runs) this.guard(() => b.step())
    const { time } = this.ctx
    if (this.turnOf && this.turnEnd && time.now >= this.turnEnd) { const s = this.turnOf; this.turnEnd = 0; if (this.mine(s)) this.emit('timeup', null, s, null) }
    if (!this.runs) return
    this.trace()
    if (this.solo) { this.alone_(dt); return }
    // For the room test: whoever is moved here counts here. A jump is a new place and no way.
    for (const s of this.list) if (s.player && this.mine(s)) { const p = s.player.position, d = p.distanceTo(s.last); if (d < Math.max(1.5, (1.6 * s.player.velocity.length()) / 60)) this.moved[s.n]! += d; s.last.copy(p) }
    this.lives(); this.ring(dt); this.aims(dt)
    const now = performance.now()
    for (const [id, w] of this.wishes) if (w.at < 0) { this.wishes.delete(id); const m = this.things.get(w.net); if (m instanceof Mob && !m.dead) this.put(TO_HOST, (x) => x.raw(w.w), {}) } else if (now - w.at > 4000) this.wishes.delete(id)
    for (const [id, o] of this.open) if (now > o.until) { this.open.delete(id); const s = this.all[o.seat]; if (s && this.as === 'last' && s.there && this.info?.people.some((p) => p.seat === s.n && p.state === 'playing')) s.lost += o.share }
    for (const [id, s] of this.shots) if (now > s.until) this.shots.delete(id)
    if (this.mends) this.team(dt)
    if (this.format) this.goals()
    this.ui?.step(this)
  }
  /** The last second of the own way. Whoever hits me has to have seen me somewhere on it. */
  private trail: { t: number; x: number; y: number; z: number }[] = []
  private trace() {
    const p = this.own, { now } = this.ctx.time, l = this.trail
    if (!p || p instanceof Vehicle || (l.length && now - l[l.length - 1]!.t < 0.03)) return
    l.push({ t: now, x: p.position.x, y: p.position.y, z: p.position.z }); if (l.length > 48) l.shift()
  }
  /** One step of a match against computers. */
  private alone_(dt: number) {
    if (!this.ctx.run.active) { this.look.ring?.(null, dt); this.ui?.quiet(); return }
    // A game with a ball has its own kick-off.
    if (this.list.length > 1 && !this.told && !this.balls.length) { this.told = true; this.ctx.hud.banner(this.as === 'last' ? 'Last one standing' : 'Everybody against everybody', `${this.list.length - 1} computers play against you`, 3.5) }
    this.lives(); this.ring(dt); this.ui?.step(this); this.ui?.frame(this)
    if (this.as !== 'last' || this.list.length < 2) return
    const left = this.machines, now = this.ctx.time.now
    if (this.me.out && !this.fell) this.fell = now
    if (this.me.out ? now - this.fell > 2.4 : !left) this.ctx.run.end({ title: this.me.out ? `Place ${this.placed || left + 1} of ${this.list.length}` : 'Last one standing' })
  }
  private told = false; private placed = 0
  /** Two vehicles touch. Each browser moves only its own. */
  bump(a: Vehicle, b: Vehicle) {
    const x = this.mine(a), y = this.mine(b)
    if (x && y) return Vehicle.collide(a, b)
    if (!x && !y) return
    const o = x ? b : a, p = V.copy(o.position), v = W.copy(o.velocity), s = o.speed
    Vehicle.collide(a, b)
    o.position.copy(p); o.velocity.copy(v); o.speed = s
  }

  // ---- Enemies ------------------------------------------------------------------------------------------------

  /** boot, mobs: runs fn as something the host's enemies do. */
  think<R>(fn: () => R): R { const was = this.thinking; this.thinking = this.together; try { return fn() } finally { this.thinking = was } }
  /** time.after, onHit and the like: what was started by an enemy stays the doing of an enemy. */
  bound<F extends ((...a: any[]) => any) | undefined>(fn: F): F {
    const { thinking, doer } = this
    if (!fn || this.solo || (!thinking && doer === undefined)) return fn
    return ((...a: any[]) => { const was = this.thinking, him = this.doer; this.thinking = thinking; this.doer = doer; try { return fn(...a) } finally { this.thinking = was; this.doer = him } }) as F
  }

  /** A number for a new enemy or pickup, the same on every screen. */
  number(thing: Mob | Pickup, what: string): number {
    if (this.solo) return ++this.item
    if (this.making) return 0
    if (!this.everywhere) { if (this.runs) this.boot.report(new Error(`${what} runs on one screen only. With others, make it in startRun, in ctx.waves, in room.on or in a function of room.shared`), 'update'); return 0 }
    const net = this.base + ++this.item
    this.things.set(net, thing)
    if (thing instanceof Mob) { thing.passing = !this.told_; this.actor(thing) }
    return net
  }
  /** What happens right now is told again to somebody who comes late. */
  private told_ = true
  /** The engine makes the body of another person, which every screen does for itself. */
  private making = false
  forget(net: number) { this.things.delete(net) }
  /** Mobs: the host has taken an enemy away that has not died. */
  took(m: Mob) { if (this.together && this.host && this.runs && !this.everywhere && !m.seat && this.things.has(m.net)) this.put(TO_ALL, (w) => w.u8(T.gone).u8(this.era).u32(m.net), { era: this.era, story: !m.passing }) }
  /** Whether what somebody takes is gone for everybody. */
  get shares() { return this.together && this.as !== 'race' }
  takes(p: Pickup) { this.put(TO_ALL, (w) => w.u8(T.take).u32(p.net), { story: true }) }
  /** Moves of an enemy's body that its brain asks for. */
  private actor(m: Mob) {
    m.lead(this.host || !this.runs)
    const body = m.body as any
    MOVES.forEach((name, i) => {
      const real = body[name] as ((...a: unknown[]) => unknown) | undefined
      if (!real) return
      body[name] = (...a: unknown[]) => { if (this.thinking && !this.inside && !this.quiet && !(this.look.shows && a[0] === 'shoot')) this.call(2, i, a, m.net); this.inside++; try { return real.apply(body, a.map((x) => (typeof x === 'function' ? this.bound(x as never) : typeof x === 'object' && x !== null && 'onHit' in x ? { ...x, onHit: this.bound((x as any).onHit), onEnd: this.bound((x as any).onEnd) } : x))) } finally { this.inside-- } }
    })
  }
  /**
   * Something an enemy does that a look shows with a function of its own: here at once with fn, on the other screens as a picture, look.shows[name].
   * Only small things travel: numbers, short names, vectors.
   */
  echo<R>(name: string, args: unknown[], m: Mob | null, fn: () => R): R {
    if (this.thinking && !this.inside && !this.quiet) this.call(3, 0, [name, ...args], m?.net ?? 0)
    this.inside++
    try { return fn() } finally { this.inside-- }
  }
  /** The same for something the player here does, like a throw: it is shown on every other screen, and there it can hurt only who is moved there. */
  act(name: string, args: unknown[], s: SeatX = this.me) { if (this.together && this.runs && !this.quiet && this.mine(s)) this.put(TO_ALL, (w) => w.u8(T.act).word(name).value(plain(args), this.things_), { as: s.n === this.seat ? null : s.n, era: s.n === this.seat ? 0 : this.era }) }
  /** Everybody who is here, the own body first. */
  get folk(): readonly Player[] { return this.people() }
  private people(): Player[] { const out: Player[] = []; if (this.own) out.push(this.own); for (const s of this.list) if (s.n !== this.seat && s.player && !s.gone) out.push(s.player); return out }
  /** Whom an enemy hunts: the nearest who lives. It keeps its choice until somebody is a good deal nearer. */
  target(m: Mob): Player | null {
    let best: Player | null = null, d = Infinity
    for (const p of this.people()) { if (p.dead || (p !== this.own && p instanceof Remote && !p.seen && !p.seat.bot)) continue; const e = Math.hypot(p.position.x - m.position.x, p.position.z - m.position.z) * (p === m.prey ? 0.7 : 1); if (e < d) { d = e; best = p } }
    return (m.prey = best)
  }
  /** Ways to one person. */
  grid(p: Player): Nav | null {
    const nav = this.ctx.navGrid
    if (!nav || p === this.own) return nav
    let g = this.grids.get(p)
    if (!g || g.of !== nav) this.grids.set(p, (g = nav.fork()))
    return g
  }
  /** Each step one person's ways, so eight cost no more than one. */
  private aims(dt: number) {
    if (!this.host || !this.ctx.navGrid) return
    const all = this.people().filter((p) => p !== this.own && !p.dead)
    if (all.length) { const p = all[this.gridTurn++ % all.length]!; this.grid(p)!.aim(p.position, dt * all.length) }
  }
  leadsTo(from: THREE.Vector3, x: number, z: number, out: THREE.Vector3) {
    for (const p of this.people()) if (Math.abs(p.position.x - x) + Math.abs(p.position.z - z) < 0.01) { const g = this.grid(p); if (g?.leads(p.position) && g.dir(from, V)) { out.copy(V); return true } }
    return false
  }

  /** A hit on an enemy in a room. Shown at once, counted by the host. Returns whether it is dead. */
  strike(m: Mob, amount: number, hit: HitInfo): boolean {
    if (this.quiet) return m.dead
    // In code that runs on every screen, only the one whose doing it is may count it.
    const { doer } = this
    if (doer !== undefined && !(doer === null ? this.host : this.all[doer] && this.mine(this.all[doer]!))) return m.dead
    const by = hit.by !== undefined ? hit.by : this.thinking ? null : doer === undefined ? this.seat : doer, me = by === this.seat
    if (me && !hit.silent) m.flinch(amount, hit)
    if (m.seat) { this.blow(m.seat, amount, { from: hit.from, knock: hit.knock, by }, hit); return false }
    const w = new Writer(40).u8(T.wish).u32(m.net); this.packHit(w, amount, hit, by)
    if (this.host) { const r = new Reader(w.bytes()); r.u8(); r.u32(); this.counted(m, this.unpackHit(r), by); return m.dead }
    const b = w.bytes()
    this.put(TO_HOST, (x) => x.raw(b), {})
    this.wishes.set(++this.marks + 0x10000, { at: performance.now(), net: m.net, w: b })
    return m.dead
  }
  private packHit(w: Writer, amount: number, h: HitInfo, by: number | null) {
    w.f32(amount).u8(by ?? 255).u8((h.crit ? 1 : 0) | (h.silent ? 2 : 0) | (h.from ? 4 : 0) | (h.point ? 8 : 0) | (h.knock !== undefined ? 16 : 0) | (h.cause ? 32 : 0))
    if (h.from) w.f32(h.from.x).f32(h.from.z)
    if (h.point) w.f32(h.point.x).f32(h.point.y).f32(h.point.z)
    if (h.knock !== undefined) w.f32(h.knock)
    if (h.cause) w.word(h.cause)
  }
  private unpackHit(r: Reader): { amount: number; hit: HitInfo; by: number | null } {
    const amount = clamp(r.f32(), 0, 1e6), b = r.u8(), f = r.u8(), hit: HitInfo = {}
    if (f & 1) hit.crit = true
    if (f & 2) hit.silent = true
    if (f & 4) hit.from = { x: r.f32(), z: r.f32() }
    if (f & 8) hit.point = new THREE.Vector3(r.f32(), r.f32(), r.f32())
    if (f & 16) hit.knock = clamp(r.f32(), -60, 60)
    if (f & 32) hit.cause = r.word()
    const by = b < ROOM_MOST ? b : null
    hit.by = by
    return { amount, hit, by }
  }
  private wished(r: Reader, e: Ev) {
    const net = r.u32(), h = this.unpackHit(r), m = this.things.get(net)
    if (r.bad || !this.host || !(m instanceof Mob) || m.seat) return
    // Whoever says it did it, or the host for a computer. What the blow itself says about that is not believed.
    h.hit.by = e.from
    this.counted(m, h, e.from)
  }
  /** Only the host: what a hit leaves of an enemy. Everybody hears of it, the host too, and acts then. */
  private counted(m: Mob, h: { amount: number; hit: HitInfo; by: number | null }, by: number | null) {
    if (m.dead || m.ledger <= 0) return
    let { amount } = h
    if (m.o.absorb) { const a = this.think(() => m.o.absorb!(m, amount, h.hit)); if (m.dead || !(a > 0)) return; amount = a }
    m.ledger -= amount
    const dead = m.ledger <= 0
    this.put(TO_ALL, (w) => { w.u8(dead ? T.dead : T.hit).u8(this.era).u32(m.net); this.packHit(w, amount, h.hit, by) }, { era: this.era, story: dead && !m.passing })
  }
  private struck(r: Reader, e: Ev, dead: boolean) {
    const ok = this.led(r, e), net = r.u32(), h = this.unpackHit(r), m = this.things.get(net)
    if (r.bad || !ok || !(m instanceof Mob) || m.dead) return
    for (const [id, w] of this.wishes) if (w.net === net) { this.wishes.delete(id); break }
    m.by = h.by; this.acting = h.by ?? null
    try { m.wound(dead ? Math.max(h.amount, m.health) : Math.min(h.amount, m.health - 0.01), h.hit, h.by === this.seat && !this.nobody) } finally { this.acting = undefined }
  }
  /** The waves of this run. Only the host counts down, and what comes of it is said to all. */
  readonly waves: { told(n: number, kind: string): void }[] = []
  wave(id: number, n: number, kind = '') { this.put(TO_ALL, (w) => w.u8(T.wave).u8(this.era).u8(id).u16(n).word(kind), { era: this.era, story: true }) }
  /** The next wave brings back who is down. */
  calls_() { for (const s of this.list) if (s.down >= 0 && this.mine(s)) this.back(s, 1) }

  // ---- Hits on people --------------------------------------------------------------------------------------------

  /** A blow for somebody else's body. His own browser decides whether it counts. */
  blow(s: SeatX, amount: number, o: HurtOptions & { by?: number | null }, h: HitInfo = {}) {
    if (this.format && typeof o.by === 'number') amount *= this.all[o.by]?.powers?.strength ?? 1
    if (this.solo && !this.sham) { if (!s.me && s.far && !s.far.dead) { s.far.health -= amount; s.far.body.play('hit'); if (s.far.health <= 0) s.far.fall() } return }
    if (this.quiet || !(amount > 0) || s.gone || s.out || s.player?.dead || (s.far && !s.far.seen && !this.mine(s))) return
    // Every screen runs this code, and each looks after its own body.
    if (this.doer !== undefined && !this.thinking && o.by === undefined) return
    const by = o.by ?? null, p = s.player, id = (this.blows = (this.blows + 1) & 0xffff), seen = p ? p.position : V.set(0, 0, 0)
    const at = Math.max(0, Math.round((this.ctx.time.now - (this.mine(s) ? 0 : this.lateOf(s))) * 1000))
    const write = (w: Writer) => { w.u8(T.blow).u8(s.n).u16(id).f32(amount).u8(by ?? 255).u8((o.from ? 1 : 0) | (h.crit ? 2 : 0)).u32(at).i24(seen.x * 100).i24(seen.y * 100).i24(seen.z * 100).f32(o.knock ?? 0); if (o.from) w.f32(o.from.x).f32(o.from.z) }
    if (this.mine(s)) { const w = new Writer(40); write(w); const r = new Reader(w.bytes()); r.u8(); this.blown(r, { n: 0, at: 0, from: this.seat, as: by === this.seat ? null : by, card: null, body: new Uint8Array() }); return }
    if (by === this.seat && s.there) this.open.set(id, { seat: s.n, share: amount / (p?.maxHealth || 100), until: performance.now() + 2500 })
    this.put(s.there ? s.n : TO_HOST, write, by !== null && by !== this.seat ? { as: by, era: this.era } : {})
  }
  private blown(r: Reader, e: Ev) {
    const n = r.u8(), id = r.u16(), amount = r.f32(), b = r.u8(), f = r.u8(), at = r.u32() / 1000, seen = new THREE.Vector3(r.i24() / 100, r.i24() / 100, r.i24() / 100), knock = clamp(r.f32(), 0, 30), from = f & 1 ? { x: r.f32(), z: r.f32() } : undefined, s = this.all[n]
    if (r.bad || !s || !this.mine(s)) return
    // Nobody hits in somebody else's name. Only the host speaks for enemies and computers.
    const who = e.as ?? e.from, by = b < ROOM_MOST ? who : null
    if (by === null && this.hosts.get(this.era) !== e.from && e.from !== this.seat) return
    // Friends cannot hurt each other, unless the creator wants it. No game does that, only a changed one.
    if (by !== null && by !== n && !this.format?.friendlyFire && (this.way === 'team' || this.all[by]?.side === s.side)) return
    if (by !== null && by !== n && e.n && !this.could(this.all[by] ?? null, s, amount, at, seen)) return
    const p = s.player
    let took = 0
    if (p && !p.dead && !s.out && this.fair(p, by, amount, at, seen, from, e.at / 1000)) {
      const was = p.health + p.shield
      if (p instanceof Remote) { if (p.safe <= 0) { const worn = Math.min(p.shield, amount); p.shield -= worn; p.health = Math.max(0, p.health - amount + worn); p.quiet_ = 0; if (by !== null && this.all[by]?.there) p.hitBy_ = by; p.body.play('hit'); if (p.foe) p.foe.health = Math.max(1, p.health); if (p.health <= 0) this.fall(s, by) } } else { this.killer = by; const him = this.doer; this.doer = undefined; try { p.hurt(amount, { from, knock: knock || undefined }) } finally { this.doer = him; this.killer = null } }
      took = Math.max(0, was - (p.health + p.shield))
    }
    if (by !== null && by !== this.seat && e.from !== this.seat) this.put(e.from, (w) => w.u8(T.answer).u16(id).f32(took), {})
  }
  private killer: number | null = null
  /**
   * What somebody aimed at on his screen he has hit, when it is at most 350 ms old. Later it only counts if I am still near
   * that place, so a slow connection is a burden for whoever has it. And nobody takes much more than one whole health a second.
   */
  private fair(p: Player, by: number | null, amount: number, at: number, seen: THREE.Vector3, from: { x: number; z: number } | undefined, came: number) {
    const { x, z } = p.position
    if (by === null) return from ? Math.hypot(x - from.x, z - from.z) <= Math.hypot(seen.x - from.x, seen.z - from.z) + 2 : Math.hypot(x - seen.x, z - seen.z) < 3
    // The picture may be 350 ms old. The word of it needs its own time to the program, up to 230 ms on a slow line, and the way from there to me is not his fault.
    if ((came || this.ctx.time.now) - at > 0.35 + 0.23 && p.position.distanceTo(seen) > 1.2) return false
    const key = `${by}>${this.seatOf(p)?.n}`
    let ok = this.wounds.get(key)
    if (!ok) this.wounds.set(key, (ok = meter(p.maxHealth, p.maxHealth * 1.25)))
    return ok(this.ms(), Math.min(amount, p.maxHealth))
  }
  /**
   * What the browser of the one who is hit can check by itself, once the weapons of the game are known: whoever hits lives, his weapon can hit
   * that hard and that far, I really was where he says he saw me, and no wall stands between the two places. So a changed browser cannot
   * beat people behind walls, on the other side of the map or all at once. What it can still do is aim without a mistake.
   */
  private could(who: SeatX | null, s: SeatX, amount: number, at: number, seen: THREE.Vector3): boolean {
    const w = this.strongest, me = s.player, from = who?.player
    if (!w || !me) return true
    if (!who || !from) return false
    const { now } = this.ctx.time, { physics } = this.ctx
    // His last bullet can come after his own end, as long as a packet needs.
    if (who.out ? now - (this.outs.get(who.n) ?? 0) / 1000 > 1.2 : who.down >= 0 && now - who.down > 1.2) return false
    if (amount > w.hit * (who.powers?.strength ?? 1) * 1.05 + 1) return false
    if (s.me && this.trail.length) {
      let near = Infinity
      for (const t of this.trail) if (Math.abs(t.t - at) < 0.35) near = Math.min(near, Math.hypot(t.x - seen.x, t.y - seen.y, t.z - seen.z))
      if (near > 2.6 && near < Infinity) return false
    }
    const ways = from instanceof Remote ? from.track.since(now - 1.2) : []
    if (!ways.length) ways.push(from.position)
    if (Math.min(...ways.map((p) => p.distanceTo(seen))) > w.range + 4) return false
    // Head, chest or knees, from any place he has been at a moment ago.
    for (let i = ways.length - 1; i >= 0; i -= 2) for (const y of [0.88, 0.6, 0.3]) if (physics.sees(V.copy(ways[i]!).setY(ways[i]!.y + from.height * 0.88), W.copy(seen).setY(seen.y + me.height * y))) return true
    for (const side of [-0.7, 0.7]) { const p = ways[ways.length - 1]!, dx = seen.x - p.x, dz = seen.z - p.z, l = Math.hypot(dx, dz) || 1; if (physics.sees(V.set(p.x - (dz / l) * side, p.y + from.height * 0.88, p.z + (dx / l) * side), W.copy(seen).setY(seen.y + me.height * 0.8))) return true }
    return false
  }

  // ---- Falling, getting up, being out -------------------------------------------------------------------------------

  /** players: the health of the own body is gone. True: the room looks after it. */
  dies(): boolean { if (!this.runs) return false; this.fall(this.me, this.killer); return true }
  private fall(s: SeatX, by: number | null) {
    // Until everybody has heard it, more of the same round may still hit him. It counts once.
    if (s.far) { const { now } = this.ctx.time; if (now - s.far.falls < 1.5 && now >= s.far.falls) return; s.far.falls = now }
    const what = this.fate(s)
    this.life(s, what, 0, by)
    if (s.n !== this.seat) return
    this.fell = this.ctx.time.now
    if (what === LIFE.down && this.comes(s)) this.respawn = this.ctx.time.now + this.rests
    if (what === LIFE.out) this.leaves(s)
    if (what === LIFE.out && this.as === 'race') { this.title ||= 'You are out'; this.boot.over('', []) }
  }
  /** The own part in it is over. */
  private leaves(s: SeatX) { s.out = true; this.placed = this.machines + 1; this.done(); const d = this.own?.onDeath; if (d) this.guard(d) }
  /** down: he comes back, or waits for a friend. out: until the end, or until the next round. */
  private fate(s: SeatX): number {
    if (this.again) return this.returns_(s) || this.waited(s) ? LIFE.down : LIFE.out
    if (this.way === 'team') return LIFE.down
    if (this.backs) return s.falls + 1 >= (this.format?.beaten.lives ?? Infinity) ? LIFE.out : LIFE.down
    return this.mends && this.list.some((o) => o !== s && o.side === s.side && this.stands(o)) ? LIFE.down : LIFE.out
  }
  private life(s: SeatX, what: number, share: number, by: number | null) { this.put(TO_ALL, (w) => w.u8(T.life).u8(s.n).u8(what).u8(Math.round(share * 255)).u8(by ?? 255), { as: s.n === this.seat ? null : s.n, era: s.n === this.seat ? 0 : this.era, story: true }) }
  private beat_ = new Set<number>()
  private lived(r: Reader, e: Ev) {
    const n = r.u8(), said = r.u8(), share = r.u8() / 255, b = r.u8(), s = this.all[n], by = b < ROOM_MOST ? this.all[b] ?? null : null
    // The rule of the game counts, in the order of everybody: what he held on to can be gone since he said it.
    const what = said === LIFE.down && this.again && s && !this.returns_(s) && !this.waited(s) ? LIFE.out : said
    // Everybody says it of himself, the host for computers. A friend may help somebody up.
    const him = this.all[e.as ?? e.from]
    if (r.bad || !s || ((e.as ?? e.from) !== n && !(what === LIFE.back && (this.way === 'team' || (this.mends && him?.side === s.side && this.stands(him) && !s.out && s.down >= 0))))) return
    const own = n === this.seat && !this.nobody, waits = what === LIFE.down && !this.comes(s) && this.way !== 'team'
    if (what !== said && own) { this.respawn = 0; this.leaves(s) }
    if (what === LIFE.back && this.again && s.out) return
    if (what === LIFE.back) { s.down = -1; s.help = 0; s.lost = 0; s.downBy = null; if (own) this.rise(share || 1); else if (s.far) { const p = s.far; p.rise(share || 1); if (p.bare) { p.bare = false; const kind = this.arms()[p.held]; if (kind) this.guard(() => this.arm(p, kind)) } if (s.bot && this.host && this.backs && !(share > 0 && share < 0.9)) { this.put_(s, s.far); s.far.safe = 2 } } return }
    // The word of the program that he is out can come first, so `s.out` does not say whether this was heard before.
    if (what === LIFE.out ? this.beat_.has(n) : s.down >= 0) return
    if (what === LIFE.out) { this.beat_.add(n); s.out = true; if (!this.outs.has(n)) this.outs.set(n, e.at) } else s.down = this.ctx.time.now
    if (this.format) s.lost = 0
    if (!own) { s.far?.fall(); if (what === LIFE.down && s.bot && this.host && this.comes(s)) this.ctx.time.after(this.rests, () => { if (s.down >= 0) this.life(s, LIFE.back, 1, null) }) }
    // Whoever lies on the ground is not beaten yet. When nobody gets him up, it counts for the one who brought him down.
    const foe = by && by !== s ? by : s.downBy === null ? null : this.all[s.downBy] ?? null, before = s.downBy !== null
    s.due = what === LIFE.down && this.comes(s)
    if (waits) { s.downBy = foe?.n ?? null; if (own) this.ctx.audio.play('hurt') } else {
      s.falls++; if (foe && foe.side !== s.side) foe.beats++
      // As the engine knows who beat whom, a game can count it.
      this.emit('beaten', foe?.n ?? null, s, null)
    }
    if (foe?.me && !s.me && !before && !this.quiet && !this.nobody) { this.ctx.hud.hitMarker('kill'); this.ctx.audio.play('kill', { volume: 0.9 }) }
    this.ui?.beaten(this, s, foe, waits)
  }
  /** The own body stands again. */
  private rise(share: number) {
    const p = this.own
    if (!p) return
    p.dead = false; p.enabled = true; p.health = p.maxHealth * share; p.safe = 2; this.respawn = 0; this.fell = 0
    p.body?.stop()
    // A friend gets him up where he lies.
    if (this.backs && share > 0.9) this.put_(this.me, p)
    this.ctx.hud.health(p.health, p.maxHealth); p.onRevive?.()
  }
  private back(s: SeatX, share: number) { if (s.down < 0) return; this.life(s, LIFE.back, share, null) }
  private lives() {
    const { now } = this.ctx.time
    if (this.respawn && now >= this.respawn) { this.respawn = now + 2; this.life(this.me, LIFE.back, 1, null) }
    // The host who should have brought this computer back has left.
    if (this.together && this.backs && this.host) for (const s of this.list) if (s.bot && !s.out && s.down >= 0 && (!this.again || s.due) && now - s.down > this.rests + 2 && now - s.said > 2) { s.said = now; this.life(s, LIFE.back, 1, null) }
  }
  /** What ends a match of a format besides the time, as far as every screen can see it. More than half of the people have to say so. */
  private goals() {
    const g = this.format!.goal
    // With goals of a ball the score knows when it is over.
    if (this.saidOver || !this.fights || this.scored) return
    const { standing } = this
    // Only computers were against us, and none of them stands any more. The program does not count them.
    if (this.as === 'last') { if (!this.me.out && this.easy && standing.length === 1 && standing[0] === this.me.side) this.finishAll(); return }
    if ((g.is === 'first' && this.sides.some((s) => this.tally(s) >= g.to)) || ((!this.backs || !!this.format!.beaten.lives) && this.list.length > 1 && standing.length < 2)) this.finishAll()
  }
  /** All people of the start are on one side. */
  private get easy() { return new Set(this.list.filter((s) => this.began.includes(s.n)).map((s) => s.side)).size < 2 }
  /** Somebody holds the key next to a friend who is down, or a computer stands with him. */
  helps(from: SeatX, to: SeatX, dt: number) {
    if (to.down < 0) return
    to.help += dt; to.helped = this.ctx.time.now
    if (to.help > HELP) { to.help = -3; this.put(TO_ALL, (w) => w.u8(T.life).u8(to.n).u8(LIFE.back).u8(102).u8(from.n), { as: from.n === this.seat ? null : from.n, era: from.n === this.seat ? 0 : this.era, story: true }) }
  }
  private team(dt: number) {
    const { time, input, run } = this.ctx, own = this.own
    let near: SeatX | null = null
    for (const s of this.list) {
      if (s.down < 0 || s.out || (this.again && s.due)) continue
      if (time.now - s.helped > 0.3 && s.help > 0) s.help = 0
      // Where the creator says that whoever is beaten is out, he lies there until a friend comes.
      if (this.way === 'team') { if (this.mine(s) && this.format?.beaten.then !== 'out' && time.now - s.down > BLEED) { s.down = time.now - BLEED + 2; this.life(s, LIFE.back, 0.4, null) } }
      else if (this.comes(s)) continue
      // Where the last side wins he is out when nobody comes, or when nobody of his side is left to come.
      else if (this.mine(s)) { if (time.now - s.said > 2 && (time.now - s.down > BLEED || !this.list.some((o) => o !== s && o.side === s.side && this.stands(o)))) { s.said = time.now; this.life(s, LIFE.out, 0, null); if (s.me) this.leaves(s) } }
      else if (time.now - s.down > BLEED + 6) s.lost += dt
      if (s !== this.me && this.mate(s) && own && !own.dead && s.player && s.player.position.distanceTo(own.position) < 2.2) near = s
    }
    this.ui?.near(near, input.touch)
    if (near && (input.down('interact') || (input.touch && !input.down('fire')))) this.helps(this.me, near, dt)
    if (this.way !== 'team' || this.again) return
    // All are down: the host ends it for everybody.
    const people = this.list.filter((s) => s.there)
    if (this.host && run.active && people.length && people.every((s) => s.down >= 0)) this.finishAll()
  }

  /** The ring of "last one standing": it is drawn, and whoever is outside loses health. */
  private ring(dt: number) {
    const z = this.zone
    if (!z) return
    const outside = (p: THREE.Vector3) => !this.field || Math.hypot(p.x - z.x, p.z - z.z) > z.r, hurt = (z.hurt * dt)
    for (const s of this.list) {
      const p = s.player
      if (!p || s.out || p.dead) continue
      if (s.n === this.seat) this.outside = hurt > 0 && outside(p.position)
      if (!outside(p.position) || !hurt) continue
      if (!this.mine(s)) { s.lost += hurt; continue }
      // Nobody gets better out there.
      ;(p as unknown as { quiet: number }).quiet = 0; if (p instanceof Remote) p.quiet_ = 0
      if (s.n === this.seat) { this.outside = true; p.health -= p.maxHealth * hurt; if ((this.hurtAt -= dt) <= 0) { this.hurtAt = 1; this.ctx.fx.tint(this.look.tint ?? '#b04be0', 0.35, 0.5) } if (p.health <= 0) p.die() } else { p.health -= p.maxHealth * hurt; if (p.health <= 0 && !p.dead) this.fall(s, null) }
    }
    if (this.field && !this.quiet) { if (this.look.ring) this.look.ring(z, dt); else this.draw(z) }
  }
  /** The player stands outside the ring. */
  outside = false
  private draw(z: Zone) {
    if (!this.wall) {
      this.wall = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 96, 1, true), new THREE.MeshBasicMaterial({ color: '#a24be8', transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }))
      this.mark = new THREE.Mesh(new THREE.RingGeometry(0.985, 1, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.5, depthWrite: false }))
      this.wall.frustumCulled = false; this.mark.frustumCulled = false; this.ctx.scene.add(this.wall, this.mark)
    }
    const y = Math.max(-20, this.ctx.physics.groundAt(z.x, z.z, 200)), r = Math.max(0.05, z.r)
    this.wall.position.set(z.x, y + 14, z.z); this.wall.scale.set(r, 40, r)
    this.mark!.position.set(z.next.x, y + 0.15, z.next.z); this.mark!.scale.setScalar(Math.max(0.05, z.next.r))
  }

  // ---- The end --------------------------------------------------------------------------------------------------------

  /** The last one who says it ends the match, and what is still waiting here would never arrive. */
  private done() { if (this.saidDone) return; this.saidDone = true; this.flush(performance.now()); this.say({ t: 'done' }) }
  private finishAll() { if (this.saidOver) return; this.saidOver = true; this.flush(performance.now()); this.say({ t: 'over', era: this.era }) }
  /** boot: the game says run.end(). Returns whether this player is through. */
  ends(o: Parameters<Run['end']>[0] = {}, facts: [string, string][]): boolean {
    if (this.quiet || !this.runs || this.over_) return false
    if (o.title) this.title = o.title
    if (facts.length) this.facts = facts
    // Nobody ends a "last" but the program, because the beaten themselves have to say so.
    if (this.as === 'last') return false
    if (this.way === 'team') { if (this.host && this.me.down < 0) this.finishAll(); return false }
    if (o.won !== undefined) this.victor = o.won
    if (this.as === 'race') {
      if (this.saidDone) return false
      this.homes.set(this.seat, { t: o.time ?? -1, score: this.whole() }); this.me.out = true
      this.put(TO_ALL, (w) => w.u8(T.home).f64(o.time ?? -1).u32(this.whole()), { story: true })
      this.done()
      return true
    }
    if (!this.saidOver) this.ended_ = performance.now()
    this.finishAll()
    return this.as === 'turns'
  }
  /** When this screen said that a duel is over. The other one agrees within seconds. If he never does, it ends without a winner instead of holding this one here. */
  private ended_ = 0
  /** The cards of somebody who comes back, until his game asks for them. */
  private had: (number | null)[][] | null = null; private wants = false
  /** A person who has a place at the end. Whoever leaves a duel has the second one. */
  private hasPlace(s: SeatX) { return s.there || !!this.joins.get(s.n) || s.stays }
  /** Who came where, for the people in it. 1 is the best, the same number is the same place, 0 is an empty seat. */
  private ranks(): number[] | null {
    const people = this.list.filter((s) => this.hasPlace(s)), out: number[] = Array(ROOM_MOST).fill(0)
    if (this.way === 'team') return null
    if ((this.format || this.scored) && this.as !== 'last' && (this.as !== 'turns' || this.victor === undefined)) return this.sideRanks(people, out)
    if (this.as === 'last') { for (const n of this.began) { const s = this.all[n]; out[n] = s && (s.lost > DOUBT.healths || this.denies(s)) && s.n !== this.seat ? 0 : 1 } return out }
    if (this.as === 'turns' && this.victor !== undefined) { for (const s of people) out[s.n] = this.victor === null ? 1 : (s.n === this.seat) === this.victor ? 1 : 2; return out }
    const timed = [...this.homes.values()].some((h) => h.t >= 0)
    const worth = (s: SeatX): [number, number] => { const h = this.homes.get(s.n); return timed ? h && h.t >= 0 ? [0, h.t] : [1, 0] : [0, -(h?.score ?? s.score)] }
    const w = people.map((s) => ({ s, v: worth(s) }))
    for (const a of w) out[a.s.n] = 1 + w.filter((b) => b.v[0] < a.v[0] || (b.v[0] === a.v[0] && b.v[1] < a.v[1])).length
    return out
  }
  /** The same with sides: everybody has the place of his side. At a finish only people count, elsewhere the computers of a side count for it, and none ever has a place. */
  private sideRanks(people: SeatX[], out: number[]) {
    const g = this.format?.goal ?? { is: 'most' as const }, worth = this.worth = new Map<number, number>()
    if (g.is === 'finish') {
      const home = (s: SeatX) => { const h = this.homes.get(s.n); return h && h.t >= 0 ? h.t : Infinity }, all = this.list.filter((s) => people.includes(s) || this.began.includes(s.n)), place = (s: SeatX) => all.filter((o) => home(o) < home(s)).length
      // all: whoever comes in as the third of eight brings his side six. Whoever does not arrive or leaves brings nothing, and a side with one driver less has no harm from it.
      for (const s of all) { const v = home(s) === Infinity ? 0 : g.counts === 'all' ? (all.length - place(s)) / all.filter((o) => o.side === s.side).length : 1 / Math.max(0.001, home(s)), was = worth.get(s.side) ?? 0; worth.set(s.side, g.counts === 'all' ? was + v : Math.max(was, v)) }
    } else for (const s of people) worth.set(s.side, this.scored?.worth(s.side) ?? this.tally(s.side))
    const those = [...new Set(people.map((s) => s.side))]
    // Nobody is at the finish: then nobody was first there, and nobody has a place.
    if (g.is === 'finish' && !those.some((o) => (worth.get(o) ?? 0) > 0)) return out
    for (const s of people) out[s.n] = 1 + those.filter((o) => (worth.get(o) ?? 0) > (worth.get(s.side) ?? 0)).length
    return out
  }
  /** What each side has reached, as sideRanks() has counted it. */
  private worth = new Map<number, number>()
  /** Rounds won by a side, with the last one. */
  private taken: ((side: number) => number) | null = null
  /** The places with what counted for them. */
  private standings(places: number[] | null): { title: string; table: Table } {
    const g = this.format?.goal, as = this.format?.sides.as, sided = as ? as === 'equal' && (this.format!.sides as { of: number }).of > 1 || as === 'uneven' : this.scored ? this.list.some((s) => this.list.some((o) => o !== s && o.side === s.side)) : this.as === 'last' && (this.given.room?.side ?? 1) > 1
    const timed = g?.is === 'finish' || [...this.homes.values()].some((h) => h.t >= 0), whole = g?.is === 'finish' && g.counts === 'all'
    const what: What = this.scored ? 'goals' : this.as === 'last' ? (this.taken ? 'rounds' : 'last') : this.as === 'race' && timed ? 'finish' : g && 'of' in g && g.of === 'beaten' ? 'beaten' : this.as === 'turns' && !this.list.some((s) => s.score) ? 'none' : 'points'
    const got = (s: SeatX) => {
      if (what === 'last' || what === 'rounds') { const at = this.outs.get(s.n); return at !== undefined ? at / 1000 : s.bot && s.out ? 0 : null }
      if (what === 'finish') { const h = this.homes.get(s.n); return h && h.t >= 0 ? h.t : s.bot ? s.came : null }
      return what === 'goals' ? s.goals : what === 'beaten' ? s.beats : this.homes.get(s.n)?.score ?? s.score
    }
    const all = this.list.filter((s) => this.hasPlace(s) || s.bot).map((s): Was => ({ n: s.n, side: s.side, name: s.name, color: s.color, me: s.n === this.seat, bot: !this.hasPlace(s), place: this.hasPlace(s) ? places?.[s.n] || null : null, got: got(s) }))
    const sum = whole && sided ? (side: number) => this.worth.get(side) ?? 0 : what === 'rounds' ? this.taken! : what === 'goals' ? (side: number) => this.scored!.of(side) : undefined
    // Rounds and places belong to sides, and where everybody plays for himself he is one.
    const table = tableOf(whole && sided ? 'places' : what, sum ? all.map((w) => ({ ...w, got: sided ? w.got : sum(w.side) })) : all, sided, (side) => this.sideName(side), sum)
    return { table, title: titleOf(what, all, places && cameIn(places, this.seat, sided ? (n) => this.all[n]?.side : null), table.above) }
  }
  /** What this screen shows. In "last" the site counts from what everybody has said of himself, and so does this. */
  private shows(says: number[] | null) {
    if (this.as !== 'last') return says
    const out: number[] = Array(ROOM_MOST).fill(0), rows = this.began.map((n) => ({ side: this.all[n]?.side ?? n, out: this.outs.get(n) ?? null }))
    let { places } = lastOf(rows)
    // Only computers were left against us, and they have won.
    if (this.format && this.easy && rows.every((r) => r.out !== null)) places = places.map(() => this.standing.length + 1)
    if ((this.format?.rounds.of ?? 1) > 1) {
      const last = [...new Set(rows.filter((_, i) => places[i] === 1).map((r) => r.side))], all = [...this.won, last.length === 1 ? last[0]! : null], wins = (side: number) => all.filter((w) => w === side).length, sides = [...new Set(rows.map((r) => r.side))]
      places = rows.map((r) => 1 + sides.filter((s) => wins(s) > wins(r.side)).length); this.taken = wins
    }
    this.began.forEach((n, i) => { out[n] = places[i]! })
    return out
  }
  private ended(match: number, why: OverWhy, places: number[] | null) {
    if (this.over_?.match === match) return
    if (!this.runs || match !== this.match) { this.say({ t: 'result', match, score: 0, says: null }); this.coming = false; return }
    this.read()
    // Whoever stays has won a duel, however the points stand: the site says so too. When it had not begun yet, nobody has.
    const left = why === 'gone' && this.as === 'turns' && this.victor === undefined ? this.list.find((s) => s.n !== this.seat && this.began.includes(s.n)) : undefined
    if (left) { this.title ||= `${left.name} has left`; if (this.ctx.time.now > 0) this.victor = true; else places ??= Array<number>(ROOM_MOST).fill(0) }
    // What all have counted is his, also when a chain still fell on his own screen.
    const says = this.quiet ? null : this.ranks(), shown = places ?? this.shows(says), score = Math.max(this.whole(), this.counter && !this.quiet ? this.me.score + this.carried : 0)
    this.say({ t: 'result', match, score, says: says && says.length === ROOM_MOST ? says : null, played: this.boot.hands() })
    this.over_ = { until: performance.now() + 1500, ...this.standings(shown), left: null, sent: false, match, places: shown, why }
    this.runs = false; this.steps?.release()
    this.boot.over(why === 'restart' && !this.title ? 'The match was stopped' : this.title || this.over_.title, this.facts)
  }
  /** Who has won comes first, and what the game says about its end stands under it. Without places only the game knows how it went. */
  private finish(o: NonNullable<Room['over_']>) { const own = this.title && o.places?.[this.seat] ? this.title : ''; this.ui?.result(own ? o.title : this.title || o.title, own, o.table, this.facts, this.info) }
  /** boot: what the game says at the end of its run. */
  note(facts: [string, string][]) { this.facts.push(...facts) }

  // ---- Watching ------------------------------------------------------------------------------------------------------

  /** boot: after the camera is set. Whoever is out sees the match over the shoulder of somebody who is still in it. */
  camera(dt: number) {
    // Three seconds are too short to look over a shoulder: then he sees the place where he fell.
    if (!this.runs || !this.own?.dead || this.backs && !this.me.out || this.ctx.time.now - this.fell < 1.5) { this.watched = null; return }
    const may = (s: SeatX | undefined) => s && s.n !== this.seat && s.player && !s.player.dead && !s.out && !s.gone
    // First the friends who are still in it.
    const own = !!this.format && this.list.some((s) => this.mate(s) && may(s)), ok = (s: SeatX | undefined) => may(s) && (!own || this.mate(s!))
    if (this.ctx.input.pressed('fire') || !ok(this.list[this.watch])) for (let i = 1; i <= this.list.length; i++) { const k = (this.watch + i) % this.list.length; if (ok(this.list[k])) { this.watch = k; break } }
    const s = this.list[this.watch], was = this.watched
    this.watched = ok(s) ? s! : null
    if (!this.watched) return
    this.ctx.fx.setLowHealth(0)
    const p = this.watched.player!, cam = this.ctx.camera
    // A third person turns with every step and every blow. The picture behind him follows slowly.
    this.behind = this.own instanceof ThirdPerson && was === this.watched ? dampAngle(this.behind, p.yaw, 1.2, dt) : p.yaw
    V.set(p.position.x - Math.sin(this.behind) * 4.2, p.position.y + p.height + 0.9, p.position.z - Math.cos(this.behind) * 4.2)
    // Not through a wall: then closer to him.
    W.set(p.position.x, p.position.y + p.height * 0.9, p.position.z); V.sub(W); const far = V.length(), wall = this.ctx.physics.raycast(W, V.normalize(), far, { layers: ['world'] })
    V.multiplyScalar(wall ? Math.max(0.6, wall.distance - 0.3) : far).add(W)
    if (V.distanceTo(cam.position) > 25) cam.position.copy(V); else cam.position.lerp(V, 1 - Math.exp(-7 * dt))
    cam.up.set(0, 1, 0); cam.lookAt(p.position.x, p.position.y + p.height * 0.8, p.position.z)
  }
  watched: SeatX | null = null; private behind = 0

  // ---- Cards --------------------------------------------------------------------------------------------------------------

  /** The cards were here before the game has asked. Now it has, and it gets them before anything else happens. */
  private deals() { const { had } = this; if (had && this.wants) { this.had = null; this.dealt(had) } }
  private dealt(piles: (number | null)[][] | null) {
    if (!piles) { this.boot.report(new Error('ctx.room.deal: the screens did not ask for the same piles'), 'update'); return }
    if (this.piles) return
    if (!this.runs || !this.wants) { this.had = piles; return }
    this.wants = false
    this.piles = piles.map((p) => p.map((n) => (n === null ? null : this.table[n] ?? null)))
    this.along(mix(this.seed, 0x7000, 0), null, () => this.guard(() => this.emit('dealt', this.piles, this.me, null)))
  }
  get whose() { return this.turnOf ? { seat: this.turnOf, left: this.turnEnd ? Math.max(0, this.turnEnd - this.ctx.time.now) : null } : null }

  // ---- Effects and sounds that others see too -------------------------------------------------------------------------------

  /** Makes fx, sounds and messages know the room. Only with others, so alone nothing changes. */
  private wrap() {
    const { fx, audio, hud, time } = this.ctx as unknown as { fx: any; audio: any; hud: any; time: any }
    FX.forEach((name, i) => {
      const real = fx[name].bind(fx)
      fx[name] = (...a: any[]) => {
        if (this.quiet || this.hushed) return
        if (name === 'shoot') return this.shoot(real, i, a[0])
        if (this.thinking && !this.inside) this.call(0, i, a)
        this.inside++
        try { return real(...a) } finally { this.inside-- }
      }
    })
    const play = audio.play.bind(audio)
    audio.play = (name: string, o: { at?: THREE.Vector3 } = {}) => { if (this.quiet || this.hushed) return; if (this.thinking && !this.inside && o.at) this.call(1, 0, [name, o]); return play(name, o) }
    for (const name of ['banner', 'toast', 'number', 'hitMarker', 'hurtFrom', 'countdown']) { const real = hud[name]?.bind(hud); if (real) hud[name] = (...a: unknown[]) => (this.quiet || this.hushed ? undefined : real(...a)) }
    for (const name of ['shake', 'tint', 'number']) { const real = fx[name].bind(fx); fx[name] = (...a: unknown[]) => (this.quiet || this.hushed ? undefined : real(...a)) }
    // Everybody has the same clock, so nobody can slow it down.
    time.slow = time.hitStop = () => {}
  }
  /** kind 0: an effect, 1: a sound, 2: a move of an enemy's body. */
  private call(kind: number, name: number, args: unknown[], net = 0) {
    if (!this.runs || !this.effects(performance.now())) return
    try { this.put(TO_ALL, (w) => { w.u8(T.call).u8(this.era).u8(kind).u8(name).u32(net).value(plain(args), this.things_) }, { era: this.era, low: true }) } catch { /* Something in it cannot travel. Then only the host sees it. */ }
  }
  private called(r: Reader, e: Ev) {
    const ok = this.led(r, e), kind = r.u8(), name = r.u8(), net = r.u32(), v = r.value(this.things_), { fx, audio } = this.ctx as unknown as { fx: any; audio: any }
    if (r.bad || !ok || !Array.isArray(v) || e.from === this.seat || this.quiet) return
    const a = v.map((x) => tame(x))
    // The thinking of the host has made it, so here it is only a picture.
    if (kind === 0 && FX[name]) { if (FX[name] === 'shoot') this.flies(a); else fx[FX[name]](...a) } else if (kind === 1 && typeof a[0] === 'string') audio.play(a[0], a[1] ?? {})
    else if (kind === 3 && typeof a[0] === 'string') { const m = this.things.get(net); this.inside++; try { this.look.shows?.[a[0]]?.(a.slice(1), m instanceof Mob && !m.dead ? m : null, null) } finally { this.inside-- } }
    else if (kind === 2 && MOVES[name]) { const m = this.things.get(net); if (m instanceof Mob && !m.dead) { this.inside++; try { (m.body as any)[MOVES[name]]?.(...a) } finally { this.inside-- } } }
  }
  /** A shot of an enemy flies on every screen, and each screen tests it against its own player only. So whoever steps aside in time is not hit. */
  private shoot(real: (o: any) => unknown, i: number, o: any) {
    if (!this.thinking || this.inside) return real(o)
    const id = (this.shotN = (this.shotN + 1) & 0xffff), onHit = this.bound(o.onHit), onEnd = this.bound(o.onEnd)
    if (onHit) this.shots.set(id, { until: performance.now() + (o.life ?? 4) * 1000 + 3000, hit: (n, at) => { const p = this.all[n]?.player; if (p) onHit({ owner: p, point: at.clone(), normal: new THREE.Vector3(0, 1, 0), distance: 0, tag: 'player', layer: 'player', collider: p.collider }) } })
    this.call(0, i, [{ from: o.from, dir: o.dir, speed: o.speed, radius: o.radius, color: o.color, gravity: o.gravity, life: o.life, bounce: o.bounce, trail: o.trail, id }])
    return real({ ...o, onEnd, onHit: onHit && ((h: any) => (h.owner instanceof Remote && h.owner.seat.there ? true : onHit(h))) })
  }
  private flies([o]: any[]) {
    if (!o || !(o.from instanceof THREE.Vector3) || !(o.dir instanceof THREE.Vector3)) return
    const id = Number(o.id) & 0xffff, own = this.own
    this.ctx.fx.shoot({ from: o.from, dir: o.dir, speed: o.speed, radius: o.radius, color: o.color, gravity: o.gravity, life: o.life, bounce: o.bounce, trail: o.trail, hits: ['player'], onHit: (h) => {
      if (h.owner !== own || !own) return true
      this.put(TO_HOST, (w) => w.u8(T.touch).u16(id).f32(h.point.x).f32(h.point.y).f32(h.point.z), {})
      return false
    } })
  }
}
const W4 = new THREE.Quaternion()
/** How a body stands, as far as it can. */
type Pose = { crouch?: number; raise?: number; lean?: number; aimPitch?: number }
/** Where somebody looks. A third person who does not aim stands as he walks, and his camera may look elsewhere. */
const turnOf = (p: Player) => (p instanceof ThirdPerson && !p.strafe ? p.facing : p.yaw)
const turn8 = (yaw: number) => ((Math.round((yaw / (Math.PI * 2)) * 256) % 256) + 256) % 256
/** What can travel of the arguments of an effect. */
const plain = (v: unknown, deep = 0): any => typeof v === 'function' || v === undefined || deep > 3 ? null : typeof v !== 'object' || v === null || v instanceof THREE.Vector3 || v instanceof THREE.Color ? v : Array.isArray(v) ? v.map((x) => plain(x, deep + 1))
  : v instanceof THREE.Object3D ? null : Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x !== 'function' && x !== undefined && !(x instanceof Mob) && !(x instanceof THREE.Object3D)).map(([k, x]) => [k, plain(x, deep + 1)]))
/** Numbers from somebody else: none of them may make this browser draw forever. */
const tame = (v: any, key = ''): any => typeof v === 'number' ? (key === 'count' ? clamp(v, 0, 80) : key === 'life' || key === 'seconds' ? clamp(v, 0, 20) : clamp(v, -1e5, 1e5)) : v === null ? undefined : typeof v !== 'object' || v instanceof THREE.Vector3 || v instanceof THREE.Color ? v : Array.isArray(v) ? v.map((x) => tame(x)) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, tame(x, k)]))
