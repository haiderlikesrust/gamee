import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { chromium, type Browser } from 'playwright-core'
import { ENGINE_FILES, TESTER_ENGINE } from '../../types'
import { kvGet, kvSet, run } from '../db'
import { env } from '../env'
import { TESTERS_SAID, type TesterNote } from './browser-state'
import { pack, type About } from './parcel'
import type { Spot } from './places'

// Test programs: tester/index.ts, a browser with an engine and nothing else. The worker lends their browsers and does
// everything else as if they were its own. So several games are tested at the same time, also on other servers, while
// everything that knows about money stays in one place. What the program does with a build stands in tester/server.ts.
//
// A test program that goes away in the middle says nothing about a game: the test is done again somewhere else.

export interface Tester extends Spot { readonly url: string; readonly away: true; most: number; /** Why nobody is sent there. Null: it works. */ why: string | null; /** Since when. */ at: number }
/** What a test program says about itself. */
export interface TesterSays { kit: string; places: number; /** No browser opens there. */ trouble: string | null }

const known = new Map<string, Tester>()
/** Those that work, for the line. */
export const testers = (): Tester[] => [...known.values()].filter((t) => t.why === null)
export const allTesters = (): readonly Tester[] => [...known.values()]

// ---- The key --------------------------------------------------------------------

const shape = /^[\w-]{32,200}$/
/** make: the worker writes the file when there is none. Test programs on the same server read it from there. */
export function testersKey(make = false): string | null {
  const { TESTERS_KEY, TESTERS_KEY_FILE: file } = env()
  if (TESTERS_KEY) return TESTERS_KEY
  if (!file) return null
  if (make && !existsSync(file)) {
    const part = `${file}.${randomBytes(4).toString('hex')}`
    writeFileSync(part, randomBytes(32).toString('base64url'), { mode: 0o644 })
    renameSync(part, file)
  }
  const key = existsSync(file) ? readFileSync(file, 'utf8').trim() : ''
  return shape.test(key) ? key : null
}
export function isKey(said: string | undefined, key: string | null): boolean {
  if (!key || !said?.startsWith('Bearer ')) return false
  const [a, b] = [said.slice(7), key].map((s) => createHash('sha256').update(s).digest())
  return timingSafeEqual(a!, b!)
}

// ---- The same files ---------------------------------------------------------------

let kit: { at: string; hash: string } | undefined
/** What the page around a game is made of, and what both sides say to each other. */
const WORDS = ['tester/server.ts', ...['ai/stage.ts', 'ai/parcel.ts', 'ai/testers.ts', 'ai/shell.ts', 'play.ts'].map((f) => `src/lib/server/${f}`)]
/** What a test depends on besides the game. Two sides with other files would not find the same, so they do not work together. */
export function kitHash(): string {
  const files = [...['public/engine', TESTER_ENGINE].flatMap((d) => Object.values(ENGINE_FILES).map((f) => `${d}/v1/${f}`)), ...WORDS].map((f) => path.resolve(process.cwd(), f)).filter((f) => existsSync(f))
  const at = files.map((f) => statSync(f).mtimeMs).join()
  if (kit?.at !== at || !kit) {
    const h = createHash('sha256').update((JSON.parse(readFileSync(path.resolve(process.cwd(), 'node_modules/playwright-core/package.json'), 'utf8')) as { version: string }).version)
    for (const f of files) h.update(readFileSync(f))
    kit = { at, hash: h.digest('hex').slice(0, 16) }
  }
  return kit.hash
}

// ---- Where they are ---------------------------------------------------------------

