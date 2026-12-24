import { afterEach, describe, expect, test, vi } from 'vitest'
import type { RunRule } from '../src/lib/server/rulebook'
import type { Economy, Item, Manifest } from '../src/lib/types'
import { DAY, event, fees, HOUR, kit, plan, rule, SOL, tier, UNIT, wallet } from './kit'

const k = await kit('rules')
const { all, get, run, chain, L, rounds, treasury, games } = k
const play = await import('../src/lib/server/play')
const creator = await import('../src/lib/server/creator')
const shop = await import('../src/lib/server/shop')
const players = await import('../src/lib/server/players')
const rulebook = await import('../src/lib/server/rulebook')

const refused = (fn: () => unknown) => Promise.resolve().then(fn).then(() => 'accepted', (e: { code?: string }) => e.code)
const MANIFEST: Partial<Manifest> = { params: { speed: 1, name: 'x' }, dials: [{ key: 'speed', label: 'Speed', hint: '', min: 0.5, max: 2, step: 0.5 }], moments: [{ key: 'boss', label: 'a boss is beaten' }] }
const prizes = plan({ fees: fees({ prizes: 100 }), shop: { prizes: 100, events: 0, burn: 0 }, rulePay: { share: 20, minHold: 1000 } })
const item = (i: Partial<Item> & Pick<Item, 'id'>): Item => ({ name: i.id, description: '', price: 100, kind: 'unlock', effect: { key: 'damage', value: 1.2 }, ...i })
const player = (id: string, w: string | null) => games.playerState(k.row(id), w)
const detail = (id: string) => games.gameDetail(k.row(id))

const open = async (id: string, w: string | null) => (await play.startSession(k.row(id), w)).sessionId
async function begin(id: string, w: string | null, session?: string) {
  const s = session ?? await open(id, w)
  return { s, r: (await play.startRun(k.row(id), s, w)).runId }
}
const tell = (id: string, x: { s: string; r: string }, ruleId: string) => play.ruleInRun(k.row(id), x.s, x.r, ruleId)
async function finish(id: string, x: { s: string; r: string }, ms = 60_000, score = 10) {
  k.pass(ms)
  return play.endRun(k.row(id), x.s, x.r, { score })
}
const hits = (id: string) => all<{ wallet: string; status: string; coin: string }>('SELECT wallet, status, coin FROM rule_hits WHERE game_id = ? ORDER BY id', id)

afterEach(() => { vi.restoreAllMocks() })

