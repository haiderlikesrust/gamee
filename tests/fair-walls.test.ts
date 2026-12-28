import { existsSync, readdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { LARGEST_TAPE } from '../src/lib/fair-wire'
import type { Contest, Economy, Rule } from '../src/lib/types'
import { fairKit, machine, piece, playAgainHere, resetMachine } from './fair-kit'
import { contest, DAY, fees, HOUR, plan, rule, SOL, UNIT, wallet } from './kit'

// Coins from rules, the switch of 20 times, what a page may send, a machine that breaks or hangs, and what is deleted when.

vi.mock('../src/lib/server/ai/again', async (real) => ({ ...(await real<object>()), playAgain: playAgainHere }))

const k = await fairKit('walls', { FAIR_TAPES_MB: '16' })
const { get, all, L } = k
const { PlaytestUnavailable } = await import('../src/lib/server/ai/stage')
const creator = await import('../src/lib/server/creator')
const MINUTE = 60_000, SECOND = 1000
const ten = (c: Partial<Contest> = {}): Contest => contest({ id: 'ten', name: 'Ten minutes', every: 'minute', step: 10, share: 5, winners: 3, ...c })
const paying = (contests: Contest[], more: Partial<Economy> = {}): Partial<Economy> => ({ ...more, treasury: plan({ fees: fees({ prizes: 100 }), contests, ...more.treasury }) })
const code = async (p: Promise<unknown> | (() => unknown)) => { try { await (typeof p === 'function' ? p() : p); return 'accepted' } catch (e) { return (e as { code?: string }).code ?? String(e) } }
/** Why runs of a game took no place, by wallet. */
const reasons = (id: string, w: string) => all<{ reasons: string }>('SELECT reasons FROM fair_doubts WHERE game_id = ? AND wallet = ? ORDER BY at', id, w).flatMap((d) => JSON.parse(d.reasons) as string[])
const by = (id: string, who: string[]) => { const is = Object.fromEntries(k.rewards(id).map((r) => [r.wallet, r.status])); return who.map((w) => is[w]) }
const toEnd = (id: string) => { const r = get<{ ends_at: number }>(`SELECT ends_at FROM rounds WHERE game_id = ? AND kind <> 'rules' AND status = 'running' ORDER BY ends_at LIMIT 1`, id)!; k.pass(r.ends_at + 11 * SECOND - Date.now()) }

afterEach(() => { resetMachine(); vi.restoreAllMocks(); vi.unstubAllEnvs() })

/** behind: one more who has played already, because a round this short needs three with a run that came out the same. */
async function three(more: Partial<Economy> = {}, c: Partial<Contest> = {}, buys = [5n, 5n, 5n], behind = false) {
  k.on()
  const who = [wallet(), wallet(), wallet()]
  const g = await k.game(paying([ten(c)], more), { buyers: [], earned: 555_000_000n })
  for (const [i, w] of who.entries()) if (buys[i]) await k.trade(g.id, w, 'buy', buys[i]! * SOL)
  await k.syncGame(g.id); await k.claimGameFees(g.id)
  k.rounds.openRounds(g.id)
  if (behind) { const p = await k.open(g.id, wallet()); await p.run({ score: 1 }); await p.send(); await k.check.checkTapes(); resetMachine() }
  const pages = []
  for (const w of who) pages.push(await k.open(g.id, w))
  return { g, who, pages }
}

describe('coins from rules', () => {
  const boss = (coins: number, more: Partial<Rule> = {}): Rule => rule({ id: 'boss', when: { on: 'moment', key: 'boss', nth: 1 }, then: [{ do: 'coins', coins }], limit: { times: 5, per: 'day' }, ...more })
  const game = async (coins: number, players: number) => {
    k.on()
    const who = Array.from({ length: players }, wallet)
    const g = await k.game({ rules: [boss(coins)], treasury: plan({ fees: fees({ prizes: 100 }), rulePay: { share: 20, minHold: 0 } }) }, { buyers: who.slice(0, 20), manifest: { moments: [{ key: 'boss', label: 'Boss beaten' }] } as never })
    return { g, who }
  }
  const nextDay = async (id: string) => { k.nextDay(); k.rounds.openRounds(id); await k.work(id) }

  /** Everybody shows one real run first. Until then every run is wanted. */
  const real = async (id: string, who: string[]) => {
    machine.rules = [{ boss: 1 }]
    for (const w of who) { const p = await k.open(id, w); expect((await p.run({ score: 100, seconds: 40, rules: ['boss'] })).tape).not.toBeNull(); await p.send() }
    await nextDay(id)
    expect(new Set(k.rewards(id).map((r) => r.status))).toEqual(new Set(['paid']))
  }

  test('one run in five is wanted, chosen by chance after it is over', async () => {
    const { g, who } = await game(1, 60)
    await real(g.id, who)
    let wanted = 0
    for (const w of who) {
      const p = await k.open(g.id, w), r = await p.run({ score: 100, seconds: 40, rules: ['boss'] })
      expect(r.hits?.length ?? 0).toBeGreaterThanOrEqual(0)
      expect(get('SELECT status FROM rule_hits WHERE ref = ?', r.runId)).toEqual({ status: 'counted' })
      if (r.tape) wanted++
    }
    // 12 of 60 on average. Below 3 or above 25 happens once in ten thousand times.
    expect(wanted).toBeGreaterThan(2)
    expect(wanted).toBeLessThan(26)
  })

  test('those that were picked must come true again, and the others are paid without a wait', async () => {
    const { g, who } = await game(1000, 25)
    await real(g.id, who)
    const before = new Set(k.rewards(g.id).map((r) => r.id))
    machine.rules = [{ boss: 0 }]
    const wanted = new Set<string>()
    for (const w of who) { const p = await k.open(g.id, w); if ((await p.run({ score: 100, seconds: 40, rules: ['boss'] })).tape) wanted.add(w); await p.send() }
    expect(wanted.size).toBeGreaterThan(0)
    await nextDay(g.id)
    const rows = k.rewards(g.id).filter((r) => !before.has(r.id))
    expect(new Set(rows.map((r) => r.wallet))).toEqual(new Set(who.filter((w) => !wanted.has(w))))
    expect(new Set(rows.map((r) => r.status))).toEqual(new Set(['paid']))
    for (const w of wanted) expect(reasons(g.id, w)).toEqual(['A rule that paid coins did not come true when we played the run again.'])
    await k.walletFits(g.id)
  })

  test('a day worth a few dollars is always looked at', async () => {
    const { g, who } = await game(40_000_000, 3)
    machine.rules = [{ boss: 1 }]
    for (const w of who) { const p = await k.open(g.id, w), r = await p.run({ score: 100, seconds: 40, rules: ['boss'] }); expect(r.tape).not.toBeNull(); await p.send() }
    await nextDay(g.id)
    expect(k.rewards(g.id).map((r) => r.status)).toEqual(['paid', 'paid', 'paid'])
    expect(all(`SELECT 1 FROM fair_prizes WHERE game_id = ? AND state = 'ok' AND runs <> '[]'`, g.id)).toHaveLength(3)
  })
})

describe('at most 20 times what the winner holds', () => {
  test('is off, says so beside the prize when it is on, and cuts who holds little', async () => {
    const plain = await three()
    expect(k.games.gameDetail(k.row(plain.g.id)).contests[0]!.holdLine).toBeUndefined()

    const { g, who, pages } = await three({}, { holdCap: true }, [5n, 5n, 0n])
    // With nothing to win yet there are no numbers, only the rule.
    const { holdLineOf } = await import('../src/lib/server/fair/hold'), rules = JSON.parse(k.row(g.id).economy).treasury.contests[0]
    expect(holdLineOf(k.row(g.id), rules, { quote: 1000n, coin: 0n }).holdLine).toBe('A prize is at most 20 times what the coins of its winner are worth.')
    // The third one holds coins for next to nothing.
    await k.trade(g.id, who[2]!, 'buy', SOL / 1_000_000n)
    const line = k.games.gameDetail(k.row(g.id)).contests[0]!.holdLine!
    expect(line).toMatch(/^To win \$[\d.,]+, hold coins worth \$[\d.,]+ from your run until the payment\. With less you win up to 20 times what you hold\.$/)
    // The one with nothing is the best player.
    for (const [i, p] of pages.entries()) { await p.run({ score: 100 + i }); await p.send() }
    toEnd(g.id)
    await k.work(g.id)
    const r = k.rewards(g.id), of = (w: string) => BigInt(r.find((x) => x.wallet === w)?.coin ?? '0')
    expect(r.every((x) => x.status === 'paid')).toBe(true)
    const holds = await k.chain().coinBalance(who[2]!, k.row(g.id).mint!) - of(who[2]!)
    expect(of(who[2]!)).toBeGreaterThan(0n)
    expect(Number(of(who[2]!))).toBeLessThan(Number(holds) * 21)
    // What is above goes to the other two.
    expect(of(who[1]!)).toBeGreaterThan(of(who[2]!) * 10n)
    expect(of(who[1]!)).toBeGreaterThan(of(who[0]!))
    await k.walletFits(g.id)
  })

  test('counts the least they held from the run to the end, so coins that travel serve one of them', async () => {
    const { g, who, pages } = await three({}, { holdCap: true })
    for (const p of pages) { await p.run({ score: 100 }); await p.send() }
    // Sold for five minutes. The worker looks in between.
    const mint = k.row(g.id).mint!, had = await k.chain().coinBalance(who[0]!, mint)
    await k.trade(g.id, who[0]!, 'sell', had)
    k.pass(4 * MINUTE)
    const { watchHolders } = await import('../src/lib/server/fair/hold')
    await watchHolders()
    await k.trade(g.id, who[0]!, 'buy', 5n * SOL)
    toEnd(g.id)
    await k.work(g.id)
    expect(k.rewards(g.id).map((x) => x.wallet).sort()).toEqual(who.slice(1).sort())
  })

  test('a creator can switch it on for a contest and for an event', async () => {
    const g = await k.game(paying([ten()]))
    const e = k.games.economyOf(k.row(g.id))
    creator.updateEconomy(k.row(g.id), g.creator, { ...e, treasury: { ...e.treasury, contests: [ten({ holdCap: true })] } })
    expect(k.games.economyOf(k.row(g.id)).treasury.contests[0]!.holdCap).toBe(true)
  })
})

describe('what a page may send', () => {
  test('only wanted tapes, once, from its own wallet, and not too much', async () => {
    const { g, who, pages } = await three({}, { winners: 1 })
    const [a, b, c] = pages
    await a!.run({ score: 900 })
    expect(await code(b!.put(1, new Uint8Array(5)))).toBe('no_run')
    // Somebody else's visit, and somebody who is not signed in.
    expect(await code(a!.put(1, undefined, who[1]!))).toBe('no_run')
    expect(await code(a!.put(2, a!.kept.get(1)!))).toBe('not_asked')
    expect(await code(a!.put(1, new Uint8Array(LARGEST_TAPE + 1)))).toBe('too_large')
    expect(await a!.put(1)).toEqual({ tape: null })
    expect(await code(a!.put(1))).toBe('have_it')
    // Four new wallets who are better. As long as they have shown nothing, everybody else is asked too.
    await b!.run({ score: 5 })
    expect(b!.ask).not.toBeNull()
    for (const s of [710, 810, 860, 870]) { const p = await k.open(g.id, wallet()); await p.run({ score: s }) }
    k.pass(6 * SECOND)
    expect((await b!.run({ score: 5 })).tape).not.toBeNull()
    // Four with a run that came out the same. Now the last one is on no paid place any more, not even when somebody drops out.
    for (const s of [700, 800, 850]) { const p = await k.open(g.id, wallet()); await p.run({ score: s }); await p.send() }
    while (await k.check.checkTapes());
    k.pass(6 * SECOND)
    const low = await c!.run({ score: 1 })
    expect(low.tape).toBeNull()
    expect(await code(c!.put(1))).toBe('not_asked')
    expect(await c!.send()).toBe(0)
  })

  test('all tapes together have a limit, and then a tape waits outside instead of filling the disk', async () => {
    const { g, pages } = await three()
    await pages[0]!.run({ score: 900 })
    k.run(`INSERT INTO fair_tapes(visit, nth, game_id, bytes, created_at) VALUES('full', 1, ?, ?, ?)`, g.id, 16 * 1024 * 1024, Date.now())
    expect(await code(pages[0]!.put(1))).toBe('full')
    k.run(`DELETE FROM fair_tapes WHERE visit = 'full'`)
    expect(await pages[0]!.send()).toBe(1)
  })

  test('a tape is as large as its run was long', async () => {
    const { pages } = await three()
    const c = pages[0]!
    await c.run({ score: 900, seconds: 20 })
    // 64 KB and 4 KB for every second. Somebody who fills the disk has to play for it.
    expect(await code(c.put(1, new Uint8Array(150 * 1024)))).toBe('too_large')
    expect(await c.put(1, new Uint8Array(140 * 1024))).toMatchObject({ tape: null })
  })

  test('one game cannot take the room of all others, and tapes that were played make room for new ones', async () => {
    const { g, pages } = await three(), b = await three(), MB = 1024 * 1024
    const fill = (game: string, visit: string, wallet: string, mb: number, open: number) => {
      const from = b.pages[0]!.visit
      k.run('INSERT INTO fair_visits SELECT ?, ?, ?, version_n, setup, engine, started_at, last_at FROM fair_visits WHERE id = ?', visit, game, wallet, from)
      k.run('INSERT INTO fair_tapes(visit, nth, game_id, bytes, created_at) VALUES(?, 1, ?, ?, ?)', visit, game, mb * MB, Date.now())
      if (open) k.run('INSERT INTO fair_runs(run_id, game_id, wallet, visit, nth, seed_ok, asked) SELECT ?, ?, wallet, ?, 1, 1, 1 FROM fair_runs WHERE visit = ? LIMIT 1', `open-${visit}`, game, visit, from)
    }
    for (const p of [...pages, ...b.pages]) await p.run({ score: 900 })
    // Everything of the first game still has to be played: a quarter of all is the most, and the other game does not notice.
    for (const i of [1, 2]) { k.played(g.id, null, 1); k.run(`UPDATE runs SET id = ? WHERE id = (SELECT id FROM runs ORDER BY rowid DESC LIMIT 1)`, `open-flood-${i}`); fill(g.id, `flood-${i}`, wallet(), 2, i) }
    const fresh = [await k.open(g.id, wallet()), await k.open(g.id, wallet())]
    for (const p of fresh) await p.run({ score: 900 })
    expect(await code(fresh[0]!.put(1))).toBe('full')
    expect(await b.pages[0]!.send()).toBe(1)
    // Played again, and only kept for the owner to look at. Now it makes room by itself.
    k.run(`UPDATE fair_runs SET again = 'lie' WHERE visit = 'flood-1'`)
    expect(await fresh[0]!.send()).toBe(1)
    const flood = () => all<{ visit: string }>(`SELECT visit FROM fair_tapes WHERE visit LIKE 'flood-%'`).map((x) => x.visit)
    expect(flood()).toEqual(['flood-2'])
    // Somebody who holds the coin never waits for the tapes of new wallets.
    k.run(`UPDATE fair_tapes SET bytes = ? WHERE visit = 'flood-2'`, 4 * MB - 100)
    expect(await code(fresh[1]!.put(1))).toBe('full')
    expect(await pages[0]!.send()).toBe(1)
    expect(get('SELECT 1 FROM fair_tapes WHERE visit = ?', pages[0]!.visit)).toBeDefined()
    k.run(`DELETE FROM fair_tapes WHERE visit LIKE 'flood-%'`); fill(g.id, 'flood-3', wallet(), 2, 0)
    // All of the disk: the game that has the most of it gives first.
    k.run(`UPDATE fair_tapes SET bytes = ? WHERE visit = 'flood-3'`, 16 * MB - 100)
    k.run(`UPDATE fair_runs SET again = 'other' WHERE visit = 'flood-3'`)
    expect(await b.pages[1]!.send()).toBe(1)
    expect(flood()).toEqual([])
    expect(all('SELECT 1 FROM fair_tapes WHERE visit IN (?, ?, ?)', pages[0]!.visit, ...b.pages.slice(0, 2).map((p) => p.visit))).toHaveLength(3)
  })

  test('a tape that unpacks to gigabytes, a broken one and one with an item nobody has', async () => {
    const { g, who, pages } = await three({}, {}, undefined, true)
    const { deflateRawSync } = await import('node:zlib')
    await pages[0]!.run({ score: 900 }); await pages[1]!.run({ score: 800 })
    await pages[0]!.put(1, new Uint8Array(deflateRawSync(Buffer.alloc(60 * 1024 * 1024))))
    await pages[1]!.put(1, new Uint8Array([1, 2, 3, 4, 5, 6, 7]))
    const init = pages[2]!.init as { player: { inventory: Record<string, number> } }
    init.player = { ...init.player, inventory: { sword: 1 } }
    await pages[2]!.run({ score: 700 }); await pages[2]!.send()
    // And two more who play like anybody else.
    const fine = [await k.open(g.id, wallet()), await k.open(g.id, wallet())]
    for (const p of fine) { await p.run({ score: 100 }); await p.send() }
    toEnd(g.id)
    await k.work(g.id)
    expect(k.rewards(g.id).map((x) => x.status)).toEqual(['paid', 'paid', 'paid'])
    expect(by(g.id, who)).toEqual([undefined, undefined, undefined])
    expect(who.map((w) => reasons(g.id, w)[0])).toEqual(['The tape is too long.', 'The tape is broken.', 'The tape has an item this player never had.'])
    // None of the three was played.
    expect(all<{ spent: number }>(`SELECT spent FROM fair_runs WHERE game_id = ? AND wallet IN (?,?,?)`, g.id, ...who).map((x) => x.spent)).toEqual([0, 0, 0])
  })

  test('a shop that a creator changed during the visit is no lie', async () => {
    const { g, pages } = await three()
    await pages[0]!.run({ score: 10 })
    const e = k.games.economyOf(k.row(g.id))
    creator.updateEconomy(k.row(g.id), g.creator, { ...e, tiers: [...e.tiers, { ...e.tiers[0]!, id: 'gold', name: 'Gold', minHold: 900_000_000 }] })
    await pages[0]!.run({ score: 900 })
    for (const p of pages.slice(1)) await p.run({ score: 100 })
    for (const p of pages) await p.send()
    toEnd(g.id)
    await k.work(g.id)
    expect(k.rewards(g.id).map((x) => x.status)).toEqual(['paid', 'paid', 'paid'])
  })

  test('a game that ran slower than our clock takes no place', async () => {
    const { g, who, pages } = await three({}, {}, undefined, true)
    await pages[0]!.run({ score: 900, seconds: 20 }, { lasts: 40 })
    for (const p of pages.slice(1)) await p.run({ score: 100 }, { lasts: 22 })
    for (const p of pages) await p.send()
    toEnd(g.id)
    await k.work(g.id)
    expect(by(g.id, who)).toEqual([undefined, 'paid', 'paid'])
    expect(reasons(g.id, who[0]!)[0]).toMatch(/^It took 2[01] seconds on the tape and 40 on our clock\.$/)
  })
})

describe('the machine that plays runs again', () => {
  test('breaks: the round waits, the owner hears of it, and it goes on by itself when it works again', async () => {
    const { g, pages } = await three()
    for (const p of pages) { await p.run({ score: 100 }); await p.send() }
    machine.before = async () => { throw new PlaytestUnavailable('There is no browser on this machine.') }
    toEnd(g.id)
    const pass = async () => { await k.rounds.finishRounds(g.id); await k.treasury.payPending(); await k.check.checkTapes().catch(() => {}) }
    await pass(); await pass()
    expect(k.view.fairView().queue).toEqual({ waiting: 3, trouble: 'There is no browser on this machine.' })
    const { fairAlerts } = await import('../src/app/admin/fair')
    expect(fairAlerts(k.view.fairView()).some((a) => a.text.includes('There is no browser on this machine.'))).toBe(true)
    // An hour and a half later nobody has lost a place. The page says that the winners are being checked.
    for (let i = 0; i < 18 * 60; i++) { k.pass(5 * SECOND); await pass() }
    expect(k.rewards(g.id)).toEqual([])
    expect(k.games.gameDetail(k.row(g.id)).counting).toEqual(expect.arrayContaining([expect.objectContaining({ checking: true })]))
    expect(k.view.fairView().rounds.waiting).toBeGreaterThan(0)
    machine.before = async () => {}
    await k.work(g.id)
    expect(k.rewards(g.id).map((r) => r.status)).toEqual(['paid', 'paid', 'paid'])
    expect(k.view.fairView().queue).toEqual({ waiting: 0, trouble: null })
  })

  test('stays broken for two hours: the round is over, and when it works again one press pays everybody', async () => {
    const { g, who, pages } = await three()
    for (const p of pages) { await p.run({ score: 100 }); await p.send() }
    machine.before = async () => { throw new PlaytestUnavailable('There is no browser on this machine.') }
    toEnd(g.id)
    const pass = async () => { await k.rounds.finishRounds(g.id); await k.treasury.payPending(); await k.check.checkTapes().catch(() => {}) }
    for (let i = 0; i < 25 * 60; i++) { k.pass(5 * SECOND); await pass() }
    expect(k.rewards(g.id)).toEqual([])
    const mine = () => k.view.fairView().doubts.filter((d) => d.game.id === g.id)
    expect(mine().map((d) => [d.wallet, d.came])).toEqual(expect.arrayContaining(who.map((w) => [w, null])))
    expect(reasons(g.id, who[0]!)).toEqual(['We did not get to this run in time.'])
    machine.before = async () => {}
    await k.work(g.id, 2)
    expect(mine().map((d) => d.came)).toEqual(['same', 'same', 'same'])
    expect(k.view.fairView().same.find((s) => s.game.id === g.id)).toMatchObject({ runs: 3 })
    await k.view.fairOrder({ do: 'paySame', game: g.id }, 'owner')
    await k.work(g.id, 2)
    expect(by(g.id, who)).toEqual(['paid', 'paid', 'paid'])
    await k.walletFits(g.id)
  })

  test('hangs: the browser is closed after a while, and payments of other games do not notice', async () => {
    const one = await three(), two = await three()
    for (const t of [one, two]) for (const p of t.pages) { await p.run({ score: 100 }); await p.send() }
    toEnd(one.g.id)
    k.pass(MINUTE)
    for (const t of [one, two]) await k.rounds.finishRounds(t.g.id)
    await k.treasury.payPending()
    let stuck = 0
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: Date.now() })
    // A page that never answers. Only the signal ends it.
    machine.before = (signal) => new Promise((_, no) => { stuck++; signal!.addEventListener('abort', () => no(new Error('Stopped'))) })
    const first = k.check.checkTapes()
    // Files are read and unpacked in real time.
    while (!stuck) await new Promise((r) => setImmediate(r))
    await vi.advanceTimersByTimeAsync(100 * SECOND)
    expect(stuck).toBe(1)
    // Meanwhile the other loop runs as always.
    await k.treasury.payPending()
    await vi.advanceTimersByTimeAsync(60 * SECOND)
    expect(await first).toContain('0 of')
    // The clock of a test that jumps is no time in which anybody waited.
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() })
    machine.before = async () => {}
    await k.work(one.g.id); await k.work(two.g.id)
    // One second try each, and everybody is paid.
    expect([one, two].flatMap((t) => k.rewards(t.g.id).map((r) => r.status))).toEqual(Array(6).fill('paid'))
    expect(all('SELECT 1 FROM fair_runs WHERE tries > 0 AND game_id IN (?,?)', one.g.id, two.g.id)).toHaveLength(1)
  })
})

