import { readdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import sharp from 'sharp'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { blankEconomy } from '../src/lib/rules'
import type { Draft } from '../src/lib/types'
import { contest, fees, HOUR, kit, plan, rule, SOL, UNIT, wallet } from './kit'

// Chance decides what happens to a site: players, purchases, payments that are cut off before or after they were sent,
// stop switches, an owner who moves money by hand, copies, and a disk that dies so that some older copy comes back.
// Next to the contest of the day there is one of ten minutes, and rules pay every hour, so between any two of these a round ends.
// Afterwards nobody has been paid twice, nobody who is owed something is forgotten, and the books say what the chain says.

const k = await kit('worst-money')
const { all, chain, rounds, treasury } = k
const { demoSend } = await import('../src/lib/server/chain/demo')
const { saveImage } = await import('../src/lib/server/uploads')
const { preparePurchase } = await import('../src/lib/server/shop')
const { compareBooks, comparePass, booksView } = await import('../src/lib/server/reconcile')
const { payoutsHeld, stop, go } = await import('../src/lib/server/stops')
const setStop = (id: 'payouts', on: boolean) => (on ? stop(id, 'the test') : go(id))
const { finder } = await import('../src/lib/server/chain/find')
const { lookOnChain, putBack } = await import('../src/lib/server/recover')
const { noticed } = await import('../src/lib/server/rulebook')
const { standingOf } = await import('../src/lib/server/players')
const B = await import('../src/lib/server/backups')

const PLACE = path.join(k.DATA, 'elsewhere')
const logo = await saveImage(await sharp({ create: { width: 512, height: 512, channels: 3, background: '#ff3864' } }).png().toBuffer(), { width: 512, height: 512 })
const hat = { id: 'hat', name: 'Hat', description: '', price: 500, kind: 'consumable' as const, effect: { key: 'lives', value: 1 } }
const ten = contest({ id: 'ten', name: 'Ten minutes', every: 'minute', step: 10, share: 5, winners: 2 })
/** Once is too little to send, so it waits for the next hour. Three times is enough. */
const FROM_RULE = 15_000
const run = rule({ id: 'run', when: { on: 'end' }, then: [{ do: 'coins', coins: FROM_RULE }], limit: { times: 5, per: 'day' } })
const economy = { ...blankEconomy(), items: [hat], rules: [run], treasury: plan({ fees: fees({ prizes: 50, build: 25, burn: 25 }), shop: { prizes: 50, events: 0, burn: 50 }, contests: [contest({ share: 20 }), ten], rulePay: { share: 10, minHold: 0, hours: 1 } }) }
const draft = (name: string): Draft => ({ name, symbol: 'WORST', logo, description: name, links: {}, prompt: 'Drift racing in the rain', builder: 'claude', higgsfield: false, plugins: {}, settings: { dials: {}, look: {}, minutes: 0, news: '', wishes: {}, never: '' }, economy })

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => { vi.restoreAllMocks() })

async function launched(name: string) {
  const who = wallet()
  const p = await k.launch.prepareLaunch(draft(name), who, 0n)
  await k.launch.settleIntent(p.signable.intent, `demo:${p.signable.intent}`, who)
  rounds.openRounds(p.gameId)
  return p.gameId
}
/** What the chain remembers of payments. */
const paidOut = () => all<{ treasury: string; tx: string }>('SELECT treasury, tx FROM demo_txs ORDER BY id').map((t) => ({ treasury: t.treasury, ...(JSON.parse(t.tx) as { memo: string | null; signed: boolean; others: { wallet: string; coin: string }[] }) })).filter((t) => t.signed && t.memo?.startsWith('reward:'))

