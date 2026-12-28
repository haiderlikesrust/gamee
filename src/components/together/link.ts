import {
  CLOSED, factsKey, fitsRole, lastOf, LIMITS, meter, PROGRAM_PATHS, readDown, readFromProgram, readUp, ROOM_MOST, sideOf, TIMES,
  type CloseCode, type Facts, type MatchGot, type MatchWorth, type OverWhy, type RoomAnswer, type RoomEntryBody, type RoomFromGame, type RoomInfo, type RoomStart, type RoomToGame, type ToProgram,
} from '@/lib/rooms'
import { oldWay } from '@/lib/match'
import type { TalkTo } from '@/lib/chat-wire'
import type { PlaySession } from '@/lib/types'
import { lastPlaces, saidPlaces } from './own-places'
import { hear, isTalk, mute, NO_TALK, NOT_REPORTED, REPORTED, says, type TalkView } from './talk'

// The page's end of a room: it gets a place from our site, connects to the program that passes messages on, and hands them
// to the frame of the game and back. No React, no browser and no clock of its own in here, so tests play whole matches with it.
//
// What a game says goes on only when it has the form and the size of the contract. What the program says about a match is
// only a reason to ask our site: the site decides what it was worth, and those answers never go to the game.

/** What the link needs of a WebSocket. */
export interface Socket {
  binaryType: string
  readonly bufferedAmount: number
  send(data: string | ArrayBuffer): void
  close(code?: number): void
  onopen: ((e: never) => void) | null
  onmessage: ((e: never) => void) | null
  onclose: ((e: never) => void) | null
}

export interface World {
  /** POST /api/games/<coin>/rooms/enter */
  enter(body: RoomEntryBody): Promise<RoomAnswer>
  /** POST /api/games/<coin>/rooms/start */
  worth(match: string, sessionId: string): Promise<MatchWorth>
  /** POST /api/games/<coin>/rooms/over */
  got(match: string, sessionId: string): Promise<MatchGot>
  /** POST /api/games/<coin>/rooms/report */
  report(id: string, sessionId: string): Promise<unknown>
  socket(url: string): Socket
  /** Milliseconds of a clock that only goes forward. */
  now(): number
  after(ms: number, run: () => void): () => void
  /** The code of an open room, so that loading the page again leads back. Null: forget it. */
  keep(code: string | null): void
  /** What a match has brought is known. current: it is still the last match, so the page shows it anyway. */
  told(got: MatchGot, current: boolean): void
  /** No site knows how a match went, so the page itself says who came in where, see own-places.ts. Only for a game without a coin. */
  free?: true
}

/** Why somebody is not in the room any more, or never got in. */
export type Out =
  /** Play a run alone instead. Only before he was in, and only when he asked for whoever is here. */
  | { is: 'alone'; why: 'nobody' | 'down' }
  /** text is a whole sentence. again: whether trying again makes sense, and what the button for it says. */
  | { is: 'stopped'; text: string; again: string | null }
  | { is: 'left' }

export interface MatchView {
  n: number
  /** The program's number for our site. */
  id: string | null
  /** Who was in it, by seat, with the names they had. */
  names: Record<number, string>
  worth: MatchWorth | null
  got: MatchGot | null
  over: OverWhy | null
  /** The place of each seat, 1 is the best. In "last" as the program counted it, otherwise as this screen saw it. */
  places: (number | null)[] | null
  /** Who was on which side, by seat. The room forgets it when the match is over. Left out where everybody plays for himself. */
  sides?: Record<number, number>
  /** It ran already when he came in, so nothing was set aside for him. */
  midway: boolean
  /** He was one of them, from the start or later. False: he has only waited for its end. */
  played?: boolean
}
export interface LinkView {
  /** asking: not in yet. lost: the connection is gone, and it comes back by itself. */
  step: 'asking' | 'in' | 'lost' | 'out'
  out: Out | null
  code: string | null
  /** Strangers can come in. */
  open: boolean
  room: RoomInfo | null
  /** When the phase of the room is over, on the clock of World. Null: it waits. */
  until: number | null
  /** What the frame has to show. A new key is a new frame. */
  frame: { key: number; facts: Facts; start: RoomStart } | null
  session: PlaySession | null
  match: MatchView | null
  talk: TalkView
}

