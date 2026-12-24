import { readdirSync, readFileSync } from 'node:fs'
import os from 'node:os'
import type { Browser, CDPSession, Frame, Page } from 'playwright-core'
import { held, nextPicture } from './watch'

// What a browser is doing, seen from outside the page: how much processor time it uses, and whether the page still
// answers. A clock cannot tell an endless loop from a slow machine. This can: in a loop the page uses up processor time and
// answers nothing. On a slow machine it answers late, or waits for its turn and uses nothing.

/** Processor seconds a page may work on one thing without answering in between. Our heaviest game needs four for its whole start. */
const LOOP_SECONDS = 20
/** Processor seconds that one picture may take where the processor draws. Our heaviest one takes less than two. */
const PICTURE_SECONDS = 90
const BEAT_MS = 1000
/** How far back "quiet" looks. */
const QUIET_MS = 5000
/** A page that has answered at once for this long, and got every picture at once, was not kept waiting by anybody. */
const PROMPT_MS = 60_000
/** Bytes that scripts may keep. Our largest game keeps a quarter of it. Beyond that phones end the page, and this machine may end the browser. */
const MOST_BYTES = 1.5 * 1024 ** 3
/** While a game is played: how often to ask whether one task still goes on. */
const TASK_MS = 250

interface Process { type: string; id: number; cpuTime: number }
/** Moments are compared with each other, so all of them are totals since the browser started. */
interface Beat { at: number; /** Main thread of the game. */ main: number; /** The process that draws. */ gpu: number; pages: number; /** The page took long to answer, or has not yet. */ late: boolean; /** The same for a picture. */ slow?: boolean }
/** gone: the process of the game has ended, while the page around it lives on and waits for ever. */
export interface Stuck { kind: 'loop' | 'picture' | 'memory' | 'gone'; where: string }
/** One task of the game that worked for long without letting anybody else have a turn. */
export interface LongTask { seconds: number; where: string }

const settled = <T>(p: Promise<T>, ms: number): Promise<T | null> => {
  let t: NodeJS.Timeout
  return Promise.race([p.catch(() => null), new Promise<null>((r) => { t = setTimeout(() => r(null), ms) })]).finally(() => clearTimeout(t))
}

export class Pulse {
  /** Processor seconds of the pages and of whatever draws them, since the browser started. */
  work = 0
  /** Processor seconds of the main thread, where the game itself runs. */
  main = 0
  /** The most memory that scripts of the game have used, in bytes, with what nobody needs any more. */
  heap = 0
  /** Set while the game is played. Before that it builds its world and may take its time. */
  playing = false
  /** From how many processor seconds on one task counts as a long one. */
  much = 2
  /** What was longer than that while it was played, and the longest of all. */
  long: LongTask[] = []
  longest = 0
  /** Resolves when the game hangs for a reason of its own. Never on a machine that is only slow. */
  stuck: Promise<Stuck>
  private full = 0
  private beats: Beat[] = []
  private asked: Beat | null = null
  /** Since when the page waits for its turn to draw. It answers at once and waits here where the processor draws and is busy. */
  private wants = 0
  private session: CDPSession | null = null
  private place = ''
  /** Somebody wants to know where the game is. */
  private seeking = false
  private over = false
  private tell!: (s: Stuck) => void

  constructor(private system: CDPSession, private page: Page, private each?: (pids: number[]) => void) {
    this.stuck = new Promise((r) => { this.tell = r })
    // As early as possible, because the place of a loop can only be found by somebody who was there before.
    page.on('framenavigated', () => void this.attach())
    void this.run()
    void this.tasks()
  }

  stop() { this.over = true }

  /** For had(): the present moment. */
  now() { return { at: Date.now(), work: this.work } }

  /**
   * Whether the game had its fair share of this machine since then: the time that is due, and after that as long as
   * something is still being worked on, but no more than so many processor seconds. A page that had this machine to itself for
   * a whole minute more has had its share as well, however little it did with it.
   */
  had(since: { at: number; work: number }, ms: number, seconds: number, software: boolean): boolean {
    if (Date.now() - since.at < ms) return false
    return this.work - since.work >= seconds || this.quiet(software ? 0.05 : 0.6) || (Date.now() - since.at >= ms + PROMPT_MS && this.prompt())
  }

  /** The page answers at once and nobody is busy with it. share: how much of a processor it may use up for that. */
  private quiet(share: number): boolean {
    const last = this.beats.at(-1), first = this.beats.findLast((b) => last!.at - b.at >= QUIET_MS)
    if (!last || !first || Date.now() - last.at > 3 * BEAT_MS) return false
    const span = (last.at - first.at) / 1000
    return !this.beats.some((b) => b.at >= first.at && b.late) && (last.main - first.main) / span < share && (last.gpu - first.gpu) / span < share
  }