const close = () => { const h = globalThis as { __plootDb?: DatabaseSync }; h.__plootDb?.close(); delete h.__plootDb }
const TABLES = ['demo_pools', 'demo_balances', 'demo_txs']
async function disaster(back: () => Promise<unknown>) {
  const kept = TABLES.map((t) => all<Record<string, string | number>>(`SELECT * FROM ${t}`))
  close()
  for (const n of readdirSync(k.DATA)) if (n !== 'elsewhere') rmSync(path.join(k.DATA, n), { recursive: true, maxRetries: 5 })
  await back()
  TABLES.forEach((t, i) => {
    k.run(`DELETE FROM ${t}`)
    for (const r of kept[i]!) k.run(`INSERT INTO ${t}(${Object.keys(r).join(',')}) VALUES(${Object.keys(r).map(() => '?').join(',')})`, ...Object.values(r))
  })
}

/** The same numbers every time, so a failure can be looked at again. */
function dice(seed: number) {
  let a = seed * 0x9e3779b9
  const next = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  return { chance: (p: number) => next() < p, pick: <T>(list: readonly T[]) => list[Math.floor(next() * list.length)]!, upTo: (n: number) => Math.floor(next() * n) + 1 }
}

const SEEDS = Number(process.env.WORST_SEEDS ?? 6)
const FIRST = Number(process.env.WORST_FIRST ?? 1)
test.each(Array.from({ length: SEEDS }, (_, i) => FIRST + i))('a bad month, number %i', { timeout: 120_000 }, async (seed) => {
  const d = dice(seed)
  k.pass(3 * 24 * HOUR)
  close()
  for (const n of readdirSync(k.DATA)) if (n !== 'uploads') rmSync(path.join(k.DATA, n), { recursive: true, maxRetries: 5 })
  setStop('payouts', false)
  const players = Array.from({ length: 5 }, () => wallet())
  /** Everybody has coins, and the treasury has its first fees. */
  const begun = async (name: string) => {
    const id = await launched(name)
    for (const p of players) await k.trade(id, p, 'buy', BigInt(d.upTo(5)) * SOL)
    await k.syncGame(id)
    await k.claimGameFees(id, { force: true })
    for (const p of players) k.played(id, p, d.upTo(1000))
    return id
  }
  let ids = [await begun('Worst One'), await begun('Worst Two')]
  const log: string[] = []

  // Every payment can be cut off before it was sent, or after it, before anybody could write it down.
  let trouble = 0.25
  const c = chain()
  for (const name of ['payReward', 'buyback', 'burn', 'fundBuild', 'claimFees'] as const) {
    const real = (c[name] as (...a: unknown[]) => Promise<unknown>).bind(c)
    vi.spyOn(c, name).mockImplementation((async (...a: unknown[]) => {
      if (d.chance(trouble / 2)) throw new Error('no answer, and nothing was sent')
      const out = await real(...a)
      if (d.chance(trouble / 2)) throw new Error('no answer, but it was sent')
      return out
    }) as never)
  }
  const tried = async (what: string, fn: () => unknown) => { try { await fn(); log.push(what) } catch (e) { log.push(`${what}: ${(e as Error).message}`) } }
  const work = async () => {
    for (const id of ids) {
      if (d.chance(0.5)) await tried('claim', () => k.claimGameFees(id, { force: true }))
      await tried('finish', () => rounds.finishRounds(id)); await tried('pots', () => treasury.workPots(id)) }
    await tried('pay', () => treasury.payPending())
  }
  let copies = 0
  /** What rules have promised, by game and player. A copy forgets some of it, the chain and this do not. */
  const promised = new Map<string, bigint>()
  let ended = 0
  const plays = async (id: string, p: string) => {
    k.played(id, p, d.upTo(1000))
    const hits = noticed(k.row(id), p, await standingOf(k.row(id), p), { on: 'end', run: `${id}-${++ended}`, lasted: 60_000 }).filter((h) => h.given.length)
    if (hits.length) promised.set(`${id} ${p}`, (promised.get(`${id} ${p}`) ?? 0n) + BigInt(FROM_RULE) * UNIT)
  }
  const steps: Record<string, () => Promise<unknown>> = {
    buy: async () => { const id = d.pick(ids); await k.trade(id, d.pick(players), 'buy', BigInt(d.upTo(6)) * SOL); await k.syncGame(id) },
    fees: async () => { await k.claimGameFees(d.pick(ids), { force: true }) },
    play: async () => { const id = d.pick(ids); for (const p of players) if (d.chance(0.6)) await plays(id, p) },
    // Rounds of ten minutes with everybody in them. Sometimes the worker is there in time, sometimes a copy is made in the middle.
    tens: async () => {
      const id = d.pick(ids)
      for (let i = d.upTo(4); i; i--) {
        rounds.openRounds(id)
        k.pass(60_000)
        for (const p of players) if (d.chance(0.9)) await plays(id, p)
        if (d.chance(0.2)) await steps.copy!()
        k.pass(9 * 60_000 + 15_000)
        if (d.chance(0.7)) await work()
      }
    },
    shop: async () => {
      const [id, who] = [d.pick(ids), d.pick(players)]
      const { signable } = await preparePurchase(k.row(id), who, 'hat')
      if (d.chance(0.3)) await c.settle(signable.intent, `demo:${signable.intent}`)   // paid, and the page was closed
      else await k.launch.settleIntent(signable.intent, `demo:${signable.intent}`, who)
    },
    day: async () => { k.nextDay(1) },
    hours: async () => { k.pass(d.upTo(9) * HOUR) },
    work, again: work,
    stop: async () => { setStop('payouts', true); if (d.chance(0.5)) setStop('payouts', true) },
    go: async () => { setStop('payouts', false); if (d.chance(0.5)) setStop('payouts', false) },
    stopInTheMiddle: async () => { let n = d.upTo(3); const real = c.coinBalance; const s = vi.spyOn(c, 'coinBalance').mockImplementation(async (...a) => { if (--n === 0) setStop('payouts', true); return real(...a) }); await work(); s.mockRestore() },
    byHand: async () => {
      const row = k.row(d.pick(ids))
      const due = all<{ wallet: string; coin: string }>(`SELECT wallet, coin FROM rewards WHERE game_id = ? AND status = 'pending'`, row.id)
      const has = await c.coinBalance(row.treasury, row.mint!)
      if (due.length && d.chance(0.6)) { const r = d.pick(due); if (BigInt(r.coin) <= has) demoSend(row.mint!, row.treasury, r.wallet, { coin: BigInt(r.coin) }) } else if (has > 0n) demoSend(row.mint!, row.treasury, wallet(), { coin: has / BigInt(d.upTo(4)) })
    },
    giftFromOwner: async () => { const row = k.row(d.pick(ids)); const who = d.pick(players); const has = await c.coinBalance(who, row.mint!); if (has > 10n) demoSend(row.mint!, who, row.treasury, { coin: has / 3n }) },
    compare: async () => { await comparePass() },
    copy: async () => { k.pass(2000); await B.makeCopy(PLACE, d.pick(['day', 'hour', 'hand'] as const)); copies++ },
    launch: async () => { if (ids.length < 4) ids.push(await begun(`Worst ${ids.length + 1}`)) },
    diskDies: async () => {
      if (!copies) return
      await disaster(async () => {
        const list = await B.listCopies(PLACE)
        for (let i = d.chance(0.3) ? 2 : 1; i; i--) { close(); await B.restoreCopy({ copy: d.pick(list), others: [PLACE] }) }
      })
      // Nothing leaves before the comparison, whoever asks.
      expect(payoutsHeld()).toMatch('put back from a copy')
      const before = paidOut().length
      await work()
      expect(paidOut()).toHaveLength(before)
      const f = await finder()
      await putBack((await lookOnChain(f)).ours, f, async () => null)
      ids = all<{ id: string }>('SELECT id FROM games ORDER BY created_at').map((g) => g.id)
      if (d.chance(0.5)) await comparePass()
    },
  }
  const often = ['tens', 'tens', 'tens', 'tens', 'buy', 'buy', 'buy', 'fees', 'play', 'play', 'play', 'day', 'day', 'work', 'work', 'work', 'shop', 'hours', 'copy', 'compare', 'go', 'go', 'stop', 'stopInTheMiddle', 'byHand', 'giftFromOwner', 'launch', 'diskDies'] as const
  for (let i = 0; i < 105; i++) { const what = d.pick(often); await tried(what, steps[what]!) }

  // The network is well again, somebody presses go, and the owner puts enough back for what was moved away by hand.
  trouble = 0
  setStop('payouts', false)
  await comparePass()
  expect(payoutsHeld(), log.join('\n')).toBeNull()
  for (let i = 0; i < 6; i++) { await work(); k.pass(2 * HOUR); await k.trade(ids[0]!, players[0]!, 'buy', SOL).catch(() => {}) }
  for (const id of ids) {
    const row = k.row(id)
    const owed = all<{ coin: string }>(`SELECT coin FROM rewards WHERE game_id = ? AND status = 'pending'`, id).reduce((n, r) => n + BigInt(r.coin), 0n)
    if (owed === 0n) continue
    await k.trade(id, players[1]!, 'buy', 50n * SOL)
    demoSend(row.mint!, players[1]!, row.treasury, { coin: (await c.coinBalance(players[1]!, row.mint!)) / 2n })
  }
  await comparePass(); k.pass(11 * 60_000); await comparePass()
  for (let i = 0; i < 4; i++) { await work(); k.pass(2 * HOUR) }

  const why = () => log.join('\n')
  const names = paidOut().map((t) => t.memo!)
  expect(names.length, why()).toBe(new Set(names).size)
  const winners = paidOut().map((t) => `${t.memo!.replace(/-\d+$/, '')} ${t.others[0]!.wallet}`)
  expect(winners.length, why()).toBe(new Set(winners).size)
  // Coins from rules have a new name when they move on to the next hour, so they are counted: nobody got more than what was promised.
  const rulesGave = new Map<string, bigint>()
  for (const t of paidOut()) {
    const id = /^reward:(.+)-r-\d{4}-/.exec(t.memo!)?.[1]
    if (id) rulesGave.set(`${id} ${t.others[0]!.wallet}`, (rulesGave.get(`${id} ${t.others[0]!.wallet}`) ?? 0n) + BigInt(t.others[0]!.coin))
  }
  for (const [who, coin] of rulesGave) expect([who, coin <= (promised.get(who) ?? 0n)], why()).toEqual([who, true])
  expect(all(`SELECT id, coin, waits FROM rewards WHERE status = 'pending'`), why()).toEqual([])
  expect(all('SELECT * FROM moves'), why()).toEqual([])
  expect(booksView().trouble).toEqual([])
  k.pass(11 * 60_000)
  await comparePass()
  for (const id of ids) {
    await k.walletFits(id)
    // Every prize on the chain is in the books, with the same number of coins.
    const booked = new Map(all<{ ref: string; coin: string }>(`SELECT ref, coin FROM ledger WHERE game_id = ? AND kind = 'reward'`, id).map((b) => [`reward:${b.ref}`, b.coin.slice(1)]))
    for (const t of paidOut().filter((x) => x.treasury === k.row(id).treasury)) expect([t.memo, booked.get(t.memo!)]).toEqual([t.memo, t.others[0]!.coin])
  }
  // Who paid for something has it, once, and every coin has its game.
  const bought = all<{ tx: string }>('SELECT tx FROM demo_txs').map((t) => JSON.parse(t.tx) as { signed: boolean; memo: string | null }).filter((t) => !t.signed && t.memo?.includes('hat')).length
  expect(all('SELECT 1 FROM purchases'), why()).toHaveLength(bought)
  expect(all(`SELECT mint FROM games WHERE status = 'live' ORDER BY mint`)).toEqual(all('SELECT mint FROM demo_pools ORDER BY mint'))
  if (process.env.WORST_TELL) console.info(seed, { prizes: names.length, short: names.filter((n) => n.includes('-c-ten-')).length, rules: names.filter((n) => /-r-\d{4}-/.test(n)).length, bought, coins: ids.length, disks: log.filter((l) => l === 'diskDies').length, cutOff: log.filter((l) => l.includes('no answer')).length })
  // Something did happen.
  expect(names.length, why()).toBeGreaterThan(0)
})

