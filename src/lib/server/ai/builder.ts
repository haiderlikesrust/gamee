import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { USD, type Builder, type JobKind, type TemplateId } from '../../types'
import { addEvent, all, get, kvGet, kvSet, run, type GameRow, type JobRow } from '../db'
import { env, roomsAt } from '../env'
import { note } from '../diary'
import { cardOf } from '../direct'
import { recordSpend } from '../ledger'
import { settingsOf } from '../lookup'
import { changesOf, goesAtOnce, NOTHING, nothingTold, notYet } from './at-once'
import { atWorkKey, noteStep } from './at-work'
import { checkBrief, freshCheck, strayIn, type Checked } from './brief-part'
import { carryOver } from './carry'
import { demoBuild } from './demo-builder'
import { moveSeen, moveToSee, planFirst } from './design'
import { goodDir, keptFrom, noteDiffers, oneMoreRound, putGoodBack, roundMost } from './differs'
import { against, foundKey, guardPart, SOAK, worldOf, type Guard } from './grow-guard'
import { grownOf } from './grown'
import { baseKey, buildOf, carried, claimJob, failJob, jobBugs, jobById, milestoneName, MOVED, openRepair, postpone, releaseBugs, seenByBot, sentBack, takenDown, UNTESTED, type Untested } from './jobs'
import { AiPausedError, BudgetError, chat, priceOf, requireCredit, StoppedError, type ChargeSource, type ContentPart, type Message, type PriceTier, type ToolCall } from './openrouter'
import { chargeNote, makeTexture } from './pictures'
import { describeReport, describeRooms, isFull, playtest, slowHere, type PlaytestReport } from './playtest'
import { askTests, lostTests, openTests, ordersOf, overLocks, putBack, saidOf, testLines, type Orders } from './order-part'
import { fixedProblem, heldFile, noteOwnPart, PARTS_FILE, partTool, partTools } from './parts'
import { buildingLine, clockOf, keepFiles, LATE, newFiles, notByPlayers, ownName, partLive, partOf, saidPart, timeLeft } from './missing-part'
import { playsNow, sameAsLive, withPicture } from './plays-now'
import { mapStack, readManifest } from './policy'
import { MAX_IDLE, READ_ROOM, systemPrompt, taskPrompt } from './prompts'
import { testTogether } from './roomtest'
import { LONGER_SECONDS, readSecond, SECOND_ID, secondMissing, secondOf, secondReason, secondRoom, secondSeen, secondTools } from './second'
import { signsGone } from './signs-part'
import { byHandIn, describeSame, NOT_SAME } from './same'
import { PlaytestUnavailable, requirePlaytest, sleep, TooSlowHere } from './stage'
import { speedOf } from './speeds'
import { checkManifest, fileTool, publicText, texturePath, ToolError, TOOLS, type Workspace } from './tools'
import { onClock, timed } from './times'
import { costOf, gateOf, keep, noteSame, wentLive } from './tryouts'
import { AGAIN, build, copySource, hashSource, jobDir, publish, removeDir, snapshot, tryDir, versionDir, versionFile, type Tested } from './versions'

export const MAX_TURNS = 60
const MAX_TEXTURES = 6
const MAX_OUTPUT = 32_000
/** Small jobs make edits. A longer reply is a rewrite they cannot pay for. */
const SMALL_OUTPUT = 8_000

export interface BugInfo { id: string; source: string; message: string; detail: string | null; count: number; version_n: number }
export interface TestOutcome { ok: boolean; text: string; tested?: Tested }
export interface BuildResult {
  notes: string
  tested: Tested
  fixedBugs: string[]
  /** What became of the lines of the brief that were due. */
  brief?: Checked[]
}
export interface BuildContext {
  job: JobRow
  game: GameRow
  ws: Workspace
  bugs: BugInfo[]
  /** The version this work started from. */
  from: number
  /** An earlier version of this same milestone that had to be taken down. */
  redo: number | null
  /** Locks, tests and remarks of the creator. */
  orders: Orders
  /** Only for a part of the world that the AI thought of by itself: what it is compared with. */
  guard?: Guard
  /** This job builds a missing part that the creator has asked for, see missing-part.ts. guard says what it is compared with. */
  part?: true
  /** Plays a build that has passed for longer, with other chances. Null: it holds. */
  soak(): Promise<string | null>
  /** For a missing part: everything that soak and testRooms find out, at the same time, and whether players can make it happen. Null: it holds. */
  proof(t: Tested): Promise<string | null>
  resumed: boolean
  /** Files with work of an earlier job that were changed in the version below as well, so that they are not in the folder. */
  left?: string[]
  signal: AbortSignal
  /** Adds a line to the public build feed. */
  say(level: 'info' | 'good' | 'warn', message: string): void
  wait(ms: number): Promise<void>
  /** Scan, bundle and playtest the files as they are now. full: with everything that has to be known before players get them, which is so unless it says no. after: the quick test they have passed, so that only the rest is done. */
  test(o?: { full?: boolean; after?: Tested }): Promise<TestOutcome>
  /** Our test of playing together with the files as they are now, for a report that has passed. It takes a minute or two. */
  testRooms(t: Tested): Promise<void>
  /** For a mix, when the test player has not seen the second game in a report that has passed: it plays once more and longer. */
  testSecond(t: Tested): Promise<void>
}

/** The job ended without a publishable build. publicReason is safe to show on the site. */
class BuildFailed extends Error {
  constructor(message: string, readonly publicReason: string) { super(message) }
}
/** Another version is live than the one this work began with, or a version waits for its repair first. */
class Moved extends BuildFailed {
  constructor() { super(MOVED, 'The live version changed while it was being built.') }
}

let pace = 1
/** Tests only: skips the pauses of the demo builder. */
export function useFastPace() {
  if (!process.env.VITEST) throw new Error('useFastPace is only for tests')
  pace = 0.001
}

// ---- Running a job --------------------------------------------------------------

/** Runs one job to its end: a new live version, a recorded failure, or back in the queue. Does not throw. */
export async function runJob(jobId: string, stop: AbortSignal = new AbortController().signal): Promise<void> {
  const found = jobById(jobId)
  const job = found?.status === 'queued' ? claimJob(jobId) : found
  if (!job || job.status !== 'running') return
  return onClock(job.id, job.game_id, () => runClaimed(job, stop))
}