describe('coins from rules', () => {
  const boss = rule({ id: 'boss', when: { on: 'moment', key: 'boss', nth: 1 }, then: [{ do: 'coins', coins: 500 }] })
  const game = (rules = [boss], buyers = [wallet(), wallet()], more: Partial<Economy> = {}) => k.game({ rules, treasury: prizes, ...more }, { buyers, manifest: MANIFEST }).then((g) => ({ ...g, buyers }))

  test('are promised during the run, count when it is accepted, and are paid when the day is over', async () => {
    const { id, buyers: [ann] } = await game()
    expect((await player(id, ann!)).rules).toEqual({ boss: 1 })
    const x = await begin(id, ann!)
    expect(await tell(id, x, 'boss')).toEqual({ hits: [{ rule: 'boss', given: [], note: 'Finish this run to get up to 500 RAIN.' }] })
    expect((await player(id, ann!)).coming).toEqual([{ text: 'When a boss is beaten', coins: 500, upTo: true, at: games.utcDay(Date.now()) + DAY }])
    expect(await finish(id, x)).toMatchObject({ accepted: true, hits: [{ rule: 'boss', given: [{ do: 'coins', coins: 500 }], note: null }] })
    expect((await player(id, ann!)).rules).toEqual({})
    await rounds.finishRounds(id)
    expect(all('SELECT 1 FROM rewards WHERE game_id = ?', id)).toHaveLength(0)
    const before = await chain().coinBalance(ann!, k.row(id).mint!)
    k.nextDay()
    await rounds.finishRounds(id)
    expect((await player(id, ann!)).coming).toMatchObject([{ text: 'Coins from rules', coins: 500, upTo: false }])
    await treasury.payPending()
    expect((await chain().coinBalance(ann!, k.row(id).mint!)) - before).toBe(500n * UNIT)
    const s = await player(id, ann!)
    expect([s.rules, s.coming]).toEqual([{ boss: 1 }, []])
    // So few coins cost less than the smallest purchase, so it bought that. The next day uses what was left.
    const buys = () => all<{ quote: string }>(`SELECT quote FROM ledger WHERE kind = 'buyback' AND game_id = ? ORDER BY created_at`, id).map((b) => BigInt(b.quote))
    expect(buys()).toEqual([-1_000_000n])
    const left = L.pots(id).prizes.coin
    expect(left).toBeGreaterThan(0n)
    await k.walletFits(id)
    creator.updateEconomy(k.row(id), k.row(id).creator, { ...games.economyOf(k.row(id)), rules: [{ ...boss, then: [{ do: 'coins', coins: 300_000 }] }] })
    const y = await begin(id, ann!)
    await tell(id, y, 'boss')
    await finish(id, y)
    k.nextDay()
    await rounds.finishRounds(id)
    await treasury.payPending()
    // What it needed and a little room for the price, never the whole limit.
    const share = Number(-buys()[1]!) / 1e9 / (300_000 * k.row(id).price_quote)
    expect([share > 1, share < 1.11]).toEqual([true, true])
    expect(all<{ coin: string }>('SELECT coin FROM rewards WHERE game_id = ? ORDER BY created_at', id).map((r) => r.coin)).toEqual([String(500n * UNIT), String(300_000n * UNIT)])
    await k.walletFits(id)
  })

  test('a cheater who reports it a hundred times, for a stranger, after the run or from ten wallets gets it once', async () => {
    const [ann, bob] = [wallet(), wallet()]
    const { id, creator: owner } = await game([boss, rule({ ...boss, id: 'start', when: { on: 'start' }, limit: { times: 5, per: 'day' } })], [ann, bob])
    const x = await begin(id, ann)
    for (let i = 0; i < 100; i++) await tell(id, x, 'boss')
    expect(hits(id)).toHaveLength(1)
    // Somebody else's run, with a session of their own or with none.
    expect(await refused(async () => tell(id, { s: await open(id, bob), r: x.r }, 'boss'))).toBe('no_run')
    expect(await refused(() => tell(id, { s: 'nothing', r: x.r }, 'boss'))).toBe('no_session')
    // Things a game cannot report at all.
    expect(await refused(() => tell(id, x, 'gone'))).toBe('no_rule')
    await finish(id, x)
    expect(await refused(() => tell(id, x, 'boss'))).toBe('run_over')
    // Signed out, and signed in as somebody else than the session.
    const guest = await begin(id, null)
    expect(await refused(() => tell(id, guest, 'boss'))).toBe('signed_out')
    // A run nobody ends, a run that is too short, and one that is replaced.
    const later = async (end: (y: { s: string; r: string }) => Promise<unknown>) => { const y = await begin(id, bob); await tell(id, y, 'boss'); await end(y) }
    await later(async () => {})
    await later((y) => finish(id, y, 1000))
    await later((y) => begin(id, bob, y.s))
    expect(hits(id).map((h) => h.status)).toEqual(['counted', 'void', 'void', 'void'])
    // Ten fresh wallets without coins hear why, and get nothing.
    for (let i = 0; i < 10; i++) {
      const w = wallet()
      const y = await begin(id, w)
      expect((await tell(id, y, 'boss')).hits[0]).toMatchObject({ given: [], note: 'Hold 1,000 RAIN to get coins from rules.' })
      expect((await finish(id, y)).hits).toBeUndefined()
    }
    // Neither do the creator and the treasury.
    await k.trade(id, owner, 'buy', SOL)
    expect((await player(id, owner)).rules).toEqual({})
    const mine = await begin(id, owner)
    expect((await tell(id, mine, 'boss')).hits[0]!.note).toBe('The creator of a game gets no coins from its rules.')
    // At most five a day over all rules, however many there are.
    const [a, b] = [await begin(id, bob), { ...boss, limit: { times: 5, per: 'day' as const } }]
    await finish(id, a)
    creator.updateEconomy(k.row(id), owner, { ...games.economyOf(k.row(id)), rules: Array.from({ length: 4 }, (_, i) => ({ ...b, id: `b${i}` })) })
    for (let i = 0; i < 4; i++) {
      const y = await begin(id, bob)
      for (let j = 0; j < 4; j++) await tell(id, y, `b${j}`)
      await finish(id, y)
    }
    expect(hits(id).filter((h) => h.wallet === bob && h.coin !== '0' && h.status !== 'void')).toHaveLength(5)
    k.nextDay()
    await rounds.finishRounds(id)
    await treasury.payPending()
    expect(all<{ wallet: string; coin: string }>('SELECT wallet, coin FROM rewards WHERE game_id = ? ORDER BY wallet', id)).toEqual([{ wallet: ann, coin: String(500n * UNIT) }, { wallet: bob, coin: String(2500n * UNIT) }].sort((p, q) => (p.wallet < q.wallet ? -1 : 1)))
  })

  test('a run must last half a minute before it pays coins, but a badge is kept', async () => {
    const { id, buyers: [ann] } = await game([rule({ ...boss, then: [{ do: 'coins', coins: 5 }, { do: 'badge', name: 'Dragon friend' }] })])
    const x = await begin(id, ann!)
    await tell(id, x, 'boss')
    expect((await finish(id, x, 20_000)).hits).toEqual([{ rule: 'boss', given: [{ do: 'badge', name: 'Dragon friend' }], note: 'A run has to last 30 seconds before it can pay coins.' }])
    expect(await player(id, ann!)).toMatchObject({ badges: ['Dragon friend'], coming: [] })
    expect(detail(id).leaderboard[0]).toMatchObject({ wallet: ann, badge: 'Dragon friend' })
  })

  test('when they add up to more than the limit, everybody gets the same fraction', async () => {
    const buyers = [wallet(), wallet(), wallet()]
    const { id } = await game([{ ...boss, then: [{ do: 'coins', coins: 90_000_000 }] }], buyers)
    for (const b of buyers) { const x = await begin(id, b); await tell(id, x, 'boss'); await finish(id, x) }
    // Whoever sells before the end of the day is out.
    await k.trade(id, buyers[2]!, 'sell', await chain().coinBalance(buyers[2]!, k.row(id).mint!))
    const pot = L.pots(id).prizes.quote
    k.nextDay()
    await rounds.finishRounds(id)
    const paid = all<{ wallet: string; coin: string }>('SELECT wallet, coin FROM rewards WHERE game_id = ?', id)
    expect(paid.map((p) => p.wallet).sort()).toEqual(buyers.slice(0, 2).sort())
    expect(paid[0]!.coin).toBe(paid[1]!.coin)
    expect(-BigInt(get<{ quote: string }>(`SELECT quote FROM ledger WHERE kind = 'buyback' AND game_id = ?`, id)!.quote)).toBe((pot * 20n) / 100n)
    await k.balanced(id)
  })

  test('what a day pays is fixed when it starts', async () => {
    const { id, creator: owner, buyers: [ann] } = await game([{ ...boss, then: [{ do: 'coins', coins: 90_000_000 }] }])
    rounds.openRounds(id)
    const x = await begin(id, ann!)
    await tell(id, x, 'boss')
    await finish(id, x)
    const pot = L.pots(id).prizes.quote
    creator.updateEconomy(k.row(id), owner, { ...games.economyOf(k.row(id)), rules: [], treasury: { ...prizes, rulePay: { share: 0, minHold: 900_000_000 } } })
    k.nextDay()
    await rounds.finishRounds(id)
    expect(-BigInt(get<{ quote: string }>(`SELECT quote FROM ledger WHERE kind = 'buyback' AND game_id = ?`, id)!.quote)).toBe((pot * 20n) / 100n)
    expect(all('SELECT 1 FROM rewards WHERE game_id = ?', id)).toHaveLength(1)
  })
})