/** One of the four pots of a game, and what a payment for it that was cut off left behind. */
const inPot = (id: string, pot: 'burn' | 'build' | 'prizes') => k.L.pots(id)[pot]
async function withWinners() {
  close()
  for (const n of readdirSync(k.DATA)) if (n !== 'uploads') rmSync(path.join(k.DATA, n), { recursive: true, maxRetries: 5 })
  const id = await launched('Cut off')
  const [ann, bob] = [wallet(), wallet()]
  for (const p of [ann, bob]) await k.trade(id, p, 'buy', 5n * SOL)
  await k.syncGame(id)
  await k.claimGameFees(id, { force: true })
  k.played(id, ann, 900)
  k.played(id, bob, 500)
  k.nextDay()
  await rounds.finishRounds(id)
  const owed = () => all<{ coin: string }>(`SELECT coin FROM rewards WHERE status = 'pending'`).reduce((n, r) => n + BigInt(r.coin), 0n)
  expect(owed()).toBeGreaterThan(0n)
  return { id, ann, owed }
}

test('a burn that was cut off never takes the coins that somebody put back for winners', async () => {
  const { id, owed } = await withWinners()
  const c = chain()
  const cut = vi.spyOn(c, 'burn').mockRejectedValueOnce(new Error('no answer, and nothing was sent'))
  await treasury.workPots(id).catch(() => {})
  expect(cut).toHaveBeenCalledOnce()
  const burn = BigInt(all<{ coin: string }>(`SELECT coin FROM moves WHERE kind = 'burn'`)[0]!.coin)
  // The owner takes everything out and puts back what covers the winners and a part of the rest, enough for that burn.
  const [row, safe] = [k.row(id), wallet()]
  demoSend(row.mint!, row.treasury, safe, { coin: await c.coinBalance(row.treasury, row.mint!) })
  await comparePass()
  k.pass(11 * 60_000)
  await comparePass()
  demoSend(row.mint!, safe, row.treasury, { coin: burn > owed() ? burn : owed() })
  k.pass(11 * 60_000)
  await comparePass()
  await treasury.workPots(id)
  await treasury.payPending()
  expect(owed()).toBe(0n)
  expect(paidOut()).toHaveLength(2)
  expect(all('SELECT * FROM moves')).toEqual([])
  await k.walletFits(id)
})

