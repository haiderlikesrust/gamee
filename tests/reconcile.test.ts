import { afterEach, expect, test, vi } from 'vitest'
import { contest, DAY, event, fees, HOUR, kit, plan, rule, SOL, UNIT, wallet } from './kit'

// What happens to a treasury past the site: its owner uses the key, somebody sends something, or an answer never arrived.

const k = await kit('reconcile')
const { all, get, chain, L, rounds, treasury } = k
const { demoSend } = await import('../src/lib/server/chain/demo')
const { offerMemo, offerOf } = await import('../src/lib/server/chain/history')
const { compareBooks, comparePass, booksView } = await import('../src/lib/server/reconcile')
const { preparePurchase } = await import('../src/lib/server/shop')
const { comingTo } = await import('../src/lib/server/rulebook')
const creator = await import('../src/lib/server/creator')

afterEach(() => { vi.restoreAllMocks() })

const rewards = (id: string) => all<{ id: string; wallet: string; coin: string; status: string; waits: number }>('SELECT * FROM rewards WHERE game_id = ? ORDER BY rank', id)
const lines = (id: string) => all<{ message: string }>(`SELECT message FROM events WHERE game_id = ? AND type IN ('by_hand','sent_in') ORDER BY id`, id).map((e) => e.message)
const holds = async (id: string) => ({ quote: await chain().quoteBalance(k.row(id).treasury), coin: await chain().coinBalance(k.row(id).treasury, k.row(id).mint!) })
const hat = { id: 'hat', name: 'Hat', description: '', price: 500, kind: 'consumable' as const, effect: { key: 'lives', value: 1 } }

/** Yesterday had winners, and their prizes are written down but not sent. */
async function owing() {
  const [ann, bob] = [wallet(), wallet()]
  const g = await k.game({ items: [hat], treasury: plan({ fees: fees({ prizes: 70, burn: 30 }), shop: { prizes: 100, events: 0, burn: 0 }, contests: [contest({ share: 20 })] }) }, { buyers: [ann, bob] })
  rounds.openRounds(g.id)
  k.played(g.id, ann, 900)
  k.played(g.id, bob, 500)
  k.nextDay()
  await rounds.finishRounds(g.id)
  expect(rewards(g.id).map((r) => [r.wallet, r.status])).toEqual([[ann, 'pending'], [bob, 'pending']])
  return { ...g, ann, bob }
}

test('the owner empties a treasury by hand: the books agree, prizes are shown as owed, and money that comes back pays them', async () => {
  const g = await owing()
  const safe = wallet()
  const all_ = await holds(g.id)
  demoSend(k.row(g.id).mint!, k.row(g.id).treasury, safe, all_)

  const send = vi.spyOn(chain(), 'payReward')
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
  await treasury.payPending()
  await k.walletFits(g.id)
  expect(L.treasury(g.id)).toMatchObject({ quote: 0n, coin: 0n })
  expect(rewards(g.id).map((r) => [r.status, r.waits])).toEqual([['pending', treasury.NO_COINS], ['pending', treasury.NO_COINS]])
  expect(lines(g.id)).toEqual([
    expect.stringMatching(/^The owner of this site moved [\d.]+ SOL and [\d,]+ RAIN out of the treasury by hand\.$/),
    expect.stringMatching(/^2 prizes \([\d,]+ RAIN\) cannot be paid right now/),
  ])
  expect(comingTo(k.row(g.id), g.ann)[0]!.needs).toMatch('does not hold enough coins right now')
  expect(k.games.gameDetail(k.row(g.id)).results[0]!.winners.map((w) => [w.paid, w.short])).toEqual([[false, true], [false, true]])
  expect(booksView()).toMatchObject({ short: [{ mint: k.row(g.id).mint, prizes: 2 }], byHand: [{ mint: k.row(g.id).mint, what: expect.stringMatching(/ out$/) }] })

  // It is not tried and logged again and again, and nothing else breaks either.
  for (let i = 0; i < 3; i++) { await rounds.finishRounds(g.id); await treasury.workPots(g.id); await treasury.payPending(); k.pass(HOUR) }
  expect(send).not.toHaveBeenCalled()
  expect(errors).not.toHaveBeenCalled()
  expect(lines(g.id)).toHaveLength(2)

  // The same amount comes back, in SOL and coins, and lies where it was before.
  demoSend(k.row(g.id).mint!, safe, k.row(g.id).treasury, all_)
  await treasury.payPending()
  expect(rewards(g.id).map((r) => r.status)).toEqual(['paid', 'paid'])
  expect(booksView().short).toEqual([])
  await k.walletFits(g.id)
})

