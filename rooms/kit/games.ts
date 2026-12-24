import { chance } from './time'
import type { GoMore } from '../../src/lib/match'
import { zoneAt, type Deal, type RoomInfo, type RoomKind, type RoomWay } from '../../src/lib/rooms'

// Pretend games, one of each kind. They have no picture, but they keep to the rules a real one has to keep to: everybody
// decides about himself, the host about the computers, and what all share changes only in on(), in the order of the program.
// digest() is what has to be the same on every screen.

export interface Ev { n: number; at: number; from: number; as: number | null; card: number | null; name: string; data: any }
export interface Hands {
  /** to: a seat, or everybody when left out. as: the host speaks for a computer. open: place of the card in the own pile. */
  send(name: string, data?: unknown, o?: { to?: number; as?: number; open?: number }): void
  done(): void
  over(): void
  deal(d: Deal): void
}
export interface Scene { me: number; seats: readonly number[]; seed: number; way: RoomWay; as: RoomKind | null; most: number; side: number; bots: boolean; minutes: number; /** Only in a format. */ more?: GoMore }
export interface PretendGame {
  on(e: Ev): void
  think(clock: number, hands: Hands, room: RoomInfo, host: boolean): void
  dealt?(piles: (number | null)[][] | null): void
  /** The own figure, a few times a second. And what came from another one. */
  state(): Uint8Array
  seen(from: number, body: Uint8Array): void
  score(): number
  places(): number[] | null
  digest(): string
}
export type MakeGame = (s: Scene) => PretendGame

/** Whoever has more has the better place. The same number is a tie, and 0 is an empty seat. */
const placed = (points: ReadonlyMap<number, number>) => Array.from({ length: 8 }, (_, i) => (points.has(i) ? 1 + [...points.values()].filter((p) => p > points.get(i)!).length : 0))
/** The seats computers take: the free ones, in their order. */
const computers = (s: Scene, n: number) => (s.bots ? Array.from({ length: 8 }, (_, i) => i).filter((i) => !s.seats.includes(i)).slice(0, Math.max(0, n - s.seats.length)) : [])
const active = (room: RoomInfo, seat: number) => room.people.some((p) => p.seat === seat && p.state === 'playing')
const spot = (x: number, z = 0) => new Uint8Array(new Float32Array([x, z, 0, 0, 0, 0, 0]).buffer)

/** Side by side. A box on the road belongs to whoever the program heard first. */
export const race = (metres = 400): MakeGame => (s) => {
  const speed = (seat: number) => 20 + chance(s.seed + seat * 977)() * 5
  const owner = new Map<number, number>(), home = new Map<number, number>(), where = new Map<number, number>(), bots = computers(s, 4)
  let at = 0, from = -1, box = 0
  return {
    on(e) {
      const who = e.as ?? e.from
      if (e.name === 'box' && !owner.has(e.data)) owner.set(e.data, who)
      if (e.name === 'home' && !home.has(who)) home.set(who, e.at)
    },
    think(clock, hands, room, host) {
      if (from < 0) from = clock
      const old = at
      at = ((clock - from) / 1000) * speed(s.me)
      if (Math.floor(at / 50) > box && at < metres) hands.send('box', box = Math.floor(at / 50))
      if (old < metres && at >= metres) { hands.send('home'); hands.done() }
      if (host) for (const b of bots) if (!active(room, b) && !home.has(b) && (clock / 1000) * speed(b) >= metres) hands.send('home', null, { as: b })
    },
    state: () => spot(at),
    seen(seat, b) { where.set(seat, new Float32Array(b.slice().buffer)[0]!) },
    score: () => (home.has(s.me) ? Math.max(0, Math.round(100_000 - home.get(s.me)!)) : 0),
    places: () => placed(new Map([...new Set([...s.seats, s.me, ...bots])].map((x) => [x, home.has(x) ? -home.get(x)! : -Infinity]))),
    digest: () => JSON.stringify([[...owner], [...home]]),
  }
}

