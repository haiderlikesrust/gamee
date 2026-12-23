import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Economy, Rule } from '../src/lib/types'
import { contest, DAY, event, fees, HOUR, kit, plan, rule, SOL, tier, UNIT, wallet } from './kit'

// Ways in which somebody tried to get money they should not have, or to keep others from theirs.

const k = await kit('attacks')
const { all, get, chain, L, rounds, treasury } = k
const creator = await import('../src/lib/server/creator')
const play = await import('../src/lib/server/play')

const MINUTE = 60_000
const prizes = (more: Partial<Economy['treasury']>) => ({ treasury: plan({ fees: fees({ prizes: 100 }), shop: { prizes: 100, events: 0, burn: 0 }, ...more }) })
const rewards = (id: string) => all<{ wallet: string; rank: number; coin: string; round: string; status: string }>('SELECT * FROM rewards WHERE game_id = ? ORDER BY created_at, round, rank, wallet', id)
const winners = (id: string) => rewards(id).map((r) => r.wallet)
const open = (id: string, who: string) => play.startSession(k.row(id), who).then((s) => s.sessionId)
const start = async (id: string, session: string, who: string) => (await play.startRun(k.row(id), session, who)).runId
/** A whole run of this length that ends now. */
async function run(id: string, who: string, ms: number, score = 1, during?: (session: string, run: string) => Promise<unknown>) {
  const session = await open(id, who)
  const runId = await start(id, session, who)
  k.pass(ms / 2)
  await during?.(session, runId)
  k.pass(ms / 2)
  return play.endRun(k.row(id), session, runId, { score })
}
const coins = (id: string, coin: number, more: Partial<Rule> = {}) => rule({ id, when: { on: 'end' }, then: [{ do: 'coins', coins: coin }], ...more })
afterEach(() => { vi.restoreAllMocks() })