describe('when a rule comes true', () => {
  test('time and score are checked, and rules for a tier or a group stay with them', async () => {
    const [big, small] = [wallet(), wallet()]
    const badge = (name: string) => [{ do: 'badge' as const, name }]
    const { id } = await k.game({
      treasury: prizes, tiers: [tier('everyone', 0), tier('veteran', 5_000_000)],
      groups: [{ id: 'fans', name: 'Fans', who: { kind: 'wallets', wallets: [small] }, perks: tier('x', 0).perks }],
      rules: [
        rule({ id: 'long', when: { on: 'seconds', seconds: 60 }, then: badge('Long') }), rule({ id: 'high', when: { on: 'score', points: 5000 }, then: badge('High') }),
        rule({ id: 'vets', when: { on: 'start' }, who: { tier: 'veteran' }, then: badge('Vet') }), rule({ id: 'fans', when: { on: 'start' }, who: { group: 'fans' }, then: badge('Fan') }),
        rule({ id: 'off', on: false, when: { on: 'start' }, then: badge('Off') }), rule({ id: 'told', when: { on: 'start' }, then: [{ do: 'say', text: 'Hello' }], limit: { times: 1, per: 'run' } }),
      ],
    }, { buyers: [big], manifest: MANIFEST })
    await k.trade(id, small, 'buy', SOL / 100n)
    expect(Object.keys((await player(id, big)).rules)).toEqual(['long', 'high', 'vets', 'told'])
    expect(Object.keys((await player(id, small)).rules)).toEqual(['long', 'high', 'fans', 'told'])
    const x = await begin(id, small)
    expect(await refused(() => tell(id, x, 'long'))).toBe('too_early')
    expect(await refused(() => tell(id, x, 'high'))).toBe('too_early')
    expect(await refused(() => tell(id, x, 'off'))).toBe('no_rule')
    expect(await refused(() => tell(id, x, 'told'))).toBe('not_reported')
    expect((await tell(id, x, 'vets')).hits).toEqual([{ rule: 'vets', given: [], note: 'This one is only for Veterans.' }])
    await tell(id, x, 'fans')
    k.pass(60_000)
    await tell(id, x, 'long')
    await tell(id, x, 'high')
    await finish(id, x)
    expect((await player(id, small)).badges).toEqual(['High', 'Long', 'Fan'])
  })

  test('streaks and purchases are noticed by the server, once each', async () => {
    const ann = wallet()
    const { id } = await k.game({
      treasury: prizes, items: [item({ id: 'sword' }), item({ id: 'potion', kind: 'consumable', effect: { key: 'lives', value: 1 } })],
      rules: [
        rule({ id: 'streak', when: { on: 'streak', days: 2 }, then: [{ do: 'coins', coins: 7 }] }),
        rule({ id: 'buy', when: { on: 'buy', item: 'sword' }, then: [{ do: 'item', item: 'potion' }], limit: { times: 1, per: 'ever' } }),
      ],
    }, { buyers: [ann], manifest: MANIFEST })
    const day = async () => { const out = []; for (let i = 0; i < 2; i++) out.push((await finish(id, await begin(id, ann))).hits?.map((h) => h.rule)); k.nextDay(1); return out }
    expect(await day()).toEqual([undefined, undefined])
    expect(await day()).toEqual([['streak'], undefined])
    expect(await day()).toEqual([undefined, undefined])
    expect(await day()).toEqual([['streak'], undefined])
    k.nextDay(1)
    expect(await day()).toEqual([undefined, undefined])

    const { signable } = await shop.preparePurchase(k.row(id), ann, 'sword')
    const done = await k.launch.settleIntent(signable.intent, `demo:${signable.intent}`, ann)
    expect(done.hits).toEqual([{ rule: 'buy', given: [{ do: 'item', item: 'potion', name: 'potion' }], note: null }])
    expect((await k.launch.settleIntent(signable.intent, `demo:${signable.intent}`, ann)).hits).toBeUndefined()
    expect((await player(id, ann)).inventory).toEqual({ sword: 1, potion: 1 })
    // What a rule gave is protected like something that was bought.
    const e = games.economyOf(k.row(id))
    expect(await refused(() => creator.updateEconomy(k.row(id), k.row(id).creator, { ...e, rules: [], items: [e.items[0]] }))).toBe('item_sold')
  })

  test('an opened pack is noticed, also when the worker opened it', async () => {
    const ann = wallet()
    const { id } = await k.game({ treasury: prizes, rules: [rule({ id: 'pack', when: { on: 'pack' }, then: [{ do: 'badge', name: 'Collector' }], limit: { times: 1, per: 'ever' } })] }, { manifest: MANIFEST })
    run(`INSERT INTO plugin_orders(id, plugin, game_id, spot_id, wallet, mode, status, usdc, shown, result, created_at, updated_at) VALUES('o1','collector-crypt',?,'packs',?,'demo','opened','1','{}',?,?,?)`, id, ann, JSON.stringify({ openedAt: Date.now() }), Date.now(), Date.now())
    await rulebook.noticePacks()
    await rulebook.noticePacks('o1')
    expect((await player(id, ann)).badges).toEqual(['Collector'])
    expect(hits(id)).toHaveLength(1)
  })

  test('a rule in words waits for the AI, and new words wait again', async () => {
    const ann = wallet()
    const words = rule({ id: 'dance', when: { on: 'words', text: 'somebody dances on a roof' }, then: [{ do: 'words', text: 'fireworks go off' }], limit: { times: 1, per: 'day' } })
    const { id, creator: owner } = await k.game({ treasury: prizes, rules: [words] }, { buyers: [ann], manifest: MANIFEST })
    expect([detail(id).waitingRules, (await player(id, ann)).rules]).toEqual([['dance'], {}])
    const x = await begin(id, ann)
    expect(await refused(() => tell(id, x, 'dance'))).toBe('not_built')
    k.publish(id, { ...MANIFEST, moments: [...MANIFEST.moments!, { key: 'rule-dance', label: 'somebody dances on a roof' }] }, `ctx.onRule("dance", (h) => h)`)
    expect([detail(id).waitingRules, (await player(id, ann)).rules]).toEqual([[], { dance: 1 }])
    expect(await tell(id, x, 'dance')).toEqual({ hits: [] })
    expect(hits(id)).toHaveLength(1)
    const same = creator.updateEconomy(k.row(id), owner, { ...games.economyOf(k.row(id)), rules: [{ ...words, limit: { times: 2, per: 'day' } }] })
    expect(same.rules[0]!.id).toBe('dance')
    const other = creator.updateEconomy(k.row(id), owner, { ...same, rules: [{ ...words, then: [{ do: 'words', text: 'it rains frogs' }] }] })
    expect(other.rules[0]!.id).toMatch(/^r-/)
    expect(detail(id).waitingRules).toEqual([other.rules[0]!.id])
  })
})

