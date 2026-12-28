import { existsSync, readdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import sharp from 'sharp'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { blankEconomy } from '../src/lib/rules'
import type { Draft } from '../src/lib/types'
import { contest, event, fees, HOUR, kit, plan, SOL, UNIT, wallet } from './kit'

// The whole way, as on the worst day: a site with money in it, a copy, more money moving, the disk gone, and back.
// The demo chain stands for the real one: it goes on where the site stopped, and it never forgets.

const k = await kit('drill')
const { all, chain, L, rounds, treasury } = k
const { openPrizes } = await import('../src/lib/server/prizes-open')
const { demoEarned, demoSend } = await import('../src/lib/server/chain/demo')
const { finder } = await import('../src/lib/server/chain/find')
const { saveImage } = await import('../src/lib/server/uploads')
const { preparePurchase } = await import('../src/lib/server/shop')
const { comparePass, booksView, compareBooks } = await import('../src/lib/server/reconcile')
const { payoutsHeld } = await import('../src/lib/server/stops')
const { lookOnChain, putBack } = await import('../src/lib/server/recover')
const B = await import('../src/lib/server/backups')
const creator = await import('../src/lib/server/creator')

const PLACE = path.join(k.DATA, 'elsewhere')
const logo = await saveImage(await sharp({ create: { width: 512, height: 512, channels: 3, background: '#ff3864' } }).png().toBuffer(), { width: 512, height: 512 })
const hat = { id: 'hat', name: 'Hat', description: '', price: 500, kind: 'consumable' as const, effect: { key: 'lives', value: 1 } }
const economy = { ...blankEconomy(), items: [hat], treasury: plan({ fees: fees({ prizes: 40, events: 20, build: 20, burn: 20 }), shop: { prizes: 50, events: 0, burn: 50 }, contests: [contest({ share: 20 })] }) }

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => { vi.restoreAllMocks() })

async function launched(name: string, buyers: string[]) {
  const who = wallet()
  const draft: Draft = { name, symbol: 'DRILL', logo, description: name, links: {}, prompt: 'Drift racing in the rain', builder: 'claude', higgsfield: false, plugins: {}, settings: { dials: {}, look: {}, minutes: 0, news: '', wishes: {}, never: '' }, economy }
  const p = await k.launch.prepareLaunch(draft, who, 0n)
  await k.launch.settleIntent(p.signable.intent, `demo:${p.signable.intent}`, who)
  // The first claims pay the AI alone. Then its first version is out, and half of what comes in fills the pots.
  await k.earn(p.gameId, 30_000_000n)
  openPrizes(p.gameId, Date.now())
  await busy(p.gameId, buyers)
  // Runs in these tests began a minute before they are written down.
  k.pass(2 * 60_000)
  return { id: p.gameId, creator: who }
}
async function busy(id: string, buyers: string[]) {
  // Each of them stands for many others who trade as well.
  for (const b of buyers) { await k.trade(id, b, 'buy', 6n * SOL); demoEarned(k.row(id).mint!, 130_000_000n) }
  await k.syncGame(id)
  await k.claimGameFees(id, { force: true })
}
async function work(ids: string[]) {
  for (const id of ids) { await rounds.finishRounds(id); await treasury.workPots(id) }
  await treasury.payPending()
}
async function buys(id: string, who: string) {
  const { signable } = await preparePurchase(k.row(id), who, 'hat')
  await k.launch.settleIntent(signable.intent, `demo:${signable.intent}`, who)
}