test('an older copy still has a payment for building open, which another one has replaced: it is not paid from the prizes', async () => {
  const { id } = await withWinners()
  const c = chain()
  const cut = vi.spyOn(c, 'fundBuild').mockRejectedValueOnce(new Error('no answer, and nothing was sent'))
  await treasury.workPots(id).catch(() => {})
  const open = all<{ id: string; quote: string }>(`SELECT id, quote FROM moves WHERE kind = 'build'`)
  expect(open).toHaveLength(1)
  await B.makeCopy(PLACE, 'hand')
  // The site gives that one up and sends the same money with another one. Then its disk dies.
  k.run('DELETE FROM moves')
  await treasury.workPots(id)
  expect(cut).toHaveBeenCalledTimes(2)
  const prizes = inPot(id, 'prizes').quote
  expect(prizes).toBeGreaterThan(BigInt(open[0]!.quote))
  await disaster(async () => { await B.restoreCopy({ copy: (await B.listCopies(PLACE))[0]! }) })
  expect(all('SELECT id FROM moves').map((m) => (m as { id: string }).id)).toContain(open[0]!.id)
  await comparePass()
  k.pass(2 * HOUR)
  await treasury.workPots(id)
  expect(cut).toHaveBeenCalledTimes(2)
  expect(inPot(id, 'prizes').quote).toBe(prizes)
  expect(inPot(id, 'build').quote).toBe(0n)
  await k.walletFits(id)
})