/** Together against waves. The host brings them, and the shot that the program heard first gets the point. */
export const team = (waves = 4): MakeGame => (s) => {
  const alive = new Map<number, number>(), kills = new Map<number, number>(), dice = chance(s.seed + s.me * 31)
  let wave = 0, last = -Infinity, shot = 0, said = 0
  return {
    on(e) {
      if (e.name === 'wave' && e.data === wave + 1) { wave++; for (let i = 0; i < 6; i++) alive.set(wave * 10 + i, 60) }
      if (e.name === 'hit' && alive.has(e.data)) {
        const left = alive.get(e.data)! - 20
        if (left > 0) alive.set(e.data, left)
        else { alive.delete(e.data); kills.set(e.from, (kills.get(e.from) ?? 0) + 1) }
      }
    },
    think(clock, hands, _, host) {
      if (host && !alive.size && wave < waves && clock - last > 1000) { last = clock; hands.send('wave', wave + 1) }
      if (host && !alive.size && wave === waves && clock - said > 1000) { said = clock; hands.over() }
      if (alive.size && clock - shot > 250) { shot = clock; hands.send('hit', [...alive.keys()][Math.floor(dice() * alive.size)]) }
    },
    state: () => spot(s.me), seen() {},
    score: () => (kills.get(s.me) ?? 0) * 10,
    places: () => null,
    digest: () => JSON.stringify([wave, [...alive], [...kills].toSorted(([a], [b]) => a - b)]),
  }
}

/** For points. A hit goes to the one it hits, and only he says whether he fell. */
export const fight = (): MakeGame => (s) => {
  const points = new Map(s.seats.map((x) => [x, 0])), dice = chance(s.seed + s.me * 31)
  let health = 100, back = 0, shot = 0, clock = 0, voted = false
  const hands: { it: Hands | null } = { it: null }
  return {
    on(e) {
      if (e.name === 'hit' && e.data.to === s.me && health > 0 && (health -= e.data.by) <= 0) { back = clock + 3000; hands.it?.send('fell', e.from) }
      // A hit reaches only two screens. What all of them count hangs on what all of them hear.
      if (e.name === 'fell') for (const x of [e.from, e.data]) points.set(x, (points.get(x) ?? 0) + (x === e.data ? 1 : 0))
    },
    think(now, h, room) {
      clock = now; hands.it = h
      if (health <= 0 && now >= back) health = 100
      const others = room.people.filter((p) => p.seat !== s.me && p.state === 'playing')
      if (health > 0 && now - shot > 300 && others.length) { shot = now; const { seat } = others[Math.floor(dice() * others.length)]!; h.send('hit', { to: seat, by: 10 + Math.floor(dice() * 15) }, { to: seat }) }
      if (s.minutes > 0 && now >= s.minutes * 60_000 && !voted) { voted = true; h.over() }
    },
    state: () => spot(health), seen() {},
    score: () => (points.get(s.me) ?? 0) * 100,
    places: () => placed(new Map([[s.me, 0], ...points])),
    digest: () => JSON.stringify([...points].toSorted(([a], [b]) => a - b)),
  }
}