interface Sent { treasury: string; signature: string; memo: string | null; signed: boolean; others: { wallet: string; coin: string }[] }
/** What the chain remembers. */
const sent = () => all<{ treasury: string; signature: string; tx: string }>('SELECT treasury, signature, tx FROM demo_txs ORDER BY id').map((t): Sent => ({ ...t, ...(JSON.parse(t.tx) as Omit<Sent, 'treasury' | 'signature'>) }))
const prizes = () => sent().filter((t) => t.signed && t.memo?.startsWith('reward:'))
/** No prize was sent twice, neither under its own name nor to the same winner of the same round. */
function nobodyTwice() {
  const names = prizes().map((t) => t.memo!)
  expect(new Set(names).size).toBe(names.length)
  const winners = prizes().map((t) => `${t.memo!.replace(/-\d+$/, '')} ${t.others[0]!.wallet}`)
  expect(new Set(winners).size).toBe(winners.length)
}
/** The books of a game say exactly what the chain says: the sums, and every single prize. */
async function agrees(id: string) {
  await k.walletFits(id)
  const booked = all<{ ref: string; coin: string; note: string }>(`SELECT ref, coin, note FROM ledger WHERE game_id = ? AND kind = 'reward'`, id)
  const onChain = prizes().filter((t) => t.treasury === k.row(id).treasury)
  expect(new Map(booked.filter((b) => b.note.startsWith('demo-reward')).map((b) => [`reward:${b.ref}`, b.coin.slice(1)]))).toEqual(new Map(onChain.map((t) => [t.memo, t.others[0]!.coin])))
}

const TABLES = ['demo_pools', 'demo_balances', 'demo_txs']
/** The disk with the data folder is gone. The chain is not. back: what is done before the site starts again. */
async function disaster(back: () => Promise<unknown>) {
  const kept = TABLES.map((t) => all<Record<string, string | number>>(`SELECT * FROM ${t}`))
  k.db().close()
  delete (globalThis as { __plootDb?: DatabaseSync }).__plootDb
  for (const n of readdirSync(k.DATA)) if (n !== 'elsewhere') rmSync(path.join(k.DATA, n), { recursive: true })
  await back()
  TABLES.forEach((t, i) => {
    k.run(`DELETE FROM ${t}`)
    for (const r of kept[i]!) k.run(`INSERT INTO ${t}(${Object.keys(r).join(',')}) VALUES(${Object.keys(r).map(() => '?').join(',')})`, ...Object.values(r))
  })
}