async function runClaimed(job: JobRow, stop: AbortSignal): Promise<void> {
  const work = jobDir(job.game_id, job.id)
  const out = `${work}-out`
  noteStep(job.id, 'read')
  let keepWork = false
  // People wait for a missing part. When its minutes are over it ends, wherever it is, and everything else goes on.
  const missing = job.kind === 'request' ? partOf(job.game_id, job.card) : null, late = new AbortController(), signal = missing ? AbortSignal.any([stop, late.signal]) : stop
  const bell = missing ? setTimeout(() => late.abort(), Math.max(0, timeLeft(job.game_id, missing))) : undefined
  try {
    const game = get<GameRow>('SELECT * FROM games WHERE id = ?', job.game_id)
    if (!game) throw new BuildFailed('The game does not exist', 'The game was not found.')
    if (!game.version_n) throw new PlaytestUnavailable('The first version is not published yet.')
    await requirePlaytest()
    if (env().AI_MODE === 'openrouter') await requireCredit()

    // Work on a copy of what players have. Continue a copy only if it started from the same version.
    const base = game.version_n
    const repair = openRepair(game)
    if (repair && repair !== job.milestone) throw new Moved()
    const redo = job.kind === 'milestone' && job.milestone ? takenDown(game.id, job.milestone)[0] ?? null : null
    // Its creator has played what this card came to and wants something different.
    const back = job.kind === 'autofix' ? null : sentBack(game.id, cardOf(job))
    // Work that crashed was still paid for, so repair it. Unless players have something newer by now.
    const from = redo !== null && redo > base ? redo : base
    const began = existsSync(path.join(work, 'main.js')) ? kvGet<number>(baseKey(job.id)) : undefined
    if (began !== undefined && began !== base && job.kind === 'milestone' && job.spent_usd > 0) throw new Moved()
    let resumed = began === base
    let left: string[] = []
    if (!resumed) {
      copySource(path.join(versionDir(game.id, from), 'src'), work)
      // The second try at a missing part goes on with the files of the first, and whatever was sent back before that is in them.
      const first = missing?.files, on = first && first !== job.id ? kvGet<number>(baseKey(first)) : undefined, tried = on !== undefined && existsSync(jobDir(game.id, first!)) ? first : undefined
      // Paid for by a job that had to stop when its version was taken down.
      const before = from === base && job.kind === 'milestone' ? carried(game.id, job.milestone!) : null
      if (before) {
        left = carryOver(jobDir(game.id, before.job), path.join(versionDir(game.id, before.base), 'src'), work)
        resumed = true
      } else if (back && !tried && from === base && existsSync(tryDir(game.id, back.id))) {
        left = carryOver(path.join(tryDir(game.id, back.id), 'src'), path.join(versionDir(game.id, back.base_n), 'src'), work)
        resumed = true
      }
      if (tried) left = carryOver(jobDir(game.id, tried), path.join(versionDir(game.id, on!), 'src'), work)
      if (first && first !== job.id) forget(game.id, first)
      kvSet(baseKey(job.id), base)
      if (before) forget(game.id, before.job)
    }
    const start = readManifest(path.join(versionDir(game.id, from), 'src'))
    if ('error' in start) throw new BuildFailed(start.error, 'The current version could not be read.')
    const orders = ordersOf(game, from, buildOf(game), back?.remarks ?? null)
    if (resumed && job.kind !== 'autofix') putBack(orders, path.join(versionDir(game.id, from), 'src'), work)

    const bugs = jobBugs(job).flatMap((id) => all<BugInfo>('SELECT id, source, message, detail, count, version_n FROM bugs WHERE id = ? AND game_id = ?', id, game.id))
    if (bugs.length) run(`UPDATE bugs SET status = 'fixing' WHERE game_id = ? AND status = 'open' AND id IN (${bugs.map(() => '?').join(',')})`, game.id, ...bugs.map((b) => b.id))

    // How fast the version it began from runs on the same machine. Without a graphics card nothing else tells whether a build is slow.
    /** Played before the model was asked anything, see below. */
    let known: { hash: string; outcome: TestOutcome } | undefined
    const old = async (at: string | undefined, sure: boolean) => {
      const dir = versionDir(game.id, from), code = createHash('sha256').update(readFileSync(path.join(dir, 'main.js'))).digest('base64url')
      const speed = await speedOf(`${start.manifest.look} ${code} ${at ?? ''}`, job.id, sure, () => playtest(game.id, dir, { signal, at, seconds: 10 }).then((r) => r.report))
      if (signal.aborted) throw new StoppedError('Stopped')
      return speed
    }
    /** Whether this machine can say something about the version it began from, and quickly. Then it could about the build too. */
    const judged = async (at?: string) => {
      const late = new AbortController()
      let t: NodeJS.Timeout | undefined
      const begun = () => { clearTimeout(t); t = setTimeout(() => late.abort(), SURE_MS) }
      try { await playtest(game.id, versionDir(game.id, from), { signal: AbortSignal.any([signal, late.signal]), at, seconds: 10, begun }); return true } catch (e) { if (signal.aborted) throw e; return false } finally { clearTimeout(t) }
    }
    const playing = patience(signal, (text) => addEvent(game.id, 'info', 'progress', text, job.id), judged)
    /** What nobody may change comes first, in a repair too. Then what the creator has locked, and a repair may go over that. */
    const source = path.join(versionDir(game.id, from), 'src')
    const guard: Workspace['guard'] = (now) => (now.file ? heldFile(source, now.file) : null)
      ?? (job.kind !== 'autofix' && orders.locks.length ? overLocks(orders, { ...(now.manifest && { manifest: now.manifest }), ...(now.file && { files: { ...orders.before.files, [now.file]: '' } }) }) : null)
    /** Hash of the files that were played for longer and held. */
    let soaked: string | undefined
    /** For a missing part: the version players have, played while the AI already writes. */
    let live: Promise<void> | undefined, testing = false
    const tell = (text: string) => addEvent(game.id, 'info', 'progress', text, job.id)
    const context: BuildContext = {
      job, game, bugs, from, redo, orders, resumed, left, signal,
      ws: { root: work, original: start.manifest, lockScoring: job.kind === 'autofix', guard, editOnly: job.milestone === 'playable', ...(job.milestone === 'playable' && { readRoom: READ_ROOM }) },
      say: (level, message) => addEvent(game.id, level, 'progress', message, job.id),
      wait: (ms) => new Promise((resolve, reject) => {
        if (signal.aborted) return reject(new StoppedError('Stopped'))
        const stop = () => { clearTimeout(t); reject(new StoppedError('Stopped')) }
        const t = setTimeout(() => { signal.removeEventListener('abort', stop); resolve() }, ms * pace)
        signal.addEventListener('abort', stop, { once: true })
      }),
      async test({ full = true, after } = {}) {
        const built = await timed('bundle', () => build(work, out, game.id))
        if ('problems' in built) return { ok: false, text: `FAILED before playing. Fix this first:\n${built.problems}` }
        const hash = hashSource(work)
        if (known?.hash === hash) {
          const { outcome } = known
          known = undefined
          if (!full || !outcome.tested?.report.ok) return outcome
          after = outcome.tested
        }
        const passed = after?.hash === hash ? after : undefined
        noteStep(job.id, 'test')
        if (missing && !testing) { testing = true; tell(`Testing ${saidPart(missing)}.`) }
        const result = await playing((begun) => playtest(game.id, out, { signal, begun, twice: full, quick: !full, after: passed, seek: context.guard?.key ?? moveToSee(game) }))
        if (!result) { noteStep(job.id, 'write', false); return { ok: false, text: TOO_HEAVY } }
        await live
        const { report } = result, { guard } = context
        // How heavy a game is can only be compared on one machine.
        if (guard && report.ok && result.where !== guard.where) {
          const there = await playtest(game.id, versionDir(game.id, from), { signal, at: result.where }).catch((e: unknown) => { if (signal.aborted) throw e; return null })
          if (there?.report.ok) Object.assign(guard, { was: { ...there.report, again: guard.was.again }, where: result.where })
        }
        if (!passed && slowHere(report)) {
          const slower = async (sure: boolean) => {
            const first = await old(result.where, sure), was = first?.fps?.average ?? null, now = report.fps!.average
            // Another program may have been busy during one of the two. The work for one picture tells whose fault it is, and also
            // speaks where both are as slow as the engine can say.
            const times = first?.cost && report.cost ? report.cost / first.cost : null
            return was !== null && now < was / 2 && (times === null || times > 1.7) ? `The game runs at ${now.toFixed(1)} frames per second here, and the version it began from at ${was.toFixed(1)}. Make it lighter.`
              : times !== null && times > HEAVIER ? `One picture takes ${Math.round(times)} times as much work as in the version it began from. Make it lighter.` : null
          }
          const why = (await slower(false)) && (await slower(true))
          if (why) Object.assign(report, { ok: false, reasons: [...report.reasons, why] })
        }
        noteStep(job.id, 'write', result.report.ok)
        return { ok: result.report.ok, text: mapStack(describeReport(result.report), out), tested: { hash, ...result } }
      },
      async soak() {
        const hash = hashSource(work)
        if (soaked === hash) return null
        const built = await build(work, out, game.id)
        if ('problems' in built) return built.problems
        for (let i = 0; i < SOAK.times; i++) {
          const r = await playing((begun) => playtest(game.id, out, { signal, begun, seconds: SOAK.seconds }))
          if (!r) return TOO_HEAVY
          if (!r.report.ok) return `Played for ${SOAK.seconds} seconds, and that found something:\n${mapStack(describeReport(r.report), out)}`
        }
        soaked = hash
        return null
      },
      async proof(t) {
        const hash = hashSource(work)
        if (soaked === hash && t.report.rooms !== undefined) return null
        const built = await build(work, out, game.id)
        if ('problems' in built) return built.problems
        const no = notByPlayers(context, out)
        if (no) return no
        // One build for all of them. Nobody writes into its folder until the last one is done.
        const [rooms, ...long] = await Promise.allSettled([
          t.report.rooms === undefined ? timed('rooms', () => testTogether(game.id, out, signal)) : t.report.rooms,
          ...Array.from({ length: SOAK.times }, () => playing((begun) => playtest(game.id, out, { signal, begun, seconds: SOAK.seconds }))),
        ] as const)
        for (const r of [rooms!, ...long]) if (r.status === 'rejected') throw r.reason
        t.report.rooms = (rooms as PromiseFulfilledResult<typeof t.report.rooms>).value
        for (const r of long as PromiseFulfilledResult<Awaited<ReturnType<typeof playtest>> | null>[]) {
          if (!r.value) return TOO_HEAVY
          if (!r.value.report.ok) return `Played for ${SOAK.seconds} seconds, and that found something:\n${mapStack(describeReport(r.value.report), out)}`
        }
        soaked = hash
        return null
      },
      async testRooms(t) {
        // The last build in `out` can be of other files.
        if (t.report.rooms === undefined && !('problems' in await build(work, out, game.id))) t.report.rooms = await timed('rooms', () => testTogether(game.id, out, signal))
      },
      async testSecond(t) {
        if (!secondOf(game) || t.report.second?.length || 'problems' in await build(work, out, game.id)) return
        const r = await timed('second', () => playing((begun) => playtest(game.id, out, { signal, begun, seconds: LONGER_SECONDS })))
        if (!r) return
        t.report.second = r.report.second
        t.report.moments = [...new Set([...t.report.moments, ...r.report.moments])]
      },
    }

    // The last try ended because this machine was too slow to test. As long as it is, the model costs money for nothing.
    if (kvGet(untestedKey(job.id))) {
      if (resumed) known = { outcome: await context.test({ full: false }), hash: hashSource(work) }
      run('DELETE FROM kv WHERE key = ?', untestedKey(job.id))
    }
    const part = job.kind === 'request' ? grownOf(game.id, job.card) : null
    if (!resumed || back) addEvent(game.id, 'info', 'build_started', missing ? buildingLine(missing) : part && !back ? `Started building a new part of the world: ${part.title}.` : startLine(job, bugs.length, redo, back !== null), job.id)
    if (part) {
      // Nothing is added to a game that does not hold by itself, and nothing else tells how heavy it was.
      const live = () => playing((begun) => playtest(game.id, versionDir(game.id, from), { signal, begun, twice: true }))
      let was = await live()
      // One test can be wrong, and an idea should not be lost over it.
      if (!was?.report.ok) was = await live()
      if (!was?.report.ok) throw new BuildFailed(`The live version did not pass: ${was?.report.reasons.join(' ') ?? 'too heavy'}`, 'The version that is live has a problem of its own, and that has to be repaired first.')
      const rooms = get<{ rooms: string | null }>('SELECT rooms FROM versions WHERE game_id = ? AND n = ?', game.id, from)?.rooms
      context.guard = { part, key: foundKey(part.card), before: worldOf(path.join(versionDir(game.id, from), 'src')), was: was.report, where: was.where, together: rooms === 'works' }
    } else if (missing) {
      const row = get<{ rooms: string | null; playtest: string | null }>('SELECT rooms, playtest FROM versions WHERE game_id = ? AND n = ?', game.id, from), report = JSON.parse(row?.playtest ?? 'null') as PlaytestReport | null
      const guard: Guard = context.guard = { key: missing.key, before: worldOf(source), was: report ?? NOTHING_YET, together: row?.rooms === 'works' && !(kvGet<string[]>(AGAIN) ?? []).includes(`${game.id}/${from}`) }
      context.part = true
      // It passed its own test minutes ago, so nobody waits for this one before the AI begins. test() does.
      live = playing((begun) => playtest(game.id, versionDir(game.id, from), { signal, begun, twice: true })).then((r) => { if (r && (r.report.ok || !report)) Object.assign(guard, { was: r.report, where: r.where }) }, () => {})
    }
    noteStep(job.id, 'write')
    const result = env().AI_MODE === 'demo' ? await demoBuild(context) : await modelBuild(context)

    // The manifest is checked again here, whatever wrote it.
    checkManifest(context.ws, readFileSync(path.join(work, 'manifest.json'), 'utf8'))
    requireSameVersion(game)
    requireMine(job)
    // Whatever wrote it, and in a repair too.
    const held = fixedProblem(source, work)
    if (held) throw new BuildFailed(held, 'It changed a file that is protected.')
    // Whatever wrote it. Only a repair may go over a lock or a test, and then its creator and the players read it.
    const over = overLocks(orders, snapshot(work)), lost = lostTests(orders, result.tested.report)
    if (job.kind !== 'autofix' && over) throw new BuildFailed(over, 'It changed something that the creator has locked.')
    if (job.kind !== 'autofix' && lost) throw new BuildFailed(lost, 'A test of the creator that held before does not hold any more.')
    if (context.guard) {
      noteStep(job.id, 'test')
      // Whatever wrote it, and also when its money ran out before it could say that it was done.
      await live
      if (context.guard.together && !missing) await context.testRooms(result.tested)
      const why = missing ? await proven(context, result.tested) : against(context.guard, work, result.tested.report) ?? (await context.soak())
      if (why) throw new BuildFailed(why, missing ? (result.tested.report.moments.includes(missing.key) ? 'It did not hold in our test.' : 'It never worked in our test.') : 'It did not pass the stricter tests for new parts of the world, so players do not get it.')
      requireSameVersion(game)
      requireMine(job)
    }
    // The demo builder writes no code, so it can bring no second half either.
    if (env().AI_MODE !== 'demo' && secondMissing(context, result.tested.report)?.wall) {
      await context.testSecond(result.tested)
      const no = secondMissing(context, result.tested.report)
      if (no) throw new BuildFailed(no.why, secondReason(game))
      requireSameVersion(game)
      requireMine(job)
    }
    noteStep(job.id, 'live')
    if (missing) {
      const files = newFiles(context.guard!, work)
      noteOwnPart(work, ownName(missing), files.slice(0, 12))
      // Our own note about the game is no other game. Unless its code reads that file, and then it is tested once more.
      if (!Object.values(worldOf(work).code).some((t) => t.includes(PARTS_FILE))) result.tested = { ...result.tested, hash: hashSource(work) }
    }
    const again = result.tested.report.again
    // Whoever says it is repaired is wrong when the test still sees it. So it counts as a try, and after three it is given up.
    const fixed = new Set(result.fixedBugs.filter((id) => !(again?.same === false && isSameBug(bugs, id))))
    const maker: Builder = env().AI_MODE === 'demo' ? (job.maker ?? game.builder) as Builder : modelFor(context).startsWith('openai/') ? 'chatgpt' : 'claude'
    const finished = { src: work, notes: result.notes, tested: result.tested, brief: result.brief ?? [], redo, from, maker }
    /** The work is done. Whoever is not its builder any more finds nothing to end. */
    const pass = () => {
      if (run(`UPDATE jobs SET status = 'passed', finished_at = ?, lease_until = NULL, error = NULL WHERE id = ? AND status = 'running'`, Date.now(), job.id).changes !== 1) throw new Error('This job was handed to another builder')
    }
    const gate = gateOf(get<GameRow>('SELECT * FROM games WHERE id = ?', game.id)!, job.kind as JobKind)
    if (gate) return await keep(game, job, finished, gate, () => { if (get<{ n: number }>('SELECT version_n n FROM games WHERE id = ?', game.id)?.n !== base) throw new Moved(); pass() })
    const n = await publish({
      gameId: game.id, src: work, jobId: job.id, notes: result.notes, tested: result.tested, maker, cost: () => costOf(job),
      onLive(n) {
        // It can also happen while this is being published.
        if (get(`SELECT 1 FROM versions WHERE game_id = ? AND n = ? AND status = 'rolled_back'`, game.id, base)) throw new Moved()
        pass()
        for (const b of bugs) if (fixed.has(b.id)) run(`UPDATE bugs SET status = 'fixed', fixed_in = ? WHERE id = ? AND status = 'fixing'`, n, b.id)
        releaseBugs(job, bugs.filter((b) => !fixed.has(b.id)).map((b) => b.id))
        wentLive(job, n, finished)
        if (missing) partLive(game.id, job.card!)
        if (over || lost) {
          addEvent(game.id, 'info', 'over_lock', 'To repair this, the AI had to change something that the creator wanted to keep.', job.id)
          note(game.id, 'site', `The repair in version ${n} went over your orders. ${[over && over.split('. ')[0], lost && `A test does not hold any more: ${lost}`].filter(Boolean).join('. ')}`.slice(0, 480))
        }
      },
    })
    noteSame(game.id, n, again)
  } catch (e) {
    const end = late.signal.aborted && !stop.aborted ? new BuildFailed(LATE, LATE) : e
    if (missing && !stop.aborted) keepFiles(job, await isGood(job, work, out))
    keepWork = settleFailure(job, end, stop)
  } finally {
    clearTimeout(bell)
    // A test of the version before it that is still going on is of no use any more.
    if (missing) late.abort()
    removeDir(out)
    if (!keepWork) forget(job.game_id, job.id)
  }
}

