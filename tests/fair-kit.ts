import { newVisit, type TapeAsk } from '../src/lib/fair-wire'
import { BRIDGE_VERSION, gamePlayer, type Seal } from '../src/lib/bridge'
import type { Again, AgainMore, AgainRun, Visit } from '../src/lib/server/ai/again'
import { PROOF } from '../src/lib/proofs'
import { sha256 } from '../src/lib/sha256'
import { KINDS, OP, pack, Pen, UNIT, wrap, type Head } from '../src/lib/tape-form'
import { tell } from '../src/lib/tape-tell'
import { kit } from './kit'

// Plays runs the way the page does, with tapes that are written here and not in a browser, and a machine that plays
// them again and only reads them. What a browser really does is measured with npm run fair:check.

const head: Head = { v: 1, seed: 5, t0: 16000, d0: 1.7e12, w: 1280, h: 720, dpr: 1, touch: false, fingers: 0, focus: true, quality: 2, scale: 1 }

export interface RunOf {
  score: number
  /** Seconds, 20 when left out. */
  seconds?: number
  /** Milliseconds from the start of the run at which a key goes down. About once a second when left out, by hands of its own. */
  acts?: number[]
  /** What stands on the tape instead of the truth. */
  tape?: { score?: number; seed?: number; seconds?: number }
  /** Rules the game says came true. */
  rules?: string[]
  /** Messages of the page during the run. */
  says?: unknown[]
  /** Milliseconds at which a key goes down that the game does not know. */
  junk?: number[]
  /** Frames of so many milliseconds, 100 when left out, and how many seconds of the game went by in the run. */
  frameMs?: number; game?: number
}

/** One piece of a tape: seed, run, end. hand: takes the seals while it is written, and gives the numbers of the server. */
export function piece(first: boolean, page: Record<string, unknown>[], seed: number | null, r: RunOf, breakMs = 1000, hand: (s: Seal) => number | null = () => null): Uint8Array {
  const p = new Pen(), seconds = r.tape?.seconds ?? r.seconds ?? 20, acts = r.acts ?? Array.from({ length: Math.max(1, Math.floor(seconds) - 1) }, (_, i) => Math.round(300 + i * 1000 + Math.random() * 600))
  if (first) p.raw(wrap(head, new Uint8Array()))
  let clock = 0, from = 0, last = 0, n = 0
  const whole = Math.round((r.game ?? seconds) * 60), seal = (why: Seal['why'], steps: number) => {
    if (why !== 'end') { p.byte(OP.seal); p.uint(steps) }
    const v = hand({ n: ++n, t: Math.round(clock), steps, sum: sha256(p.since(from)), why })
    from = p.n; last = clock
    if (v !== null) say({ t: 'luck', n, v })
  }
  const say = (m: unknown) => { p.byte(OP.host); p.text(JSON.stringify(m)) }, frame = (ms: number) => {
    p.byte(OP.frame); p.uint(Math.round(ms * UNIT)); clock += ms
    if (clock - last >= PROOF.every) seal('time', Math.min(whole, Math.max(1, Math.round((clock - breakMs) / 1000 * 60 * whole / 60 / Math.max(1, seconds)))))
  }
  // Frames a tenth of a second long, or nothing would come out of it but slow motion.
  const wait = (ms: number) => { const one = r.frameMs ?? 100; for (let left = ms; left > 0; left -= one) frame(Math.min(one, left)) }
  if (first) for (const m of page) say(m)
  if (seed !== null) say({ t: 'seed', seed: r.tape?.seed ?? seed })
  wait(breakMs)
  for (const m of r.says ?? []) say(m)
  let at = 0
  for (const [a, key] of [...acts.map((x) => [x, 'KeyW'] as const), ...(r.junk ?? []).map((x) => [x, 'F9'] as const)].sort((x, y) => x[0] - y[0])) {
    wait(a - at); at = a
    p.byte(OP.event + KINDS.indexOf('keydown')); p.int(0); p.byte(0)
    // The same word anew each time. The reader does not mind.
    for (const w of [key, key]) { p.uint(0); p.text(w) }
    p.byte(0)
  }
  wait(Math.max(0, seconds * 1000 - at))
  p.byte(OP.end); p.uint(r.tape?.score ?? r.score); p.uint(whole)
  seal('end', whole)
  return p.bytes()
}

