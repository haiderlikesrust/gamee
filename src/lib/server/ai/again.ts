import type { Page } from 'playwright-core'
import type { GameSetup } from '../../bridge'
import { pack, TapeError, unwrap } from '../../tape-form'
import { onStage, sleep, type StageMore } from './stage'

// Plays visits of players again, without drawing them, and says which scores come
// out. The same build, page and sandbox as for the player, in the browser that
// also does the playtests. Many visits to one game are cheaper together: opening
// the browser costs more than playing a run.
//
// "other" is not proof of cheating. A browser we do not know, a game that asks
// the page for something no tape holds, or a mistake of ours does it too.

export interface Visit {
  /** All pieces of the visit up to the run in question, unpacked and behind each other. */
  tape: Uint8Array
  /** What the page answered to "hello" then. The server knows it, so the tape does not say it. */
  setup: GameSetup
  /** The file it was played with: mainOf() in versions.ts. Left out: main.js. */
  main?: 'main.js' | 'test.js'
  /** Nobody pressed anything: the test player plays, and the tape only says which courses. */
  trial?: boolean
  /** Milliseconds the player had it open, up to the end of that run. A visit that takes much longer on our side than it should is given up early. */
  lasts?: number
}
export interface AgainRun {
  score: number
  /** The score on the tape. */
  said: number
  /** Second of play at which the two first went apart, or null. */
  apart: number | null
  /** When it began, in milliseconds on the clock of the tape, and the seed it really began with. An engine from before does not say it. */
  from?: number; seed?: number
  /** How often it was stopped. */
  breaks?: number
  /** Rules with `report` that really happened, by id. A rule that pays coins for a moment is only a claim until then. */
  rules: Record<string, number>
  /** Items that were used up in it, by id. Each of them has to be paid with one that the player had. */
  used: Record<string, number>
  /** What "runEnd" said besides the score: the points without boosts, and what each rule brought. */
  plain?: number; points?: Record<string, number>
}
/** came: the tape could be played, up to a run that was not over where it ended for the player. These are the runs before it. */
export type Again = { ok: true; runs: AgainRun[]; ms: number } | { ok: false; why: string; came?: AgainRun[] }

/** Longest time for one visit. An hour of play takes about a minute, and loading some seconds on a small machine. */
const LONGEST_MS = 130_000
export const mostFor = (lasts = Infinity) => Math.min(LONGEST_MS, 20_000 + lasts / 8)
/** Larger windows are not played again: they would take too much memory. */
const WIDEST = 8192

/** Belongs to the page around the game. The game itself never sees the tape before it asks. */
const answer = (tape: string, setup: GameSetup) => `if (window === top) {
  window.heard = []
  const tape = ${JSON.stringify(tape)}, setup = ${JSON.stringify(setup)}
  addEventListener('message', (e) => {
    const f = document.getElementById('game'), m = e.data
    if (!f || e.source !== f.contentWindow || typeof m !== 'object' || !m) return
    const say = (x, more) => e.source.postMessage(x, '*', more)
    if (m.t === 'hello') say({ t: 'setup', ...setup })
    else if (m.t === 'again') { const b = Uint8Array.from(atob(tape), (c) => c.charCodeAt(0)).buffer; say({ t: 'again', tape: b }, [b]) }
    else if (m.t === 'againSize') { f.style.width = Math.min(${WIDEST}, Number(m.w) || 1) + 'px'; f.style.height = Math.min(${WIDEST}, Number(m.h) || 1) + 'px'; requestAnimationFrame(() => setTimeout(() => say({ t: 'againSize' }), 0)) }
    else if ((m.t === 'rule' || m.t === 'use' || m.t === 'runEnd') && window.heard.length < 5000) window.heard.push(m.t === 'rule' ? String(m.ruleId).slice(0, 40) : m.t === 'use' ? { use: String(m.itemId).slice(0, 40) } : { plain: Number(m.plain), rules: Object.entries(m.rules ?? {}).slice(0, 20).map(([k, n]) => [k.slice(0, 40), Number(n)]) })
    else if (m.t === 'againEnd') window.againEnd ??= m
  })
}`