/** When nothing at all is known about the version before it. Then only the limits of the engine say what is too heavy. */
const NOTHING_YET = { drawCalls: Infinity, triangles: Infinity, moments: [], reasons: [], errors: [] } as unknown as PlaytestReport
/** A missing part: what the files say first, because that costs nothing, and then all the long tests at once. */
async function proven(c: BuildContext, t: Tested): Promise<string | null> {
  const { root } = c.ws, guard = c.guard!
  return against(guard, root, t.report) ?? (await c.proof(t)) ?? against(guard, root, t.report)
}
/** Whether the next try can go on with what this one has left. */
async function isGood(job: JobRow, work: string, out: string): Promise<boolean> {
  try {
    const n = kvGet<number>(baseKey(job.id)), from = n && path.join(versionDir(job.game_id, n), 'src')
    return !!from && existsSync(path.join(work, 'main.js')) && hashSource(work) !== hashSource(from) && !fixedProblem(from, work) && 'manifest' in (await build(work, out, job.game_id))
  } catch { return false }
}

const forget = (gameId: string, jobId: string) => { removeDir(jobDir(gameId, jobId)); removeDir(goodDir(jobDir(gameId, jobId))); removeDir(`${goodDir(jobDir(gameId, jobId))}-half`); run('DELETE FROM kv WHERE key IN (?,?,?)', baseKey(jobId), untestedKey(jobId), atWorkKey(jobId)) }
const untestedKey = (jobId: string) => `${UNTESTED}${jobId}`

