import { afterAll, describe, expect, test, vi } from 'vitest'
import { holdPlace } from '../src/components/hold-place'
import { addressesIn, append, earningOf, flip, MARK_IDS, marks, newer, readChoice, renew, SORT_IDS, writeChoice, type Choice, type Found, type Mark, type Sort } from '../src/lib/explore'
import type { GameCard } from '../src/lib/types'
import { contest, DAY, event, fees, HOUR, kit, plan, wallet } from './kit'

// Finding a coin among many: the search, every order, every filter, pages without doubles, and a list that stays fresh.

const OWN = 'CgMiv9LbNyy1NRtbeocPeFhmMBADYVfhHayCNqKC34aW'
const k = await kit('explore')
const { pinCoin } = await import('../src/lib/server/platform')
const { games, rounds, run } = k
const { catchUp, findGames, listGames, liveCards, lookAgain } = await import('../src/lib/server/explore')
const { planEvent } = await import('../src/lib/server/creator')
const { GET } = await import('../src/app/api/games/route')
afterAll(() => { const h = globalThis as unknown as { __plootBoard?: { timer?: NodeJS.Timeout } }; clearInterval(h.__plootBoard?.timer); delete h.__plootBoard })

const paying = { treasury: plan({ fees: fees({ prizes: 50, events: 50 }), contests: [contest({ share: 10 })] }) }
const ask = async (query: string) => { const r = await GET(new Request(`http://localhost:3101/api/games?${query}`), { params: Promise.resolve({}) }); return { status: r.status, body: await r.json() } }
const set = (id: string, what: Record<string, string | number | null>) => run(`UPDATE games SET ${Object.keys(what).map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, ...Object.values(what), id)

describe('what somebody picks', () => {
  const read = (query: string) => { const p = new URLSearchParams(query); return readChoice((n) => p.get(n)) }
  test('comes back the same from the address of the page', () => {
    const choices: Choice[] = [
      { sort: 'played', q: '', kind: null, is: [] }, { sort: 'move', q: 'Café & Co = 50%, no?', kind: 'racer', is: ['earn', 'building', 'bonded'] }, { sort: 'new', q: '$MOSS', kind: null, is: ['unbonded'] },
    ]
    for (const c of choices) expect(read(writeChoice(c))).toEqual(c)
    expect(writeChoice(choices[0]!)).toBe('')
    expect(writeChoice({ ...choices[0]!, is: ['earn', 'event'] })).toBe('is=earn,event')
  })
  test('nonsense in the address is left out', () => {
    expect(read('sort=price&kind=chess&is=earn,rich,,earn&q=%20%20')).toEqual({ sort: 'played', q: '', kind: null, is: ['earn'] })
    expect(read(`q=${'x'.repeat(5000)}`).q).toHaveLength(200)
  })
  test('bonded and not bonded switch each other off', () => {
    expect(flip(['earn', 'bonded'], 'unbonded')).toEqual(['earn', 'unbonded'])
    expect(flip(['unbonded'], 'bonded')).toEqual(['bonded'])
    expect(flip(['bonded'], 'bonded')).toEqual([])
    expect(marks(['bonded', 'unbonded'])).toEqual(['unbonded'])
  })
})

describe('with a few coins', async () => {
  const [moss, cafe, third] = [await k.game(paying), await k.game(paying), await k.game()]
  set(moss.id, { name: 'Moss Market', symbol: 'MOSS' })
  set(cafe.id, { name: 'Café Noir 2', symbol: 'NOIR', description: 'Better than Moss Market.' })
  set(third.id, { name: 'Tin Comet', symbol: 'COMET' })
  const found = (q: string) => findGames({ q }).games.map((g) => g.symbol).sort()

  test('the search knows the name and the ticker, however they are typed', () => {
    for (const q of ['moss', ' MOSS  market ', 'mossmarket', '$moss', '$ Moss', 'ss ma']) expect(found(q), q).toEqual(['MOSS'])
    for (const q of ['cafe', 'CAFÉ', 'noir 2', 'noir2']) expect(found(q), q).toEqual(['NOIR'])
    expect(found('m')).toEqual(['COMET', 'MOSS'])
    // The end of an old link, the title of a page, and words in another order.
    for (const q of ['moss-market', 'Moss Market ($MOSS)', 'market moss', 'moss_market', '"moss market"']) expect(found(q), q).toEqual(['MOSS'])
    for (const q of ['moss comet', 'moss, noir', '- -', '...', '!?']) expect(found(q), q).toEqual([])
    // The dollar sign asks for the ticker, and signs that mean something to a database are only signs.
    expect(found('$market')).toEqual([])
    for (const q of ['%', '_', "' OR 1=1 --", '\\', '$']) expect(() => found(q), q).not.toThrow()
    expect([found('%'), found('_')]).toEqual([[], []])
  })

  test('an address finds its coin alone, in a link, and never by accident', () => {
    const mint = k.row(moss.id).mint!
    const sol = 'So11111111111111111111111111111111111111112', inside = encodeURIComponent(`https://other.test/token/${mint}`)
    for (const q of [mint, ` ${mint}.`, mint.toLowerCase(), `https://ploot.test/g/${mint}?x=1`, `https://other.test/token/${mint}`, `${mint.slice(0, 20)}\n${mint.slice(20)}`,
      // Both sides of a pair, in either order, and links inside of links.
      `https://other.test/swap/${sol}-${mint}`, `https://other.test/swap?from=${mint}&to=${sol}`, `CA: ${mint} pair ${wallet()}`, `https://other.test/url?q=${inside}`, `https://other.test/r?u=${encodeURIComponent(inside)}`]) {
      const f = findGames({ q })
      expect([f.address, f.games.map((g) => g.id)], q).toEqual([mint, [moss.id]])
    }
    const unknown = findGames({ q: wallet() })
    expect([unknown.address, unknown.total]).toEqual([null, 0])
    expect(findGames({ q: 'moss' }).address).toBeUndefined()
    expect(findGames({}).address).toBeUndefined()
    expect(addressesIn('A very long name of a coin with many words')).toEqual([])
    for (const broken of ['%', '%E0%A4%A', '%zz', '%25252F', '%2F'.repeat(60)]) expect(addressesIn(broken), broken).toEqual([])
  })

  test('words that are as long as an address together are words', () => {
    // 36 letters without the spaces. It said that no coin has this address.
    set(third.id, { name: 'The Haunted Lighthouse Treasure' })
    const f = findGames({ q: 'the haunted lighthouse treasure island' })
    expect([f.address, f.total]).toEqual([undefined, 0])
    expect(findGames({ q: 'the haunted lighthouse treasure' }).games.map((g) => g.id)).toEqual([third.id])
    set(third.id, { name: 'Tin Comet' })
  })

  test('what can be earned, an event and a coin that is gone show at the next look', async () => {
    const is = (m: Mark) => findGames({ is: [m] }).games.map((g) => g.id)
    expect(is('earn')).toEqual([])
    rounds.openRounds(moss.id)
    expect(is('earn')).toEqual([moss.id])
    expect(findGames({ sort: 'earn' }).games[0]!.id).toBe(moss.id)
    planEvent(k.row(cafe.id), cafe.creator, event(2 * HOUR, DAY))
    expect(is('event')).toEqual([])
    k.pass(3 * HOUR)
    rounds.openRounds(cafe.id)
    expect(is('event')).toEqual([cafe.id])
    set(third.id, { status: 'failed' })
    expect(findGames({}).total).toBe(2)
    set(third.id, { status: 'live' })
  })

  test('the API says no to what it does not know', async () => {
    for (const bad of ['sort=price', 'kind=chess', 'is=earn,rich', 'limit=61', 'limit=0', 'limit=x', `q=${'x'.repeat(201)}`, 'after=1', 'after=~~x', 'after=a~b~c~d', `after=${'1'.repeat(200)}`, 'sort=new&after=1~2~x', 'only=nope', `only=${Array(61).fill(OWN).join(',')}`]) {
      expect((await ask(bad)).status, bad.slice(0, 60)).toBe(400)
    }
    const { status, body } = await ask('q=&kind=&is=&sort=&after=')
    expect([status, body.total, body.next, body.counts.all]).toEqual([200, 3, null, 3])
  })
})