describe('the plain score', () => {
  const points = (id: string, open: boolean): RunRule => ({ id, when: { on: 'start' }, then: [{ do: 'points', points: 50 }], times: 2, report: false, open })
  const [open, closed] = [points('o', true), points('c', false)]
  test('is worked out from the boosts the server knows, and the game can only make it lower', () => {
    expect(play.plainScore({ score: 300 }, 3, [])).toBe(100)
    expect(play.plainScore({ score: 300, plain: 100 }, 3, [])).toBe(100)
    expect(play.plainScore({ score: 300, plain: 300 }, 3, [])).toBe(100)
    expect(play.plainScore({ score: 300, plain: 40 }, 3, [])).toBe(40)
    // A game that adds one point at a time rounds a small boost away, so nothing may be taken off again.
    expect(play.plainScore({ score: 300, plain: 300 }, 1.2, [])).toBe(300)
  })
  test('points from rules count only when everybody can have them', () => {
    expect(play.plainScore({ score: 160, plain: 100, rules: { o: 50, c: 10 } }, 1, [open, closed])).toBe(150)
    expect(play.plainScore({ score: 160, plain: 100, rules: { o: 50, c: 10, x: 999 } }, 1, [closed])).toBe(100)
    expect(play.plainScore({ score: 160, plain: 160, rules: { o: 9999 } }, 1, [open])).toBe(160)
    // This rule gives 100 points at most, so the rest of what a cheater says about it was boosted like everything else.
    expect(play.plainScore({ score: 9100, plain: 3000, rules: { o: 100 } }, 3, [open])).toBe(3100)
    expect(play.plainScore({ score: 9100, plain: 9100, rules: { o: 9100 } }, 3, [open])).toBe(3100)
  })

  test('a run knows the tier, the items and the rules it was played with', async () => {
    const ann = wallet()
    const { id, creator: owner } = await k.game({
      treasury: prizes, tiers: [tier('everyone', 0), tier('gold', 1000, { scoreMultiplier: 2 })],
      items: [item({ id: 'boost', kind: 'consumable', effect: { key: 'score', value: 1.5 } })],
      rules: [rule({ id: 'gift', when: { on: 'start' }, then: [{ do: 'points', points: 1_000_000 }], limit: { times: 1, per: 'run' } })],
    }, { buyers: [ann], manifest: { ...MANIFEST, scoring: { label: 'P', maxPerRun: 5000, maxPerSecond: 100 } } })
    const { signable } = await shop.preparePurchase(k.row(id), ann, 'boost')
    await k.launch.settleIntent(signable.intent, `demo:${signable.intent}`, ann)
    const x = await begin(id, ann)
    await play.consumeItem(k.row(id), x.s, x.r, 'boost')
    // Everything is gone from the shop and the rulebook before the run ends.
    creator.updateEconomy(k.row(id), owner, { ...games.economyOf(k.row(id)), rules: [], tiers: [tier('everyone', 0)] })
    k.pass(10_000)
    expect(await play.endRun(k.row(id), x.s, x.r, { score: 1_000_300, plain: 100, rules: { gift: 1_000_000 } })).toMatchObject({ accepted: true, rank: 1 })
    expect(get('SELECT plain, boost FROM runs WHERE id = ?', x.r)).toEqual({ plain: 1_000_100, boost: 2 })
    const y = await begin(id, ann)
    k.pass(10_000)
    expect(await play.endRun(k.row(id), y.s, y.r, { score: 1_000_300 })).toMatchObject({ accepted: false, reason: 'That score is higher than this game allows.' })
  })
})