/** 5, 10, 20 and 40 minutes, then every hour. The only browser of a small server is there for other games too. For a first version somebody is watching, so four tries come quickly before that. */
const QUICK_TRIES = 4
const pauseAfter = (times: number, first: boolean): number => (first ? (times <= QUICK_TRIES ? 25_000 : pauseAfter(times - QUICK_TRIES, false)) : Math.min(60, 5 * 2 ** (times - 1)) * 60_000)
function noteUntested(jobId: string): Untested {
  const known = kvGet<Untested | number>(untestedKey(jobId))
  // An older worker left only the time.
  const before = typeof known === 'object' ? known : { since: known ?? Date.now(), times: known ? 1 : 0 }
  const now = { since: before.since, times: before.times + 1 }
  kvSet(untestedKey(jobId), now)
  return now
}

/** When the version before it can be played in less than this, a build that cannot be played in eight minutes is a fault of the build. */
const SURE_MS = 150_000
/** So many times the work for one picture is more than a richer game needs. Ours differ from each other by a factor of four. */
const HEAVIER = 4
const TOO_HEAVY = 'FAILED. This build could not be played to an end in two tries of eight minutes, and the version it began from could, in a short time and on the same machine. So the new code is far too heavy or waits for something that never comes. Look at what you have changed: do less in update, make fewer objects and lights, use smaller pictures and lighter materials, and do not keep what is no longer needed.'

/**
 * Plays a build and tells the creator when that takes long. A machine too busy for a verdict gets two more tries, which cost
 * the game nothing. Null when it is the build and not the machine: judged is true when the version before it can be played
 * here without trouble, and the build still could not.
 */
function patience(signal: AbortSignal, say: (text: string) => void, judged: (at?: string) => Promise<boolean>) {
  const told = new Set<string>()
  const once = (text: string) => { if (!told.has(text)) say(text); told.add(text) }
  return async <T>(play: (begun: () => void) => Promise<T>): Promise<T | null> => {
    for (let left = 2, sure = false, where: string | undefined; ; left--) {
      let t = setTimeout(() => once('The new build waits for its test. Another game is being tested right now.'), 45_000)
      const begun = () => { clearTimeout(t); t = setTimeout(() => once('The new build is being played on a slow machine. This can take a few minutes.'), 45_000) }
      try { return await play(begun) } catch (e) {
        if (!(e instanceof TooSlowHere) || signal.aborted) throw e
        if (sure) return null
        if (!left) throw e
        where = e.where
        once('The server is busy right now, so testing the new build takes longer.')
      } finally { clearTimeout(t) }
      // The machine, or the build? The version that players have now is known to run.
      sure = await judged(where)
      if (!sure) await sleep(30_000)
      if (signal.aborted) throw new StoppedError('Stopped')
    }
  }
}