describe('coming back to a list', () => {
  const list = (at: number) => ({ at }) as Found
  test('the one from the screen on the way back, the one from the page on a new visit', () => {
    const [old, late] = [list(1), list(2)]
    expect(newer(old, late)).toBe(late)
    expect(newer(late, old)).toBe(late)
    // Going back brings the very same list again, but the one from the screen has more pages in it.
    const same = list(1)
    expect(newer(old, same)).toBe(same)
    expect([newer(old, undefined), newer(undefined, old), newer(undefined, undefined)]).toEqual([old, old, undefined])
  })

  test('the page stays where the browser put it, until somebody moves it', () => {
    const page = Object.assign(new EventTarget(), { scrollY: 0, scrollTo(o: { top: number }) { go(o.top) } })
    const go = (y: number) => { page.scrollY = y; page.dispatchEvent(new Event('scroll')) }
    Object.defineProperty(globalThis, 'scrollY', { configurable: true, get: () => page.scrollY })
    for (const f of ['addEventListener', 'removeEventListener', 'scrollTo'] as const) vi.stubGlobal(f, page[f].bind(page))
    // The browser goes to the old place, then the page is loaded again and jumps up.
    page.scrollY = 90; holdPlace(); go(420); go(0)
    expect(page.scrollY).toBe(420)
    // Only once, and never against a finger or a key.
    go(0)
    expect(page.scrollY).toBe(0)
    for (const e of ['touchstart', 'keydown', 'wheel', 'pointerdown']) { holdPlace(); go(420); page.dispatchEvent(new Event(e)); go(0); expect(page.scrollY, e).toBe(0) }
    // Back to a page that was at its top.
    page.scrollY = 500; holdPlace(); go(0)
    expect(page.scrollY).toBe(0)
    page.dispatchEvent(new Event('keydown'))
    vi.unstubAllGlobals()
    Reflect.deleteProperty(globalThis, 'scrollY')
  })
})