/**
 * A round that ended twice. First Ann won it before Bob, and a copy was made then. Before that an older copy came back, the
 * round ended once more with Bob in front, and only he was paid. Then the disk dies again and the copy with Ann in front is used.
 */
async function endedTwice(keep: (id: string) => Promise<unknown>) {
  close()
  for (const n of readdirSync(k.DATA)) if (n !== 'uploads') rmSync(path.join(k.DATA, n), { recursive: true, maxRetries: 5 })
  const id = await launched('Ended twice')
  const [ann, bob] = [wallet(), wallet()]
  for (const p of [ann, bob]) await k.trade(id, p, 'buy', 5n * SOL)
  await k.syncGame(id)
  await k.claimGameFees(id, { force: true })
  k.played(id, ann, 900)
  k.played(id, bob, 500)
  const during = Date.now()
  await B.makeCopy(PLACE, 'hand')
  k.nextDay()
  await keep(id)
  k.pass(2000)
  await B.makeCopy(PLACE, 'hand')
  const back = async (n: number) => { await disaster(async () => { await B.restoreCopy({ copy: (await B.listCopies(PLACE)).toSorted((a, b) => a.paper.madeAt - b.paper.madeAt)[n]! }) }); await comparePass(); expect(payoutsHeld()).toBeNull() }
  await back(0)
  k.played(id, bob, 2000, { at: during })
  await rounds.finishRounds(id)
  const c = chain(), real = c.payReward.bind(c)
  const cut = vi.spyOn(c, 'payReward').mockImplementation(async (...a) => { if (a[1] !== bob) throw new Error('no answer, and nothing was sent'); return real(...a) })
  await treasury.payPending()
  cut.mockRestore()
  expect(paidOut().map((t) => [t.memo!.slice(-2), t.others[0]!.wallet])).toEqual([['-1', bob]])
  await back(1)
  return { id, ann, bob }
}
/** Each of them has one payment, with a name of its own, and the books have the same. */
async function eachOnce(id: string, who: string[]) {
  for (let i = 0; i < 3; i++) { k.pass(2 * HOUR); await rounds.finishRounds(id); await treasury.payPending() }
  const sent = paidOut()
  expect(sent.map((t) => t.others[0]!.wallet).sort()).toEqual([...who].sort())
  expect(new Set(sent.map((t) => t.memo)).size).toBe(who.length)
  return sent.map((t) => BigInt(t.others[0]!.coin))
}
async function booksFit(id: string) {
  const sent = paidOut()
  expect(all(`SELECT wallet FROM rewards WHERE status = 'pending'`)).toEqual([])
  expect(all<{ wallet: string; id: string }>('SELECT wallet, id FROM rewards').map((r) => `${r.wallet} reward:${r.id}`).sort()).toEqual(sent.map((t) => `${t.others[0]!.wallet} ${t.memo}`).sort())
  await k.walletFits(id)
}