/** On our side a run was not over where it ended for the player. */
export class WentOn extends Error {}
/** What the machine on our side says. Tests change it. */
export const machine = {
  /** Another score, or a visit that cannot be played. */
  say: (_: { score: number; run: number; visit: number }): number | Error => _.score,
  rules: [] as Record<string, number>[],
  /** Everything else it saw in a run: items that were used up, the score without boosts, breaks. */
  saw: (_: { score: number; run: number }): Partial<AgainRun> => ({}),
  /** Before each batch: throw, hang. */
  before: (async () => {}) as (signal?: AbortSignal) => Promise<void>,
  /** While it plays one visit: time goes by, and the other loops of the worker go on. */
  during: (async () => {}) as (scores: number[]) => Promise<void>,
  batches: [] as number[],
}
export function resetMachine() { machine.say = (r) => r.score; machine.rules = []; machine.saw = () => ({}); machine.before = async () => {}; machine.during = async () => {}; machine.batches = [] }
export async function playAgainHere(_game: string, _dir: string, visits: readonly Visit[], signal?: AbortSignal, more: AgainMore = {}): Promise<Again[]> {
  machine.batches.push(visits.length)
  await machine.before(signal)
  const out: Again[] = []
  for (const [i, v] of visits.entries()) {
    if (signal?.aborted) throw new Error('Stopped')
    await machine.during(tell(v.tape).runs.map((r) => r.score))
    const told = tell(v.tape), scores = told.runs.map((r, run) => machine.say({ score: r.score, run, visit: i })), bad = scores.find((s) => s instanceof Error)
    const came = (most = told.runs.length) => told.runs.slice(0, most).map((r, run) => ({ score: scores[run] as number, said: r.score, apart: null, from: r.seedAt + 1000, seed: r.seed, rules: machine.rules[run] ?? {}, used: {}, ...machine.saw({ score: r.score, run }) }))
    const a: Again = bad instanceof Error ? { ok: false, why: bad.message, ...(bad instanceof WentOn && { came: came(scores.indexOf(bad)) }) } : { ok: true, ms: 10, runs: came() }
    out.push(a)
    more.each?.(i, a)
  }
  return out
}

