import { describe, expect, test } from 'vitest'
import type { Draft, Economy, Settings } from '../src/lib/types'
import { blankEconomy, runsByItself } from '../src/lib/rules'
import { likeTrades } from '../src/lib/split'
import { contest, event, fees, HOUR, kit, plan, rule, SOL, tier, wallet } from './kit'

const k = await kit('creator')
const { all, games, rounds } = k
const creator = await import('../src/lib/server/creator')
const { openPrizes } = await import('../src/lib/server/prizes-open')
const { textProblem } = await import('../src/lib/server/wording')
const { sessionCookie } = await import('../src/lib/server/auth')
const { saveImage } = await import('../src/lib/server/uploads')
const { default: sharp } = await import('sharp')
const api = {
  economy: await import('../src/app/api/games/[slug]/economy/route'), settings: await import('../src/app/api/games/[slug]/settings/route'),
  events: await import('../src/app/api/games/[slug]/events/route'), event: await import('../src/app/api/games/[slug]/events/[id]/route'),
  run: await import('../src/app/api/games/[slug]/run/route'), session: await import('../src/app/api/games/[slug]/session/route'),
  game: await import('../src/app/api/games/[slug]/route'), purchase: await import('../src/app/api/games/[slug]/purchase/route'), settle: await import('../src/app/api/settle/route'),
}

const changes = (id: string) => games.gameDetail(k.row(id)).changes.map((c) => c.text)
const code = (fn: () => unknown) => { try { fn(); return 'accepted' } catch (e) { return (e as { code?: string }).code } }

describe('lines that players read', () => {
  test.each([
    'Boss weekend', 'Support drone', 'The wallet inspector is back', 'Best of the day', 'Veteran', 'Reach wave 10. Then run.', 'Season 2.5 starts now', 'He took my wallet and ran', 'An airdrop lands in the forest', 'Every coin counts',
    'Sing the secret song', 'Drachenfest für alle', 'Лучшие игроки недели', '週末のボス', '新しいボスが来た。強いよ', 'नमस्ते दुनिया', 'Family night 👨‍👩‍👧', 'Got ❤️ and 1️⃣', 'Press W A S D to move', 'Pay the ferryman', 'Unlock the vault', 'Send 3 ships', 'Sol rises in the east',
  ])('fine: %s', (text) => { expect(textProblem(text)).toBeNull() })

  test.each([
    'Go to rain.com', 'https://x.y', 'more at rain dot com', 'Write to @rain_team', 'Verify your wallet to play', 'Your wallet has been locked', 'Enter your seed phrase', 'Ploot team', 'Contact support', 'support staff here', 'Pl00t giveaway',
    'off\u200dicial', 'offi\uFE0Fcial', 'offi\u3164cial', 'offi\uFFA0cial', 'offi\u2800cial', 'go to evil\uFE0F.com', 'evil.\u0301com', 'evil。com', 'evil[.]com', 'ᴏꜰꜰɪᴄɪᴀʟ news', 'ꓳꓝꓝꓲꓚꓲꓮꓡ', 'օfficial', 'off_icial', 'o f f i c i a l news', 'connect-your-wallet', 'connect_your_wallet',
    'Free airdrop for all', 'Send 1 SOL to win', 'Approve this transaction', 'Claim your free tokens', 'Official update', 'Pikachu hunt', 'Sоlflare', 'Hid\u202Eden', 'Admin says hi', 'Collector Crypt says hi',
  ])('not fine: %s', (text) => { expect(textProblem(text)).toMatch(/\.$/) })

  test('every line in the rulebook is checked, and a rule may name the card packs it opens', async () => {
    const g = await k.game({}, { manifest: { moments: [{ key: 'boss', label: 'a boss falls' }] } })
    const save = (e: Partial<Economy>) => code(() => creator.updateEconomy(k.row(g.id), g.creator, { ...blankEconomy(), ...e }))
    const bad = 'Verify your wallet'
    const item = { id: 'hat', name: 'Hat', description: '', price: 5, kind: 'cosmetic' as const, effect: { key: 'skin', value: 1 } }
    const says = (then: Economy['rules'][number]['then'][number], when: Economy['rules'][number]['when'] = { on: 'start' }) => ({ rules: [rule({ id: 'r', when, then: [then] })] })
    for (const e of [
      { items: [{ ...item, name: bad }] }, { items: [{ ...item, description: bad }] }, { tiers: [tier('everyone', 0), { ...tier('vip', 5), name: bad }] },
      { groups: [{ id: 'g', name: bad, who: { kind: 'days' as const, days: 5 }, perks: tier('x', 0).perks }] }, { treasury: plan({ contests: [contest({ name: bad })] }) },
      says({ do: 'say', text: bad }), says({ do: 'badge', name: bad }), says({ do: 'words', text: bad }), says({ do: 'pack' }, { on: 'words', text: bad }), says({ do: 'say', text: 'Collector Crypt is here' }),
    ]) expect(save(e), JSON.stringify(e)).toBe('bad_words')
    expect(save(says({ do: 'words', text: 'a Collector Crypt stand appears with Pokemon packs' }, { on: 'words', text: 'the dragon falls' }))).toBe('accepted')
    expect(changes(g.id)).toEqual(['New rule: When the dragon falls, a Collector Crypt stand appears with Pokemon packs, once a day.'])
  })
})