const EMPTY: LinkView = { step: 'asking', out: null, code: null, open: false, room: null, until: null, frame: null, session: null, match: null, talk: NO_TALK }
/** After a lost connection: 0.5, 1, 2, 4 and 8 seconds. */
const TRIES = 5
/** Silent for so long while the phone had no connection. Many a browser never notices that such a connection is gone. */
const DEAD = 2500
/** Friends have pressed a link and wait for it, so they get longer than somebody who wants to play at once. */
const PATIENT = 8000
/** How long until the result is asked for again. It can wait for a receipt, or for Solana. */
const ASK_AGAIN = [2000, 2000, 3000, 5000, 8000, 15_000]
const ASKS = 24
/** So long a new ticket waits for the answer about the last match. The next one starts 12 seconds after it. */
const WAIT_FOR_GOT = 4000
/**
 * What the game has said and nobody has answered is said again when he is back in the match: that he has crossed the line,
 * the card he has played, that he is out. The game says it once and thinks that it was heard. So many at most, the newest:
 * a connection that stands still for 16 seconds and then delivers everything at once is fine for the program too.
 */
const UNHEARD = 16 * LIMITS.event.perSecond
/** body: of an event, which comes back to whoever has said it. off: said while the connection was gone, so nobody can have heard it. */
interface Said { m: ArrayBuffer | ToProgram; body: Uint8Array | null; off: boolean }
/** Somebody asks for the result of a match. on: the first answer is there, or it took too long. next: a ticket for the next match is needed. renewed: it is on its way. */
interface Asking { on: boolean; next: boolean; renewed: boolean }
const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i])
/** What the program allows, with a little room: above it the program would close the connection. */
const { state, event, keep, parcel, rate } = LIMITS

/** Where the program listens. Our site gives its address, with or without the path. */
export function socketUrl(url: string): string {
  const at = new URL(url.replace(/^http/, 'ws'))
  if (at.pathname === '/' || at.pathname === '') at.pathname = PROGRAM_PATHS.socket
  return at.href
}

/**
 * The part of a ticket the page uses: the number of its run, for rules that come true in the match, and what it was made for.
 * Anybody can read a ticket and nobody can change it. Null when it looks different one day: then nothing is reported, and the receipt still counts.
 */
export function readTicket(sealed: string): { id: string; facts: Facts } | null {
  try {
    const raw = atob(sealed.split('.', 1)[0]!.replaceAll('-', '+').replaceAll('_', '/'))
    const t = JSON.parse(new TextDecoder().decode(Uint8Array.from(raw, (c) => c.charCodeAt(0)))) as { id?: unknown; facts?: Facts }
    return typeof t.id === 'string' && t.facts ? { id: t.id, facts: t.facts } : null
  } catch {
    return null
  }
}

/** Errors of our site that no second try can change. */
const FINAL = new Set(['room_off', 'room_rests', 'room_code'])
const said = (e: unknown) => ({ code: (e as { code?: string } | null)?.code, status: (e as { status?: number } | null)?.status ?? 0, text: e instanceof Error && e.message ? e.message : 'Nobody can be reached right now.' })

