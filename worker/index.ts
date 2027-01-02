import { randomUUID } from 'node:crypto'
import { hostname } from 'node:os'
import { env } from '../src/lib/server/env'
import { all, booksHeld, get, kvGet, run, tx, type GameRow } from '../src/lib/server/db'
import { noteAtOnce } from '../src/lib/server/ai/in-line'
import { claimJob, jobById, renewLease, requeueExpired } from '../src/lib/server/ai/jobs'
import { runJob } from '../src/lib/server/ai/builder'
import { beforePicture } from '../src/lib/server/ai/before-picture'
import { coverSweep } from '../src/lib/server/ai/cover'
import { orderMissing } from '../src/lib/server/ai/cover-orders'
import { paintNext, resetPainters } from '../src/lib/server/ai/cover-queue'
import { checkBases } from '../src/lib/server/ai/health'
import { aiPaused, siteRoom } from '../src/lib/server/ai/openrouter'
import { renewVersions } from '../src/lib/server/ai/versions'
import { bringBack } from '../src/lib/server/ai/go-back'
import { tendTryouts } from '../src/lib/server/ai/tryouts'
import { growNext } from '../src/lib/server/ai/grow'
import { autofixSweep, rollbackCheck, scheduleBuilds, testRoomsNext } from '../src/lib/server/ai/scheduler'
import { errand } from '../src/lib/server/ai/places'
import { browsersNow, GaveWay, requirePlaytest, watchTesters } from '../src/lib/server/ai/stage'
import { backupRound } from '../src/lib/server/backups'
import { claimGameFees, startAllLate, syncGame } from '../src/lib/server/chain/sync'
import { compareClock } from '../src/lib/server/clock'
import { watchKeeper } from '../src/lib/server/keeper'
import { checkTapes } from '../src/lib/server/fair/check'
import { endDoubts } from '../src/lib/server/fair/doubts'
import { watchHolders } from '../src/lib/server/fair/hold'
import { testVersions } from '../src/lib/server/fair/own-test'

import { tidyTapes } from '../src/lib/server/fair/tapes'
import { tidyReports } from '../src/lib/server/chat-reports'
import { tellChat } from '../src/lib/server/here'
import { noteSeed, sweepLaunches } from '../src/lib/server/launch'
import { noteSettings } from '../src/lib/server/production'
import { sweepOrders } from '../src/lib/server/plugins'
import { rehearseNext } from '../src/lib/server/pump-watch'
import { comparePass } from '../src/lib/server/reconcile'
import { tidyMatches, watchMatches } from '../src/lib/server/matches'
import { tidySaves } from '../src/lib/server/saves'
import { dueGames, finishRounds, forgetRounds } from '../src/lib/server/rounds'
import { stopped } from '../src/lib/server/stops'
import { noticePacks, noticePurchases } from '../src/lib/server/rulebook'
import { prepareStats } from '../src/lib/server/stats'
import { payPending, workPots } from '../src/lib/server/treasury'

// The one process that does slow and scheduled work. Exactly one may run,
// because two would claim fees and build games against each other.

const SECOND = 1000
const MINUTE = 60 * SECOND
const LEASE_KEY = 'worker.lease'
const LEASE_FOR = 20 * SECOND
/** A build mostly waits for the AI model, and only its tests need a browser. So there are more of them than browsers. */
const buildsAtOnce = () => env().BUILDS_AT_ONCE ?? Math.min(12, 2 + 2 * browsersNow())
/** A picture is only waiting for somebody else's machine, so several at once cost this one nothing. */
const PAINTERS = 4