test('what a game does not have is not taken, and a rule from before may stay', async () => {
  const rain = rule({ id: 'rain', when: { on: 'start' }, then: [{ do: 'look', time: 'night', weather: 'rain' }], limit: { times: 1, per: 'run' } })
  const g = await k.game({ rules: [rain] }, { manifest: { without: ['weather', 'heal'] } })
  const save = (...rules: Economy['rules']) => { try { return creator.updateEconomy(k.row(g.id), g.creator, { ...blankEconomy(), rules }).rules.length } catch (e) { return (e as Error).message } }
  expect(save(rain, rule({ id: 'dark', when: { on: 'start' }, then: [{ do: 'look', time: 'night' }], limit: { times: 1, per: 'run' } }))).toBe(2)
  expect(save(rain, rule({ id: 'more', when: { on: 'start' }, then: [{ do: 'heal', percent: 50 }], limit: { times: 1, per: 'run' } }))).toBe('Players have no health in this game. So this rule cannot work: When a run starts, the player gets 50% of their health back.')
  expect(save({ ...rain, then: [{ do: 'look', weather: 'snow' }] })).toMatch(/^This game has no weather\./)
  expect(creator.updateSettings(k.row(g.id), g.creator, { look: { time: 'dusk', weather: 'fog' } }).look).toEqual({ time: 'dusk' })
  expect(changes(g.id).some((c) => /weather/.test(c))).toBe(false)
  expect(games.gameDetail(k.row(g.id)).without).toEqual(['weather', 'heal'])
})

