import { TapeBox, type GameToHost, type HostToGame, type Seal } from '@/lib/bridge'
import { isSeed, newVisit, NO_SEED_LINE, ownSeed, readAsk, readLuck, SEED_WITHIN, TAPE_WITHIN, UNKNOWN_LINE, VISIT, type SealAnswer, type StartFair } from '@/lib/fair-wire'
import { Post } from './late'
import type { TapeShelf } from './tapes'

// One load of the game after another: which run it is, the seed of every run and its seals, and when the game has to be
// loaded anew so that our side can still play it again. The steps are in fair-wire.ts. No React in here, so a test can play
// it through.

/** How long a score screen stays before the game is loaded anew. Whoever starts again sooner just plays on, until it is really time. */
const REST_MS = 6000, SHORT_REST_MS = 1500
/** From here on the score screen is not waited for. */
const HARD = { minutes: VISIT.minutes * 1.5, runs: VISIT.runs * 1.5 }
/** Loads in a row that gave no tape. After that it is the game, and loading it anew does not help. */
const TAPELESS = 2
/** Pause before the server is asked for a seed once more, when the first answer was none. */
const SEED_AGAIN_MS = 700
/** A question that went out into nothing never comes back, so by then there is a second one. */
const SEED_SLOW_MS = 2000
const MINUTE = 60_000
/** A seal that is later than this says nothing any more. */
const SEAL_MOST_MS = 3 * MINUTE

/** fair: our server gives a seed for every run and takes its seals. */
export interface VisitSession { id: string; wallet: string | null; fair?: boolean }
/** What a run that begins is, and the session its seed was given to. */
export interface Begun extends StartFair { sessionId?: string }
export interface VisitWires {
  coin: string
  shelf: Pick<TapeShelf, 'keep' | 'told'>
  post(m: HostToGame): void
  /** Asks the server for the seed of one run: POST run {action:'seed'}. The answer says in which session, when that one was over. */
  seed(of: { sessionId: string; visit: string; nth: number }, signal: AbortSignal): Promise<{ seed?: unknown; sessionId: string }>
  /** Hands in one seal: POST seal. */
  seal(s: Seal & { sessionId: string; seed: number }, signal: AbortSignal): Promise<SealAnswer>
  say(text: string): void
  /** Loads the game anew. */
  reload(why: 'time' | 'tape'): void
  /** Something is open over the game, or the page is not to be seen. Nothing is loaded then. */
  busy(): boolean
}

interface Given { seed: number; sessionId?: string; line?: string }

export class Visit {
  private id = newVisit(); private nth = 0; private at = Date.now()
  private session: VisitSession | null = null
  private running = false; private asking = false
  /** The seed the game got last. sessionId: only when it is one of our server. line: what the player hears about it. */
  private seed: Given | null = null
  /** Seals go one after the other, because each says what came after the one before. */
  private mail = new Post(); private seals: Promise<unknown> = Promise.resolve()
  private box = new TapeBox()
  /** The last run that ended, while its tape is still to come. */
  private open: number | null = null
  private broken = false; private tapeless = 0
  private timers: Partial<Record<'tape' | 'rest' | 'age', ReturnType<typeof setTimeout>>> = {}
  constructor(private w: VisitWires) {}

  /** The game is put into the frame, from its beginning. */
  load(s: VisitSession) {
    this.stop()
    this.id = newVisit(); this.nth = 0; this.at = Date.now()
    this.running = this.asking = this.broken = false
    this.seed = this.open = null
    this.box.clear()
    this.renew(s)
    this.after('age', VISIT.minutes * MINUTE, () => { if (!this.running) this.rest(0) })
  }

  /** Another session of the same player. The game goes on. */
  renew(s: VisitSession) { this.session = s }

  /** Somebody pressed Play, and the game waits for its seed. */
  play() {
    // A game that asks twice has not begun its run yet.
    if (this.running || this.asking) return
    const { session: s, id } = this, nth = this.nth + 1
    if (!s?.wallet || !s.fair) return this.give({ seed: ownSeed() })
    this.asking = true
    void this.ask(s.id, nth).then((got) => {
      if (id !== this.id) return
      this.asking = false
      this.give(got)
    })
  }
  private give(s: Given) { this.seed = s; this.w.post({ t: 'seed', seed: s.seed }) }
  /** The same question can be asked more than once: the server answers it with the same seed. */
  private ask(sessionId: string, nth: number): Promise<Given> {
    const visit = this.id, over = new AbortController(), timers: ReturnType<typeof setTimeout>[] = []
    return new Promise((done) => {
      const end = (s: Given) => { timers.forEach(clearTimeout); over.abort(); done(s) }, after = (ms: number, go: () => void) => { timers.push(setTimeout(go, ms)) }
      const go = () => void this.w.seed({ sessionId, visit, nth }, over.signal).then(
        (a) => end(isSeed(a.seed) ? { seed: a.seed, sessionId: a.sessionId } : { seed: ownSeed(), line: UNKNOWN_LINE }),
        () => { if (!over.signal.aborted) after(SEED_AGAIN_MS, go) })
      go()
      after(SEED_SLOW_MS, go)
      after(SEED_WITHIN, () => end({ seed: ownSeed(), line: NO_SEED_LINE }))
    })
  }