const isSameBug = (bugs: readonly BugInfo[], id: string) => bugs.some((b) => b.id === id && b.message === NOT_SAME)

/** After a rollback the work rests on a version nobody plays any more. */
function requireSameVersion(game: GameRow) {
  if (get<{ n: number | null }>('SELECT version_n n FROM games WHERE id = ?', game.id)?.n !== game.version_n) throw new Moved()
}

/** Its creator can stop it at any moment. The heartbeat of the worker sees that too, but only every 20 seconds. */
function requireMine(job: JobRow) {
  if (jobById(job.id)?.status !== 'running') throw new StoppedError('This job is not running any more')
}

/** Returns true when the job will continue later with the same files. */
function settleFailure(job: JobRow, e: unknown, signal: AbortSignal): boolean {
  if (jobById(job.id)?.status === 'cancelled') return false
  const message = e instanceof Error ? e.message : String(e)
  if (signal.aborted || e instanceof StoppedError) { postpone(job.id, 0); return true }
  if (e instanceof AiPausedError) { postpone(job.id, 60_000); return true }
  if (e instanceof PlaytestUnavailable) {
    // A problem with this machine. Charging the game a failed try for it would be wrong.
    console.error(`[builder] ${job.id} is waiting: ${message}`)
    const first = job.milestone === 'playable', slow = e instanceof TooSlowHere
    // Its minutes run while it waits, so it asks again soon.
    if (partOf(job.game_id, job.card)) { noteUntested(job.id); postpone(job.id, 60_000) }
    else if (slow || first) {
      const { times } = noteUntested(job.id)
      if (slow && times === 1) addEvent(job.game_id, 'info', 'progress', `The server is too busy to test the new build right now. It tries again in ${first ? 'half a minute' : 'a few minutes'}. Nothing is lost.`, job.id)
      postpone(job.id, pauseAfter(times, first))
    } else postpone(job.id, 5 * 60_000)
    return true
  }
  const reason = e instanceof BuildFailed ? e.publicReason : 'Something went wrong on our side.'
  console.error(`[builder] ${job.id} failed: ${message.split('\n')[0]}`)
  failJob(job, message, reason)
  // The next try at this milestone goes on with these files.
  return (e instanceof Moved && job.kind === 'milestone' && kvGet(baseKey(job.id)) !== undefined) || partOf(job.game_id, job.card)?.files === job.id
}

const startLine = (job: JobRow, bugs: number, redo: number | null, back = false) =>
  back ? 'Started changing the new version as the creator wants it.' :
  job.kind === 'autofix' ? `Started fixing ${bugs === 1 ? 'a reported problem' : `${bugs} reported problems`}.`
    : job.kind === 'request' ? "Started on the creator's request."
      : redo !== null ? `Started repairing: ${milestoneName(job.milestone)}. Version ${redo} crashed.`
        : `Started building: ${milestoneName(job.milestone)}.`

// ---- The model loop ---------------------------------------------------------------

/** The first build and quick changes: short answers and little thinking, so that the money lasts and nobody waits long. */
const isSmall = (job: JobRow) => job.milestone === 'playable' || job.care === 'quick' || job.budget_usd < 2 * USD
/** Repairs change little code, whoever built the game. */
const isRepair = (c: BuildContext) => c.job.kind === 'autofix' || (c.redo !== null && c.from === c.redo)

function modelFor(c: BuildContext) {
  const e = env()
  if (c.job.kind === 'autofix') return e.MODEL_FIXER
  if ((c.job.maker ?? c.game.builder) === 'chatgpt') return e.MODEL_CHATGPT
  return isSmall(c.job) || isRepair(c) ? e.MODEL_FIXER : e.MODEL_CLAUDE
}

// ---- Keeping conversations cheap ----------------------------------------------------

/** What the provider still remembers costs a small part of the price, for this long after the last request. */
const cacheMs = (model: string) => (model.startsWith('anthropic/') ? 5 : 30) * 60_000
const OLD_RESULT = '[Old result, removed to save budget. Use the tool again if you need it.]'
/** The newest messages are what the model is working with. */
const KEEP_MESSAGES = 8
const PICTURE_TOKENS = 440

const bulkOf = (m: Message) => m.role === 'tool' ? (m.content.length > 800 ? m.content.length / 3.3 : 0)
  : m.role === 'user' && Array.isArray(m.content) && m.content.some((p) => p.type === 'image_url') ? PICTURE_TOKENS : 0

/**
 * Replaces old tool results and screenshots with one line. Everything after the first replaced
 * message has to be cached again, so this only happens when it costs less than carrying them on,
 * and never touches the instructions, the task or the files in it.
 * Returns how many tokens are gone at least, or 0 when nothing was changed.
 */
export function trimHistory(messages: Message[], o: { known: number; price: PriceTier; cold: boolean; turnsLeft: number }): number {
  const old = messages.map((m, i) => i).filter((i) => i >= 2 && i < Math.min(o.known, messages.length - KEEP_MESSAGES) && bulkOf(messages[i]!) > 0)
  const gone = old.reduce((sum, i) => sum + bulkOf(messages[i]!), 0)
  if (gone < 2000) return 0
  const after = messages.slice(old[0]).reduce((sum, m) => sum + (bulkOf(m) || JSON.stringify(m).length / 3.3), 0) - gone
  const cacheAgain = o.cold ? 0 : after * (o.price.prompt - o.price.cached)
  if (gone * o.price.cached * o.turnsLeft <= cacheAgain) return 0
  for (const i of old) {
    const m = messages[i]!
    messages[i] = m.role === 'tool' ? { ...m, content: OLD_RESULT } : { role: 'user', content: '[Old screenshot, removed to save budget.]' }
  }
  return Math.floor(gone * 0.6)
}

