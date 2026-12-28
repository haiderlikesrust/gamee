import { expect, test } from 'vitest'
import type { Economy } from '../src/lib/types'
import { contest, DAY, fees, kit, plan, SOL, wallet } from './kit'

// A database from before the rulebook, as it was made then: one treasury per game, and rewards once a day.

const k = await kit('upgrade')
const { all, chain, get, L, rounds, run, treasury } = k

const OLD: Record<string, string> = {
  games: `id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'draft', prompt TEXT NOT NULL, template TEXT NOT NULL, builder TEXT NOT NULL, name TEXT NOT NULL, symbol TEXT NOT NULL,
    description TEXT NOT NULL, logo TEXT NOT NULL, cover TEXT, higgsfield INTEGER NOT NULL DEFAULT 0, links TEXT NOT NULL DEFAULT '{}', economy TEXT NOT NULL, creator TEXT NOT NULL, mint TEXT UNIQUE, pool TEXT, config TEXT,
    damm_pool TEXT, treasury TEXT NOT NULL, target_usd INTEGER NOT NULL, version_n INTEGER, price_quote REAL NOT NULL DEFAULT 0, market_cap_usd REAL NOT NULL DEFAULT 0, volume_usd REAL NOT NULL DEFAULT 0,
    quote_raised TEXT NOT NULL DEFAULT '0', quote_target TEXT NOT NULL DEFAULT '0', graduated_at INTEGER, last_autofix_at INTEGER, last_reward_at INTEGER, launch_signature TEXT, error TEXT, created_at INTEGER NOT NULL, launched_at INTEGER`,
  sessions: `id TEXT PRIMARY KEY, game_id TEXT NOT NULL REFERENCES games(id), version_n INTEGER NOT NULL, wallet TEXT, visitor TEXT, tier TEXT, started_at INTEGER NOT NULL, last_seen INTEGER NOT NULL, runs INTEGER NOT NULL DEFAULT 0, crashed INTEGER NOT NULL DEFAULT 0`,
  runs: `id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id), game_id TEXT NOT NULL, wallet TEXT, started_at INTEGER NOT NULL, ended_at INTEGER, score INTEGER, accepted INTEGER NOT NULL DEFAULT 0, reason TEXT`,
  rewards: `id TEXT PRIMARY KEY, game_id TEXT NOT NULL REFERENCES games(id), round TEXT NOT NULL, wallet TEXT NOT NULL, rank INTEGER NOT NULL, coin TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', signature TEXT, created_at INTEGER NOT NULL, UNIQUE (game_id, round, wallet)`,
}
const NEW = ['pots', 'moves', 'rounds', 'rule_hits']

/** Takes away everything that is new, then opens the file again like a server that starts after the update. */
function restart(before: () => void) {
  const d = k.db()
  d.exec('PRAGMA foreign_keys = OFF; PRAGMA legacy_alter_table = ON')
  const known = all<{ name: string }>(`SELECT name FROM sqlite_schema WHERE type = 'table'`).map((t) => t.name)
  for (const t of NEW) { expect(known).toContain(t); d.exec(`DROP TABLE ${t}`) }
  for (const [name, columns] of Object.entries(OLD)) {
    d.exec(`ALTER TABLE ${name} RENAME TO gone; CREATE TABLE ${name} (${columns}) STRICT`)
    const both = all<{ name: string }>(`SELECT name FROM pragma_table_info('${name}') WHERE name IN (SELECT name FROM pragma_table_info('gone'))`).map((c) => c.name).join(', ')
    d.exec(`INSERT INTO ${name}(${both}) SELECT ${both} FROM gone; DROP TABLE gone`)
  }
  before()
  open()
}
function open() {
  k.db().close()
  delete (globalThis as { __plootDb?: unknown }).__plootDb
  k.db()
}

