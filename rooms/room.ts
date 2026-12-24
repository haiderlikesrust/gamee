import {
  factsKey, fitsRole, HOST_FIT, lastLength, lastOf, lastOver, lateInto, LIMITS, meter, personName, readUp, ROOM_MOST, sideOf, TIMES, TO_ALL, TO_HOST, writeDown,
  type CloseCode, type Deal, type DownItem, type Facts, type FromProgram, type Met, type OverWhy, type PersonState, type Receipt, type RoomCore, type RoomInfo, type RoomLine,
  type RoomMatch, type RoomOptions, type RoomPhase, type RoomWay, type Ticket, type ToProgram, type Up,
} from '../src/lib/rooms'
import type { Played } from '../src/lib/bridge'
import { shuffled } from './deal'

// One room: who sits where, when a match starts and ends, who is host, what goes to whom and in which order.
// No network, no clock and no chance of its own, so the program, the tests and the bench of the engine run the same lines.
//
// Everything that all screens must see in the same order happens in tick(): first the packets of the last 50 ms go out,
// then the room decides, then it says so. So a "room", "go", "over" or "dealt" stands at the same place between the
// events on every screen that is connected. `now` is a clock that only goes forward, in milliseconds.

type Bytes = Uint8Array<ArrayBuffer>
type Spec = Facts['ways'][number]

/** A better host takes over only after this. */
const BETTER = 5000
/** Seconds a connection can stand still and then deliver all of it at once. Nobody is put out for that. The program itself gives a silent one up after 15 s. */
const STALL = 16
/** The same for bytes: ten seconds of the most there may be are more than a game says in a minute. */
const STALL_BYTES = 10
/** Events that are kept besides LIMITS.log, because thousands of the smallest fill a megabyte too. EVENT: what one takes on top of its body. */
const MOST_LOG = 1500, EVENT = 250
/**
 * In these two nobody else can tell what somebody has missed, because the host does not carry it. So their events are kept
 * so long, however many there are: in "last" for the longest break and some seconds, in a duel all of them. A rival who
 * sends as much as he may cannot push him out like that. most: bytes, all in all.
 */
const KEPT = { last: TIMES.lastAway + 6000, turns: Infinity, most: 2 ** 21 } as const
/** Silent for longer than this, and then heard again: his connection had stood still. Longer than HOLE: it was gone. */
const QUIET = 1000, HOLE = 3000
/** Gone for longer than this when a match ends: nobody waits for what he has to say about it. */
const AWOL = 2 * TIMES.away
/** What he says so soon after that, he may have wanted to say all the time. */
const WOKE = 1000
/** The program needs so long to notice that a connection is dead. */
const NOTICED = TIMES.ping + TIMES.silent + 2000
/** So many matches can follow each other as fast as people press, then one in ten seconds. Each is remembered for an hour. */
const QUICK = 30
/** Rows of one receipt, see receiptSchema. */
const ROWS = ROOM_MOST * 3

/** One person in one match. All times on the clock of the match. */
interface Row {
  readonly run: string; readonly seat: number; readonly side: number; readonly in: number
  out: number | null; done: number | null; away: number; score: number; says: number[] | null
  /** What he did himself, and what of it he did before he loaded the page again: the new page counts from nothing. */
  played?: Played; before?: Played
  /** Milliseconds without a connection, all breaks together. */
  broken: number
  /** Has said that the match is over. Has sent his result. */
  vote: boolean; said: boolean
  /** Where he plays from, for votes. It is not in the receipt. */
  readonly from: string | null
}
function did(r: Row, now: Played | undefined) {
  if (!now) return
  const b = r.before, was = r.played
  if (was && (now.acts < was.acts - (b?.acts ?? 0) || now.of < was.of - (b?.of ?? 0))) r.before = was
  const add = r.before, sum = (k: keyof Played, most: number) => Math.min(most, now[k] + (add?.[k] ?? 0))
  r.played = { acts: sum('acts', 1e6), minutes: sum('minutes', 1440), of: sum('of', 1440) }
}
interface Sent { n: number; at: number; from: number; as: number | null; to: number; card: number | null; body: Bytes }
interface Match extends Spec {
  readonly n: number; readonly id: string; readonly facts: Facts; readonly seed: number
  /** Who is in it from the start. */
  readonly runs: string[]; readonly seats: number[]; readonly rows: Row[]
  start: number
  /** On the clock of the match: when it ends in any case, and whether the page shows that. */
  ends: number; timed: boolean
  over: { at: number; length: number; why: OverWhy } | null
  receipt: Receipt | null
  /** The number of the last event. */
  last: number
  /** Not sent yet, and what was sent, as far back as LIMITS.log allows. */
  queue: Sent[]; log: Sent[]; logBytes: number
  /** The newest room.state, how often it was sent, when, and whether it has changed since. */
  keep: Bytes | null; keeps: number; keepAt: number; keepNew: boolean
  piles: number[][] | null; dealt: number
  /** The host of a team says that it is over. Somebody was done, and that brought the end nearer. */
  called: boolean; hurried: boolean
}
/** A seat with somebody in it. */
interface Sat {
  readonly n: number; readonly p: string; readonly since: number
  ticket: Ticket
  line: RoomLine | null
  /** When his game last said something. A new connection counts as a word. */
  heard: number
  /** The same without the new connection. The last time he was silent for a while: from, to. */
  spoke: number; quiet: { from: number; to: number } | null
  /** Without a connection, or hidden, since. */
  gone: number | null; hid: number | null
  slow: boolean
  /** Has been host. */
  led: boolean
  /** His game stands with the newest "load". */
  ready: boolean
  /** He came back, and his game was open all the time. */
  open: boolean
  row: Row | null
  /** Gets the packets of this match. Has all of it, from the start or through a parcel. */
  sees: boolean; knows: boolean
  /** The era of the host that was asked for his parcel, and the part that comes next. */
  asked: number; part: number
  state: Bytes | null; keeps: number
  deal: string | null
  /** far: above it the connection is closed. A game stays well below. on: bytes that go on to the others. Above it states wait. */
  far: { all: Meter; texts: Meter; events: Meter; ways: Meter; person: Meter; host: Meter }; on: { person: Meter; host: Meter }
}
type Meter = ReturnType<typeof meter>