test('a round that ended twice, before and after a restore, with its winners in another order: whoever has the coins is paid, and the other is still owed', async () => {
  let earned: { coin: string }[] = []
  const { id, ann, bob } = await endedTwice(async (g) => { await rounds.finishRounds(g); earned = all('SELECT coin FROM rewards') })
  expect(all('SELECT wallet, status FROM rewards ORDER BY status')).toEqual([{ wallet: bob, status: 'paid' }, { wallet: ann, status: 'pending' }])
  // He had the first place when he was paid, so she gets what the list had for the second one.
  const second = all<{ coin: string }>(`SELECT coin FROM rewards WHERE status = 'pending'`)[0]!.coin
  expect(earned.map((e) => BigInt(e.coin)).sort((a, b) => Number(a - b))[0]).toBe(BigInt(second))
  expect((await eachOnce(id, [ann, bob]))[1]).toBe(BigInt(second))
  await booksFit(id)
})

test('the same, and the copy was made while the coins for the prize were still being bought', async () => {
  const { id, ann, bob } = await endedTwice(async (g) => {
    const cut = vi.spyOn(chain(), 'buyback').mockRejectedValue(new Error('no answer, and nothing was sent'))
    await rounds.finishRounds(g).catch(() => {})
    cut.mockRestore()
    expect(all(`SELECT 1 FROM rounds WHERE status = 'paying'`)).toHaveLength(1)
    expect(all('SELECT 1 FROM rewards')).toHaveLength(0)
  })
  expect(all('SELECT wallet, status FROM rewards ORDER BY status')).toEqual([{ wallet: bob, status: 'paid' }, { wallet: ann, status: 'pending' }])
  // He had the first place when he was paid, so she has the second one, and both together get the prize and no more.
  const [first, second] = await eachOnce(id, [ann, bob])
  expect([first! / second!, first! % second! < 3n]).toEqual([2n, true])
  await booksFit(id)
})