/** About 440 tokens: enough to judge light and composition. The full picture stays with the version. */
const forModel = async (shot: Buffer): Promise<ContentPart> => {
  const small = await sharp(shot).resize(768, 432, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 65 }).toBuffer()
  return { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${small.toString('base64')}` } }
}

/** good: a build that may go live, put aside while the AI makes it less like its starting game. */
interface Round { good?: BuildResult; /** What is left of the job and not for that round. */ keep?: number }

async function modelBuild(c: BuildContext): Promise<BuildResult> {
  const round: Round = {}, kept = keptFrom(c)
  if (kept) {
    // It was stopped in the middle of its extra round. What works goes live now, and nothing more is spent.
    putGoodBack(c)
    // It has passed before, so one bad test is more likely chance.
    for (let n = 0; n < 2; n++) {
      const { ok, tested } = await c.test()
      if (ok && tested) { noteDiffers(c, tested.report); return { ...kept, tested, fixedBugs: [] } }
    }
    // The work goes on from it. A second stop must not put it over what is new by then.
    removeDir(goodDir(c.ws.root))
  }
  let done: BuildResult
  try { done = await modelLoop(c, round) } catch (e) {
    // The extra round is a gift. Whatever goes wrong in it, players get what was finished before it.
    if (!round.good || c.signal.aborted || e instanceof StoppedError) throw e
    // The next try begins with these files, on top of what is live by then.
    if (e instanceof Moved) { putGoodBack(c); throw e }
    console.warn(`[differs] ${c.game.slug}: ${(e as Error).message.split('\n')[0]}, so the version before the extra round goes live`)
    putGoodBack(c)
    done = round.good
  }
  // From here on the better one is the one to go on with, also when its test has to wait.
  const other = !!round.good && done.tested.hash !== round.good.tested.hash
  if (other) removeDir(goodDir(c.ws.root))
  noteDiffers(c, done.tested.report, other)
  return done
}

async function modelLoop(c: BuildContext, round: Round): Promise<BuildResult> {
  const { job, game, ws } = c
  const model = modelFor(c)
  const small = isSmall(job) || isRepair(c)
  const left = () => { const j = jobById(job.id)!; return j.budget_usd - j.spent_usd - (round.keep ?? 0) }
  const system = systemPrompt(game.template as TemplateId, small, ws.original.look, roomsAt() !== null && (settingsOf(game).together?.way ?? 'alone') !== 'alone')
  const charge = (what: string) => (id: string, usd: number, source: ChargeSource) => recordSpend(game.id, job.id, id, usd, chargeNote(what, source))
  await planFirst(c, left, charge('plan of the game'))
  const now = playsNow(c)
  const messages: Message[] = [
    // Two marks: what every build of this template starts with, and the task, which outlives a trim.
    // OpenRouter translates them for OpenAI models.
    { role: 'system', content: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }] },
    { role: 'user', content: withPicture({ type: 'text', text: taskPrompt(c, small, now), cache_control: { type: 'ephemeral' } }, now?.shot ? await forModel(now.shot) : null) },
  ]
  const source = path.join(versionDir(game.id, c.from), 'src'), startHash = hashSource(source)

  let known: { tokens: number; messages: number } | undefined
  let lastPass: Tested | undefined
  let textures = 0
  let idle = 0
  let reminded = false
  let roomsTold = false
  const told = nothingTold(), hurry = goesAtOnce(c), beganHash = hashSource(ws.root)
  const mixed = secondTools(c), library = partTools(c), tools = [...TOOLS, ...mixed, ...library], second = secondRoom(c, small)
  let looked = false
  const briefState = freshCheck()
  let lastReply = Date.now()
  const spentBefore = jobById(job.id)!.spent_usd
  const played = new Set<string>()
  const feed = progressFeed(c)
  const highlights: string[] = []

  /** Whoever repairs a run that does not come out the same twice has to see that in every test, and a new part of the world is compared in all of it. */
  const always = !!c.guard || c.bugs.some((b) => b.message === NOT_SAME)
  /** The files as they are have passed, and nothing is left to look at. */
  const whole = () => (lastPass?.hash === hashSource(ws.root) && isFull(lastPass.report) ? lastPass : undefined)
  const test = async (full = always): Promise<TestOutcome> => {
    const hash = hashSource(ws.root), after = full && lastPass?.hash === hash && !isFull(lastPass.report) ? lastPass : undefined
    played.add(hash)
    const t = await c.test({ full, after })
    if (t.ok) lastPass = t.tested
    // It was said after the quick one.
    if (!after || !t.ok) feed.test(t)
    return t
  }

  const clock = c.part ? clockOf(job) : null
  for (let turn = 1; turn <= MAX_TURNS; turn++) {
    requireSameVersion(game)
    requireMine(job)
    if (clock && clock.left() <= 0) return lastChance(NO_TIME)
    if (turn % 10 === 0) await requireCredit()
    if (known) {
      const perTurn = (jobById(job.id)!.spent_usd - spentBefore) / (turn - 1)
      const gone = trimHistory(messages, {
        known: known.messages, price: await priceOf(model, known.tokens), cold: Date.now() - lastReply > cacheMs(model),
        turnsLeft: Math.min(MAX_TURNS - turn, perTurn > 0 ? left() / perTurn : MAX_TURNS),
      })
      known.tokens -= gone
    }
    let reply
    const asked = Date.now()
    try {
      reply = await chat({
        model, messages, tools, maxTokens: small ? SMALL_OUTPUT : MAX_OUTPUT, minTokens: 1200, known, signal: clock ? AbortSignal.any([c.signal, AbortSignal.timeout(Math.ceil(clock.left()))]) : c.signal,
        effort: small ? 'low' : 'medium',
        cache: { session: job.id, shared: `builder-${game.template}${mixed.length ? `+${game.second}` : ''}${library.length ? '+parts' : ''}` },
        // A hair under the real remainder, because the ledger rounds every charge up.
        budgetUsd: () => (left() - 10) / USD, onCharge: charge(milestoneNote(job)),
      })
    } catch (e) {
      // Also when this program is stopped, or a server that starts again and again would give it minutes without end.
      clock?.add(Date.now() - asked)
      if (e instanceof BudgetError) return lastChance('It used its whole budget')
      // The model never came to an end. That is a failed try, and not a job that somebody has stopped.
      if (clock && e instanceof StoppedError && !c.signal.aborted) return lastChance(NO_TIME)
      throw e
    }
    clock?.add(Date.now() - asked)
    lastReply = Date.now()

    const calls = reply.message.tool_calls ?? []
    // A call cut off by the token limit is not valid JSON, and providers refuse it when it is sent back.
    const parsed = calls.map((call) => parseCall(call))
    messages.push({ ...reply.message, ...(calls.length ? { tool_calls: calls.map((call, i) => (parsed[i] ? call : { ...call, function: { ...call.function, arguments: '{}' } })) } : {}) })
    if (reply.usage) known = { tokens: reply.usage.promptTokens + reply.usage.completionTokens, messages: messages.length }

    if (reply.finishReason === 'content_filter') throw new BuildFailed('The model provider filtered the reply', 'The AI provider declined to work on this idea.')
    if (!calls.length) {
      if (++idle >= MAX_IDLE) return lastChance(STUCK)
      messages.push({ role: 'user', content: `Continue with the tools. Call finish when the goal is met and the playtest passes.${idleNote(idle)}` })
      continue
    }

    const pictures: ContentPart[] = []
    const results: string[] = []
    const before = hashSource(ws.root)
    const tests = played.size, unread = second.left
    for (const [i, call] of calls.entries()) {
      const args = parsed[i]
      let result: string
      try {
        if (!args) throw new ToolError('Your call was cut off or is not valid JSON, so nothing happened. Split large files into smaller ones.')
        const name = call.function.name
        if (name === 'playtest' && now && hashSource(ws.root) === now.hash) {
          played.add(now.hash)
          result = sameAsLive(now)
        } else if (name === 'playtest') {
          const t = await test()
          const no = c.guard ? against(c.guard, ws.root, t.tested?.report ?? null) : null
          result = t.text + locksNote() + (t.tested ? testLines(c.orders, t.tested.report) + secondSeen(c, t.tested.report) + moveSeen(c, t.tested.report) : '') + (no ? `\nNot good enough for a new part yet:\n${no}` : '') + (t.ok && t.tested && !isFull(t.tested.report) ? QUICK : '')
          if (t.tested?.screenshot) pictures.push(await forModel(t.tested.screenshot))
        } else if (name === 'read_second') {
          result = readSecond(c, second, args)
        } else if (name === 'part' && library.length) {
          result = await partTool(c, args)
        } else if (name === 'generate_texture') {
          if (textures >= MAX_TEXTURES) throw new ToolError(`The limit is ${MAX_TEXTURES} textures per job.`)
          texturePath(ws, args.name)
          const began = Date.now()
          try { result = await makeTexture(c, args, left, charge('texture')) } finally { clock?.add(Date.now() - began) }
          textures++
        } else if (name === 'finish') {
          const hash = hashSource(ws.root)
          if (hash === startHash) throw new ToolError('Not accepted. Nothing has changed yet.')
          if (hurry && (await changesOf(c)) === 'nothing') throw new ToolError(`Not accepted. ${NOTHING}`)
          if (!whole()) {
            const t = await test(true)
            if (t.tested?.screenshot && !t.ok) pictures.push(await forModel(t.tested.screenshot))
            if (!t.ok) throw new ToolError(`Not accepted. The game must pass a playtest first.\n${t.text}`)
          }
          const held = fixedProblem(source, ws.root)
          if (held) throw new ToolError(`Not accepted. ${held}`)
          if (job.kind !== 'autofix') {
            const over = overLocks(c.orders, snapshot(ws.root))
            if (over) throw new ToolError(`Not accepted. ${over}`)
            // A busy machine can make one test slow. That is not the fault of the build, so it gets another one.
            if (lostTests(c.orders, lastPass!.report)) await test(true)
            const lost = lastPass!.hash === hash ? lostTests(c.orders, lastPass!.report) : null
            if (lost) throw new ToolError(`Not accepted. The creator wants this to stay true, and it was before your changes: ${lost}`)
            const open = openTests(c.orders, lastPass!.report), ask = askTests(c.orders, args.checklist)
            if ((open && !told.tests) || (ask.length && !told.asked)) {
              told.tests ||= open !== null
              told.asked ||= ask.length > 0
              throw new ToolError(`Not accepted yet.${open ? ` This is what the creator wants, and it is not so yet: ${open}` : ''}${ask.length ? ` The checklist has to say of these tests of the creator that they hold, and which file makes it so: ${ask.join(', ')}.` : ''} If it cannot be done with what is left of the budget, call finish again${ask.length ? ' with ok false and one plain sentence why' : ''}.`)
            }
          }
          // Tests in the middle do not look at it. It is said once, and what is left is filed as a problem to repair.
          const other = c.guard || told.same || (job.kind === 'autofix' && wasOther()) ? null : describeSame(lastPass!.report.again)
          if (other) { told.same = true; throw new ToolError(`Not accepted yet. ${other} If it cannot be done with what is left of the budget, call finish again.`) }
          const bare = signsGone(c, ws.root)
          if (bare) throw new ToolError(`Not accepted. ${bare}`)
          const waiting = lastPass!.report.waiting
          if (waiting.length && job.kind !== 'autofix' && !c.part && !reminded && !hurry) {
            reminded = true
            throw new ToolError(`Not accepted yet. These rules of the creator still do nothing: ${waiting.join(', ')}. The task says what each one needs. Build them. If one is truly impossible in this game, call finish again.`)
          }
          // The second game of a mix. Its own word is no proof: the test player has to have seen it.
          if (secondMissing(c, lastPass!.report)) await c.testSecond(lastPass!)
          const half = secondMissing(c, lastPass!.report)
          if (half && (half.wall || !told.second)) {
            told.second = true
            throw new ToolError(`Not accepted${half.wall ? '' : ' yet'}. ${half.why}${half.wall ? '' : ' If it cannot be done with what is left of the budget, call finish again with ok false and one plain sentence why. Then it comes with a later step.'}`)
          }
          // What is known by now is said before the long tests of playing together.
          const early = c.guard ? against(c.guard, ws.root, lastPass!.report) : null
          if (early) throw new ToolError(`Not accepted.\n${early}`)
          if (c.part) {
            const no = await proven(c, lastPass!)
            if (no) throw new ToolError(`Not accepted.\n${no}`)
          }
          const apart = await roomsBroken(lastPass!)
          if (apart) throw new ToolError(`Not accepted yet. ${apart}`)
          // Nobody asked for this part, so it only reaches players when nothing at all speaks against it.
          if (c.guard && !c.part) {
            const no = against(c.guard, ws.root, lastPass!.report) ?? (await c.soak())
            if (no) throw new ToolError(`Not accepted.\n${no}`)
          }
          // "Careful" pays for one more look, by the same AI but as a critic.
          if (job.care === 'careful' && job.kind !== 'autofix' && !looked && left() > job.budget_usd * SECOND_LOOK) {
            looked = true
            if (lastPass!.screenshot) pictures.push(await forModel(lastPass!.screenshot))
            throw new ToolError(LOOK_AGAIN)
          }
          const mine = new Set(c.bugs.map((b) => b.id))
          const still = lastPass!.report.again?.same === false
          const fixed = Array.isArray(args.fixed_bugs) ? args.fixed_bugs.filter((x): x is string => typeof x === 'string' && mine.has(x) && !(still && isSameBug(c.bugs, x))) : []
          if (job.kind === 'autofix' && !fixed.length && still && c.bugs.some((b) => b.message === NOT_SAME)) throw new ToolError(`Not accepted. ${describeSame(lastPass!.report.again)}`)
          if (job.kind === 'autofix' && !fixed.length) throw new ToolError('Not accepted. List the ids of the reports you fixed in fixed_bugs.')
          // What the test player has seen counts for the second game, and it stands in the report.
          const brief = checkBrief(c, args.checklist, briefState).filter((x) => x.id !== SECOND_ID)
          const said = saidOf(c.orders, args.checklist).map((s) => ({ ...s, how: s.ok ? '' : publicText(s.how, 160) ?? 'It does not hold.' }))
          if (said.length) lastPass!.report.proofs = said
          const done: BuildResult = { notes: publicText(args.notes, 600) ?? fallbackNotes(job, highlights), tested: lastPass!, fixedBugs: fixed, brief }
          const was = versionFile(game.id, 1, 'screenshot.jpg')
          const more = round.good ? null : await oneMoreRound(c, done, { left: () => left() - 10, onCharge: charge('comparison with the starting game'), was: async () => (was ? forModel(readFileSync(was)) : null), now: async () => (done.tested.screenshot ? forModel(done.tested.screenshot) : null) })
          if (more) { round.good = done; round.keep = Math.max(0, left() - roundMost(job.budget_usd)); throw new ToolError(more) }
          return done
        } else {
          result = await fileTool(ws, name, args)
          const line = feed.progress(args.progress)
          if (line) highlights.push(line)
        }
      } catch (e) {
        if (!(e instanceof ToolError)) throw e
        result = e.message
      }
      results.push(result)
    }
    const names = calls.map((call) => call.function.name)
    if (hurry && names.includes('playtest') && !names.includes('finish')) {
      const why = await atOnce()
      if (typeof why !== 'string') return why
      if (why) results[names.lastIndexOf('playtest')] += `\nNot with the players yet: ${why}`
    }
    // Reading the second game of a mix is work as well, and it ends by itself: there is only so much to read.
    if (hashSource(ws.root) !== before || played.size !== tests) idle = 0
    else if (unread - second.left < 1000) idle++
    if (idle >= MAX_IDLE) return lastChance(STUCK)
    const status = `\n[budget left: ${Math.max(0, Math.round((left() / job.budget_usd) * 100))} percent, turn ${turn} of ${MAX_TURNS}]${idleNote(idle)}`
    calls.forEach((call, i) => messages.push({ role: 'tool', tool_call_id: call.id, content: results[i]! + (i === calls.length - 1 ? status : '') }))
    if (pictures.length) messages.push({ role: 'user', content: [{ type: 'text', text: 'Screenshot from the playtest:' }, ...pictures] })
  }
  return lastChance('It used all its turns')

  /** Said once. The first version has no money for it, and publish() tests it in any case. */
  async function roomsBroken(t: Tested): Promise<string | null> {
    if (ws.editOnly || job.kind === 'autofix' || roomsTold) return null
    await c.testRooms(t)
    const broken = t.report.rooms?.filter((r) => !r.ok && !r.unsure) ?? []
    if (!broken.length) return null
    roomsTold = true
    return `${describeRooms(broken)}\nRepair it. If it cannot be done with what is left of the budget, call finish again: then people play this version alone until a later build has repaired it.`
  }

  function locksNote(): string {
    const over = fixedProblem(source, ws.root) ?? (job.kind === 'autofix' || !c.orders.locks.length ? null : overLocks(c.orders, snapshot(ws.root)))
    return over ? `\n${over}` : ''
  }

  /** For a repair: the run did not come out the same before it either, and that is a problem of its own. */
  function wasOther(): boolean {
    return c.bugs.some((b) => b.message === NOT_SAME) || byHandIn(get<{ p: string | null }>('SELECT playtest p FROM versions WHERE game_id = ? AND n = ?', game.id, c.from)?.p)
  }

  /** After a test in a job that goes live with the first one it passes. A text: why it does not. Empty: there is nothing to say. */
  async function atOnce(): Promise<BuildResult | string> {
    const hash = hashSource(ws.root)
    if (lastPass?.hash !== hash || hash === startHash || hash === beganHash) return ''
    // What costs nothing comes first, then everything that the quick test has left out.
    const what = await changesOf(c)
    if (what !== 'game') return `${what === 'nothing' ? NOTHING : 'Only texts and colours are different so far, so it still plays like the starting game.'} Go on with the idea. If this is all that the creator wants, call finish.`
    const no = fixedProblem(source, ws.root) ?? notYet(c, lastPass.report, briefState, told)
    if (no) return no
    if (!whole()) await test(true)
    const t = whole()
    if (!t) return ''
    if (secondMissing(c, t.report)) await c.testSecond(t)
    return notYet(c, t.report, briefState, told) ?? (await roomsBroken(t)) ?? { tested: t, notes: fallbackNotes(job, highlights), fixedBugs: [] }
  }

  /** The job is over. Work that passes its playtest was paid for, so players get it. */
  async function lastChance(why: string): Promise<BuildResult> {
    const hash = hashSource(ws.root)
    if (round.good) return afterRound(round.good, hash)
    if (hash === startHash || (hurry && (await changesOf(c)) === 'nothing')) throw new BuildFailed(`${why} with no changes`, `${why} before anything was ready.`)
    // The bot met these in the version this job started from. When it plays the same way and they are gone, they are fixed, also if the
    // money ran out one step before the job could say so. Nobody can say that of the others.
    const met = job.kind === 'autofix' ? c.bugs.filter((b) => (kvGet<number>(seenByBot(b.id)) ?? 0) >= c.from).map((b) => b.id) : []
    const unfinished = () => new BuildFailed(`${why} before finishing the fix`, `${why} before the fix was ready.`)
    if (job.kind === 'autofix' && !met.length) throw unfinished()
    const tested = whole() ?? (await test(true)).tested
    if (!tested?.report.ok) throw new BuildFailed(`${why}. ${tested ? describeReport(tested.report) : 'The code did not bundle.'}`, `${why} before it passed the playtest.`)
    // The one about the same run twice is met by the test itself, and it says when it is still there.
    const gone = met.filter((id) => !(tested.report.again?.same === false && isSameBug(c.bugs, id)))
    if (job.kind === 'autofix' && !gone.length) throw unfinished()
    const stray = strayIn(c, briefState)
    if (stray) throw new BuildFailed(`${why}, and this must never be in the game: ${stray}`, `${why}, and there was something in it that the creator never wants.`)
    return { tested, notes: fallbackNotes(job, highlights), fixedBugs: gone }
  }

  /** The extra round ended before the AI said that it was done. Its work counts when nothing at all speaks against it, and otherwise the version before it. */
  async function afterRound(good: BuildResult, hash: string): Promise<BuildResult> {
    if (hash === good.tested.hash) return good
    const tested = whole() ?? (await test(true)).tested, r = tested?.report
    if (r?.ok && r.moments.length >= good.tested.report.moments.length && r.waiting.length <= good.tested.report.waiting.length && !fixedProblem(source, ws.root) && !overLocks(c.orders, snapshot(ws.root)) && !lostTests(c.orders, r) && !signsGone(c, ws.root) && !secondMissing(c, r) && !strayIn(c, briefState)) return { ...good, tested: tested! }
    putGoodBack(c)
    return good
  }
}

/** Under a test in the middle of a build that has passed. */
const QUICK = '\nThis was the quick test. finish plays the game as well for what it leaves out: the same run twice, and what happens when nobody plays.'
/** Below this part of its budget there is nothing left to repair what a second look finds. */
const SECOND_LOOK = 0.12
const LOOK_AGAIN = 'Not accepted yet. The creator pays for a second look at this work. Read the task once more as somebody who has never seen your code, and go through what you have changed. Is every part of it there, and does a player notice it? Does anything look unfinished in the screenshot, feel unfair, stop working after a restart, or run out of things after a minute? Repair what you find, test it, and call finish again. When there is nothing to repair, call finish again right away.'
const NO_TIME = 'It used all its time'
const STUCK = 'It stopped making progress'
const idleNote = (idle: number) => idle === MAX_IDLE - 1 ? `\n[${idle} turns in a row changed nothing. One more and the job ends. Change a file, playtest a change, or finish.]` : ''
const milestoneNote = (job: JobRow) => (job.kind === 'milestone' ? milestoneName(job.milestone) : job.kind === 'autofix' ? 'bug fix' : 'creator request')

function parseCall(call: ToolCall): Record<string, unknown> | null {
  try {
    const v = JSON.parse(call.function.arguments || '{}') as unknown
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null
  } catch {
    return null
  }
}

function fallbackNotes(job: JobRow, highlights: string[]) {
  const seen = [...new Set(highlights)].slice(-4)
  if (seen.length) return seen.map((s) => (/[.!?]$/.test(s) ? s : `${s}.`)).join(' ')
  return job.kind === 'autofix' ? 'Fixed reported problems.' : job.kind === 'request' ? 'Added the change the creator asked for.' : `Finished the milestone: ${milestoneName(job.milestone)}.`
}

/** Public feed lines: short sentences, not too often, never code or raw errors. */
function progressFeed(c: BuildContext) {
  let last = 0
  let count = 0
  const seen = new Set<string>()
  return {
    progress(input: unknown): string | null {
      const text = publicText(input, 140)
      if (!text || seen.has(text)) return null
      seen.add(text)
      if (count < 25 && Date.now() - last > 8000) { last = Date.now(); count++; c.say('info', text) }
      return text
    },
    test(t: TestOutcome) {
      const r = t.tested?.report
      if (t.ok) c.say('good', 'The new build passed its playtest.')
      else if (r && count < 25) { count++; c.say('info', r.readyMs === null ? 'The new build did not start in the playtest. Working on it.' : 'The playtest found a problem. Working on it.') }
    },
  }
}