export type Link = ReturnType<typeof createLink>
export function createLink(world: World, changed: () => void) {
  let view = EMPTY
  const set = (v: Partial<LinkView>) => { view = { ...view, ...v }; changed() }
  const setMatch = (v: Partial<MatchView>) => { if (view.match) set({ match: { ...view.match, ...v } }) }

  let wish: RoomEntryBody = { want: 'any' }
  /** Goes up whenever everything that is still on its way is too old. */
  let turn = 0
  /** When the program last said something. */
  let wordAt = 0
  let socket: Socket | null = null, opened = false, tries = 0, welcomed = false, over = false
  let ticket: { id: string; facts: string } | null = null
  let stopWaiting = () => {}
  /** The frame: what it was made for, whether it stands, and how to talk to it. */
  let post: (m: RoomToGame) => void = () => {}
  let made = '', stands = false, load = 0, renewedFor = -1, seat = 0
  /** Which room the lines of the chat are from, and who has the keyboard. */
  let chatOf = '', keys = { can: false, on: false }
  /** The frame has heard of the match that is on. */
  let knows = false
  let hidden = false, slow = false
  /** The match as far as the frame has heard of it. seen 0: it still waits for what happened before. */
  let begin = 0, seed = -1, seats: number[] = [], outs = new Map<number, number>(), heard = 0, late = false, parts = 0
  /** The round of that match, from 0, and who has won the ones before it. */
  let nth = 0, won: readonly (number | null)[] = []
  /** What nobody has answered yet in this match, and whether the program takes something for it: not while he comes back. */
  let unheard: Said[] = [], through = true
  /** The run of each match, and the session it was opened in. Both can be new ones after a match. asking: results that somebody asks for already. */
  const runs = new Map<number, { runId: string; sessionId: string }>(), sessions = new Map<string, string>(), asking = new Map<string, Asking>()
  /** He wants to stop the match that runs and begin again with whoever waits. */
  let anew = false
  let meters = fresh()
  function fresh() {
    return {
      state: meter(state.perSecond, state.perSecond), event: meter(event.perSecond * 1.2, event.perSecond * 8), keep: meter(keep.perSecond, keep.perSecond * 2),
      parcel: meter(parcel.perSecond, parcel.perSecond * 4), beat: meter(2, 4), bytes: meter(rate.host, rate.host * 4), text: meter(5, 40),
    }
  }

  const host = () => view.room !== null && view.room.host === view.room.seat
  /** A browser throws when something is sent before the line stands. While he comes back, the old line is gone and the new one is not up yet. */
  const say = (m: ToProgram) => { if (socket && opened && welcomed) socket.send(JSON.stringify(m)) }

  /** Until it is answered. An event for a computer is not kept: it belongs to whoever is host, and after a break that is somebody else. */
  function keepSaid(m: ArrayBuffer | ToProgram, body: Uint8Array | null = null) { unheard.push({ m, body, off: !through }); if (unheard.length > UNHEARD) unheard.shift() }
  /** An own event is back. They come in the order in which they were said, so the ones before it have been heard, or nobody wanted them. */
  function answered(body: Uint8Array) {
    const at = unheard.findIndex((x) => x.body && sameBytes(x.body, body))
    if (at >= 0) unheard = unheard.filter((x, i) => i > at || !x.body)
  }
  /** The program has him in the match again. */
  function sayAgain() {
    through = true
    for (const { m } of unheard) if (m instanceof ArrayBuffer) socket?.send(m); else say(m)
    for (const x of unheard) x.off = false
  }

  // ---- Coming in, and coming back ---------------------------------------------------------------

  const body = (): RoomEntryBody => ({
    // A code always wins, so somebody in an open room gets his own seat back and no other.
    want: view.code ? (view.open ? 'any' : 'friends') : wish.want,
    ...(wish.way && { way: wish.way }), ...(wish.format && { format: wish.format }),
    // Friends who came together stay together in every match of the open room.
    ...(wish.party && { party: wish.party }), ...((view.code ?? wish.code) && { code: view.code ?? wish.code }), ...(view.session && { sessionId: view.session.sessionId }),
  })
  /** Somebody who pressed Play wants to play. He never waits longer than this, and there is always a run alone. */
  const quick = () => !welcomed && !view.code && wish.want === 'any' && !wish.code && !wish.party

  function stop(out: Out) {
    turn++; over = true; stopWaiting()
    const s = socket
    // He may have a seat without knowing it yet, and nobody should wait for him.
    if (out.is === 'alone' && opened) s?.send(JSON.stringify({ t: 'leave' } satisfies ToProgram))
    socket = null
    s?.close(1000)
    if (out.is !== 'stopped' || out.again === null) world.keep(null)
    set({ step: 'out', out })
  }
  function drop() { const s = socket; socket = null; s?.close() }

  function take(a: Exclude<RoomAnswer, { nobody: true }>) {
    const t = readTicket(a.ticket)
    ticket = t && { id: t.id, facts: factsKey(t.facts) }
    set({ session: a.session })
  }

  async function goIn() {
    const mine = ++turn
    let a: RoomAnswer
    try { a = await world.enter(body()) } catch (e) {
      if (mine === turn) failed(said(e))
      return
    }
    if (mine !== turn) return
    if ('nobody' in a) return stop(quick() ? { is: 'alone', why: 'nobody' } : { is: 'stopped', text: 'Nobody else is here right now.', again: null })
    take(a)
    connect(a.url, a.ticket, mine)
  }
  function failed(e: ReturnType<typeof said>) {
    if (quick()) return stop({ is: 'alone', why: 'down' })
    // The site has answered, and the answer stays the same.
    if (FINAL.has(e.code ?? '') || (e.status >= 400 && e.status < 500 && e.status !== 429 && e.code !== 'room_down')) return stop({ is: 'stopped', text: e.text, again: null })
    again(e.text)
  }
  function again(text: string) {
    drop()
    if (tries >= TRIES) return stop({ is: 'stopped', text: view.step === 'lost' ? 'The connection is gone, so your place is free again.' : text, again: view.step === 'lost' ? 'Join again' : 'Try again' })
    if (view.step === 'in') { through = false; set({ step: 'lost' }) }
    const mine = ++turn
    stopWaiting = world.after(500 * 2 ** tries++, () => { if (mine === turn) void goIn() })
  }

  function connect(url: string, sealed: string, mine: number) {
    let s: Socket
    try { s = world.socket(socketUrl(url)) } catch { return failed({ code: 'room_down', status: 0, text: 'Nobody can be reached right now.' }) }
    s.binaryType = 'arraybuffer'
    drop()
    socket = s; opened = false
    if (!quick()) stopWaiting = world.after(PATIENT, () => { if (mine === turn && socket === s && view.step !== 'in') again('Nobody can be reached right now.') })
    s.onopen = () => {
      if (socket !== s) return
      opened = true; meters = fresh()
      // "back": the game is still there and knows everything up to `seen`, so nothing has to be loaded.
      const back = stands && welcomed ? { match: knows ? view.match?.n ?? 0 : 0, seen: late ? 0 : heard } : undefined
      s.send(JSON.stringify({ t: 'enter', ticket: sealed, ...(back && { back }) } satisfies ToProgram))
      if (hidden || slow) s.send(JSON.stringify({ t: 'fit', hidden, slow } satisfies ToProgram))
    }
    s.onmessage = (e: { data: unknown }) => {
      if (socket !== s) return
      wordAt = world.now()
      if (typeof e.data === 'string') text(e.data)
      else if (e.data instanceof ArrayBuffer) packet(e.data)
    }
    s.onclose = (e: { code: number }) => {
      if (socket !== s) return
      socket = null
      const why = CLOSED[e.code as CloseCode] as (typeof CLOSED)[CloseCode] | undefined
      if (quick()) return stop({ is: 'alone', why: 'down' })
      if (!why || why.again) return again(why?.text ?? 'Nobody can be reached right now.')
      stop({ is: 'stopped', text: why.text, again: AGAIN[e.code] ?? null })
    }
  }

  /** A new ticket for the next match. Without it nobody is in it, and that is how a game that was switched off comes to rest. */
  async function renew(left = 3) {
    const mine = turn
    try {
      const a = await world.enter(body())
      if (mine !== turn || over || 'nobody' in a) return
      take(a)
      say({ t: 'ticket', ticket: a.ticket })
    } catch (e) {
      if (mine !== turn || over) return
      const why = said(e)
      if (FINAL.has(why.code ?? '')) return stop({ is: 'stopped', text: why.text, again: null })
      if (left > 1) world.after(2000, () => { if (mine === turn && !over) void renew(left - 1) })
    }
  }

  // ---- What the program says ------------------------------------------------------------------------

  function text(raw: string) {
    const m = readFromProgram(raw)
    if (!m) return
    if (isTalk(m)) return m.t === 'reported' ? void handIn(m.id) : set({ talk: hear(view.talk, m, seat, world.now()) })
    switch (m.t) {
      case 'welcome':
        welcomed = true; tries = 0; seat = m.seat; stopWaiting()
        world.keep(m.open ? m.code : null)
        // Another room, and other people in it. Whoever is only back finds the lines he had. The two numbers that go up go on, or the first answer in here looks like one that was read already.
        set({ step: 'in', code: m.code, open: m.open, ...(chatOf !== m.code && { talk: { ...NO_TALK, says: view.talk.says, asked: view.talk.asked } }) })
        chatOf = m.code
        break
      case 'load': {
        const spec = m.facts.ways.find((w) => w.way === m.way) ?? m.facts.ways[0]!
        const format = m.facts.formats?.find((f) => f.id === m.format), now = format ? oldWay(format) : spec
        const start: RoomStart = { way: now.way, as: now.as, most: now.most, side: now.side, seat, ...(format && { format }) }
        const key = JSON.stringify([view.code, m.load, start, factsKey(m.facts)])
        load = m.load
        // Only the connection was new. The game still stands with exactly this.
        if (key === made && stands) { say({ t: 'ready', load }) } else if (key !== made) {
          made = key; stands = knows = false; post = () => {}
          set({ frame: { key: (view.frame?.key ?? 0) + 1, facts: m.facts, start } })
        }
        // Somebody else came with newer facts. With an older ticket he would play without us.
        if (ticket && ticket.facts !== factsKey(m.facts) && renewedFor !== load) { renewedFor = load; void renew() }
        break
      }
      case 'room': room(m.room); break
      case 'go': {
        // After a crash the program counts from 1 again, but no two matches have the same seed.
        const same = view.match?.n === m.match && seed === m.seed && !view.match.over
        // The next round of the same match comes with a new seed. The number, the run and what it is worth stay, and nobody asks for a result before the end.
        const now = m.more?.round ?? 0, round = !same && view.match?.n === m.match && !view.match.over && now > nth && m.seats.join() === seats.join()
        nth = now; won = m.more?.won ?? []
        begin = world.now() + m.in; seed = m.seed; seats = m.seats; outs = new Map(); heard = 0; late = m.in < 0; parts = 0
        knows = stands
        // The story from the host also has what he said himself, and nobody can see it in there. Only what was said without a connection is surely not in it.
        if (!same) { unheard = []; through = true } else if (late) unheard = unheard.filter((x) => x.off || !x.body)
        if (ticket && view.session && !((same || round) && runs.has(m.match))) runs.set(m.match, { runId: ticket.id, sessionId: view.session.sessionId })
        // The program was gone in the middle of the last one, or he was gone when it said that it is time to ask. Our site knows how it ended.
        if (!same && !round && view.match?.id && !view.match.got) void result(view.match.id, false)
        const start = view.frame?.start, sides = start?.format ? m.more?.sides : start && start.side > 1 ? m.seats.map((_, i) => sideOf(i, start.side)) : undefined
        if (round) setMatch({ places: null })
        else if (!same) set({ match: { n: m.match, id: null, names: named({}), worth: null, got: null, over: null, places: null, midway: m.in < 0, played: m.seats.includes(seat), ...(sides && { sides: Object.fromEntries(m.seats.map((n, i) => [n, sides[i]!])) }) } })
        post(m)
        break
      }
      case 'need': post(m); break
      case 'dealt': unheard = unheard.filter((x) => x.m instanceof ArrayBuffer || x.m.t !== 'deal'); post(m); break
      case 'over': {
        unheard = []
        const places = view.frame?.start.as === 'last' && !view.frame.start.format && view.match?.n === m.match ? standing() : null
        // The game is told what it always is. Only the page says more, where there is no site that does.
        const own = !world.free ? places?.map((p) => p || null) : view.frame?.start.as === 'last' && view.match ? lastPlaces({ seats, sides: view.match.sides, outs, won, why: m.why, at: world.now() - begin }, view.frame.start) : null
        // Whoever came in later is not in the list of the start.
        const later = Object.fromEntries((view.room?.people ?? []).flatMap((p) => (p.side === undefined ? [] : [[p.seat, p.side]])))
        if (view.match?.n === m.match) setMatch({ over: m.why, ...(own && { places: own }), ...((view.match.sides || Object.keys(later).length > 0) && { sides: { ...view.match.sides, ...later } }) })
        post({ t: 'over', match: m.match, why: m.why, places })
        if (anew) { anew = false; say({ t: 'start' }) }
        break
      }
      // A friend has pressed it for all of them: away from here and into an open match, as one party.
      case 'seek': if (view.code && !view.open) { const party = view.code; say({ t: 'leave' }); drop(); begun({ want: 'any', party, ...(m.format && { format: m.format }) }) } break
      case 'ask': if (m.what === 'start') void worth(m.match); else void result(m.match); break
    }
  }

  /** The program has put the lines away. Our site fetches them under this number, and nobody else can. */
  async function handIn(id: string | null) {
    const sessionId = view.session?.sessionId, ok = id && sessionId ? await world.report(id, sessionId).then(() => true, () => false) : false
    set({ talk: says(view.talk, ok ? REPORTED : NOT_REPORTED, !ok) })
  }

  const named = (had: Record<number, string>) => ({ ...had, ...Object.fromEntries((view.room?.people ?? []).map((p) => [p.seat, p.name])) })
  function room(r: RoomInfo) {
    const now = world.now()
    if (r.phase === 'match') {
      const mine = r.people.find((p) => p.seat === r.seat)?.state
      if (view.match && !view.match.played && r.match === view.match.n && (mine === 'playing' || mine === 'out')) view = { ...view, match: { ...view.match, played: true } }
      const there = new Map(r.people.map((p) => [p.seat, p.state]))
      for (const s of seats) if (!outs.has(s) && (!there.has(s) || there.get(s) === 'out')) outs.set(s, Math.max(0, now - begin))
    }
    view = { ...view, room: r, until: r.left === null ? null : now + r.left }
    if (view.match && r.phase !== 'waiting' && r.match === view.match.n) view = { ...view, match: { ...view.match, names: named(view.match.names) } }
    changed()
    if (!through) { const my = r.people.find((p) => p.seat === r.seat)?.state; if (r.phase !== 'match') through = true; else if (my === 'playing' || my === 'out') sayAgain() }
    if (stands) post({ t: 'room', room: r })
  }
  /** The end of a "last" by the program's own words: who was out, and when. */
  function standing(): number[] {
    const side = view.frame?.start.side ?? 1, { places } = lastOf(seats.map((s, i) => ({ side: sideOf(i, side), out: outs.get(s) ?? null })))
    const all = Array.from({ length: ROOM_MOST }, () => 0)
    seats.forEach((s, i) => { all[s] = places[i]! })
    return all
  }

  function packet(b: ArrayBuffer) {
    // Only the numbers are read, never what a game has written. Without them nobody could say after a break what is missing.
    const d = readDown(new Uint8Array(b))
    if (!d) return
    for (const i of d.items) {
      if (i.k === 'event') { heard = Math.max(heard, i.n); if (i.from === seat && i.as === null) answered(i.body) }
      else if (i.k === 'parcel') {
        parts = i.part === 0 ? 1 : parts + 1
        if (i.parts === 0 || parts >= i.parts) late = false
      }
    }
    post({ t: 'net', b })
  }

  // ---- What a match is worth ------------------------------------------------------------------------------

  async function worth(id: string) {
    const sessionId = view.session?.sessionId
    if (!sessionId) return
    // Said again after he was gone for a moment. The session of the start is the one that is in it.
    if (view.match?.id === id && view.match.worth) return
    if (!sessions.has(id)) sessions.set(id, sessionId)
    if (view.match?.id !== id) setMatch({ id, worth: null, got: null })
    try {
      const w = await world.worth(id, sessionId)
      if (view.match?.id === id) setMatch({ worth: w })
    } catch { /* Nobody knows what it is worth, so nothing is said. The result tells it. */ }
  }
  const ticketFor = (q: Asking) => { if (q.renewed) return; q.renewed = true; if (!over) void renew() }
  /** next: this was the end of a match, so a ticket for the next one is needed. */
  async function result(id: string, next = true) {
    const sessionId = sessions.get(id) ?? view.session?.sessionId
    const had = asking.get(id)
    // Somebody asks already, since a moment in which this page was gone. The next match still needs its ticket.
    if (had && next && !had.next) { had.next = true; if (had.on) ticketFor(had) }
    if (!sessionId || had) return
    const mine: Asking = { on: false, next, renewed: false }
    asking.set(id, mine)
    if (view.match && view.match.id === null) setMatch({ id })
    // The answer first and then the ticket, because the site closes the last run before it opens the next one.
    const on = () => { mine.on = true; if (mine.next) ticketFor(mine) }
    world.after(WAIT_FOR_GOT, on)
    for (let i = 0; i < ASKS; i++) {
      let got: MatchGot | null = null
      try { got = await world.got(id, sessionId) } catch { /* asked again below */ }
      on()
      if (got) {
        const current = view.match?.id === id
        if (current) setMatch({ got })
        if (!got.waits) return world.told(got, current)
      }
      await new Promise<void>((go) => { world.after(ASK_AGAIN[Math.min(i, ASK_AGAIN.length - 1)]!, go) })
    }
  }

  // ---- What the game says ------------------------------------------------------------------------------------

  function fromFrame(m: RoomFromGame) {
    if (m.t === 'net') {
      const up = readUp(new Uint8Array(m.b)), now = world.now()
      const own = up?.k === 'event' && up.era === 0
      if (!through && own) return keepSaid(m.b, up.body)
      if (!up || !socket || !opened || !welcomed || !fitsRole(up, host()) || !meters.bytes(now, m.b.byteLength) || !meters[up.k](now)) return
      // The newest state is all that counts, so an old one never waits behind a slow connection.
      if (up.k === 'state' && socket.bufferedAmount > LIMITS.behind.skip) return
      if (own) keepSaid(m.b, up.body)
      return socket.send(m.b)
    }
    if (m.t === 'slow') { slow = m.slow; return say({ t: 'fit', hidden, slow }) }
    if (m.t === 'leave') return leave()
    if (m.t === 'chat') return keys.can && !keys.on ? set({ talk: { ...view.talk, key: m.key, asked: view.talk.asked + (m.open ? 1 : 0) } }) : undefined
    if (m.t === 'together' || m.t === 'proof' || !meters.text(world.now())) return
    if (m.t === 'done' || m.t === 'over' || m.t === 'deal') { keepSaid(m); if (!through) return }
    if (m.t === 'result' && m.says && view.match?.n === m.match && !view.match.places) setMatch({ places: world.free && view.frame ? saidPlaces(m.says, view.frame.start) : m.says.map((p) => p || null) })
    say(m)
  }

  function begun(body: RoomEntryBody) {
    wish = body; tries = 0; over = anew = false; welcomed = false; stopWaiting()
    view = { ...EMPTY, session: view.session, frame: view.frame, code: body.code ?? null, open: body.want !== 'friends', talk: { ...view.talk, on: false } }
    changed()
    const mine = turn + 1
    if (quick()) stopWaiting = world.after(TIMES.giveUp, () => { if (mine === turn && !welcomed) stop({ is: 'alone', why: 'down' }) })
    void goIn()
  }
  function leave() {
    say({ t: 'leave' })
    stop({ is: 'left' })
  }

  return {
    get view() { return view },
    /** The first time, and again after it has stopped. */
    enter: begun,
    fromFrame, leave,
    /** The game stands. to: how to talk to it. */
    ready(to: (m: RoomToGame) => void) {
      post = to; stands = true
      if (view.room) post({ t: 'room', room: view.room })
      post({ t: 'talk', ...keys })
      say({ t: 'ready', load })
    },
    /** The frame is gone. */
    unready() { post = () => {}; stands = knows = false },
    start: () => say({ t: 'start' }),
    /** Alone against computers in a private lobby, and a friend has come: this match ends, and the next one begins with both. */
    anew() { const r = view.room; if (r?.phase !== 'match' || view.open) return; anew = true; say({ t: 'over', era: r.era }) },
    way: (way: RoomStart['way'], format?: string) => say({ t: 'way', way, ...(format && { format }) }),
    /** Friends look for others to play against. Everybody in the room goes along. */
    seek: () => say({ t: 'seek' }),
    /** A line for the chat. Where it goes and whether it may go is up to the program. */
    chat(to: TalkTo, text: string): boolean {
      if (view.step !== 'in' || !socket || !welcomed || !meters.text(world.now())) return false
      say({ t: 'chat', to, text })
      return true
    },
    report: (n: number) => say({ t: 'report', n }),
    /** Only on this page, and only while both are in this room. */
    mute: (who: number, is: boolean) => set({ talk: mute(view.talk, who, is) }),
    /** can: Enter in the game opens the chat. on: the page has the keyboard now, so the game leaves it alone. */
    keys(can: boolean, on: boolean) { if (can === keys.can && on === keys.on) return; keys = { can, on }; if (stands) post({ t: 'talk', ...keys }) },
    hide(is: boolean) { if (is === hidden) return; hidden = is; say({ t: 'fit', hidden, slow }) },
    /** The phone has a connection again: nobody waits for the next try, and a connection that has been silent since then is a dead one. */
    awake() {
      if (over || !welcomed || (socket && world.now() - wordAt < DEAD)) return
      if (socket) { drop(); if (view.step === 'in') { through = false; set({ step: 'lost' }) } }
      if (view.step === 'lost') { stopWaiting(); void goIn() }
    },
    /** Somebody signed in or out. From the next match on he plays as who he is now. */
    renew() { if (view.step === 'in' && view.room?.phase !== 'match' && view.room?.phase !== 'countdown') void renew() },
    /** The run that a rule belongs to, with the session it was opened in. Null outside of a match. */
    run: () => (view.match && !view.match.over ? runs.get(view.match.n) : undefined) ?? null,
    /** The page is gone. */
    end() { say({ t: 'leave' }); turn++; over = true; stopWaiting(); drop() },
  }
}

const AGAIN: Partial<Record<number, string>> = { 4001: 'Play here', 4004: 'Try again', 4006: 'Join again', 1013: 'Try again' }