/** What the engine calls an end that came too early, in words for the owner. */
const WENT_ON = 'Played again on our side, the run was not over where it ended for the player.', ENDED = new Map([['too slow', 'Played again on our side, it took more than two minutes.']])
/** What the game says at the end. It is a stranger's code, so every field is looked at. heard: ids of rules, items as {use}, and {plain, rules} where a run ended. */
export function parseAgain(v: unknown, heard: unknown = []): Again {
  const m = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>, whole = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n >= -1
  if (m.t !== 'againEnd' || !Array.isArray(m.runs) || m.runs.length > 1000) return { ok: false, why: 'The game gave no answer.' }
  if (m.why !== 'end' && m.why !== 'went on') return { ok: false, why: ENDED.get(String(m.why)) ?? `Played again on our side it broke: ${String(m.why).slice(0, 120)}` }
  const runs: AgainRun[] = [], said: Pick<AgainRun, 'rules' | 'used' | 'plain' | 'points'>[] = [{ rules: {}, used: {} }], isId = (h: unknown): h is string => typeof h === 'string' && /^[a-z0-9][a-z0-9-]{0,31}$/.test(h)
  for (const h of Array.isArray(heard) ? heard : []) {
    const now = said.at(-1)!, o = (typeof h === 'object' && h !== null ? h : {}) as { use?: unknown; plain?: unknown; rules?: unknown }
    if (isId(h)) now.rules[h] = (now.rules[h] ?? 0) + 1
    else if (isId(o.use)) now.used[o.use] = (now.used[o.use] ?? 0) + 1
    else if ('plain' in o) {
      if (whole(o.plain)) now.plain = o.plain as number
      now.points = Object.fromEntries((Array.isArray(o.rules) ? o.rules : []).filter((e): e is [string, number] => Array.isArray(e) && isId(e[0]) && whole(e[1])))
      said.push({ rules: {}, used: {} })
    }
  }
  for (const raw of m.runs as Record<string, unknown>[]) {
    // Nothing that goes on from saved progress counts. If somebody says that it was a run from the start, it does not come out the same.
    const r = raw?.carried === true ? { ...raw, score: -1 } : raw
    if (typeof r !== 'object' || r === null || !whole(r.score) || !whole(r.said) || !(r.apart === null || whole(r.apart))) return { ok: false, why: 'The answer of the game cannot be read.' }
    runs.push({ score: r.score as number, said: r.said as number, apart: r.apart as number | null, ...(whole(r.from) ? { from: r.from as number } : {}), ...(whole(r.seed) ? { seed: r.seed as number } : {}), ...(whole(r.breaks) ? { breaks: r.breaks as number } : {}), ...(said[runs.length] ?? { rules: {}, used: {} }) })
  }
  if (m.why === 'went on') return { ok: false, why: WENT_ON, came: runs }
  return { ok: true, runs, ms: typeof m.ms === 'number' && Number.isFinite(m.ms) ? m.ms : 0 }
}

async function one(page: Page, url: string, v: Visit): Promise<Again> {
  const { head } = unwrap(v.tape)
  if (Math.max(head.w, head.h) > WIDEST) return { ok: false, why: 'The window was too large to play it again.' }
  await page.setViewportSize({ width: Math.round(head.w), height: Math.round(head.h) })
  await page.addInitScript(answer(Buffer.from(await pack(v.tape)).toString('base64'), v.setup))
  await page.goto(url)
  for (const until = performance.now() + mostFor(v.lasts); performance.now() < until; await sleep(50)) {
    const end = await page.evaluate("window.againEnd ? JSON.stringify([window.againEnd, window.heard]) : ''") as string
    if (end.length > 1_000_000) return { ok: false, why: 'The answer of the game is too long.' }
    if (end) { const [said, heard] = JSON.parse(end) as unknown[]; return parseAgain(said, heard) }
  }
  return { ok: false, why: 'It took too long.' }
}

export interface AgainMore extends Pick<StageMore, 'engine' | 'own'> { /** Hears every answer at once, so that nobody waits for the visits after it. */ each?: (i: number, a: Again) => void; /** The most memory the browser held, in MB. */ held?: (mb: number) => void }
/** Most memory for the scripts of a game, in MB, and for the whole browser. Honest visits need a third of that. */
const MEMORY = 1536, BROWSER = 3072

/** One answer for every visit, in the same order. Only a machine without a browser or engine throws, and a signal that stops it. */
export async function playAgain(gameId: string, dir: string, visits: readonly Visit[], signal?: AbortSignal, more: AgainMore = {}): Promise<Again[]> {
  if (!visits.length) return []
  let full = false
  return onStage(gameId, dir, { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 }, signal, async ({ context, url }) => {
    const out: Again[] = []
    for (const [i, v] of visits.entries()) {
      if (signal?.aborted) throw new Error('Stopped')
      if (full) { out.push({ ok: false, why: 'The browser was closed before its turn.' }); continue }
      const page = await context.newPage()
      try { out.push(await one(page, url(v.trial ? 'trial' : v.main === 'test.js' ? 'before' : 'again'), v)) } catch (e) {
        out.push({ ok: false, why: full ? 'The game took too much memory.' : e instanceof TapeError ? e.message : `The page broke (${(e as Error).message.split('\n')[0]!.slice(0, 120)}).` })
      }
      // A browser that was closed on us says nothing about this visit.
      if (signal?.aborted) throw new Error('Stopped')
      more.each?.(i, out[i]!)
      // A page that hangs does not close either. Then the browser goes, and that ends it.
      await Promise.race([page.close().catch(() => {}), sleep(5000)])
    }
    return out
  }, { engine: more.engine, own: more.own, args: [`--js-flags=--max-old-space-size=${MEMORY}`], most: { mb: BROWSER, tooMuch: () => { full = true }, seen: more.held } })
}

/** For signsOf() in fair.ts: did this run come out the same? run: its place in the visit, from 0. */
export function cameOut(a: Again, run: number): 'same' | 'other' {
  const r = a.ok ? a.runs[run] : undefined
  return r && r.score === r.said ? 'same' : 'other'
}
