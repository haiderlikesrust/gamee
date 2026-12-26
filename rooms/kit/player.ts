import type { GoMore } from '../../src/lib/match'
import { CLOSED, LIMITS, readDown, TO_ALL, TO_HOST, writeUp, type FromProgram, type RoomInfo, type ToProgram, type Up } from '../../src/lib/rooms'
import type { Ev, Hands, MakeGame, PretendGame, Scene } from './games'
import type { Time } from './time'
import type { Connect, Link } from './wire'

// A pretend player: the page and the engine of one browser in plain Node. It loads, says that it is ready, plays its
// pretend game, keeps the story of the match for whoever comes late, fetches fresh tickets and connects again, like the
// real ones have to. What it has seen stays in its fields, for tests to look at.

export interface PlayerOptions {
  time: Time
  connect: Connect
  /** A fresh ticket for this person and this room, or null when the site has none for him. */
  ticket(room: string | null): string | null
  game: MakeGame
  /** To load the game, in milliseconds. */
  loads?: number
  /** Figures a second. The engine sends 15. */
  rate?: number
  /** Tries again after a lost connection. */
  again?: boolean
}
const text = new TextEncoder(), read = new TextDecoder()

export type Player = ReturnType<typeof createPlayer>
export function createPlayer({ time, connect, ticket, game: make, loads = 800, rate = 15, again = true }: PlayerOptions) {
  const me = {
    seat: -1, code: null as string | null, open: false, room: null as RoomInfo | null, load: null as Extract<FromProgram, { t: 'load' }> | null,
    /** The match he sees, its game and everything he heard in it. */
    match: 0, seats: [] as number[], seed: 0, more: null as GoMore | null, game: null as PretendGame | null, story: [] as Ev[], done: false,
    /** All of it, in the order it came: text messages, the reasons why connections ended, and bytes. */
    heard: [] as FromProgram[], closed: [] as number[], bytes: { down: 0, up: 0, packets: 0 },
    /** For each match: its reason, and how everything stood on this screen in the end. null: he came late and does not know everything yet. */
    overs: [] as { match: number; why: string; digest: string | null }[], asks: [] as { what: 'start' | 'end'; match: string }[],
    states: new Map<number, { body: Uint8Array; at: number }>(), keep: null as Uint8Array | null,
    /** Times between an own event and its return, in milliseconds. */
    trips: [] as number[],
  }
  let link: Link | null = null, begin = 0, late = false, parts: Uint8Array[] = [], waits: Ev[] = [], reached = 0, tries = 0, stopped = false, mute = false, slow = false, hidden = false
  const sent = new Map<number, number>()
  let mark = 0

  const say = (m: ToProgram) => { me.bytes.up += JSON.stringify(m).length; link?.text(m) }
  const up = (m: Up) => { const b = writeUp(m); me.bytes.up += b.length; link?.binary(b) }
  const clock = () => Math.max(0, time.now() - begin)
  const host = () => me.room !== null && me.room.host === me.seat

  const hands: Hands = {
    send(name, data, o = {}) {
      if (mute) return
      sent.set(++mark, time.now())
      up({ k: 'event', to: o.to ?? TO_ALL, as: o.as ?? null, era: o.as === undefined ? 0 : me.room!.era, open: o.open ?? null, body: text.encode(JSON.stringify([name, data ?? null, mark])) })
    },
    done: () => { if (!mute) { me.done = true; say({ t: 'done' }) } },
    over: () => say({ t: 'over', era: me.room?.era ?? 1 }),
    deal: (d) => say({ t: 'deal', ...d }),
  }

  function apply(e: Ev) {
    if (e.n <= reached) return
    reached = e.n
    me.story.push(e)
    me.game?.on(e)
  }
  function begins(m: Extract<FromProgram, { t: 'go' }>) {
    const { room, load } = me
    if (!room || !load) return
    begin = time.now() + m.in
    const way = load.facts.ways.find((w) => w.way === load.way) ?? load.facts.ways[0]!
    const scene: Scene = { me: me.seat, seats: m.seats, seed: m.seed, way: way.way, as: way.as, most: way.most, side: way.side, bots: way.bots, minutes: load.facts.settings.minutes, ...(m.more && { more: m.more }) }
    Object.assign(me, { match: m.match, seats: m.seats, seed: m.seed, more: m.more ?? null, game: make(scene), story: [], done: false, keep: null })
    me.states.clear(); sent.clear()
    parts = []; waits = []; reached = 0
    // The events wait for the parcel.
    late = m.in < 0
  }

  function hear(m: FromProgram) {
    me.heard.push(m)
    if (m.t === 'welcome') { me.seat = m.seat; me.code = m.code; me.open = m.open; tries = 0 }
    else if (m.t === 'load') { me.load = m; me.game = null; me.match = 0; time.after(loads, () => { if (me.load === m) say({ t: 'ready', load: m.load }) }) }
    else if (m.t === 'room') me.room = m.room
    else if (m.t === 'go') begins(m)
    else if (m.t === 'dealt') me.game?.dealt?.(m.piles)
    else if (m.t === 'need') {
      const all = text.encode(JSON.stringify({ n: reached, story: me.story })), size = LIMITS.parcel.host, n = Math.max(1, Math.ceil(all.length / size))
      if (n <= LIMITS.parcel.parts) for (let i = 0; i < n; i++) up({ k: 'parcel', era: me.room!.era, to: m.seat, part: i, parts: n, body: all.slice(i * size, (i + 1) * size) })
    }
    else if (m.t === 'over') {
      me.overs.push({ match: m.match, why: m.why, digest: late || !me.game ? null : me.game.digest() })
      say({ t: 'result', match: m.match, score: me.game?.score() ?? 0, says: me.game?.places() ?? null })
    }
    else if (m.t === 'ask') {
      me.asks.push({ what: m.what, match: m.match })
      const t = m.what === 'end' ? ticket(me.code) : null
      if (t) say({ t: 'ticket', ticket: t })
    }
  }
  function packet(b: Uint8Array) {
    me.bytes.down += b.length; me.bytes.packets++
    const d = readDown(b)
    if (!d) throw new Error('A packet of the program that nobody can read')
    // The way here takes time, so the earliest packet knows the clock best.
    begin = Math.min(begin, time.now() - d.clock)
    for (const i of d.items) {
      if (i.k === 'state') { me.states.set(i.from, { body: i.body, at: time.now() }); me.game?.seen(i.from, i.body) }
      else if (i.k === 'keep') me.keep = i.body
      else if (i.k === 'parcel' && !i.parts) late = false
      else if (i.k === 'parcel') {
        if (i.part === 0) parts = []
        parts.push(i.body)
        if (parts.length < i.parts) continue
        const { n, story } = JSON.parse(read.decode(Buffer.concat(parts))) as { n: number; story: Ev[] }
        for (const e of story) apply(e)
        reached = Math.max(reached, n); late = false
        for (const e of waits.splice(0)) apply(e)
      } else if (i.k === 'event') {
        const [name, data, no] = JSON.parse(read.decode(i.body)) as [string, unknown, number]
        const e: Ev = { n: i.n, at: i.at, from: i.from, as: i.as, card: i.card, name, data }
        if (i.from === me.seat && sent.has(no)) { me.trips.push(time.now() - sent.get(no)!); sent.delete(no) }
        if (late) waits.push(e); else apply(e)
      }
    }
  }
  const enter = (room: string | null, back: boolean) => {
    const t = ticket(room)
    if (!t) return
    const plug = { text: (m: FromProgram) => { if (link === mine) hear(m) }, binary: (b: Uint8Array) => { if (link === mine) packet(b) }, closed: (code: number) => {
      if (link !== mine) return
      link = null; me.closed.push(code)
      const why = CLOSED[code as keyof typeof CLOSED]
      if (again && !stopped && (why?.again ?? code === 1006) && tries < 5) time.after(500 * 2 ** tries++, () => { if (!link && !stopped) enter(me.code, me.game !== null || me.load !== null) })
    } }
    const mine: Link = link = connect(plug)
    say({ t: 'enter', ticket: t, ...(back ? { back: { match: me.match, seen: reached } } : {}) })
    // Said while the connection was gone, it reached nobody.
    if (back && me.done) say({ t: 'done' })
    if (hidden || slow) say({ t: 'fit', hidden, slow })
  }

  let turn = 0
  const think = () => {
    if (stopped) return
    time.after(1000 / rate, think)
    const { game, room } = me
    if (!game || !room || room.phase !== 'match' || mute || hidden || time.now() < begin) return
    const mine = room.people.find((p) => p.seat === me.seat)?.state
    if (mine !== 'playing' && mine !== 'out') return
    game.think(clock(), hands, room, host())
    if (mine === 'playing') up({ k: 'state', body: new Uint8Array(game.state()) })
    turn++
    if (host() && turn % 5 === 0) up({ k: 'keep', era: room.era, body: text.encode(JSON.stringify({ at: Math.round(clock()) })) })
    if (turn % (rate * 5) === 0) say({ t: 'score', score: game.score() })
  }
  time.after(1000 / rate, think)

  return Object.assign(me, {
    clock, host, say, up, hands,
    /** Goes to this room, or to whoever is here. */
    enter: (room: string | null = null) => enter(room, false),
    /** The cable is pulled, and it takes so long until he is back. notice: until the program knows of it, if he does not come before. */
    cut(back: number, notice?: number) { const old = link; link = null; old?.cut(notice); time.after(back, () => { if (!link && !stopped) enter(me.code, true) }) },
    /** The page is loaded again: nothing is known any more but the code. */
    reload() { link?.close(); link = null; me.game = null; me.load = null; me.match = 0; reached = 0; enter(me.code, false) },
    hide(is: boolean) { hidden = is; say({ t: 'fit', hidden, slow }) },
    slow(is: boolean) { slow = is; say({ t: 'fit', hidden, slow }) },
    /** Says and sends nothing any more, but the connection stands. */
    freeze(is = true) { mute = is },
    leave() { say({ t: 'leave' }); stopped = true },
    /** Closes the tab. */
    close() { stopped = true; link?.close(); link = null },
    connected: () => link !== null,
    link: () => link,
    /** How everything stands on this screen. */
    digest: () => me.game?.digest() ?? '',
  })
}