interface Lease { id: string; pid: number; host: string; until: number; startedAt: number }
const me = { id: randomUUID(), pid: process.pid, host: hostname(), startedAt: Date.now() }
const stopping = new AbortController()
const log = (line: string) => console.log(`${new Date().toISOString().slice(11, 19)} ${line}`)
// RPC errors can contain a keyed URL. Print only its host.
const oneLine = (e: unknown) => (e instanceof Error ? e.message : String(e)).split('\n')[0]!.replace(/\b(https?|wss?):\/\/([^\s/?#'"]+)[^\s'"]*/gi, '$1://$2').slice(0, 300)
const pause = (ms: number) => new Promise<void>((resolve) => {
  if (stopping.signal.aborted) return resolve()
  const done = () => { clearTimeout(t); stopping.signal.removeEventListener('abort', done); resolve() }
  const t = setTimeout(done, ms)
  stopping.signal.addEventListener('abort', done, { once: true })
})

// ---- Single instance ----------------------------------------------------------

const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM' } }

/** Takes or renews the lease. False when another worker holds it. */
function holdLease(): boolean {
  return tx(() => {
    const now = Date.now()
    const held = kvGet<Lease>(LEASE_KEY)
    // A dead process on this machine is not coming back, so do not wait for its lease to run out. A new one can have its
    // number, above all this one. No worker writes an end that is minutes away, so the clock was wrong back then.
    if (held && held.id !== me.id && held.until > now && held.until <= now + LEASE_FOR + MINUTE && !(held.host === me.host && (held.pid === me.pid || !alive(held.pid)))) return false
    run('INSERT INTO kv(key, value, updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
      LEASE_KEY, JSON.stringify({ ...me, until: now + LEASE_FOR } satisfies Lease), now)
    return true
  })
}

const dropLease = () => tx(() => { if (kvGet<Lease>(LEASE_KEY)?.id === me.id) run('DELETE FROM kv WHERE key = ?', LEASE_KEY) })

// ---- Loops --------------------------------------------------------------------

/** Runs fn, then waits. A slow round delays the next one instead of overlapping it. */
async function loop(name: string, every: number, fn: () => unknown) {
  let lastError = ''
  let repeats = 0
  while (!stopping.signal.aborted) {
    try {
      await fn()
      lastError = ''
      repeats = 0
    } catch (e) {
      // It made room for the first version of a new coin and is done later. That is as it should be.
      if (e instanceof GaveWay) { await pause(every); continue }
      const line = oneLine(e)
      // The same failure every few seconds would bury everything else.
      if (line !== lastError || ++repeats % 60 === 0) log(`[${name}] ${line}`)
      lastError = line
    }
    await pause(every)
  }
}

/** Coins from before this site used pump.fun only have their page. */
const live = () => all<GameRow>(`SELECT * FROM games WHERE status = 'live' AND config IS NULL ORDER BY launched_at DESC`)

/** Does something for every live game, a few at a time. A failure is logged and skips only that game. */
async function forLive(name: string, width: number, fn: (g: GameRow) => Promise<string | void>, queue = live()) {
  await Promise.all(Array.from({ length: width }, async () => {
    for (let g = queue.shift(); g && !stopping.signal.aborted; g = queue.shift()) {
      try {
        const done = await fn(g)
        if (done) log(`[${name}] ${g.slug}: ${done}`)
      } catch (e) {
        log(`[${name}] ${g.slug}: ${oneLine(e)}`)
      }
    }
  }))
}

/** Games whose rounds could not be finished, and when to try again. Solana being away must not fill the log every few seconds. */
const troubled = new Map<string, number>()
async function rounds() {
  await forLive('rounds', 8, async (g) => {
    try {
      await finishRounds(g.id)
      troubled.delete(g.id)
    } catch (e) {
      troubled.set(g.id, Date.now() + 30 * SECOND)
      throw e
    }
  }, dueGames().filter((g) => (troubled.get(g.id) ?? 0) <= Date.now()))
}

const running = new Map<string, Promise<void>>(), firsts = new Set<string>()

function startBuilds() {
  requeueExpired()
  const most = buildsAtOnce(), others = most - (most > 2 ? Math.floor(most / 3) : 0)
  noteAtOnce({ all: most, others })
  while (running.size < most && !stopping.signal.aborted) {
    if (stopped('building') || booksHeld()) return
    if (env().AI_MODE === 'openrouter' && aiPaused()) return
    // A new coin finds a free place, also when many older games are being built.
    const job = claimJob(undefined, running.size - firsts.size >= others)
    if (!job) return
    const first = job.milestone === 'playable'
    if (first) firsts.add(job.id)
    const slug = get<{ slug: string }>('SELECT slug FROM games WHERE id = ?', job.game_id)?.slug
    log(`[build] ${slug}: started ${job.milestone ?? job.kind}`)
    const lost = new AbortController()
    // One that is live already is only tidying up.
    const heartbeat = setInterval(() => {
      // A database that is busy or a full disk is no reason to stop everything. The lease lasts for three more tries.
      try { if (!renewLease(job.id) && jobById(job.id)?.status !== 'passed') lost.abort() } catch (e) { log(`[build] ${slug}: ${oneLine(e)}`) }
    }, 20 * SECOND)
    const work = errand(first ? 'first' : 'build', () => runJob(job.id, AbortSignal.any([stopping.signal, lost.signal])))
      .catch((e: unknown) => log(`[build] ${slug}: ${oneLine(e)}`))
      .finally(() => {
        clearInterval(heartbeat)
        running.delete(job.id)
        firsts.delete(job.id)
        const end = get<{ status: string; spent_usd: number }>('SELECT status, spent_usd FROM jobs WHERE id = ?', job.id)
        log(`[build] ${slug}: ${end?.status} ${job.milestone ?? job.kind}, spent $${((end?.spent_usd ?? 0) / 1e6).toFixed(2)}`)
      })
    running.set(job.id, work)
  }
}

/** Paints until there is nothing left to paint, one picture after the other. */
async function painter() {
  while (!stopping.signal.aborted && await paintNext(stopping.signal));
}

// ---- Start and stop -------------------------------------------------------------

async function main() {
  const e = env()
  let told = false
  while (!holdLease()) {
    if (stopping.signal.aborted) return
    if (!told) log(`Another worker is running (process ${kvGet<Lease>(LEASE_KEY)?.pid}). Waiting for it to stop.`)
    told = true
    await pause(5 * SECOND)
  }
  const { left } = siteRoom()
  log(`Worker started. Chain: ${e.CHAIN_MODE}, AI: ${e.AI_MODE}.${left < Infinity ? ` Play coins may still spend $${Math.max(0, left).toFixed(2)} on real AI.` : ''}`)
  // Holding the lease means nobody else is running anything, so every "running" job is an orphan.
  requeueExpired(true)
  resetPainters()
  noteSeed()
  // For /api/production, because the site cannot see the settings of this process.
  noteSettings()

  const heartbeat = setInterval(() => {
    try {
      if (holdLease()) return
      log('Another worker took over. Stopping.')
      stop()
    } catch (err) { log(`[lease] ${oneLine(err)}`) }
  }, 5 * SECOND)

  await Promise.all([
    // Rounds start and end by the clock of this computer, and until this has looked at it none does.
    loop('clock', MINUTE, async () => { const said = await compareClock(); if (said) log(`[clock] ${said}`) }),
    loop('sync', 15 * SECOND, () => forLive('sync', 4, (g) => syncGame(g.id))),
    loop('fees', 60 * SECOND, () => forLive('fees', 2, async (g) => ((await claimGameFees(g.id)) ? 'claimed trading fees' : undefined))),
    loop('schedule', 5 * SECOND, scheduleBuilds),
    // Games whose plan is done: the AI decides what their world gets next. Usually none is ready, and then it only reads.
    loop('grow', 2 * MINUTE, async () => { const done = await growNext(stopping.signal); if (done) log(`[grow] ${done}`) }),
    // It only reads the line, and somebody who has just launched is looking at it.
    loop('build', SECOND / 2, startBuilds),
    // Versions that wait for their creator, and older ones that come back. Usually nothing waits, and then it is one short query.
    loop('looks', 5 * SECOND, async () => { const done = await errand('now', () => tendTryouts(stopping.signal)); if (done) log(`[looks] ${done}`) }),
    loop('back', 5 * SECOND, async () => { const done = await errand('now', () => bringBack(stopping.signal)); if (done) log(`[back] ${done}`) }),
    loop('autofix', MINUTE, () => errand('calm', () => autofixSweep(stopping.signal), true)),
    loop('together', 20 * SECOND, () => errand('check', () => testRoomsNext(stopping.signal), true)),
    // The admin page says so within a minute when no browser opens here, and stops saying it when one does again.
    loop('browser', 5 * MINUTE, requirePlaytest),
    // Programs that lend their browsers. Without TESTERS there are none.
    loop('testers', 10 * SECOND, watchTesters),
    loop('rollback', MINUTE, () => errand('now', () => rollbackCheck(stopping.signal))),
    // Every game gets a picture of its own title view. With real AI that is what its cover is painted from.
    loop('views', 3 * SECOND, () => errand('calm', () => coverSweep(stopping.signal), true)),
    // What a game looked like before its first build, for the page "Building now".
    loop('pictures', 3 * SECOND, async () => { const done = await errand('calm', () => beforePicture(stopping.signal), true); if (done) log(`[pictures] ${done}`) }),
    ...Array.from({ length: PAINTERS }, () => loop('covers', 2 * SECOND, painter)),
    // Coins that had to wait for their starter money, and pictures that nobody has ordered.
    loop('orders', MINUTE, () => { startAllLate(); orderMissing() }),
    // A round can last ten minutes, and its winners are waiting. One short query says which games have something to do.
    loop('rounds', 2 * SECOND, rounds),
    // Matches with others. A page says when one is over, and this is for when all of them are closed.
    loop('matches', 10 * SECOND, watchMatches),
    // On its own, so that nobody waits for the rounds of other games.
    loop('payments', SECOND, payPending),
    // Plays runs again that a payment depends on, in one browser of its own. Payments that need none of it do not wait for it.
    loop('tapes', SECOND, async () => { const done = await checkTapes(stopping.signal); if (done) log(`[tapes] ${done}`) }),
    loop('doubts', MINUTE, () => { const n = endDoubts(); if (n) log(`[doubts] ${n === 1 ? 'one run' : `${n} runs`} closed, nobody decided in time`) }),
    loop('old tapes', 10 * MINUTE, () => tidyTapes()),
    // Versions from before had the test player in the file for players. The site does the same when somebody opens one first.
    loop('renewed', 24 * 60 * MINUTE, async () => { const done = await renewVersions(stopping.signal); if (done) log(`[renewed] ${done}`) }),
    loop('versions', 20 * SECOND, async () => { const done = await errand('check', () => testVersions(stopping.signal), true); if (done) log(`[versions] ${done}`) }),
    loop('holders', 5 * MINUTE, () => watchHolders(stopping.signal)),
    // Before the rounds, because after a restore nothing is paid until this has gone over every game.
    loop('books', MINUTE, async () => { const done = await comparePass(stopping.signal); if (done) log(`[books] ${done}`) }),
    loop('pots', 5 * MINUTE, () => forLive('pots', 1, (g) => workPots(g.id))),
    loop('old rounds', 60 * MINUTE, () => forgetRounds()),
    loop('old matches', 30 * MINUTE, () => tidyMatches()),
    loop('old saves', 10 * MINUTE, () => tidySaves()),
    loop('old reports', 60 * MINUTE, () => { tidyReports() }),
    // The rooms program hears whether the owner has stopped the chat, also when nobody opens a page and when the stop came from the command.
    loop('the chat switch', 10 * SECOND, () => tellChat()),
    loop('launches', MINUTE, () => sweepLaunches()),
    loop('keeper', 5 * MINUTE, watchKeeper),
    // Whether pump.fun still takes what this site sends. Most rounds find nothing due.
    loop('pump.fun', 30 * SECOND, async () => { const said = await rehearseNext(); if (said) log(`[pump.fun] ${said}`) }),
    // Every finished game is opened once per version of its files, so that no coin starts from one that does not run. Until then nobody can start from it.
    loop('bases', 20 * SECOND, async () => { const done = await errand('now', () => checkBases(stopping.signal)); if (done) log(`[bases] ${done}`) }),
    loop('backups', MINUTE, async () => { const done = await backupRound(); if (done) log(`[backups] ${done}`) }),
    // The numbers of the stats page, for everybody at once.
    loop('stats', MINUTE, prepareStats),
    // Also while plugins are switched off, because paid packs still have to be opened.
    loop('packs', 15 * SECOND, async () => { await noticePurchases(); await sweepOrders(stopping.signal); await noticePacks() }),
  ])
  // Builds notice the signal, put their job back in the queue and close their browser.
  await Promise.all(running.values())
  clearInterval(heartbeat)
  dropLease()
  log('Worker stopped.')
}

function stop() {
  if (stopping.signal.aborted) return
  stopping.abort()
  // A hung RPC call must not keep the process alive for good.
  setTimeout(() => { log('Stopped before everything finished.'); process.exit(1) }, 25 * SECOND).unref()
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
// A browser or socket closing late must not take down every other game's work.
process.on('unhandledRejection', (e) => log(`[worker] ${oneLine(e)}`))

main().then(() => process.exit(0), (e: unknown) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
