import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { setPriority, tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

// Testing games, as a program of its own: npm run tester. It can run several times, and on another server than the site.
// The worker finds it through TESTERS, see "A rush" in docs/SERVER.md. It needs one setting, the key, and nothing else:
// it must never get the data folder, a wallet or a key of the site.

const { TESTER_PORT, TESTER_PLACES } = process.env
const log = (line: string) => console.log(`${new Date().toISOString().slice(0, 19).replace('T', ' ')} ${line}`)
const fail = (why: string): never => { console.error(`The test program cannot start: ${why}`); process.exit(1) }

// The code it shares with the site keeps notes in a folder. Here that folder is gone when the program stops.
const root = path.join(tmpdir(), 'ploot-tester')
mkdirSync(root, { recursive: true })
const dir = mkdtempSync(path.join(root, 'run-'))
process.env.DATA_DIR = path.join(dir, 'notes')
process.on('exit', () => rmSync(dir, { recursive: true, force: true }))

const where = /^(?:(.+):)?(\d{1,5})$/.exec(TESTER_PORT?.trim() || '3500'), places = Number(TESTER_PLACES?.trim() || 1)
if (!where) fail('TESTER_PORT has to be a number like 3500, or an address and a number like 0.0.0.0:3500')
if (!Number.isInteger(places) || places < 1 || places > 16) fail('TESTER_PLACES has to be a number from 1 to 16')
// Whoever plays or reads on the same machine comes first. The browsers are started from here, so they inherit this.
try { setPriority(10) } catch { /* Then it is as important as everything else. */ }

const { testersKey } = await import('../src/lib/server/ai/testers')
let key = testersKey()
// On one server the worker writes the key into a file when it starts, and this program may be the faster one.
for (let n = 0; !key; n++) {
  if (!process.env.TESTERS_KEY_FILE) fail('TESTERS_KEY is missing. It is 32 letters and digits or more, the same here and at the worker')
  if (n % 30 === 0) log(`Waiting for the worker to write the key into ${process.env.TESTERS_KEY_FILE}`)
  await sleep(1000)
  key = testersKey()
}

const { startTester } = await import('./server')
const program = await startTester({ key: key!, places, host: where![1]?.replace(/^\[|\]$/g, '') ?? '127.0.0.1', port: Number(where![2]), dir, log }).catch((e: NodeJS.ErrnoException) => fail(e.code === 'EADDRINUSE' ? `something else uses port ${where![2]}` : e.message))
log(`Games can be tested on port ${program.port}, ${places === 1 ? 'one' : places} at a time`)
process.on('unhandledRejection', (e) => log(`A fault. ${(e as Error)?.message?.split('\n')[0] ?? String(e)}`))

let was = 0
setInterval(() => { const { open, done } = program.count(); if (done !== was || open) log(`${open} open, ${done} done, ${Math.round(process.memoryUsage.rss() / 2 ** 20)} MB`); was = done }, 5 * 60_000).unref()

let stopping = false
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => {
  if (stopping) return
  stopping = true
  // The worker does a test again that is cut off here, so there is no need to wait long.
  void program.stop(20_000).then(() => { log('Stopped'); process.exit(0) })
})
