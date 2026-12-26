import { expect, test } from 'vitest'
import type { HostToGame } from '../src/lib/bridge'
import { readCard, readDown, type DownItem } from '../src/lib/rooms'
import { table, type Chair } from './room-kit'

// The duel with cards between two people, on the real rooms program with bad connections. What matters: both see the same
// duel, nobody has the cards of the other one on his computer, a move that is not allowed does nothing, and there is an
// end when somebody leaves, sleeps or loses his connection.

interface Side { hp: number; hand: { uid: number; id: string | null }[]; deck: (string | null)[]; board: { uid: number; id: string; attack: number; health: number }[]; candles: number; lit: number }
interface Duel { turn: number; round: number; winner: number; sides: [Side, Side] }
interface Match { duel: Duel | null; step: number; first: number; tally: [number, number]; places: Map<number, number>; chosen: (string | null)[]; why: string; clock: number; passes: [number, number] }
interface Night { match: Match; play: { free: boolean; act(m: object): boolean; end(): void }; choice: { open: boolean; take(i: number): void }; state: string; stage: { queue: unknown[]; order: number[][]; info: { hp: number }[]; hand: { cards: { uid: number }[] } } }
const nightOf = (c: Chair) => (c.made!.inside as { night: Night }).night
const matchOf = (c: Chair) => nightOf(c).match
/** The duel as this screen has it, with the seats in one order, so two screens can be compared. Hidden cards are left out. */
const seen = (c: Chair) => {
  const m = matchOf(c), d = m.duel, me = c.seat
  if (!d) return null
  const side = (seat: number) => { const s = d.sides[seat === me ? 0 : 1]; return { hp: s.hp, candles: s.candles, lit: s.lit, deck: s.deck.length, hand: s.hand.map((h) => h.uid), board: s.board.map((u) => [u.uid, u.id, u.attack, u.health]) } }
  const seat = (n: number) => (n < 0 ? -1 : n === 0 ? me : 1 - me)
  return { step: m.step, round: d.round, turn: seat(d.turn), winner: seat(d.winner), points: [m.tally[me === 0 ? 0 : 1], m.tally[me === 0 ? 1 : 0]], sides: [side(0), side(1)] }
}
type T = Awaited<ReturnType<typeof table>>
const same = async (t: T, all: Chair[]) => { const said = await t.agree(seen, all, 4000); expect(Array.isArray(said), JSON.stringify(said).slice(0, 1500)).toBe(false); return said as NonNullable<ReturnType<typeof seen>> }
/** Cards that lie on this computer although its player has never seen them. Those that came back from the table to the hand are known. */
const leaks = (c: Chair) => { const s = matchOf(c).duel?.sides[1]; if (!s) return []; const known = met.get(c) ?? new Set<number>(); met.set(c, known); for (const u of s.board) known.add(u.uid); return [...s.deck.filter((id) => id !== null), ...s.hand.filter((h) => h.id !== null && !known.has(h.uid)).map((h) => h.id)] }
const met = new WeakMap<Chair, Set<number>>()
const begun = (t: T, all: Chair[]) => t.until(() => all.every((c) => c.made && matchOf(c).duel !== null && nightOf(c).state === 'duel'), 45_000)
const ended = (t: T, all: Chair[], most = 400_000) => t.until(() => all.every((c) => c.results.length > 0), most)
/** Until it is his turn and nothing moves on his table. */
const turnOf = (t: T, c: Chair) => t.until(() => matchOf(c).duel?.turn === 0 && nightOf(c).play.free, 200_000)

