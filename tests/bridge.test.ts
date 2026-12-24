import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, afterEach, describe, expect, test, vi } from 'vitest'
import { macOf, roomsKey } from '../rooms/key'
import { gamePlayer, gameRule, MAX_SCORE, parseGameMessage, practiceRules, spotInfo, widestScore, type HostToGame } from '../src/lib/bridge'
import { LIMITS, writeUp } from '../src/lib/rooms'
import { draftSchema, manifestSchema, PLUGIN_IDS, PLUGINS, pluginsSchema, ruleSchema, type PlayerState, type Rule, type Spot } from '../src/lib/types'

// What games, creators and settings may say about plugins, and what the database refuses.

const dir = mkdtempSync(path.join(tmpdir(), 'ploot-bridge-'))
const opened: DatabaseSync[] = []
afterAll(() => { for (const d of opened) d.close(); rmSync(dir, { recursive: true, force: true }) })
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks() })

const spot: Spot = { id: 'card-shop', pack: 'pokemon_25', place: 'menu', title: 'Card corner', line: 'Open a pack.' }

describe('messages from a game', () => {
  test('a spot message keeps its two ids and nothing else', () => {
    expect(parseGameMessage({ t: 'spot', spotId: 'card-shop', price: 1, pack: 'pokemon_5000', wallet: 'x' }))
      .toEqual({ t: 'spot', spotId: 'card-shop' })
  })
  test('an id that is too long is refused, not cut into somebody else\'s', () => {
    expect(parseGameMessage({ t: 'spot', spotId: 'a'.repeat(33) })).toBeNull()
    expect(parseGameMessage({ t: 'rule', ruleId: 'a'.repeat(500) })).toBeNull()
  })
  test.each([
    ['no id', {}], ['a number', { ruleId: 7 }], ['a path', { ruleId: '../../run' }], ['a prototype', { ruleId: '__proto__' }], ['markup', { ruleId: '<img>' }],
  ])('a rule with %s is refused', (_, m) => expect(parseGameMessage({ t: 'rule', ...m })).toBeNull())
  test('a rule keeps its id and nothing a game would like to add', () => {
    expect(parseGameMessage({ t: 'rule', ruleId: 'boss-coins', coins: 5000, wallet: 'x', times: 9 })).toEqual({ t: 'rule', ruleId: 'boss-coins' })
  })
  test('the end of a run is numbers, whatever a game sends', () => {
    const end = (m: object) => parseGameMessage({ t: 'runEnd', score: 100, durationMs: 1000, ...m })
    expect(end({ plain: 80, rules: { bonus: 20 } })).toEqual({ t: 'runEnd', score: 100, durationMs: 1000, plain: 80, rules: { bonus: 20 }, played: { acts: 0, minutes: 0, of: 1 } })
    // The game itself never gave more than the player saw.
    expect(end({ plain: 5000 })).toMatchObject({ plain: 100 })
    expect(end({ plain: 'all', rules: 'many' })).toMatchObject({ plain: 100, rules: {} })
    expect(end({ rules: { ok: 1.9, bad: -5, nan: NaN, text: '9', 'Not an id': 4, big: 1e15, constructor: { x: 1 } } })).toMatchObject({ rules: { ok: 1, big: MAX_SCORE } })
    expect(Object.keys((end({ rules: JSON.parse('{"__proto__": 9, "a": 1}') }) as { rules: object }).rules)).toEqual(['a'])
    expect(Object.keys((end({ rules: Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`r${i}`, 1])) }) as { rules: object }).rules)).toHaveLength(20)
    expect(end({ score: 1e300, durationMs: 1e300 })).toMatchObject({ score: MAX_SCORE, durationMs: 86_400_000 })
  })
  test.each([
    ['no spot', {}], ['an empty one', { spotId: '' }], ['a number', { spotId: 1 }], ['a list', { spotId: ['a'] }], ['an object', { spotId: { id: 'a' } }],
    ['a path', { spotId: '../admin' }], ['capitals', { spotId: 'Shop' }], ['a line break', { spotId: 'shop\n' }], ['markup', { spotId: '<b>' }],
  ])('refuses %s', (_, m) => expect(parseGameMessage({ t: 'spot', ...m })).toBeNull())
  test('a game cannot send the messages that only the page sends', () => {
    expect(parseGameMessage({ t: 'spots', spots: [] })).toBeNull()
    for (const t of ['init', 'setup', 'rules', 'given', 'bought', 'packOpened', 'try', 'player', 'purchase']) expect(parseGameMessage({ t, ruleId: 'a', itemId: 'a', card: { name: 'x', rarity: 'y' } }), t).toBeNull()
  })
  test('the older messages still work', () => {
    expect(parseGameMessage({ t: 'buy', requestId: 'b1', itemId: 'boots' })).toEqual({ t: 'buy', requestId: 'b1', itemId: 'boots' })
    expect(parseGameMessage({ t: 'runEnd', score: Infinity, durationMs: -5 })).toEqual({ t: 'runEnd', score: 0, durationMs: 0, plain: 0, rules: {}, played: { acts: 0, minutes: 0, of: 1 } })
    for (const junk of [null, undefined, 1, 'spot', [], {}]) expect(parseGameMessage(junk)).toBeNull()
  })

  // What a room adds. Which of these a page takes from which frame is the page's business, see ROOM_FRAME_SAYS in rooms.ts.
  test('the messages of a room come through, with nothing added', () => {
    expect(parseGameMessage({ t: 'together', want: 'any', way: 'versus', wallet: 'x' })).toEqual({ t: 'together', want: 'any', way: 'versus' })
    expect(parseGameMessage({ t: 'together', want: 'friends', way: 'alone' })).toEqual({ t: 'together', want: 'friends', way: null })
    for (const t of ['start', 'leave', 'done']) expect(parseGameMessage({ t, more: 1 })).toEqual({ t })
    expect(parseGameMessage({ t: 'over', era: 3, places: [1] })).toEqual({ t: 'over', era: 3 })
    expect(parseGameMessage({ t: 'result', match: 2, score: 40, says: [1, 2, 0, 0, 0, 0, 0, 0], prize: 9 })).toEqual({ t: 'result', match: 2, score: 40, says: [1, 2, 0, 0, 0, 0, 0, 0] })
    expect(parseGameMessage({ t: 'deal', piles: [[1, 2, 3], [4]] })).toEqual({ t: 'deal', piles: [[1, 2, 3], [4]] })
  })
  test('a packet is copied, and only a packet of the right form and size passes', () => {
    const b = writeUp({ k: 'state', body: new Uint8Array([7, 8, 9]) })
    const sent = b.buffer.slice(0) as ArrayBuffer, got = parseGameMessage({ t: 'net', b: sent }) as { b: ArrayBuffer }
    expect(new Uint8Array(got.b)).toEqual(new Uint8Array(sent)); expect(got.b).not.toBe(sent)
    for (const bad of [new Uint8Array(sent), new ArrayBuffer(0), new ArrayBuffer(LIMITS.frame + 1), new Uint8Array([99, 1]).buffer, 'net', null]) expect(parseGameMessage({ t: 'net', b: bad })).toBeNull()
  })
  test.each([
    ['together without a wish', { t: 'together' }], ['an end without an era', { t: 'over' }], ['a score that is none', { t: 'score', score: NaN }], ['a score below zero', { t: 'score', score: -1 }],
    ['a result with too few places', { t: 'result', match: 1, score: 1, says: [1] }], ['a result of no match', { t: 'result', match: 0, score: 1, says: null }], ['piles that are none', { t: 'deal', piles: 'all' }],
    ['what only the page says: room', { t: 'room', room: {} }], ['go', { t: 'go', match: 1 }], ['alone', { t: 'alone', why: 'down' }], ['need', { t: 'need', seat: 1 }], ['dealt', { t: 'dealt', piles: null }], ['prove', { t: 'prove' }], ['something new', { t: 'pay', coins: 1 }],
  ])('refuses %s', (_, m) => expect(parseGameMessage(m)).toBeNull())
})