  /** What the server is told about the run that begins now. */
  runStart(): Begun {
    this.clear('rest')
    this.nth++
    this.running = true
    if (this.seed?.line) this.w.say(this.seed.line)
    return { visit: this.id, nth: this.nth, seed: this.seed?.seed ?? null, ...(this.seed?.sessionId && { sessionId: this.seed.sessionId }) }
  }

  /** What was played since the last seal cannot be changed any more. The game does not wait for the answer. */
  sealed(s: Seal) {
    const { seed, id, nth } = this
    if (!this.running || !seed?.sessionId) return
    const body = { ...s, sessionId: seed.sessionId, seed: seed.seed }
    this.seals = this.seals.then(async () => {
      if (this.refused === seed) return
      try {
        const v = readLuck((await this.mail.send((_, signal) => this.w.seal(body, signal), { most: SEAL_MOST_MS, brisk: true })).luck)
        if (v !== null && id === this.id && nth === this.nth && this.running) this.w.post({ t: 'luck', n: s.n, v })
      } catch { this.refused = seed }
    })
  }
  /** The run whose seals nobody takes any more. */
  private refused: unknown = null
  /** The connection may be back. */
  online() { void this.mail.hurry() }

  runEnd(last?: Seal) {
    if (!this.running) return
    if (last) this.sealed(last)
    this.running = false
    this.seed = null
    if (!this.taped) return
    // The one before is still missing, and nobody could tell the two apart.
    if (this.open !== null) this.lost()
    this.open = this.nth
    this.after('tape', TAPE_WITHIN, () => this.lost())
  }

  /** The answer to the end of a run. */
  told(a: { tape?: unknown }, of: { visit: string; sessionId: string }, hopes = false) {
    if (this.taped) this.w.shelf.told({ coin: this.w.coin, visit: of.visit, session: of.sessionId }, readAsk(a.tape), hopes)
  }

  tape(m: Extract<GameToHost, { t: 'tape' }>) {
    const bytes = this.box.add(m)
    if (!bytes || this.open === null || !this.session) return
    const nth = this.open
    this.open = null
    this.clear('tape')
    this.tapeless = 0
    // With a hole before it nobody can play this one again.
    if (this.taped && !this.broken) this.w.shelf.keep({ coin: this.w.coin, visit: this.id, session: this.session.id }, nth, bytes)
    this.tired()
  }

  /** The page can be seen again, or nothing covers the game any more. */
  look() {
    this.online()
    if (this.running) return
    if (this.open === null && this.isOld()) this.tired()
  }

  stop() { for (const k of ['tape', 'rest', 'age'] as const) this.clear(k) }

  // ---- Loading anew ----

  /** Without a wallet nothing can be won, so nothing is written down for later. */
  private get taped() { return !!this.session?.wallet }
  private isOld(k: { minutes: number; runs: number } = VISIT) { return this.taped && ((this.broken && this.tapeless <= TAPELESS) || this.nth >= k.runs || Date.now() - this.at >= k.minutes * MINUTE) }
  /** A run without a tape is a hole in the visit: no later run can be played again. */
  private lost() {
    this.open = null
    this.box.clear()
    this.clear('tape')
    this.broken = true
    this.tapeless++
    this.tired()
  }
  private tired() {
    if (this.running || !this.isOld()) return
    this.rest(this.isOld(HARD) ? SHORT_REST_MS : REST_MS)
  }
  private rest(ms: number) {
    this.after('rest', ms, () => {
      if (this.running || !this.isOld()) return
      if (this.w.busy()) return this.rest(REST_MS)
      this.w.reload(this.broken ? 'tape' : 'time')
    })
  }

  private after(k: keyof Visit['timers'], ms: number, go: () => void) { this.clear(k); this.timers[k] = setTimeout(go, ms) }
  private clear(k: keyof Visit['timers']) { clearTimeout(this.timers[k]); delete this.timers[k] }
}
