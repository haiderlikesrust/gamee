import { createLink, readTicket, type Link, type Out, type Socket, type World } from '../src/components/together/link'
import { readDown, TO_ALL, writeUp, type Facts, type MatchGot, type MatchWorth, type Met, type RoomEntryBody, type RoomFromGame, type RoomInfo, type RoomToGame } from '../src/lib/rooms'
import type { PlaySession, PlayerState } from '../src/lib/types'
import { createBench, factsOf, type Kind } from '../rooms/kit/bench'
import { fight, last, race, team, turns, type Ev, type MakeGame, type PretendGame } from '../rooms/kit/games'
import { toLobby, type Link as Wire, type WireOptions } from '../rooms/kit/wire'

// A page of ours that plays: the real link of the page, a pretend site, a pretend frame with a pretend game, and between
// the pages the real rooms. No browser, no network and no waiting.

type Bench = ReturnType<typeof createBench>
const GAMES: Record<Kind, () => MakeGame> = { race: () => race(), team: () => team(), fight: () => fight(), last: () => last(), turns: () => turns() }
const player: PlayerState = { wallet: 'me', balance: 0, tier: { id: 'everyone', name: 'Everyone', minHold: 0, perks: { scoreMultiplier: 1, extraLives: 0, discount: 0, unlocks: [], items: [] } }, groups: [], badges: [], inventory: {}, rules: {}, coming: [] }

export interface PageOptions {
  kind?: Kind; facts?: Facts; game?: MakeGame; p?: string; wire?: WireOptions; loads?: number
  /** So long the game needs to say how it ended: it does that with its next picture. A frame that is thrown away in the meantime says nothing. */
  thinks?: number
  /** So long a new connection takes. */
  opens?: number
  /** What the money side answers. */
  worth?: (match: string) => MatchWorth; got?: (match: string, times: number) => MatchGot
  /** The site has no answer: throws this instead. */
  broken?: () => unknown
  /** The site knows of nobody else. */
  nobody?: () => boolean
  /** The real site answers instead of the pretend one. */
  ours?: Pick<World, 'enter' | 'worth' | 'got' | 'report' | 'free'>
  /** A game without a coin: no site says who came in where. */
  free?: boolean
}
export type Page = ReturnType<typeof createPage>
const PLAIN: MatchWorth = { counts: 'all', prize: 0, why: null }

