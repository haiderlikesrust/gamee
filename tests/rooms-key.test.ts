import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { keepKey, macOf, readKey, roomsKey } from '../rooms/key'
import { freePort } from './port'

// The key of the rooms program, and what the program must never be able to reach.

const SECRET = 'only-for-this-test-0123456789abcdef', dir = mkdtempSync(join(tmpdir(), 'ploot-rooms-')), PORT = await freePort()
const base = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP } as unknown as NodeJS.ProcessEnv
const TSX = pathToFileURL(resolve('node_modules/tsx/dist/loader.mjs')).href
const key = (env: Record<string, string>, ...args: string[]) => execFileSync(process.execPath, ['--import', TSX, resolve('scripts/rooms-key.ts'), ...args], { cwd: dir, env: { ...base, ...env }, stdio: ['ignore', 'pipe', 'pipe'] }).toString()
afterAll(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }))

describe('npm run rooms:key', () => {
  it('makes the key from the secret of the site, and another number makes another one', () => {
    const out = key({ SESSION_SECRET: SECRET, SITE_URL: 'https://site.example' })
    expect(out).toContain(`ROOMS_KEY=${roomsKey(SECRET)}`); expect(out).toContain('ROOMS_ORIGIN=https://site.example\n'); expect(out).not.toContain(SECRET); expect(out).not.toContain('trying it out')
    expect(key({ SESSION_SECRET: SECRET, SITE_URL: 'http://localhost:3000' })).toContain('only works for trying it out here')
    const next = key({ SESSION_SECRET: SECRET, SITE_URL: 'https://site.example', ROOMS_KEY_NUMBER: '2' }); expect(next).toContain(`ROOMS_KEY=${roomsKey(SECRET, 2)}`); expect(roomsKey(SECRET, 2)).not.toBe(roomsKey(SECRET))
    expect(macOf(roomsKey(SECRET))('stats')).toMatch(/^[\w-]{43}$/)
  })
  it('makes none for a real site without a secret', () => {
    expect(() => key({ SITE_URL: 'https://site.example' })).toThrow(/SESSION_SECRET is not set/)
  })
  it('--save writes a file with which the program starts', async () => {
    expect(key({ SESSION_SECRET: SECRET, SITE_URL: 'https://site.example', ROOMS_PORT: String(PORT) }, '--save')).not.toContain(roomsKey(SECRET))
    expect(readFileSync(join(dir, '.env.rooms'), 'utf8')).toContain(`ROOMS_KEY=${roomsKey(SECRET)}`)
    const it = spawn(process.execPath, ['--import', TSX, resolve('rooms/index.ts')], { cwd: dir, env: base, stdio: ['ignore', 'pipe', 'pipe'] })
    try { expect(await new Promise((ok) => { it.stdout.on('data', (d) => ok(String(d))); it.stderr.on('data', (d) => ok(String(d))) })).toContain(`Rooms are open on 127.0.0.1:${PORT} for https://site.example`) } finally { const gone = new Promise((ok) => it.on('exit', ok)); it.kill('SIGKILL'); await gone }
  })
})

describe('the key in a file, for two programs on one server', () => {
  const file = join(dir, 'key')
  it('is written once, whole, and another one takes its place', () => {
    expect(readKey(file)).toBeNull()
    keepKey(file, roomsKey(SECRET)); expect(readKey(file)).toBe(roomsKey(SECRET))
    keepKey(file, roomsKey(SECRET, 2)); expect(readKey(file)).toBe(roomsKey(SECRET, 2))
    expect(readdirSync(dir).filter((f) => f.endsWith('.part'))).toEqual([])
    writeFileSync(file, 'half a k'); expect(readKey(file)).toBeNull()
  })
  it('the program waits until the site has written it', async () => {
    for (const f of [file, join(dir, '.env.rooms')]) rmSync(f, { force: true })
    const port = await freePort(), said: string[] = []
    const it = spawn(process.execPath, ['--import', TSX, resolve('rooms/index.ts')], { cwd: dir, env: { ...base, ROOMS_KEY_FILE: file, ROOMS_ORIGIN: 'https://site.example', ROOMS_PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] })
    it.stdout.on('data', (d) => said.push(String(d))); it.stderr.on('data', (d) => said.push(String(d)))
    const says = async (what: RegExp) => { for (const end = Date.now() + 15_000; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) if (what.test(said.join(''))) return true; return said.join('') }
    try {
      expect(await says(/Waiting for the site/)).toBe(true); expect(existsSync(file)).toBe(false)
      keepKey(file, roomsKey(SECRET))
      expect(await says(/Rooms are open/)).toBe(true); expect(said.join('')).not.toContain(roomsKey(SECRET))
      expect((await fetch(`http://127.0.0.1:${port}/rooms/health`)).status).toBe(200)
    } finally { const gone = new Promise((ok) => it.on('exit', ok)); it.kill('SIGKILL'); await gone }
  }, 40_000)
})

it('the program reaches no secret, no database and no wallet', () => {
  const from = (file: string) => [...readFileSync(file, 'utf8').matchAll(/^import (type )?.*?from '(.+)'$/gm)].filter((m) => !m[1]).map((m) => m[2]!)
  const files = readdirSync('rooms').filter((f) => f.endsWith('.ts')); expect(files.length).toBeGreaterThan(6)
  const all = new Set(files.flatMap((f) => from(join('rooms', f))))
  expect([...all].filter((x) => !x.startsWith('./') && !x.startsWith('node:')).toSorted()).toEqual(['../src/lib/chat', '../src/lib/chat-wire', '../src/lib/lobby', '../src/lib/match', '../src/lib/rooms', '../src/lib/try-rooms', 'ws', 'zod'])
  // The pretend players are for tests, and the contract itself needs nothing but zod. The one of the try pages needs nothing at all.
  expect(from('src/lib/try-rooms.ts')).toEqual([])
  expect([...all].some((x) => x.includes('kit'))).toBe(false); expect(from('src/lib/rooms.ts').toSorted()).toEqual(['./chat-wire', './match-parts', 'zod']); expect(from('src/lib/chat-wire.ts')).toEqual(['zod']); expect(from('src/lib/chat.ts')).toEqual(['./chat-wire', './chat-words']); expect(from('src/lib/lobby.ts').toSorted()).toEqual(['./match', './rooms', 'zod']); expect(from('src/lib/match-parts.ts')).toEqual(['zod']); expect(new Set(from('src/lib/match.ts'))).toEqual(new Set(['./match-parts', './rooms']))
})