test.each([[50, 0], [150, 0.01], [300, 0.03]])('two people at %i ms: one duel on two screens to its end, and nobody has the cards of the other', async (ping, loss) => {
  const t = await table('cards', { seed: 5, wire: { ping, loss }, bots: false }), all = await t.match(2) as [Chair, Chair]
  expect(await begun(t, all)).toBe(true)
  let looks = 0
  while (all.some((c) => !c.results.length) && looks++ < 1000) { await t.run(400); for (const c of all) expect(leaks(c)).toEqual([]) }
  const [a, b] = all.map(seen)
  expect(a).toEqual(b); expect(a!.winner).toBeGreaterThanOrEqual(0); expect(a!.round).toBeGreaterThan(3)
  expect(all[0].results[0]!.says).toEqual(all[1].results[0]!.says); expect(all[0].results[0]!.says![a!.winner]).toBe(1); expect(all[0].results[0]!.says![1 - a!.winner]).toBe(2)
  expect(all[0].overs[0]!.why).toBe('host')
  expect(t.errors()).toEqual([])
  t.close()
}, 120_000)

test('nothing that reaches a browser has a card in it that its player must not know, also after its page was loaded again', async () => {
  const t = await table('cards', { seed: 204, wire: { ping: 80 }, bots: true }), all = await t.match(2) as [Chair, Chair], came = all.map(() => [] as DownItem[]), known = new Set<unknown>()
  // A changed browser reads what arrives, whatever our game does with it.
  const listen = () => all.forEach((c, i) => { const { page } = c; if (!page || known.has(page)) return; known.add(page); const real = page.post.bind(page); page.post = (m: HostToGame) => { if (m.t === 'net') came[i]!.push(...readDown(new Uint8Array(m.b))!.items); real(m) } })
  listen(); expect(await begun(t, all)).toBe(true)
  for (let i = 0; i < 1000 && all.some((c) => !c.results.length); i++) { await t.run(400); if (i === 50 || i === 90) { all[i === 50 ? 0 : 1].reload(); for (let k = 0; k < 40; k++) { await t.run(50); listen() } } }
  expect(all.every((c) => c.results.length)).toBe(true)
  for (const [i, c] of all.entries()) {
    const other = all[1 - i]!, piles = (x: Chair) => x.heard.flatMap((m) => (m.t === 'dealt' ? [m.piles!] : [])), his = piles(other)[0]![other.seat]!
    expect(piles(c)).toHaveLength(2); for (const p of piles(c)) { expect(p[other.seat]!.every((x) => x === null)).toBe(true); expect(p[c.seat]!.every((x) => x !== null)).toBe(true) }
    // The names that came were those of cards that he had put on the table by himself.
    const m = matchOf(other), held = new Set(m.duel!.sides[0].hand.map((h) => m.places.get(h.uid)))
    const shown = came[i]!.flatMap((x) => (x.k === 'event' && x.card !== null && x.from === other.seat ? [readCard(x.card)] : []))
    expect(shown.length).toBeGreaterThan(5); for (const { name, place } of shown) { expect(his[place]).toBe(name); expect(held.has(place)).toBe(false); expect([...m.places.values()]).toContain(place) }
    expect(came[i]!.some((x) => x.k === 'keep' || (x.k === 'parcel' && x.body.length > 0))).toBe(false)
  }
  t.close()
}, 120_000)

test('nobody else comes: a computer plays, and when somebody comes a new duel begins with him', async () => {
  const t = await table('cards', { seed: 8, wire: { ping: 60 }, bots: true }), [a] = await t.match(1)
  expect(await begun(t, [a!])).toBe(true)
  await t.run(25_000)
  expect(matchOf(a!).duel!.round).toBeGreaterThan(1); expect(seen(a!)!.step).toBeGreaterThan(5)
  const b = await t.sit()
  expect(await t.until(() => b.ready && b.room.playing && a!.room.seats.filter((s) => !s.bot).length === 2, 60_000)).toBe(true)
  expect(await begun(t, [a!, b])).toBe(true)
  const said = await same(t, [a!, b])
  expect(said.sides).toHaveLength(2); expect(matchOf(a!).duel!.round).toBeLessThan(4)
  expect(t.errors()).toEqual([])
  t.close()
}, 120_000)

test('alone against the computer it comes to an end', async () => {
  const t = await table('cards', { seed: 9, wire: { ping: 60 }, bots: true }), [a] = await t.match(1)
  expect(await ended(t, [a!])).toBe(true)
  expect(matchOf(a!).duel!.winner).toBeGreaterThanOrEqual(0); expect(a!.results[0]!.score).toBe(matchOf(a!).tally[0])
  expect(t.errors()).toEqual([])
  t.close()
}, 120_000)