test('when only SOL comes back, the winners get new coins for it first', async () => {
  const g = await owing()
  const safe = wallet()
  const had = await holds(g.id)
  demoSend(k.row(g.id).mint!, k.row(g.id).treasury, safe, had)
  await compareBooks(g.id)
  demoSend(k.row(g.id).mint!, safe, k.row(g.id).treasury, { quote: 3n * SOL })
  // The worker notices it within ten minutes.
  await comparePass()
  await treasury.workPots(g.id)
  await treasury.payPending()
  expect(rewards(g.id).map((r) => r.status)).toEqual(['paid', 'paid'])
  await k.walletFits(g.id)
})

test('taking only what nobody was promised leaves every prize as it is', async () => {
  const g = await owing()
  const [free, promised] = [treasury.free(g.id, 'burn').quote + treasury.free(g.id, 'prizes').quote, rewards(g.id).reduce((n, r) => n + BigInt(r.coin), 0n)]
  demoSend(k.row(g.id).mint!, k.row(g.id).treasury, wallet(), { quote: free, coin: (await holds(g.id)).coin - promised })
  await treasury.payPending()
  expect(rewards(g.id).map((r) => r.status)).toEqual(['paid', 'paid'])
  await k.walletFits(g.id)
})

test('a winner whom the owner paid by hand is not paid again', async () => {
  const g = await owing()
  const [first, second] = rewards(g.id)
  // A little more than the prize, as people do.
  demoSend(k.row(g.id).mint!, k.row(g.id).treasury, g.ann, { coin: BigInt(first!.coin) + 5n * UNIT })
  const before = await chain().coinBalance(g.ann, k.row(g.id).mint!)
  await treasury.payPending()
  expect(await chain().coinBalance(g.ann, k.row(g.id).mint!)).toBe(before)
  expect(rewards(g.id)).toMatchObject([{ status: 'paid', signature: expect.stringMatching(/^demo-sent:/) }, { id: second!.id }])
  expect(all(`SELECT kind, coin FROM ledger WHERE game_id = ? AND kind IN ('reward','by_hand') ORDER BY id`, g.id)[0]).toEqual({ kind: 'reward', coin: `-${first!.coin}` })
  await k.walletFits(g.id)
})

test('the prize of an event that is running shrinks to what is left', async () => {
  const [ann] = [wallet()]
  const g = await k.game({ treasury: plan({ fees: fees({ events: 100 }), contests: [] }) }, { buyers: [ann] })
  const e = creator.planEvent(k.row(g.id), g.creator, event(HOUR, 5 * HOUR, { share: 50 }))
  k.pass(HOUR)
  rounds.openRounds(g.id)
  const set = BigInt(get<{ quote: string }>('SELECT quote FROM rounds WHERE id = ?', e.id)!.quote)
  // What nobody was promised goes first.
  demoSend(k.row(g.id).mint!, k.row(g.id).treasury, wallet(), { quote: treasury.free(g.id, 'events').quote })
  await compareBooks(g.id, true)
  expect(get('SELECT quote FROM rounds WHERE id = ?', e.id)).toEqual({ quote: String(set) })
  demoSend(k.row(g.id).mint!, k.row(g.id).treasury, wallet(), { quote: set / 2n })
  await compareBooks(g.id, true)
  expect(BigInt(get<{ quote: string }>('SELECT quote FROM rounds WHERE id = ?', e.id)!.quote)).toBe(set - set / 2n)
  expect(lines(g.id).at(-1)).toBe('The treasury holds less than what was set aside for “Boss weekend”, so its prize is smaller now.')
  k.played(g.id, ann, 100, { event: e.id })
  k.pass(DAY)
  await rounds.finishRounds(g.id)
  await treasury.payPending()
  expect(rewards(g.id).map((r) => r.status)).toEqual(['paid'])
  await k.walletFits(g.id)
})

test('a payment for an item that nobody confirmed still delivers it, once, and only for an offer this site made', async () => {
  const ann = wallet()
  const g = await k.game({ items: [hat] }, { buyers: [ann] })
  const row = k.row(g.id)
  const things = () => all<{ id: string; wallet: string; item_id: string; coin: string }>('SELECT id, wallet, item_id, coin FROM purchases WHERE game_id = ?', g.id)
  // Ann pays and closes the page at once.
  const { signable, price } = await preparePurchase(row, ann, 'hat')
  await chain().settle(signable.intent, `demo:${signable.intent}`)
  expect(things()).toEqual([])
  await compareBooks(g.id, true)
  expect(things()).toEqual([{ id: signable.intent, wallet: ann, item_id: 'hat', coin: price }])
  await k.launch.settleIntent(signable.intent, `demo:${signable.intent}`, ann)
  await compareBooks(g.id, true)
  expect(things()).toHaveLength(1)

  // The same words on a second payment, or made up words, bring coins and no item.
  const offer = { id: signable.intent, mint: row.mint!, wallet: ann, item: 'hat', coin: BigInt(price) }
  for (const memo of [offerMemo(offer), `${offer.id} hat ${'x'.repeat(20)}`, `abc hat`, 'reward:nonsense']) demoSend(row.mint!, ann, row.treasury, { coin: offer.coin }, memo)
  const before = L.treasury(g.id).coin
  await compareBooks(g.id, true)
  expect(things()).toHaveLength(1)
  expect(L.treasury(g.id).coin).toBe(before + 4n * offer.coin)
  expect(offerOf(offerMemo(offer), offer)).toEqual(offer)
  for (const other of [{ coin: 1n }, { wallet: wallet() }, { mint: wallet() }]) expect(offerOf(offerMemo(offer), { ...offer, ...other })).toBeNull()
  await k.walletFits(g.id)
})