/** Nobody comes back. liar: a browser that takes no hit and never says that it is beaten. deadly: how much a hit costs. */
export const last = ({ liar = false, deadly = 15, aims = true } = {}): MakeGame => (s) => {
  const out = new Map<number, number>(), dice = chance(s.seed + s.me * 31), length = s.minutes > 0 ? s.minutes * 60_000 : 300_000
  /** What each other seat must have lost, in whole healths. */
  const owes = new Map<number, number>(), where = new Map<number, [number, number]>()
  let health = 100, before = 0, shot = 0, x = dice() * 60 - 30, z = dice() * 60 - 30, hands: Hands | null = null, over = false
  const fall = () => { if (health <= 0 && !over && !liar) { over = true; hands?.send('fell'); hands?.done() } }
  return {
    on(e) {
      if (e.name === 'fell') out.set(e.from, e.at)
      if (e.name === 'hit' && e.data.to === s.me && !over) { health -= e.data.by; fall() }
      else if (e.name === 'hit') owes.set(e.data.to, (owes.get(e.data.to) ?? 0) + e.data.by / 100)
    },
    think(now, h, room) {
      hands = h
      const ring = zoneAt(now, length, s.seed, { x: 0, z: 0, r: 60 }), far = Math.hypot(x - ring.next.x, z - ring.next.z), dt = Math.max(0, now - before) / 1000
      before = now
      if (over) return
      // Walks to where the ring will be.
      if (far > ring.next.r * 0.7) { const go = Math.min(far, 5 * dt); x += ((ring.next.x - x) / far) * go; z += ((ring.next.z - z) / far) * go }
      const outside = (a: number, b: number) => Math.hypot(a - ring.x, b - ring.z) >= ring.r
      if (outside(x, z)) { health -= ring.hurt * 100 * dt; fall() }
      for (const [seat, [a, b]] of where) if (!out.has(seat) && outside(a, b)) owes.set(seat, (owes.get(seat) ?? 0) + ring.hurt * dt)
      const others = room.people.filter((p) => p.seat !== s.me && s.seats.includes(p.seat) && p.state === 'playing' && !out.has(p.seat))
      if (aims && now - shot > 400 && others.length) { shot = now; h.send('hit', { to: others[Math.floor(dice() * others.length)]!.seat, by: Math.round(deadly * dice()) }) }
    },
    state: () => spot(x, z),
    seen(seat, b) { const v = new Float32Array(b.slice().buffer); where.set(seat, [v[0]!, v[1]!]) },
    score: () => Math.round(before / 100),
    // In "last" the program knows the places. The screen only says whom it doubts.
    places: () => Array.from({ length: 8 }, (_, i) => (!s.seats.includes(i) ? 0 : i !== s.me && !out.has(i) && (owes.get(i) ?? 0) > 2 ? 0 : 1)),
    digest: () => JSON.stringify([...out]),
  }
}

/** Two, one after the other, with cards. The higher card wins the round. Alone against a computer the host plays for it. */
export const turns = (cards = 8): MakeGame => (s) => {
  const two = [...s.seats, ...computers(s, 2)], played: { who: number; card: number | null }[] = []
  let mine: number[] | null = null, asked = false, since = 0, wait = false, voted = false, now = 0
  return {
    on(e) { if (e.name === 'play') { played.push({ who: e.as ?? e.from, card: e.card }); since = now; wait = false } },
    dealt(piles) { mine = piles?.[two.indexOf(s.me)] as number[] ?? null },
    think(clock, h, _, host) {
      now = clock
      if (!asked) { asked = true; h.deal({ piles: two.map((_, i) => Array.from({ length: cards }, (_, k) => i * 100 + k)), opening: { cards: 3, least: 1, of: [0, 1, 2, 100, 101, 102] } }); return }
      if (!mine || !s.seats.includes(s.me)) return
      if (played.length >= cards * 2) { if (!voted) { voted = true; h.over() } return }
      const who = two[played.length % 2]!, open = played.filter((p) => p.who === who).length
      if (wait || clock - since < 400) return
      if (who === s.me) { wait = true; h.send('play', null, { open }) }
      else if (host && !s.seats.includes(who)) { wait = true; h.send('play', null, { as: who, open }) }
    },
    state: () => spot(played.length), seen() {},
    score: () => played.filter((p) => p.who === s.me).length,
    places: () => placed(new Map(two.map((x) => [x, played.reduce((n, p) => n + (p.who === x ? (p.card ?? 0) % 100 : 0), 0)]))),
    digest: () => JSON.stringify(played),
  }
}