test('launch, trade, pay, copy, go on, lose everything, restore the older copy, compare: the sums agree and nobody is paid twice', { timeout: 60_000 }, async () => {
  const [ann, bob, cat] = [wallet(), wallet(), wallet()]
  const [one, two] = [(await launched('Drill One', [ann, bob, cat])).id, (await launched('Drill Two', [ann, bob])).id]
  const ids = [one, two]
  for (const [w, score] of [[ann, 900], [bob, 700], [cat, 500]] as const) for (const id of ids) k.played(id, w, score)
  const e = creator.planEvent(k.row(one), k.row(one).creator, event(24 * HOUR, 3 * HOUR, { share: 50 }))
  k.nextDay(1)
  await work(ids)
  expect(prizes()).toHaveLength(6)
  await busy(one, [ann])
  await busy(two, [bob])
  for (const [w, score] of [[bob, 900], [cat, 100]] as const) k.played(two, w, score)
  for (const id of ids) await agrees(id)

  const copy = await B.makeCopy(PLACE, 'hand')
  const then = { players: all('SELECT 1 FROM runs').length }

  // ---- Everything from here on is in no copy ----
  await buys(one, ann)
  await busy(one, [cat])
  k.pass(12 * HOUR)
  rounds.openRounds(one)
  k.played(one, ann, 4000, { event: e.id })
  k.played(one, bob, 3000, { event: e.id })
  k.pass(6 * HOUR)
  await work(ids)
  await busy(two, [cat])
  k.nextDay(1)
  await rounds.finishRounds(one)
  // The server dies in the middle of paying: the first of three winners has the coins, the second one too, but by hand.
  const real = chain().payReward.bind(chain())
  let calls = 0
  vi.spyOn(chain(), 'payReward').mockImplementation(async (...a) => { if (calls++) throw new Error('the power is gone'); return real(...a) })
  await treasury.payPending()
  vi.restoreAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const unpaid = all<{ wallet: string; coin: string }>(`SELECT wallet, coin FROM rewards WHERE status = 'pending' ORDER BY rank`)
  expect(unpaid.length).toBeGreaterThan(0)
  demoSend(k.row(one).mint!, k.row(one).treasury, unpaid[0]!.wallet, { coin: BigInt(unpaid[0]!.coin) })
  const owner = wallet()
  demoSend(k.row(two).mint!, k.row(two).treasury, owner, { quote: SOL / 20n })
  const before = sent()

  await disaster(async () => {
    const done = await B.restoreCopy({ copy: (await B.listCopies(PLACE))[0]! })
    expect(done).toMatchObject({ games: 2, madeAt: copy.paper.madeAt, older: [], bare: [] })
  })
  expect(all('SELECT 1 FROM runs')).toHaveLength(then.players)

  // The site runs again, and not one lamport leaves before the comparison.
  expect(payoutsHeld()).toMatch('put back from a copy')
  expect(booksView()).toMatchObject({ held: { why: 'restored', madeAt: copy.paper.madeAt }, games: 2, compared: 0 })
  k.nextDay(1)
  for (let i = 0; i < 2; i++) await work(ids)
  await expect(chain().payReward(k.games.gameRef(k.row(one)), ann, UNIT, 'by-the-back-door')).rejects.toMatchObject({ code: 'payouts_stopped' })
  expect(sent()).toEqual(before)

  expect(await comparePass()).toMatch(/^compared 2 games with the chain and booked \d+ transactions\. Payouts go on\.$/)
  expect(payoutsHeld()).toBeNull()
  const report = booksView().report!
  expect(report).toMatchObject({ why: 'restored', games: 2, without: [], found: { prizes: 3, purchases: 1, byHand: 2 } })
  expect(report.found.notes).toHaveLength(2)
  for (const id of ids) await agrees(id)
  // Ann has the hat that she paid for after the copy was made.
  expect(all('SELECT wallet, item_id FROM purchases')).toEqual([{ wallet: ann, item_id: 'hat' }])
  expect(k.games.gameDetail(k.row(one)).results.map((r) => r.name)).toContain('Boss weekend')

  // Life goes on. The round of the second game had paid nobody, so it is paid now, from the scores that the copy has.
  for (let i = 0; i < 3; i++) { await work(ids); k.pass(2 * HOUR) }
  expect(all(`SELECT wallet FROM rewards WHERE game_id = ? AND round LIKE '%2027-01-14' ORDER BY rank`, two)).toEqual([{ wallet: bob }, { wallet: cat }])
  await busy(one, [bob])
  for (const id of ids) k.played(id, cat, 50)
  k.nextDay(1)
  for (let i = 0; i < 3; i++) { await work(ids); k.pass(2 * HOUR) }
  expect(prizes().length).toBeGreaterThan(before.filter((t) => t.memo?.startsWith('reward:')).length)
  expect(all(`SELECT 1 FROM rewards WHERE status = 'pending'`)).toEqual([])
  expect(all('SELECT 1 FROM moves')).toEqual([])
  nobodyTwice()
  for (const id of ids) await agrees(id)
})