test('a shared view keeps its sort and its filters: no page says that its address is another one', async () => {
  const [explore, stats] = [await import('../src/app/explore/page'), await import('../src/app/stats/page')]
  for (const { metadata } of [explore, stats]) {
    expect(metadata.alternates?.canonical).toBeUndefined()
    expect(metadata.openGraph).toMatchObject({ title: expect.stringContaining('Ploot'), description: metadata.description })
    expect(metadata.openGraph!.url).toBeUndefined()
  }
})

describe('with many coins', () => {
  /** Straight into the database, with equal numbers here and there. */
  const seedOf = { n: 3 }
  const random = () => { seedOf.n = (seedOf.n * 16807) % 2147483647; return seedOf.n / 2147483647 }
  const ids: string[] = []
  const KINDS = ['racer', 'runner', 'fps'] as const
  function many(n: number) {
    const base = k.row(k.get<{ id: string }>(`SELECT id FROM games WHERE status = 'live' LIMIT 1`)!.id)
    const columns = Object.keys(base) as (keyof typeof base)[]
    for (let i = 0; i < n; i++) {
      const id = `many${ids.length}`, born = Date.now() - Math.floor(random() * 40) * HOUR
      const row = { ...base, id, slug: id, name: `Coin ${ids.length}`, symbol: `C${ids.length}`, template: KINDS[ids.length % 3]!, mint: wallet(), pool: wallet(), treasury: wallet(), creator: wallet(), economy: JSON.stringify({ ...JSON.parse(base.economy), ...paying }), launched_at: born, created_at: born,
        market_cap_usd: Math.floor(random() * 20) * 1000, volume_usd: Math.floor(random() * 15) * 100, quote_raised: String(Math.floor(random() * 10) * 1e9), quote_target: String(10e9), graduated_at: random() < 0.2 ? born : null, opened_day: null, opened_week: null }
      run(`INSERT INTO games(${columns.join(',')}) VALUES(${columns.map(() => '?').join(',')})`, ...columns.map((c) => row[c]))
      for (const [ago, cap] of [[30, 1000 + Math.floor(random() * 5) * 100], [0, 1200]]) run('INSERT INTO prices(game_id, ts, price_usd, market_cap_usd) VALUES(?,?,0,?)', id, Date.now() - ago! * HOUR, cap!)
      for (let p = 0; p < Math.floor(random() * 4); p++) k.played(id, wallet(), 1)
      if (random() < 0.3) k.L.post({ gameId: id, account: 'treasury', kind: 'treasury_fee', usd: 1, quote: BigInt(Math.floor(random() * 5)) * 100_000_000n, ref: `seed-${id}`, to: 'prizes' })
      if (random() < 0.5) rounds.openRounds(id)
      ids.push(id)
    }
    if (!k.get('SELECT 1 FROM games WHERE mint = ?', OWN)) run('UPDATE games SET mint = ? WHERE id = ?', OWN, 'many7')
    pinCoin(k.row('many7'), wallet())
    catchUp()
  }

  const NUMBER: Record<Sort, (g: GameCard) => number> = {
    played: (g) => g.players24h, new: (g) => g.createdAt, top: (g) => g.marketCapUsd, volume: (g) => g.volumeUsd,
    move: (g) => (g.change24h === null ? -1 : Math.abs(g.change24h)), earn: (g) => earningOf(g)?.usd ?? -1, bond: (g) => (g.graduated ? -1 : g.bondProgress),
  }
  const FITS: Record<Mark, (g: GameCard) => boolean> = { earn: (g) => earningOf(g) !== null, event: (g) => !!g.prize?.event, building: (g) => g.milestone.state === 'building', bonded: (g) => g.graduated, unbonded: (g) => !g.graduated }
  const pages = (sort: Sort, limit: number, between = () => {}) => {
    let list: GameCard[] = [], after: string | null | undefined, doubles = 0
    do {
      const f = findGames({ sort, limit, after: after ?? undefined })
      const grown = append(list, f.games)
      doubles += list.length + f.games.length - grown.length
      list = grown; after = f.next; between()
    } while (after)
    return { list, doubles }
  }

  test('cards are the same as the ones on their pages', () => {
    many(130)
    expect(liveCards()).toHaveLength(133)
    for (const g of liveCards()) expect(g).toEqual(games.gameCard(k.row(g.id)))
  })

  test.each(SORT_IDS)('sorted by %s: the largest first, our own coin before all, and pages that fit together', (sort) => {
    const all = findGames({ sort, limit: 1000 }).games
    expect(all).toHaveLength(133)
    expect([all[0]!.mint, all.filter((g) => g.platform).length]).toEqual([OWN, 1])
    const numbers = all.slice(1).map(NUMBER[sort])
    expect(numbers).toEqual([...numbers].sort((a, b) => b - a))
    expect(new Set(numbers).size).toBeGreaterThan(2)
    for (const limit of [1, 7, 48]) {
      const { list, doubles } = pages(sort, limit)
      expect([list.map((g) => g.id), doubles]).toEqual([all.map((g) => g.id), 0])
    }
  })

  test('the order changes between two pages: nobody is there twice, and nobody who stood still is missing', () => {
    let n = 0
    const moved = new Set<string>()
    const { list } = pages('top', 10, () => {
      for (let i = 0; i < 6; i++) { const id = ids[(n += 17) % ids.length]!; moved.add(id); set(id, { market_cap_usd: Math.floor(random() * 20) * 1000 }) }
      catchUp()
    })
    const seen = list.map((g) => g.id)
    expect(new Set(seen).size).toBe(seen.length)
    for (const g of liveCards()) if (!moved.has(g.id)) expect(seen, g.id).toContain(g.id)
  })

  test('filters and what they promise, in every combination', () => {
    const all = liveCards()
    for (let bits = 0; bits < 1 << MARK_IDS.length; bits++) for (const kind of [null, 'racer', 'golf'] as const) for (const q of ['', 'coin 1']) {
      const is = MARK_IDS.filter((_, i) => bits & (1 << i))
      if (is.includes('bonded') && is.includes('unbonded')) continue
      const fits = (g: GameCard, o: { is?: Mark[]; kind?: string | null; q?: string } = {}) => (o.is ?? is).every((m) => FITS[m](g)) && (o.kind === undefined ? !kind || g.template === kind : !o.kind || g.template === o.kind) && g.name.toLowerCase().includes(o.q ?? q)
      const f = findGames({ is, kind, q, limit: 1000 })
      const why = `${is} ${kind} ${q}`
      expect(new Set(f.games.map((g) => g.id)), why).toEqual(new Set(all.filter((g) => fits(g)).map((g) => g.id)))
      expect([f.total, f.counts.all], why).toEqual([f.games.length, all.length])
      for (const m of MARK_IDS) expect(f.counts.marks[m], `${why}: with ${m}`).toBe(all.filter((g) => fits(g, { is: flip(is.filter((x) => x !== m), m) })).length)
      for (const { id, n } of f.counts.kinds) expect(n, `${why}: ${id}`).toBe(all.filter((g) => fits(g, { kind: id })).length)
      expect(f.counts.kinds.map((x) => x.id).sort()).toEqual([...new Set(all.map((g) => g.template))].sort())
      expect(Object.keys(f.counts.without).sort(), why).toEqual([...is.map((m) => (m === 'unbonded' ? 'bonded' : m)), ...(kind ? ['kind'] : []), ...(q ? ['q'] : [])].sort())
      if (q) expect(f.counts.without.q, why).toBe(all.filter((g) => fits(g, { q: '' })).length)
      if (kind) expect(f.counts.without.kind, why).toBe(all.filter((g) => fits(g, { kind: null })).length)
      for (const m of is) expect(f.counts.without[m === 'unbonded' ? 'bonded' : m], why).toBe(all.filter((g) => fits(g, { is: is.filter((x) => x !== m) })).length)
    }
  })

  test('everything that changes a card is noticed without looking at all of them', async () => {
    const card = (id: string) => liveCards().find((g) => g.id === id)!
    const [a, b, c, d, e] = ['many40', 'many41', 'many42', 'many43', 'many44'] as const
    // Far from the front of the line, so that it is not simply their turn.
    for (let i = 0; i < 62; i++) catchUp()
    const line = () => [...(globalThis as unknown as { __plootBoard: { entries: Map<string, unknown> } }).__plootBoard.entries.keys()]
    for (const id of [a, b, c, d, e]) set(id, { volume_usd: 77 })
    catchUp()
    expect(line().slice(0, 10).some((id) => [a, b, c, d, e].includes(id as typeof a))).toBe(false)

    const before = card(a).players24h
    k.played(a, wallet(), 5)
    set(b, { market_cap_usd: 987_654 })
    k.L.post({ gameId: c, account: 'treasury', kind: 'treasury_fee', usd: 1, quote: 5_000_000_000n, ref: 'more', to: 'prizes' })
    rounds.openRounds(c)
    planEvent(k.row(d), k.row(d).creator, event(3 * HOUR, DAY))
    set(e, { status: 'failed' })
    // Until the timer comes, the list is the one of the last look.
    expect(card(b).marketCapUsd).not.toBe(987_654)
    catchUp()
    expect(card(a).players24h).toBe(before + 1)
    expect(card(b).marketCapUsd).toBe(987_654)
    expect(earningOf(card(c))!.usd).toBeGreaterThan(1)
    expect(card(d).prize?.event ?? false).toBe(false)
    expect(card(e)).toBeUndefined()
    // Nothing is written when an event begins: only the time has come.
    run(`UPDATE rounds SET status = 'running', quote = '1000000000' WHERE game_id = ? AND kind = 'event'`, d)
    catchUp()
    k.pass(3 * HOUR + 60_000)
    catchUp()
    expect(card(d).prize).toMatchObject({ event: true })
    // And a new coin is there at the next look.
    const n = findGames({}).total
    many(1)
    expect(findGames({ sort: 'new' }).total).toBe(n + 1)
  })

  test('new numbers for the coins on a screen, and the order stays', () => {
    const shown = listGames({ sort: 'top', limit: 20 })
    const [last] = shown.slice(-1)
    set(last!.id, { market_cap_usd: 5_000_000 })
    catchUp()
    const again = lookAgain(shown.map((g) => g.mint), { sort: 'top' })
    expect(again.games).toHaveLength(20)
    expect([again.first[0], again.first[1]]).toEqual([OWN, last!.mint])
    const after = renew(shown, again.games)
    expect(after.map((g) => g.id)).toEqual(shown.map((g) => g.id))
    expect(after.at(-1)!.marketCapUsd).toBe(5_000_000)
  })

  test('a coin that cannot be worked out does not take the others with it', () => {
    const n = liveCards().length
    set('many50', { economy: '{broken', market_cap_usd: 1 })
    run(`UPDATE rounds SET rules = '{broken' WHERE game_id = 'many50'`)
    catchUp()
    expect(liveCards().length).toBeGreaterThanOrEqual(n - 1)
  })
})