describe('at the launch', () => {
  const draft = async (more: Partial<Draft> = {}): Promise<Draft> => ({
    name: 'Rain Line', symbol: 'RAIN', description: '', links: {}, prompt: 'A drift racer in the rain', builder: 'claude', higgsfield: false, plugins: {},
    logo: await saveImage(await sharp({ create: { width: 200, height: 200, channels: 3, background: '#2a9fd6' } }).png().toBuffer(), { width: 512, height: 512 }),
    economy: blankEconomy(), settings: { dials: {}, look: {}, minutes: 0, news: '', wishes: {}, never: '' }, ...more,
  })
  const launched = async (d: Draft, who: string) => {
    const p = await k.launch.prepareLaunch(d, who, 0n)
    await k.launch.settleIntent(p.signable.intent, `demo:${p.signable.intent}`, who)
    return p.gameId
  }

  test('a creator who says nothing has decided nothing: only the money runs by itself', async () => {
    const id = await launched(await draft(), wallet())
    const d = games.gameDetail(k.row(id))
    expect(d.economy).toEqual(runsByItself(blankEconomy()))
    expect({ ...d.economy, treasury: null }).toEqual({ ...blankEconomy(), treasury: null })
    // Nothing can be won before the AI has built the first version, and from then on everything runs by itself.
    expect([d.contests, d.prizes.open]).toEqual([[], false])
    openPrizes(id, Date.now())
    expect(games.gameDetail(k.row(id)).contests).toMatchObject([{ name: 'Best of the day', state: 'running' }])
    expect([d.shop, d.results, d.changes, d.handPicked]).toEqual([[], [], [], {}])
    expect(d.settings).toMatchObject({ dials: {}, look: {}, minutes: 0, news: '', never: '' })
    expect(d.dials.length).toBeGreaterThan(0)
    expect(d.moments.length).toBeGreaterThan(0)
  })

  test('everything the creator wrote is kept, and the first round starts with the first version', async () => {
    const economy = { ...blankEconomy(), treasury: plan({ fees: fees({ prizes: 100 }), contests: [contest(), contest({ id: 'week', name: 'Best of the week', every: 'week' })] }) }
    const settings: Settings = { dials: {}, look: { time: 'night' }, minutes: 5, news: 'Welcome', wishes: { core: 'a rain boss' }, never: 'blood' }
    const id = await launched(await draft({ economy, settings }), wallet())
    expect(games.gameDetail(k.row(id)).contests).toEqual([])
    openPrizes(id, Date.now())
    expect(games.gameDetail(k.row(id))).toMatchObject({
      // The coins from the shop go the way of the trades, as long as nobody says something else.
      economy: { ...economy, treasury: { ...economy.treasury, shop: likeTrades(economy.treasury.fees) } }, settings,
      contests: [{ name: 'Best of the day', state: 'running' }, { name: 'Best of the week', state: 'running' }],
    })
  })

  test('what would be refused later is refused before anything is paid', async () => {
    const before = all('SELECT id FROM games').length
    const tries: Partial<Draft>[] = [
      { settings: { dials: { nope: 1 }, look: {}, minutes: 0, news: 'Go to rain.com', wishes: {}, never: '' } },
      { economy: { ...blankEconomy(), tiers: [{ ...tier('everyone', 0), name: 'Ploot staff' }] } },
      { economy: { ...blankEconomy(), groups: [{ id: 'g', name: 'Friends', who: { kind: 'holds', game: 'not-there', coins: 5 }, perks: tier('x', 0).perks }] } },
    ]
    for (const t of tries) await expect(draft(t).then((d) => k.launch.prepareLaunch(d, wallet(), 0n))).rejects.toMatchObject({ status: 400 })
    expect(all('SELECT id FROM games')).toHaveLength(before)
  })
})

