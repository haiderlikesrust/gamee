import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import { gunzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import bs58 from 'bs58'
import nacl from 'tweetnacl'

// How the pretend crowd of scripts/rush.ts asks the site, and what it writes down about the answers.

export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** Where to, and how. sockets: a proxy in front of the site keeps so many connections to it, however many visitors it has. */
export interface Site { at: URL; agent: http.Agent; one: boolean }
export function siteAt(at: string, sockets = 512, one = false): Site {
  const url = new URL(at)
  return { at: url, one, agent: url.protocol === 'https:' ? new https.Agent({ keepAlive: true, maxSockets: sockets }) : new http.Agent({ keepAlive: true, maxSockets: sockets }) }
}

export interface Answer { status: number; headers: http.IncomingHttpHeaders; body: Buffer; ms: number; /** Why there was no answer. */ why?: string }
export interface Question { method?: string; headers?: Record<string, string>; body?: string | Buffer; cookie?: string; from?: string; /** What it counts as in the table. */ as: string }

/** Every pretend person has an address of their own, as a proxy would write it down. */
export const addressOf = (site: Site, i: number) => (site.one ? '10.200.0.1' : `10.${(i >> 16) & 127}.${(i >> 8) & 255}.${i & 255}`)

/** Nobody looks at an empty page for longer. Whoever has pressed Launch waits as long as the browser does. */
const TIMEOUT = 30_000, PRESSED = 300_000

/** Never throws. The time counts from the moment somebody wanted it, so waiting for a free connection is in it. */
export function ask(site: Site, path: string, q: Question, book?: Book): Promise<Answer> {
  const began = performance.now()
  return new Promise((done) => {
    const over = (status: number, headers: http.IncomingHttpHeaders = {}, body = Buffer.alloc(0), why?: string) => {
      const a = { status, headers, body, ms: performance.now() - began, why }
      book?.note(q.as, a, path)
      done(a)
    }
    const req = (site.at.protocol === 'https:' ? https : http).request(new URL(path, site.at), {
      agent: site.agent, method: q.method ?? 'GET', timeout: q.method && q.method !== 'GET' ? PRESSED : TIMEOUT,
      headers: { 'accept-encoding': 'gzip, br', 'x-forwarded-for': q.from ?? '10.0.0.1', ...(q.method && q.method !== 'GET' && { origin: site.at.origin }), ...(q.cookie && { cookie: q.cookie }), ...q.headers },
    }, (res) => {
      const parts: Buffer[] = []
      res.on('data', (b: Buffer) => parts.push(b)).on('end', () => over(res.statusCode ?? 0, res.headers, Buffer.concat(parts))).on('error', () => over(0))
    })
    req.on('timeout', () => req.destroy(new Error('timeout'))).on('error', (e: NodeJS.ErrnoException) => over(0, {}, undefined, e.code ?? e.message))
    req.end(q.body)
  })
}

export const textOf = (a: Answer) => (a.headers['content-encoding'] === 'gzip' ? gunzipSync(a.body) : a.body).toString('utf8')
export async function askJson<T>(site: Site, path: string, q: Omit<Question, 'body'> & { data?: unknown }, book?: Book): Promise<{ status: number; data: T; answer: Answer }> {
  const { data, ...rest } = q
  const answer = await ask(site, path, { ...rest, ...(data !== undefined && { method: rest.method ?? 'POST', body: JSON.stringify(data), headers: { 'content-type': 'application/json', ...rest.headers } }) }, book)
  let read: unknown = null
  try { read = JSON.parse(textOf(answer)) } catch { /* the status says enough */ }
  return { status: answer.status, data: read as T, answer }
}

// ---- What was seen ----------------------------------------------------------------

const pick = (sorted: number[], q: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0
/** Milliseconds as people say them. */
export const said = (ms: number) => (ms >= 10_000 ? `${(ms / 1000).toFixed(0)} s` : ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms.toFixed(0)} ms`)
export const spread = (list: number[]) => { const s = list.toSorted((a, b) => a - b); return { half: pick(s, 0.5), most: pick(s, 0.95), nearly: pick(s, 0.99), worst: s.at(-1) ?? 0 } }

const SLOW = 300
export class Book {
  private kinds = new Map<string, { ms: number[]; bytes: number; wrong: Map<string, number> }>()
  private began = performance.now()
  /** What took longer than SLOW, by address. */
  private slow = new Map<string, number[]>()
  note(kind: string, a: Pick<Answer, 'status' | 'ms' | 'body' | 'why'>, path = '') {
    let k = this.kinds.get(kind)
    if (!k) this.kinds.set(kind, k = { ms: [], bytes: 0, wrong: new Map() })
    k.ms.push(a.ms)
    k.bytes += a.body.length
    if (a.ms > SLOW) { const at = path.split('?')[0]!.slice(0, 70); this.slow.set(at, [...this.slow.get(at) ?? [], a.ms]) }
    if (a.status < 200 || a.status >= 400) { const w = `${a.status || a.why || 'no answer'} ${path.split('?')[0]!.slice(0, 60)}`; k.wrong.set(w, (k.wrong.get(w) ?? 0) + 1) }
  }
  clear() { this.kinds.clear(); this.slow.clear(); this.began = performance.now() }
  /** One line for each kind, and one for everything. */
  print(title: string) {
    const s = (performance.now() - this.began) / 1000
    console.log(`\n${title}, ${s.toFixed(0)} s\n${'what'.padEnd(26)}${'answers'.padStart(9)}${'a second'.padStart(10)}${'half'.padStart(9)}${'95 of 100'.padStart(11)}${'99'.padStart(9)}${'slowest'.padStart(9)}${'MB'.padStart(8)}  wrong`)
    const line = (name: string, ms: number[], bytes: number, wrong: number) => { const x = spread(ms); console.log(`${name.padEnd(26)}${String(ms.length).padStart(9)}${(ms.length / s).toFixed(1).padStart(10)}${said(x.half).padStart(9)}${said(x.most).padStart(11)}${said(x.nearly).padStart(9)}${said(x.worst).padStart(9)}${(bytes / 2 ** 20).toFixed(1).padStart(8)}  ${wrong || ''}`) }
    const kinds = [...this.kinds].sort(([a], [b]) => a.localeCompare(b)), bad = (w: Map<string, number>) => [...w.values()].reduce((n, x) => n + x, 0)
    for (const [name, k] of kinds) line(name, k.ms, k.bytes, bad(k.wrong))
    line('everything', kinds.flatMap(([, k]) => k.ms), kinds.reduce((n, [, k]) => n + k.bytes, 0), kinds.reduce((n, [, k]) => n + bad(k.wrong), 0))
    const wrong = kinds.flatMap(([, k]) => [...k.wrong]).sort((a, b) => b[1] - a[1]).slice(0, 8)
    const slow = [...this.slow].sort((a, b) => b[1].length - a[1].length).slice(0, 5)
    if (slow.length) console.log(`longer than ${said(SLOW)}: ${slow.map(([at, ms]) => `${ms.length} times ${at} (up to ${said(Math.max(...ms))})`).join(', ')}`)
    if (wrong.length) console.log(`wrong: ${wrong.map(([w, n]) => `${n} times ${w}`).join(', ')}`)
  }
  spreadOf(kind: string) { return spread(this.kinds.get(kind)?.ms ?? []) }
}

/** Processor seconds that a program and its children have used. NaN when nobody can say. */
export function workOf(pid: number): number {
  try {
    if (process.platform === 'win32') return Number(execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${pid}).TotalProcessorTime.TotalSeconds.ToString([cultureinfo]::InvariantCulture)`], { encoding: 'utf8' }))
    const f = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1]!.split(' ')
    return (Number(f[11]) + Number(f[12])) / 100
  } catch { return NaN }
}

// ---- People with a wallet -----------------------------------------------------------

export interface Person { wallet: string; cookie: string; from: string }
/** Signs a pretend wallet in. Anybody can work out these keys, so they are good for nothing else. */
export async function signIn(site: Site, name: string, from: string, book?: Book): Promise<Person | null> {
  const keys = nacl.sign.keyPair.fromSeed(createHash('sha256').update(`ploot-rush-${name}`).digest()), wallet = bs58.encode(keys.publicKey)
  const { data } = await askJson<{ message?: string; nonce?: string }>(site, '/api/auth/nonce', { as: 'signing in', from, data: { wallet } }, book)
  if (!data?.message) return null
  const { answer } = await askJson(site, '/api/auth/verify', { as: 'signing in', from, data: { wallet, nonce: data.nonce, signature: bs58.encode(nacl.sign.detached(new TextEncoder().encode(data.message), keys.secretKey)) } }, book)
  const cookie = answer.headers['set-cookie']?.[0]?.split(';')[0]
  return cookie ? { wallet, cookie, from } : null
}