test('dust and transfers of our own tools are left alone, a real gift is divided by the plan', async () => {
  const g = await k.game({ treasury: plan({ fees: fees({ prizes: 60, burn: 40 }), contests: [] }) })
  const row = k.row(g.id)
  const before = L.pots(g.id)
  demoSend(row.mint!, wallet(), row.treasury, { quote: 999n })
  demoSend(row.mint!, wallet(), row.treasury, { quote: SOL }, `moved:${g.id}`)
  await compareBooks(g.id, true)
  expect(L.pots(g.id)).toEqual(before)
  demoSend(row.mint!, wallet(), row.treasury, { quote: SOL })
  await compareBooks(g.id, true)
  expect([L.pots(g.id).prizes.quote - before.prizes.quote, L.pots(g.id).burn.quote - before.burn.quote]).toEqual([600_000_000n, 400_000_000n])
  expect(lines(g.id)).toEqual(['Somebody sent 1 SOL to the treasury.'])
})

test('nothing is paid while the chain does not answer', async () => {
  const g = await owing()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const down = vi.spyOn(chain(), 'mentions').mockRejectedValue(new Error('no answer'))
  const [reward, burn, buy] = [vi.spyOn(chain(), 'payReward'), vi.spyOn(chain(), 'burn'), vi.spyOn(chain(), 'buyback')]
  await treasury.payPending()
  await expect(treasury.workPots(g.id)).rejects.toThrow('no answer')
  k.nextDay()
  k.played(g.id, g.ann, 5, { at: Date.now() - 2 * HOUR })
  await expect(rounds.finishRounds(g.id)).rejects.toThrow('no answer')
  expect([reward, burn, buy].map((s) => s.mock.calls.length)).toEqual([0, 0, 0])
  down.mockRestore()
  await rounds.finishRounds(g.id)
  await treasury.payPending()
  expect(rewards(g.id).filter((r) => r.status === 'paid').length).toBeGreaterThanOrEqual(2)
  await k.walletFits(g.id)
})

test('rules hear of a purchase that only the comparison found, or whose page closed too early, once each', async () => {
  const { noticePurchases } = await import('../src/lib/server/rulebook')
  const { economyOf } = await import('../src/lib/server/lookup')
  const ann = wallet()
  const thanks = rule({ id: 'thanks', when: { on: 'buy' }, then: [{ do: 'badge', name: 'Customer' }], limit: { times: 5, per: 'ever' } })
  const g = await k.game({ items: [hat], rules: [thanks] }, { buyers: [ann] })
  const row = () => k.row(g.id)
  const buy = async () => { const { signable, price } = await preparePurchase(row(), ann, 'hat'); await chain().settle(signable.intent, `demo:${signable.intent}`); return { id: signable.intent, price } }
  const badges = () => get<{ n: number }>(`SELECT COUNT(*) n FROM rule_hits WHERE game_id = ? AND wallet = ? AND ref LIKE 'buy:%' AND status IN ('counted','closed')`, g.id, ann)!.n

  await buy()
  await compareBooks(g.id, true)
  await noticePurchases()
  await noticePurchases()
  expect(badges()).toBe(1)
  // The page did it itself, so the worker has nothing to do.
  const { signable } = await preparePurchase(row(), ann, 'hat')
  await k.launch.settleIntent(signable.intent, `demo:${signable.intent}`, ann)
  await noticePurchases()
  expect(badges()).toBe(2)
  // A purchase from before there was such a rule brings nothing later on.
  k.run('UPDATE games SET economy = ? WHERE id = ?', JSON.stringify({ ...economyOf(row()), rules: [] }), g.id)
  await buy()
  await compareBooks(g.id, true)
  await noticePurchases()
  k.run('UPDATE games SET economy = ? WHERE id = ?', JSON.stringify({ ...economyOf(row()), rules: [thanks] }), g.id)
  await noticePurchases()
  expect(badges()).toBe(2)
})