describe('messages to a game', () => {
  const player = { wallet: 'secret-address', balance: 5, tier: { id: 'p', name: 'P', minHold: 0, perks: { scoreMultiplier: 1, extraLives: 0, discount: 0, unlocks: [], items: [] } }, groups: ['Early fans'], badges: ['Boss hunter'], inventory: { boots: 1 }, later: 'secret-later' } as unknown as PlayerState
  test('the player goes out without the address or any field nobody listed', () => {
    expect(Object.keys(gamePlayer(player)).sort()).toEqual(['badges', 'balance', 'groups', 'inventory', 'tier'])
    expect(JSON.stringify(gamePlayer(player))).not.toContain('secret')
  })
  test('a spot goes out without its pack', () => {
    const m: HostToGame = { t: 'spots', spots: [spotInfo(spot)] }
    expect(m.spots).toEqual([{ id: 'card-shop', place: 'menu', title: 'Card corner', line: 'Open a pack.' }])
  })
  test('the compiler refuses the full objects', () => {
    // @ts-expect-error A whole Spot names the pack.
    const m: HostToGame = { t: 'spots', spots: [spot] }
    expect(m.t).toBe('spots')
  })
})

describe('rules on their way to a game', () => {
  const rule = (o: object): Rule => ruleSchema.parse({ id: 'r1', on: true, when: { on: 'moment', key: 'boss-beaten' }, who: {}, then: [{ do: 'points', points: 100 }], limit: { times: 3, per: 'run' }, ...o })
  const limits = { maxPerRun: 10_000, maxPerSecond: 50 }

  test('what the server keeps is left out, and the game only learns that it has to tell', () => {
    const r = gameRule(rule({ who: { tier: 'whale' }, then: [{ do: 'coins', coins: 4000 }, { do: 'badge', name: 'Boss hunter' }, { do: 'points', points: 100 }], limit: { times: 3, per: 'day' } }))
    expect(r).toEqual({ id: 'r1', when: { on: 'moment', key: 'boss-beaten', nth: 1 }, then: [{ do: 'points', points: 100 }], times: 3, report: true })
    expect(JSON.stringify(r)).not.toMatch(/whale|4000|coins|Boss hunter/)
  })
  test('a "when" in words becomes the moment the AI adds, and the words stay behind', () => {
    const r = gameRule(rule({ when: { on: 'words', text: 'somebody pets the dog' }, then: [{ do: 'words', text: 'the dog follows them' }] }))
    expect(r.when).toEqual({ on: 'moment', key: 'rule-r1', nth: 1 })
    expect(r.then).toEqual([{ do: 'words' }])
  })
  test('a game never hears of a rule for the winner of a match, and cannot say that it came true', () => {
    const r = gameRule(rule({ when: { on: 'won' }, then: [{ do: 'coins', coins: 500 }, { do: 'badge', name: 'Winner' }], limit: { times: 1, per: 'day' }, counts: ['versus'] }))
    expect(r).toEqual({ id: 'r1', when: { on: 'moment', key: 'rule-r1', nth: 1 }, then: [], times: 1, report: false })
    // What a winner gets is kept by the site. Everything else would be too late, because the match is over.
    expect(ruleSchema.safeParse({ id: 'r1', on: true, when: { on: 'won' }, who: {}, then: [{ do: 'points', points: 100 }], limit: { times: 1, per: 'run' } }).success).toBe(false)
  })
  test('nothing more is counted than the player can still get', () => {
    expect(gameRule(rule({ limit: { times: 5, per: 'day' } }), 2).times).toBe(2)
    expect(gameRule(rule({ limit: { times: 5, per: 'day' } }), 90).times).toBe(5)
  })
  test('visitors play with the rules that are open to everybody, and nothing is reported', () => {
    const rules = [rule({ id: 'open' }), rule({ id: 'off', on: false }), rule({ id: 'tier', who: { tier: 'whale' } }), rule({ id: 'waits', then: [{ do: 'words', text: 'x y z' }] }), rule({ id: 'kept', then: [{ do: 'badge', name: 'B' }], limit: { times: 1, per: 'ever' } })]
    expect(practiceRules({ rules }, ['waits']).map((r) => [r.id, r.report])).toEqual([['open', false]])
  })
  test('the widest honest score: the limits, times the strongest boost, plus the points of every rule', () => {
    const boost = (times: number) => gameRule(rule({ then: [{ do: 'score', times, seconds: 20 }] }))
    expect(widestScore(limits, [], 100)).toBe(5000)
    expect(widestScore(limits, [], 9999)).toBe(10_000)
    expect(widestScore(limits, [gameRule(rule({}))], 100)).toBe(5300)
    expect(widestScore(limits, [boost(2), boost(3), gameRule(rule({}))], 100)).toBe(15_300)
    expect(widestScore({ maxPerRun: 1e9, maxPerSecond: 1e6 }, [boost(3)], 9999)).toBe(MAX_SCORE)
  })
})

