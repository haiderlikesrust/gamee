import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Economy, Group, Then } from '../src/lib/types'
import { contest, fees, kit, plan, rule, UNIT, wallet } from './kit'

// Where a creator's rules, the contests, the shop and a run that is going meet.

const k = await kit('between-players')
const { all, get, rounds, treasury } = k
const creator = await import('../src/lib/server/creator')
const play = await import('../src/lib/server/play')
const { ranking } = await import('../src/lib/server/boards')
const { recordPurchase } = await import('../src/lib/server/shop')
const { forgetBalance } = await import('../src/lib/server/lookup')

const MINUTE = 60_000
afterEach(() => { vi.restoreAllMocks() })
const perks = { scoreMultiplier: 1, extraLives: 0, discount: 0, unlocks: [], items: [] }
const crew = (who: string[], p: Partial<Group['perks']> = {}): Group => ({ id: 'crew', name: 'Crew', who: { kind: 'wallets', wallets: who }, perks: { ...perks, ...p } })
const economy = (id: string) => JSON.parse(k.row(id).economy) as Economy
const save = (g: { id: string; creator: string }, more: Partial<Economy>) => creator.updateEconomy(k.row(g.id), g.creator, { ...economy(g.id), ...more })
async function start(id: string, w: string) {
  const s = await play.startSession(k.row(id), w)
  return { s, session: s.sessionId, ...await play.startRun(k.row(id), s.sessionId, w) }
}
const board = (id: string) => ranking(k.row(id), rounds.boardOf(get(`SELECT * FROM rounds WHERE game_id = ? AND kind = 'contest'`, id)!), 5).map((s) => [s.wallet, s.score])
const payment = plan({ fees: fees({ prizes: 100 }), rulePay: { share: 20, minHold: 1000 } })

