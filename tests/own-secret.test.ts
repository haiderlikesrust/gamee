import { createHmac } from 'node:crypto'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeEach, describe, expect, test, vi } from 'vitest'

// With play money on a public address the site makes the key for its cookies itself, so nobody has to paste one.
const folders: string[] = []
const folder = () => { const f = mkdtempSync(path.join(tmpdir(), 'ploot-secret-')); folders.push(f); return f }
afterAll(() => folders.forEach((f) => rmSync(f, { recursive: true, force: true })))

const WALLET = '11111111111111111111111111111111'
const BUILT_IN = 'ploot-demo-mode-only-not-a-secret'

/** A site that has just started with these settings. */
async function started(set: Record<string, string>) {
  vi.resetModules()
  for (const k of ['SESSION_SECRET', 'SITE_URL', 'DATA_DIR', 'CHAIN_MODE', 'AI_MODE']) process.env[k] = ''
  Object.assign(process.env, set)
  const { sessionSecret } = await import('../src/lib/server/secret')
  const auth = await import('../src/lib/server/auth')
  const cookie = () => auth.sessionCookie(WALLET).split(';')[0]!
  const who = (c: string) => auth.sessionWallet({ headers: new Headers({ cookie: c }) })
  return { sessionSecret, cookie, who }
}
const forged = (key: string) => {
  const payload = Buffer.from(JSON.stringify({ w: WALLET, e: Date.now() + 1e8 })).toString('base64url')
  return `ploot_session=${payload}.${createHmac('sha256', key).update(`session.v1.${payload}`).digest('base64url')}`
}

describe('the key for cookies', () => {
  let DATA_DIR = ''
  beforeEach(() => { DATA_DIR = folder() })

  test('a public site with play money makes its own, once, and keeps it over a restart', async () => {
    const at = { SITE_URL: 'https://play.example', DATA_DIR }
    const a = await started(at)
    const [key, cookie] = [a.sessionSecret(), a.cookie()]
    expect(key).toMatch(/^[0-9a-f]{64}$/)
    expect(a.who(cookie)).toBe(WALLET)
    expect(readdirSync(DATA_DIR)).toEqual(['session.key'])
    const b = await started(at)
    expect(b.sessionSecret()).toBe(key)
    expect(b.who(cookie)).toBe(WALLET)
  })

  test('there, nobody signs in with the key from the source code', async () => {
    const site = await started({ SITE_URL: 'https://play.example', DATA_DIR })
    expect(site.who(forged(BUILT_IN))).toBeNull()
    expect(site.who(forged(site.sessionSecret()))).toBe(WALLET)
  })

  test('on your own machine nothing is written', async () => {
    const site = await started({ SITE_URL: 'http://localhost:3000', DATA_DIR })
    expect(site.sessionSecret()).toBe(BUILT_IN)
    expect(existsSync(path.join(DATA_DIR, 'session.key'))).toBe(false)
  })

  test('SESSION_SECRET wins, and then no file is made', async () => {
    const site = await started({ SITE_URL: 'https://play.example', DATA_DIR, SESSION_SECRET: 'x'.repeat(40) })
    expect(site.sessionSecret()).toBe('x'.repeat(40))
    expect(readdirSync(DATA_DIR)).toEqual([])
  })

  test('real money still refuses to start without SESSION_SECRET', async () => {
    const site = await started({ SITE_URL: 'https://play.example', DATA_DIR, CHAIN_MODE: 'devnet' })
    expect(() => site.sessionSecret()).toThrow(/SESSION_SECRET must be at least 32 characters/)
    expect(readdirSync(DATA_DIR)).toEqual([])
  })

  test('a damaged file is never used as a key', async () => {
    for (const bad of ['', 'abc', 'g'.repeat(64)]) {
      writeFileSync(path.join(DATA_DIR, 'session.key'), bad)
      const site = await started({ SITE_URL: 'https://play.example', DATA_DIR })
      expect(() => site.sessionSecret()).toThrow(/damaged/)
      expect(readFileSync(path.join(DATA_DIR, 'session.key'), 'utf8')).toBe(bad)
    }
  })

  test('six programs that start at the same moment all use one key', async () => {
    const code = `const { sessionSecret } = await import('./src/lib/server/secret.ts'); console.log(sessionSecret())`
    const runs = Array.from({ length: 6 }, () => new Promise<string>((done, bad) => {
      const p = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', code], {
        cwd: process.cwd(), env: { ...process.env, SITE_URL: 'https://play.example', DATA_DIR, CHAIN_MODE: 'demo', AI_MODE: 'demo', SESSION_SECRET: '' },
      })
      let [out, err] = ['', '']
      p.stdout.on('data', (d) => { out += d }); p.stderr.on('data', (d) => { err += d })
      p.on('error', bad); p.on('close', (c) => (c === 0 ? done(out.trim()) : bad(new Error(err))))
    }))
    const keys = await Promise.all(runs)
    expect(keys[0]).toMatch(/^[0-9a-f]{64}$/)
    expect(new Set(keys).size).toBe(1)
    expect(readdirSync(DATA_DIR)).toEqual(['session.key'])
  }, 60_000)
})
