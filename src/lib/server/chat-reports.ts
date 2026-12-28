import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { REPORT_DAYS, reportSchema, type Report, type ReportView } from '../chat-wire'
import { isTry, TRY } from '../try-rooms'
import { TEMPLATES } from '../types'
import { get } from './db'
import { dataPath } from './env'
import { DAY } from './rate'

// Lines from the chat that somebody has reported. This is the only place where anything of the chat is written down, and it
// is a file for each report in <DATA_DIR>/chat, not a table: the database is copied every hour, and those copies live for a
// month. What we say is that a report is thrown away after 14 days, so it must not be in them.

/** Above this the oldest ones go, so nobody can fill the disk with reports. */
const MOST = 500
const SHOWN = 100
/** Reports from the free try pages are counted apart, or anybody could wash away those from coin games with them. Their number begins with this. */
const FROM_TRY = 'try_', TRY_MOST = 100, TRY_SHOWN = 20
/** The program's own numbers are 24 letters long, so none of them looks like this. */
const fromTry = (id: string) => id.startsWith(FROM_TRY) && id.length > 24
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
export function putReport({ ago, id: told, ...rest }: Report, wallet: string | null, now = Date.now()): void {
  const r = { ...rest, id: isTry(rest.game) ? FROM_TRY + told : told }
  // Handed in twice it is the same report.
  if (list().some((f) => f.id === r.id)) return
  mkdirSync(folder(), { recursive: true })
  writeFileSync(/* turbopackIgnore: true */ path.join(folder(), `${Math.round(now - ago)}-${r.id}.json`), JSON.stringify({ ...r, wallet } satisfies Kept))
  tidyReports(now)
}

const old = (f: File, now: number) => now - f.at > REPORT_DAYS * DAY
/** Throws away what is older than 14 days. The worker does it every hour, so it also happens when nobody looks. */
export function tidyReports(now = Date.now()): number {
  const all = list(), over = [...all.filter((f) => !fromTry(f.id)).slice(MOST), ...all.filter((f) => fromTry(f.id)).slice(TRY_MOST)]
  const gone = all.filter((f) => old(f, now) || over.includes(f))
  gone.forEach(drop)
  return gone.length
}

const tryName = (kind: string) => `${Object.hasOwn(TEMPLATES, kind) ? TEMPLATES[kind as keyof typeof TEMPLATES].name : 'A base game that is gone'}, try page`
/** For the admin page, the newest first. */
export function reportsView(now = Date.now()): { reports: ReportView[]; more: number } {
  const all = list().filter((f) => !old(f, now)).flatMap(({ name, at }) => {
    try {
      const k = JSON.parse(readFileSync(/* turbopackIgnore: true */ path.join(folder(), name), 'utf8')) as Kept
      return [{ ...reportSchema.parse({ ...k, ago: 0 }), at, wallet: typeof k.wallet === 'string' ? k.wallet : null }]
    } catch { return [] }
  })
  const some = [...all.filter((r) => !fromTry(r.id)).slice(0, SHOWN), ...all.filter((r) => fromTry(r.id)).slice(0, TRY_SHOWN)].sort((a, b) => b.at - a.at)
  return {
    reports: some.map((r) => {
      const g = get<{ name: string; mint: string | null }>('SELECT name, mint FROM games WHERE id = ?', r.game)
      return { id: r.id, at: r.at, game: isTry(r.game) ? tryName(r.game.slice(TRY.length)) : g?.name ?? 'A game that is gone', mint: g?.mint ?? null, open: r.open, wallet: r.wallet, times: r.wallet ? all.filter((x) => x.wallet === r.wallet).length : 1, n: r.n, lines: r.lines }
    }),
    more: all.length - some.length,
  }
}