describe('what a creator can set', () => {
  const cc = (settings: object) => pluginsSchema.safeParse({ 'collector-crypt': settings }).success
  test('every plugin has a name and a sentence', () => { for (const id of PLUGIN_IDS) expect(PLUGINS[id].blurb.length).toBeGreaterThan(10) })
  test('nothing is on by default, and a draft without plugins is still fine', () => {
    expect(pluginsSchema.parse({})).toEqual({})
    expect(draftSchema.shape.plugins.parse(undefined) ?? {}).toEqual({})
  })
  test('packs need no form: switching them on is enough, and words and packs are extra', () => {
    expect(pluginsSchema.parse({ 'collector-crypt': {} })).toEqual({ 'collector-crypt': { idea: '', packs: [] } })
    expect(cc({ idea: 'After every gym leader you rip a pack.', packs: ['pokemon_25'] })).toBe(true)
    expect([cc({ idea: 'x'.repeat(601) }), cc({ packs: ['../x'] }), cc({ packs: ['a'.repeat(41)] }), cc({ packs: ['a', 'b', 'c', 'd'] })]).toEqual([false, false, false, false])
  })
})

describe('where a game offers packs', () => {
  const at = { id: 'card-shop', place: 'menu', title: 'Card corner', line: '' }
  const fits = (packs: object[]) => manifestSchema.safeParse({ engine: 1, template: 'fps', title: 'T', tagline: 'T.', controls: [{ keys: 'WASD', action: 'Move' }], scoring: { label: 'Score', maxPerSecond: 1, maxPerRun: 1 },
    theme: { primary: '#336699', secondary: '#99aabb', accent: '#ffaa33', sky: '#88bbee', ground: '#556644', fog: '#aabbcc', time: 'day', weather: 'clear' }, params: {}, packs }).success
  test('up to four places', () => {
    expect([fits([]), fits([at]), fits([{ ...at, place: 'moment' }])]).toEqual([true, true, true])
    expect([4, 5].map((n) => fits(Array.from({ length: n }, (_, i) => ({ ...at, id: `p${i}` }))))).toEqual([true, false])
  })
  test.each([['another place', { place: 'boss' }], ['no title', { title: '  ' }], ['a long title', { title: 'x'.repeat(25) }], ['a long line', { line: 'x'.repeat(81) }], ['a bad id', { id: 'Shop 1' }]])('refuses %s', (_, change) => expect(fits([{ ...at, ...change }])).toBe(false))
})