describe('routes', () => {
  type Handler = (req: Request, c: { params: Promise<never> }) => Promise<Response>
  const call = async (fn: unknown, who: string | null, params: Record<string, string>, body?: unknown, method = 'POST') => {
    const res = await (fn as Handler)(new Request('http://localhost:3101/api/x', {
      method, ...(body === undefined ? {} : { body: JSON.stringify(body) }), headers: { origin: 'http://localhost:3101', ...(who ? { cookie: sessionCookie(who).split(';')[0]! } : {}) },
    }), { params: Promise.resolve(params) as Promise<never> })
    return { status: res.status, body: await res.json() as Record<string, never> }
  }

  test('only the creator reads all of the economy, and changes it, the settings and the events', async () => {
    const [friend, other] = [wallet(), wallet()]
    const g = await k.game({ groups: [{ id: 'p', name: 'Friends', who: { kind: 'wallets', wallets: [friend] }, perks: tier('x', 0).perks }] })
    const at = { slug: g.slug }
    expect((await call(api.economy.GET, g.creator, at, undefined, 'GET')).body).toMatchObject({ economy: { groups: [{ who: { wallets: [friend] } }] } })
    expect((await call(api.economy.GET, other, at, undefined, 'GET')).status).toBe(403)
    expect((await call(api.economy.GET, null, at, undefined, 'GET')).status).toBe(401)
    expect(JSON.stringify((await call(api.game.GET, other, at, undefined, 'GET')).body)).not.toContain(friend)

    const next = { ...games.economyOf(k.row(g.id)), treasury: plan({ fees: fees({ build: 100 }) }) }
    expect((await call(api.economy.PATCH, other, at, next, 'PATCH')).status).toBe(403)
    expect(await call(api.economy.PATCH, g.creator, at, next, 'PATCH')).toMatchObject({ status: 200, body: { economy: next } })
    expect(await call(api.economy.PATCH, g.creator, at, { ...next, treasury: { ...next.treasury, fees: fees({ build: 99 }) } }, 'PATCH')).toMatchObject({ status: 400, body: { code: 'invalid' } })
    expect(await call(api.settings.PATCH, g.creator, at, { minutes: 10 }, 'PATCH')).toMatchObject({ status: 200, body: { settings: { minutes: 10, news: '' } } })
    expect((await call(api.settings.PATCH, other, at, { minutes: 3 }, 'PATCH')).status).toBe(403)

    const made = await call(api.events.POST, g.creator, at, event(2 * HOUR, HOUR))
    expect(made.status).toBe(200)
    expect((await call(api.events.POST, other, at, event(9 * HOUR, HOUR))).status).toBe(403)
    expect((await call(api.event.DELETE, other, { ...at, id: made.body.id! }, undefined, 'DELETE')).status).toBe(403)
    expect(await call(api.event.DELETE, g.creator, { ...at, id: made.body.id! }, undefined, 'DELETE')).toEqual({ status: 200, body: { ok: true } })
    expect(await call(api.event.DELETE, g.creator, { ...at, id: made.body.id! }, undefined, 'DELETE')).toMatchObject({ status: 404, body: { code: 'no_event' } })
    expect(changes(g.id)).toHaveLength(4)
  })

  test('a whole run goes through them: start, a rule, the end, and a purchase that a rule waits for', async () => {
    const ann = wallet()
    const g = await k.game({
      items: [{ id: 'hat', name: 'Hat', description: '', price: 5, kind: 'cosmetic', effect: { key: 'skin', value: 1 } }],
      rules: [rule({ id: 'go', when: { on: 'start' }, then: [{ do: 'badge', name: 'Starter' }] }), rule({ id: 'bought', when: { on: 'buy' }, then: [{ do: 'badge', name: 'Shopper' }] })],
    }, { buyers: [ann] })
    const at = { slug: g.slug }
    const { sessionId } = (await call(api.session.POST, ann, at, {})).body as unknown as { sessionId: string }
    const { runId, reload } = (await call(api.run.POST, ann, at, { action: 'start', sessionId })).body as unknown as { runId: string; reload: boolean }
    expect(reload).toBe(false)
    expect(await call(api.run.POST, ann, at, { action: 'rule', sessionId, runId, ruleId: 'go' })).toMatchObject({ status: 200, body: { hits: [{ rule: 'go' }] } })
    expect(await call(api.run.POST, ann, at, { action: 'rule', sessionId, runId, ruleId: 'nope' })).toMatchObject({ status: 404, body: { code: 'no_rule' } })
    k.pass(60_000)
    expect((await call(api.run.POST, ann, at, { action: 'end', sessionId, runId, score: 50.7, plain: 50, rules: {} })).body).toEqual({ accepted: true, rank: 1, hits: [{ rule: 'go', given: [{ do: 'badge', name: 'Starter' }], note: null }] })
    const { signable } = (await call(api.purchase.POST, ann, at, { itemId: 'hat' })).body as unknown as { signable: { intent: string } }
    expect((await call(api.settle.POST, ann, {}, { intent: signable.intent, signature: `demo:${signable.intent}` })).body).toMatchObject({ hits: [{ rule: 'bought', given: [{ do: 'badge', name: 'Shopper' }] }] })
    expect((await games.playerState(k.row(g.id), ann)).badges.sort()).toEqual(['Shopper', 'Starter'])
  })
})

test('a request to the AI is quoted in public only when it could stand on the page', async () => {
  const g = await k.game({}, { buyers: [wallet()] })
  k.L.post({ gameId: g.id, account: 'ops', kind: 'ops_fee', usd: 50_000_000, ref: `x-${g.id}` })
  const said = () => all<{ message: string }>(`SELECT message FROM events WHERE game_id = ? AND type = 'request' ORDER BY id`, g.id).map((e) => e.message)
  creator.requestChange(k.row(g.id), g.creator, 'Make the rain heavier', 1)
  k.run(`UPDATE jobs SET status = 'passed' WHERE game_id = ?`, g.id)
  creator.requestChange(k.row(g.id), g.creator, 'Put a link to rain.com on every wall', 1)
  expect(said()).toEqual(['The creator asked for a change: Make the rain heavier', 'The creator asked for a change.'])
})