test('pages that are loaded again and again on a bad line always come back to the duel', async () => {
  const t = await table('cards', { seed: 101, wire: { ping: 120, loss: 0.05 }, bots: false }), all = await t.match(2) as [Chair, Chair]
  expect(await begun(t, all)).toBe(true)
  for (let i = 0; i < 6 && !all.some((c) => c.results.length); i++) {
    await t.run(8000 + i * 700)
    const c = all[i % 2]!
    c.reload()
    expect(await t.until(() => c.ready && !!c.made && !!matchOf(c).duel, 20_000)).toBe(true)
    await same(t, all)
  }
  expect(await ended(t, all)).toBe(true)
  expect(seen(all[0])).toEqual(seen(all[1])); expect(t.errors()).toEqual([])
  t.close()
}, 120_000)

test('a page that is loaded again sits at the same duel with its own cards, and it goes on to its end', async () => {
  const t = await table('cards', { seed: 11, wire: { ping: 80, loss: 0.01 }, bots: false }), all = await t.match(2) as [Chair, Chair], [a, b] = all
  expect(await begun(t, all)).toBe(true)
  expect(await t.until(() => (matchOf(a).duel?.round ?? 0) >= 4, 200_000)).toBe(true)
  b.reload()
  expect(await t.until(() => b.ready && !!b.made && b.room.playing && matchOf(b).duel !== null && nightOf(b).state === 'duel', 30_000)).toBe(true)
  const now = await same(t, all)
  expect(now.round).toBeGreaterThanOrEqual(4)
  // His hand is on his table with its names, and the hand of the other one is not.
  expect(matchOf(b).duel!.sides[0].hand.every((h) => h.id !== null)).toBe(true); expect(leaks(b)).toEqual([])
  expect(await t.until(() => { const n = nightOf(b); return n.play.free && n.stage.hand.cards.length === matchOf(b).duel!.sides[0].hand.length }, 60_000)).toBe(true)
  expect(await ended(t, all)).toBe(true)
  expect(seen(a)).toEqual(seen(b)); expect(a.results[0]!.says).toEqual(b.results[0]!.says)
  // The points of his run are those that both have counted, also what was before he loaded again.
  expect(b.results[0]!.score).toBe(matchOf(a).tally[1])
  expect(t.errors()).toEqual([])
  t.close()
}, 120_000)

test('a cable that is out for twelve seconds loses no move and no card', async () => {
  const t = await table('cards', { seed: 12, wire: { ping: 80 }, bots: false }), all = await t.match(2) as [Chair, Chair]
  expect(await begun(t, all)).toBe(true)
  for (let i = 0; i < 3; i++) { await turnOf(t, all[i % 2]!); await t.run(300); all[i % 2]!.cut(12_000); await t.run(20_000); await same(t, all) }
  expect(await ended(t, all)).toBe(true)
  expect(seen(all[0])).toEqual(seen(all[1])); expect(all[0].results[0]!.says).toEqual(all[1].results[0]!.says)
  expect(t.errors()).toEqual([])
  t.close()
}, 120_000)

test('whoever leaves for good has lost, and the other one does not wait for long', async () => {
  const t = await table('cards', { seed: 13, wire: { ping: 60 }, bots: true }), all = await t.match(2) as [Chair, Chair], [a, b] = all
  expect(await begun(t, all)).toBe(true)
  await t.run(12_000)
  b.leave()
  expect(await t.until(() => a.results.length > 0, 90_000)).toBe(true)
  expect(a.overs[0]!.why).toBe('gone')
  expect(t.errors()).toEqual([])
  t.close()
}, 120_000)

