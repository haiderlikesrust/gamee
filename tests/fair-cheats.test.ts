import { afterEach, describe, expect, test, vi } from 'vitest'
import { BREAKS, manyBreaks, slowMotion } from '../src/lib/fair'
import type { Contest, Economy, Item, Rule } from '../src/lib/types'
import { fairKit, machine, playAgainHere, resetMachine, type RunOf, WentOn } from './fair-kit'
import { contest, event, fees, HOUR, plan, rule, tier, wallet } from './kit'

// What somebody with the code open in front of them tries, and the honest players who look the same at first. Every one of
// these once worked, or once kept an honest player from being paid.

vi.mock('../src/lib/server/ai/again', async (real) => ({ ...(await real<object>()), playAgain: playAgainHere }))

const k = await fairKit('cheats')
const { get } = k
const creator = await import('../src/lib/server/creator'), { isCopy } = await import('../src/lib/server/fair/copies')
const MINUTE = 60_000, SECOND = 1000
const ten = (c: Partial<Contest> = {}): Contest => contest({ id: 'ten', name: 'Ten minutes', every: 'minute', step: 10, share: 5, winners: 3, ...c })
const paying = (contests: Contest[], more: Partial<Economy> = {}): Partial<Economy> => ({ ...more, treasury: plan({ fees: fees({ prizes: 100 }), contests, ...more.treasury }) })
const toEnd = (id: string) => { const r = get<{ ends_at: number }>(`SELECT ends_at FROM rounds WHERE game_id = ? AND kind <> 'rules' AND status = 'running' ORDER BY ends_at LIMIT 1`, id)!; k.pass(r.ends_at + 11 * SECOND - Date.now()) }
afterEach(() => { resetMachine(); vi.restoreAllMocks() })

type Page = Awaited<ReturnType<typeof k.open>>
/** A contest of ten minutes with this many players who have the game open. One more has played behind them, because a round this short needs three with a run that came out the same. */
async function game(more: Partial<Economy> = {}, c: Partial<Contest> = {}, n = 3) {
  k.on()
  const who = Array.from({ length: n }, wallet), behind = wallet()
  const g = await k.game(paying([ten(c)], more), { buyers: [...who, behind] })
  k.rounds.openRounds(g.id)
  const last = await k.open(g.id, behind), is = { ...machine }
  resetMachine(); await last.run({ score: 1, seconds: 10 }); await last.send(); await k.check.checkTapes(); Object.assign(machine, is, { batches: [] })
  const pages: Page[] = []
  for (const w of who) pages.push(await k.open(g.id, w))
  return { g, who, pages }
}
/** Everybody who is left plays an ordinary run, all of them send their tapes, and the round is paid as far as it goes. */
async function finish(g: { id: string }, pages: Page[], others = pages.slice(1), also: Page[] = []) {
  for (const p of others) await p.run({ score: 100 })
  for (const p of [...pages, ...also]) await p.send()
  toEnd(g.id)
  await k.work(g.id)
}
const status = (id: string, who: string[]) => { const by = Object.fromEntries(k.rewards(id).map((r) => [r.wallet, r.status])); return who.map((w) => by[w]) }
/** Why a run took no place, as the owner reads it. */
const reasons = (id: string, who: string) => JSON.parse(get<{ reasons: string }>('SELECT reasons FROM fair_doubts WHERE game_id = ? AND wallet = ? ORDER BY at DESC, rowid DESC LIMIT 1', id, who)?.reasons ?? '[]') as string[]
/** The first one has no place, and nobody else waits for that. */
const OUT = [undefined, 'paid', 'paid'], ALL = ['paid', 'paid', 'paid']

