import { spawn, type ChildProcess } from 'node:child_process'
import path from 'node:path'
import { loadFiles } from './files'
import { createFront, type Place } from './front'

// The website of ploot on a server: this front, and behind it the programs that Next runs. How it holds a rush, and which knob does
// what, is in docs/SERVER.md, "A rush".
//
//   the main program   does everything that changes something: plays, launches, trades, prizes. There is always exactly one, because
//                      it does one thing after the other for the same coin or wallet, and two would not know of each other.
//   readers            only answer people who look. WEB_READERS says how many there are.
//
// On your own computer nobody needs this: "npm run dev" and "npm start" run Next alone, and everything works the same.

const PORT = Number(process.env.PORT ?? 3000), HOST = process.env.WEB_HOST ?? '0.0.0.0'
const READERS = Math.max(0, Math.min(6, Math.floor(Number(process.env.WEB_READERS ?? 1)) || 0)), BEHIND = Number(process.env.WEB_BEHIND_PORT ?? PORT + 1)
const root = process.cwd(), dist = path.resolve(root, process.env.NEXT_DIST_DIR || '.next')
/** A program that answers nobody for so long is stuck. A busy one is slow, and that is no reason to stop it. The first start may also have to change a large file of data on a slow disk. */
const STUCK = Number(process.env.WEB_STUCK_MS ?? 60_000), STARTS = 5 * STUCK

interface Running extends Place { child: ChildProcess | null; heard: number; why: string | null; born: number; /** Since when it owes us an answer. */ asked: number | null; took: number; wasUp: boolean }
const programs: Running[] = Array.from({ length: 1 + READERS }, (_, i) => ({
  name: i ? `reader ${i}` : 'main', main: i === 0, port: BEHIND + i, up: false, busy: { write: 0, heavy: 0, read: 0, chain: 0 }, child: null, heard: 0, why: 'starting', born: 0, asked: null, took: 0, wasUp: false,
  get lag() { return Math.max(this.took, this.asked === null ? 0 : Date.now() - this.asked) },
}))
let leaving = false

function start(p: Running) {
  p.born = p.heard = Date.now()
  p.wasUp = false
  // Next closes a quiet connection after 5 s, and the front may be writing into it right then.
  p.child = spawn(process.execPath, [path.join(root, 'node_modules/next/dist/bin/next'), 'start', '-H', '127.0.0.1', '-p', String(p.port), '--keepAliveTimeout', '95000'], { stdio: 'inherit', env: { ...process.env, WEB_BEHIND: p.main ? 'main' : 'reader' } })
  p.child.on('exit', (code, signal) => {
    p.up = false; p.child = null; p.why = 'starting'
    if (leaving) return
    // The first start decides: a build that cannot run must never take the place of one that can.
    if (p.main && !everUp) { console.error(`[web] The site does not start (${signal ?? code}).`); process.exit(1) }
    const soon = Date.now() - p.born > 60_000 ? 500 : 5000
    console.error(`[web] The ${p.name} program ended (${signal ?? code}). It starts again.`)
    setTimeout(() => start(p), soon)
  })
}
let everUp = false

async function look(p: Running) {
  if (!p.child) return
  p.asked = Date.now()
  try {
    const res = await fetch(`http://127.0.0.1:${p.port}/api/health`, { signal: AbortSignal.timeout(STUCK / 3) }), said = await res.json() as { ready: boolean; why?: string }
    p.heard = Date.now()
    p.why = said.ready ? null : said.why ?? 'data'
    // A program that cannot open its data answers no page either, so nobody is sent to it.
    if (said.ready !== p.up) { p.up = said.ready; if (p.up) { p.wasUp = true; everUp ||= p.main; front?.line.next() } }
  } catch { if (Date.now() - p.heard > (p.wasUp ? STUCK : STARTS) && !leaving) { console.error(`[web] The ${p.name} program does not answer any more.`); p.heard = Date.now(); p.child?.kill('SIGKILL') } }
  p.took = Date.now() - p.asked
  p.asked = null
}

let front: ReturnType<typeof createFront> | null = null
const files = await loadFiles(root, dist)
const password = process.env.SITE_PASSWORD?.trim()
if (password) console.log(`[web] The site is locked with SITE_PASSWORD.${password.length < 8 ? ' It is very short, eight letters or more are better.' : ''}`)
front = createFront({ files, backs: programs, lock: { password, secret: process.env.SESSION_SECRET, secure: process.env.SITE_URL?.startsWith('https://') }, notReady: () => (programs[0]!.up ? null : programs[0]!.why ?? 'starting') })
for (const p of programs) {
  start(p)
  const again = async () => { await look(p); if (!leaving) setTimeout(() => void again(), p.up ? 2000 : 200) }
  void again()
}
// A thousand people can knock in the same second. Without this only 511 may wait at the door, and the next one hears that nobody is there.
front.server.listen({ port: PORT, host: HOST, backlog: 4096 }, () => console.log(`[web] Open on ${HOST}:${PORT}, with ${files.count} files and ${READERS} ${READERS === 1 ? 'reader' : 'readers'}.`))

async function leave(signal: 'SIGTERM' | 'SIGINT') {
  if (leaving) return
  leaving = true
  console.log('[web] Asked to stop. Finishing what is open.')
  if (signal === 'SIGTERM') await front!.leave()
  // Nobody asks them any more, so they are gone in a moment.
  await Promise.all(programs.map((p) => p.child && new Promise((ok) => { p.child!.on('exit', ok); p.child!.kill(signal) })))
  process.exit(0)
}
for (const s of ['SIGTERM', 'SIGINT'] as const) process.on(s, () => void leave(s))
// docs/SERVER.md gives us 120 s to stop. After that nobody hears what was not finished.
process.on('SIGTERM', () => setTimeout(() => { console.log('[web] Stopped before every request was answered.'); process.exit(143) }, 112_000).unref())
