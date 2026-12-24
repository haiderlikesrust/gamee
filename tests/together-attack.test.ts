import { appendFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { ROOMS_URL } from './match-real'
import { MINUTE, pretendStage } from './match-stage'
import { coinRule, matchWorld, pot } from './match-prize-cases'
import type { PageOptions } from './together-kit'
import { whole, type OurPage } from './together-whole'
import { last, race, turns } from '../rooms/kit/games'
import { chance } from '../rooms/kit/time'
import type { MatchGot } from '../src/lib/rooms'

// The holes that five people found who wanted to break it, see docs/MULTIPLAYER.md. Here: two friends on bad phones, with
// the real page, the real site and the real rooms, because each of them is right alone and it broke between them.

const k = await matchWorld('together-attack', pretendStage, { ROOMS_URL }), { M, world, worker, rewards, all } = k
const W = await whole(k, M)
const paid = (id: string) => rewards(id).filter((r) => r.round.startsWith('m-')).map((r) => r.wallet)
const got = (p: OurPage): MatchGot => p.link.view.match!.got!
const knows = (...ps: OurPage[]) => () => ps.every((p) => p.link.view.match?.got?.waits === false)

describe('two friends on bad phones', () => {
  /** A race of about a minute between the first two people, or more. */
  async function racing(o: PageOptions = {}, people = 2, metres = 1500) {
    const g = await world(people + 1, { ...pot(), rules: [coinRule('half', { on: 'seconds', seconds: 20 }, 100)] }); W.open(g.id, 'race')
    const pages = Array.from({ length: people }, (_, i) => W.page(g.id, { w: g.ws[i]!, kind: 'race', game: race(metres), ...o }))
    for (const p of pages) p.link.enter({ want: 'any' })
    return { ...g, pages, began: () => W.pass(40_000, () => pages.every((p) => p.phase() === 'match')) }
  }
  const back = (p: OurPage) => W.pass(20_000, () => p.link.view.step === 'in')

  test('each is gone for some seconds in the middle: one of them has won, and gets the prize he was promised', async () => {
    const g = await racing(), [ada, bob] = g.pages as [OurPage, OurPage]
    expect(await g.began()).toBe(true); expect(ada.link.view.match!.worth!.prize).toBeGreaterThan(0)
    const { prize } = ada.link.view.match!.worth!, run = ada.link.run()
    await W.pass(15_000); ada.cut(4000); expect(await back(ada)).toBe(true)
    await W.pass(5000); bob.cut(1000); expect(await back(bob)).toBe(true)
    // What a rule gives afterwards is still for this run.
    expect(ada.link.run()).toEqual(run); await W.P.ruleInRun(k.row(g.id), run!.sessionId, run!.runId, 'half')
    expect(await W.pass(120_000, knows(ada, bob))).toBe(true)
    expect([got(ada).won, got(bob).won].filter(Boolean)).toHaveLength(1); expect([got(ada).why, got(bob).why]).not.toContain('other')
    expect(got(ada).lines.join()).toContain('Rules give you up to 100 RAIN')
    await worker(g.id); expect(paid(g.id)).toEqual([g.ws[got(ada).won ? 0 : 1]])
    expect(prize).toBeGreaterThan(0); expect(all('SELECT accepted FROM runs WHERE id = ?', run!.runId)).toEqual([{ accepted: 1 }])
    await k.walletFits(g.id)
  })
  test('the phone changes from the WLAN to the mobile net: another address and so another session, and the same match', async () => {
    const g = await racing(), [ada, bob] = g.pages as [OurPage, OurPage]
    expect(await g.began()).toBe(true); const run = ada.link.run()!
    await W.pass(15_000); ada.cut(2000); ada.now({ at: '77.7.7.7' }); expect(await back(ada)).toBe(true)
    expect(ada.link.view.session!.sessionId).not.toBe(run.sessionId); expect(ada.link.run()).toEqual(run)
    expect(await W.pass(120_000, knows(ada, bob))).toBe(true)
    expect([got(ada).won, got(bob).won].filter(Boolean)).toHaveLength(1); for (const p of [ada, bob]) expect(['other', 'broke']).not.toContain(got(p).why)
  })
  test('the browser loads the page again in the middle: he is back in his seat, and hears what the match has brought', async () => {
    const g = await racing(), [ada, bob] = g.pages as [OurPage, OurPage]
    expect(await g.began()).toBe(true); await W.pass(10_000)
    const code = ada.kept!; expect(code).toBeTruthy(); ada.cut(1e9)
    const again = W.page(g.id, { w: g.ws[0]!, from: ada.from, kind: 'race', game: race(1500) }); await W.pass(1000)
    again.link.enter({ want: 'any', code })
    expect(await W.pass(30_000, () => again.phase() === 'match')).toBe(true)
    expect(await W.pass(150_000, knows(again, bob))).toBe(true)
    expect(got(again).why).not.toBe('broke'); expect(got(again).why).not.toBe('other'); expect(got(again).place).not.toBeNull()
  })
  test('gone in the countdown: he still hears what the match is worth', async () => {
    const g = await racing({ wire: { ping: 600 } }), [ada, bob] = g.pages as [OurPage, OurPage]
    // It has begun, and the words about it are still on their way to both.
    const goes = () => all('SELECT 1 FROM matches WHERE game_id = ?', g.id).length > 0 || W.b.lobby.look(g.id, bob.kept!, W.b.time.now()).phase === 'countdown'
    expect(await W.pass(40_000, () => bob.link.view.step === 'in' && goes())).toBe(true); expect(ada.link.view.match).toBeNull()
    ada.cut(1500); expect(await back(ada)).toBe(true); await W.pass(6000)
    expect(ada.phase()).toBe('match'); expect(ada.link.view.match!.worth).toEqual(bob.link.view.match!.worth); expect(ada.link.view.match!.worth!.prize).toBeGreaterThan(0)
  })
  test('gone in the second in which it ends: he still hears whether he has won', async () => {
    const g = await racing({ wire: { ping: 400 } }), [ada, bob] = g.pages as [OurPage, OurPage]
    expect(await g.began()).toBe(true); const { id } = ada.link.view.match!
    // The receipt is written, and the word that it is time to ask is still on its way.
    expect(await W.pass(150_000, () => W.b.lobby.matches([id!], W.b.time.now())[0]?.receipt != null)).toBe(true)
    ada.cut(5000); expect(await back(ada)).toBe(true)
    expect(await W.pass(6000, knows(ada, bob))).toBe(true); expect([got(ada).won, got(bob).won].filter(Boolean)).toHaveLength(1)
  })

  test('gone in the second in which it ends, before he can say who has won: his screen is the only witness, so he is waited for', async () => {
    const g = await racing({ wire: { ping: 400 } }, 2, 1800), [ada, bob] = g.pages as [OurPage, OurPage]
    expect(await g.began()).toBe(true); const { prize } = ada.link.view.match!.worth!, code = ada.kept!
    expect(await W.pass(150_000, () => ada.link.view.room!.people.some((p) => p.state === 'out'))).toBe(true)
    const his = ada.link.view.room!, second = his.people.find((p) => p.seat === his.seat)!.state === 'out' ? bob : ada, first = second === ada ? bob : ada
    // It is over for the program, and the word about it is on its way.
    expect(await W.pass(60_000, () => W.b.lobby.look(g.id, code, W.b.time.now()).phase === 'result')).toBe(true); second.cut(3000)
    expect(await W.pass(20_000, knows(ada, bob))).toBe(true); expect(got(first)).toMatchObject({ won: true, place: 1 }); expect(got(second)).toMatchObject({ won: false, place: 2 })
    await worker(g.id); expect(paid(g.id)).toEqual([g.ws[first === ada ? 0 : 1]]); expect(prize).toBeGreaterThan(0)
  })
  test('gone from the end until the next match has begun: he hears about the last one all the same', async () => {
    const g = await racing({}, 3), [ada, bob, cat] = g.pages as [OurPage, OurPage, OurPage]
    expect(await g.began()).toBe(true); const { id } = ada.link.view.match!
    // He has heard that it is over, and not yet that it is time to ask.
    expect(await W.pass(150_000, () => ada.link.view.match!.over !== null)).toBe(true); expect(ada.asks.filter((x) => x.what === 'got')).toEqual([]); ada.cut(15_000)
    expect(await W.pass(40_000, () => ada.link.view.step === 'in' && ada.link.view.match!.n === 2)).toBe(true); await W.pass(3000)
    expect(ada.asks).toContainEqual(expect.objectContaining({ what: 'got', match: id })); expect(ada.told).toMatchObject([{ got: { waits: false }, current: false }]); expect(bob.told.length + cat.told.length).toBe(2)
  })
  test('a new version comes out in the middle, and one of them comes back with it: the match still has a winner, and then everybody loads the new one', async () => {
    const g = await racing(), [ada, bob] = g.pages as [OurPage, OurPage]
    expect(await g.began()).toBe(true); await W.pass(5000)
    const s = JSON.parse(k.row(g.id).settings) as object; k.run('UPDATE games SET settings = ? WHERE id = ?', JSON.stringify({ ...s, minutes: 5 }), g.id)
    const frames = [ada.frames, bob.frames]; ada.cut(1500); expect(await back(ada)).toBe(true); expect([ada.frames, bob.frames]).toEqual(frames)
    expect(await W.pass(150_000, knows(ada, bob))).toBe(true); expect([got(ada).won, got(bob).won].filter(Boolean)).toHaveLength(1)
    await worker(g.id); expect(paid(g.id)).toHaveLength(1)
    await W.pass(5000); expect([ada.frames, bob.frames]).toEqual(frames.map((n) => n + 1))
  })
  test('the phone has a connection again: the page comes back at once, and lets go of one that has died without a word', async () => {
    const g = await racing(), [ada, bob] = g.pages as [OurPage, OurPage]
    expect(await g.began()).toBe(true); await W.pass(5000); ada.cut(3600)
    // The next try would be 3.5 s after the break, and the one after that 7.5 s.
    await W.pass(3800); expect(ada.link.view.step).toBe('lost'); ada.link.awake(); await W.pass(400); expect(ada.link.view.step).toBe('in')
    // Nothing wrong with this one, so it stays.
    const n = bob.entries.length; bob.link.awake(); await W.pass(400); expect(bob.entries).toHaveLength(n)
  })
  test('comes in while a "last one standing" goes on and only watches: he does not read that a connection was restarted', async () => {
    const g = await world(4, { ...pot() }); W.open(g.id, 'last')
    const pages = [0, 1, 2].map((i) => W.page(g.id, { w: g.ws[i]!, kind: 'last', game: last({ deadly: 3 }) }))
    pages[0]!.link.enter({ want: 'any' }); pages[1]!.link.enter({ want: 'any' })
    expect(await W.pass(40_000, () => pages[0]!.phase() === 'match')).toBe(true); await W.pass(3000)
    pages[2]!.link.enter({ want: 'any' }); expect(await W.pass(200_000, knows(...pages))).toBe(true)
    expect(got(pages[2]!)).toMatchObject({ won: false, place: null, why: null, lines: [] }); expect(got(pages[0]!).why).not.toBe('broke')
  })

  // Every kind of game, two to four people, breaks of all lengths at any moment, also into another network.
  const SEEDS = Number(process.env.SEEDS ?? 6), FROM = Number(process.env.FROM ?? 1)
  test.each(Array.from({ length: SEEDS }, (_, i) => FROM + i * Number(process.env.STEP ?? 1)))('breaks at any moment, %i: everybody hears what it was worth and what it brought, nobody hears a wrong reason, and the books fit', async (seed) => {
    const r = chance(seed * 7919), kind = (['race', 'fight', 'last', 'turns'] as const)[seed % 4]!, people = kind === 'turns' ? 2 : 2 + Math.floor(r() * 3)
    const g = await world(people + 1, { ...pot(), rules: [coinRule('half', { on: 'seconds', seconds: 20 }, 100)] }); W.open(g.id, kind, kind === 'fight' ? 2 : 0)
    const pages = Array.from({ length: people }, (_, i) => W.page(g.id, { w: g.ws[i]!, kind, ...(kind === 'race' ? { game: race(1300) } : kind === 'last' ? { game: last({ deadly: 3 }) } : kind === 'turns' ? { game: turns(40) } : {}), wire: { ping: 40 + Math.floor(r() * 300), loss: r() * 0.03 } }))
    for (const p of pages) p.link.enter({ want: 'any' })
    const gone = pages.map(() => 0), lost: string[] = [], began = W.b.time.now()
    expect(await W.pass(60_000, () => pages.every((p) => p.phase() === 'countdown' || p.phase() === 'match')), JSON.stringify(pages.map((p) => [p.link.view.step, p.link.view.out, p.link.view.room, p.runs.length]))).toBe(true)
    /** The creator changes something in the middle, so tickets from then on are for a newer game. */
    let news = r() < 0.5 ? W.b.time.now() + r() * 60_000 : Infinity
    const next = pages.map(() => W.b.time.now() + r() * 12_000), first = pages[0]!.link.view.match?.id ?? null
    const heard = pages.map(() => null as MatchGot | null), done = (p: OurPage, i: number) => { const m = p.link.view.match; if (m?.id && m.got && !m.got.waits) heard[i] ??= m.got; else heard[i] ??= p.told[0]?.got ?? null; return heard[i] !== null }
    const all8 = await W.pass(420_000, () => {
      if (W.b.time.now() >= news) { news = Infinity; k.run('UPDATE games SET settings = ? WHERE id = ?', JSON.stringify({ ...(JSON.parse(k.row(g.id).settings) as object), minutes: 3 }), g.id) }
      pages.forEach((p, i) => {
        if (W.b.time.now() < next[i]! || p.link.view.step !== 'in' || done(p, i)) return
        const ms = 200 + r() ** 3 * 14_000; next[i] = W.b.time.now() + ms + 3000 + r() * 25_000; gone[i]! += ms; lost.push(`${i}: ${Math.round((W.b.time.now() - began) / 1000)} s for ${Math.round(ms)}`)
        if (r() < 0.2) p.now({ at: `88.${Math.floor(r() * 250)}.1.${i}` })
        p.cut(ms)
      })
      return pages.filter((p, i) => !done(p, i) && p.link.view.step !== 'out').length === 0
    })
    const note = JSON.stringify({ kind, first, lost, heard, steps: pages.map((p) => [p.link.view.step, p.link.view.out, p.link.view.room?.phase, p.link.view.match?.id, p.link.view.match?.over, p.link.view.match?.got]), receipts: all('SELECT id, began_at, receipt FROM matches WHERE game_id = ?', g.id), runs: process.env.SAY ? all('SELECT r.id, r.session_id, r.wallet, r.started_at, r.ended_at, r.reason, x.match_id, s.visitor FROM runs r JOIN sessions s ON s.id = r.session_id LEFT JOIN seats x ON x.run_id = r.id WHERE r.game_id = ? ORDER BY r.started_at', g.id) : [], asks: pages.map((p) => [p.asks, p.link.view.session?.sessionId, p.told]) })
    expect(all8, note).toBe(true)
    for (const [i, h] of heard.entries()) { expect(pages[i]!.link.view.step === 'out' || h !== null, note).toBe(true); if (h) expect(['other', 'broke'], note).not.toContain(h.why) }
    for (let n = 0; n < 3; n++) { await worker(g.id); k.pass(MINUTE) }
    expect(all(`SELECT id FROM rounds WHERE game_id = ? AND kind = 'match' AND status <> 'done'`, g.id).length, note).toBeLessThanOrEqual(1)
    await k.walletFits(g.id)
    if (process.env.SAY) appendFileSync(process.env.SAY, `${seed} ${kind} ${people} ${gone.map(Math.round).join()} ${JSON.stringify(heard.map((h) => h && [h.won, h.why, h.place]))}\n`)
  }, 60_000)
})