describe('a tape that should stop the line for everybody', () => {
  test.each([
    ['a seed that is no number', { t: 'seed', seed: { toString: null } }],
    ['a message whose name is an object', { t: { toString: 1 } }],
    ['a balance that is an object', { t: 'player', player: { balance: { valueOf: 1, toString: 1 } } }],
    ['ten thousand boxes in each other', { t: 'player', player: { tier: JSON.parse('['.repeat(10_000) + ']'.repeat(10_000)) } }],
    ['a rule list without an end', { t: 'rules', rules: Array.from({ length: 5000 }, () => ({ id: 'x' })) }],
  ])('%s', async (_, m) => {
    const { g, who, pages } = await game()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await pages[0]!.run({ score: 900, says: [m] })
    await finish(g, pages)
    expect(status(g.id, who)).toEqual(OUT)
    expect(machine.batches).toEqual([2])
  })

  test('a run that goes on where it was over for the player: one look says it, and the run before it on the same page keeps its place', async () => {
    const { g, who, pages } = await game()
    machine.say = (r) => (r.score === 900 ? new WentOn('Played again on our side, the run was not over where it ended for the player.') : r.score)
    await pages[0]!.run({ score: 800 }); await pages[0]!.run({ score: 900 })
    await finish(g, pages)
    expect(k.all('SELECT again, why, tries FROM fair_runs WHERE wallet = ? ORDER BY nth', who[0]!)).toEqual([{ again: 'same', why: null, tries: 0 }, { again: 'other', why: 'Played again on our side, the run was not over where it ended for the player.', tries: 0 }])
    // All three visits in one browser, and nobody waits for the next one.
    expect(machine.batches).toEqual([3])
    expect(k.rewards(g.id).map((r) => r.wallet)).toEqual([who[0], who[1], who[2]])
  })

  test('hours of tape for a run of seconds are not played', async () => {
    const { g, who, pages } = await game()
    await pages[0]!.run({ score: 900, tape: { seconds: 40_000 }, acts: Array.from({ length: 160 }, (_, i) => 100 + i * 249_000), frameMs: 5000 })
    await pages[1]!.run({ score: 800, frameMs: 1 }, { lasts: 20 })
    await finish(g, pages, [pages[2]!])
    expect(status(g.id, who)).toEqual(OUT)
    expect(reasons(g.id, who[0]!)[0]).toMatch(/^Its clock went \d+ seconds faster than ours\.$/)
    expect(machine.batches).toEqual([2])
  })

  test('a million frames in twenty seconds are not played either', async () => {
    const { g, who, pages } = await game()
    await pages[0]!.run({ score: 900, frameMs: 1 / 16 })
    await finish(g, pages)
    expect(status(g.id, who)).toEqual(OUT)
    expect(reasons(g.id, who[0]!)).toEqual(['The tape has more frames than any screen can show.'])
  })

  test('who breaks our browser comes after everybody else', async () => {
    const { g, who, pages } = await game({}, { winners: 5 }, 5), order: number[] = []
    machine.say = (r) => { order.push(r.score); return r.score === 900 ? new Error('It took too long.') : r.score }
    await pages[1]!.run({ score: 800, frameMs: 8 })
    for (const p of [pages[0]!, ...pages.slice(2)]) await p.run({ score: p === pages[0] ? 900 : 100 })
    await finish(g, pages, [])
    // Twice, because a browser can break for reasons of its own. The second time there is nobody left to wait for it.
    expect(order.filter((s) => s === 900)).toHaveLength(2)
    expect(order.at(-1)).toBe(900)

    expect(status(g.id, who)).toEqual([undefined, 'paid', 'paid', 'paid', 'paid'])
  })
})

describe('a game that keeps our machine busy', () => {
  test('gets its share, and then the winners of other games come first', async () => {
    const order: number[] = [], real = performance.now.bind(performance)
    let extra = 0
    vi.spyOn(performance, 'now').mockImplementation(() => real() + extra)
    // Every visit of this game takes 40 seconds on our side.
    machine.say = (r) => { order.push(r.score); if (r.score >= 5000) extra += 40_000; return r.score }
    const a = await game({}, { winners: 5 }, 5), b = await game()
    for (const [i, p] of a.pages.entries()) await p.run({ score: 5000 + i })
    for (const [i, p] of b.pages.entries()) await p.run({ score: 100 + i })
    for (const p of [...a.pages, ...b.pages]) await p.send()
    toEnd(b.g.id)
    for (const x of [a, b]) { k.rounds.openRounds(x.g.id); await k.rounds.finishRounds(x.g.id) }
    await k.treasury.payPending()
    for (let i = 0; i < 12; i++) { await k.check.checkTapes(); await k.treasury.payPending() }
    expect(order.slice(0, 4).map((s) => s >= 5000)).toEqual([true, false, false, false])
    expect(order).toHaveLength(8)
    for (const x of [a, b]) await k.work(x.g.id)
    expect(new Set([...status(a.g.id, a.who), ...status(b.g.id, b.who)])).toEqual(new Set(['paid']))
  })
})

