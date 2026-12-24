import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, expect, test } from 'vitest'

// The programs behind the front: who is stopped, who is left alone, and who comes back. In the place of Next there is
// a small program that does what a test tells it, by the words in a file.

const HERE = path.resolve('.'), ends: (() => void)[] = []
afterEach(() => { for (const e of ends.splice(0).reverse()) e() })
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const NEXT = `
import http from 'node:http'
import { appendFileSync, readFileSync } from 'node:fs'
const port = Number(process.argv[process.argv.indexOf('-p') + 1]), who = process.env.WEB_BEHIND, say = () => { try { return JSON.parse(readFileSync('say.json', 'utf8'))[who] ?? {} } catch { return {} } }
appendFileSync('born.txt', who + ' ' + process.pid + '\\n')
if (say().fails) setTimeout(() => process.exit(3), say().fails)
setTimeout(() => http.createServer((req, res) => {
  if (req.url === '/api/health') { if (say().deaf) return; return res.end('{"ready":true}') }
  setTimeout(() => res.end(who), say().slow ?? 0)
}).listen(port, '127.0.0.1'), say().late ?? 0)
`
const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }
const freePort = () => new Promise<number>((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address() as AddressInfo; s.close(() => ok(port)) }) })

async function start(say: Record<string, object>, stuck = 1500) {
  const root = mkdtempSync(path.join(tmpdir(), 'ploot-web-')), port = await freePort(), behind = await freePort()
  mkdirSync(path.join(root, 'node_modules/next/dist/bin'), { recursive: true }); mkdirSync(path.join(root, 'public')); mkdirSync(path.join(root, '.next/static'), { recursive: true })
  writeFileSync(path.join(root, 'package.json'), '{"type":"module"}'); writeFileSync(path.join(root, 'node_modules/next/dist/bin/next'), NEXT); writeFileSync(path.join(root, 'node_modules/next/package.json'), '{"type":"module"}')
  const tell = (s: Record<string, object>) => writeFileSync(path.join(root, 'say.json'), JSON.stringify(s))
  tell(say)
  const child: ChildProcess = spawn(process.execPath, ['--import', `file:///${path.join(HERE, 'node_modules/tsx/dist/loader.mjs').replaceAll('\\', '/')}`, path.join(HERE, 'web/index.ts')], { cwd: root, env: { ...process.env, PORT: String(port), WEB_HOST: '127.0.0.1', WEB_BEHIND_PORT: String(behind), WEB_READERS: '1', WEB_STUCK_MS: String(stuck), NEXT_DIST_DIR: '' } })
  let log = '', code: number | null | undefined
  child.stdout!.on('data', (d) => { log += String(d) }); child.stderr!.on('data', (d) => { log += String(d) }); child.on('exit', (c) => { code = c })
  const born = () => (existsSync(path.join(root, 'born.txt')) ? readFileSync(path.join(root, 'born.txt'), 'utf8').trim().split('\n').map((l) => { const [who, pid] = l.split(' '); return { who: who!, pid: Number(pid) } }) : [])
  ends.push(() => { child.kill('SIGKILL'); for (const b of born()) if (alive(b.pid)) process.kill(b.pid, 'SIGKILL'); rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) })
  const until = async (what: () => boolean | Promise<boolean>, ms = 15_000) => { for (const t = Date.now(); Date.now() - t < ms;) { if (await what()) return true; await wait(50) } return false }
  const ready = () => fetch(`http://127.0.0.1:${port}/api/health`).then((r) => r.ok, () => false)
  return { port, tell, born, until, ready, log: () => log, code: () => code, of: (who: string) => born().filter((b) => b.who === who).map((b) => b.pid) }
}

test('a start that takes long is not stopped in the middle', async () => {
  const s = await start({ main: { late: 3500 } })
  expect(await s.until(s.ready), s.log()).toBe(true)
  expect(s.of('main')).toHaveLength(1)
}, 30_000)

test('a program that is stuck is started again, and one that only answers slowly is not', async () => {
  const s = await start({})
  expect(await s.until(s.ready), s.log()).toBe(true)
  // Too busy to say that it is well, but it answers people.
  s.tell({ main: { deaf: true } })
  const until = Date.now() + 5000
  while (Date.now() < until) { expect(await (await fetch(`http://127.0.0.1:${s.port}/api/orders`)).text()).toBe('main'); await wait(100) }
  expect(s.of('main')).toHaveLength(1)
  // Now nobody hears a word from it.
  expect(await s.until(() => s.of('main').length === 2, 8000), s.log()).toBe(true)
  expect(s.log()).toContain('does not answer any more')
}, 40_000)

test('when the site cannot start it ends, so that an update leaves the old one where it is', async () => {
  const s = await start({ main: { fails: 300, late: 60_000 } })
  expect(await s.until(() => s.code() !== undefined), s.log()).toBe(true)
  expect(s.code()).toBe(1)
}, 30_000)

test('a program that is killed comes back, and the pages are there meanwhile', async () => {
  const s = await start({})
  expect(await s.until(s.ready), s.log()).toBe(true)
  await s.until(() => s.of('reader').length === 1)
  await wait(400)
  process.kill(s.of('main')[0]!, 'SIGKILL')
  await wait(200)
  expect(await (await fetch(`http://127.0.0.1:${s.port}/g/x`)).text()).toBe('reader')
  expect(await s.until(() => s.of('main').length === 2), s.log()).toBe(true)
  expect(await s.until(s.ready), s.log()).toBe(true)
}, 40_000)
