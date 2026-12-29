import { randomBytes, randomInt } from 'node:crypto'
import {
  CODE_LENGTH, CODE_LETTERS, LIMITS, openTicket, TIMES,
  meter, type CloseCode, type Mac, type RoomLine, type RoomLook, type RoomMatch, type RoomStats, type Ticket, type ToProgram,
} from '../src/lib/rooms'
import { LATELY, TALK, type Kept, type Report } from '../src/lib/chat-wire'
import { toTell, type OpenLobby } from '../src/lib/lobby'
import { tableFor } from '../src/lib/match'
import { isTry, TRY_LIMITS } from '../src/lib/try-rooms'
import { sharing, type Voice } from './chat'
import { createRoom, type Room } from './room'

// All rooms of this program: who goes into which one, and what our site hears about them. Still no network in here.
// It remembers nothing longer than TIMES.receipt, and nothing on disk.
//
// Rooms of the free try pages (try-rooms.ts) are ordinary rooms, but they never take anything from the players of coin games:
// their people, addresses, rooms and reports are counted apart, they are the first to go when there is too much to do, and
// nobody can ask for their matches.

export interface LobbyOptions {
  mac: Mac
  /** The time of day, only for tickets. Everything else runs on `now`, which never jumps. */
  today: () => number
  /** Tests give their own. */
  random?: () => number
  /** The computer has so much to do that new people would make it bad for all. Whoever comes back to his seat still gets in. */
  crowded?: () => boolean
  /** The same for try pages. It comes sooner. */
  loaded?: () => boolean
  /** An error in one room closes that room and nothing else. */
  oops?: (e: unknown) => void
  /** A ticket that is not good. old: the clocks of the two computers differ, or it was on its way for very long. key: not signed with our key. */
  odd?: (what: 'old' | 'used' | 'key') => void
}
/** Somebody who has got in. */
export interface Guest {
  /** False: he has left. */
  text(m: ToProgram, now: number): boolean
  binary(b: Uint8Array, now: number): void
  /** The connection is gone, since this moment. */
  lost(since: number): void
}
/** sent: bytes that have gone out to its people since the last look. flow: the same for a second, over some seconds. Only of try pages. */
type Entry = { readonly key: string; readonly room: Room; due: number; sent: number; flow: number }

/** So long a ticket is still good after its time, because the clocks of two servers never show quite the same. Each is good once all the same. */
const SLACK = 30_000
/** After its start the program lets everybody in who says that he comes back, also when it has much to do. They were all here a moment ago. */
const WARM = 60_000
/** Friends who go to strangers together need a fresh ticket each, and then all of them are here within this. */
const PARTY = 30_000
/** So often the program looks how much goes out to try pages, and over so many looks it is smoothed. What a packet takes on the line besides what is in it. */
const LOOK = 1000, SMOOTH = 4, PACKET = 60
/** After rooms were closed for that, nobody new comes in from try pages for so long. Otherwise the same people are back within a second and send as much again. */
const PAUSE = 30_000
/** People at one address on try pages who have said nothing for so long are forgotten. */
const VOICE = 2 * LATELY

/** Our site fetches a report within a second. Until then it is here, and so many at most. Above that the oldest goes, which was fetched long ago: else a few people could use up the places and nobody could report them. */
const REPORT = { keep: 600_000, most: 300 } as const

const newCode = () => Array.from(randomBytes(CODE_LENGTH), (b) => CODE_LETTERS[b & 31]!).join('')
const secure = () => randomInt(2 ** 32) / 2 ** 32

