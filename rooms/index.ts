import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { setTimeout as sleep } from 'node:timers/promises'
import { z } from 'zod'
import { KEY_SHAPE, readKey } from './key'
import { startProgram } from './server'

// Playing together, as a program of its own: npm run rooms. What it needs, and what players see when it is down, is in
// docs/ROOMS.md. It has three settings, no database, no wallet and no AI, and it must never import src/lib/server.

const FILE = resolve('.env.rooms')
try {
  if (existsSync(FILE)) process.loadEnvFile(FILE)
  else console.log(`There is no file ${FILE}, so the settings have to come from the environment`)
} catch (e) {
  console.error(`The rooms program cannot start: it may not read ${FILE} (${(e as NodeJS.ErrnoException).code}). Does the file belong to another user?`)
  process.exit(1)
}

// Next to the site on one server the key comes in a file, which the site writes when it starts. The site may be the slower one.
const keyFile = process.env.ROOMS_KEY_FILE?.trim()
if (keyFile && !process.env.ROOMS_KEY?.trim()) {
  for (let n = 0, key: string | null; ; n++) {
    if ((key = readKey(keyFile))) { process.env.ROOMS_KEY = key; break }
    if (n % 30 === 0) console.log(`Waiting for the site to write the key into ${keyFile}`)
    await sleep(1000)
  }
}

const SITE = 'has to be the address of the site, like https://example.com', KEY = 'Type "npm run rooms:key" on the computer of the site'
const origin = z.url({ protocol: /^https?$/, error: SITE }).transform((u) => new URL(u).origin)
const settings = z.object({
  ROOMS_KEY: z.string({ error: `is missing. ${KEY}` }).trim().regex(KEY_SHAPE, `is not a key. ${KEY}`),
  ROOMS_ORIGIN: z.string({ error: SITE }).transform((v) => v.split(',').map((x) => x.trim()).filter(Boolean)).pipe(z.array(origin).min(1, SITE)),
  // With an address in front of it others than this computer can connect: 0.0.0.0:3400.
  ROOMS_PORT: z.string().trim().default('3400').transform((v) => /^(?:(.+):)?(\d{1,5})$/.exec(v)).refine((m) => m !== null && Number(m[2]) < 65_536, 'has to be a number like 3400')
    .transform((m) => ({ host: m![1]?.replace(/^\[|\]$/g, '') ?? '127.0.0.1', port: Number(m![2]) })),
}).safeParse(Object.fromEntries(Object.entries(process.env).filter(([, v]) => v?.trim())))
if (!settings.success) {
  console.error(`The rooms program cannot start:\n${settings.error.issues.map((i) => `- ${String(i.path[0])} ${i.message}`).join('\n')}`)
  process.exit(1)
}

/** A match that runs when somebody stops the program may still take so long. The longest "last one standing" without a set length is 5 and a half minutes. */
const PATIENCE = 6 * 60_000
/** Ctrl+C reaches this program twice when npm has started it: from the keyboard and from npm. That is one press. */
const TWICE = 1000
const log = (line: string) => console.log(`${new Date().toISOString().slice(0, 19).replace('T', ' ')} ${line}`)
const { ROOMS_KEY: key, ROOMS_ORIGIN: origins, ROOMS_PORT: where } = settings.data

try {
  const program = await startProgram({ key, origins, ...where, log })
  log(`Rooms are open on ${where.host}:${program.port} for ${origins.join(', ')}`)
  // What happens in a room is caught in there. Whatever else goes wrong is no reason to end every match.
  process.on('uncaughtException', (e) => program.fault('A fault outside of the rooms', e))

  // One line a minute while somebody is here. No name, no code, no address.
  let was = { ...program.count }
  setInterval(() => {
    const { people, rooms, matches } = program.lobby.size(), free = program.lobby.tries().people, n = { ...program.count }
    const kb = (a: number, b: number) => Math.round((a - b) / 60 / 1024)
    if (people || n.in > was.in) log(`${people} people${free ? ` (${free} on try pages)` : ''}, ${rooms} rooms, ${matches} matches, ${kb(n.inBytes, was.inBytes)} KB/s in, ${kb(n.outBytes, was.outBytes)} KB/s out, ${Math.round(program.load() * 100)}% busy, ${Math.round(process.memoryUsage.rss() / 2 ** 20)} MB${n.refused > was.refused ? `, ${n.refused - was.refused} refused` : ''}`)
    for (const hint of program.hints()) log(hint)
    was = n
  }, 60_000).unref()

  const hurry = new AbortController()
  let stopping: number | null = null
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => {
    const now = performance.now()
    if (stopping !== null) { if (now - stopping > TWICE && !hurry.signal.aborted) { log('Ending the matches that still run'); hurry.abort() } return }
    stopping = now
    const { matches } = program.lobby.size()
    log(matches ? `Stopping. ${matches} matches run on for up to 6 minutes. Once more to end them now, then nobody wins them` : 'Stopping')
    void program.stop(PATIENCE, hurry.signal).then((untold) => { log(untold ? `Stopped. The site has not fetched ${untold} results, and they are lost. It has to run while this program stops` : 'Stopped'); process.exit(0) })
  })
} catch (e) {
  const { code, message } = e as NodeJS.ErrnoException
  console.error(code === 'EADDRINUSE' ? `The rooms program cannot start: something else uses port ${where.port}. Is it running already? Two of them must never stand behind one address, because each knows only its own matches.` : `The rooms program cannot start: ${message}`)
  process.exit(1)
}
