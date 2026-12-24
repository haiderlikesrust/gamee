import { afterEach, describe, expect, test, vi } from 'vitest'
import { contest, fees, HOUR, kit, plan, rule, UNIT, wallet } from './kit'
import { MINUTE, SECOND, type Begin, type End, type Kit, type Matches, type Stage, type Who } from './match-stage'
import { AFTER_WHY, BEFORE_WHY } from '../src/lib/rooms'
import type { Contest, Economy, Rule } from '../src/lib/types'

// The prize of a match as a round of the real money code, on a demo chain. The same cases run with a pretend program
// (match-prize.test.ts) and with the real one of rooms/ (match-prize-real.test.ts).

export const PRIZE = { share: 5, minHold: 10_000 }
export const pot = (more: Partial<Economy['treasury']> = {}): Partial<Economy> => ({ treasury: plan({ fees: fees({ prizes: 100 }), shop: { prizes: 100, events: 0, burn: 0 }, rulePay: { share: 10, minHold: 0 }, matchPrize: PRIZE, ...more }) })
export const coinRule = (id: string, when: Rule['when'], coins: number, more: Partial<Rule> = {}) => rule({ id, when, then: [{ do: 'coins', coins }], limit: { times: 5, per: 'day' }, ...more })

/** What every test about matches needs around a stage. */
export async function matchWorld<S extends Stage>(name: string, makeStage: (k: Kit, M: Matches) => S | Promise<S>, more: Record<string, string> = {}) {
  const k = await kit(name, more), M = await import('../src/lib/server/matches'), stops = await import('../src/lib/server/stops')
  const stage = await makeStage(k, M), { all, get, chain, rounds, treasury } = k
  afterEach(() => { vi.restoreAllMocks(); for (const id of stops.STOPS) stops.go(id); stage.reset() })
  /** The loops of the worker. */
  async function worker(id: string) { await M.watchMatches(); await rounds.finishRounds(id); await treasury.payPending(); await k.balanced(id) }
  return {
    ...k, M, stops, stage, worker, begin: stage.begin,
    round: (id: string) => get<{ status: string; quote: string; coin: string; took_quote: string; took_coin: string; settled_at: number | null }>('SELECT * FROM rounds WHERE id = ?', `m-${id}`),
    rewards: (id: string) => all<{ wallet: string; coin: string; round: string; status: string }>('SELECT * FROM rewards WHERE game_id = ? ORDER BY created_at', id),
    /** What an amount of the pot is worth in coins at the price of now. */
    inCoins: (id: string, m: { quote: bigint; coin: bigint }) => Number(m.coin) / 1e6 + Number(m.quote) / 1e9 / k.row(id).price_quote,
    free: (id: string) => treasury.free(id, 'prizes'),
    held: (w: string, id: string) => chain().coinBalance(w, k.row(id).mint!),
    /** A game with so many people who hold the coin, and some trading, so there is money in the pot. */
    async world(people: number, economy: Partial<Economy> = pot(), trades = 12) {
      const ws = Array.from({ length: people }, wallet), g = await k.game(economy, { buyers: ws.slice(0, Math.min(people, 6)) })
      for (const w of ws.slice(6)) await k.trade(g.id, w, 'buy', 200_000_000n)
      const whale = wallet()
      for (let i = 0; i < trades; i++) await k.trade(g.id, whale, i % 2 ? 'sell' : 'buy', i % 2 ? (await chain().coinBalance(whale, k.row(g.id).mint!)) / 2n : 6_000_000_000n)
      await k.syncGame(g.id); await k.claimGameFees(g.id); await k.syncGame(g.id)
      return { ...g, ws, whale, seats: (...i: number[]) => i.map((x): Who => ({ w: ws[x]!, from: `20.0.0.${x}` })) }
    },
  }
}