test.each(['leaves', 'closes the page'])('whoever %s while he has more points has lost all the same, and the screen of the other one says so with his name', async (how) => {
  const t = await table('cards', { seed: 13, wire: { ping: 60 }, bots: true }), all = await t.match(2) as [Chair, Chair], [a, b] = all
  expect(await begun(t, all)).toBe(true)
  expect(await t.until(() => { const m = matchOf(b); return m.tally[0] > m.tally[1] + 20 && m.duel!.winner < 0 }, 200_000)).toBe(true)
  const name = b.info!.people.find((p) => p.seat === b.seat)!.name
  if (how === 'leaves') b.leave(); else b.close()
  expect(await t.until(() => a.results.length > 0, 90_000)).toBe(true)
  expect(a.overs[0]!.why).toBe('gone'); expect(a.results[0]!.says![a.seat]).toBe(1); expect(a.results[0]!.says![b.seat]).toBe(2)
  await t.run(3000)
  const says = a.page!.text('.cg-room').split('}').pop()!
  expect(says).toContain('You won'); expect(says).toContain(`${name} has left`); expect(says).toContain(`2${name}`); expect(says).not.toMatch(/computer/i)
  expect(t.errors()).toEqual([])
  t.close()
}, 120_000)

test('while the connection of somebody is gone his plate says so, he keeps his name, and nobody can play or show his cards for him', async () => {
  const t = await table('cards', { seed: 13, wire: { ping: 60 }, bots: true }), all = await t.match(2) as [Chair, Chair]
  expect(await begun(t, all)).toBe(true)
  const host = all.find((c) => c.host)!, other = all.find((c) => c !== host)!, name = other.info!.people.find((p) => p.seat === other.seat)!.name
  await turnOf(t, host); nightOf(host).play.end()
  expect(await t.until(() => matchOf(host).duel!.turn === 1, 5000)).toBe(true)
  const rival = host.room.seats[other.seat]!, plate = nightOf(host).stage.info[1] as unknown as { name: string; sub: string }
  other.cut(30_000)
  expect(await t.until(() => plate.sub === 'No connection', 20_000)).toBe(true)
  expect(plate.name).toBe(name); expect(rival.name).toBe(name); expect(rival.bot).toBe(false)
  // The page of the host is changed: it takes the other one for a computer, lets his turns pass, and wants to turn his cards over.
  Object.defineProperty(rival, 'bot', { get: () => true, configurable: true })
  const { step, passes } = matchOf(host)
  for (let i = 0; i < 6; i++) { host.room.send('move', [matchOf(host).step, 3], { as: rival }); host.room.send('move', [matchOf(host).step, 0, 1, 0], { as: rival, open: i }); await t.run(300) }
  expect(matchOf(host).step).toBe(step); expect(passes).toEqual([0, 0])
  delete (rival as { bot?: boolean }).bot
  expect(await t.until(() => plate.sub !== 'No connection', 25_000)).toBe(true)
  await t.run(5000); await same(t, all)
  expect(t.errors()).toEqual([])
  t.close()
}, 120_000)

test('somebody who does nothing: his deck is chosen for him, his turns end by themselves, and the third one ends the duel', async () => {
  const t = await table('cards', { seed: 14, wire: { ping: 60 }, bots: false, dials: { turnSeconds: 15 } }), all = await t.match(2, (i) => ({ bot: i === 0 })) as [Chair, Chair], [a, b] = all
  expect(await begun(t, all)).toBe(true)
  expect(await ended(t, all, 150_000)).toBe(true)
  const m = matchOf(a), d = seen(a)!
  expect(d).toEqual(seen(b)); expect(d.winner).toBe(a.seat)
  expect(m.why).toMatch(/let 3 turns pass$/); expect(matchOf(b).why).toBe('You let 3 turns pass')
  expect(a.results[0]!.says![a.seat]).toBe(1); expect(a.results[0]!.score).toBeGreaterThan(b.results[0]!.score)
  expect(t.errors()).toEqual([])
  t.close()
}, 120_000)

