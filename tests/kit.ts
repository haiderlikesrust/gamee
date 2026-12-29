import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import bs58 from 'bs58'
import nacl from 'tweetnacl'
import { afterAll, beforeAll, expect, vi } from 'vitest'
import { blankEconomy } from '../src/lib/rules'
import type { Contest, CupInput, Economy, Manifest, Rule } from '../src/lib/types'

// A demo chain, a database and a clock of its own for tests about money, rounds and rules.

export const HOUR = 3_600_000
export const DAY = 24 * HOUR
export const SOL = 1_000_000_000n
export const UNIT = 1_000_000n
export const wallet = () => bs58.encode(nacl.sign.keyPair().publicKey)

/** Call it once, at the top of a file: the server modules read the environment when they are imported. */
export async function kit(name: string, more: Record<string, string> = {}) {
  const DATA = mkdtempSync(path.join(tmpdir(), `ploot-${name}-`))
  Object.assign(process.env, { DATA_DIR: DATA, CHAIN_MODE: 'demo', AI_MODE: 'demo', SITE_URL: 'http://localhost:3101', OPS_HAIRCUT_BPS: '1000', ...more })
  // Only the clock stands still. A Wednesday, half past eleven UTC.
  beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2027, 0, 13, 11, 30) }) })
  vi.stubGlobal('fetch', async () => { throw new Error('offline') })

  const D = await import('../src/lib/server/db')
  const L = await import('../src/lib/server/ledger')
  const { chain, ChainError } = await import('../src/lib/server/chain')
  const { claimGameFees, syncGame } = await import('../src/lib/server/chain/sync')
  const { demoEarned } = await import('../src/lib/server/chain/demo')
  const games = await import('../src/lib/server/games')
  const launch = await import('../src/lib/server/launch')
  const treasury = await import('../src/lib/server/treasury')
  const rounds = await import('../src/lib/server/rounds')
  const { resetPriceCache } = await import('../src/lib/server/chain/price')

  afterAll(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    D.db().close()
    rmSync(DATA, { recursive: true, force: true })
  })

  let n = 0
  const row = (id: string) => games.gameById(id)!
  const pass = (ms: number) => { vi.setSystemTime(Date.now() + ms); resetPriceCache() }
  /** To this hour of the next UTC day, and a minute more, because rounds wait a moment for the last runs. */
  const nextDay = (hour = 0) => pass(games.utcDay(Date.now()) + DAY + hour * HOUR + 60_000 - Date.now())

  /** A new version with this manifest. */
  function publish(id: string, more: Partial<Manifest> = {}, code = '') {
    const version = (row(id).version_n ?? 0) + 1
    const dir = path.join(DATA, 'games', id, `v${version}`)
    mkdirSync(dir, { recursive: true })
    const theme = { primary: '#112233', secondary: '#112233', accent: '#112233', sky: '#112233', ground: '#112233', fog: '#112233', time: 'day', weather: 'clear' }
    writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ engine: 1, template: 'racer', title: 'T', tagline: '', controls: [], scoring: { label: 'Points', maxPerSecond: 1000, maxPerRun: 1_000_000 }, theme, params: {}, ...more }))
    writeFileSync(path.join(dir, 'main.js'), code)
    D.run(`INSERT INTO versions(game_id, n, status, notes, created_at) VALUES(?,?,'live','',?)`, id, version, Date.now())
    D.run('UPDATE games SET version_n = ? WHERE id = ?', version, id)
  }

  async function trade(id: string, owner: string, side: 'buy' | 'sell', amount: bigint) {
    const { signable } = await chain().prepareSwap(games.gameRef(row(id)), owner, side, amount, 5000)
    await chain().settle(signable.intent, `demo:${signable.intent}`)
    games.forgetBalance(owner, row(id).mint)
  }

  /** Trading of many others: so many lamports of creator fees come in, and are claimed. Half of it goes to the treasury. */
  async function earn(id: string, lamports: bigint) {
    demoEarned(row(id).mint!, lamports)
    await claimGameFees(id)
  }

  /**
   * A live game with a coin, some trading behind it and fees in its treasury. Its first own version is out, so coins can be won.
   * open: false for one that the AI is still building. earned: lamports of creator fees beyond those of its buyers here, as if
   * many others had traded before. That is what a treasury of some size takes now that pump.fun gives a creator 0.3%.
   */
  async function game(economy: Partial<Economy> = {}, o: { buyers?: string[]; manifest?: Partial<Manifest>; open?: boolean; earned?: bigint } = {}) {
    const creator = wallet()
    const id = `game${++n}`
    const p = await chain().prepareLaunch({ gameId: id, creator, name: `Rain Line ${n}`, symbol: 'RAIN', metadataUri: 'http://localhost:3101/m/', firstBuy: 0n })
    await chain().settle(p.signable.intent, `demo:${p.signable.intent}`)
    D.run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, economy, creator, treasury, mint, pool, target_usd, created_at, launched_at)
           VALUES(?,?,'live','','racer','claude',?,'RAIN','','',?,?,?,?,?,100000000,?,?)`,
      id, `rain-${n}`, `Rain Line ${n}`, JSON.stringify({ ...blankEconomy(), ...economy }), creator, p.treasury, p.mint, p.pool, Date.now(), Date.now())
    // Runs in these tests began a minute before they are written down.
    if (o.open !== false) D.run('UPDATE games SET prizes_at = ? WHERE id = ?', Date.now() - HOUR, id)
    publish(id, o.manifest)
    const buyers = o.buyers ?? [creator]
    for (const b of buyers) await trade(id, b, 'buy', 5n * SOL)
    const more = o.earned ?? BigInt(buyers.length) * 185_000_000n
    if (more > 0n) demoEarned(p.mint, more)
    await syncGame(id)
    await claimGameFees(id)
    return { id, slug: `rain-${n}`, creator }
  }

  /** A finished run that counts, straight into the database. */
  let runs = 0
  function played(id: string, who: string | null, score: number, o: { at?: number; plain?: number | null; accepted?: boolean; event?: string } = {}) {
    const [at, run] = [o.at ?? Date.now(), `run${++runs}`]
    D.run('INSERT INTO sessions(id, game_id, version_n, wallet, tier, started_at, last_seen, runs) VALUES(?,?,1,?,?,?,?,1)', `s-${run}`, id, who, 'everyone', at, at)
    D.run('INSERT INTO runs(id, session_id, game_id, wallet, started_at, ended_at, score, plain, accepted, round_id) VALUES(?,?,?,?,?,?,?,?,?,?)',
      run, `s-${run}`, id, who, at - 60_000, at, score, o.plain === undefined ? score : o.plain, o.accepted === false ? 0 : 1, o.event ?? null)
  }

  /** The pots add up to the books, nothing is promised twice, and the wallet holds what the books say, apart from moves that were cut off. */
  async function balanced(id: string) {
    const [books, parts] = [L.treasury(id), L.pots(id)]
    const sum = (k: 'quote' | 'coin') => Object.values(parts).reduce((a, p) => a + p[k], 0n)
    expect([sum('quote'), sum('coin')]).toEqual([books.quote, books.coin])
    for (const [pot, p] of Object.entries(parts)) expect([pot, p.quote >= 0n, p.coin >= 0n]).toEqual([pot, true, true])
    for (const pot of ['prizes', 'events'] as const) {
      const held = D.all<{ quote: string; coin: string }>(`SELECT quote, coin FROM rounds WHERE game_id = ? AND status IN ('running','paying') AND ${pot === 'events' ? `kind = 'event'` : `kind <> 'event'`}`, id)
      expect(held.reduce((a, r) => a + BigInt(r.quote), 0n) <= parts[pot].quote).toBe(true)
      expect(held.reduce((a, r) => a + BigInt(r.coin), 0n) <= parts[pot].coin).toBe(true)
    }
    return books
  }
  async function walletFits(id: string) {
    const books = await balanced(id)
    // Creator fees that no claim has divided yet lie there too, and are in no pot.
    expect([await chain().quoteBalance(row(id).treasury), await chain().coinBalance(row(id).treasury, row(id).mint!)]).toEqual([books.quote + L.unsortedFees(id), books.coin])
  }

  return { DATA, ...D, L, chain, ChainError, claimGameFees, syncGame, games, launch, treasury, rounds, row, pass, nextDay, publish, trade, earn, game, played, balanced, walletFits }
}

// ---- Short ways to write a rulebook ------------------------------------------------

const base = blankEconomy()
export const fees = (parts: Partial<Economy['treasury']['fees']>) => ({ prizes: 0, events: 0, build: 0, burn: 0, ...parts })
export const plan = (t: Partial<Economy['treasury']>): Economy['treasury'] => ({ ...base.treasury, ...t })
export const contest = (c: Partial<Contest> = {}): Contest => ({ id: 'day', name: 'Best of the day', every: 'day', share: 10, measure: 'best', boosts: false, winners: 3, split: 'ladder', minHold: 0, minScore: 0, sitOut: 0, ...c })
export const rule = (r: Pick<Rule, 'id' | 'when' | 'then'> & Partial<Rule>): Rule => ({ on: true, who: {}, limit: { times: 1, per: 'day' }, ...r })
export const tier = (id: string, minHold: number, perks: Partial<Economy['tiers'][number]['perks']> = {}): Economy['tiers'][number] => ({ id, name: id[0]!.toUpperCase() + id.slice(1), minHold, perks: { ...base.tiers[0]!.perks, ...perks } })
export const event = (startsIn: number, lasts: number, c: Partial<CupInput> = {}): CupInput => {
  const { id: _, every: __, sitOut: ___, ...rules } = contest({ name: 'Boss weekend' })
  return { ...rules, line: '', share: 50, twist: { dials: {}, look: {} }, startsAt: Date.now() + startsIn, endsAt: Date.now() + startsIn + lasts, ...c }
}