export async function prizeCases(name: string, makeStage: (k: Kit, M: Matches) => Stage | Promise<Stage>, more: Record<string, string> = {}) {
  const real = name.endsWith('real'), k = await matchWorld(name, makeStage, more), { all, get, chain, rounds, treasury, L, M, begin, worker, world, round, rewards, free, inCoins, held, stage } = k
  const play = await import('../src/lib/server/play'), B = await import('../src/lib/server/boards')
  const sellAll = async (id: string, w: string) => { await k.trade(id, w, 'sell', await held(w, id)); await k.syncGame(id) }

  describe('the way of a prize', () => {
    test('fixed before the start, set aside, and exactly that number of coins is in the wallet afterwards', async () => {
      const g = await world(8), was = free(g.id), m = await begin(g.id, g.seats(0, 1, 2, 3, 4, 5, 6, 7))
      const w = m.worth(3)
      expect(w).toMatchObject({ counts: 'all', why: null }); expect(w.prize).toBeGreaterThan(0)
      // A full room: at most 5% of the pot, and what was promised is about four fifths of that.
      const share = w.prize / inCoins(g.id, was); expect(share).toBeLessThan(0.05); expect(share).toBeGreaterThan(0.035)
      const r = round(m.id)!; expect(r.status).toBe('running'); expect(was.quote - free(g.id).quote).toBe(BigInt(r.quote)); await k.balanced(g.id)
      const had = await held(g.ws[3]!, g.id)
      await m.end([40, 50, 60, null, 70, 80, 90, 100])
      expect(m.got(3)).toMatchObject({ waits: false, why: 'waits', won: true, place: 1 })
      await worker(g.id)
      expect(await held(g.ws[3]!, g.id)).toBe(had + BigInt(w.prize) * UNIT)
      expect(m.got(3)).toMatchObject({ prize: w.prize, why: null, won: true, lines: [`${w.prize.toLocaleString('en-US')} RAIN are in your wallet.`] }); expect(m.got(0)).toMatchObject({ prize: 0, why: null, won: false, place: 8, lines: [] })
      // What the coins did not cost is free again, and only the rest counts towards the 24 hours.
      expect(BigInt(round(m.id)!.took_quote)).toBeLessThan(BigInt(r.quote)); expect(round(m.id)!.quote).toBe('0')
      await k.walletFits(g.id)
    })
    test('asked eight times at once, before and after, and by the worker as well: one prize', async () => {
      const g = await world(4), m = await begin(g.id, g.seats(0, 1, 2, 3))
      await Promise.all(Array.from({ length: 8 }, () => M.startMatch(k.row(g.id), m.id)))
      await m.end([40, 50, 60, null], { ask: false })
      await Promise.all([...Array.from({ length: 8 }, () => M.overMatch(k.row(g.id), m.id)), M.watchMatches(), M.watchMatches()])
      for (let i = 0; i < 4; i++) await Promise.all([worker(g.id), worker(g.id)])
      expect(rewards(g.id)).toHaveLength(1); expect(all('SELECT * FROM matches WHERE game_id = ?', g.id)).toHaveLength(1)
      await k.walletFits(g.id)
    })
    test('everybody closes his page: the worker finds the result, and the winner is paid', async () => {
      const g = await world(3), m = await begin(g.id, g.seats(0, 1, 2)), { prize } = m.worth(2)
      await m.end([40, 50, null], { ask: false }); await worker(g.id)
      expect(rewards(g.id).map((r) => [r.wallet, Number(BigInt(r.coin) / UNIT), r.status])).toEqual([[g.ws[2], prize, 'paid']])
    })
    test('the fewer others, the smaller the prize, and each hears his own', async () => {
      const g = await world(8, pot(), 30), two = await begin(g.id, g.seats(0, 1)); await two.end([10, null], { length: 11 })
      const eight = await begin(g.id, g.seats(0, 1, 2, 3, 4, 5, 6, 7))
      expect(eight.worth(0).prize / two.worth(0).prize).toBeGreaterThan(6.4); expect(eight.worth(0).prize / two.worth(0).prize).toBeLessThan(7.2)
    })
  })

  describe('the price', () => {
    test('goes up a little: the winner gets what was promised', async () => {
      const g = await world(8), m = await begin(g.id, g.seats(0, 1, 2, 3, 4, 5, 6, 7)), { prize } = m.worth(0), was = k.row(g.id).price_quote
      await m.end([null, 40, 41, 42, 43, 44, 45, 46], { during: async () => { await k.trade(g.id, g.whale, 'buy', 4_000_000_000n); await k.syncGame(g.id) } })
      expect(k.row(g.id).price_quote / was).toBeGreaterThan(1.05); expect(k.row(g.id).price_quote / was).toBeLessThan(1.2)
      await worker(g.id); expect(m.got(0)).toMatchObject({ prize, why: null }); await k.walletFits(g.id)
    })
    test('doubles: never more SOL than was set aside, fewer coins, and he is told so', async () => {
      const g = await world(8), m = await begin(g.id, g.seats(0, 1, 2, 3, 4, 5, 6, 7)), { prize } = m.worth(0), aside = BigInt(round(m.id)!.quote), was = k.row(g.id).price_quote
      await m.end([null, 40, 41, 42, 43, 44, 45, 46], { during: async () => { for (let i = 0; i < 2; i++) await k.trade(g.id, wallet(), 'buy', 40_000_000_000n); await k.syncGame(g.id) } })
      expect(k.row(g.id).price_quote / was).toBeGreaterThan(1.8)
      const before = L.pots(g.id).prizes.quote; await worker(g.id)
      expect(before - L.pots(g.id).prizes.quote).toBeLessThanOrEqual(aside)
      const got = m.got(0); expect(got.why).toBe('dear'); expect(got.prize).toBeGreaterThan(0); expect(got.prize).toBeLessThan(prize)
      // In SOL it is more than the promise was worth.
      expect(got.prize * k.row(g.id).price_quote).toBeGreaterThan(prize * was); await k.walletFits(g.id)
    })
    test('is pushed down before the start and up again: nobody gets more out of it than was set aside', async () => {
      const g = await world(8); await sellAll(g.id, g.whale)
      const m = await begin(g.id, g.seats(0, 1, 2, 3, 4, 5, 6, 7)), aside = BigInt(round(m.id)!.quote), all = L.pots(g.id).prizes.quote
      await m.end([null, 40, 41, 42, 43, 44, 45, 46], { during: async () => { await k.trade(g.id, g.whale, 'buy', 40_000_000_000n); await k.syncGame(g.id) } })
      const before = L.pots(g.id).prizes.quote; await worker(g.id)
      expect(before - L.pots(g.id).prizes.quote).toBeLessThanOrEqual(aside); expect(Number(aside) / Number(all)).toBeLessThanOrEqual(0.05); await k.walletFits(g.id)
    })
    test('falls: he gets the promised number and no more, and the rest of the SOL stays in the pot', async () => {
      const g = await world(8), m = await begin(g.id, g.seats(0, 1, 2, 3, 4, 5, 6, 7)), { prize } = m.worth(0), aside = BigInt(round(m.id)!.quote)
      await m.end([null, 40, 41, 42, 43, 44, 45, 46], { during: () => sellAll(g.id, g.whale) })
      await worker(g.id); expect(m.got(0)).toMatchObject({ prize, why: null }); expect(BigInt(round(m.id)!.took_quote)).toBeLessThan((aside * 80n) / 100n); await k.walletFits(g.id)
    })
  })

  describe('taking it from others', () => {
    test('a loser who sends his coins away in the middle does not take the prize from the winner, but a winner has to hold them at the end', async () => {
      const g = await world(4), m = await begin(g.id, g.seats(0, 1)), { prize } = m.worth(0)
      await m.end([null, 40], { during: () => sellAll(g.id, g.ws[1]!) })
      await worker(g.id); expect(m.got(0).prize).toBe(prize)
      const s = await begin(g.id, g.seats(2, 3)); expect(s.worth(0).prize).toBeGreaterThan(0)
      await s.end([null, 40], { during: () => sellAll(g.id, g.ws[2]!) })
      await worker(g.id); expect(s.got(0)).toMatchObject({ prize: 0, why: 'sold', won: true }); expect(round(s.id)).toMatchObject({ status: 'done', took_quote: '0', settled_at: null })
      await k.walletFits(g.id)
    })
    test('one stack of coins in fresh wallets all day: the connection has used it up', async () => {
      const g = await world(2), pays: number[] = []
      let holder = g.ws[0]!, other = g.ws[1]!
      const stacks = new Set<string>(), really = chain().coinBalance.bind(chain())
      vi.spyOn(chain(), 'coinBalance').mockImplementation(async (w, mint) => (stacks.has(w) ? 50_000n * UNIT : really(w, mint)))
      for (let i = 0; i < 6; i++) {
        const m = await begin(g.id, [{ w: holder, from: '66.0.0.1' }, { w: other, from: '66.0.0.2' }]); pays.push(m.worth(0).prize)
        if (i > 0) expect(m.worth(0).why).toBe('again')
        await m.end([null, 40]); await worker(g.id)
        // Both stacks move on to wallets nobody has seen.
        const [a, b] = [wallet(), wallet()]
        stacks.clear(); stacks.add(a); stacks.add(b)
        holder = a; other = b
      }
      expect(pays[0]).toBeGreaterThan(0); expect(pays.slice(1)).toEqual([0, 0, 0, 0, 0])
    })
    test('players beaten: the same person counts once a day, also in a fresh wallet behind the same connection. A coin rule pays three times', async () => {
      const g = await world(6, { ...pot(), rules: [coinRule('win', { on: 'won', first: 1 }, 100)] })
      for (const loser of [1, 2, 3, 4, 5]) { const m = await begin(g.id, [{ w: g.ws[0]!, from: '66.0.0.1' }, { w: g.ws[loser]!, from: '66.0.0.2' }]); await m.end([null, 40]); await worker(g.id) }
      expect(all<{ points: number }>('SELECT points FROM beats WHERE game_id = ? ', g.id).map((x) => x.points).sort()).toEqual([0, 0, 0, 0, 1])
      expect(all(`SELECT * FROM rule_hits WHERE game_id = ? AND status = 'counted' AND ref LIKE 'won:%'`, g.id)).toHaveLength(3)
    })
    test('a contest and a rule only for one way: a match against each other is not a run alone and not a team', async () => {
      const g = await world(2, { ...pot(), rules: [coinRule('t', { on: 'end' }, 100, { counts: ['team'] }), coinRule('v', { on: 'end' }, 100, { counts: ['versus'] }), coinRule('a', { on: 'end' }, 100, { counts: ['alone'] }), coinRule('all', { on: 'end' }, 100, { counts: ['alone', 'team', 'versus'] })] })
      const m = await begin(g.id, g.seats(0, 1)); await m.end([null, 40]); await worker(g.id)
      expect(all<{ rule_id: string }>(`SELECT DISTINCT rule_id FROM rule_hits WHERE game_id = ? AND status = 'counted' ORDER BY rule_id`, g.id).map((x) => x.rule_id)).toEqual(['all', 'v'])
      expect(m.got(1).lines[0]).toMatch(/^Rules give you up to 200 RAIN, paid when the day ends\.$/)
      const board = (counts?: ('alone' | 'team' | 'versus')[]) => B.ranking(k.row(g.id), { from: 0, to: Date.now() + 1e6, ...(counts ? { counts } : {}) }, 10).length
      expect([board(['versus']), board(['alone', 'versus']), board(['alone']), board(['team'])]).toEqual([2, 2, 0, 0])
    })
    test('somebody is beaten for a prize twice a day and wins two, whoever the others are. The next day it starts again', async () => {
      const g = await world(12, pot(), 30), whys: (string | null)[] = []
      for (const other of [1, 2, 3]) { const m = await begin(g.id, g.seats(0, other)); whys.push(m.worth(0).why); await m.end([null, 40]); await worker(g.id) }
      expect(whys).toEqual([null, null, 'twice'])
      // 4 has been beaten by 5 and by 6. Over him alone nobody wins a prize any more, but the points count.
      for (const by of [5, 6]) { const m = await begin(g.id, g.seats(by, 4)); await m.end([null, 40]); await worker(g.id) }
      const m = await begin(g.id, g.seats(7, 4)); expect(m.worth(0)).toEqual({ counts: 'all', prize: 0, why: 'again' }); await m.end([null, 40])
      expect(get<{ points: number }>('SELECT points FROM beats WHERE winner = ? AND loser = ?', g.ws[7]!, g.ws[4]!)!.points).toBe(1)
      k.nextDay(1); await k.syncGame(g.id)
      const fresh = await begin(g.id, [{ w: g.ws[0]!, from: '9.9.9.1' }, { w: g.ws[4]!, from: '9.9.9.2' }]); expect(fresh.worth(0).why).toBeNull()
    })
    test('friends by link never win anything over each other, and nobody sits down in an open match with a run for a link', async () => {
      const g = await world(3), f = await begin(g.id, g.seats(0, 1), { met: 'link' }); expect(f.worth(0)).toMatchObject({ counts: 'none', prize: 0, why: 'link' })
      await f.end([null, 40]); await worker(g.id); expect(f.got(0)).toMatchObject({ prize: 0, why: 'link', won: false })
      // The program says open, but the ticket of one was for a link. For the site he was not there. The real program keeps them apart by itself.
      if (real) return
      const m = await begin(g.id, [g.seats(0)[0]!, { ...g.seats(1)[0]!, link: true }]); expect(m.worth(0)).toMatchObject({ prize: 0, why: 'nobody' })
      await m.end([null, 40]); await worker(g.id); expect(rewards(g.id)).toHaveLength(0); expect(all('SELECT * FROM beats WHERE game_id = ?', g.id)).toHaveLength(0)
    })
    test('a friend without a wallet is not sent to sign in where that brings nothing. In a race points count, so there it is right', async () => {
      const g = await world(3)
      for (const [as, why] of [['last', 'link'], ['race', 'guest']] as const) {
        const f = await begin(g.id, [{ w: null }, ...g.seats(0)], { met: 'link', as }); expect(f.worth(0)).toMatchObject({ counts: 'none', prize: 0, why })
        await f.end([null, 40]); await worker(g.id); expect(f.got(0)).toMatchObject({ prize: 0, why })
      }
    })
    test('a guest who never falls takes nobody\'s prize, and a broken report or another game brings nothing', async () => {
      const g = await world(3), other = await world(2), m = await begin(g.id, [{ w: null }, ...g.seats(0, 1)])
      expect(m.worth(0)).toMatchObject({ counts: 'none', why: 'guest' }); const { prize } = m.worth(1)
      await expect(M.overMatch(k.row(other.id), m.id)).resolves.toBe(false)
      await m.end([null, 60, 40]); await worker(g.id); expect(m.got(1)).toMatchObject({ prize, won: true, place: 1 }); expect(m.got(0)).toMatchObject({ prize: 0, why: 'guest' })
      if (real) return
      // Runs that this site has never opened.
      const x = await begin(g.id, g.seats(0, 1)); x.runs[1] = { sessionId: 'x', runId: 'y'.repeat(21) }; await x.end([null, 40]); await worker(g.id)
      expect(x.got(0).prize).toBe(0); expect(rewards(g.id)).toHaveLength(1)
    })
    test('one run in two matches counts in the first', async () => {
      // The real program takes a ticket once.
      if (real) return
      const g = await world(3), m = await begin(g.id, g.seats(0, 1)), again = await begin(g.id, g.seats(2), { runs: [m.runs[0]!.runId] })
      expect(get<{ n: number }>('SELECT COUNT(*) n FROM seats WHERE match_id = ?', again.id)!.n).toBe(0)
      again.runs[0] = m.runs[0]!; await again.end([null], { length: 40 }); await m.end([null, 40]); await worker(g.id); expect(rewards(g.id)).toHaveLength(1)
    })
    test('a match nobody had told us about counts, but it has no prize, or somebody could wait for the end first', async () => {
      const g = await world(2), m = await begin(g.id, g.seats(0, 1), { quiet: true }); k.pass(6 * SECOND); await M.startMatch(k.row(g.id), m.id)
      expect(m.worth(0)).toEqual({ counts: 'all', prize: 0, why: 'late' }); await m.end([null, 40]); await worker(g.id)
      expect(rewards(g.id)).toHaveLength(0); expect(m.got(0)).toMatchObject({ won: true, why: 'late' })
      const q = await begin(g.id, g.seats(0, 1), { quiet: true }); await q.end([null, 40]); await worker(g.id); expect(q.got(0)).toMatchObject({ won: true, prize: 0, why: 'late' })
      // Whoever came in while it was running hears that, and not that a check was slow. Only the pretend program can be told when somebody came.
      const r = await begin(g.id, g.seats(0, 1), { as: 'race', quiet: true }), says = [2, 1, 0, 0, 0, 0, 0, 0]; await r.end([60, 50], { why: 'done', seats: [{ says }, { says, in: 10_000 }] }); await worker(g.id); expect(r.got(1)).toMatchObject({ won: true, prize: 0, why: 'program' in stage ? 'midway' : 'late' })
    })
    test('the creator, his second wallet: the first can win nothing, the second is a player like others', async () => {
      const g = await world(2); await k.trade(g.id, g.creator, 'buy', 1_000_000_000n)
      const m = await begin(g.id, [{ w: g.creator, from: '7.7.7.7' }, ...g.seats(0)]); expect(m.worth(0)).toMatchObject({ why: 'own', prize: 0 }); expect(m.worth(1)).toMatchObject({ why: 'nobody', prize: 0 })
    })
  })

  describe('when something breaks', () => {
    test('the program is killed in the middle: the money is free at once, and nobody has used up a prize', async () => {
      const g = await world(3), was = free(g.id), m = await begin(g.id, g.seats(0, 1, 2)); expect(free(g.id).quote).toBeLessThan(was.quote)
      stage.kill(); k.pass(MINUTE); await worker(g.id)
      expect(free(g.id)).toEqual(was); expect(all('SELECT * FROM prize_seats WHERE game_id = ?', g.id)).toHaveLength(0); expect(m.got(0)).toMatchObject({ waits: false, why: 'broke', prize: 0 })
      // It comes back later with a result: too late, nothing happens.
      if (!real) { await m.end([null, 40, 41]); await worker(g.id) }
      expect(rewards(g.id)).toHaveLength(0)
    })
    test('the program does not answer for half an hour: nothing is freed, nothing is lost', async () => {
      const g = await world(2), m = await begin(g.id, g.seats(0, 1)), { prize } = m.worth(0)
      await m.end([null, 40], { ask: false }); stage.down(true); for (let i = 0; i < 10; i++) { k.pass(3 * MINUTE); await worker(g.id) }
      expect(round(m.id)!.status).toBe('running'); expect(m.got(0).why).toBe('waits'); stage.down(false); await worker(g.id); expect(m.got(0).prize).toBe(prize)
    })
    test('the program never answers again: after two hours the money is free', async () => {
      const g = await world(2), was = free(g.id); await begin(g.id, g.seats(0, 1)); stage.down(true); k.pass(2 * HOUR + MINUTE); await worker(g.id); expect(free(g.id)).toEqual(was)
    })
    test('Solana does not answer: before the start no prize and a reason, afterwards it waits and pays', async () => {
      const g = await world(3), really = chain().coinBalance.bind(chain()), off = () => vi.spyOn(chain(), 'coinBalance').mockImplementation(async (w, mint) => { if (g.ws.includes(w)) throw new Error('timeout'); return really(w, mint) })
      let spy: ReturnType<typeof off> | undefined; const m = await begin(g.id, g.seats(0, 1), { then: () => { spy = off() } }); expect(m.worth(0)).toMatchObject({ prize: 0, why: 'late' }); spy!.mockRestore()
      await m.end([null, 40]); await worker(g.id); expect(m.got(0)).toMatchObject({ won: true, why: 'late' })
      const s = await begin(g.id, g.seats(0, 2)), { prize } = s.worth(0), again = off(), said = vi.spyOn(console, 'error').mockImplementation(() => {})
      await s.end([null, 40], { ask: false }); await worker(g.id); expect(s.got(0).why).toBe('waits'); again.mockRestore(); said.mockRestore(); k.pass(10 * SECOND); await worker(g.id); expect(s.got(0).prize).toBe(prize)
    })
    test('the worker stops between any two steps of a payment: one prize, and the books fit', async () => {
      const g = await world(4, pot(), 30)
      for (const [i, step] of (['quote', 'buyback', 'payReward', 'coinBalance'] as const).entries()) {
        const m = await begin(g.id, g.seats(i, (i + 1) % 4)), { prize } = m.worth(0); expect(prize, step).toBeGreaterThan(0); await m.end([null, 40])
        const c = chain() as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>
        expect(typeof c[step], step).toBe('function')
        const spy = vi.spyOn(c, step).mockRejectedValue(new Error('stopped')), said = vi.spyOn(console, 'error').mockImplementation(() => {}); await worker(g.id).catch(() => {}); spy.mockRestore(); said.mockRestore()
        k.pass(MINUTE); for (let x = 0; x < 3; x++) { await worker(g.id).catch(() => {}); k.pass(MINUTE) }
        expect(rewards(g.id).filter((r) => r.round === `m-${m.id}`).map((r) => [Number(BigInt(r.coin) / UNIT), r.status]), step).toEqual([[prize, 'paid']])
      }
      await k.walletFits(g.id)
    })
    test('the pot is empty, or too much was taken today, or matches rest: there is a sentence for it', async () => {
      const g = await k.game(pot(), { buyers: [] }), [a, b] = [wallet(), wallet()]
      for (const w of [a, b]) await k.trade(g.id, w, 'buy', 30_000_000n)
      const m = await begin(g.id, [{ w: a }, { w: b }]); expect(m.worth(0)).toEqual({ counts: 'all', prize: 0, why: 'empty' })
      const { winNow } = await import('../src/lib/server/earn')
      // Large enough for a full room and not for two: the page says so before, and the match says so in it.
      for (let i = 0; i < 40; i++) {
        const now = winNow(k.row(g.id), { most: 8, side: 1 }), next = await begin(g.id, [{ w: a }, { w: b }]); await next.end([20, null])
        if (!now) { expect(next.worth(0).why).toBe('empty'); await k.trade(g.id, wallet(), 'buy', 500_000_000n); await k.claimGameFees(g.id); k.pass(10 * MINUTE); continue }
        expect(now).toMatchObject({ least: 0, from: expect.any(Number) }); expect(now.from).toBeGreaterThan(2); expect(now.from).toBeLessThanOrEqual(8)
        expect(next.worth(0)).toEqual({ counts: 'all', prize: 0, why: 'few' }); break
      }
      k.stops.stop('matches', 'a test'); const off = await begin(g.id, [{ w: a }, { w: b }]); expect(off.worth(0)).toEqual({ counts: 'none', prize: 0, why: 'rests' })
    })
  })

  describe('the limits of a day', () => {
    test('a hundred matches, twenty at the same moment, a short contest, a daily one and rules: 20% and 50% hold, and what was promised is paid', async () => {
      const short = contest({ id: 'ten', name: 'Ten minutes', every: 'minute', step: 10, share: 5, winners: 3 } as Partial<Contest>), day = contest({ share: 20, winners: 3 })
      const g = await world(40, { ...pot({ contests: [short, day], rulePay: { share: 10, minHold: 0 } }), rules: [coinRule('end', { on: 'end' }, 3000)] }, 40)
      rounds.openRounds(g.id)
      const start = L.pots(g.id).prizes, promised = new Map<string, number>()
      let paidOut = 0, most = 0, running = 0
      for (let wave = 0; wave < 5; wave++) {
        const ms = []
        for (let i = 0; i < 20; i++) ms.push(await begin(g.id, g.seats((i * 2 + wave) % 40, (i * 2 + 1 + wave * 7) % 40).filter((x, j, a) => j === 0 || x.w !== a[0]!.w)))
        running = Math.max(running, all(`SELECT 1 FROM rounds WHERE game_id = ? AND kind = 'match' AND status = 'running'`, g.id).length)
        const t = rounds.taken(g.id, Date.now()).short, f = treasury.free(g.id, 'prizes'); most = Math.max(most, Number(t.quote) / Number(t.quote + f.quote))
        for (const m of ms) { if (m.runs.length < 2) continue; const p = m.worth(0).prize; await m.end([null, 40]); if (p) { promised.set(m.id, p); paidOut++ } }
        k.pass(3 * MINUTE); await worker(g.id)
      }
      expect(paidOut).toBeGreaterThan(20); expect(running).toBeGreaterThan(8); expect(most).toBeLessThanOrEqual(0.2001)
      for (const [id, p] of promised) { const r = rewards(g.id).find((x) => x.round === `m-${id}`); expect(r && Number(BigInt(r.coin) / UNIT)).toBe(p) }
      k.nextDay(); await worker(g.id); await worker(g.id)
      const spent = all<{ q: string }>(`SELECT took_quote q FROM rounds WHERE game_id = ? AND kind <> 'event'`, g.id).reduce((a, r) => a + BigInt(r.q), 0n)
      expect(Number(spent) / Number(start.quote)).toBeLessThanOrEqual(0.5)
      await k.walletFits(g.id)
    }, 60_000)
    test('matches that are started and left: with two wallets there is only ever one that holds money', async () => {
      const g = await world(3), was = free(g.id), lows: number[] = []
      for (let i = 0; i < 20; i++) {
        const m = await begin(g.id, g.seats(0, 1)); lows.push(Number(free(g.id).quote) / Number(was.quote))
        // Both are gone. The program ends it after ten seconds and says so.
        await m.end([10, 10], { length: 11, seats: [{ out: 10_000 }, { out: 10_000 }], ask: false }); await worker(g.id)
      }
      expect(Math.min(...lows)).toBeGreaterThan(0.99); expect(free(g.id)).toEqual(was); expect(rewards(g.id)).toHaveLength(0)
      expect((await begin(g.id, g.seats(0, 1))).worth(0).prize).toBeGreaterThan(0)
    })
    test('the pages: a match is no contest in any list', async () => {
      const g = await world(2, pot({ contests: [contest()] })); rounds.openRounds(g.id)
      const m = await begin(g.id, g.seats(0, 1)); await m.end([null, 40]); await worker(g.id)
      expect(k.games.gameDetail(k.row(g.id)).contests).toHaveLength(1)
      expect(k.games.gameCard(k.row(g.id)).prize?.name ?? 'Best of the day').toBe('Best of the day')
    })
  })

  describe('honest people', () => {
    test('whoever is beaten goes on at once and loses nothing he had: points, moments and coins of the first match', async () => {
      const g = await world(3, { ...pot(), rules: [coinRule('boss', { on: 'end' }, 500)] }), a = await begin(g.id, g.seats(0, 1, 2)), { prize } = a.worth(2)
      // He is out after 40 seconds and begins a run alone ten seconds later. The first match goes on.
      let s = '', solo = ''
      await a.end([40, 90, null], { length: 100, during: async () => { s = (await play.startSession(k.row(g.id), g.ws[0]!, '20.0.0.0')).sessionId; solo = (await play.startRun(k.row(g.id), s, g.ws[0]!)).runId } }); await worker(g.id)
      const of = get<{ accepted: number; ms: number }>('SELECT r.accepted, x.ms FROM runs r JOIN seats x ON x.run_id = r.id WHERE r.id = ?', a.runs[0]!.runId)!
      expect(of.accepted).toBe(1); expect(Math.abs(of.ms - 40_000)).toBeLessThan(300)
      expect(all(`SELECT * FROM rule_hits WHERE ref = ? AND status = 'counted'`, a.runs[0]!.runId)).toHaveLength(1); expect(a.got(2).prize).toBe(prize)
      // And the run alone still goes on.
      expect((await play.endRun(k.row(g.id), s, solo, { score: 5 })).accepted).toBe(true)
    })
    test('whoever leaves in the middle for something else was not there from then on', async () => {
      const g = await world(3), a = await begin(g.id, g.seats(0, 1), { as: 'race' })
      await a.end([80, 80], { why: 'done', seats: [{ says: [1, 2, 0, 0, 0, 0, 0, 0], done: null }, { says: [2, 1, 0, 0, 0, 0, 0, 0] }], during: async () => { const s = await play.startSession(k.row(g.id), g.ws[0]!, '20.0.0.0'); await play.startRun(k.row(g.id), s.sessionId, g.ws[0]!) } })
      await worker(g.id); expect(a.got(0)).toMatchObject({ won: false, why: 'other' }); expect(a.got(1).won).toBe(true)
    })
    test('two in the same moment share, and the two parts are the promise', async () => {
      const g = await world(3), m = await begin(g.id, g.seats(0, 1, 2)), { prize } = m.worth(0); await m.end([60, 60.5, 40]); await worker(g.id)
      expect(m.got(0)).toMatchObject({ won: true, why: 'tie' }); expect(m.got(0).prize + m.got(1).prize).toBeGreaterThanOrEqual(prize - 2); expect(m.got(2).prize).toBe(0)
    })
    test('two share the first place and one of them is refused: the other one still gets his half', async () => {
      const g = await world(3), m = await begin(g.id, g.seats(0, 1, 2)), { prize } = m.worth(0); await m.end([60, 60.5, 40], { seats: [{ score: 900_000_000 }] }); await worker(g.id)
      expect(m.got(0)).toMatchObject({ prize: 0, why: 'high' }); expect(m.got(1).prize).toBeGreaterThanOrEqual(Math.floor(prize / 2) - 1); await k.walletFits(g.id)
    })
    test('every end has at most one reason, and it is a sentence', async () => {
      const g = await world(3), seen = new Set<string>()
      const cases: [Begin, (number | null)[], End][] = [
        [{}, [null, 20], {}], [{}, [null, 70], { seats: [{ away: 60_000 }] }], [{}, [null, 40], { why: 'restart' }], [{}, [null, 4], { length: 31 }], [{}, [null, 45], {}],
        [{ as: 'race' }, [50, 50], { why: 'done', seats: [{ says: [1, 2, 0, 0, 0, 0, 0, 0] }, { says: [2, 1, 0, 0, 0, 0, 0, 0] }] }],
        [{ as: 'race' }, [50, null], { why: 'gone', length: 80, seats: [{ says: [1, 0, 0, 0, 0, 0, 0, 0] }, { out: 40_000 }] }],
        [{}, [null, 40], { seats: [{ score: 900_000_000 }] }], [{ way: 'team' }, [null, null], { length: 60, why: 'host', seats: [{ out: 30_000 }] }],
      ]
      for (const [o, dones, e] of cases) { const m = await begin(g.id, g.seats(0, 1), o); await m.end(dones, e); await worker(g.id); for (const i of [0, 1]) { const { why } = m.got(i); if (why) { expect({ ...BEFORE_WHY, ...AFTER_WHY }[why]).toMatch(/^[A-Z].*\.$/); seen.add(why) } } }
      // "again": after the first prize of these two.
      expect([...seen].sort()).toEqual(['again', 'away', 'brief', 'broke', 'differ', 'gone', 'high', 'short'].sort())
    })
  })
}