describe('settings', () => {
  const KEYS = ['CHAIN_MODE', 'SITE_URL', 'SESSION_SECRET', 'OPS_WALLET', 'TREASURY_SEED', 'RPC_URL', 'AI_MODE', 'HIGGSFIELD_KEY_ID', 'HIGGSFIELD_KEY_SECRET',
    'COLLECTOR_CRYPT_MODE', 'COLLECTOR_CRYPT_API_KEY', 'COLLECTOR_CRYPT_APPROVAL', 'JUPITER_API_KEY', 'JUPITER_APPROVAL', 'COUNTRY_HEADER', 'BLOCKED_COUNTRIES', 'PACKS_ALLOWED', 'PACKS_PER_DAY', 'PACK_USD_PER_DAY', 'ROOMS_URL', 'ROOMS_KEY', 'ROOMS_KEY_NUMBER', 'ROOMS_KEY_FILE']
  /** The settings file as a new process with these variables would see it. */
  const load = async (vars: Record<string, string>) => {
    vi.resetModules()
    vi.spyOn(process, 'cwd').mockReturnValue(dir) // No .env file there, so a developer's own settings stay out.
    for (const k of KEYS) vi.stubEnv(k, vars[k] ?? '')
    return import('../src/lib/server/env')
  }
  const real = { SESSION_SECRET: 's'.repeat(32), TREASURY_SEED: 't'.repeat(32), OPS_WALLET: 'ops', RPC_URL: 'https://rpc.test', SITE_URL: 'https://site.test' }
  const main = { ...real, CHAIN_MODE: 'mainnet' }
  const live = { ...main, COLLECTOR_CRYPT_MODE: 'live', COLLECTOR_CRYPT_API_KEY: 'k', COLLECTOR_CRYPT_APPROVAL: 'Jane Doe, 2026-12-01', COUNTRY_HEADER: 'CF-IPCountry' }
  const modes = async (vars: Record<string, string>) => { const s = (await load(vars)).pluginStates(); return [s['collector-crypt'].mode, s.jupiter.mode] }

  test('nothing filled in means a demo with the starting limits', async () => {
    const e = await load({})
    expect(e.env()).toMatchObject({ COLLECTOR_CRYPT_MODE: 'off', PACKS_PER_DAY: 3, PACK_USD_PER_DAY: 100, PACKS_ALLOWED: ['pokemon_25', 'pokemon_50'] })
    expect(e.pluginStates()).toEqual({ jupiter: { mode: 'demo', why: null }, 'collector-crypt': { mode: 'demo', why: null } })
  })
  test('a demo chain is a demo even with every live setting', async () => {
    expect(await modes({ ...live, JUPITER_API_KEY: 'k', JUPITER_APPROVAL: 'legal@ 2026-12-01', CHAIN_MODE: 'demo' })).toEqual(['demo', 'demo'])
  })
  test('real chains start with everything off, and say why', async () => {
    const s = (await load(main)).pluginStates()
    expect([s['collector-crypt'].mode, s.jupiter.mode]).toEqual(['off', 'off'])
    expect(s['collector-crypt'].why).toBeTruthy()
  })
  test('link needs the country header, or nobody could use it', async () => {
    expect(await modes({ ...main, COLLECTOR_CRYPT_MODE: 'link' })).toEqual(['off', 'off'])
    expect(await modes({ ...main, COLLECTOR_CRYPT_MODE: 'link', COUNTRY_HEADER: 'cf-ipcountry' })).toEqual(['link', 'off'])
  })
  test('live on mainnet refuses to start until everything is there', async () => {
    const missing = await load({ ...main, COLLECTOR_CRYPT_MODE: 'live' })
    expect(() => missing.env()).toThrow(/COLLECTOR_CRYPT_API_KEY[^]*COLLECTOR_CRYPT_APPROVAL[^]*COUNTRY_HEADER/)
    for (const gone of ['COLLECTOR_CRYPT_API_KEY', 'COLLECTOR_CRYPT_APPROVAL', 'COUNTRY_HEADER']) {
      const e = await load({ ...live, [gone]: ' ' })
      expect(() => e.env(), gone).toThrow(gone)
    }
    for (const note of ['true', 'yes', '2026-12-01', 'pending', 'Jane Doe', 'Jane Doe, 2999-01-01', 'Jane Doe, 2026-13-45']) {
      const e = await load({ ...live, COLLECTOR_CRYPT_APPROVAL: note })
      expect(() => e.env(), note).toThrow('COLLECTOR_CRYPT_APPROVAL')
    }
    expect(await modes(live)).toEqual(['live', 'off'])
  })
  test('swaps need their own key and approval', async () => {
    expect(await modes({ ...live, JUPITER_API_KEY: 'k' })).toEqual(['live', 'off'])
    expect(await modes({ ...live, JUPITER_APPROVAL: 'Jane Doe, 2026-12-01' })).toEqual(['live', 'off'])
    expect(await modes({ ...live, JUPITER_API_KEY: 'k', JUPITER_APPROVAL: 'Jane Doe, 2026-12-01' })).toEqual(['live', 'live'])
  })
  test('devnet may run live with test money and without an agreement, but never swaps', async () => {
    expect(await modes({ ...real, CHAIN_MODE: 'devnet', COLLECTOR_CRYPT_MODE: 'live', JUPITER_API_KEY: 'k', JUPITER_APPROVAL: 'Jane Doe, 2026-12-01' })).toEqual(['live', 'off'])
  })
  test('unknown countries and the starting list are blocked', async () => {
    const e = await load(live)
    const from = (v?: string) => e.countryOf(new Headers(v === undefined ? {} : { 'cf-ipcountry': v }))
    expect([from('de'), from(), from(''), from('XX'), from('T1'), from('DE, US')]).toEqual(['DE', null, null, null, null, null])
    for (const c of [null, 'US', 'PR', 'KP', 'CU', 'IR', 'SY', 'SG', 'UA']) expect(e.countryBlocked(c), String(c)).toBe(true)
    for (const c of ['DE', 'FR', 'BR']) expect(e.countryBlocked(c), c).toBe(false)
  })
  test('without the setting a visitor cannot name a country', async () => {
    const e = await load(main)
    expect(e.countryOf(new Headers({ 'cf-ipcountry': 'DE' }))).toBeNull()
  })
  test('lists are cleaned, and nonsense stops the start', async () => {
    const e = await load({ BLOCKED_COUNTRIES: ' us, de ,', PACKS_ALLOWED: 'pokemon_25' })
    expect([e.env().BLOCKED_COUNTRIES, e.env().PACKS_ALLOWED]).toEqual([['US', 'DE'], ['pokemon_25']])
    for (const bad of [{ BLOCKED_COUNTRIES: 'USA' }, { BLOCKED_COUNTRIES: 'US;DE' }, { BLOCKED_COUNTRIES: ',' }, { PACKS_ALLOWED: 'https://x' }, { PACKS_PER_DAY: '-1' }, { PACKS_PER_DAY: '2.5' }, { PACK_USD_PER_DAY: 'lots' }, { COUNTRY_HEADER: 'cf ipcountry' }, { COLLECTOR_CRYPT_MODE: 'on' }] as Record<string, string>[]) {
      const x = await load(bad)
      expect(() => x.env(), JSON.stringify(bad)).toThrow()
    }
  })
  test('without the address of a rooms program there is none, and nothing asks for one', async () => {
    for (const vars of [{}, { ROOMS_URL: '  ' }, { ROOMS_KEY_NUMBER: '3' }, main] as Record<string, string>[]) { const e = await load(vars); e.env(); expect(e.roomsAt()).toBeNull() }
  })
  test('the rooms program gets the key that npm run rooms:key prints, and no other', async () => {
    const at = async (vars: Record<string, string>) => (await load({ ...main, ROOMS_URL: 'https://rooms.test', ...vars })).roomsAt()!
    const [plain, second, own] = [await at({}), await at({ ROOMS_KEY_NUMBER: '2' }), await at({ ROOMS_KEY: 'k'.repeat(43) })]
    expect(plain.url).toBe('https://rooms.test')
    expect(plain.mac('stats')).toBe(macOf(roomsKey(real.SESSION_SECRET))('stats'))
    expect(second.mac('stats')).toBe(macOf(roomsKey(real.SESSION_SECRET, 2))('stats'))
    expect(own.mac('stats')).toBe(macOf('k'.repeat(43))('stats'))
    expect(new Set([plain, second, own].map((w) => w.mac('stats'))).size).toBe(3)
  })
  test('an address or a key that cannot work stops the start, in words that help', async () => {
    const says = async (vars: Record<string, string>) => { const e = await load(vars); try { e.env(); return '' } catch (x) { return String(x) } }
    for (const url of ['http://rooms.test', 'https://rooms.test/path', 'rooms.test', 'ftp://rooms.test']) expect(await says({ ...main, ROOMS_URL: url }), url).toMatch(/ROOMS_URL|address/i)
    expect(await says({ ...main, ROOMS_URL: 'https://rooms.test', ROOMS_KEY: 'short' })).toContain('ROOMS_KEY')
    // In a demo on this computer the key in the source code is enough. On a public address it would let anybody in.
    expect(await says({ ROOMS_URL: 'http://localhost:3400' })).toBe('')
    expect(await says({ ROOMS_URL: 'https://rooms.test', SITE_URL: 'https://demo.test' })).toContain('SESSION_SECRET')
    expect(await says({ SITE_URL: 'https://demo.test' })).toBe('')
    // With a file for the key a site with play money may use the secret that it has made for itself.
    expect(await says({ ROOMS_URL: 'https://demo.test', SITE_URL: 'https://demo.test', ROOMS_KEY_FILE: '/rooms-key/key' })).toBe('')
  })
  test('.env.example starts, and shows the built-in country list', async () => {
    const file = readFileSync(path.join(import.meta.dirname, '..', '.env.example'), 'utf8')
    const vars = Object.fromEntries([...file.matchAll(/^([A-Z_]+)=(.*)$/gm)].map((m) => [m[1]!, m[2]!]))
    const e = (await load(vars)).env()
    expect(e.COLLECTOR_CRYPT_MODE).toBe('off')
    expect(file.split(/\r?\n/)).toContain(`# BLOCKED_COUNTRIES=${e.BLOCKED_COUNTRIES.join(',')}`)
  })
})