test('a database from before gets the columns for lost time', async () => {
  const { DatabaseSync } = await import('node:sqlite'), { migrate, SCHEMA } = await import('../src/lib/server/schema'), d = new DatabaseSync(':memory:')
  d.exec(SCHEMA); migrate(d); d.exec('ALTER TABLE fair_runs DROP COLUMN lost; ALTER TABLE fair_runs DROP COLUMN slept')
  migrate(d); migrate(d)
  expect(d.prepare("SELECT name, dflt_value d FROM pragma_table_info('fair_runs') WHERE name IN ('lost','slept')").all().map((c) => ({ ...c }))).toEqual([{ name: 'lost', d: '0' }, { name: 'slept', d: '0' }])
  d.close()
})

describe('what the owner reads', () => {
  test('an early end in words, and how new a wallet was on that day and not today', async () => {
    const { parseAgain } = await import('@/lib/server/ai/again')
    expect(parseAgain({ t: 'againEnd', why: 'went on', runs: [] })).toEqual({ ok: false, why: 'Played again on our side, the run was not over where it ended for the player.', came: [] })
    expect(parseAgain({ t: 'againEnd', why: 'constructor', runs: [] })).toEqual({ ok: false, why: 'Played again on our side it broke: constructor' })
    const { g, pages } = await game()
    await pages[0]!.run({ score: 900 })
    await finish(g, pages.slice(1), pages.slice(1))
    await k.goes(g.id, 2)
    const line = get<{ notes: string }>("SELECT notes FROM fair_doubts WHERE state = 'open' AND game_id = ?", g.id)
    expect(line?.notes).toMatch(/This wallet was new: it came here for the first time [^"]*(minutes?|hours) before this round was settled\./)
  })
})

describe('one tape for many wallets', () => {
  const acts = Array.from({ length: 40 }, (_, i) => 400 + i * 450 + ((i * 7919) % 200)), run: RunOf = { score: 900, acts }

  test('the first one sends its tape last', async () => {
    const { g, who, pages } = await game()
    await pages[0]!.run(run); await pages[1]!.run(run); await pages[2]!.run({ score: 100 })
    toEnd(g.id)
    await pages[1]!.send(); await pages[2]!.send()
    await k.work(g.id)
    // The round waits a moment for the first one, and then it is over.
    expect(k.rewards(g.id)).toEqual([])
    await k.goes(g.id, 2)
    expect(status(g.id, who)).toEqual(OUT)
    await pages[0]!.send()
    await k.work(g.id)
    expect(status(g.id, who)).toEqual(OUT)
    // It speaks for him that he was first, and the owner reads it.
    expect(k.view.fairView().doubts.find((d) => d.wallet === who[0])).toMatchObject({ reasons: ['There is no tape of this run, so it could not be played again.'], notes: expect.arrayContaining([expect.stringMatching(/as in a later run, that was paid already, of/)]) })
  })

  test('the first one sends its tape a little later, and has the place', async () => {
    const { g, who, pages } = await game()
    await pages[0]!.run(run); await pages[1]!.run(run); await pages[2]!.run({ score: 100 })
    toEnd(g.id)
    await pages[1]!.send(); await pages[2]!.send()
    await k.work(g.id)
    await pages[0]!.send()
    await k.work(g.id)
    expect(status(g.id, who)).toEqual(['paid', undefined, 'paid'])
    expect(reasons(g.id, who[1]!)[0]).toMatch(/as in an earlier run of/)
  })

  test('with presses in between that do nothing', async () => {
    const { g, who, pages } = await game()
    await pages[0]!.run(run)
    await pages[1]!.run({ ...run, junk: Array.from({ length: 30 }, (_, i) => 500 + i * 577) })
    await finish(g, pages, [pages[2]!])
    expect(status(g.id, who)).toEqual(['paid', undefined, 'paid'])
    expect(reasons(g.id, who[1]!)[0]).toMatch(/as in an earlier run of/)
  })

  test('in the next round, in a game where every course is nearly the same', async () => {
    const { g, who, pages } = await game()
    await pages[0]!.run(run)
    await finish(g, pages)
    expect(status(g.id, who)).toEqual(ALL)
    k.rounds.openRounds(g.id)
    const later = await k.open(g.id, who[1]!)
    await later.run(run)
    await finish(g, [later, ...pages.filter((_, i) => i !== 1)], [pages[0]!, pages[2]!])
    expect(k.rewards(g.id).filter((r) => r.wallet === who[1]).map((r) => r.status)).toEqual(['paid'])
    expect(reasons(g.id, who[1]!)[0]).toMatch(/as in an earlier run of/)
  })

  test('without a single press, only a mouse that never rests', () => {
    const at = (phase: number, jitter: number) => Array.from({ length: 60 }, (_, i) => Math.round(i * 100 + phase + Math.random() * jitter)), mine = at(3, 6)
    expect(isCopy({ moves: mine }, { moves: [...mine] })).toBe(true)
    expect(isCopy({ moves: mine }, mine)).toBe(false)
  })

  test('honest players are not taken for one, however fast they press and however steadily they move', () => {
    let taken = 0
    // Ten presses a second for a minute, one every second, and a mouse whose seconds begin at the same moment.
    const hands = (every: number, spread: number) => { const out: number[] = []; for (let t = Math.random() * every; t < 6000; t += every * (1 - spread / 2 + Math.random() * spread)) out.push(Math.round(t)); return out }
    for (let i = 0; i < 3000; i++) for (const [every, spread] of [[10, 0.6], [30, 0.8], [100, 0.5]] as const) if (isCopy(hands(every, spread), hands(every, spread))) taken++
    for (let i = 0; i < 3000; i++) { const m = () => ({ moves: Array.from({ length: 60 }, (_, n) => Math.round(n * 100 + 2 + Math.random() * 6)) }); if (isCopy(m(), m())) taken++ }
    expect(taken).toBe(0)
  })
})

const triple = { id: 'triple', name: 'Triple', description: '', price: 1, kind: 'consumable', effect: { key: 'score', value: 3 } } as Item
const buy = (id: string, who: string) => k.run('INSERT INTO purchases(id, game_id, wallet, item_id, coin, signature, created_at) VALUES(?,?,?,?,?,?,?)', `p-${who}`, id, who, 'triple', '1', `sig-${who}`, Date.now())

describe('more than one has', () => {
  test('an item that does its work in every run and is never reported', async () => {
    const { g, who, pages } = await game({ items: [triple] })
    buy(g.id, who[0]!)
    const p = await k.open(g.id, who[0]!)
    machine.saw = (r) => (r.score === 900 ? { used: { triple: 1 } } : {})
    await p.run({ score: 900 })
    await finish(g, [p, ...pages.slice(1)])
    expect(status(g.id, who)).toEqual(OUT)
    expect(reasons(g.id, who[0]!)).toEqual(['It used "Triple" once, and we were told of none.'])
  })

  test('and one that was reported is fine, also without the boosts', async () => {
    const { g, who, pages } = await game({ items: [triple] })
    buy(g.id, who[0]!)
    const p = await k.open(g.id, who[0]!)
    machine.saw = (r) => (r.score === 900 ? { used: { triple: 1 }, plain: 300, points: {} } : {})
    await p.run({ score: 900 }, { plain: 300, during: (run) => k.play.consumeItem(k.row(g.id), p.sessionId, run, 'triple') })
    await finish(g, [p, ...pages.slice(1)])
    expect(status(g.id, who)).toEqual(ALL)
  })

  const tiers = [tier('player', 0), tier('whale', 1000, { scoreMultiplier: 3, extraLives: 3 })]
  test('a tier whose coins were sold a while ago', async () => {
    const { g, who, pages } = await game({ tiers }, { boosts: true })
    // The coins move on to the next wallet, and the game goes on with what it heard first.
    await k.trade(g.id, who[0]!, 'sell', await k.chain().coinBalance(who[0]!, k.row(g.id).mint!))
    k.pass(6 * MINUTE)
    // Asked right before the run, so the old answer was the last one until a second ago.
    await k.games.playerState(k.row(g.id), who[0]!)
    k.pass(SECOND)
    await pages[0]!.run({ score: 900 })
    await finish(g, pages)
    expect(status(g.id, who)).toEqual(OUT)
    expect(reasons(g.id, who[0]!)[0]).toMatch(/^It was played as "Whale", for 1,000 coins, and the wallet held 0\.$/)
  })
  test('one that was bought during the run is fine', async () => {
    const { g, who, pages } = await game({ tiers }, { boosts: true })
    await k.trade(g.id, who[0]!, 'sell', await k.chain().coinBalance(who[0]!, k.row(g.id).mint!))
    k.pass(6 * MINUTE)
    const p = await k.open(g.id, who[0]!)
    const now = () => k.games.playerState(k.row(g.id), who[0]!)
    expect((p.init as { player: { tier: { id: string } } }).player.tier.id).toBe('player')
    await p.run({ score: 900, says: [{ t: 'player', player: { balance: 0, tier: tiers[1], groups: [], badges: [], inventory: {} } }] }, { during: async () => { await k.trade(g.id, who[0]!, 'buy', 5_000_000_000n); await now() } })
    await finish(g, [p, ...pages.slice(1)])
    expect(status(g.id, who)).toEqual(ALL)
  })

  test('points without boosts that were not earned without them', async () => {
    // Points that a rule gives to everybody count in full. It says that they were 500, and they never came.
    const { g, who, pages } = await game({ tiers, rules: [rule({ id: 'early', when: { on: 'seconds', seconds: 10 }, then: [{ do: 'points', points: 500 }] })] }, {}, 4)
    machine.saw = (r) => ({ plain: Math.floor(r.score / 3), points: {} })
    await pages[0]!.run({ score: 900 }, { plain: 900, points: { early: 500 } })
    for (const p of pages.slice(1)) await p.run({ score: 100 }, { plain: 33 })
    await finish(g, pages, [])
    expect(status(g.id, who)).toEqual([...OUT, 'paid'])
    expect(reasons(g.id, who[0]!)).toEqual(['Without boosts it is 300 points, and 633 were sent in.'])
  })
})

describe('an easier game', () => {
  test('slow motion with both clocks right', async () => {
    const { g, who, pages } = await game()
    await pages[0]!.run({ score: 900, seconds: 60, frameMs: 1000, game: 8 })
    // A weak laptop with five frames a second.
    await pages[1]!.run({ score: 800, seconds: 60, frameMs: 200, game: 40 })
    await finish(g, pages, [pages[2]!])
    expect(status(g.id, who)).toEqual(OUT)
    expect(reasons(g.id, who[0]!)[0]).toMatch(/^About \d+ of its 8 seconds were played in slow motion, \d times slower/)
    // A computer that froze for half a minute, three times, is a bad day and no trick.
    expect(slowMotion([{ at: 5, ms: 30_000 }, { at: 9, ms: 30_000 }, { at: 20, ms: 30_000 }], 0, 60)).toBeNull()
  })
  test('stopping it in every second', async () => {
    const { g, who, pages } = await game()
    machine.saw = (r) => ({ breaks: r.score === 900 ? 25 : 9 })
    await pages[0]!.run({ score: 900 })
    await finish(g, pages)
    expect(status(g.id, who)).toEqual(OUT)
    expect(reasons(g.id, who[0]!)).toEqual(['It was stopped 25 times in 20 seconds of play.'])
    expect(manyBreaks(BREAKS.free, 5)).toBeNull()
    expect(manyBreaks(40, 600)).toBeNull()
  })
  test('ten minutes of tape every few seconds', async () => {
    const { g, who, pages } = await game()
    await pages[0]!.run({ score: 900, seconds: 50, tape: { seconds: 50 } }, { lasts: 6 })
    await finish(g, pages)
    expect(status(g.id, who)).toEqual(OUT)
    expect(reasons(g.id, who[0]!)).toEqual(['Its clock went 45 seconds faster than ours.'])
  })
  test('a page that was opened in an easy hour, or before the creator made the game harder', async () => {
    const { g, who, pages } = await game()
    const start = (p: Page, w: string) => k.play.startRun(k.row(g.id), p.sessionId, w, { visit: p.visit, nth: 1, seed: p.play() })
    k.run('UPDATE games SET settings = ? WHERE id = ?', JSON.stringify({ minutes: 3 }), g.id)
    const old = await start(pages[0]!, who[0]!)
    expect(old.reload).toBe(true)
    k.pass(20 * SECOND)
    expect(await k.play.endRun(k.row(g.id), pages[0]!.sessionId, old.runId, { score: 900, plain: 900, played: { acts: 9, minutes: 1, of: 1 } })).toMatchObject({ accepted: false, reason: 'This game has changed since you opened it. Load it again to play for prizes.' })
    // Loaded again it counts.
    const p = await k.open(g.id, who[0]!)
    expect(await p.run({ score: 50 })).toMatchObject({ accepted: true })
    // A new version: whoever has the old one may finish what they do, and an hour later has to load it.
    k.publish(g.id)
    expect((await start(p, who[0]!)).reload).toBe(false)
    k.pass(HOUR + MINUTE)
    expect((await start(p, who[0]!)).reload).toBe(true)
  })
  test('the easy game of an event does not go on after it', async () => {
    const { g, who } = await game()
    creator.planEvent(k.row(g.id), g.creator, event(HOUR, HOUR, { twist: { dials: {}, look: { weather: 'snow' } } }))
    k.pass(HOUR + SECOND)
    const p = await k.open(g.id, who[0]!)
    expect(await p.run({ score: 900 })).toMatchObject({ accepted: true })
    k.pass(HOUR)
    expect(await p.run({ score: 900 })).toMatchObject({ accepted: false })
  })
})

describe('coins from rules without the boss', () => {
  const boss: Rule = rule({ id: 'boss', when: { on: 'moment', key: 'boss', nth: 1 }, then: [{ do: 'coins', coins: 1000 }], limit: { times: 5, per: 'day' } })
  const start = async (n: number) => {
    k.on()
    const who = Array.from({ length: n }, wallet)
    return { who, g: await k.game({ rules: [boss], treasury: plan({ fees: fees({ prizes: 100 }), rulePay: { share: 20, minHold: 0 } }) }, { buyers: who.slice(0, 20), manifest: { moments: [{ key: 'boss', label: 'Boss beaten' }] } as never }) }
  }
  const nextDay = async (id: string) => { k.nextDay(); k.rounds.openRounds(id); await k.work(id) }

  test('thirty new wallets with one made-up run each get nothing', async () => {
    const { g, who } = await start(30)
    machine.rules = [{ boss: 0 }]
    for (const w of who) { const p = await k.open(g.id, w); await p.run({ score: 100, seconds: 40, rules: ['boss'] }); await p.send() }
    await nextDay(g.id)
    expect(k.rewards(g.id)).toEqual([])
    expect(k.view.fairView().doubts.filter((d) => d.game.id === g.id)).toHaveLength(30)
  })
  test('after a changed tape every run of that wallet is looked at', async () => {
    const { g, who } = await start(1), p = await k.open(g.id, who[0]!), asked: boolean[] = []
    machine.rules = Array.from({ length: 40 }, () => ({ boss: 1 }))
    for (let day = 0; day < 12; day++) {
      const q = await k.open(g.id, who[0]!)
      asked.push(!!(await q.run({ score: 100, seconds: 40, rules: ['boss'], ...(day === 3 ? { tape: { score: 7 } } : {}) })).tape)
      if (day === 3) k.run(`UPDATE fair_runs SET asked = 1, due_at = 0 WHERE visit = ?`, q.visit)
      await q.send()
      await nextDay(g.id)
    }
    expect(p.kept.size).toBe(0)
    expect(asked[0]).toBe(true)
    expect(asked.slice(4)).toEqual(Array.from({ length: 8 }, () => true))
  })
})

describe('the owner comes back after three days', () => {
  /** Lines on the list, straight into the tables. out: what came out for each. */
  const wait = (g: { id: string }, n: number, wallets: string[], out: 'lie' | 'other', why: string) => k.tx(() => {
    for (let i = 0; i < n; i++) {
      const id = `${g.id}-${why.slice(0, 4)}-${i}`, w = wallets[i % wallets.length]!, at = Date.now() - i * 1000
      k.played(g.id, w, 900 + i, { at })
      const { id: r } = get<{ id: string }>('SELECT id FROM runs ORDER BY rowid DESC LIMIT 1')!
      k.run('INSERT INTO fair_runs(run_id, game_id, wallet, seed_ok, asked, again, out, why, checked_at) VALUES(?,?,?,1,1,?,?,?,?)', r, g.id, w, out, out, why, at)
      k.run(`INSERT INTO fair_doubts(id, game_id, round_id, wallet, kind, pot, version_n, place, runs, score, quote, coin, coins_then, why, reasons, notes, state, at) VALUES(?,?,?,?,'place','prizes',1,1,?,?,'0','1000000','1000000',?,?,'[]','open',?)`, id, g.id, `x${i}`, w, JSON.stringify([r]), 900 + i, out, JSON.stringify([why]), at)
    }
  })
  const mine = (id: string) => k.view.fairView().games.find((x) => x.game.id === id)!

  test('two thousand lines of ten wallets: quick to read, and one press closes them', async () => {
    const { g, who } = await game(), ten = Array.from({ length: 10 }, wallet)
    await k.syncGame(g.id)
    wait(g, 2000, ten, 'lie', 'The tape is broken.')
    // An honest player who has shown real runs before stays on the list.
    k.played(g.id, who[0]!, 50)
    k.run(`INSERT INTO fair_runs(run_id, game_id, wallet, seed_ok, again, checked_at) SELECT id, game_id, wallet, 1, 'same', ? FROM runs ORDER BY rowid DESC LIMIT 1`, Date.now())
    wait(g, 2, [who[0]!], 'lie', 'No tape came.')
    const from = performance.now(), v = k.view.fairView(), ms = performance.now() - from
    expect(v.doubts).toHaveLength(100); expect(v.total).toBeGreaterThanOrEqual(2002)
    expect(mine(g.id)).toMatchObject({ atFault: false, others: 2002, unproven: { runs: 2000, wallets: 10, coins: 2000 } })
    expect(ms).toBeLessThan(1500)
    await k.view.fairOrder({ do: 'noGame', game: g.id, version: 1 }, 'owner')
    expect(get<{ n: number }>(`SELECT COUNT(*) n FROM fair_doubts WHERE game_id = ? AND state = 'no'`, g.id)!.n).toBe(2000)
    expect(mine(g.id)).toMatchObject({ others: 2, unproven: { runs: 0 } })
    await k.view.fairOrder({ do: 'no', id: `${g.id}-No t-0` }, 'owner'); await k.view.fairOrder({ do: 'no', id: `${g.id}-No t-1` }, 'owner')
  })

  test('more lines than the page counts at once: a press is about those it has counted, and the next one about the rest', { timeout: 60_000 }, async () => {
    const { g } = await game(), left = () => get<{ n: number }>(`SELECT COUNT(*) n FROM fair_doubts WHERE game_id = ? AND state = 'open'`, g.id)!.n
    wait(g, 5400, Array.from({ length: 300 }, wallet), 'lie', 'The tape is broken.')
    const others = get<{ n: number }>(`SELECT COUNT(*) n FROM fair_doubts WHERE state = 'open' AND game_id <> ?`, g.id)!.n
    expect(k.view.fairView().total).toBe(5400 + others)
    const { runs } = mine(g.id).unproven
    expect(runs).toBeLessThanOrEqual(5000); expect(runs).toBeGreaterThan(4900)
    await k.view.fairOrder({ do: 'noGame', game: g.id, version: 1 }, 'owner')
    expect(left()).toBe(5400 - runs)
    await k.view.fairOrder({ do: 'noGame', game: g.id, version: 1 }, 'owner')
    expect(left()).toBe(0)
  })

  test('ten wallets with odd runs can make a game look at fault, and the page says how many nobody knows', async () => {
    const { g, who } = await game({}, {}, 5)
    for (const w of who) { k.played(g.id, w, 50); k.run(`INSERT INTO fair_runs(run_id, game_id, wallet, seed_ok, again, checked_at) SELECT id, game_id, wallet, 1, 'same', ? FROM runs ORDER BY rowid DESC LIMIT 1`, Date.now()) }
    k.run(`INSERT OR REPLACE INTO fair_versions(game_id, n, code, same, at) VALUES(?,1,'x',1,?)`, g.id, Date.now())
    wait(g, 10, Array.from({ length: 10 }, wallet), 'other', 'Played again on our side it gave 1 point and not 900 points.')
    // With the one who played behind them.
    expect(mine(g.id)).toMatchObject({ atFault: true, tested: true, players: 16, differing: 10, never: 10, waiting: 10, unproven: { runs: 0 } })
    for (const h of k.view.fairView().doubts.filter((x) => x.game.id === g.id)) await k.view.fairOrder({ do: 'no', id: h.id }, 'owner')
  })
})

describe('honest, and paid at once', () => {
  test('two windows of the same game', async () => {
    const { g, who, pages } = await game()
    const second = await k.open(g.id, who[0]!)
    await pages[0]!.run({ score: 100 })
    await second.run({ score: 900 })
    await finish(g, pages, pages.slice(1), [second])
    expect(status(g.id, who)).toEqual(ALL)
  })
  test('but the same window cannot try a course twice, and is paid for the first time only', async () => {
    const { g, who, pages } = await game(), { seed } = await pages[0]!.run({ score: 100 })
    await pages[0]!.run({ score: 900 }, { seed })
    await finish(g, pages)
    expect(status(g.id, who)).toEqual(ALL)
    expect(reasons(g.id, who[0]!)).toEqual(['It began without a seed of ours, for example because there was no connection.'])
  })
  test('a result that comes twelve seconds late', async () => {
    const { g, who, pages } = await game()
    await pages[0]!.run({ score: 900, seconds: 60 }, { lasts: 72 })
    await finish(g, pages)
    expect(status(g.id, who)).toEqual(ALL)
  })
  test('a phone that sleeps during a call, or a tunnel at the end of the run', async () => {
    const { g, who, pages } = await game()
    const day = async (n: number) => {
      const p = await k.open(g.id, who[0]!)
      // Five minutes that its clock did not see.
      await p.run({ score: 900 + n, seconds: 60 }, { lasts: 360, lost: 300 * SECOND })
      const others = [await k.open(g.id, who[1]!), await k.open(g.id, who[2]!)]
      await finish(g, [p, ...others])
      k.rounds.openRounds(g.id)
      return k.rewards(g.id).filter((r) => r.wallet === who[0]).map((r) => r.status)
    }
    expect(pages).toHaveLength(3)
    expect(await day(1)).toEqual(['paid']); expect(await day(2)).toEqual(['paid', 'paid'])
    // A changed page can say it too, and then its game goes slower. So not all day long, and somebody looks at the rest.
    expect(await day(3)).toEqual(['paid', 'paid'])
    expect(reasons(g.id, who[0]!)).toEqual(['Its clock stood still or its connection broke in 3 runs today.'])
  })
  test('a new wallet without a coin has to show a run first, before its lost time is believed', async () => {
    const { g, who, pages } = await game(), fresh = wallet()
    const p = await k.open(g.id, fresh)
    await p.run({ score: 900, seconds: 60 }, { lasts: 360, lost: 300 * SECOND })
    await finish(g, pages, pages, [p])
    expect(status(g.id, [fresh, ...who])).toEqual([undefined, ...ALL])
    expect(reasons(g.id, fresh)).toEqual(['Its clock stood still or its connection broke for a while. We only believe that of a player who holds the coin or has shown us a run before.'])
    k.rounds.openRounds(g.id)
    const q = await k.open(g.id, fresh)
    await q.run({ score: 90 }); await q.run({ score: 900, seconds: 60 }, { lasts: 360, lost: 300 * SECOND })
    await finish(g, [q, await k.open(g.id, who[1]!), await k.open(g.id, who[2]!)])
    expect(k.rewards(g.id).filter((r) => r.wallet === fresh).map((r) => r.status)).toEqual(['paid'])
  })
  test('but only as much time as is missing', async () => {
    const { g, who, pages } = await game()
    await pages[0]!.run({ score: 900, seconds: 40 }, { lasts: 120, lost: 30 * SECOND })
    await finish(g, pages)
    expect(status(g.id, who)).toEqual(OUT)
    expect(reasons(g.id, who[0]!)[0]).toMatch(/^It took 4[01] seconds on the tape and 120 on our clock\.$/)
  })
  test('an answer that never came: the end, an item and a rule are sent twice and count once', async () => {
    const { g, who } = await game({ items: [triple] })
    buy(g.id, who[0]!)
    k.run('INSERT INTO purchases(id, game_id, wallet, item_id, coin, signature, created_at) VALUES(?,?,?,?,?,?,?)', 'p-second', g.id, who[0]!, 'triple', '1', 'sig-second', Date.now())
    const p = await k.open(g.id, who[0]!), row = k.row(g.id)
    const { runId } = await k.play.startRun(row, p.sessionId, who[0]!, { visit: p.visit, nth: 1, seed: p.play() })
    for (let i = 0; i < 3; i++) expect((await k.play.consumeItem(row, p.sessionId, runId, 'triple', 1)).player.inventory.triple).toBe(1)
    expect((await k.play.consumeItem(row, p.sessionId, runId, 'triple', 2)).player.inventory.triple ?? 0).toBe(0)
    k.pass(20 * SECOND)
    const said = { score: 50, plain: 50, played: { acts: 9, minutes: 1, of: 1 } }
    const first = await k.play.endRun(row, p.sessionId, runId, said), second = await k.play.endRun(row, p.sessionId, runId, said)
    expect([first.accepted, second.accepted]).toEqual([true, true])
    expect(await k.play.endRun(row, p.sessionId, runId, { ...said, score: 5000 })).toMatchObject({ accepted: false })
  })
})