describe('wallets that the creator picked by hand', () => {
  const points = rule({ id: 'head', when: { on: 'start' }, who: { group: 'crew' }, then: [{ do: 'points', points: 1_000_000 }, { do: 'points', points: 1_000_000 }], limit: { times: 1, per: 'run' } })

  test('points for them open no rule that pays, however high their score is', async () => {
    const [friend, honest] = [wallet(), wallet()]
    const g = await k.game({ treasury: payment }, { buyers: [friend, honest] })
    save(g, { groups: [crew([friend])], rules: [points, rule({ id: 'mill', when: { on: 'score', points: 1_900_000 }, then: [{ do: 'coins', coins: 5000 }] }), rule({ id: 'low', when: { on: 'score', points: 40_000 }, then: [{ do: 'badge', name: 'Fast' }] })] })
    const r = await start(g.id, friend)
    k.pass(MINUTE)
    await expect(play.ruleInRun(k.row(g.id), r.session, r.runId, 'mill')).rejects.toMatchObject({ code: 'too_early' })
    // A score that everybody can reach pays as before.
    expect(await play.ruleInRun(k.row(g.id), r.session, r.runId, 'low')).toMatchObject({ hits: [{ rule: 'low' }] })
    await play.endRun(k.row(g.id), r.session, r.runId, { score: 2_000_040, plain: 40, rules: { head: 2_000_000 } })
    expect(all(`SELECT 1 FROM rule_hits WHERE game_id = ? AND coin <> '0'`, g.id)).toEqual([])
  })

  test('coins are refused for a rule in words that names them', async () => {
    const g = await k.game({ treasury: payment })
    const lap = (text: string, then: Then) => ({ groups: [crew([wallet()])], rules: [rule({ id: 'lap', when: { on: 'words', text }, then: [then] })] })
    expect(() => save(g, lap('a player of the group crew finishes a lap', { do: 'coins', coins: 5 }))).toThrow('Coins cannot go to wallets you picked by hand')
    expect(() => save(g, lap('a player screws a wheel back on', { do: 'coins', coins: 5 }))).not.toThrow()
    expect(() => save(g, lap('a player of the group crew finishes a lap', { do: 'badge', name: 'Crew' }))).not.toThrow()
  })

  test.each([['their boost', { groups: 3 }], ['points of a rule', { groups: 1 }]])('%s never decides a contest, also when boosts count', async (_name, { groups }) => {
    const [friend, a, b] = [wallet(), wallet(), wallet()]
    const g = await k.game({ treasury: plan({ fees: fees({ prizes: 100 }), contests: [contest({ boosts: true, winners: 1 })] }) }, { buyers: [friend, a, b] })
    rounds.openRounds(g.id)
    for (const [w, score] of [[a, 50_000], [b, 40_000]] as const) { const r = await start(g.id, w); k.pass(MINUTE); await play.endRun(k.row(g.id), r.session, r.runId, { score, plain: score }) }
    save(g, { groups: [crew([friend], { scoreMultiplier: groups })], rules: groups === 1 ? [points] : [] })
    const r = await start(g.id, friend)
    k.pass(3 * MINUTE)
    const said = groups === 1 ? { score: 2_045_000, plain: 45_000, rules: { head: 2_000_000 } } : { score: 135_000, plain: 45_000 }
    expect(await play.endRun(k.row(g.id), r.session, r.runId, said)).toMatchObject({ accepted: true })
    expect(board(g.id)).toEqual([[a, 50_000], [friend, 45_000], [b, 40_000]])
    // Keeping the points of the rule quiet does not help: this run could not have made them.
    const again = await start(g.id, friend)
    k.pass(20_000)
    if (groups === 1) {
      await play.endRun(k.row(g.id), again.session, again.runId, { score: 2_015_000, plain: 15_000 })
      expect(board(g.id)[0]).toEqual([a, 50_000])
    }
  })

  test('boosts that everybody can earn still count there', async () => {
    const [rich, a] = [wallet(), wallet()]
    const g = await k.game({ tiers: [{ id: 'everyone', name: 'Everyone', minHold: 0, perks }, { id: 'gold', name: 'Gold', minHold: 1000, perks: { ...perks, scoreMultiplier: 2 } }], treasury: plan({ fees: fees({ prizes: 100 }), contests: [contest({ boosts: true })] }) }, { buyers: [rich] })
    rounds.openRounds(g.id)
    for (const [w, score, plain] of [[a, 50_000, 50_000], [rich, 60_000, 30_000]] as const) { const r = await start(g.id, w); k.pass(MINUTE); await play.endRun(k.row(g.id), r.session, r.runId, { score, plain }) }
    expect(board(g.id)).toEqual([[rich, 60_000], [a, 50_000]])
  })
})