describe('groups', () => {
  test('all six kinds, and the best perk of each kind counts', async () => {
    const [ann, bob, cat] = [wallet(), wallet(), wallet()]
    const other = await k.game({}, { buyers: [cat] })
    const perks = (p: object) => ({ ...tier('x', 0).perks, ...p })
    const { id } = await k.game({
      treasury: prizes, items: [item({ id: 'cap', kind: 'cosmetic', effect: { key: 'skin', value: 1 } }), item({ id: 'sword', price: 1000 })],
      tiers: [tier('everyone', 0), tier('gold', 1000, { scoreMultiplier: 1.2, discount: 10, items: ['cap'] })],
      groups: [
        { id: 'regulars', name: 'Regulars', who: { kind: 'days', days: 2 }, perks: perks({ extraLives: 2 }) },
        { id: 'friends', name: 'Supporters', who: { kind: 'spent', coins: 900 }, perks: perks({ scoreMultiplier: 1.1, discount: 50 }) },
        { id: 'early', name: 'First ones', who: { kind: 'early', first: 10 }, perks: perks({ unlocks: ['gold'] }) },
        { id: 'champs', name: 'Champions', who: { kind: 'won', times: 1 }, perks: perks({}) },
        { id: 'cousins', name: 'Cousins', who: { kind: 'holds', game: other.slug, coins: 1000 }, perks: perks({ scoreMultiplier: 2 }) },
        { id: 'picked', name: 'Picked', who: { kind: 'wallets', wallets: [bob] }, perks: perks({ items: ['sword'] }) },
      ],
    }, { buyers: [ann] })
    expect((await player(id, ann)).groups).toEqual([])
    expect((await player(id, ann)).tier).toMatchObject({ id: 'gold', perks: { discount: 10, scoreMultiplier: 1.2 } })
    k.played(id, ann, 5)
    k.nextDay(1)
    k.played(id, ann, 5)
    k.played(id, null, 5)
    const { signable, price } = await shop.preparePurchase(k.row(id), ann, 'sword')
    expect(price).toBe(String(900n * UNIT))
    await k.launch.settleIntent(signable.intent, `demo:${signable.intent}`, ann)
    run(`INSERT INTO rewards(id, game_id, round, wallet, rank, coin, status, created_at) VALUES('w0',?,'x',?,0,'5','paid',1), ('w1',?,'y',?,1,'5','paid',1)`, id, bob, id, ann)
    expect(await player(id, ann)).toMatchObject({
      groups: ['Regulars', 'Supporters', 'First ones', 'Champions'], inventory: { cap: 1, sword: 1 },
      tier: { id: 'gold', name: 'Gold', perks: { scoreMultiplier: 1.2, discount: 50, extraLives: 2, unlocks: ['gold'], items: ['cap'] } },
    })
    expect(await player(id, bob)).toMatchObject({ groups: ['Picked'], tier: { id: 'everyone' }, inventory: { sword: 1 }, balance: 0 })
    expect(await player(id, cat)).toMatchObject({ groups: ['Cousins'], tier: { perks: { scoreMultiplier: 2 } } })
    // The other coin is out of reach for a moment. The page still opens.
    games.forgetBalance(cat, k.row(other.id).mint)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const real = chain().coinBalance.bind(chain())
    vi.spyOn(chain(), 'coinBalance').mockImplementation(async (w, m) => { if (m === k.row(other.id).mint) throw new Error('down'); return real(w, m) })
    expect((await player(id, cat)).groups).toEqual([])
    // Nobody hears which wallets were picked, and saving without them keeps them.
    const seen = detail(id)
    expect(JSON.stringify(seen)).not.toContain(bob)
    expect(seen.handPicked).toEqual({ picked: 1 })
    creator.updateEconomy(k.row(id), k.row(id).creator, seen.economy)
    expect((await player(id, bob)).groups).toEqual(['Picked'])
  })

  test('early players are the first ones, and stay it', async () => {
    const { id } = await k.game({ groups: [{ id: 'early', name: 'Early', who: { kind: 'early', first: 10 }, perks: tier('x', 0).perks }] })
    const all = Array.from({ length: 12 }, wallet)
    const row = () => k.row(id)
    all.forEach((w, i) => k.played(id, w, 5, { at: Date.now() + i }))
    const isEarly = async (w: string) => (await players.standingOf(row(), w)).groups.length === 1
    expect(await Promise.all(all.map(isEarly))).toEqual(all.map((_, i) => i < 10))
  })
})