/** More than a RoomCore, for the program that is being stopped. */
export interface Room extends RoomCore {
  readonly game: string
  /** Begins nothing new. */
  rest(): void
  /** Ends the match that runs. Nobody has won it. */
  halt(now: number): void
  /** A match counts down or runs, or its receipt is not ready. */
  busy(): boolean
  /** Connected people. */
  people(): number
  /** This person has a seat here. sits: and is not beaten yet. */
  has(p: string): boolean
  sits(p: string): boolean
  /** One of matches(), without looking at the others. */
  one(id: string, now: number): RoomMatch | null
  /** Closes every connection. */
  shut(code: CloseCode): void
}

const keys = new WeakMap<Facts, string>()
const keyOf = (f: Facts) => { let k = keys.get(f); if (!k) keys.set(f, k = factsKey(f)); return k }
/** Whether so much more can go on now. A burst of a second is fine. */
const flow = (perSecond: number) => meter(perSecond)
/** Far above: a quarter more than allowed all the time, or `STALL` seconds at once. */
const flood = (perSecond: number, seconds: number = STALL) => meter(perSecond * 1.25, perSecond * seconds)

/** played: runs that have been in a match, with the time. The program gives the same list to all its rooms, so one run is in one match. */
export function createRoom({ code, met, first, now: born, random, id, played = new Map() }: RoomOptions & { played?: Map<string, number> }): Room {
  const game = first.game
  const seats: (Sat | null)[] = Array(ROOM_MOST).fill(null)
  /** Whoever sat here before and is gone. He hears that, and not that a link does not work. */
  const before = new Set<string>()
  let facts = first.facts, made = first.made, newer: Facts | null = null, way: RoomWay = first.way, load = 1, /** Friends have chosen another way while the results of the last match were still coming in. */ turned = false
  let phase: RoomPhase = 'waiting', host: number | null = null, era = 0, better: number | null = null
  /** The match that runs or was the last one, and all whose receipts somebody can still ask for. */
  let match: Match | null = null, count = 0
  const matches = new Map<string, Match>(), pace = meter(0.1, QUICK)
  /** Somebody has pressed Start. Since when enough people are here for a match. Since when nobody is connected. */
  let pressed = false, enough: number | null = null, empty: number | null = born
  let resting = false, shown = '', changed = false
  const roomBytes = flow(LIMITS.rate.room)

  const spec = (): Spec => facts.ways.find((w) => w.way === way) ?? facts.ways[0]!
  const all = () => seats.filter((s): s is Sat => s !== null)
  const running = () => (match && !match.over ? match : null)
  const clock = (m: Match, now: number) => Math.min(m.over?.length ?? m.ends, Math.max(0, Math.round(now - m.start)))
  /** Since when he is hidden or without a connection. */
  const awayFrom = (s: Sat) => (s.gone === null || s.hid === null ? s.gone ?? s.hid : Math.min(s.gone, s.hid))
  const isAway = (s: Sat, now: number) => { const from = awayFrom(s); return from !== null && now - from >= TIMES.away }
  /** Still plays: not beaten, not finished, not left. */
  const plays = (r: Row | null): r is Row => r !== null && r.done === null && r.out === null
  const fits = (s: Sat) => keyOf(s.ticket.facts) === keyOf(facts)
  /** Our site opens a run for each match, so a ticket is good for one. */
  const fresh = (s: Sat) => !played.has(s.ticket.id)
  const say = (s: Sat, m: FromProgram) => s.line?.text(m)
  const role = (s: Sat) => (s.n === host ? 'host' : 'person')

  // ---- What everybody sees ------------------------------------------------------------

  function stateOf(s: Sat, now: number): PersonState {
    if (isAway(s, now)) return 'away'
    if (running() && s.row) return !plays(s.row) ? 'out' : s.knows ? 'playing' : 'loading'
    return !s.ready ? 'loading' : running() ? 'watching' : 'here'
  }
  function left(now: number): number | null {
    // Nobody is ready although the time is up: it waits for people, and a clock that stands at 0 says nothing.
    const m = match, until = phase === 'waiting' ? (enough !== null && (met === 'open' || pressed) && now < enough + TIMES.load ? enough + TIMES.load : null)
      : phase === 'result' ? (met === 'open' && m?.over ? m.over.at + TIMES.result : null)
        : phase === 'countdown' ? m!.start : m!.timed ? m!.start + m!.ends : null
    return until === null ? null : Math.max(0, Math.round(until - now))
  }
  /** Tells everybody how the room looks, when that has changed. */
  function tell(now: number) {
    const look = `${phase} ${left(now) === null} ${host} ${era} ${count} ${all().map((s) => s.n + stateOf(s, now)).join()}`
    if (look === shown && !changed) return
    shown = look; changed = false
    const { as, most, side, bots } = match && !match.over ? match : spec()
    const people = all().map((s) => ({ seat: s.n, name: personName(s.n, s.ticket.animal), looks: s.ticket.looks, state: stateOf(s, now) }))
    for (const s of all()) say(s, { t: 'room', room: { seat: s.n, people, way, as, most, side, bots, phase, left: left(now), host, era: era || 1, match: count } satisfies RoomInfo })
  }

  // ---- Packets ---------------------------------------------------------------------------

  /** In pieces that fit into one frame. */
  function pack(s: Sat, at: number, items: DownItem[]) {
    let some: DownItem[] = [], size = 0
    const go = () => { if (some.length) s.line?.binary(writeDown({ clock: at, items: some })); some = []; size = 0 }
    for (const i of items) { if (size + i.body.length + 20 > LIMITS.frame) go(); some.push(i); size += i.body.length + 20 }
    go()
  }
  const forHim = (s: Sat, e: Sent) => e.to === TO_ALL || e.to === s.n || e.from === s.n
  const item = (e: Sent): DownItem => ({ k: 'event', from: e.from, as: e.as, n: e.n, at: e.at, card: e.card, body: e.body })

  /** What came in since the last time: all events in their order, then the newest state of everybody else. */
  function flush(now: number) {
    const m = running()
    if (!m) return
    const events = m.queue, states: { from: number; body: Bytes }[] = []
    m.queue = []
    for (const e of events) {
      if (e.to === TO_HOST) e.to = host ?? e.from
      m.log.push(e); m.logBytes += e.body.length
    }
    const keep = clock(m, now) - (m.as === 'last' || m.as === 'turns' ? KEPT[m.as] : 0)
    let old = 0
    for (let n = m.log.length; n > 0 && (m.logBytes > LIMITS.log || n > MOST_LOG) && (m.log[old]!.at < keep || m.logBytes + n * EVENT > KEPT.most); n--) m.logBytes -= m.log[old++]!.body.length
    if (old) m.log.splice(0, old)
    for (const s of all()) if (s.state && s.on[role(s)](now, s.state.length) && roomBytes(now, s.state.length)) { states.push({ from: s.n, body: s.state }); s.state = null }
    if (m.keepNew && now - m.keepAt >= 1000 / LIMITS.keep.perSecond) { m.keeps++; m.keepAt = now; m.keepNew = false }
    for (const s of all()) {
      if (!s.line || !s.sees) continue
      const behind = s.line.behind()
      if (behind > LIMITS.behind.close) { cut(s, 4009, now); continue }
      const items = events.filter((e) => forHim(s, e)).map(item)
      if (behind <= LIMITS.behind.skip) {
        for (const x of states) if (x.from !== s.n) items.push({ k: 'state', ...x })
        if (m.keep && s.keeps !== m.keeps && s.n !== host) { items.push({ k: 'keep', body: m.keep }); s.keeps = m.keeps }
      }
      if (items.length) pack(s, clock(m, now), items)
    }
  }

  // ---- Coming, going, being away ----------------------------------------------------------------

  const breakOf = (m: Match, s: Sat, r: Row, at: number) => { const from = awayFrom(s); return from === null ? 0 : Math.max(0, clock(m, at) - Math.max(r.in, clock(m, from))) }
  /** Everything about him is all right again. */
  function here(s: Sat, now: number) {
    const m = running(), r = s.row
    if (m && plays(r) && !spent(m, s, now)) {
      r.away += breakOf(m, s, r, now)
      if (s.gone !== null) r.broken += Math.max(0, now - Math.max(s.gone, m.start))
    }
    s.gone = s.hid = null
  }
  /** Nobody plays for him in a "last", and all his breaks count together. Too many: he was out when the last one began. */
  function spent(m: Match, s: Sat, now: number) {
    if (m.as !== 'last' || !plays(s.row) || s.gone === null || s.row.broken + now - Math.max(s.gone, m.start) <= TIMES.lastAway) return false
    mark(s, 'done', s.gone)
    return true
  }
  /** His part in the match ends at this moment. done: he is beaten or has finished. out: he has left for good. */
  function mark(s: Sat, how: 'done' | 'out', at: number) {
    const m = running(), r = s.row
    if (!m || !r || r[how] !== null) return
    const t = Math.max(r.in, r.done ?? 0, clock(m, at))
    if (plays(r)) r.away += breakOf(m, s, r, at)
    r[how] = t
    // Leaving is being beaten when nobody comes back.
    if (m.as === 'last') r.done ??= t
  }
  function free(s: Sat, at: number) {
    mark(s, 'out', at)
    seats[s.n] = null; changed = true
    before.add(s.p)
    if (before.size > 100) before.delete(before.values().next().value!)
  }
  function lose(s: Sat, at: number) { s.line = null; s.gone ??= at }
  /** His game says something. A hidden one is silent without anything being wrong. */
  function word(s: Sat, now: number) {
    if (s.hid === null && now - s.spoke > QUIET) s.quiet = { from: s.spoke, to: now }
    s.heard = s.spoke = now
  }
  /**
   * When he was beaten, in "last". Said right after a silence, it was somewhere in it, or a bad connection would be an
   * advantage in the second in which all fall. After a short one that is the moment in which the last of the others fell,
   * when that lies in it, so they share the place. After a long one it is the moment in which his connection was gone.
   */
  function fellAt(m: Match, s: Sat, now: number) {
    const { quiet } = s
    if (!quiet || now - quiet.to > WOKE) return now
    if (now - quiet.from > HOLE) return quiet.from
    const others = m.rows.flatMap((r) => (r.side !== s.row!.side && r.done !== null ? [m.start + r.done] : []))
    return others.length ? Math.min(now, Math.max(quiet.from, ...others)) : now
  }
  function cut(s: Sat, no: CloseCode, now: number) { const l = s.line; lose(s, now); l?.close(no) }

  function away(now: number) {
    const m = running()
    for (const s of all()) {
      const from = awayFrom(s)
      if (from === null) continue
      if (m) spent(m, s, now)
      const friends = met === 'link' && (phase === 'waiting' || phase === 'result')
      if (now - from > (friends ? TIMES.awayWaiting : TIMES.gone)) { const l = s.line; free(s, from); l?.close(4006) }
    }
    if (all().some((s) => s.line)) empty = null; else empty ??= now
  }

  // ---- The host -------------------------------------------------------------------------------------

  const good = (s: Sat) => !s.slow && s.line!.ping() <= HOST_FIT.ping
  function elect(now: number) {
    const m = running(), can = all().filter((s) => s.line && s.hid === null && (m ? s.knows && s.row && s.row.out === null : s.ready))
    const order = (a: Sat, b: Sat) => Number(good(b)) - Number(good(a)) || (good(a) ? a.since - b.since : Number(a.slow) - Number(b.slow) || a.line!.ping() - b.line!.ping()) || a.n - b.n
    const old = can.find((s) => s.n === host), heard = (s: Sat) => now - s.heard <= TIMES.hostSilent
    // Before the start, and in a quiet game, nobody says anything for a while. Then the host is as good as the others.
    const silent = m && old && now - m.start > TIMES.hostSilent && !heard(old) ? can.filter(heard) : []
    const best = (silent.length ? silent : can).toSorted(order)[0]
    if (old && !silent.length) {
      if (good(old) || !best || !good(best)) { better = null; return }
      if (now - (better ??= now) < BETTER) return
    }
    if (best?.n === host) return
    host = best?.n ?? null; better = null
    if (best) { best.led = true; era = (era % 255) + 1 }
  }

  // ---- A match ------------------------------------------------------------------------------------------

  /** So many people a match needs. Strangers do not start again alone: against computers only nobody can win anything. */
  function least() {
    const { as, side, bots } = spec()
    return as === 'last' ? side + 1 : (as === 'turns' && !bots) || (met === 'open' && count > 0) ? 2 : 1
  }
  function take(next: Facts) {
    facts = next; newer = null
    if (!facts.ways.some((w) => w.way === way)) way = facts.ways[0]!.way
    reload()
  }
  function reload() {
    load++; changed = true; turned = false
    for (const s of all()) { s.ready = s.open = false; say(s, { t: 'load', load, facts, way }) }
  }

  /** Between two matches: whether the next one can start. */
  function wait(now: number) {
    // Until everybody has said how it ended, he keeps the game that knows it.
    if (match && !match.receipt) return
    if (newer) take(newer)
    if (turned) { turned = false; reload() }
    if (phase === 'result' && met === 'open' && now >= match!.over!.at + TIMES.result) phase = 'waiting'
    const there = all().filter((s) => s.line && !isAway(s, now)).toSorted((a, b) => a.since - b.since).slice(0, spec().most)
    // The clock of the site went back, so what it says now looks older than what this room has. All agree, so it is true.
    if (enough !== null && now >= enough + TIMES.load && there.length && !there.some(fits)) take(there.toSorted((a, b) => b.ticket.made - a.ticket.made)[0]!.ticket.facts)
    if (resting || there.length < least()) { enough = null; pressed = false; return }
    if (phase === 'result' && !pressed && met === 'open') { enough ??= match!.over!.at; return }
    if (met === 'link' && !pressed) { enough = null; return }
    enough ??= now
    // A page that has got no new ticket is waited for like one that still loads. A game that was switched off comes to rest like this.
    const set = there.filter((s) => s.ready && fresh(s) && fits(s))
    if (set.length >= least() && (set.length === there.length || now >= enough + TIMES.load) && pace(now)) begin(set.toSorted((a, b) => a.n - b.n), now)
  }

  function begin(set: Sat[], now: number) {
    const w = spec(), minutes = facts.settings.minutes, alone = set.length === 1
    const start = now + (alone ? TIMES.countdownAlone : met === 'open' && way === 'versus' ? TIMES.countdownPrize : TIMES.countdown)
    const m: Match = {
      ...w, n: ++count, id: id(), facts, seed: Math.floor(random() * 0x1_0000_0000), runs: set.map((s) => s.ticket.id), seats: set.map((s) => s.n), rows: [], start,
      ends: w.as === 'last' ? lastLength(minutes) + TIMES.lastEnd : minutes > 0 ? (minutes + 1) * 60_000 : TIMES.match, timed: w.as === 'last' || minutes > 0,
      over: null, receipt: null, last: 0, queue: [], log: [], logBytes: 0, keep: null, keeps: 0, keepAt: -Infinity, keepNew: false, piles: null, dealt: 0, called: false, hurried: false,
    }
    match = m; matches.set(m.id, m); phase = 'countdown'; pressed = false; enough = null
    for (const s of all()) { s.row = s.state = s.deal = null; s.sees = s.knows = false; s.asked = s.part = s.keeps = 0 }
    set.forEach((s, i) => { s.row = rowOf(s, m, 0, i, now); s.sees = s.knows = s.open = true })
    elect(now)
    tell(now)
    for (const s of set) { say(s, go(m, now)); say(s, { t: 'ask', what: 'start', match: m.id }) }
  }
  const rowOf = (s: Sat, m: Match, at: number, i: number, now: number): Row => {
    const r: Row = { run: s.ticket.id, seat: s.n, side: m.as === 'last' ? sideOf(i, m.side) : s.n, in: at, out: null, done: null, away: 0, score: 0, says: null, broken: 0, vote: false, said: false, from: s.ticket.a }
    m.rows.push(r); played.set(r.run, now)
    return r
  }
  /** Again for somebody who comes back: the first time it was lost with his connection, or his question to our site was. */
  const askStart = (m: Match, s: Sat) => { if (s.row) say(s, { t: 'ask', what: 'start', match: m.id }) }
  const go = (m: Match, now: number): FromProgram => ({ t: 'go', match: m.n, seed: m.seed, in: Math.round(m.start - now), seats: m.seats })

  /** Whether the match is over. */
  function judge(m: Match, now: number): OverWhy | null {
    const at = clock(m, now), { rows } = m, there = rows.filter((r) => r.out === null)
    if (phase === 'countdown') {
      if (there.length >= Math.min(m.rows.length, least())) return null
      m.start = now
      return 'gone'
    }
    if (m.as === 'last') {
      const outs = rows.map((r) => ({ side: r.side, out: r.done ?? r.out }))
      return lastOver(outs, at) && stands(m, lastOf(outs).since! + TIMES.tie, now) ? 'last' : at >= m.ends ? 'time' : null
    }
    if (!there.length) return 'gone'
    // The one who stays has won. If his connection is gone as well, nobody has: both were gone, and it only shows later.
    if (m.as === 'turns' && rows.length > 1 && there.length < 2) return all().some((s) => s.row === there[0] && !s.line) && at < m.ends ? null : 'gone'
    if (there.every((r) => r.done !== null)) return 'done'
    // Nobody is left who has the match on his screen, so nobody can go on with it.
    if (!all().some((s) => s.knows && s.row)) return 'gone'
    // Somebody who is away counts too, or the other one of two could end it in the second in which he is ahead. After a minute he is out.
    if (m.way === 'team' ? m.called : agree(there)) return 'host'
    // Against a computer nothing is at stake. A person who comes is the better rival.
    if (m.as === 'turns' && rows.length === 1 && all().some((s) => !s.row && s.line && s.ready && fresh(s) && fits(s) && !isAway(s, now))) return 'joined'
    return at >= m.ends ? 'time' : null
  }
  /**
   * Whether somebody of the last side is really there, heard after `from`. When all connections break in the same moment,
   * the program notices one after the other, and the last one it notices has not won. Neither has somebody who pulled his
   * cable just before the other one fell. He is back in time, or he was out when it broke. After that the match ends.
   */
  function stands(m: Match, from: number, now: number) {
    const last = all().filter((s) => plays(s.row))
    return !last.length || last.some((s) => s.line && (s.hid !== null || clock(m, s.spoke) >= from || now - s.heard > NOTICED))
  }
  /** More than half say that it is over. Among strangers all who sit behind one connection have one vote, or two windows would outvote a third person. */
  function agree(there: Row[]) {
    const votes = new Map<string, boolean>()
    for (const r of there) { const who = met === 'open' && r.from !== null ? `from ${r.from}` : r.run; votes.set(who, (votes.get(who) ?? true) && r.vote) }
    return [...votes.values()].filter(Boolean).length * 2 > votes.size
  }
  function end(m: Match, why: OverWhy, now: number) {
    const length = Math.max(1, clock(m, now))
    for (const s of all()) if (plays(s.row)) s.row.away += breakOf(m, s, s.row, now)
    m.over = { at: Math.min(now, m.start + m.ends), length, why }
    m.queue = []; m.keep = m.piles = null
    // Whoever is owed the last seconds gets them when he is back, or he would say something wrong about who has won.
    if (!all().some((s) => !s.line && owes(m, s))) m.log = []
    phase = why === 'joined' ? 'waiting' : 'result'
    if (why === 'joined') pressed = true
    for (const s of all()) { if (s.sees) say(s, { t: 'over', match: m.n, why }); if (s.line) s.sees = s.knows = false; s.state = null }
  }

  /** Whoever is ready and not in the picture yet gets the match: from what the program still has, or from the host. */
  function admit(m: Match, now: number) {
    const at = clock(m, now), complete = (m.log[0]?.n ?? m.last + 1) === 1
    for (const s of all()) {
      if (s.knows || !s.line || !s.ready) continue
      // He was in it all the time, and only the start or his page got lost. Moves are all a game with turns consists of.
      if (plays(s.row) && complete && (s.open || m.as === 'turns')) {
        s.sees = s.knows = true; s.keeps = 0
        say(s, go(m, now)); askStart(m, s); hand(m, s, 0)
        // A parcel without parts: none will come, because here is everything from the first event on.
        pack(s, at, [{ k: 'parcel', part: 0, parts: 0, body: new Uint8Array() }, ...m.log.filter((e) => forHim(s, e)).map(item)])
        continue
      }
      if (plays(s.row) && (m.as === 'last' || m.as === 'turns')) mark(s, 'done', now)
      if (phase !== 'match' || host === null || s.asked === era) continue
      if (!s.sees) { s.sees = true; s.keeps = 0; say(s, go(m, now)); askStart(m, s) }
      s.asked = era; s.part = 0
      say(seats[host]!, { t: 'need', seat: s.n })
    }
  }
  /** Whether a new person can play in the match that runs. */
  function lets(m: Match, s: { ticket: Ticket }) {
    const into = lateInto(m.way, m.as), there = m.rows.filter((r) => r.out === null)
    return !resting && m.rows.length < ROWS && there.length < m.most && keyOf(s.ticket.facts) === keyOf(m.facts)
      && (into === 'now' || (into === 'seat' && m.bots && m.rows.every((r) => r.done === null)))
  }

  /**
   * Whether his answer is still missing. In a race of two the screen of the one who has lost is the only witness, so
   * somebody whose connection was gone just before the end is waited for as well. A "last" needs nobody's answer.
   */
  const owes = (m: Match, s: Sat) => s.row !== null && !s.row.said && (s.line !== null || (m.as !== 'last' && s.row.out === null && s.gone !== null && m.over!.at - s.gone <= AWOL))
  /** The receipt, as soon as everybody has said his result, or after TIMES.results. */
  function finish(now: number) {
    const m = match
    if (m?.over && !m.receipt && (now >= m.over.at + TIMES.results || !all().some((s) => owes(m, s)))) {
      m.log = []
      const { length, why } = m.over
      // A duel that one of them ended by being done: the other screen had not finished, so it is no witness of who has won. Else he would say it in the second in which he is ahead.
      const early = m.as === 'turns' && m.hurried && why === 'time'
      m.receipt = { ...about(m), length, why, seats: m.rows.map(({ broken: _, from: _from, vote, said: _said, before: _before, ...r }) => ({ ...r, away: Math.min(r.away, length), says: early && r.done === null && !vote ? null : r.says })) }
      for (const s of all()) say(s, { t: 'ask', what: 'end', match: m.id })
    }
    const oldest = matches.values().next().value
    if (oldest?.over && now - oldest.over.at > TIMES.receipt) matches.delete(oldest.id)
  }
  const known = (m: Match | undefined, now: number): RoomMatch | null => {
    if (!m || (m.over && now - m.over.at > TIMES.receipt)) return null
    const ms = (n: number) => Math.max(0, Math.round(n))
    return {
      ...about(m), runs: m.runs, receipt: m.receipt,
      ...(m.receipt ? { phase: 'over', ms: ms(now - m.over!.at) } : now < m.start ? { phase: 'countdown', ms: ms(m.start - now) } : { phase: 'match', ms: ms(now - m.start) }),
    }
  }
  const about = (m: Match) => ({ id: m.id, game, version: m.facts.version, way: m.way, as: m.as, side: m.side, met })

  // ---- Cards ----------------------------------------------------------------------------------------------

  /** Whose pile is whose: first the people from the start, then the other seats in their order, which is how computers are seated. */
  const pileOf = (m: Match, seat: number) => { const i = m.seats.indexOf(seat); return i >= 0 ? i : m.seats.length + seat - m.seats.filter((x) => x < seat).length }
  /** Everybody has asked for the same: dealt. For something else: nothing is. */
  function deal(m: Match) {
    const those = all().filter((s) => s.row && s.row.out === null && s.knows)
    if (!those.length || !those.every((s) => s.deal)) return
    const same = those.every((s) => s.deal === those[0]!.deal), wish = JSON.parse(those[0]!.deal!) as Deal
    m.piles = same && wish.piles.length >= those.length ? shuffled(wish, random) : null
    m.dealt = m.last
    for (const s of those) { s.deal = null; if (m.piles) hand(m, s, 0); else say(s, { t: 'dealt', piles: null }) }
  }
  /** Again for somebody who was gone, unless he has seen a later event. The host also gets the piles of computers, because he thinks for them. */
  function hand(m: Match, s: Sat, seen: number) {
    if (!m.piles || seen > m.dealt) return
    const taken = new Set(m.rows.map((r) => pileOf(m, r.seat)))
    say(s, { t: 'dealt', piles: m.piles.map((p, i) => (i === pileOf(m, s.n) || (s.n === host && !taken.has(i)) ? p : p.map(() => null))) })
  }

  // ---- What a page sends --------------------------------------------------------------------------------------

  /** Nobody can write who he is: the seat comes from the connection. */
  function hear(s: Sat, m: Match, up: Up, now: number) {
    // Somebody who was host sends what only a host may until he hears that he is none any more, and with a bad connection that takes long. It is dropped. From anybody else it is no mistake.
    if (!fitsRole(up, s.n === host)) { if (!s.led || !fitsRole(up, true)) cut(s, 4002, now); return }
    const asHost = s.n === host && 'era' in up && up.era === era
    if (up.k === 'state') { s.state = up.body; return }
    if (up.k === 'keep') { if (asHost) { m.keep = up.body; m.keepNew = true } return }
    if (up.k === 'parcel') { if (asHost) parcel(m, up, now); return }
    if (up.era !== 0 && !asHost) return
    // Whoever is beaten can hit nobody any more. His last words may still be on their way, and as the host he goes on for the computers.
    if (m.as === 'last' && up.era === 0 && s.row!.done !== null && clock(m, now) > s.row!.done + TIMES.tie) return
    if (up.as !== null) {
      // A computer has no connection. The host speaks for it, never for a person who is here.
      const other = seats[up.as]
      if (!asHost || (other?.row && other.row.out === null && (m.as === 'last' || !isAway(other, now)))) return
    }
    if (!s.far.events(now) || !s.far[role(s)](now, up.body.length)) return cut(s, 4008, now)
    s.on[role(s)](now, up.body.length); roomBytes(now, up.body.length)
    const card = up.open === null ? null : m.piles?.[pileOf(m, up.as ?? s.n)]?.[up.open] ?? null
    // A card of somebody else's pile is shown to all or to nobody. Else the host could look through the pile of a rival who is away for a moment.
    m.queue.push({ n: ++m.last, at: clock(m, now), from: s.n, as: up.as, to: card !== null && up.as !== null ? TO_ALL : up.to, card, body: up.body })
  }
  function parcel(m: Match, up: Extract<Up, { k: 'parcel' }>, now: number) {
    const s = seats[up.to]
    if (!s?.line || !s.sees || s.knows || s.asked !== era || up.part !== s.part) return
    pack(s, clock(m, now), [{ k: 'parcel', part: up.part, parts: up.parts, body: up.body }])
    if (++s.part < up.parts) return
    s.knows = true
    if (!s.row && fresh(s) && lets(m, s)) s.row = rowOf(s, m, clock(m, now), 0, now)
    changed = true
  }

  /** A fresh ticket. The newest facts count, not the highest version, so taking a version down works too. */
  function renew(s: Sat | null | undefined, ticket: Ticket, now: number): boolean {
    // The site opens a run for one sort of room, and in the other sort it is worth nothing.
    if (!s || ticket.game !== game || ticket.p !== s.p || ticket.met !== met) return false
    s.ticket = ticket; s.heard = now; changed = true
    if (ticket.made > made) {
      made = ticket.made
      newer = keyOf(ticket.facts) === keyOf(facts) ? null : ticket.facts
      if (newer && !running() && !(match && !match.receipt)) take(newer)
    }
    return true
  }

  return {
    code, met, game,
    enter(ticket, line, now, back) {
      if (ticket.game !== game) return { no: 4003 }
      if (ticket.met !== met) return { no: met === 'open' ? 4005 : 4003 }
      let s = seats.find((x) => x?.p === ticket.p) ?? null
      if (s) {
        // The newer window gets the seat. Nobody saves time by being silent and coming back over a new connection.
        if (s.line) { const old = s.line, quiet = now - s.heard > TIMES.hostSilent; lose(s, quiet ? s.heard : now); old.close(4001) }
      } else {
        // The code of an open room only brings back whoever sat there. Else friends could meet in it and win over each other.
        if (met === 'open' && ticket.room !== null) return { no: before.has(ticket.p) ? 4006 : 4005 }
        const n = seats.indexOf(null)
        if (n < 0 || all().length >= spec().most) return { no: 4004 }
        s = seats[n] = { n, p: ticket.p, since: now, ticket, line, heard: now, spoke: now, quiet: null, gone: null, hid: null, slow: false, led: false, ready: false, open: false, row: null, sees: false, knows: false, asked: 0, part: 0, state: null, keeps: 0, deal: null, ...meters() }
      }
      const m = running(), was = load
      // Whoever still waited for his parcel has heard events and can do nothing with them.
      const known = s.sees && s.knows && (s.asked === 0 || (back?.seen ?? 0) > 0)
      // What he says now, he may have wanted to say since his connection was gone.
      if (s.gone !== null) s.quiet = { from: Math.min(s.gone, s.quiet && now - s.quiet.to <= WOKE ? s.quiet.from : Infinity), to: now }
      s.line = line; s.heard = now; s.spoke = Math.max(s.spoke, s.gone ?? 0); s.slow = false; empty = null
      Object.assign(s, meters())
      here(s, now)
      line.text({ t: 'welcome', code, open: met === 'open', seat: s.n })
      // Newer facts in his ticket make everybody load, him too.
      renew(s, ticket, now)
      const stands = back !== undefined && s.ready
      if (!stands && load === was) { s.ready = false; line.text({ t: 'load', load, facts, way }) }
      s.open = stands; s.sees = s.knows = false; s.asked = 0
      if (m && stands && known && back.match === m.n && back.seen + 1 >= (m.log[0]?.n ?? m.last - m.queue.length + 1)) {
        // His game knows all but the last seconds.
        s.sees = s.knows = true; s.keeps = 0
        askStart(m, s); hand(m, s, back.seen)
        pack(s, clock(m, now), m.log.filter((e) => e.n > back.seen && forHim(s, e)).map(item))
      } else if (m && !stands && plays(s.row) && m.as === 'last') {
        // A page that was loaded again would come back unhurt.
        mark(s, 'done', now)
      }
      if (stands && !m && match?.over && back.match === match.n) {
        if (known && !match.receipt && match.log.length && back.seen + 1 >= match.log[0]!.n) pack(s, match.over.length, match.log.filter((e) => e.n > back.seen && forHim(s, e)).map(item))
        line.text({ t: 'over', match: match.n, why: match.over.why })
        // Without it he would never hear what it has brought him. While there is no receipt yet, he is asked with all others.
        if (match.receipt) line.text({ t: 'ask', what: 'end', match: match.id })
      }
      return { seat: s.n }
    },
    renew: (seat, ticket, now) => renew(seats[seat], ticket, now),
    text(seat, t, now) {
      const s = seats[seat], m = running(), r = s?.row ?? null
      if (!s?.line) return
      word(s, now)
      if (!s.far.texts(now)) return cut(s, 4008, now)
      if (t.t === 'ready') { if (t.load === load) { s.ready = true; changed = true } }
      else if (t.t === 'start') pressed ||= met === 'link' && !m
      else if (t.t === 'way') { if (met === 'link' && !m && t.way !== way && facts.ways.some((w) => w.way === t.way) && s.far.ways(now)) { way = t.way; if (match && !match.receipt) turned = true; else reload() } }
      else if (t.t === 'fit') { s.slow = t.slow; if (t.hidden) s.hid ??= now; else if (s.hid !== null) here(s, now) }
      else if (t.t === 'leave') { s.line = null; free(s, now) }
      else if (t.t === 'result') {
        if (!r || !match?.over || match.receipt || t.match !== match.n) return
        r.score = t.score; r.says = t.says; r.said = true; did(r, t.played)
      }
      else if (t.t === 'score') { if (r && !match?.receipt) { r.score = t.score; did(r, t.played) } }
      else if (!m || !r) return
      else if (t.t === 'done') { if (phase === 'match' && plays(r)) { mark(s, 'done', m.as === 'last' ? fellAt(m, s, now) : now); hurry(m) } }
      else if (t.t === 'over') { if (phase === 'match') { r.vote = true; if (s.n === host && t.era === era) m.called = true } }
      else if (t.t === 'deal') s.deal = JSON.stringify({ piles: t.piles, opening: t.opening })
    },
    binary(seat, b, now) {
      const s = seats[seat], m = running()
      if (!s?.line) return
      word(s, now)
      const up = readUp(b)
      if (!up) return cut(s, 4002, now)
      if (!s.far.all(now)) return cut(s, 4008, now)
      // Only whoever is in the match can say something in it. After the end there is nothing to say.
      if (m && s.knows && s.row && s.row.out === null) hear(s, m, up, now)
    },
    lost(seat, now) { const s = seats[seat]; if (s?.line) lose(s, now) },
    tick(now) {
      flush(now)
      away(now)
      let m = running()
      if (m) {
        if (phase === 'countdown' && now >= m.start) phase = 'match'
        deal(m)
        elect(now)
        const why = judge(m, now)
        if (why) end(m, why, now); else admit(m, now)
      }
      finish(now)
      m = running()
      if (!m) { elect(now); wait(now) }
      tell(now)
    },
    look(now) {
      const people = all().filter((s) => s.line)
      return { names: people.map((s) => personName(s.n, s.ticket.animal)), people: people.length, most: spec().most, way, phase, left: left(now) }
    },
    matches: (now) => [...matches.values()].flatMap((m) => known(m, now) ?? []),
    one: (id, now) => known(matches.get(id), now),
    suits(ticket, now) {
      const m = running(), people = all(), w = spec()
      if (met !== 'open' || resting || ticket.game !== game || ticket.way !== way || people.length >= w.most || newer || keyOf(ticket.facts) !== keyOf(facts)) return null
      if (ticket.a !== null && people.filter((s) => s.ticket.a === ticket.a).length >= LIMITS.program.perAddressInOpenRoom) return null
      const soon = way === 'versus' ? TIMES.countdownPrize : TIMES.countdown
      if (!m) return { people: people.length, inMs: phase === 'result' ? Math.max(0, match!.over!.at + TIMES.result - now) + soon : soon }
      if (m.as === 'turns') return m.bots && m.rows.length === 1 ? { people: people.length, inMs: soon } : null
      // Nobody comes into a "last one standing" that runs. He watches and is in the next one, or the third of three people would wait alone in a room of his own.
      if (m.as === 'last') return { people: people.length, inMs: Infinity }
      return lets(m, { ticket }) && (phase === 'countdown' || host !== null) ? { people: people.length, inMs: Math.max(0, m.start - now) } : null
    },
    // Where nobody has a seat there is nothing to come back to.
    forgotten: (now) => empty !== null && (now - empty >= TIMES.empty || !all().length) && (!match || match.receipt !== null),
    rest() { resting = true },
    halt(now) { const m = running(); if (m) { if (now < m.start) m.start = now; end(m, 'restart', now); tell(now) } },
    busy: () => match !== null && match.receipt === null,
    people: () => all().filter((s) => s.line).length,
    has: (p) => all().some((s) => s.p === p),
    sits: (p) => all().some((s) => s.p === p && (!running() || plays(s.row))),
    shut(no) { for (const s of all()) { const l = s.line; s.line = null; l?.close(no) } },
  }

  /** The first one has finished. The others have a little longer, or somebody could hold up everybody. */
  function hurry(m: Match) {
    const more = m.as === 'race' ? TIMES.doneRace : m.as === 'turns' ? TIMES.doneTurns : null
    if (more === null || m.rows.filter((r) => r.done !== null).length !== 1) return
    const sooner = m.rows.find((r) => r.done !== null)!.done! + more
    if (sooner < m.ends) { m.ends = sooner; m.hurried = true }
    m.timed = true; changed = true
  }
  function meters() {
    const { event, state, rate } = LIMITS
    return {
      far: { all: flood((event.perSecond + state.perSecond) * 2), texts: flood(5), events: flood(event.perSecond), ways: meter(0.5, 4), person: flood(rate.person, STALL_BYTES), host: flood(rate.host, STALL_BYTES) },
      on: { person: flow(rate.person), host: flow(rate.host) },
    }
  }
}