/** kit() with the check of runs switched on, and a page that sends tapes. */
export async function fairKit(name: string, more: Record<string, string> = {}) {
  const k = await kit(name, { FAIR_PLAY: 'on', ...more })
  const play = await import('../src/lib/server/play'), tapes = await import('../src/lib/server/fair/tapes'), check = await import('../src/lib/server/fair/check')
  const prizes = await import('../src/lib/server/fair/prizes'), runs = await import('../src/lib/server/fair/runs'), seeds = await import('../src/lib/server/fair/seeds'), view = await import('../src/lib/server/fair/view'), doubts = await import('../src/lib/server/fair/doubts'), places = await import('../src/lib/server/fair/places')
  // Rounds count from here on.
  const on = () => seeds.fairSince()

  /** A page with a game in it. from: the address it comes from. */
  async function open(id: string, who: string, from: string | null = null) {
    const row = () => k.row(id), s = await play.startSession(row(), who, from), visit = newVisit(), kept = new Map<number, Uint8Array>()
    let nth = 0, ask: TapeAsk | null = null
    const economy = k.games.economyOf(row()), { gameRule } = await import('../src/lib/bridge')
    const init = { t: 'init', v: BRIDGE_VERSION, symbol: row().symbol, player: gamePlayer(s.player), items: economy.items, tiers: economy.tiers, muted: true, practice: false, spots: [], rules: economy.rules.filter((r) => (s.player.rules[r.id] ?? 0) > 0).map((r) => gameRule(r, s.player.rules[r.id])) }
    const page = {
      visit, sessionId: s.sessionId, kept, get ask() { return ask }, /** Presses Play: the seed of the next run. */ play: () => play.seedFor(row(), s.sessionId, who, { visit, nth: nth + 1 }).seed!, init: init as Record<string, unknown>,
      /** One run from the press of the button to its end. Our clock goes on by its seconds. */
      async run(r: RunOf, o: { seed?: number | null; played?: { acts: number; minutes: number; of: number } | null; tape?: boolean; lasts?: number; plain?: number; /** Points from rules, as the page says it. */ points?: Record<string, number>; /** Milliseconds that the page says were lost. */ lost?: number; /** Milliseconds that a seal takes to the server, by its number. Null: it never comes there. */ mail?: (n: number) => number | null; /** What it does while the run goes on. */ during?: (runId: string) => unknown; /** It goes on from saved progress, and the page says so. */ carried?: boolean; /** The last seal waits until somebody calls tail(). */ tail?: boolean } = {}) {
        nth++
        const ours = o.seed === undefined ? play.seedFor(row(), s.sessionId, who, { visit, nth }).seed : undefined
        const seed = o.seed === undefined ? ours ?? null : o.seed, seconds = r.seconds ?? 20, lasts = (o.lasts ?? seconds) * 1000
        const started = await play.startRun(row(), s.sessionId, who, { visit, nth, seed, ...(o.carried && { carried: true }) })
        for (const ruleId of r.rules ?? []) { k.pass(1000); await play.ruleInRun(row(), s.sessionId, started.runId, ruleId) }
        const begun = Date.now() - (r.rules?.length ?? 0) * 1000
        await o.during?.(started.runId)
        let tail = () => {}
        // What the page hands in while it is played. The break before the run is no time here, so its end is the end of the run.
        const film = piece(nth === 1, [page.init], seed, r, 1000, (x) => {
          const ms = o.mail ? o.mail(x.n) : 0
          k.pass(Math.max(0, begun + Math.min(lasts, x.t) + (ms ?? 0) - Date.now()))
          if (x.why === 'end' && o.tail) { tail = () => void play.sealRun(row(), s.sessionId, { ...x, seed: ours! }); return null }
          return ours && ms !== null ? play.sealRun(row(), s.sessionId, { ...x, seed: ours }).luck : null
        })
        if (o.tape !== false) kept.set(nth, await pack(film))
        k.pass(Math.max(0, begun + lasts - Date.now()))
        const acts = r.acts?.length ?? Math.max(1, seconds - 1), of = Math.max(1, Math.ceil(seconds / 60))
        const ended = await play.endRun(row(), s.sessionId, started.runId, { score: r.score, plain: o.plain ?? r.score, rules: o.points, lost: o.lost, ...(o.played === null ? {} : { played: o.played ?? { acts, minutes: Math.min(of, acts), of } }) })
        ask = ended.tape ?? null
        return { ...ended, runId: started.runId, seed, tail }
      },
      /** What the page does once a minute: asks, and sends what is wanted. */
      async send(): Promise<number> {
        ask = tapes.askTape(row(), who, s.sessionId, visit).tape
        let n = 0
        for (const i of [...kept.keys()].sort((a, b) => a - b)) {
          if (!ask || i > ask.upTo || ask.have.includes(i)) continue
          ask = (await page.put(i)).tape
          n++
        }
        return n
      },
      put: (i: number, bytes = kept.get(i)!, as = who) => tapes.takeTape(row(), as, { session: s.sessionId, visit, nth: i }, new Request('http://localhost/', { method: 'PUT', body: Buffer.from(bytes), headers: { 'content-length': String(bytes.length) } })),
    }
    return page
  }

  /** The worker for a moment: rounds, tapes, payments. */
  async function work(id: string, times = 1) {
    for (let i = 0; i < times; i++) {
      await k.rounds.finishRounds(id)
      await k.treasury.payPending()
      while (await check.checkTapes());
      // What came out is known now, so whoever waits for it is next.
      await k.rounds.finishRounds(id)
      await k.treasury.payPending()
    }
  }
  /** The worker for so many minutes, with a look every five seconds. Stops early when `done` says so, and answers how many seconds went by. */
  async function goes(id: string, minutes: number, done: () => boolean | Promise<boolean> = () => false): Promise<number> {
    for (let s = 0; s <= minutes * 60; s += 5) { await work(id); if (await done()) return s; k.pass(5000) }
    return minutes * 60
  }
  const rewards = (id: string) => k.all<{ id: string; wallet: string; rank: number; coin: string; status: string; round: string }>('SELECT id, wallet, rank, coin, status, round FROM rewards WHERE game_id = ? ORDER BY round, rank, wallet', id)

  return { ...k, play, tapes, check, prizes, fair: runs, seeds, view, doubts, places, on, open, work, goes, rewards }
}
