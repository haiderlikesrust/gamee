import { afterEach, describe, expect, test, vi } from 'vitest'
import { blankEconomy } from '../src/lib/rules'
import { contest, DAY, event, fees, HOUR, kit, plan, rule, SOL, wallet } from './kit'

// Coins can be won from the first version on that the AI has built, and not before.

const k = await kit('prizes-open')
const { openPrizes, stuckBuilds } = await import('../src/lib/server/prizes-open')
const { wentLive } = await import('../src/lib/server/ai/tryouts')
const { claimSide } = await import('../src/lib/server/chain/sync')
const creator = await import('../src/lib/server/creator')
const { noticed } = await import('../src/lib/server/rulebook')
const { standingOf } = await import('../src/lib/server/players')
const { preparePurchase } = await import('../src/lib/server/shop')
const { prizesOpen } = await import('../src/lib/server/lookup')
const S = await import('../src/lib/server/stops')
afterEach(() => {
  S.go('building')
  k.db().exec('PRAGMA foreign_keys = OFF')
  for (const t of ['jobs', 'rounds', 'events', 'games', 'rewards', 'rule_hits', 'purchases', 'ledger', 'pots', 'fees_in', 'runs', 'sessions', 'versions', 'moves', 'traded', 'traded_until', 'candles', 'prices']) k.run(`DELETE FROM ${t}`)
  k.db().exec('PRAGMA foreign_keys = ON')
})

