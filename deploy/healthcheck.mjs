import { existsSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

// Docker runs this every few seconds and gives the web server visitors only once it says yes. The first yes needs more: the
// home page and one of its scripts, so that a build that cannot show a page never takes the place of one that can.
// Leaves with 0 or 1, and one line that "docker inspect" shows.

const site = `http://127.0.0.1:${process.argv[2] ?? 3000}`
/** In the container's own folder, so a new container starts without it. */
const seen = path.join(tmpdir(), 'ploot-was-ready')
/** For everything together. Docker ends this script after 5 s, and then nobody hears the reason. */
const limit = AbortSignal.timeout(4000)
const ask = async (at) => {
  const res = await fetch(site + at, { signal: limit, redirect: 'manual' })
  return { ok: res.status === 200, status: res.status, text: await res.text() }
}

try {
  const health = await ask('/api/health')
  // It was asked to stop and finishes its last answers, see ready.ts. That can take more than a minute, and it is not ill.
  if (health.text.includes('"closing"')) { console.log('leaving'); process.exit(0) }
  if (!health.ok) throw new Error(`/api/health says ${health.status} ${health.text.slice(0, 100)}`)
  if (!existsSync(seen)) {
    const home = await ask('/')
    if (!home.ok) throw new Error(`The home page answers with ${home.status}`)
    const script = /\/_next\/static\/[^"'\\\s]+\.js/.exec(home.text)?.[0]
    if (!script || !(await ask(script)).ok) throw new Error(`A script of the home page is missing: ${script ?? 'it has none'}`)
    writeFileSync(seen, '')
  }
  console.log('ready')
  process.exit(0)
} catch (e) {
  console.log(`not ready: ${e.message}${e.cause ? ` (${e.cause.code ?? e.cause.message})` : ''}`)
  process.exit(1)
}
