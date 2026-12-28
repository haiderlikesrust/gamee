import { readFileSync, rmSync } from 'node:fs'
import path from 'node:path'
import { createElement as h, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { GameCard as Card } from '../src/components/game-card'
import { cardEarning } from '../src/components/game/earn'
import { FeeParts } from '../src/components/stats/fee'
import { earningOf } from '../src/lib/explore'
import type { GameCard } from '../src/lib/types'
import { contest, DAY, fees, HOUR, kit, plan, rule, SOL, wallet } from './kit'

// Earning, the safety of the money, and addresses with explore and stats were made side by side. Here is what only shows
// when they are together: every page names a coin by its address, and the public numbers stay right when the owner has
// used a key, when payouts are stopped, and after the records were lost.

vi.mock('../src/components/wallet', () => ({ useWallet: () => ({ session: null, connecting: false }) }))

const k = await kit('joined')
const { demoSend } = await import('../src/lib/server/chain/demo')
const { compareBooks, comparePass, booksView } = await import('../src/lib/server/reconcile')
const { earnedBy } = await import('../src/lib/server/earn')
const { finder } = await import('../src/lib/server/chain/find')
const R = await import('../src/lib/server/recover')
const S = await import('../src/lib/server/stats')
const E = await import('../src/lib/server/explore')
const stops = await import('../src/lib/server/stops')
const { solPriceUsd } = await import('../src/lib/server/lookup')

const markup = (e: ReactElement) => renderToStaticMarkup(e)
const fresh = async () => { S.forgetStats(); k.run(`DELETE FROM kv WHERE key LIKE 'stats%'`); return (await S.prepareStats()).spans }
const holds = async (id: string) => ({ quote: await k.chain().quoteBalance(k.row(id).treasury), coin: await k.chain().coinBalance(k.row(id).treasury, k.row(id).mint!) })
/** What all treasuries hold on the chain, in lamports. */
const onChain = async () => { let sum = 0n; for (const g of k.all<{ id: string }>(`SELECT id FROM games WHERE status = 'live'`)) sum += (await holds(g.id)).quote; return String(sum) }
const work = async (id: string) => { await k.rounds.finishRounds(id); await k.treasury.payPending(); await k.treasury.payPending() }
afterEach(() => { stops.go('payouts') })

const paying = { treasury: plan({ fees: fees({ prizes: 100 }), contests: [contest({ share: 20, winners: 2 })], rulePay: { share: 20, minHold: 0 } }), rules: [rule({ id: 'end', when: { on: 'end' }, then: [{ do: 'coins', coins: 500 }] })] }
const [ann, bob] = [wallet(), wallet()]
const g = await k.game(paying, { buyers: [ann, bob] })

describe('a coin is named by its address', () => {
  test('in what a wallet has earned, and on the page about safety', async () => {
    const { mint, slug } = k.row(g.id)
    k.rounds.openRounds(g.id)
    k.played(g.id, ann, 900)
    k.played(g.id, bob, 500)
    k.nextDay(1)
    await work(g.id)
    expect(earnedBy(ann).games.map((x) => x.game.mint)).toEqual([mint])
    demoSend(mint!, k.row(g.id).treasury, wallet(), { quote: 1000n * 1000n * 50n })
    await compareBooks(g.id, true)
    const view = JSON.stringify(booksView())
    expect(booksView().byHand.map((m) => m.mint)).toEqual([mint])
    expect(view).not.toContain(`"${slug}"`)
  })

  test('and in every link that a page or a card makes', async () => {
    const card = k.games.gameCard(k.row(g.id))
    const links = [...markup(h(Card, { game: card })).matchAll(/href="([^"]+)"/g)].map((m) => m[1]!)
    expect(links.length).toBeGreaterThan(0)
    for (const l of links) { expect(l).toContain(card.mint); expect(l).not.toContain(card.slug) }
  })

  test('the pages about earning and safety never build one from the short name, also not through a variable', () => {
    for (const f of ['components/earned-page.tsx', 'components/game/first-day.tsx', 'components/game/you-card.tsx', 'app/admin/safety.tsx']) {
      const code = readFileSync(path.join(import.meta.dirname, '../src', f), 'utf8')
      expect(code.match(/\bslug\b/g), f).toBeNull()
    }
  })
})

test('the card, the list and the filters agree about what can be earned', () => {
  const prize = (usd: number) => ({ usd, coins: null, sol: null, event: false, endsAt: 5 }) as unknown as GameCard['prize']
  const pay = (coins: number) => ({ coins, usd: coins / 1000, endsAt: 7 }) as unknown as GameCard['rulePay']
  for (const [p, r] of [[null, null], [prize(0.004), null], [prize(0.004), pay(20)], [prize(3), pay(20)], [null, pay(0.5)], [prize(0.01), null]] as const) {
    const [list, card] = [earningOf({ prize: p, rulePay: r }), cardEarning({ prize: p, rulePay: r })]
    expect(card.is === 'win' || card.is === 'earn', JSON.stringify([p, r])).toBe(list !== null)
    if (card.is === 'earn') expect(list!.coins).toBe(card.coins)
    if (card.is === 'win') expect(list).toMatchObject({ coins: null, usd: card.usd })
  }
})

describe('the public numbers', () => {
  test('treasuries are what the wallets hold, also after the owner took something out and somebody sent something', async () => {
    const before = (await fresh()).all
    expect(before.treasuries.quote).toBe(await onChain())
    const { mint, treasury } = k.row(g.id)
    const safe = wallet()
    demoSend(mint!, treasury, safe, await holds(g.id))
    await compareBooks(g.id, true)
    const empty = (await fresh()).all
    expect(empty.treasuries.quote).toBe(await onChain())
    // Moved by hand is not paid to players, not burned, and not collected from trading.
    expect([empty.earned.total, empty.burned.total, empty.fee]).toEqual([before.earned.total, before.burned.total, before.fee])
    demoSend(mint!, safe, treasury, { quote: 2n * SOL })
    await compareBooks(g.id, true)
    const back = (await fresh()).all
    expect(back.treasuries.quote).toBe(await onChain())
    expect(back.fee).toEqual(before.fee)
  })

  test('a prize that waits while payouts are stopped counts when it is paid, and once', async () => {
    k.rounds.openRounds(g.id)
    k.played(g.id, ann, 900)
    stops.stop('payouts', 'a test')
    const paid = (await fresh()).all.earned.coins.total
    k.nextDay(1)
    await work(g.id)
    expect(k.all(`SELECT 1 FROM rounds WHERE status = 'running' AND ends_at < ?`, Date.now())).toHaveLength(2)
    expect((await fresh()).all.earned.coins.total).toBe(paid)
    // Explore shows the same sum as the page of the game, which leaves out what is promised to them.
    const card = E.listGames({}).find((x) => x.id === g.id)!
    expect(card.prize).toEqual(k.games.gameCard(k.row(g.id)).prize)
    stops.go('payouts')
    await work(g.id)
    const all = k.all<{ coin: string; status: string }>('SELECT coin, status FROM rewards')
    expect(all.every((r) => r.status === 'paid')).toBe(true)
    const after = (await fresh()).all.earned.coins.total
    expect(BigInt(after) > BigInt(paid)).toBe(true)
    expect(after).toBe(String(all.reduce((n, r) => n + BigInt(r.coin), 0n)))
  })

  test('after the records were lost: no cost that no model charged, no trade of today that is old, and treasuries that fit', async () => {
    const before = (await fresh()).all
    // Only the wallet and the coin are left. The chain no longer knows the launch and no transfer from before.
    await k.trade(g.id, ann, 'buy', 40n * SOL)
    await k.claimGameFees(g.id, { force: true })
    const { mint } = k.row(g.id)
    k.pass(3 * DAY)
    const [pools, balances, trades] = ['demo_pools', 'demo_balances', 'demo_trades'].map((t) => k.all<Record<string, string>>(`SELECT * FROM ${t}`))
    k.db().close()
    delete (globalThis as { __plootDb?: unknown }).__plootDb
    for (const end of ['', '-wal', '-shm']) rmSync(path.join(k.DATA, `ploot.db${end}`), { force: true })
    for (const p of pools!) k.run('INSERT INTO demo_pools(mint, state) VALUES(?,?)', p.mint!, p.state!)
    for (const b of balances!) k.run('INSERT INTO demo_balances(owner, mint, amount) VALUES(?,?,?)', b.owner!, b.mint!, b.amount!)
    for (const t of trades!) k.run(`INSERT INTO demo_trades(${Object.keys(t).join()}) VALUES(${Object.keys(t).map(() => '?').join()})`, ...Object.values(t))
    // The site had been running for a while with another coin.
    const other = await k.game({}, { buyers: [bob], earned: 0n })
    for (let i = 0; i < 3; i++) { k.pass(HOUR); await k.syncGame(other.id) }

    const chain = await finder()
    const lost = (await R.lookOnChain(chain)).ours.filter((x) => x.coin.mint === mint)
    const [put] = await R.putBack(lost, { ...chain, birth: async () => null }, async () => null)
    await k.syncGame(put!.id)
    k.pass(HOUR)
    await comparePass()
    await comparePass()
    expect(k.get(`SELECT 1 FROM ledger WHERE ref = ?`, `opening:${put!.id}`)).toBeDefined()

    const { all: s, '24h': day } = await fresh()
    expect(s.treasuries.quote).toBe(await onChain())
    // The old trades are read once more from the chain, each with its own time, so they count for the site and not for today.
    const own = Number(k.get<{ quote: string }>('SELECT quote FROM traded_until WHERE game_id = ?', other.id)!.quote)
    const sol = solPriceUsd(k.row(other.id))
    expect(day.traded.now).toBeCloseTo((own / 1e9) * sol, 2)
    expect(s.traded.total).toBeGreaterThan(day.traded.now + 30 * sol)
    // Its budget counts as used up, but that is no bill.
    expect(k.L.budget(put!.id).available <= 0).toBe(true)
    expect(s.ai.total).toBe(0)
    expect(before.fee.partly).toBe(false)
    expect(s.fee.partly).toBe(true)
    const words = (fee: typeof s.fee) => markup(h(FeeParts, { fee, solUsd: 100 }))
    expect(words(s.fee)).toContain('collected before some of our records were lost')
    expect(words(before.fee)).not.toContain('records were lost')

    // What it trades from now on has its hour again.
    await k.trade(put!.id, ann, 'buy', 3n * SOL)
    await k.syncGame(put!.id)
    expect((await fresh())['24h'].traded.now).toBeGreaterThan(day.traded.now)
  })
})

test('the pages with money of all coins say when payouts are paused', async () => {
  for (const f of ['app/page.tsx', 'app/explore/page.tsx', 'app/stats/page.tsx', 'components/earned-page.tsx', 'components/game/game-page.tsx']) {
    expect(readFileSync(path.join(import.meta.dirname, '../src', f), 'utf8'), f).toContain('<PayoutsPaused')
  }
  const { PayoutsPaused } = await import('../src/components/game/bits')
  expect(markup(h(PayoutsPaused, { on: false }))).toBe('')
  expect(markup(h(PayoutsPaused, { on: true }))).toMatch(/pause/i)
})