let n = 0
/** A row and nothing more: no coin is needed for this. */
function game(more: { config?: string; origin?: string; version?: number } = {}) {
  const id = `p${++n}`, economy = { ...blankEconomy(), treasury: plan({ fees: fees({ prizes: 100 }), contests: [contest()] }) }
  k.run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, economy, creator, treasury, mint, pool, config, origin, version_n, target_usd, created_at, launched_at)
         VALUES(?,?,'live','','racer','claude',?,'X','','',?,'c','t',?,'p',?,?,?,1,?,?)`, id, id, `Game ${n}`, JSON.stringify(economy), wallet(), more.config ?? null, more.origin ?? 'launched', more.version ?? null, Date.now(), Date.now())
  return id
}
const job = (id: string, name: string, status: string, at: number, milestone = 'playable') =>
  k.run(`INSERT INTO jobs(id, game_id, kind, milestone, status, budget_usd, created_at, finished_at) VALUES(?,?,'milestone',?,?,1,?,?)`, `${id}-${name}`, id, milestone, status, at, at)

test('they open once, and the first round starts at that moment', () => {
  const id = game(), at = Date.now()
  expect(prizesOpen(k.row(id))).toBe(false)
  expect(openPrizes(id, at)).toBe(true)
  expect(openPrizes(id, at + HOUR)).toBe(false)
  expect(k.row(id).prizes_at).toBe(at)
  expect(prizesOpen(k.row(id))).toBe(true)
  expect(k.all('SELECT status FROM rounds WHERE game_id = ?', id)).toEqual([{ status: 'running' }])
  expect(k.all(`SELECT 1 FROM events WHERE game_id = ? AND type = 'prizes'`, id)).toHaveLength(1)
})

test('the owner sees games whose first version does not get done, and why', () => {
  const [late, failed, fresh, open] = [game(), game(), game(), game()]
  // From before pump.fun, and a coin that was entered by hand and has no game yet.
  game({ config: 'x' }); game({ origin: 'registered' })
  openPrizes(open, Date.now())
  for (const i of [1, 2, 3]) job(failed, `${i}`, 'failed', Date.now())
  const now = Date.now() + 7 * HOUR
  k.run('UPDATE games SET launched_at = ? WHERE id = ?', now - HOUR, fresh)
  const seen = () => stuckBuilds(now).map((s) => [s.id, s.why])
  expect(seen()).toEqual([[late, 'waiting'], [failed, 'failed']])
  S.stop('building', 'a test')
  expect(seen()).toEqual([[late, 'stopped'], [failed, 'failed']])
})

describe('a game from its launch to its first prizes', () => {
  const hat = { id: 'hat', name: 'Hat', description: '', price: 500, kind: 'consumable' as const, effect: { key: 'lives', value: 1 } }
  const pays = rule({ id: 'end', when: { on: 'end' }, then: [{ do: 'coins', coins: 40_000 }], limit: { times: 5, per: 'day' } })
  const economy = { items: [hat], rules: [pays], treasury: plan({ fees: fees({ prizes: 60, burn: 40 }), shop: { prizes: 100, events: 0, burn: 0 }, contests: [contest({ share: 20 })], rulePay: { share: 20, minHold: 0 } }) }
  const money = (id: string) => ({ paid: k.all(`SELECT 1 FROM rewards WHERE game_id = ?`, id).length, spent: k.all(`SELECT 1 FROM ledger WHERE game_id = ? AND kind IN ('buyback','burn','reward')`, id).length, rounds: k.all('SELECT 1 FROM rounds WHERE game_id = ?', id).length })
  const work = async (id: string) => { await k.syncGame(id); await k.claimGameFees(id, { force: true }); k.rounds.openRounds(id); await k.rounds.finishRounds(id); await k.treasury.workPots(id); await k.treasury.payPending() }
  const buy = async (id: string, who: string) => { const { signable } = await preparePurchase(k.row(id), who, 'hat'); await k.launch.settleIntent(signable.intent, `demo:${signable.intent}`, who) }
  const ends = async (id: string, who: string, run: string) => noticed(k.row(id), who, await standingOf(k.row(id), who), { on: 'end', run, lasted: 60_000 })

  test('before it nothing is promised and nothing leaves, and what players paid for items waits for them', async () => {
    const ann = wallet(), g = await k.game(economy, { buyers: [ann], open: false })
    k.run('UPDATE games SET launch_events = ? WHERE id = ?', JSON.stringify([{ ...(({ startsAt: _, endsAt: __, ...rest }) => rest)(event(0, HOUR)), after: 60, lasts: 120 }]), g.id)
    const ref = () => k.row(g.id)
    for (let day = 0; day < 3; day++) { k.played(g.id, ann, 900); await ends(g.id, ann, `r${day}`); if (!day) await buy(g.id, ann); k.nextDay(3); await work(g.id) }
    expect(money(g.id)).toEqual({ paid: 0, spent: 0, rounds: 0 })
    expect(k.L.treasury(g.id)).toMatchObject({ quote: 0n, coin: 500n * 1_000_000n })
    const seen = k.games.gameDetail(ref())
    expect([seen.prizes.open, seen.contests, seen.rulePot, k.games.gameCard(ref()).prize]).toEqual([false, [], null, null])
    expect(() => creator.planEvent(ref(), g.creator, event(HOUR, HOUR))).toThrow(/first version/)
    await k.walletFits(g.id)

    // A run that began before the moment brings nothing, and one that began after it does.
    openPrizes(g.id, Date.now())
    k.played(g.id, ann, 5000, { at: Date.now() + 1000 })
    k.pass(HOUR)
    // The event that was planned with the launch begins one hour after this moment, and not after the launch.
    const planned = k.get<{ s: number; e: number }>(`SELECT starts_at s, ends_at e FROM rounds WHERE game_id = ? AND kind = 'event'`, g.id)!
    expect([planned.s - ref().prizes_at!, planned.e - planned.s]).toEqual([HOUR, 2 * HOUR])
    k.played(g.id, ann, 700)
    await k.trade(g.id, wallet(), 'buy', 9n * SOL)
    await k.earn(g.id, 200_000_000n)
    k.nextDay(1)
    await work(g.id); await work(g.id)
    const won = k.all<{ wallet: string; coin: string }>(`SELECT wallet, coin FROM rewards WHERE game_id = ? AND status = 'paid'`, g.id)
    expect(won.map((w) => w.wallet)).toContain(ann)
    // The coins from the shop are in it.
    expect(money(g.id).spent).toBeGreaterThan(0)
    await k.walletFits(g.id)
  })

  test('it happens with the first version that goes live as "playable", once, whatever comes later', async () => {
    const g = await k.game(economy, { open: false }), at = () => k.row(g.id).prizes_at
    const live = (name: string, milestone: string, n: number) => {
      k.publish(g.id)
      k.run(`INSERT INTO jobs(id, game_id, kind, milestone, status, budget_usd, created_at) VALUES(?,?,'milestone',?,'running',1,?)`, name, g.id, milestone, Date.now())
      const job = k.get<Parameters<typeof wentLive>[0]>('SELECT * FROM jobs WHERE id = ?', name)!
      k.tx(() => wentLive(job, n, { notes: '', brief: [], redo: null, from: n - 1, src: k.DATA }))
      k.run(`UPDATE jobs SET status = 'passed' WHERE id = ?`, name)
    }
    expect(at()).toBeNull()
    live('j1', 'content', 2)
    expect(at()).toBeNull()
    // The transaction that publishes it fails at its end, so it was not published and nothing opened.
    expect(() => k.tx(() => { live('j2', 'playable', 3); throw new Error('disk full') })).toThrow('disk full')
    expect([at(), money(g.id).rounds]).toEqual([null, 0])
    live('j3', 'playable', 3)
    const first = at()!
    expect(first).toBe(Date.now())
    // It is taken down, or built again: coins can still be won, and the time stays.
    k.run(`UPDATE versions SET status = 'rolled_back' WHERE game_id = ? AND n = 3`, g.id)
    k.run('UPDATE games SET version_n = 2 WHERE id = ?', g.id)
    k.pass(DAY)
    expect([at(), prizesOpen(k.row(g.id)), claimSide(g.id)]).toEqual([first, true, 'split'])
    k.run('UPDATE games SET version_n = 3 WHERE id = ?', g.id)
    live('j4', 'playable', 4)
    expect([at(), prizesOpen(k.row(g.id))]).toEqual([first, true])
    expect(k.all(`SELECT 1 FROM events WHERE game_id = ? AND type = 'prizes'`, g.id)).toHaveLength(1)
  })

  test('two workers at the same moment open it once', async () => {
    const id = game(), said = await Promise.all([1, 2, 3].map(async () => openPrizes(id, Date.now())))
    expect(said.filter(Boolean)).toHaveLength(1)
    expect(k.all('SELECT 1 FROM rounds WHERE game_id = ?', id)).toHaveLength(1)
  })
  vi.setConfig({ testTimeout: 30_000 })
})

describe('a database from before', () => {
  test('prizes of a game are open since its first version was done, and stay shut where there is none', () => {
    const [done, busy] = [game(), game()], then = Date.now() - 3 * DAY
    job(done, 'a', 'failed', then - DAY); job(done, 'b', 'passed', then); job(done, 'c', 'passed', then + DAY); job(done, 'd', 'passed', then - 2 * DAY, 'content')
    job(busy, 'a', 'failed', then)
    const d = k.db()
    d.exec('PRAGMA foreign_keys = OFF')
    for (const c of ['prizes_at', 'fee_bps', 'creator_bps', 'fee_road', 'origin']) d.exec(`ALTER TABLE games DROP COLUMN ${c}`)
    d.exec('DROP TABLE fees_in; DROP TABLE platform_coin')
    d.close()
    delete (globalThis as { __plootDb?: unknown }).__plootDb
    expect(k.row(done)).toMatchObject({ prizes_at: then, fee_bps: 0, creator_bps: 0, fee_road: 'own', origin: 'launched' })
    expect(k.row(busy).prizes_at).toBeNull()
    expect(k.all('SELECT * FROM fees_in')).toEqual([])
    expect(k.all('SELECT * FROM platform_coin')).toEqual([])
  })
})