describe('something changes while a tab is open', () => {
  test('the length of a run is the one of today, and the game is opened again', async () => {
    const [friend, a] = [wallet(), wallet()]
    const g = await k.game({ treasury: plan({ fees: fees({ prizes: 100 }), contests: [contest()] }) }, { buyers: [friend, a] })
    rounds.openRounds(g.id)
    const tab = await play.startSession(k.row(g.id), friend)
    expect((await play.startRun(k.row(g.id), tab.sessionId, friend)).reload).toBe(false)
    creator.updateSettings(k.row(g.id), g.creator, { minutes: 2 })
    expect(all<{ message: string }>(`SELECT message FROM events WHERE game_id = ? AND type = 'rules' ORDER BY id DESC LIMIT 2`, g.id).map((e) => e.message)).toEqual(['That holds from the next run on, also in contests that are running now.', 'A run ends after 2 minutes now.'])
    k.pass(MINUTE)
    const old = await play.startRun(k.row(g.id), tab.sessionId, friend)
    expect(old.reload).toBe(true)
    // Somebody who goes on in the old tab anyway gets no more time than the others.
    k.pass(16 * MINUTE)
    expect(await play.endRun(k.row(g.id), tab.sessionId, old.runId, { score: 900_000, plain: 900_000 })).toMatchObject({ accepted: false, reason: expect.stringMatching(/^This game has changed/) })
    // A run that was going keeps the length it began with.
    const fresh = await start(g.id, a)
    expect(fresh.reload).toBe(false)
    creator.updateSettings(k.row(g.id), g.creator, { minutes: 0 })
    k.pass(10 * MINUTE)
    expect(await play.endRun(k.row(g.id), fresh.session, fresh.runId, { score: 500_000, plain: 500_000 })).toMatchObject({ accepted: false })
  })

  test('a score item that is made stronger lowers no score that was made with the old one', async () => {
    const p = wallet()
    const charm = (value: number) => ({ id: 'dbl', name: 'Score charm', description: 'More points', price: 1000, kind: 'consumable' as const, effect: { key: 'score', value } })
    const g = await k.game({ items: [charm(1.05)], treasury: plan({ fees: fees({ prizes: 100 }), contests: [contest()] }) }, { buyers: [p] })
    for (let i = 0; i < 3; i++) recordPurchase(k.row(g.id), `buy${i}`, p, 'dbl', 1000n * UNIT, `sig${i}`)
    const r = await start(g.id, p)
    save(g, { items: [charm(1.5)] })
    await play.consumeItem(k.row(g.id), r.session, r.runId, 'dbl')
    k.pass(2 * MINUTE)
    await play.endRun(k.row(g.id), r.session, r.runId, { score: 52_500, plain: 50_000 })
    expect(get('SELECT plain FROM runs WHERE id = ?', r.runId)).toEqual({ plain: 50_000 })
    // The next run of that tab would still have the old item in its game.
    expect(await play.startRun(k.row(g.id), r.session, p)).toMatchObject({ reload: true })
    expect((await start(g.id, p)).reload).toBe(false)
  })
})

test('Solana does not answer when a run ends: the coins are promised, and whoever holds too little gets none on the day they are paid', async () => {
  const [holder, poor] = [wallet(), wallet()]
  const g = await k.game({ treasury: payment, rules: [rule({ id: 'run', when: { on: 'end' }, then: [{ do: 'coins', coins: 50 }] })] }, { buyers: [holder] })
  rounds.openRounds(g.id)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  for (const w of [holder, poor]) {
    const r = await start(g.id, w)
    k.pass(MINUTE)
    forgetBalance(w, k.row(g.id).mint)
    const away = vi.spyOn(k.chain(), 'coinBalance').mockRejectedValue(new Error('no answer'))
    expect(await play.endRun(k.row(g.id), r.session, r.runId, { score: 1000, plain: 1000 })).toMatchObject({ accepted: true, hits: [{ rule: 'run', given: [{ do: 'coins', coins: 50 }], note: null }] })
    away.mockRestore()
  }
  k.nextDay()
  await rounds.finishRounds(g.id)
  await treasury.payPending()
  expect(all(`SELECT wallet, status FROM rewards WHERE game_id = ?`, g.id)).toEqual([{ wallet: holder, status: 'paid' }])
})

test('the page of a game runs only inside our page', async () => {
  const g = await k.game({})
  const { mint } = k.row(g.id)
  const page = await play.servePlay('https://ploot.test', g.id, '1', ['index.html'], 'document')
  expect([page.status, page.headers.get('location')]).toEqual([302, `https://ploot.test/play/${mint}`])
  // Browsers that do not say what it is for get a page that starts nothing outside a frame.
  for (const dest of ['iframe', null]) {
    const html = await (await play.servePlay('https://ploot.test', g.id, '1', ['index.html'], dest)).text()
    expect(html).toContain(`if (window.top === window) location.replace('https://ploot.test/play/${mint}')\nelse try {`)
  }
  expect((await play.servePlay('https://ploot.test', g.id, '1', ['main.js'], 'document')).status).toBe(200)
})
