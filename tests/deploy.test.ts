import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createServer, type RequestListener } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { build } from 'esbuild'
import { afterAll, describe, expect, test } from 'vitest'
import { engineRoot, testerRoot } from '../scripts/build-engine'
import { TESTER_ENGINE } from '../src/lib/types'

// The files for a server: Dockerfile, compose.*.yml and deploy/. No Docker is needed for this.

const TMP = mkdtempSync(path.join(tmpdir(), 'ploot-deploy-'))
afterAll(() => rmSync(TMP, { recursive: true, force: true }))
const read = (file: string) => readFileSync(file, 'utf8')
const run = (file: string, args: string[] = [], env: Record<string, string> = {}) => new Promise<{ code: number; said: string }>((done) => {
  execFile(process.execPath, [file, ...args], { env: { ...process.env, TEMP: TMP, TMP, TMPDIR: TMP, ...env } }, (e, out) => done({ code: e ? Number(e.code) : 0, said: out.trim() }))
})

describe('Dockerfile', () => {
  const file = read('Dockerfile')

  test('keeps real money in folders of its own, inside the volumes', () => {
    expect(file).toMatch(/^ENV .*DATA_DIR=\/data\/mainnet BACKUP_DIR=\/backups\/mainnet KEEPER_KEYPAIR_PATH=\/keys\/keeper\.json$/m)
    expect(read('compose.worker.yml')).toMatch(/- data:\/data\n.*- keys:\/keys\n.*- backups:\/backups/)
  })
  const stages = Object.fromEntries(file.split(/^FROM /m).slice(1).map((s) => [/ AS (\S+)/.exec(s)![1]!, s]))
  const filesOf = (dir: string): string[] => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && /\.(ts|tsx|mjs)$/.test(f.name)).map((f) => path.join(f.parentPath, f.name))

  test.each(['worker', 'rooms'])('the %s gets every folder that its code comes from', (stage) => {
    const has = [...stages[stage]!.matchAll(/^COPY (?:--from=\S+ )?(\S+) \.\/(\S+)$/gm)].map((m) => m[2]!)
    const wanted = new Set<string>()
    for (const dir of has.filter((d) => existsSync(d) && d !== 'public' && d !== 'games')) {
      // Nothing in rooms/ comes near the server code of the site, see tests/rooms-key.test.ts.
      for (const f of filesOf(dir).filter((f) => stage === 'worker' || !f.startsWith(path.join('src', 'lib', 'server')))) for (const m of read(f).matchAll(/(?:from|import)\s*\(?'(\.\.?\/[^']+)'/g)) wanted.add(path.relative('.', path.resolve(path.dirname(f), m[1]!)).split(path.sep)[0]!)
    }
    expect(wanted).toContain('src')
    expect([...wanted].filter((d) => !has.some((h) => h.split('/')[0] === d))).toEqual([])
  })

  /** Where a stage has its files from: every folder and file after COPY that is ours. */
  const copied = (stage: string) => [...stages[stage]!.matchAll(/^COPY (?!--from=packages)(?:--\S+ )*(.+) (\.\/\S*)$/gm)].flatMap(([, from, to]) => {
    const all = from!.split(' '), whole = to === `./${all[0]!.replace(/^\/app\//, '')}`
    for (const f of all) if (!whole) expect(path.posix.join('.', to!, path.posix.basename(f))).toBe(path.posix.normalize(f))
    return all.map((f) => f.replace(/^\/app\//, ''))
  })
  test.each([['web', 'web/index.ts'], ['web', 'next.config.ts'], ['rooms', 'rooms/index.ts'], ['worker', 'worker/index.ts'], ['worker', 'tester/index.ts']])('every file is in the image %s that %s needs to run', async (stage, start) => {
    const out = await build({ entryPoints: [start], bundle: true, write: false, metafile: true, platform: 'node', format: 'esm', packages: 'external', logLevel: 'silent', outdir: 'none' })
    const needs = Object.keys(out.metafile.inputs), has = copied(stage)
    expect(needs).toContain(start)
    expect(needs.filter((f) => !has.some((h) => f === h || f.startsWith(`${h}/`)))).toEqual([])
  })

  test('the site is packed after it is built, starts as front, and gets no server code besides what is built', () => {
    const site = stages.site!
    expect(site.indexOf('next build')).toBeLessThan(site.indexOf('web/pack.ts'))
    expect(stages.web).toContain('CMD ["node", "--import", "tsx", "web/index.ts"]')
    expect(copied('web').filter((f) => f.startsWith('src'))).toEqual(['src/lib/address.ts', 'src/lib/share.ts', 'src/lib/clock.ts', 'src/lib/site-pass.ts'])
  })

  test('the worker gets both engines that "npm run engine" makes, and the one with the test player goes nowhere else', () => {
    const made = [path.basename(path.dirname(engineRoot)), path.basename(testerRoot)]
    expect(made).toEqual(['public', TESTER_ENGINE])
    const gets = (stage: string) => made.filter((d) => stages[stage]!.includes(`\nCOPY --from=engine /app/${d} ./${d}\n`))
    expect(gets('worker')).toEqual(made)
    expect(gets('web')).toEqual(['public'])
    for (const s of ['web', 'rooms', 'run']) expect(stages[s]).not.toContain(`/${TESTER_ENGINE}`)
    expect(read('.dockerignore').split('\n')).toContain(`${TESTER_ENGINE}*`)
  })

  test('the web server is what comes out without a target, nobody runs as root, and the worker can start without the tools of the build', () => {
    expect(Object.keys(stages).at(-1)).toBe('web')
    for (const s of ['web', 'worker', 'rooms']) expect(stages[s]).toMatch(/^USER node$/m)
    const p = JSON.parse(read('package.json')) as { dependencies: Record<string, string> }
    for (const name of ['tsx', 'esbuild', 'playwright-core', 'next']) expect(p.dependencies).toHaveProperty(name)
  })

  test('no settings, keys or data get into an image', () => {
    const lines = read('.dockerignore').split('\n')
    for (const l of ['.git', '**/.env*', 'data', 'backups', 'keys', 'node_modules']) expect(lines).toContain(l)
    expect(lines.filter((l) => l.startsWith('!'))).toEqual([])
  })
})

describe('the rights of the worker', () => {
  interface Rule { names: string[]; action: string; args?: { index: number; value: number; op: string }[]; comment?: string; includes?: { caps?: string[]; arches?: string[] } }
  const profile = JSON.parse(read('deploy/chrome-seccomp.json')) as { defaultAction: string; syscalls: Rule[] }
  const compose = read('compose.worker.yml')
  /** Whether a container without any capability may do this. */
  const allowed = (name: string, flags = 0) => profile.syscalls.some((r) => r.action === 'SCMP_ACT_ALLOW' && r.names.includes(name) && !r.includes?.caps && !r.includes?.arches?.includes('s390')
    && (r.args ?? []).every((a) => a.index !== 0 || a.op !== 'SCMP_CMP_MASKED_EQ' || (flags & a.value) === 0))
  const [MOUNTS, CGROUP, UTS, IPC, USER, PID, NET] = [0x20000, 0x2000000, 0x4000000, 0x8000000, 0x10000000, 0x20000000, 0x40000000]

  test('the browser can make its sandbox, and nothing else is open that Docker keeps closed', () => {
    expect(profile.defaultAction).toBe('SCMP_ACT_ERRNO')
    expect(profile.syscalls.filter((r) => r.comment?.startsWith('Ours')).map((r) => r.names)).toEqual([['clone'], ['unshare'], ['chroot']])
    expect(allowed('clone', USER | PID | NET | 17)).toBe(true)
    expect(allowed('unshare', USER)).toBe(true)
    for (const f of [MOUNTS, CGROUP, UTS, IPC]) expect([allowed('clone', f), allowed('unshare', f), allowed('clone', USER | f), allowed('unshare', USER | f)]).toEqual([false, false, false, false])
    for (const name of ['mount', 'umount2', 'setns', 'pivot_root', 'bpf', 'open_by_handle_at', 'init_module', 'keyctl', 'userfaultfd', 'clone3', 'io_uring_setup', 'move_mount', 'fsopen']) expect(allowed(name), name).toBe(false)
  })

  test('the browser never runs without its sandbox, and the worker has time to put its work away', () => {
    expect(compose).not.toMatch(/privileged: true|unconfined|cap_add|no-sandbox/)
    for (const l of ['seccomp=./deploy/chrome-seccomp.json', 'no-new-privileges:true', 'external: true', 'restart: unless-stopped']) expect(compose).toContain(l)
    expect(Number(/stop_grace_period: (\d+)s/.exec(compose)![1])).toBeGreaterThan(Number(/(\d+) \* SECOND\)\.unref/.exec(read('worker/index.ts'))![1]) + 5)
    expect(read('src/lib/server/ai/stage.ts')).toContain('chromiumSandbox: true')
  })

  test('the browser has its room in memory: where Playwright sends it, and inside the limit', () => {
    // When this changes, /dev/shm is used again, and compose.worker.yml needs shm_size.
    expect(read('node_modules/playwright-core/lib/coreBundle.js')).toContain('"--disable-dev-shm-usage"')
    expect(compose).toMatch(/^ {4}tmpfs:\n {6}- \/tmp:size=1g,mode=1777$/m)
    expect(/^ {4}memswap_limit: (\S+)$/m.exec(compose)?.[1]).toBe(/^ {4}mem_limit: (\S+)$/m.exec(compose)?.[1])
  })
})

describe('the test programs', () => {
  const [here, there] = [read('compose.worker.yml'), read('compose.testers.yml')], of = (text: string) => text.slice(text.indexOf('\n  tester:\n')).split(/\nvolumes:/)[0]!, worker = here.slice(0, here.indexOf('\n  tester:\n'))

  test('they open code of strangers, so they get no settings, no data and no key of the site', () => {
    for (const t of [of(here), of(there)]) {
      expect(t).not.toMatch(/env_file|ploot-|data:|keys:\/|backups:|privileged|unconfined|cap_add|no-sandbox|^ +ports:/m)
      expect([...t.matchAll(/^ {6}([A-Z_]+):/gm)].map((m) => m[1]).filter((n) => !/^TESTERS?_/.test(n!))).toEqual([])
      for (const l of ['target: worker', 'command: ["node", "--import", "tsx", "tester/index.ts"]', 'seccomp=./deploy/chrome-seccomp.json', 'no-new-privileges:true', 'restart: unless-stopped', 'deploy/tester-health.mjs']) expect(t).toContain(l)
      expect(t).toMatch(/cap_drop:\n {6}- ALL/)
      expect(existsSync('deploy/tester-health.mjs')).toBe(true)
    }
    expect(of(here)).toContain('- testers:/testers-key:ro')
    expect(/memswap_limit: (\S+)/.exec(of(here))?.[1]).toBe(/mem_limit: (\S+)/.exec(of(here))?.[1])
  })

  test('the worker finds them by their name, writes their key where they read it, and only opens a browser of its own without them', () => {
    const port = /TESTER_PORT: \S+:(\d+)/.exec(of(here))![1]
    expect(worker).toContain(`TESTERS: \${TESTERS:-http://tester:${port}}`)
    expect(worker).toContain('BROWSERS_AT_ONCE: "0"')
    for (const t of [worker, of(here)]) expect(t).toContain('TESTERS_KEY_FILE: /testers-key/key')
    expect(worker).toContain('- testers:/testers-key\n')
    // The volume gets its rights from the image, and nobody there is root.
    expect(read('Dockerfile')).toMatch(/install -d -o node -g node -m 700 .*\/testers-key/)
  })

  test('the site comes first when every core is taken', () => {
    const share = (t: string) => Number(/cpu_shares: (\d+)/.exec(t)![1])
    expect(share(of(here))).toBeLessThan(share(worker))
    expect(share(worker)).toBeLessThan(1024)
  })

  test('the health check says no when no browser opens', async () => {
    const state = { status: 200 }, h = createServer((_, res) => res.writeHead(state.status).end('{"ok":true}'))
    await new Promise<void>((r) => h.listen(0, '127.0.0.1', r))
    const at = `0.0.0.0:${(h.address() as AddressInfo).port}`, check = () => run('deploy/tester-health.mjs', [], { TESTER_PORT: at })
    try {
      expect((await check()).code).toBe(0)
      state.status = 503; expect((await check()).code).toBe(1)
    } finally { h.closeAllConnections(); h.close() }
    expect((await check()).code).toBe(1)
  })
})

describe('the program for matches', () => {
  const compose = read('compose.rooms.yml'), image = read('Dockerfile')

  test('strangers talk to it, so it gets neither data nor keys, only the file with the key of its own door', () => {
    expect([...compose.matchAll(/^ {6}- (\S*\/\S+:\S+|\S+:\/\S+)$/gm)].map((m) => m[1])).toEqual(['key:/rooms-key:ro', '/tmp:size=64m,mode=1777'])
    for (const l of ['target: rooms', 'read_only: true', 'no-new-privileges:true', 'name: ploot-rooms', 'external: true', 'restart: unless-stopped']) expect(compose).toContain(l)
    expect(compose).toMatch(/cap_drop:\n {6}- ALL/)
    expect(compose).not.toMatch(/ploot-data|ploot-keys|privileged: true|unconfined|cap_add|^ +ports:/m)
  })

  test('it has time to let the last matches end, and web, image and guide use the same place for the key', () => {
    const waits = Number(/PATIENCE = (\d+) \* 60_000/.exec(read('rooms/index.ts'))?.[1])
    expect(waits).toBeGreaterThan(1)
    expect(Number(/stop_grace_period: (\d+)s/.exec(compose)![1])).toBeGreaterThan(waits * 60 + 20)
    for (const t of [compose, image, read('docs/SERVER.md')]) expect(t).toContain('/rooms-key/key')
    expect(read('docs/SERVER.md')).toContain('| `ploot-rooms` | `/rooms-key` |')
  })

  test('its health check says yes while the last matches end, and no when nobody answers', async () => {
    const state = { status: 200, text: 'ok' }, s = await (async () => { const h = createServer((_, res) => res.writeHead(state.status).end(state.text)); await new Promise<void>((r) => h.listen(0, '127.0.0.1', r)); return h })()
    const port = String((s.address() as AddressInfo).port), check = () => run('deploy/rooms-health.mjs', [], { ROOMS_PORT: `0.0.0.0:${port}` })
    try {
      expect(await check()).toEqual({ code: 0, said: '200 ok' })
      Object.assign(state, { status: 503, text: 'restarting' }); expect(await check()).toEqual({ code: 0, said: '503 restarting' })
      Object.assign(state, { status: 502, text: 'bad gateway' }); expect((await check()).code).toBe(1)
    } finally { s.closeAllConnections(); s.close() }
    expect((await check()).code).toBe(1)
  })
})

describe('docs/SERVER.md', () => {
  const doc = read('docs/SERVER.md')

  test('the panel gives the web server more time to leave than it takes', () => {
    const most = Number(/AT_MOST = (\d+_\d+)/.exec(read('src/lib/server/ready.ts'))![1]!.replace('_', '')), grace = Number(/Stop Grace Period \| \| `(\d+)`/.exec(doc)![1]) / 1e6
    expect(grace).toBeGreaterThanOrEqual(most + 5000)
  })

  test('the health check in it is the one of the image', () => {
    const j = JSON.parse(/^\{ "Test".*$/m.exec(doc)![0]) as { Test: string[]; Interval: number; Timeout: number; StartPeriod: number; Retries: number }
    const last = read('Dockerfile').split(' AS web').at(-1)!
    expect(last).toContain(`HEALTHCHECK --interval=${j.Interval / 1e9}s --timeout=${j.Timeout / 1e9}s --start-period=${j.StartPeriod / 1e9}s --retries=${j.Retries} CMD ${JSON.stringify(j.Test.slice(1)).replaceAll(',', ', ')}`)
    expect(existsSync(j.Test[2]!)).toBe(true)
  })

  test('every knob of "A rush" is one that something reads, and what it says without it is so', () => {
    const rush = doc.slice(doc.indexOf('## 8. A rush')), known = [...['compose.worker.yml', 'compose.testers.yml', 'web/index.ts', 'tester/index.ts', 'src/lib/server/env.ts'].map(read)].join('\n')
    const names = [...new Set([...rush.matchAll(/`([A-Z][A-Z_]{4,})=/g)].map((m) => m[1]!))]
    expect(names).toEqual(expect.arrayContaining(['WEB_READERS', 'TESTERS_HERE', 'BUILDS_AT_ONCE', 'PLANS_USD_PER_DAY', 'TESTERS_KEY', 'TESTER_PLACES', 'TESTERS']))
    for (const n of names) expect(known, n).toMatch(new RegExp(`\\b${n}\\b`))
    expect(read('web/index.ts')).toContain('process.env.WEB_READERS ?? 1')
    expect(read('compose.worker.yml')).toContain('${TESTERS_HERE:-2}')
    expect(read('src/lib/server/env.ts')).toContain('PLANS_USD_PER_DAY: num(5,')
    expect(doc).toMatch(/\| `WEB_READERS` \| web \| 1 \|\n\| `TESTERS_HERE` \| worker \| 2 \|/)
    expect(rush).not.toContain('@@')
  })

  test('everybody uses the same Node', () => {
    const tags = [read('Dockerfile'), doc].flatMap((t) => t.match(/node:\d+[\w.-]*/g) ?? [])
    expect(tags.length).toBeGreaterThan(1)
    expect([...new Set(tags)]).toHaveLength(1)
  })
})

describe('health checks', () => {
  const site = async (answer: RequestListener) => {
    const s = createServer(answer)
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
    return { port: String((s.address() as AddressInfo).port), close: () => { s.closeAllConnections(); s.close() } }
  }

  test('the first yes needs the home page and a script of it, and later ones only the health route', async () => {
    const asked: string[] = [], state = { ready: 503, home: 200, script: 404 }
    const s = await site((req, res) => {
      asked.push(req.url!)
      if (req.url === '/api/health') return res.writeHead(state.ready).end('{"ready":false,"why":"data"}')
      if (req.url === '/') return res.writeHead(state.home).end('<script src="/_next/static/chunks/a-1.js?dpl=1"></script>')
      res.writeHead(state.script).end()
    })
    try {
      const check = () => run('deploy/healthcheck.mjs', [s.port])
      expect(await check()).toEqual({ code: 1, said: 'not ready: /api/health says 503 {"ready":false,"why":"data"}' })
      state.ready = 200
      state.home = 500
      expect(await check()).toEqual({ code: 1, said: 'not ready: The home page answers with 500' })
      state.home = 200
      expect(await check()).toMatchObject({ code: 1, said: expect.stringContaining('A script of the home page is missing: /_next/static/chunks/a-1.js') })
      state.script = 200
      expect(await check()).toEqual({ code: 0, said: 'ready' })
      asked.length = 0
      expect((await check()).code).toBe(0)
      expect(asked).toEqual(['/api/health'])
    } finally { s.close() }
    expect(await run('deploy/healthcheck.mjs', [s.port])).toMatchObject({ code: 1, said: expect.stringContaining('ECONNREFUSED') })
  })

  test('a web server that is leaving is not ill', async () => {
    const s = await site((_, res) => res.writeHead(503).end('{"ready":false,"why":"closing"}'))
    try { expect(await run('deploy/healthcheck.mjs', [s.port])).toEqual({ code: 0, said: 'leaving' }) } finally { s.close() }
  })

  test('says why before Docker loses patience, also when every answer is slow', async () => {
    const s = await site((req, res) => { setTimeout(() => res.end(req.url === '/' ? '<script src="/_next/static/chunks/a-1.js"></script>' : '{"ready":true}'), 2500) })
    const from = Date.now()
    try { expect(await run('deploy/healthcheck.mjs', [s.port], { TEMP: path.join(TMP, 'none'), TMP: path.join(TMP, 'none'), TMPDIR: path.join(TMP, 'none') })).toMatchObject({ code: 1, said: expect.stringMatching(/^not ready: .*timeout/) }) } finally { s.close() }
    expect(Date.now() - from).toBeLessThan(5000)
  })

  test('a worker is fine while somebody holds the lease', async () => {
    const check = () => run('deploy/worker-health.mjs', [], { DATA_DIR: TMP })
    expect((await check()).code).toBe(1)
    const db = new DatabaseSync(path.join(TMP, 'ploot.db'))
    db.exec('PRAGMA journal_mode = WAL; CREATE TABLE kv(key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER)')
    expect(await check()).toEqual({ code: 1, said: 'not at work: no worker is running' })
    const lease = (until: number) => db.prepare(`INSERT INTO kv VALUES('worker.lease', ?, 0) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(JSON.stringify({ until }))
    lease(Date.now() + 15_000)
    expect(await check()).toEqual({ code: 0, said: 'a worker is at work' })
    lease(Date.now() - 40_000)
    expect(await check()).toMatchObject({ code: 1, said: expect.stringMatching(/not been heard of for 6\d seconds/) })
    db.close()
  })
})