test('a copy that knows the winners: one was paid later, the others get exactly their part', async () => {
  const players = [wallet(), wallet(), wallet()]
  const { id } = await launched('Half Paid', players)
  players.forEach((w, i) => k.played(id, w, 900 - i * 100))
  k.nextDay(1)
  // The coins for the prize are on their way when the copy is made.
  const buy = chain().buyback.bind(chain())
  vi.spyOn(chain(), 'buyback').mockImplementationOnce(async () => { throw new Error('no answer') })
  await expect(rounds.finishRounds(id)).rejects.toThrow('no answer')
  expect(all('SELECT status FROM rounds WHERE game_id = ? AND plan IS NOT NULL', id)).toEqual([{ status: 'paying' }])
  await B.makeCopy(PLACE, 'hand')
  vi.spyOn(chain(), 'buyback').mockImplementation(buy)
  await rounds.finishRounds(id)
  const promised = all<{ id: string; wallet: string; coin: string }>('SELECT id, wallet, coin FROM rewards WHERE game_id = ? ORDER BY rank', id)
  expect(promised.map((r) => r.wallet)).toEqual(players)
  const pay = chain().payReward.bind(chain())
  vi.spyOn(chain(), 'payReward').mockImplementation(async (ref, to, ...rest) => { if (to !== players[1]) throw new Error('the power is gone'); return pay(ref, to, ...rest) })
  await treasury.payPending()
  vi.restoreAllMocks()

  await disaster(async () => { await B.restoreCopy({ copy: (await B.listCopies(PLACE))[0]! }) })
  await comparePass()
  // Their parts are worked out from the one part that the chain knows, so rounding may leave them one millionth of a coin short, and never above.
  const again = all<{ id: string; wallet: string; coin: string }>('SELECT id, wallet, coin FROM rewards WHERE game_id = ? ORDER BY rank', id)
  expect(again.map((r) => [r.id, r.wallet])).toEqual(promised.map((r) => [r.id, r.wallet]))
  for (const [i, r] of again.entries()) expect([0n, 1n]).toContain(BigInt(promised[i]!.coin) - BigInt(r.coin))
  expect(all('SELECT status FROM rewards WHERE game_id = ? ORDER BY rank', id).map((r) => (r as { status: string }).status)).toEqual(['pending', 'paid', 'pending'])
  await work([id])
  expect(all(`SELECT 1 FROM rewards WHERE status = 'pending'`)).toEqual([])
  nobodyTwice()
  await agrees(id)
})

test('no copy at all: the seed and the chain bring back the games, their books and what was paid', { timeout: 60_000 }, async () => {
  const [ann, bob] = [wallet(), wallet()]
  const { id } = await launched('Seed Only', [ann, bob])
  k.played(id, ann, 900)
  k.played(id, bob, 500)
  k.nextDay(1)
  await work([id])
  await buys(id, bob)
  await busy(id, [bob])
  k.pass(2 * HOUR)
  await work([id])
  demoSend(k.row(id).mint!, k.row(id).treasury, wallet(), { quote: SOL / 50n })
  await compareBooks(id, true)
  await agrees(id)
  const [books, done, results] = [L.treasury(id), L.done(id), k.games.gameDetail(k.row(id)).results.map((r) => r.winners)]
  const before = sent()

  await disaster(async () => {
    // Older copies are gone as well.
    rmSync(PLACE, { recursive: true, force: true })
    expect(existsSync(path.join(k.DATA, 'ploot.db'))).toBe(false)
  })
  const chainNow = await finder()
  const look = await lookOnChain(chainNow)
  await putBack(look.ours, chainNow, async () => null)
  expect(booksView()).toMatchObject({ held: { why: 'recovered', madeAt: null }, compared: 0 })
  await work([id])
  expect(sent()).toEqual(before)

  expect(await comparePass()).toMatch(/Payouts go on\.$/)
  await agrees(id)
  expect(L.treasury(id)).toMatchObject({ quote: books.quote, coin: books.coin })
  expect([L.done(id).prizes, L.done(id).burned]).toEqual([done.prizes, done.burned])
  expect(k.games.gameDetail(k.row(id)).results.map((r) => r.winners)).toEqual(results)
  expect(all('SELECT wallet, item_id FROM purchases WHERE game_id = ?', id)).toEqual([{ wallet: bob, item_id: 'hat' }])
  // What the AI has spent is on no chain, so it does not get the same money again.
  const { earned, available } = L.budget(id)
  expect([earned > 0, available]).toEqual([true, 0])

  // The creator sets the prizes again, and the game goes on.
  creator.updateEconomy(k.row(id), k.row(id).creator, economy)
  await busy(id, [ann])
  expect(L.budget(id).available).toBeGreaterThan(0)
  for (let i = 0; i < 2; i++) { k.nextDay(1); k.played(id, ann, 10); for (let n = 0; n < 2; n++) { await work([id]); k.pass(2 * HOUR) } }
  k.nextDay(1)
  await work([id])
  expect(prizes().length).toBeGreaterThan(before.filter((t) => t.memo?.startsWith('reward:')).length)
  nobodyTwice()
  await agrees(id)
})