test('the same with coins from rules, which belong to whoever earned them, however they are sorted', async () => {
  let earned: { wallet: string; coin: string }[] = []
  const { id, ann, bob } = await endedTwice(async (g) => {
    await rounds.finishRounds(g)
    // Rank 0 is how coins from rules stand in the list.
    k.run('UPDATE rewards SET rank = 0')
    earned = all('SELECT wallet, coin FROM rewards')
  })
  expect(all(`SELECT wallet, coin FROM rewards WHERE status = 'pending'`)).toEqual(earned.filter((e) => e.wallet === ann))
  await eachOnce(id, [ann, bob])
  await booksFit(id)
})

test('the owner empties a treasury in the seconds in which a payment is on its way: no pot goes below zero', async () => {
  const { id } = await withWinners()
  const [c, row, safe] = [chain(), k.row(id), wallet()]
  const [burn, mentions] = [c.burn.bind(c), c.mentions.bind(c)]
  vi.spyOn(c, 'burn').mockImplementationOnce(async (...a) => {
    const done = await burn(...a)
    demoSend(row.mint!, row.treasury, safe, { coin: await c.coinBalance(row.treasury, row.mint!) })
    // The comparison sees that, and not yet the burn.
    const s = vi.spyOn(c, 'mentions').mockImplementationOnce(async (...b) => (await mentions(...b)).filter((m) => m.signature !== done.signature))
    await compareBooks(id)
    s.mockRestore()
    return done
  })
  await treasury.workPots(id)
  expect(all(`SELECT 1 FROM ledger WHERE kind = 'burn'`)).toHaveLength(1)
  expect(k.L.treasury(id).coin).toBe(0n)
  await k.walletFits(id)
})

test('a clock that was wrong before or during a restore neither skips the comparison nor holds payouts for years', async () => {
  close()
  for (const n of readdirSync(k.DATA)) if (n !== 'uploads') rmSync(path.join(k.DATA, n), { recursive: true, maxRetries: 5 })
  const id = await launched('Clock')
  const ann = wallet()
  await k.trade(id, ann, 'buy', 5n * SOL)
  await k.claimGameFees(id, { force: true })
  const now = Date.now()
  // The worker looked at the chain while the clock was three years ahead, and then a copy was made.
  vi.setSystemTime(now + 1000 * 24 * HOUR)
  await comparePass()
  vi.setSystemTime(now)
  await B.makeCopy(PLACE, 'hand')
  // Afterwards somebody sends coins, which only a real look finds.
  demoSend(k.row(id).mint!, ann, k.row(id).treasury, { coin: 5_000_000n })
  const back = async () => { await disaster(async () => { await B.restoreCopy({ copy: (await B.listCopies(PLACE))[0]! }) }) }
  await back()
  expect(payoutsHeld()).toMatch('put back from a copy')
  expect(booksView()).toMatchObject({ games: 1, compared: 0 })
  expect(await comparePass()).toMatch(/^compared 1 games .* Payouts go on\.$/)
  await k.walletFits(id)

  // Put back while the clock was ahead.
  vi.setSystemTime(now + 1000 * 24 * HOUR)
  await back()
  expect(payoutsHeld()).toMatch('put back from a copy')
  vi.setSystemTime(now + HOUR)
  for (let i = 0; i < 2 && payoutsHeld(); i++) { await comparePass(); k.pass(60_000) }
  expect(payoutsHeld()).toBeNull()
  await k.walletFits(id)
})
