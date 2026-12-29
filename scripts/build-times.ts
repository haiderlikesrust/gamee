import { all } from '../src/lib/server/db'
import type { Timed } from '../src/lib/server/ai/times'

// Where the minutes of the builds go. It only reads.
//
//   npm run times                     the last 20 builds, one line each
//   npm run times -- <coin or build>  every request and every part of a test, for the last build of that coin

interface Job { id: string; slug: string; what: string; status: string; spent: number; created_at: number; launched_at: number | null; started_at: number | null; finished_at: number | null }
interface Row { what: Timed; ms: number; info: string; at: number }
interface Ask { model?: string; provider?: string; first?: number; in?: number; cached?: number; out?: number; usd?: number; ok?: boolean; error?: string }

const s = (ms: number | null) => (ms === null ? '-' : `${(ms / 1000).toFixed(1)}s`)
const [word] = process.argv.slice(2)
const jobs = all<Job>(`SELECT j.id, g.slug, COALESCE(j.milestone, j.kind) what, j.status, j.spent_usd spent, j.created_at, j.started_at, j.finished_at, g.launched_at FROM jobs j JOIN games g ON g.id = j.game_id
  WHERE j.started_at IS NOT NULL AND (?1 IS NULL OR j.id = ?1 OR g.slug = ?1 OR g.mint = ?1 OR g.id = ?1) ORDER BY j.created_at DESC LIMIT ?2`, word ?? null, word ? 1 : 20)
if (!jobs.length) console.log(word ? 'There is no such coin or build, or nothing was built for it yet.' : 'Nothing was built yet.')

for (const j of jobs) {
  const rows = all<Row>('SELECT what, ms, info, at FROM job_times WHERE job_id = ? ORDER BY at, id', j.id), of = (w: Timed) => rows.filter((r) => r.what === w)
  const asks = of('ask').map((r) => ({ ...r, i: JSON.parse(r.info) as Ask })), sum = (n: 'in' | 'cached' | 'out') => asks.reduce((a, r) => a + (r.i[n] ?? 0), 0)
  // The tests hold the wait for their browser.
  const parts = (['ask', 'bundle', 'play', 'alone', 'twice', 'second', 'rooms', 'wait'] as const).filter((w) => of(w).length).map((w) => `${w === 'wait' ? 'of that waiting' : w} ${of(w).length}x ${s(of(w).reduce((a, r) => a + r.ms, 0))}`)
  console.log(`${new Date(j.created_at).toISOString().slice(0, 16)} ${j.slug} ${j.what} ${j.status} $${(j.spent / 1e6).toFixed(2)}, in line ${s(j.started_at! - j.created_at)}, built ${s((j.finished_at ?? Date.now()) - j.started_at!)}${j.what === 'playable' && j.launched_at && j.finished_at ? `, ${s(j.finished_at - j.launched_at)} after the launch` : ''}
  ${parts.join(', ') || 'no times were written down'}${asks.length ? `. Tokens in ${sum('in')} (${sum('cached')} cached), out ${sum('out')}` : ''}`)
  if (!word) continue
  for (const r of rows) {
    const i = JSON.parse(r.info) as Ask
    console.log(`  +${s(r.at - j.started_at!).padStart(8)} ${r.what.padEnd(6)} ${s(r.ms).padStart(7)}  ${r.what === 'ask'
      ? [i.model, i.provider, `first word ${s(i.first ?? null)}`, `in ${i.in ?? '?'} (${i.cached ?? 0} cached)`, `out ${i.out ?? '?'}`, `$${(i.usd ?? 0).toFixed(4)}`, i.ok ? '' : `failed ${i.error ?? ''}`].filter(Boolean).join(', ')
      : Object.entries(i).map(([k, v]) => `${k} ${v}`).join(', ')}`)
  }
}
