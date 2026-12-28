import { readdirSync, readFileSync, rmSync } from 'node:fs'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { expect, test, vi } from 'vitest'
import { fees, kit, plan } from './kit'

// A copy that comes back knows neither what the AI has cost since then nor what a game had spent before. Money of the
// AI is not on the chain, so the comparison with the chain cannot find it.

const PLACE = path.join(process.env.TEMP ?? '/tmp', `ploot-between-restore-${process.pid}`)
const k = await kit('between-restore', { AI_MODE: 'openrouter', OPENROUTER_API_KEY: 'sk-or-v1-not-a-real-key', BACKUP_DIR: PLACE, STARTER_BUDGET_USD: '0.5' })
const { L, run, get, all } = k
const B = await import('../src/lib/server/backups')
const J = await import('../src/lib/server/ai/jobs')
const O = await import('../src/lib/server/ai/openrouter')
const S = await import('../src/lib/server/ai/scheduler')
const { comparePass, replaySpent } = await import('../src/lib/server/reconcile')
const { aiSince } = await import('../src/app/admin/safety')

const TABLES = ['demo_pools', 'demo_balances', 'demo_txs']
async function disaster(lostComputer: boolean) {
  const kept = TABLES.map((t) => all<Record<string, string | number>>(`SELECT * FROM ${t}`))
  k.db().close()
  delete (globalThis as { __plootDb?: DatabaseSync }).__plootDb
  if (lostComputer) for (const n of readdirSync(k.DATA)) rmSync(path.join(k.DATA, n), { recursive: true, maxRetries: 5 })
  await B.restoreCopy({ copy: (await B.listCopies(PLACE))[0]! })
  TABLES.forEach((t, i) => {
    run(`DELETE FROM ${t}`)
    for (const r of kept[i]!) run(`INSERT INTO ${t}(${Object.keys(r).join(',')}) VALUES(${Object.keys(r).map(() => '?').join(',')})`, ...Object.values(r))
  })
}
/** What the key was charged, as OpenRouter would answer. */
let used = 0
const answer = () => vi.stubGlobal('fetch', async (url: string | URL) => {
  if (!String(url).endsWith('/key')) throw new Error('offline')
  return new Response(JSON.stringify({ data: { limit_remaining: 50, usage: used } }), { status: 200 })
})

test('money the AI has cost after the copy was made is not spent a second time', { timeout: 60_000 }, async () => {
  answer()
  const g = await k.game({ treasury: plan({ fees: fees({ prizes: 100 }) }) }, { earned: 0n })
  L.post({ gameId: g.id, account: 'ops', kind: 'ops_fee', usd: 13_000_000 - L.budget(g.id).earned, ref: 'fees' })
  L.recordSpend(g.id, null, 'gen-start', 0.4, 'starter')
  used = 7.4
  await O.credits()
  run(`INSERT INTO jobs(id, game_id, kind, milestone, status, budget_usd, created_at) VALUES('p',?,'milestone','playable','passed',1,1)`, g.id)
  await B.makeCopy(PLACE, 'hour')

  // The first big step is built after that, and half a cover more is bought with the same key by somebody else.
  S.scheduleBuilds()
  const job = get<{ id: string; budget_usd: number }>(`SELECT id, budget_usd FROM jobs WHERE status = 'queued'`)!
  expect(job.budget_usd).toBeGreaterThan(8_000_000)
  L.recordSpend(g.id, job.id, 'gen-a', 5, 'turn')
  L.recordSpend(g.id, job.id, 'gen-b', 3.9, 'turn')
  await vi.waitFor(() => expect(readFileSync(path.join(PLACE, readdirSync(PLACE).find((n) => n.startsWith('spent-'))!), 'utf8')).toContain('gen-b'))
  used = 7.4 + 8.9 + 0.3
  const after = L.budget(g.id)
  expect(after.spent).toBe(9_300_000)

  for (const lost of [false, true]) {
    await disaster(lost)
    k.pass(61_000)
    expect(L.budget(g.id).spent).toBe(400_000)
    // Nothing starts and nothing is asked before the books know what was spent.
    S.scheduleBuilds()
    expect(S.scheduleFix(k.row(g.id))).toBeNull()
    expect(all(`SELECT 1 FROM jobs WHERE status = 'queued'`)).toHaveLength(0)
    expect(O.aiPaused()).toMatchObject({ cause: 'books' })

    expect(await comparePass()).toMatch('Payouts go on')
    expect(L.budget(g.id).spent).toBe(9_300_000)
    S.scheduleBuilds()
    expect(all(`SELECT 1 FROM jobs WHERE status = 'queued'`)).toHaveLength(0)
    const { ai } = k.kvGet<{ ai: { found: number; unknown: number } }>('books.report')!
    expect(ai.found).toBeCloseTo(8.9, 5)
    expect(ai.unknown).toBeCloseTo(0.3, 5)
    expect(aiSince({ ai })).toBe(' The AI had cost $8.90 since the copy was made. That is in the books again, so it is not spent twice. The AI key was charged $0.30 more that no record explains. Some games may be able to spend that much once more.')
    // A second time changes nothing.
    expect(replaySpent()).toBe(0)
  }
  rmSync(PLACE, { recursive: true, force: true })
})

test('a game that came back from the chain alone builds nothing before its books say what it had spent', async () => {
  const g = await k.game({ treasury: plan({ fees: fees({ prizes: 100 }) }) })
  k.kvSet(`recovered:${g.id}`, { at: Date.now() })
  L.post({ gameId: g.id, account: 'ops', kind: 'ops_fee', usd: 60_000_000, ref: 'old fees' })
  S.scheduleBuilds()
  expect(J.jobById(get<{ id: string }>('SELECT id FROM jobs WHERE game_id = ?', g.id)?.id ?? '')).toBeUndefined()
  // The look at its treasury counts all of it as spent, and from then on it works like any other game.
  k.kvSet(`recovered:${g.id}`, { at: Date.now(), levelled: true })
  S.scheduleBuilds()
  expect(get('SELECT id FROM jobs WHERE game_id = ?', g.id)).toBeDefined()
})