test('a tab that nobody looks at does not stop the duel', async () => {
  const t = await table('cards', { seed: 15, wire: { ping: 60 }, bots: false, dials: { turnSeconds: 15 } }), all = await t.match(2) as [Chair, Chair], [a, b] = all
  expect(await begun(t, all)).toBe(true)
  // Half a minute somewhere else costs a turn, and then the duel goes on where it is.
  await turnOf(t, b); b.hide(true); await t.run(30_000); b.hide(false); await t.run(6000)
  expect((await same(t, all)).winner).toBe(-1); expect(nightOf(b).stage.queue.length).toBeLessThan(5)
  // Who does not come back has lost after a minute.
  b.hide(true)
  expect(await t.until(() => a.results.length > 0, 100_000)).toBe(true)
  expect(a.overs[0]!.why).toBe('gone'); expect(a.results[0]!.says![a.seat]).toBe(1)
  expect(t.errors()).toEqual([])
  t.close()
}, 120_000)

test('a changed browser: cards it does not hold, turns that are not its own and impossible strikes do nothing on any screen', async () => {
  const t = await table('cards', { seed: 16, wire: { ping: 60 }, bots: false }), all = await t.match(2, (i) => ({ bot: i === 1 })) as [Chair, Chair]
  expect(await begun(t, all)).toBe(true)
  await turnOf(t, all[0])
  const bad = all[0], m = matchOf(bad), d = m.duel!, before = await same(t, all), step = m.step, me = d.sides[0]
  const send = (data: unknown, open?: number) => bad.ctx.room.send('move', data as never, open === undefined ? {} : { open })
  const [first] = me.hand, deep = 19
  // A card from the bottom of the pile under the name of one in the hand, a card without the program's word for it, one of the other side.
  send([step, 0, first!.uid, 0], deep); send([step, 0, first!.uid, 0]); send([step, 0, d.sides[1].hand[0]!.uid, 0], 0)
  // Strikes with creatures that are not there, at nobody, and things that are no move at all.
  send([step, 1, 9999, -2]); send([step, 1, first!.uid, -2]); send([step, 7]); send('all-health'); send([step, 1.5, 'x', {}]); send(null)
  send([step + 5, 2]); send([step - 1, 2])
  bad.ctx.room.send('late', step)
  bad.ctx.room.send('temper', 1)
  await t.run(900)
  expect(await same(t, all)).toEqual(before)
  // An honest move still counts, once, also when it is said three times.
  for (let i = 0; i < 3; i++) send([step, 2])
  await t.run(900); expect((await same(t, all)).turn).toBe(1)
  // In the turn of the other one nothing of his counts either.
  await t.until(() => matchOf(all[1]).duel?.turn === 0, 100_000)
  const { round } = matchOf(all[1]).duel!, hp = matchOf(bad).duel!.sides[0].hp
  for (let i = 0; i < 20; i++) { const { step: at, duel } = matchOf(bad); if (duel!.turn === 0) break; send([at, 2]); send([at, 1, duel!.sides[1].board[0]?.uid ?? 1, -2]); bad.ctx.room.send('late', at); await t.run(100) }
  expect(matchOf(bad).duel!.round).toBeLessThanOrEqual(round + 1); expect(matchOf(all[1]).passes).toEqual([0, 0]); expect(matchOf(bad).duel!.sides[0].hp).toBeLessThanOrEqual(hp)
  await same(t, all)
  expect(t.errors()).toEqual([])
  t.close()
}, 120_000)

test('when the time of the match is up, whoever has more points has won', async () => {
  const t = await table('cards', { seed: 17, minutes: 1, wire: { ping: 60 }, bots: false }), all = await t.match(2) as [Chair, Chair], [a, b] = all
  expect(await begun(t, all)).toBe(true)
  expect(await ended(t, all, 90_000)).toBe(true)
  const { points, winner } = seen(a)!
  expect(winner).toBe(-1); expect(a.results[0]!.says).toEqual(b.results[0]!.says)
  const best = points[0]! >= points[1]! ? 0 : 1
  expect(a.results[0]!.says![best]).toBe(1); if (points[0] !== points[1]) expect(a.results[0]!.says![1 - best]).toBe(2)
  expect(t.errors()).toEqual([])
  t.close()
}, 120_000)
