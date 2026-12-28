import { oldWay, type MatchFormat } from '../../src/lib/match'
import { factsKey, readMatches, sealTicket, TIMES, type Facts, type Mac, type Met, type RoomKind, type RoomMatch, type RoomWay, type Ticket } from '../../src/lib/rooms'
import { macOf, roomsKey } from '../key'
import { createLobby } from '../lobby'
import { fight, last, race, team, turns, type MakeGame } from './games'
import { createPlayer, type Player, type PlayerOptions } from './player'
import { chance, fakeTime, type Time } from './time'
import { toLobby, type Connect, type WireOptions } from './wire'

// Whole matches in plain Node, without a browser, a network or waiting. For the tests of the program, and for everybody
// who wants to know how his part behaves with a bad connection:
//
//   const b = createBench({ seed: 1 })
//   const [ada, bob] = [b.join({ kind: 'race', wire: { ping: 150, loss: 0.01 } }), b.join({ kind: 'race' })]
//   b.time.until(() => ada.overs.length > 0)

export type Kind = 'team' | RoomKind
export const KINDS = ['race', 'team', 'fight', 'last', 'turns'] as const satisfies Kind[]
const GAMES: Record<Kind, MakeGame> = { race: race(), team: team(), fight: fight(), last: last(), turns: turns() }
const MOST: Record<Kind, number> = { race: 8, team: 4, fight: 8, last: 8, turns: 2 }

/** What our site says about a pretend game of this kind. */
export const factsOf = (kind: Kind, o: { minutes?: number; most?: number; side?: number; bots?: boolean; version?: number } = {}): Facts => ({
  version: o.version ?? 1, settings: { dials: {}, look: {}, minutes: o.minutes ?? 0 } as Facts['settings'],
  ways: [{ way: kind === 'team' ? 'team' : 'versus', as: kind === 'team' ? null : kind, most: o.most ?? MOST[kind], side: o.side ?? 1, bots: o.bots ?? true }],
})

/** The same with formats of a creator. `ways` has the old way of each, like our site writes it. */
export const formatFacts = (formats: MatchFormat[], minutes = 0): Facts => {
  const ways = [...new Map(formats.map((f) => { const w = oldWay(f); return [w.way, { ...w, most: Math.min(w.most, 8), side: Math.min(w.side, 4) }] as const })).values()]
  return { version: 1, settings: { dials: {}, look: {}, minutes } as Facts['settings'], ways, formats }
}

export interface Who { p?: string; a?: string | null; animal?: number; looks?: string[] }
/** The part of our site that signs tickets. today: the time of day in milliseconds. */
export function pretendSite(mac: Mac, today: () => number, seed = 1) {
  const r = chance(seed ^ 0x5eed), letters = 'abcdefghijklmnopqrstuvwxyz0123456789'
  const word = (n: number) => Array.from({ length: n }, () => letters[Math.floor(r() * letters.length)]).join('')
  let made = 1
  return {
    word,
    /** New facts of a game: from now on every ticket has them. */
    newer: () => { made++ },
    ticket(facts: Facts, o: Partial<Ticket> & Who = {}): Ticket {
      return { v: 1, id: `run-${word(20)}`, until: today() + TIMES.ticket, game: 'pretend', room: null, met: 'open', way: facts.ways[0]!.way, facts, made, p: `person-${word(16)}`, a: null, animal: Math.floor(r() * 32), looks: [], ...o }
    },
    seal: (t: Ticket) => sealTicket(t, mac),
  }
}

export interface JoinOptions extends Who, Partial<Omit<PlayerOptions, 'time' | 'connect' | 'ticket' | 'game'>> {
  kind?: Kind; facts?: Facts; game?: MakeGame
  /** The page of which game this is. */
  of?: string
  wire?: WireOptions; met?: Met; way?: RoomWay; room?: string | null; wants?: string | null; party?: string | null; opens?: boolean; /** What our site says about the chat. */ chat?: boolean
  /** Another way to the program than the pretend one. */
  connect?: Connect
}

export type Bench = ReturnType<typeof createBench>
export function createBench({ seed = 1, wire = { ping: 40 }, oops = (e: unknown) => { throw e }, crowded, loaded }: { seed?: number; wire?: WireOptions; oops?: (e: unknown) => void; /** How much the program has to do, see LobbyOptions. */ crowded?: () => boolean; loaded?: () => boolean } = {}) {
  const time = fakeTime(), start = 1_800_000_000_000, today = () => start + Math.floor(time.now()), mac = macOf(roomsKey('only for tests')), site = pretendSite(mac, today, seed)
  const lobby = createLobby({ mac, today, random: chance(seed), oops, ...(crowded && { crowded }), ...(loaded && { loaded }) })
  let count = 0, pace = 5
  const tick = () => { lobby.tick(time.now()); time.after(pace, tick) }
  tick()
  return {
    time, today, mac, site, lobby,
    /** Nothing happens any more, only the hours go by. */
    sleep(ms: number) { pace = 500; time.run(ms); pace = 5 },
    /** A pretend player who goes in now. */
    join(o: JoinOptions = {}): Player & { p: string; facts: Facts } {
      const kind = o.kind ?? 'race', who = { p: o.p ?? `person-${site.word(16)}`, facts: o.facts ?? factsOf(kind) }, animal = o.animal ?? count % 32
      const ticket = (room: string | null) => site.seal(site.ticket(player.facts, { p: player.p, a: o.a ?? null, animal, looks: o.looks ?? [], met: o.met ?? 'open', way: o.way ?? player.facts.ways[0]!.way, room, game: o.of ?? 'pretend', ...(o.wants !== undefined && { wants: o.wants }), ...(o.party !== undefined && { party: o.party }), ...(o.opens && { opens: true }), ...(o.chat !== undefined && { chat: o.chat }) }))
      // facts can be changed later: what the site says then is in the next ticket.
      const player: Player & typeof who = Object.assign(createPlayer({ ...o, time, connect: o.connect ?? toLobby(lobby, time, o.wire ?? wire, seed * 1000 + count++), ticket, game: o.game ?? GAMES[kind] }), who)
      player.enter(o.room ?? null)
      return player
    },
    /** What our site hears about a match, through the same parser. */
    ask(id: string): RoomMatch | null {
      const all = readMatches(JSON.stringify({ matches: lobby.matches([id], time.now()) }), [id])
      if (!all) throw new Error('An answer the site cannot read')
      return all[0]!
    },
    receipt(id: string) { const m = this.ask(id); if (!m?.receipt) throw new Error(`No receipt: ${m?.phase ?? 'not known'}`); return m.receipt },
  }
}
export { factsKey, type Time }
