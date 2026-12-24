import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { REPORT_DAYS, reportSchema, type Report, type ReportView } from '../chat-wire'
import { get } from './db'
import { dataPath } from './env'
import { DAY } from './rate'

// Lines from the chat that somebody has reported. This is the only place where anything of the chat is written down, and it
// is a file for each report in <DATA_DIR>/chat, not a table: the database is copied every hour, and those copies live for a
// month. What we say is that a report is thrown away after 14 days, so it must not be in them.

/** Above this the oldest ones go, so nobody can fill the disk with reports. */
const MOST = 500
const SHOWN = 100
/** When it was reported, and its number. The time of the file itself would change when somebody moves the folder. */
const NAME = /^(\d{13})-([A-Za-z0-9_-]{16,40})\.json$/
const folder = () => dataPath('chat')
interface File { name: string; id: string; at: number }
interface Kept extends Omit<Report, 'ago'> { wallet: string | null }

/** Newest first. Whatever else lies there is not ours. */
function list(): File[] {
  let names: string[]
  try { names = readdirSync(/* turbopackIgnore: true */ folder()) } catch { return [] }
  return names.flatMap((name) => { const m = NAME.exec(name); return m ? [{ name, at: Number(m[1]), id: m[2]! }] : [] }).sort((a, b) => b.at - a.at)
}
const drop = (f: File) => rmSync(/* turbopackIgnore: true */ path.join(folder(), f.name), { force: true })
export const dropReport = (id: string): void => { for (const f of list()) if (f.id === id) drop(f) }

/** wallet: of the person whose line it is, when he was signed in. The rooms program does not know it. */
export function putReport({ ago, ...r }: Report, wallet: string | null, now = Date.now()): void {
  // Handed in twice it is the same report.
  if (list().some((f) => f.id === r.id)) return
  mkdirSync(folder(), { recursive: true })
  writeFileSync(/* turbopackIgnore: true */ path.join(folder(), `${Math.round(now - ago)}-${r.id}.json`), JSON.stringify({ ...r, wallet } satisfies Kept))
  tidyReports(now)
}

const old = (f: File, now: number) => now - f.at > REPORT_DAYS * DAY
/** Throws away what is older than 14 days. The worker does it every hour, so it also happens when nobody looks. */
export function tidyReports(now = Date.now()): number {
  const gone = list().filter((f, i) => i >= MOST || old(f, now))
  gone.forEach(drop)
  return gone.length
}

/** For the admin page, the newest first. */
export function reportsView(now = Date.now()): { reports: ReportView[]; more: number } {
  const all = list().filter((f) => !old(f, now)).flatMap(({ name, at }) => {
    try {
      const k = JSON.parse(readFileSync(/* turbopackIgnore: true */ path.join(folder(), name), 'utf8')) as Kept
      return [{ ...reportSchema.parse({ ...k, ago: 0 }), at, wallet: typeof k.wallet === 'string' ? k.wallet : null }]
    } catch { return [] }
  })
  return {
    reports: all.slice(0, SHOWN).map((r) => {
      const g = get<{ name: string; mint: string | null }>('SELECT name, mint FROM games WHERE id = ?', r.game)
      return { id: r.id, at: r.at, game: g?.name ?? 'A game that is gone', mint: g?.mint ?? null, open: r.open, wallet: r.wallet, times: r.wallet ? all.filter((x) => x.wallet === r.wallet).length : 1, n: r.n, lines: r.lines }
    }),
    more: Math.max(0, all.length - SHOWN),
  }
}