  /** Every answer and every picture of the last minute came at once, and none of the questions was late either. */
  private prompt(): boolean {
    const last = this.beats.at(-1), first = this.beats.findLastIndex((b) => last!.at - b.at >= PROMPT_MS)
    return first >= 0 && Date.now() - last!.at < 3 * BEAT_MS && this.beats.slice(first).every((b, i, all) => !b.late && !b.slow && (!i || b.at - all[i - 1]!.at < 2.5 * BEAT_MS))
  }

  private async run() {
    while (!this.over) {
      const began = Date.now()
      try { await this.beat() } catch { /* The browser is closing. */ }
      await new Promise((r) => setTimeout(r, Math.max(100, BEAT_MS - (Date.now() - began))))
    }
  }

  private async beat() {
    const all = (await settled(this.system.send('SystemInfo.getProcessInfo'), 5000))?.processInfo as Process[] | undefined
    if (!all || this.over) return
    this.each?.(all.map((p) => p.id))
    const sum = (type: RegExp) => all.filter((p) => type.test(p.type)).reduce((s, p) => s + p.cpuTime, 0)
    const gpu = sum(/^gpu$/i), pages = sum(/^renderer$/i)
    // A process that has ended takes its seconds with it.
    this.work = Math.max(this.work, gpu + pages)
    if (!this.session) void this.attach()
    const told = this.session && (await settled(this.session.send('Performance.getMetrics'), 1000))?.metrics
    const metric = (name: string) => told?.find((m) => m.name === name)?.value
    const now: Beat = { at: Date.now(), main: metric('ThreadTime') ?? this.beats.at(-1)?.main ?? 0, gpu, pages, late: false }
    this.main = Math.max(this.main, now.main)
    const kept = told && (await settled(this.session!.send('Runtime.getHeapUsage'), 1000)) as { usedSize?: number; backingStorageSize?: number } | null
    // A page that is busy with its memory only answers the first of the two.
    const holds = Math.max(metric('JSHeapUsedSize') ?? 0, (kept?.usedSize ?? 0) + (kept?.backingStorageSize ?? 0))
    this.heap = Math.max(this.heap, holds)
    // Once can be things that nobody needs any more and that are thrown away a moment later.
    if (holds > MOST_BYTES) { if (++this.full > 1) this.tell({ kind: 'memory', where: '' }) } else if (holds) this.full = 0
    if (this.asked) this.judge(this.asked, now, told !== undefined && told !== null)
    else this.ask(now)
    now.late = this.asked !== null && now.at - this.asked.at > 500
    const frame = this.game()
    if (frame && !this.wants) { const mine = (this.wants = now.at), done = () => { if (this.wants === mine) this.wants = 0 }; nextPicture(frame).then(done, done) }
    now.slow = this.wants > 0 && Date.now() - this.wants > 1500
    this.beats.push(now)
    if (this.beats.length > 90) this.beats.shift()
  }

  /** A question that the page can only answer between two tasks. */
  private ask(now: Beat) {
    const frame = this.game()
    if (!frame) return
    const mine = (this.asked = now)
    const done = () => { if (this.asked === mine) { mine.late ||= Date.now() - mine.at > 500; this.asked = null } }
    frame.evaluate(() => 0).then(done, done)
  }

  /** The question is still open. Does the page work on something without an end, or does it wait? */
  private judge(asked: Beat, now: Beat, answers: boolean) {
    if (this.over || now.at - asked.at < 5000) return
    // Without a session the processor time of all pages has to do. It holds a little more than the game. A session that does not
    // answer says that the page is cleaning up its memory, over and over, or that it waits for its turn.
    const spent = this.session && answers ? now.main - asked.main : (now.pages - asked.pages) / (this.session ? 3 : 1.5)
    if (spent > LOOP_SECONDS && this.heap > MOST_BYTES / 3) this.tell({ kind: 'memory', where: '' })
    else if (spent > LOOP_SECONDS) void this.locate().then((where) => this.tell({ kind: 'loop', where }))
    else if (now.gpu - asked.gpu > PICTURE_SECONDS && now.at - asked.at > 20_000) this.tell({ kind: 'picture', where: '' })
  }

  /**
   * While it is played: finds single tasks that go on for long. A loop that ends after a few seconds stops the picture for
   * every player, and no frame rate shows it, because the engine does not count longer than a moment for one picture.
   */
  private async tasks() {
    const main = async () => this.session && (await settled(this.session.send('Performance.getMetrics'), 1000))?.metrics.find((m) => m.name === 'ThreadTime')?.value
    while (!this.over) {
      await new Promise((r) => setTimeout(r, TASK_MS))
      const frame = this.playing && this.game(), from = frame && await main()
      if (!frame || typeof from !== 'number' || this.over) continue
      let open = true, spent = 0
      const done = () => { open = false }
      frame.evaluate(() => 0).then(done, done)
      while (open && !this.over) {
        await new Promise((r) => setTimeout(r, TASK_MS))
        const now = open && await main()
        // It is only certain while the question is still open.
        if (open && typeof now === 'number') spent = now - from
        if (spent > this.much && !this.place && !this.seeking) void this.locate()
      }
      // What was thrown away and counted in between is not the game's.
      if (!this.playing) { this.place = ''; continue }
      this.longest = Math.max(this.longest, spent)
      if (spent > this.much) this.long.push({ seconds: spent, where: this.place })
      this.place = ''
    }
  }