const LOOK_MS = 5000
const headers = () => ({ authorization: `Bearer ${testersKey() ?? ''}` })
/** One name can stand for several programs next to each other: Docker answers with the address of each. */
async function addresses(): Promise<string[]> {
  return (await Promise.all((env().TESTERS ?? '').split(',').map((s) => s.trim()).filter(Boolean).map(async (s) => {
    const url = new URL(s)
    if (url.protocol !== 'http:' || /^[\d.]+$|^\[|^localhost$/.test(url.hostname)) return [url.origin]
    // Nobody of that name is there. That is how it looks when there should be none.
    return (await lookup(url.hostname, { all: true, family: 4 }).catch(() => [])).map((a) => `http://${a.address}:${url.port || 80}`)
  }))).flat()
}

async function ask(url: string): Promise<{ why: string } | { most: number }> {
  try {
    const res = await fetch(`${url}/about`, { headers: headers(), signal: AbortSignal.timeout(LOOK_MS) })
    if (res.status === 401) return { why: 'It has another key. TESTERS_KEY has to be the same on both sides.' }
    if (!res.ok) return { why: `It answers with ${res.status}.` }
    const says = await res.json() as TesterSays
    if (says.kit !== kitHash()) return { why: 'It runs another version of this site. Update it too.' }
    if (says.trouble) return { why: `No browser opens there. ${says.trouble}`.slice(0, 300) }
    return { most: Math.max(0, Math.min(16, Math.floor(says.places) || 0)) }
  } catch (e) { return { why: `It does not answer (${((e as Error).cause as Error | undefined)?.message ?? (e as Error).message}).`.slice(0, 200) } }
}

/** Looks which of them are there. The admin page reads what is written down here. */
export async function lookAtTesters(): Promise<void> {
  if (!env().TESTERS) { if (kvGet(TESTERS_SAID)) run('DELETE FROM kv WHERE key = ?', TESTERS_SAID); return }
  testersKey(true)
  const urls = await addresses(), before = JSON.stringify(said())
  for (const url of known.keys()) if (!urls.includes(url)) known.delete(url)
  for (const url of urls) if (!known.has(url)) known.set(url, { name: url, url, away: true, most: 0, taken: 0, why: 'It has not been asked yet.', at: Date.now() })
  await Promise.all([...known.values()].map(async (t) => {
    const now = await ask(t.url)
    const why = 'why' in now ? now.why : null
    if (t.why !== why) t.at = Date.now()
    if ('most' in now) t.most = now.most
    t.why = why
  }))
  if (JSON.stringify(said()) !== before) kvSet(TESTERS_SAID, said())
}
const said = (): TesterNote[] => [...known.values()].map(({ url, why, at, most }) => ({ url, why, at, most }))

/** Nobody is sent there before it has answered again. */
function lost(t: Tester, why: string) { t.why = why; t.at = Date.now() }

// ---- Lending a browser --------------------------------------------------------------

/** The program could not be reached, or it has no room. The test has not begun, so it goes somewhere else. */
export class TesterAway extends Error { override name = 'TesterAway' }

export interface Lent { browser: Browser; name: string; origin: string; software: boolean; held: (pids: readonly number[]) => Promise<number | null>; close: () => Promise<void> }
/** What the program answers when it has opened a build. */
export interface LentSays { id: string; name: string; origin: string; software: boolean }

export async function lend(t: Tester, dir: string, about: About, signal?: AbortSignal): Promise<Lent> {
  const stop = (ms: number) => (signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms))
  let id = ''
  const close = async () => { if (id) await fetch(`${t.url}/stage/${id}`, { method: 'DELETE', headers: headers(), signal: AbortSignal.timeout(15_000) }).then((r) => r.body?.cancel(), () => { /* It ends by itself, because nobody is connected any more. */ }) }
  try {
    const res = await fetch(`${t.url}/stage`, { method: 'POST', headers: { ...headers(), 'content-type': 'application/octet-stream' }, body: new Uint8Array(pack(dir, about)), signal: stop(120_000) })
    if (!res.ok) throw new Error(res.status === 409 ? 'It has no room right now.' : `It could not open the build (${res.status} ${(await res.text()).slice(0, 200)}).`)
    const says = await res.json() as LentSays
    id = says.id
    const browser = await chromium.connect(`${t.url.replace(/^http/, 'ws')}/stage/${id}`, { headers: headers(), timeout: 30_000 })
    return {
      browser, name: `${says.name} ${browser.version()}`, origin: says.origin, software: says.software, close,
      held: async (pids) => { try { return (await (await fetch(`${t.url}/stage/${id}/held?pids=${pids.join()}`, { headers: headers(), signal: AbortSignal.timeout(LOOK_MS) })).json() as { mb: number | null }).mb } catch { return null } },
    }
  } catch (e) {
    await close()
    if (signal?.aborted) throw e
    lost(t, (e as Error).message.split('\n')[0]!.slice(0, 200))
    throw new TesterAway((e as Error).message)
  }
}