describe('prizes', () => {
  test('hundreds of empty wallets at the top of the board do not keep the prize from honest players', async () => {
    const [ann, bob, thief] = [wallet(), wallet(), wallet()]
    const g = await k.game(prizes({ contests: [contest({ minHold: 1000, winners: 3 })] }), { buyers: [ann, bob, thief] })
    rounds.openRounds(g.id)
    k.played(g.id, thief, 900_000)
    for (let i = 0; i < 420; i++) k.played(g.id, wallet(), 800_000 - i)
    k.played(g.id, ann, 500)
    k.played(g.id, bob, 400)
    k.nextDay()
    await rounds.finishRounds(g.id)
    expect(winners(g.id)).toEqual([thief, ann, bob])
  })

  test('one stack of coins that is passed on during the count does not win two places', async () => {
    const [ann, thief, second] = [wallet(), wallet(), wallet()]
    const g = await k.game(prizes({ contests: [contest({ minHold: 1000, winners: 3 })] }), { buyers: [ann, thief] })
    rounds.openRounds(g.id)
    k.played(g.id, thief, 900)
    k.played(g.id, second, 800)
    k.played(g.id, ann, 700)
    k.nextDay()
    // Whoever is asked first has the coins, and right after the answer the other one has them.
    const real = chain().coinBalance.bind(chain())
    let at = thief
    const asked = new Set<string>()
    vi.spyOn(chain(), 'coinBalance').mockImplementation(async (who, mint) => {
      if (who !== thief && who !== second) return real(who, mint)
      const has = who === at ? 5000n * UNIT : 0n
      asked.add(who)
      await new Promise((r) => setTimeout(r, 1))
      if (asked.has(thief)) at = second
      return has
    })
    await rounds.finishRounds(g.id)
    // Passed on in the middle of the count, so in the end neither of the two holds it at both moments.
    expect(winners(g.id)).toEqual([ann])
  })

  test('one player cannot collect playing time in many windows at once', async () => {
    const thief = wallet()
    const g = await k.game({}, { buyers: [thief] })
    const sessions = await Promise.all(Array.from({ length: 6 }, () => open(g.id, thief)))
    const runs = await Promise.all(sessions.map((s) => start(g.id, s, thief)))
    k.pass(10 * MINUTE)
    const ended = await Promise.all(runs.map((r, i) => play.endRun(k.row(g.id), sessions[i]!, r, { score: 500_000 })))
    expect(ended.filter((e) => e.accepted)).toHaveLength(1)
  })

  test('coins that only passed through a wallet do not boost it for the rest of the day', async () => {
    const ann = wallet()
    const g = await k.game({ ...prizes({}), tiers: [tier('everyone', 0), tier('gold', 1000, { scoreMultiplier: 3 })] }, { buyers: [ann] })
    const session = await open(g.id, ann)
    const boost = (id: string) => get<{ boost: number }>('SELECT boost FROM runs WHERE id = ?', id)!.boost
    expect(boost(await start(g.id, session, ann))).toBe(3)
    await k.trade(g.id, ann, 'sell', await chain().coinBalance(ann, k.row(g.id).mint!))
    // The game may not have heard of it yet, so the next run still counts as before.
    expect(boost(await start(g.id, session, ann))).toBe(3)
    expect(boost(await start(g.id, session, ann))).toBe(1)
    // The same for a window that was opened while the coins were there.
    await k.trade(g.id, ann, 'buy', SOL)
    const kept = await open(g.id, ann)
    await k.trade(g.id, ann, 'sell', await chain().coinBalance(ann, k.row(g.id).mint!))
    k.pass(10 * MINUTE)
    expect(boost(await start(g.id, kept, ann))).toBe(1)
  })

  test('a run cannot be left open to claim more than its length allows', async () => {
    const thief = wallet()
    const g = await k.game({}, { buyers: [thief] })
    creator.updateSettings(k.row(g.id), g.creator, { minutes: 2 })
    // 1,000 points a second for two minutes, and a little room at the end.
    expect((await run(g.id, thief, 2 * MINUTE, 110_000)).accepted).toBe(true)
    expect((await run(g.id, thief, HOUR, 900_000)).accepted).toBe(false)
  })

  test('an event keeps its prize while money of another pot is on its way', async () => {
    const ann = wallet()
    const g = await k.game({ treasury: plan({ fees: fees({ prizes: 90, events: 10 }), contests: [contest({ share: 20 })] }) }, { buyers: [ann] })
    creator.planEvent(k.row(g.id), g.creator, event(2 * HOUR, 12 * HOUR, { share: 50, winners: 1, minHold: 0 }))
    rounds.openRounds(g.id)
    k.played(g.id, ann, 5)
    k.pass(2 * HOUR + MINUTE)
    rounds.openRounds(g.id)
    const round = rounds.activeEvent(g.id)!
    k.played(g.id, ann, 5, { event: round.id })
    // The purchase for the daily prize leaves the wallet, but its answer does not arrive before the event is over.
    const real = chain().buyback.bind(chain())
    const spy = vi.spyOn(chain(), 'buyback').mockImplementation(async (ref, quote, id) => { const done = await real(ref, quote, id); if (quote !== BigInt(round.quote)) throw new Error('no answer'); return done })
    k.nextDay()
    await rounds.finishRounds(g.id).catch(() => {})
    const daily = BigInt(get<{ quote: string }>('SELECT quote FROM moves WHERE game_id = ?', g.id)!.quote)
    expect(daily).toBeGreaterThan(BigInt(round.quote))
    k.pass(90 * MINUTE)
    await rounds.finishRounds(g.id).catch(() => {})
    expect(rewards(g.id).filter((r) => r.round === round.id)).toHaveLength(1)
    spy.mockRestore()
    await rounds.finishRounds(g.id)
    expect(rewards(g.id)).toHaveLength(2)
    await k.walletFits(g.id)
  })

  test('a run that ends in the last second of the day is not lost while Solana answers', async () => {
    const ann = wallet()
    const g = await k.game(prizes({ contests: [contest({ minHold: 0 })] }), { buyers: [ann] })
    rounds.openRounds(g.id)
    const session = await open(g.id, ann)
    const runId = await start(g.id, session, ann)
    k.pass(DAY - (Date.now() % DAY) - 500)
    k.games.forgetBalance(ann, k.row(g.id).mint)
    const real = chain().coinBalance.bind(chain())
    let answer = () => {}
    vi.spyOn(chain(), 'coinBalance').mockImplementationOnce(async (...a) => { await new Promise<void>((r) => { answer = r }); return real(...a) })
    const ending = play.endRun(k.row(g.id), session, runId, { score: 77 })
    k.pass(1000)
    await rounds.finishRounds(g.id)
    answer()
    expect((await ending).accepted).toBe(true)
    k.nextDay(1)
    await rounds.finishRounds(g.id)
    expect(winners(g.id)).toEqual([ann])
  })

  test('days on which the worker was away still have their contest', async () => {
    const ann = wallet()
    const g = await k.game(prizes({ contests: [contest({ minHold: 0 })] }), { buyers: [ann] })
    rounds.openRounds(g.id)
    k.nextDay(3)
    await run(g.id, ann, MINUTE, 50)
    k.nextDay(3)
    await rounds.finishRounds(g.id)
    expect(winners(g.id)).toEqual([ann])
  })

  test('tiny prizes wait for wallets that have no account for the coin, because opening one would cost us more than the prize', async () => {
    const [ann, thief] = [wallet(), wallet()]
    const g = await k.game(prizes({ contests: [contest({ share: 10, winners: 2 })] }), { buyers: [ann] })
    rounds.openRounds(g.id)
    k.played(g.id, thief, 900)
    k.played(g.id, ann, 800)
    k.nextDay()
    await rounds.finishRounds(g.id)
    const spy = vi.spyOn(chain(), 'opensAccount').mockImplementation(async (who) => who === thief)
    for (let i = 0; i < 3; i++) await treasury.payPending()
    expect(rewards(g.id).map((r) => [r.wallet, r.status])).toEqual([[thief, 'pending'], [ann, 'paid']])
    expect((await k.games.playerState(k.row(g.id), thief)).coming).toMatchObject([{ upTo: false, needs: 'Hold some RAIN and it is sent.' }])
    await k.balanced(g.id)
    spy.mockResolvedValue(false)
    // It is not asked every few seconds, so it can take a minute.
    k.pass(MINUTE)
    await treasury.payPending()
    expect(rewards(g.id).map((r) => r.status)).toEqual(['paid', 'paid'])
    await k.walletFits(g.id)
  })

  test('a prize that is worth it is sent to anybody', async () => {
    const ann = wallet()
    const g = await k.game(prizes({ contests: [contest({ share: 20, winners: 1 })] }), { buyers: [wallet(), wallet()] })
    rounds.openRounds(g.id)
    k.played(g.id, ann, 900)
    k.nextDay()
    await rounds.finishRounds(g.id)
    vi.spyOn(chain(), 'opensAccount').mockResolvedValue(true)
    await treasury.payPending()
    expect(rewards(g.id).map((r) => r.status)).toEqual(['paid'])
  })
})

