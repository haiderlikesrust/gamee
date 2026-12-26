import { existsSync } from 'node:fs'
import path from 'node:path'
import { whatChanged, type Check } from '../director'
import type { LookView, PlanView, TryoutView } from '../plan-view'
import { comingBack } from './ai/go-back'
import { growView } from './ai/grow'
import { FIX_BUDGET, jobById } from './ai/jobs'
import { heldSince, testViews } from './ai/order-part'
import type { PlaytestReport } from './ai/playtest'
import { readManifest } from './ai/policy'
import { heldRepairs } from './ai/scheduler'
import { costOf, heldBy, leftOf, openTryout, ticketFor } from './ai/tryouts'
import { snapshot, tryDir, versionDir } from './ai/versions'
import { get, type GameRow } from './db'
import { nameOfJob, planView } from './direct'
import { fail } from './http'
import { economyOf, settingsOf } from './lookup'

// Everything the page "Build" shows to the creator, in one answer.

export function studioPlan(row: GameRow): PlanView {
  const plan = planView(row), checks = plan.build.checks ?? [], held = heldSince(row.id, checks)
  const live = checks.length ? get<{ p: string | null }>('SELECT playtest p FROM versions WHERE game_id = ? AND n = ?', row.id, row.version_n)?.p : null
  return { ...plan, repairs: { ...heldRepairs(row), most: Math.min(FIX_BUDGET, plan.money.available) }, tests: testViews(checks, live ? JSON.parse(live) as PlaytestReport : null, held), tryout: tryoutView(row, checks, held), back: comingBack(row.id), grow: growView(row) }
}

function tryoutView(row: GameRow, checks: Check[], held: ReadonlySet<string>): TryoutView | null {
  const t = openTryout(row.id)
  if (!t) return null
  const job = jobById(t.job_id)!, report = JSON.parse(t.playtest!) as PlaytestReport, src = path.join(tryDir(row.id, t.id), 'src')
  const frame = `/api/play/look/${ticketFor(t, row.creator)}`
  return {
    id: t.id, name: nameOfJob(job), notes: t.notes, cost: costOf(job), madeAt: t.made_at, endsAt: t.ends_at, given: t.closed_at !== null, live: row.version_n!, n: get<{ n: number }>('SELECT MAX(n) + 1 n FROM versions WHERE game_id = ?', row.id)!.n, stale: t.base_n !== row.version_n,
    picture: existsSync(path.join(tryDir(row.id, t.id), 'screenshot.jpg')) ? `${frame}/screenshot.jpg` : null,
    changed: compare(path.join(versionDir(row.id, t.base_n), 'src'), src), holds: heldBy(t), left: leftOf(row, t), tests: testViews(checks, report, held),
  }
}
/** What the studio needs to open a version in a frame: the one that waits, or one that players have had. */
export function lookAt(row: GameRow, what: 'new' | number): LookView {
  const t = what === 'new' ? openTryout(row.id) : undefined, n = what === 'new' ? null : what
  if (n === null ? !t : !get(`SELECT 1 FROM versions WHERE game_id = ? AND n = ? AND status != 'rejected'`, row.id, n)) fail(404, 'gone', n === null ? 'No version waits for you right now.' : 'There is no such version.')
  const m = readManifest(t ? tryDir(row.id, t.id) : versionDir(row.id, n!)), e = economyOf(row), { dials, look, minutes, signs } = settingsOf(row)
  if ('error' in m) return fail(410, 'gone', 'The files of this version are not here any more.')
  const frame = t ? `/api/play/look/${ticketFor(t, row.creator)}` : `/api/play/${row.id}/${n}`
  return { n, src: `${frame}/index.html`, behind: m.manifest.theme.fog, picture: existsSync(path.join(t ? tryDir(row.id, t.id) : versionDir(row.id, n!), 'screenshot.jpg')) ? `${frame}/screenshot.jpg` : null, items: e.items, tiers: e.tiers, moments: m.manifest.moments, rules: e.rules.filter((r) => r.on), setup: { dials, look, minutes }, coin: { name: row.name, symbol: row.symbol, logo: row.logo, settings: { signs } } }
}
/** What is different, in plain sentences. A folder that is gone or damaged says nothing. */
export function compare(a: string, b: string): string[] {
  try { return whatChanged(snapshot(a), snapshot(b)) } catch { return [] }
}