export type Lobby = ReturnType<typeof createLobby>
export function createLobby({ mac, today, random = secure, crowded = () => false, loaded = crowded, oops = () => {}, odd = () => {} }: LobbyOptions) {
  const rooms = new Map<string, Entry>(), guests = new Set<{ game: string; open: boolean; from: string | null; free: boolean }>()
  /** Which room knows about a match, and which results the site has got. */
  const matches = new Map<string, Entry>(), told = new Set<string>()
  /**
   * Tickets that were used, until they run out. Each is good for one time. A fresh one for the same run is another ticket.
   * And runs that were in a match: none is in a second one. Both on `now`, so a clock that is set back makes nothing good again.
   */
  const used = new Map<string, number>(), played = new Map<string, number>()
  /** What each address of the try pages has said lately in public lobbies. There anybody is somebody new with every visit, so his own number would limit nothing. */
  const voices = new Map<string, Voice & { at: number }>()
  let looked = 0, pause = 0
  let resting = false, tidied = 0, began: number | null = null
  /** How many people come with a party. Its name is the code of the room they were in. */
  const parties = new Map<string, { n: number; until: number }>()
  let latest = 0
  /** The owner has switched the chat off. And what people have reported from it. */
  let quiet = false
  const reports = new Map<string, Kept & { game: string }>()

  /** The code of another game opens a room of its own. Nobody comes from one game into the room of another. */
  const keyOf = (game: string, code: string) => `${code} ${game}`
  function make(first: Ticket, code: string, now: number): Entry {
    const free = isTry(first.game)
    // A match of a try page is not on the list. So nobody can ever ask for its result, and a program that stops does not wait until somebody has.
    const id = () => { const m = randomBytes(18).toString('base64url'); if (!free) matches.set(m, e); return m }
    const expect = (party: string) => parties.get(keyOf(first.game, party))?.n ?? 1, seek = (party: string, n: number) => { parties.set(keyOf(first.game, party), { n, until: latest + PARTY }) }
    const keep = (r: Kept) => { const same = [...reports].filter(([, x]) => isTry(x.game) === free); if (same.length >= (free ? TRY_LIMITS.reports : REPORT.most)) reports.delete(same[0]![0]); const no = randomBytes(18).toString('base64url'); reports.set(no, { ...r, game: first.game }); return no }
    const e: Entry = { key: keyOf(first.game, code), room: createRoom({ code, met: first.met, first, now, random, id, played, expect, seek, quiet: () => quiet, keep }), due: now + random() * TIMES.gather, sent: 0, flow: 0 }
    rooms.set(e.key, e)
    return e
  }
  function voice(from: string): Voice {
    const v = voices.get(from) ?? { said: [], rate: meter(TALK.perSecond, TALK.atOnce), at: latest }
    v.at = latest; voices.set(from, v)
    return v
  }
  const flow = () => tryRooms().reduce((n, e) => n + e.flow, 0)
  /** A room of a try page is closed. Nothing is lost with it. */
  function drop(e: Entry, no: CloseCode) { rooms.delete(e.key); within(e, () => e.room.shut(no), undefined) }
  /**
   * There is far too much to do. A part of the rooms of try pages goes, one at least, and those where most people play first: the
   * traffic of a room grows faster than its people, so the fewest are disturbed like that. false: nobody is in any of them.
   */
  function shed(part = 0): boolean {
    const all = tryRooms().map((e) => ({ e, plays: within(e, () => e.room.busy(), false), people: within(e, () => e.room.people(), 0) })).filter((x) => x.people > 0)
    const first = all.toSorted((a, b) => Number(b.plays) - Number(a.plays) || b.people - a.people).slice(0, Math.max(1, Math.ceil(all.length * part)))
    for (const { e } of first) drop(e, 1013)
    return first.length > 0
  }
  /** Every second. A few people who send as much as they may cost little work and a lot of line, so the load alone would not notice them. */
  function measure(now: number) {
    const passed = now - looked
    if (passed < LOOK) return
    looked = now
    const all = tryRooms()
    for (const e of all) { e.flow += ((e.sent * 1000) / passed - e.flow) / SMOOTH; e.sent = 0 }
    let sum = flow()
    for (const e of all.toSorted((a, b) => b.flow - a.flow)) { if (sum <= TRY_LIMITS.line) break; sum -= e.flow; drop(e, 1013); pause = now + PAUSE }
  }
  const tryRooms = () => [...rooms.values()].filter((e) => isTry(e.room.game))
  /** A new room. null: try pages have all of theirs. One that nobody is connected to makes room, and its link still opens a new one. */
  function fresh(t: Ticket, code: string, now: number): Entry | null {
    const all = isTry(t.game) ? tryRooms() : []
    if (all.length >= TRY_LIMITS.rooms) {
      const empty = all.find((e) => within(e, () => e.room.people(), 0) === 0)
      if (!empty) return null
      rooms.delete(empty.key)
    }
    return make(t, code, now)
  }
  /** Runs something in a room. When it breaks, only this room is gone, and the site hears that its matches are not known. */
  function within<T>(e: Entry, fn: () => T, otherwise: T): T {
    try { return fn() } catch (error) {
      oops(error)
      rooms.delete(e.key)
      for (const [id, x] of matches) if (x === e) { matches.delete(id); told.delete(id) }
      try { e.room.shut(1012) } catch (again) { oops(again) }
      return otherwise
    }
  }

  /** The room this ticket names. The code of a room of friends is none for strangers: he goes to whoever is here. */
  function named(t: Ticket): Entry | undefined {
    const e = t.room === null ? undefined : rooms.get(keyOf(t.game, t.room))
    return e && t.met === 'open' && e.room.met !== 'open' ? undefined : e
  }
  const openOnes = (game: string) => [...rooms.values()].filter((e) => e.room.game === game && e.room.met === 'open')
  /** Where he has a seat already. */
  function seatOf(t: Ticket): Entry | undefined {
    const there = named(t)
    if (there) return within(there, () => there.room.has(t.p), false) ? there : undefined
    return t.met === 'open' ? openOnes(t.game).find((e) => within(e, () => e.room.sits(t.p), false)) : undefined
  }
  function placeFor(t: Ticket, now: number): Entry | null {
    const there = named(t)
    if (there) return there
    if (t.met === 'link') return fresh(t, t.room ?? newCode(), now)
    // To his friends, also when their match runs already: then he is in the next one.
    const friends = t.party ? openOnes(t.game).find((e) => within(e, () => e.room.party(t.party!), false)) : undefined
    if (friends) return friends
    // Whoever is here. Also when an open room is gone since the last visit, for example after a restart: all of them meet again like this.
    // Nobody on a try page is put beside somebody who has closed his: he would wait a minute for nobody.
    const free = isTry(t.game), fit = openOnes(t.game).filter((e) => !free || within(e, () => e.room.people() > 0, false)).flatMap((e) => within(e, () => { const s = e.room.suits(t, now); return s ? [{ e, ...s, runs: e.room.look(now).phase === 'match' }] : [] }, []))
    if (t.facts.formats) return tableFor(fit.map((f) => ({ ...f, format: f.format ?? '', most: f.most ?? 0, takes: true })), t.wants ?? null, t.opens)?.e ?? fresh(t, newCode(), now)
    const best = (list: typeof fit) => list.toSorted((a, b) => b.people - a.people || a.inMs - b.inMs)[0]?.e
    // One that starts soon, else a match that lets people in, else one to watch until the next match, else a new one.
    return best(fit.filter((r) => !r.runs && r.inMs <= TIMES.soon)) ?? best(fit.filter((r) => r.runs && r.inMs < Infinity)) ?? best(fit.filter((r) => r.inMs === Infinity)) ?? fresh(t, newCode(), now)
  }

  function open(sealed: string, now: number): Ticket | null {
    const day = today(), t = openTicket(sealed, mac, -Infinity), stamp = sealed.slice(sealed.indexOf('.') + 1)
    const wrong = !t ? 'key' : used.has(stamp) ? 'used' : t.until + SLACK <= day ? 'old' : null
    if (!t || wrong) { odd(wrong ?? 'key'); return null }
    used.set(stamp, now + t.until + SLACK - day)
    return t
  }

  return {
    enter(sealed: string, back: { match: number; seen: number } | undefined, line: RoomLine, now: number): Guest | { no: CloseCode } {
      latest = now; began ??= now
      const t = open(sealed, now)
      if (!t) return { no: 4003 }
      const free = isTry(t.game), { people, perAddress } = free ? TRY_LIMITS : LIMITS.program, same = [...guests].filter((g) => g.free === free)
      const seat0 = seatOf(t)
      // Until the end somebody can still come back into the match he is in.
      if (resting && !(seat0 && within(seat0, () => seat0.room.busy() && seat0.room.sits(t.p), false))) return { no: 1012 }
      // Whoever has a seat gets back to it, however full it is. A page can say that it comes back without having been here.
      // Rooms of try pages make room for a player of a coin game, and only when there are none left he is refused.
      if (!seat0 && (same.length >= people || (t.a !== null && same.filter((g) => g.from === t.a).length >= perAddress) || (free ? loaded() || now < pause || flow() > TRY_LIMITS.calm : crowded() && !(back && now - began < WARM) && !shed()))) return { no: 1013 }
      const e = seat0 ?? placeFor(t, now)
      if (!e) return { no: 1013 }
      const { room } = e, me = { game: t.game, open: room.met === 'open', from: t.a, free }
      let seat = -1, gone = false
      const leave = () => { gone = true; guests.delete(me) }
      // Whoever comes by quick join, comes without a code, also when his page still knows an old one.
      const ticket = room.met === 'open' && t.room !== room.code ? { ...t, room: null } : t
      const got = within(e, () => sharing(free && ticket.met === 'open' && ticket.a !== null ? voice(ticket.a) : undefined, () => room.enter(ticket, { ...line, text: (m) => { if (free) e.sent += PACKET + JSON.stringify(m).length; line.text(m) }, binary: (b) => { if (free) e.sent += PACKET + b.length; line.binary(b) }, close: (no) => { leave(); line.close(no) } }, now, back)), { no: 1012 } as const)
      if ('no' in got) return got
      seat = got.seat
      if (!gone) guests.add(me)
      const guest: Guest = {
        text(m, now) {
          if (gone) return true
          if (m.t === 'enter' || m.t === 'ticket') {
            const fresh = m.t === 'ticket' ? open(m.ticket, now) : null
            if (!fresh || !within(e, () => room.renew(seat, fresh, now), true)) { guest.lost(now); line.close(4003) }
            return true
          }
          if (m.t === 'leave') leave()
          within(e, () => room.text(seat, m, now), undefined)
          return m.t !== 'leave'
        },
        binary(b, now) { if (!gone) within(e, () => room.binary(seat, b, now), undefined) },
        lost(since) { if (!gone) { leave(); within(e, () => room.lost(seat, since), undefined) } },
      }
      return guest
    },

    /** Often. Each room moves on every TIMES.gather, and not all of them at the same moment. */
    tick(now: number) {
      latest = now; began ??= now
      measure(now)
      for (const e of rooms.values()) {
        if (now < e.due) continue
        e.due = Math.max(e.due + TIMES.gather, now + TIMES.gather / 2)
        within(e, () => {
          e.room.tick(now)
          if (resting && !e.room.busy()) e.room.shut(1012)
          if (e.room.forgotten(now)) rooms.delete(e.key)
        }, undefined)
      }
      if (now - tidied < 10_000) return
      tidied = now
      for (const [t, until] of used) if (until <= now) used.delete(t)
      for (const [p, { until }] of parties) if (until <= now) parties.delete(p)
      for (const [id, r] of reports) if (now - r.at > REPORT.keep) reports.delete(id)
      for (const [from, v] of voices) if (now - v.at > VOICE) voices.delete(from)
      for (const [run, since] of played) if (now - since > 2 * TIMES.receipt) played.delete(run)
      for (const [id, e] of matches) if (!within(e, () => e.room.one(id, now), null)) { matches.delete(id); told.delete(id) }
    },

    shed,

    // ---- What our site asks ---------------------------------------------------------------

    matches: (ids: readonly string[], now: number): (RoomMatch | null)[] => ids.map((id) => {
      const e = matches.get(id), m = e ? within(e, () => e.room.one(id, now), null) : null
      if (m?.phase === 'over') told.add(id)
      return m
    }),
    /** Nobody there is no error: whoever goes in opens the room again. */
    look(game: string, code: string, now: number): RoomLook {
      const e = rooms.get(keyOf(game, code)), nobody: RoomLook = { names: [], people: 0, most: 0, way: null, phase: 'waiting', left: null }
      return e ? within(e, () => e.room.look(now), nobody) : nobody
    },
    /** From the next moment on nobody writes in any room, or people can again where the creator lets them. */
    chatOff(is: boolean) { quiet = is },
    /** What somebody has reported. It stays a while, because an answer can get lost on the way. */
    report(id: string, now: number): Report | null {
      const r = reports.get(id)
      if (!r) return null
      const { at, lines, ...rest } = r, ago = (t: number) => Math.max(0, Math.round(now - t))
      return { id, ...rest, ago: ago(at), lines: lines.map(({ at: t, ...l }) => ({ ...l, ago: ago(t) })) }
    },
    /** open: only those whom a stranger could meet. lobbies: what the list on the page of a game shows, without anything that tells one from the other. tries: this program knows the rooms of try pages. A site offers them only then. */
    stats(now: number): RoomStats & { open: Record<string, number>; tries: true } {
      const games: Record<string, number> = Object.create(null), open: Record<string, number> = Object.create(null), all: Record<string, OpenLobby[]> = Object.create(null)
      for (const g of guests) { games[g.game] = (games[g.game] ?? 0) + 1; if (g.open) open[g.game] = (open[g.game] ?? 0) + 1 }
      for (const e of rooms.values()) { const l = within(e, () => e.room.shown(now), null); if (l) (all[e.room.game] ??= []).push(l) }
      return { people: guests.size, tries: true, games, open, lobbies: Object.fromEntries(Object.entries(all).map(([game, l]) => [game, toTell(l)])) }
    },

    // ---- Stopping -------------------------------------------------------------------------------

    /** Nobody new comes in and nothing begins. Matches that run go on, but not those of try pages: players of coin games would wait for something that counts nowhere. */
    rest() { resting = true; for (const e of tryRooms()) drop(e, 1012); for (const e of rooms.values()) within(e, () => e.room.rest(), undefined) },
    /** They end now, and nobody has won. */
    halt(now: number) { for (const e of rooms.values()) within(e, () => e.room.halt(now), undefined) },
    /** Matches that are not over yet, and results that the site has not got. */
    left(now: number): { running: number; untold: number } {
      const running = [...rooms.values()].filter((e) => within(e, () => e.room.busy(), false)).length
      const untold = [...matches].filter(([id, e]) => !told.has(id) && within(e, () => e.room.one(id, now)?.phase === 'over', false)).length
      return { running, untold }
    },
    /** Every match that can be asked for. */
    known: () => matches.keys(),
    /** Of those: people and rooms of try pages, and how many bytes a second go out to them. */
    tries: () => ({ people: [...guests].filter((g) => g.free).length, rooms: tryRooms().length, flow: Math.round(flow()) }),
    size: () => ({ people: guests.size, rooms: rooms.size, matches: [...rooms.values()].filter((e) => within(e, () => e.room.busy(), false)).length }),
  }
}