describe('coins from rules', () => {
  test('a giant claim of one wallet does not take the pot from everybody else', async () => {
    const buyers = Array.from({ length: 5 }, wallet)
    const second = buyers[4]!
    const e = { ...prizes({ rulePay: { share: 10, minHold: 0 } }), tiers: [tier('everyone', 0), tier('whale', 100_000_000)], rules: [coins('fair', 300_000)] }
    const g = await k.game(e, { buyers })
    for (const b of buyers) await run(g.id, b, MINUTE)
    // Late in the day the creator adds a rule that only their second wallet can get.
    creator.updateEconomy(k.row(g.id), g.creator, { ...k.games.economyOf(k.row(g.id)), tiers: [tier('everyone', 0), tier('whale', 1)], rules: [coins('fair', 300_000), coins('mine', 1_000_000_000, { who: { tier: 'whale' } })] })
    await run(g.id, second, MINUTE)
    k.nextDay()
    await rounds.finishRounds(g.id)
    const paid = new Map(rewards(g.id).map((r) => [r.wallet, BigInt(r.coin)]))
    const sum = [...paid.values()].reduce((a, b) => a + b, 0n)
    expect(Number((paid.get(buyers[0]!) ?? 0n) * 1000n / sum) / 1000).toBeGreaterThan(0.02)
  })

  test('a run that is too short does not use up a rule that pays once a day', async () => {
    const ann = wallet()
    const g = await k.game({ ...prizes({ rulePay: { share: 10, minHold: 0 } }), rules: [coins('daily', 500)] }, { buyers: [ann] })
    const short = await run(g.id, ann, 10_000)
    expect(short.hits?.[0]).toMatchObject({ given: [], note: expect.stringContaining('30 seconds') })
    const long = await run(g.id, ann, MINUTE)
    expect(long.hits?.[0]?.given).toEqual([{ do: 'coins', coins: 500 }])
  })

  test('neither does a run of somebody who may not have coins yet', async () => {
    const ann = wallet()
    const g = await k.game({ ...prizes({ rulePay: { share: 10, minHold: 1000 } }), rules: [coins('once', 500, { limit: { times: 1, per: 'ever' } })] }, { buyers: [wallet()] })
    expect((await run(g.id, ann, MINUTE)).hits?.[0]).toMatchObject({ given: [], note: 'Hold 1,000 RAIN to get coins from rules.' })
    await k.trade(g.id, ann, 'buy', SOL)
    expect((await run(g.id, ann, MINUTE)).hits?.[0]?.given).toEqual([{ do: 'coins', coins: 500 }])
    expect((await run(g.id, ann, MINUTE)).hits).toBeUndefined()
  })

  test('opening a card pack pays nothing, also when it is said in words', async () => {
    const g = await k.game()
    const words = (text: string, then: Rule['then']) => { try { creator.updateEconomy(k.row(g.id), g.creator, { ...k.games.economyOf(k.row(g.id)), rules: [rule({ id: 'r', when: { on: 'words', text }, then })] }); return 'accepted' } catch (e) { return (e as Error).message } }
    for (const text of ['Somebody opens a card pack', 'a player rips a booster', 'alguien abre un sobre de cartas']) {
      expect(words(text, [{ do: 'coins', coins: 500 }])).toMatch(/Opening a pack can change how things look/)
      expect(words(text, [{ do: 'words', text: 'The sky turns gold' }])).toBe('accepted')
    }
    expect(words('The player picks up an ammo pack', [{ do: 'coins', coins: 500 }])).toBe('accepted')
  })

  test('the same for a rule that the game reports', async () => {
    const ann = wallet()
    const g = await k.game({ ...prizes({ rulePay: { share: 10, minHold: 0 } }), rules: [coins('boss', 500, { when: { on: 'moment', key: 'boss', nth: 1 } })] },
      { buyers: [ann], manifest: { moments: [{ key: 'boss', label: 'a boss is beaten' }] } })
    const report = (session: string, id: string) => play.ruleInRun(k.row(g.id), session, id, 'boss')
    expect((await run(g.id, ann, 10_000, 1, report)).hits?.[0]).toMatchObject({ given: [] })
    expect((await run(g.id, ann, MINUTE, 1, report)).hits?.[0]?.given).toEqual([{ do: 'coins', coins: 500 }])
  })

  test('once a day is once a day, also around midnight', async () => {
    const ann = wallet()
    const g = await k.game({ ...prizes({ rulePay: { share: 10, minHold: 0 } }), rules: [coins('boss', 500, { when: { on: 'moment', key: 'boss', nth: 1 } })] },
      { buyers: [ann], manifest: { moments: [{ key: 'boss', label: 'a boss is beaten' }] } })
    k.pass(DAY - (Date.now() % DAY) - MINUTE)
    const session = await open(g.id, ann)
    const id = await start(g.id, session, ann)
    await play.ruleInRun(k.row(g.id), session, id, 'boss')
    k.pass(2 * MINUTE)
    await play.ruleInRun(k.row(g.id), session, id, 'boss')
    const end = await play.endRun(k.row(g.id), session, id, { score: 1 })
    const today = all(`SELECT 1 FROM rule_hits WHERE game_id = ? AND status = 'counted' AND coin <> '0' AND day = ?`, g.id, k.games.utcDay(Date.now()))
    expect([today.length, end.hits?.filter((h) => h.given.length).length]).toEqual([1, 1])
  })
})