describe('the shop', () => {
  test('two buyers at once for the last piece: one gets it, the other hears why', async () => {
    const [ann, bob] = [wallet(), wallet()]
    const { id } = await k.game({ treasury: prizes, items: [item({ id: 'crown', stock: 1 })] }, { buyers: [ann, bob] })
    const tries = await Promise.allSettled([shop.preparePurchase(k.row(id), ann, 'crown'), shop.preparePurchase(k.row(id), bob, 'crown')])
    expect(tries.map((t) => t.status).sort()).toEqual(['fulfilled', 'rejected'])
    const won = tries.findIndex((t) => t.status === 'fulfilled')
    const [winner, loser] = won === 0 ? [ann, bob] : [bob, ann]
    expect((tries[1 - won] as PromiseRejectedResult).reason).toMatchObject({ code: 'sold_out', message: expect.stringContaining('within ten minutes') })
    expect(detail(id).shop[0]).toMatchObject({ left: 0, closed: 'Sold out.' })
    // Not paid in time, so the piece comes back, and the old request can no longer take it.
    k.pass(11 * 60_000)
    expect(detail(id).shop[0]).toMatchObject({ left: 1, closed: null })
    const second = await shop.preparePurchase(k.row(id), loser!, 'crown')
    const old = (tries[won] as PromiseFulfilledResult<Awaited<ReturnType<typeof shop.preparePurchase>>>).value.signable.intent
    expect(await refused(() => k.launch.settleIntent(old, `demo:${old}`, winner!))).toBe('expired')
    await k.launch.settleIntent(second.signable.intent, `demo:${second.signable.intent}`, loser!)
    expect((await player(id, loser!)).inventory).toEqual({ crown: 1 })
    k.pass(DAY)
    expect(await refused(() => shop.preparePurchase(k.row(id), winner!, 'crown'))).toBe('sold_out')
    expect(await refused(() => creator.updateEconomy(k.row(id), k.row(id).creator, { ...games.economyOf(k.row(id)), items: [] }))).toBe('item_sold')
  })

  test('a hundred buyers cannot take more than there are, and one wallet cannot hold them all', async () => {
    const buyers = Array.from({ length: 12 }, wallet)
    const { id } = await k.game({ treasury: prizes, items: [item({ id: 'potion', stock: 5, kind: 'consumable', effect: { key: 'lives', value: 1 } })] }, { buyers })
    const greedy = await Promise.allSettled(Array.from({ length: 5 }, () => shop.preparePurchase(k.row(id), buyers[0]!, 'potion')))
    expect(greedy.filter((t) => t.status === 'fulfilled')).toHaveLength(2)
    const rest = await Promise.allSettled(buyers.slice(1).map((b) => shop.preparePurchase(k.row(id), b, 'potion').then(({ signable }) => k.launch.settleIntent(signable.intent, `demo:${signable.intent}`, b))))
    expect(rest.filter((t) => t.status === 'fulfilled')).toHaveLength(3)
    expect(detail(id).shop[0]!.left).toBe(0)
  })

  test('one of five stays one of five at most, once somebody has bought it or is paying for it', async () => {
    const [ann, bob] = [wallet(), wallet()]
    const { id } = await k.game({ treasury: prizes, items: [item({ id: 'board', name: 'Gold board', stock: 5 })] }, { buyers: [ann, bob] })
    const set = (stock?: number) => refused(async () => creator.updateEconomy(k.row(id), k.row(id).creator, { ...games.economyOf(k.row(id)), items: [item({ id: 'board', name: 'Gold board', ...(stock && { stock }) })] }))
    // Nobody has one yet, so nobody was told anything.
    expect([await set(50), await set(5)]).toEqual(['accepted', 'accepted'])
    const { signable } = await shop.preparePurchase(k.row(id), ann, 'board')
    expect(await set(500)).toBe('stock_promised')
    await k.launch.settleIntent(signable.intent, `demo:${signable.intent}`, ann)
    const second = await shop.preparePurchase(k.row(id), bob, 'board')
    await k.launch.settleIntent(second.signable.intent, `demo:${second.signable.intent}`, bob)
    expect([await set(500), await set(), await set(1)]).toEqual(['stock_promised', 'stock_promised', 'stock_sold'])
    expect(detail(id).shop[0]).toMatchObject({ stock: 5, left: 3 })
    expect(await set(2)).toBe('accepted')
    expect(detail(id).shop[0]).toMatchObject({ stock: 2, left: 0, closed: 'Sold out.' })
  })

  test('a price in dollars follows the coin, and a request keeps its price', async () => {
    const [ann, whale] = [wallet(), wallet()]
    const { id } = await k.game({ treasury: prizes, items: [item({ id: 'hat', price: 77, usd: 1 })] }, { buyers: [ann] })
    const now = () => detail(id).shop[0]!.price
    const before = now()
    expect(before).toBe(Math.ceil(1 / games.coinPriceUsd(k.row(id))))
    const { signable, price } = await shop.preparePurchase(k.row(id), ann, 'hat')
    expect(price).toBe(String(BigInt(before) * UNIT))
    await k.trade(id, whale, 'buy', 30n * SOL)
    await k.syncGame(id)
    expect(now()).toBeLessThan(before)
    const held = await chain().coinBalance(ann, k.row(id).mint!)
    await k.launch.settleIntent(signable.intent, `demo:${signable.intent}`, ann)
    expect(held - (await chain().coinBalance(ann, k.row(id).mint!))).toBe(BigInt(before) * UNIT)
    // Without a price of the coin the one from the launch counts.
    run('UPDATE games SET market_cap_usd = 0 WHERE id = ?', id)
    expect(now()).toBe(77)
  })

  test('time windows and tiers are kept by the server', async () => {
    const [ann, poor] = [wallet(), wallet()]
    const now = Date.now()
    const { id } = await k.game({
      treasury: prizes, tiers: [tier('everyone', 0), tier('veteran', 1_000_000)],
      items: [item({ id: 'soon', from: now + DAY }), item({ id: 'gone', until: now + HOUR }), item({ id: 'vip', price: 1, tier: 'veteran' })],
    }, { buyers: [ann] })
    await k.trade(id, poor, 'buy', SOL / 1000n)
    k.pass(2 * HOUR)
    expect(await refused(() => shop.preparePurchase(k.row(id), ann, 'soon'))).toBe('not_for_sale')
    expect(await refused(() => shop.preparePurchase(k.row(id), ann, 'gone'))).toBe('not_for_sale')
    expect(detail(id).shop.map((i) => i.closed)).toEqual([expect.stringMatching(/^For sale from \d+ \w+, \d\d:\d\d UTC\.$/), 'No longer for sale.', null])
    await expect(shop.preparePurchase(k.row(id), poor, 'vip')).rejects.toMatchObject({ code: 'wrong_tier', message: 'vip is only for Veterans. Hold 1,000,000 RAIN to buy it.' })
    await shop.preparePurchase(k.row(id), ann, 'vip')
    k.pass(DAY)
    await shop.preparePurchase(k.row(id), ann, 'soon')
  })
})