test('a page with every kind of thing on it asks the database a fixed number of times', async () => {
  const buyers = Array.from({ length: 12 }, wallet)
  const g = await k.game({
    items: Array.from({ length: 12 }, (_, i) => ({ id: `i${i}`, name: `I ${i}`, description: '', price: 5, kind: 'unlock' as const, effect: { key: 'damage', value: 1.1 }, stock: 50 })),
    groups: [
      { id: 'a', name: 'A', who: { kind: 'days', days: 2 }, perks: tier('x', 0).perks }, { id: 'b', name: 'B', who: { kind: 'spent', coins: 5 }, perks: tier('x', 0).perks },
      { id: 'c', name: 'C', who: { kind: 'early', first: 10 }, perks: tier('x', 0).perks }, { id: 'd', name: 'D', who: { kind: 'won', times: 1 }, perks: tier('x', 0).perks },
    ],
    treasury: plan({ fees: fees({ prizes: 100 }), contests: [contest(), contest({ id: 'week', every: 'week' })] }),
    rules: Array.from({ length: 12 }, (_, i) => rule({ id: `r${i}`, when: { on: 'start' }, then: [{ do: 'coins', coins: 5 }] })),
  }, { buyers })
  rounds.openRounds(g.id)
  const count = async (fn: () => unknown) => {
    const d = k.db()
    const real = d.prepare.bind(d)
    let n = 0
    d.prepare = (sql) => { n++; return real(sql) }
    try { await fn() } finally { d.prepare = real }
    return n
  }
  const state = () => games.playerState(k.row(g.id), buyers[0]!)
  await state()
  const [quiet, page] = [await count(state), await count(() => games.gameDetail(k.row(g.id)))]
  for (let i = 0; i < 40; i++) for (const b of buyers) k.played(g.id, b, i * 7, { at: Date.now() - i * HOUR })
  await k.trade(g.id, buyers[1]!, 'buy', SOL)
  expect(await count(state)).toBeLessThanOrEqual(quiet + 1)
  expect(await count(() => games.gameDetail(k.row(g.id)))).toBeLessThanOrEqual(page + 1)
  expect(quiet).toBeLessThan(40)
  // Six of them ask what was paid later out of the pot of prizes, one for each time something is worked out from it.
  expect(page).toBeLessThan(80)
})

test('a request for something nobody can build is refused before it costs anything, and "I did not mean it that way" lets it through', async () => {
  const g = await k.game({}, { buyers: [wallet()] })
  k.L.post({ gameId: g.id, account: 'ops', kind: 'ops_fee', usd: 50_000_000, ref: `x-${g.id}` })
  const jobs = () => all(`SELECT 1 FROM jobs WHERE game_id = ? AND kind = 'request'`, g.id).length
  const ask = (text: string, meant?: boolean) => { try { creator.requestChange(k.row(g.id), g.creator, text, 1, meant); return null } catch (e) { return e as { status: number; code: string; message: string } } }
  const text = 'Add online multiplayer and voice chat'
  // One sentence names all of it, because the one tap counts for all of it.
  expect(ask(text)).toMatchObject({ status: 409, code: 'open_line', message: expect.stringMatching(/multiplayer.*voice chat.*Nothing was spent\.$/) })
  expect(jobs()).toBe(0)
  expect(ask(text, true)).toBeNull()
  expect(jobs()).toBe(1)
  k.run(`UPDATE jobs SET status = 'passed' WHERE game_id = ?`, g.id)
  for (const fine of ['Make the rain heavier', 'No multiplayer, just a second boss', 'Build the rules that still wait, exactly as they are written in the rulebook.']) {
    expect([fine, ask(fine)]).toEqual([fine, null])
    k.run(`UPDATE jobs SET status = 'passed' WHERE game_id = ?`, g.id)
  }
})