test('an old database keeps every promise and every unit of money', async () => {
  const [ann, bob] = [wallet(), wallet()]
  const make = () => k.game({ treasury: plan({ fees: fees({ prizes: 100 }), contests: [contest()] }) }, { buyers: [ann, bob] })
  // Late: yesterday is not paid yet. Off: rewards were switched off. Owes: a reward was booked and not sent.
  // Sent: the purchase for the prize went out, and the process died before it was booked. Lost: it never went out.
  const [late, off, owes, sent, lost] = [await make(), await make(), await make(), await make(), await make()]
  const every = [late, off, owes, sent, lost]
  const old = (enabled: boolean) => JSON.stringify({
    items: [], tiers: [{ id: 'player', name: 'Player', minHold: 0, perks: { scoreMultiplier: 1, extraLives: 0, discount: 0, unlocks: [] } }],
    rewards: { enabled, dailyTreasuryPercent: 5, winners: 3, minHoldToWin: 1000 },
  })
  const yesterday = k.games.utcDay(Date.now()) - DAY
  const today = yesterday + DAY
  for (const g of every) { k.played(g.id, ann, 500, { at: yesterday + 1000 }); k.played(g.id, bob, 700, { at: yesterday - 1000 }) }
  const books = every.map((g) => L.treasury(g.id))

  const half = books[3]!.quote / 2n
  await chain().buyback(k.games.gameRef(k.row(sent.id)), half, sent.id)
  // The coins for the reward that is owed are in the treasury, like after a purchase of the old kind.
  const { signature, coinOut } = await chain().buyback(k.games.gameRef(k.row(owes.id)), SOL / 100n, 'before')
  L.post({ gameId: owes.id, account: 'treasury', kind: 'buyback', usd: 0, quote: -SOL / 100n, coin: coinOut, ref: signature, to: 'prizes' })

  restart(() => {
    run('UPDATE games SET economy = ?, launched_at = ?, last_reward_at = ?', old(true), yesterday - DAY, today + 1000)
    run('UPDATE games SET last_reward_at = ? WHERE id = ?', yesterday + 1000, late.id)
    run('UPDATE games SET economy = ? WHERE id = ?', old(false), off.id)
    // The AI had built all of them.
    for (const g of every) run(`INSERT INTO jobs(id, game_id, kind, milestone, status, budget_usd, created_at, finished_at) VALUES(?,?,'milestone','playable','passed',1,?,?)`, `job-${g.id}`, g.id, yesterday - DAY, yesterday - DAY)
    run(`INSERT INTO rewards(id, game_id, round, wallet, rank, coin, created_at) VALUES('old-1', ?, '2027-01-12', ?, 1, '5000000', ?)`, owes.id, bob, today)
    run(`INSERT INTO kv(key, value, updated_at) VALUES(?,?,?), (?,?,?), ('buyback-done:x','{}',1)`,
      `buyback-pending:${sent.id}`, JSON.stringify({ quote: String(half) }), today, `buyback-pending:${lost.id}`, JSON.stringify({ quote: String(half) }), today)
  })

  const pots = (id: string) => Object.fromEntries(Object.entries(L.pots(id)).map(([name, m]) => [name, m.quote]))
  expect(every.map((g) => L.treasury(g.id).quote)).toEqual(books.map((b, i) => (i === 2 ? b.quote - SOL / 100n : b.quote)))
  expect(pots(late.id)).toEqual({ prizes: books[0]!.quote, events: 0n, build: 0n, burn: 0n })
  expect(pots(off.id)).toEqual({ prizes: 0n, events: books[1]!.quote, build: 0n, burn: 0n })
  expect(all('SELECT id, pot, quote FROM moves ORDER BY created_at, game_id')).toEqual([sent, lost].map((g) => ({ id: g.id, pot: 'prizes', quote: String(half) })))
  expect(all(`SELECT key FROM kv WHERE key LIKE 'buyback-%'`)).toEqual([])
  expect(all<{ name: string }>(`SELECT name FROM pragma_table_info('games')`).map((c) => c.name)).not.toContain('last_reward_at')
  for (const g of every) await k.balanced(g.id)

  // The old settings read as the new ones, and nothing is saved until the creator does.
  const economy: Economy = k.games.gameDetail(k.row(late.id)).economy
  expect(economy.treasury.contests).toMatchObject([{ every: 'day', share: 5, winners: 3, minHold: 1000, boosts: true, split: 'ladder' }])
  expect(k.games.economyOf(k.row(off.id)).treasury.contests).toEqual([])
  expect(k.games.settingsOf(k.row(late.id))).toMatchObject({ dials: {}, minutes: 0, news: '' })
  expect((await k.games.playerState(k.row(late.id), ann)).groups).toEqual([])

  // A second start changes nothing.
  const all4 = () => JSON.stringify(NEW.map((t) => all(`SELECT * FROM ${t}`)))
  const once = all4()
  open()
  expect(all4()).toBe(once)

  for (let i = 0; i < 3; i++) for (const g of every) { await rounds.finishRounds(g.id); await treasury.workPots(g.id); await treasury.payPending() }
  for (const g of every) await k.walletFits(g.id)
  // Yesterday is paid once, to the one who played yesterday, and only where it had not been.
  expect(all('SELECT game_id g, wallet w, status s FROM rewards ORDER BY id')).toEqual([{ g: late.id, w: ann, s: 'paid' }, { g: owes.id, w: bob, s: 'paid' }])
  expect(L.pots(sent.id).prizes).toMatchObject({ quote: books[3]!.quote - half })
  expect(L.pots(lost.id).prizes).toMatchObject({ quote: books[4]!.quote - half })
  expect(get('SELECT COUNT(*) n FROM moves')).toEqual({ n: 0 })
  // The day of the update has its own round, like every day after it.
  expect(all('SELECT status, starts_at FROM rounds WHERE game_id = ? ORDER BY starts_at', late.id)).toEqual([{ status: 'done', starts_at: yesterday }, { status: 'running', starts_at: today }])
})