describe('tables', () => {
  test('an older database gets them, keeps its rows, and holds the rules', async () => {
    vi.resetModules()
    vi.stubEnv('DATA_DIR', dir)
    vi.stubEnv('CHAIN_MODE', 'demo')
    vi.spyOn(process, 'cwd').mockReturnValue(dir)
    const holder = globalThis as unknown as { __plootDb?: DatabaseSync }
    const open = async () => { vi.resetModules(); const m = await import('../src/lib/server/db'); opened.push(m.db()); return m }

    // A database from before there were plugins, with a game in it.
    const old = await open()
    const addGame = (m: typeof old, id: string) => m.run(`INSERT INTO games(id, slug, prompt, template, builder, name, symbol, description, logo, economy, creator, treasury, target_usd, created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, id, id, 'p', 'fps', 'claude', 'N', 'SYM', '', '/x.png', '{}', 'c', 't', 1, 1)
    addGame(old, 'g1')
    old.db().exec('DROP TABLE plugin_orders; DROP TABLE plugin_consents; DROP TABLE game_plugins')
    old.db().close(); opened.pop(); delete holder.__plootDb

    const d = await open()
    expect(d.all<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE '%plugin%' ORDER BY name`).map((t) => t.name)).toEqual(['game_plugins', 'plugin_consents', 'plugin_orders'])
    expect(d.get('SELECT id FROM games')).toEqual({ id: 'g1' })

    const order = (id: string, wallet: string, status = 'quoted', extra: { mode?: string; memo?: string | null; game?: string } = {}) =>
      d.run('INSERT INTO plugin_orders(id, plugin, game_id, spot_id, wallet, mode, status, usdc, shown, memo, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,1,1)',
        id, 'collector-crypt', extra.game ?? 'g1', 'shop', wallet, extra.mode ?? 'demo', status, '25000000', '{}', extra.memo ?? null)
    order('o1', 'w1')
    for (const s of ['quoted', 'swapping', 'paying', 'paid']) {
      d.run('UPDATE plugin_orders SET status = ? WHERE id = ?', s, 'o1')
      expect(() => order('o2', 'w1'), s).toThrow(/UNIQUE/)
    }
    order('o3', 'w2')
    for (const s of ['opened', 'refund_due', 'refunded', 'closed']) {
      d.run('UPDATE plugin_orders SET status = ? WHERE id = ?', s, 'o1')
      order(`next-${s}`, 'w1', 'closed')
    }
    order('o4', 'w1')
    expect(() => order('o5', 'w5', 'payed')).toThrow(/CHECK/)
    expect(() => order('o5', 'w5', 'quoted', { mode: 'off' })).toThrow(/CHECK/)
    expect(() => order('o5', 'w5', 'quoted', { game: 'nope' })).toThrow(/FOREIGN KEY/)
    order('m1', 'w6', 'paid', { memo: 'memo' })
    expect(() => order('m2', 'w7', 'paid', { memo: 'memo' })).toThrow(/UNIQUE/)

    // A launch that never happened is deleted, and its plugin settings go with it.
    addGame(d, 'g2')
    d.run('INSERT INTO game_plugins VALUES(?,?,?,?)', 'g2', 'jupiter', '{}', 1)
    d.run('DELETE FROM games WHERE id = ?', 'g2')
    expect(d.all('SELECT * FROM game_plugins')).toEqual([])
    expect(() => d.run('DELETE FROM games WHERE id = ?', 'g1')).toThrow(/FOREIGN KEY/)
    delete holder.__plootDb
  })
})
