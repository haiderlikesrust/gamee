import { kvGet, kvSet, run } from '../db'
import { env } from '../env'
import { logError } from '../http'

// Whether the worker can open a browser. The site runs without one, but then no game can be tested, so nothing is built.
// Every try is written down here, and the admin page reads it.

export const browsersAtOnce = () => env().BROWSERS_AT_ONCE

export interface BrowserTrouble { why: string; /** Since when. */ at: number }

const KEY = 'browser.trouble'
export const browserTrouble = () => kvGet<BrowserTrouble>(KEY) ?? null

/** What the worker knows about its test programs, see testers.ts. why: null while it works. at: since when that is so. most: tests at the same time. */
export interface TesterNote { url: string; why: string | null; at: number; most: number }
export const TESTERS_SAID = 'testers'

/** why: null when it opened. Writes only when something is new, and never stands in the way of whoever needs the browser. */
export function noteBrowser(why: string | null) {
  try {
    const before = browserTrouble()
    if (!why) { if (before) run('DELETE FROM kv WHERE key = ?', KEY) }
    else if (before?.why !== why) kvSet(KEY, { why, at: before?.at ?? Date.now() } satisfies BrowserTrouble)
  } catch (e) { logError('browser', e) }
}

/** What Playwright says fills pages. This is the line that helps: Chrome's own words about its sandbox, or else the first. */
export function browserReason(e: unknown): string {
  const lines = (e instanceof Error ? e.message : String(e)).split('\n').map((l) => l.replace(/\u001b\[\d+m/g, '').replace(/^[\s-]*(\[pid=\d+\]\[err\])?\s*/, '').trim()).filter(Boolean)
  return (lines.find((l) => /sandboxing failed|no usable sandbox|sandbox_host_linux|zygote_host|credentials\.cc|error while loading shared libraries/i.test(l)) ?? lines[0] ?? 'It did not start.').slice(0, 300)
}