export function createPage(b: Bench, o: PageOptions = {}) {
  const { time, site } = b, kind = o.kind ?? 'race', me = o.p ?? `person-${site.word(16)}`
  const it = {
    me, facts: o.facts ?? factsOf(kind), out: null as Out | null, kept: undefined as string | null | undefined, told: [] as { got: MatchGot; current: boolean }[],
    /** What the site was asked, and what the frame heard. */
    entries: [] as RoomEntryBody[], asks: [] as { what: 'worth' | 'got'; match: string; sessionId: string }[], reports: [] as string[], frame: [] as RoomToGame[], runs: [] as string[],
    /** How each match stood on this screen in the end. */
    overs: [] as { match: number; digest: string; places: number[] | null }[], frames: 0, sent: 0, screens: 0,
    game: null as PretendGame | null, room: null as RoomInfo | null, match: 0,
  }
  let wire: Wire | null = null, plug: Socket | null = null, gone = false, sessions = 0, begin = 0, late = false, reached = 0, parcel: Uint8Array[] = [], waits: Ev[] = [], story: Ev[] = [], key = -1, done = false
  const asked = new Map<string, number>()

  const world: World = {
    ...((o.free || o.ours?.free) && { free: true }),
    now: time.now, after: time.after,
    async enter(body) {
      it.entries.push(body)
      if (o.ours) { const a = await o.ours.enter(body); if ('ticket' in a) it.runs.push(readTicket(a.ticket)!.id); return a }
      const wrong = o.broken?.()
      if (wrong) throw wrong
      if (body.want === 'any' && !body.code && o.nobody?.()) return { nobody: true }
      const met: Met = body.want === 'any' ? 'open' : 'link'
      const ticket = site.ticket(it.facts, { p: me, met, room: body.code ?? null, way: body.way ?? it.facts.ways[0]!.way, ...(it.facts.formats && { wants: body.format ?? null, party: body.party ?? null }) })
      it.runs.push(ticket.id)
      const session: PlaySession = { sessionId: body.sessionId ?? `session-${++sessions}`, version: it.facts.version, player, settings: it.facts.settings }
      return { url: 'http://localhost:3400', ticket: site.seal(ticket), session }
    },
    async worth(match, sessionId) { it.asks.push({ what: 'worth', match, sessionId }); return o.ours ? o.ours.worth(match, sessionId) : o.worth?.(match) ?? PLAIN },
    async got(match, sessionId) {
      it.asks.push({ what: 'got', match, sessionId })
      if (o.ours) return o.ours.got(match, sessionId)
      asked.set(match, (asked.get(match) ?? 0) + 1)
      return o.got?.(match, asked.get(match)!) ?? { waits: false, place: 1, won: false, prize: 0, lines: [], why: null }
    },
    async report(id, sessionId) { it.reports.push(id); return o.ours?.report(id, sessionId) },
    socket() {
      let open = false
      // Like a browser: a word before the line stands is an error that nobody catches.
      const s: Socket = { binaryType: '', bufferedAmount: 0, onopen: null, onmessage: null, onclose: null, send(d) { if (!open) throw new Error('Still in CONNECTING state.'); it.sent++; if (typeof d === 'string') mine.text(JSON.parse(d)); else mine.binary(new Uint8Array(d)) }, close() { mine.close(); if (wire === mine) wire = null } }
      plug = s
      const hear = (fn: ((e: never) => void) | null, e: unknown) => fn?.(e as never)
      const mine: Wire = wire = toLobby(b.lobby, time, o.wire ?? { ping: 40 }, 77 + sessions)({
        text: (m) => hear(s.onmessage, { data: JSON.stringify(m) }),
        binary: (x) => hear(s.onmessage, { data: new Uint8Array(x).slice().buffer }),
        closed: (code) => hear(s.onclose, { code }),
      })
      if (gone) { wire = null; mine.close(); time.after(300, () => hear(s.onclose, { code: 1006 })) } else time.after(o.opens ?? 5, () => { open = true; hear(s.onopen, {}) })
      return s
    },
    keep(code) { it.kept = code },
    told(got, current) { it.told.push({ got, current }) },
  }

  // ---- The frame, with an engine as small as it can be ----------------------------------------------------------------
  const from = (m: RoomFromGame) => link.fromFrame(m)
  const net = (b: Uint8Array) => from({ t: 'net', b: b.slice().buffer as ArrayBuffer })
  const say = new TextEncoder(), read = new TextDecoder()
  const hands = {
    send(name: string, data?: unknown, x: { to?: number; as?: number; open?: number } = {}) { net(writeUp({ k: 'event', to: x.to ?? TO_ALL, as: x.as ?? null, era: x.as === undefined ? 0 : it.room!.era, open: x.open ?? null, body: say.encode(JSON.stringify([name, data ?? null])) })) },
    done: () => { done = true; from({ t: 'done' }) }, over: () => from({ t: 'over', era: it.room!.era }), deal: (d: object) => from({ t: 'deal', ...d } as RoomFromGame),
  }
  const apply = (e: Ev) => { if (e.n > reached) { reached = e.n; story.push(e); it.game?.on(e) } }
  function frame(m: RoomToGame) {
    it.frame.push(m)
    if (m.t === 'room') it.room = m.room
    if (m.t === 'go') {
      const { start, facts } = link.view.frame!
      begin = time.now() + m.in; late = m.in < 0; reached = 0; parcel = []; waits = []; story = []; done = false; it.match = m.match
      it.game = (o.game ?? GAMES[kind]())({ me: start.seat, seats: m.seats, seed: m.seed, way: start.way, as: start.as, most: start.most, side: start.side, bots: facts.ways[0]!.bots, minutes: facts.settings.minutes, ...(m.more && { more: m.more }) })
    }
    if (m.t === 'dealt') it.game?.dealt?.(m.piles)
    if (m.t === 'need') net(writeUp({ k: 'parcel', era: it.room!.era, to: m.seat, part: 0, parts: 1, body: say.encode(JSON.stringify({ n: reached, story })) }))
    if (m.t === 'over') {
      it.overs.push({ match: m.match, digest: it.game?.digest() ?? '', places: m.places })
      const answer = () => from({ t: 'result', match: m.match, score: it.game?.score() ?? 0, says: it.game?.places() ?? null }), mine = key
      if (o.thinks) time.after(o.thinks, () => { if (key === mine) answer() }); else answer()
    }
    if (m.t === 'net') {
      const d = readDown(new Uint8Array(m.b))!
      begin = Math.min(begin, time.now() - d.clock)
      for (const i of d.items) {
        if (i.k === 'state') it.game?.seen(i.from, i.body)
        else if (i.k === 'parcel' && !i.parts) late = false
        else if (i.k === 'parcel') {
          if (i.part === 0) parcel = []
          parcel.push(i.body)
          if (parcel.length < i.parts) continue
          const { n, story: all } = JSON.parse(read.decode(Buffer.concat(parcel))) as { n: number; story: Ev[] }
          all.forEach(apply); reached = Math.max(reached, n); late = false
          waits.splice(0).forEach(apply)
        } else if (i.k === 'event') {
          const [name, data] = JSON.parse(read.decode(i.body)) as [string, unknown], e: Ev = { n: i.n, at: i.at, from: i.from, as: i.as, card: i.card, name, data }
          if (late) waits.push(e); else apply(e)
        }
      }
    }
  }
  const think = () => {
    time.after(66, think)
    const { game, room } = it
    if (!game || !room || room.phase !== 'match' || time.now() < begin) return
    const state = room.people.find((p) => p.seat === room.seat)?.state
    if (state !== 'playing' && state !== 'out') return
    game.think(Math.max(0, time.now() - begin), hands, room, room.host === room.seat)
    if (state === 'playing' && !done) net(writeUp({ k: 'state', body: new Uint8Array(game.state()) }))
  }
  time.after(66, think)

  const link: Link = createLink(world, () => {
    it.screens++
    const { frame: f, out } = link.view
    it.out = out
    // Like React: a new key is a new frame, and it takes a moment to load.
    if (f && f.key !== key) {
      key = f.key; it.frames++; it.game = null; it.room = null
      time.after(o.loads ?? 800, () => { if (key === f.key && !link.view.out) link.ready(frame) })
    }
  })
  return Object.assign(it, {
    link, from, net,
    /** The cable is pulled. The browser notices at once, the program 12 s later. */
    cut(ms: number) {
      gone = true
      wire?.cut(); wire = null
      time.after(ms, () => { gone = false })
      plug?.onclose?.({ code: 1006 } as never)
    },
    phase: () => link.view.room?.phase ?? null,
  })
}

/** Lets time go by and every promise come true in between. */
export async function pass(b: Bench, ms: number, until: () => boolean = () => false) {
  for (let t = 0; t < ms; t += 20) {
    b.time.run(20)
    for (let i = 0; i < 6; i++) await Promise.resolve()
    if (until()) return true
  }
  return until()
}