describe('what stays and what goes', () => {
  const files = () => (existsSync(path.join(k.DATA, 'tapes')) ? readdirSync(path.join(k.DATA, 'tapes')) : [])

  test('tapes go 7 days after the payment or the decision, and those a person still looks at stay', async () => {
    const { g, pages } = await three({}, {}, undefined, true)
    await pages[0]!.run({ score: 900, tape: { score: 1 } })
    for (const p of pages.slice(1)) await p.run({ score: 100 })
    for (const p of pages) await p.send()
    toEnd(g.id)
    await k.work(g.id)
    const tapesNow = () => get<{ n: number }>('SELECT COUNT(*) n FROM fair_tapes WHERE game_id = ?', g.id)!.n
    k.pass(6 * DAY); await k.tapes.tidyTapes()
    expect(tapesNow()).toBe(4)
    k.pass(DAY + HOUR); await k.tapes.tidyTapes()
    expect(tapesNow()).toBe(1)
    await k.view.fairOrder({ do: 'no', id: k.view.fairView().doubts.find((d) => d.game.id === g.id)!.id }, 'owner')
    await k.tapes.tidyTapes()
    expect(tapesNow()).toBe(1)
    k.pass(7 * DAY + HOUR); await k.tapes.tidyTapes()
    expect(tapesNow()).toBe(0)
  })

  test('a tape nobody needs any more goes after two hours, and files without a line too', async () => {
    const { g, pages } = await three({}, { winners: 1 })
    await pages[0]!.run({ score: 5 }); await pages[0]!.send()
    for (const s of [700, 800, 850]) { const p = await k.open(g.id, wallet()); await p.run({ score: s }); await p.send() }
    while (await k.check.checkTapes());
    const mine = () => get('SELECT 1 FROM fair_tapes WHERE visit = ?', pages[0]!.visit)
    expect(mine()).toBeDefined()
    k.pass(3 * HOUR)
    await k.tapes.tidyTapes()
    expect(mine()).toBeUndefined()
    expect(files().length).toBe(get<{ n: number }>('SELECT COUNT(*) n FROM fair_tapes')!.n)
  })

  test('without its files a run is looked at by a person, for example in a copy on another computer', async () => {
    const { g, who, pages } = await three()
    for (const p of pages) { await p.run({ score: 100 }); await p.send() }
    rmSync(path.join(k.DATA, 'tapes'), { recursive: true })
    toEnd(g.id)
    await k.goes(g.id, 3)
    expect(k.rewards(g.id)).toEqual([])
    // It was us who lost them, and that is what everybody reads.
    expect(reasons(g.id, who[0]!)).toEqual(['We had the tape of this run and lost it.'])
    expect((await k.games.playerState(k.row(g.id), who[0]!)).back).toMatchObject([{ state: 'open', line: expect.stringMatching(/lost/) }])
    expect(k.view.fairView().games.find((x) => x.game.id === g.id)?.unproven.runs ?? 0).toBe(0)
  })

  test('forgetting a game forgets all of it', async () => {
    const { g, pages } = await three()
    for (const p of pages) { await p.run({ score: 100 }); await p.send() }
    toEnd(g.id); await k.work(g.id)
    const tables = all<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'fair_%'`).map((t) => t.name)
    expect(tables.length).toBe(14)
    // Seals go with the seed they belong to.
    const linked = tables.filter((t) => all<{ table: string; on_delete: string }>(`PRAGMA foreign_key_list(${t})`).some((f) => (f.table === 'games' || f.table === 'fair_seeds') && f.on_delete === 'CASCADE'))
    expect(linked.sort()).toEqual(tables.sort())
  })

  test('rounds from before there were tapes are paid as they were promised', async () => {
    const who = [wallet(), wallet(), wallet()]
    const g = await k.game(paying([ten()]), { buyers: who })
    k.rounds.openRounds(g.id)
    k.pass(MINUTE)
    // As if the site had only learned to check now.
    k.run(`UPDATE kv SET value = ? WHERE key = 'fair.since'`, String(Date.now()))
    who.forEach((w, i) => k.played(g.id, w, 100 - i))
    toEnd(g.id)
    await k.work(g.id)
    expect(k.rewards(g.id).map((r) => r.status)).toEqual(['paid', 'paid', 'paid'])
    k.run(`UPDATE kv SET value = '1' WHERE key = 'fair.since'`)
  })
})

test('the memory of a browser is read from the list of Windows, whatever its language', async () => {
  const { readTasks } = await import('../src/lib/server/ai/appetite')
  const t = readTasks('"chrome.exe","812","Console","1","1,238,964 K"\r\n"chrome.exe","9120","Console","1","407.300 K"\r\n"chrome.exe","77","Console","1","12\u00a0004 Ko"\r\nINFO: nothing\r\n')
  expect([...t]).toEqual([[812, 1238964], [9120, 407300], [77, 12004]])
})

test('a tape written here can be read like one of the engine', async () => {
  const { tell } = await import('../src/lib/tape-tell')
  const t = tell(new Uint8Array(Buffer.concat([piece(true, [{ t: 'init' }], 7, { score: 5, seconds: 10 }), piece(false, [], 8, { score: 6, seconds: 12 })])))
  expect(t.runs).toMatchObject([{ score: 5, seed: 7, seconds: 10 }, { score: 6, seed: 8, seconds: 12 }])
  expect(L.pots('nothing').prizes.coin).toBe(0n)
  expect(UNIT).toBe(1_000_000n)
})