  /** What the page keeps after everything that nobody needs was thrown away, in bytes. Null when nobody can say. */
  async kept(): Promise<number | null> {
    const frame = this.game(), was = this.playing
    if (!frame || !this.session) return null
    this.playing = false
    try { return await settled(held(this.session, frame), 60_000) } finally { this.playing = was }
  }

  private game(): Frame | undefined { return this.page.frames().find((f) => f !== this.page.mainFrame() && /^http/.test(f.url())) }

  private attaching = false
  /** The game has a process of its own in some browsers, and shares that of the page around it in others. */
  private async attach() {
    const frame = this.game()
    if (!frame || this.attaching || this.session || this.over) return
    this.attaching = true
    try {
      const context = this.page.context()
      const session = await context.newCDPSession(frame).catch((e: Error) => { if (/does not have a separate/.test(e.message)) return context.newCDPSession(this.page); throw e })
      // Only to find the place of a loop. A "debugger" line in a game must not stop it.
      // The game itself: test.js while the test player plays, main.js for a build from before that. mapStack() knows both.
      const code = new Map<string, string>()
      session.on('Debugger.scriptParsed', (e) => { const file = /\/((?:main|test)\.js)(?:[?#]|$)/.exec(e.url)?.[1]; if (file) code.set(e.scriptId, file) })
      session.on('Debugger.paused', (e) => {
        const at = e.callFrames.find((f) => code.has(f.location.scriptId))
        if (at && this.seeking) this.place = `${at.functionName || 'a function'} at ${code.get(at.location.scriptId)}:${at.location.lineNumber + 1}:${(at.location.columnNumber ?? 0) + 1}`
        void session.send('Debugger.resume').catch(() => {})
      })
      session.on('Inspector.targetCrashed', () => this.tell({ kind: this.heap > MOST_BYTES / 3 ? 'memory' : 'gone', where: '' }))
      session.once('close', () => { if (this.session === session) this.session = null })
      await session.send('Performance.enable', { timeDomain: 'threadTicks' })
      await session.send('Inspector.enable')
      this.session = session
      await session.send('Debugger.enable')
    } catch { /* The frame has just been replaced, or the browser is closing. The next beat tries again. */ } finally { this.attaching = false }
  }

  private async locate(): Promise<string> {
    this.seeking = true
    void this.session?.send('Debugger.pause').catch(() => {})
    for (let i = 0; i < 20 && !this.place; i++) await new Promise((r) => setTimeout(r, 100))
    this.seeking = false
    return this.place
  }
}

/** Opens the line to the browser itself, for its processes. */
export const systemOf = (browser: Browser) => browser.newBrowserCDPSession()

// ---- Manners ------------------------------------------------------------------

const NICE = 10
/** Linux: this process and everything it has started, with all their threads. */
function threadsOf(root: number, proc: string): number[] {
  const parent = new Map<number, number>()
  for (const d of readdirSync(proc)) {
    if (!/^\d+$/.test(d)) continue
    // "12 (chrome (x)) S 7 ...": the name can hold anything, so read from its last bracket on.
    try { parent.set(Number(d), Number(readFileSync(`${proc}/${d}/stat`, 'utf8').replace(/^.*\)\s+\S+\s+/s, '').split(' ')[0])) } catch { /* It has just ended. */ }
  }
  const within = (p: number | undefined): boolean => p !== undefined && p > 0 && (p === root || within(parent.get(p)))
  return [...parent.keys()].filter(within).flatMap((p) => { try { return readdirSync(`${proc}/${p}/task`).map(Number) } catch { return [p] } })
}

/**
 * The browser gets what the worker leaves over: prizes and leases go first. Anybody may lower the priority of their own
 * processes, so this needs no rights. On Linux it counts for one thread at a time, and new threads and processes inherit
 * it. On Windows the browser sets it again for pages that come into view, so it is told with every beat.
 */
export function stepBack(root: number, pids: number[], o = { platform: process.platform as string, proc: '/proc', set: os.setPriority as (pid: number, priority: number) => void }): number {
  let done = 0
  try {
    const list = o.platform === 'linux' ? threadsOf(root, o.proc) : pids
    for (const id of list) try { o.set(id, NICE); done++ } catch { /* It has just ended. */ }
  } catch { /* Then they share. */ }
  return done
}