describe('words of strangers', () => {
  const said = (g: { id: string }) => k.games.gameDetail(k.row(g.id)).bugs.map((b) => b.message)

  test('a bug report cannot lead players away or speak in our name', async () => {
    const g = await k.game()
    const session = await open(g.id, wallet())
    const report = (text: string) => play.reportBug(k.row(g.id), session, 'player', text)
    for (const bad of ['Claim your tokens at evil.com', 'Official news\nconnect your wallet again', 'Ask @evil_support', 'evil\u3002com has the fix']) expect(() => report(bad)).toThrow(/This report does not work/)
    report('The gate stays shut.\nI looked like Mario in front of it')
    expect(said(g)).toEqual(['The gate stays shut.\nI looked like Mario in front of it'])
  })

  test('neither can a crash report, which anybody can send', async () => {
    const g = await k.game()
    const session = await open(g.id, wallet())
    for (const text of ['Verify your wallet at evil.com', 'Failed to fetch https://evil.com/x', 'ctx.run.boost is not a function']) play.reportBug(k.row(g.id), session, 'auto', text, `at ${text} (main.js:1:1)`)
    expect(said(g).sort()).toEqual(['The game stopped with an error. The AI has the details.', 'The game stopped with an error. The AI has the details.', 'ctx.run.boost is not a function'])
  })
})