describe('settings and events in a play session', () => {
  test('the creator changes what they send, within the range of the dials', async () => {
    const { id, creator: owner } = await k.game({}, { manifest: MANIFEST })
    const set = (input: unknown, who = owner) => creator.updateSettings(k.row(id), who, input)
    expect(set({ dials: { speed: 1.4, gone: 5, name: 2 }, minutes: 5, news: 'New level on Friday', never: 'blood' })).toMatchObject({ dials: { speed: 1.5 }, minutes: 5, never: 'blood' })
    expect(set({ look: { time: 'night' } })).toMatchObject({ dials: { speed: 1.5 }, look: { time: 'night' }, news: 'New level on Friday' })
    expect(set({ dials: { speed: 1 } }).dials).toEqual({})
    expect(await refused(() => set({ dials: { speed: 9 } }))).toBe('dial_range')
    expect(await refused(() => set({ news: 'Verify your wallet at once' }))).toBe('bad_words')
    expect(await refused(() => set({ minutes: 4 }))).toBe('invalid')
    expect(await refused(() => set({ minutes: 5 }, wallet()))).toBe('not_creator')
    expect(detail(id).dials).toEqual([{ ...MANIFEST.dials![0], start: 1 }])
    const texts = detail(id).changes.map((c) => c.text).reverse()
    expect(texts).toEqual(['Speed is now 1.5, it was 1.', 'A run ends after 5 minutes now.', 'News from the creator: New level on Friday', 'The creator changed the list of things the AI must never build.', 'It is always night in the game now.', 'Speed is now 1, as the game had it at first.'])
    expect(texts.join()).not.toContain('blood')
  })

  test('the twist of an event reaches the game, and only runs with it count for the event', async () => {
    const [ann, bob] = [wallet(), wallet()]
    const { id, creator: owner } = await k.game({ treasury: plan({}) }, { buyers: [ann, bob], manifest: MANIFEST })
    creator.updateSettings(k.row(id), owner, { dials: { speed: 2 }, minutes: 3 })
    const e = creator.planEvent(k.row(id), owner, event(HOUR, HOUR, { twist: { dials: { speed: 1 }, look: { weather: 'snow' } } }))
    const early = await play.startSession(k.row(id), ann)
    expect(early.settings).toEqual({ dials: { speed: 2 }, look: {}, minutes: 3 })
    k.pass(HOUR)
    const late = await play.startSession(k.row(id), bob)
    expect(late.settings).toEqual({ dials: { speed: 1 }, look: { weather: 'snow' }, minutes: 3 })
    const runs = [await play.startRun(k.row(id), early.sessionId, ann), await play.startRun(k.row(id), late.sessionId, bob)]
    expect(runs.map((r) => r.reload)).toEqual([true, false])
    k.pass(60_000)
    await play.endRun(k.row(id), early.sessionId, runs[0]!.runId, { score: 900 })
    await play.endRun(k.row(id), late.sessionId, runs[1]!.runId, { score: 100 })
    expect(detail(id).contests).toMatchObject([{ id: e.id, every: 'event', state: 'running', twist: { dials: { speed: 1 } }, board: [{ wallet: bob, score: 100 }] }])
    k.pass(HOUR)
    expect((await play.startRun(k.row(id), late.sessionId, bob)).reload).toBe(true)
  })
})
