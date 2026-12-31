import { lookIn, MAX_SCORE, widestScore, type FirstSetup, type GameRule, type GameSetup, type GameThen, type OpenedCard } from '../../src/lib/bridge'
import { readPictures } from '../../src/lib/picture'
import { readSigns } from '../../src/lib/signs'
import type { Manifest } from '../../src/lib/types'
import { clamp } from './math'

// What the creator of the game has set: numbers and light for every run, and
// rules like "when a boss is beaten, give 500 points". The page around the game
// sends them. The engine carries them out by itself, so they work in every game.

/** What started a rule. A function for a rule in words gets it. */
export interface Happening { rule: string; /** The moment, or start, end, score, seconds, streak, buy or pack. */ what: string; /** What the game passed to ctx.moment, the item that was bought, or nothing. */ value?: number | string; /** The card, when a pack was opened. */ card?: OpenedCard }

type Act = (rule: GameRule, what: GameThen, how: Happening) => void
export interface RuleActs { act: Act; /** The page has to know. */ report(ruleId: string): void; /** For tests and the playtest. */ fired?(rule: GameRule): void }

const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** The page checks rules before it sends them. This only keeps a broken message from stopping the game. */
export const ruleList = (v: unknown): GameRule[] => (Array.isArray(v) ? v : []).filter((r): r is GameRule => record(r) && typeof r.id === 'string' && record(r.when) && Array.isArray(r.then) && Number(r.times) > 0).slice(0, 20)

/** Watches one run and says which rules happen. Knows nothing about the screen, so it can be tested alone. */
export class Rulebook {
  /** Rules of this run. */
  rules: GameRule[] = []
  private next: GameRule[] | null = null
  private running = false
  private counts = new Map<string, number>()
  private done = new Map<string, number>()
  /** Rules that are true for the whole visit, like days in a row. Once is enough. */
  private greeted = new Set<string>()

  constructor(private readonly acts: RuleActs) {}

  /** New rules never change a run that is going. */
  set(rules: GameRule[]) { if (this.running) this.next = rules; else { this.rules = rules; this.next = null } }

  start() {
    if (this.next) { this.rules = this.next; this.next = null }
    this.counts.clear(); this.done.clear(); this.running = true
    for (const r of this.rules) {
      if (r.when.on === 'start') this.fire(r, { rule: r.id, what: 'start' })
      else if (r.when.on === 'streak' && !this.greeted.has(r.id)) { this.greeted.add(r.id); this.fire(r, { rule: r.id, what: 'streak', value: r.when.days }) }
    }
  }

  /** Called in every update of a run. */
  step(seconds: number, score: number) {
    for (const r of this.rules) {
      const w = r.when
      if ((w.on === 'score' && score >= w.points) || (w.on === 'seconds' && seconds >= w.seconds)) this.crossed(r, w.on)
    }
  }
  /** A line is crossed once per run, however often the rule may happen. */
  private crossed(r: GameRule, what: string) { if (!this.done.has(r.id)) this.fire(r, { rule: r.id, what }) }

  /** The game says that something happened. */
  moment(key: string, value?: number | string) {
    if (!this.running) return
    for (const r of this.rules) {
      if (r.when.on !== 'moment' || r.when.key !== key) continue
      const n = (this.counts.get(r.id) ?? 0) + 1
      this.counts.set(r.id, n)
      if (n % r.when.nth === 0) this.fire(r, { rule: r.id, what: key, value })
    }
  }

  end() { if (!this.running) return; for (const r of this.rules) if (r.when.on === 'end') this.fire(r, { rule: r.id, what: 'end' }); this.running = false }

  bought(item: string) { for (const r of this.rules) if (r.when.on === 'buy' && (r.when.item ?? item) === item) this.fire(r, { rule: r.id, what: 'buy', value: item }) }
  opened(card: OpenedCard) { for (const r of this.rules) if (r.when.on === 'pack') this.fire(r, { rule: r.id, what: 'pack', card }) }
  /** For the playtest. */
  try(id: string) { const r = this.rules.find((x) => x.id === id); if (r) this.fire(r, { rule: id, what: r.when.on === 'moment' ? r.when.key : r.when.on }) }

  private fire(r: GameRule, how: Happening) {
    const n = this.done.get(r.id) ?? 0
    if (n >= r.times) return
    this.done.set(r.id, n + 1); this.acts.fired?.(r)
    if (r.report && this.running) this.acts.report(r.id)
    for (const t of r.then) this.acts.act(r, t, how)
  }
}

// ---- Boosts that run out -------------------------------------------------------

export type BoostKind = 'damage' | 'speed' | 'score'
interface Boost { kind: BoostKind; times: number; left: number; of: number; rule: string }

/** Boosts of the same kind do not add up. The strongest one counts. */
export class Boosts {
  list: Boost[] = []
  add(kind: BoostKind, times: number, seconds: number, rule: string) { this.list = this.list.filter((b) => b.kind !== kind || b.rule !== rule); this.list.push({ kind, times, left: seconds, of: seconds, rule }) }
  step(dt: number) { if (!this.list.length) return; for (const b of this.list) b.left -= dt; this.list = this.list.filter((b) => b.left > 0) }
  best(kind: BoostKind): Boost | null { let best: Boost | null = null; for (const b of this.list) if (b.kind === kind && (!best || b.times > best.times)) best = b; return best }
  times(kind: BoostKind) { return this.best(kind)?.times ?? 1 }
  clear() { this.list = [] }
}

// ---- The score of one run ------------------------------------------------------

/** Keeps the game's own points apart from what rules add, because the limits in the manifest are about the game's own. */
export class Score {
  private own = 0; private extra = 0; private given = 0; private plain = 0
  private byRule = new Map<string, number>()
  constructor(private readonly limits: Manifest['scoring']) {}
  get total() { return Math.min(MAX_SCORE, this.own + this.extra + this.given) }

  /** Points of the game. multiplier: tier and items. Returns what the player sees. */
  add(points: number, multiplier: number, boost: { times: number; rule: string } | null) {
    const was = this.total, room = this.limits.maxPerRun - this.own, p = Math.min(room, Math.round(points * multiplier))
    this.own += p; this.plain += Math.min(points, p)
    if (boost && p > 0) { this.extra += Math.round(p * (boost.times - 1)); this.note(boost.rule, Math.min(points, p) * (boost.times - 1)) }
    return this.total - was
  }
  /** A score item bought in the middle of a run counts for the whole of it, the same as for the server. Returns the points that came on top. */
  raise(times: number) { const was = this.total; this.own = Math.min(this.limits.maxPerRun, Math.round(this.own * times)); this.extra = Math.round(this.extra * times); return this.total - was }
  /** Points of a rule. Nothing multiplies them. */
  give(points: number, rule: string) { this.given += points; this.note(rule, points) }
  private note(rule: string, points: number) { this.byRule.set(rule, (this.byRule.get(rule) ?? 0) + points) }

  /** The server refuses a score above its limit, so one is never sent. */
  close(seconds: number, rules: readonly GameRule[]) {
    const cap = Math.min(this.limits.maxPerRun, this.limits.maxPerSecond * seconds), own = Math.min(this.own, cap)
    const score = Math.floor(Math.min(own + this.extra + this.given, widestScore(this.limits, rules, seconds)))
    return { score, plain: Math.floor(Math.min(this.plain, own)), rules: Object.fromEntries([...this.byRule].map(([id, n]) => [id, Math.floor(n)]).filter(([, n]) => n as number > 0)) as Record<string, number> }
  }
}

// ---- What is set before the game is built ----------------------------------------

/** The page's answer to "hello". Anything it does not need is left out. A match has no save. */
export function readSetup(v: unknown): FirstSetup {
  const m = record(v) ? v : {}, look = record(m.look) ? m.look : {}, minutes = Number(m.minutes), signs = readSigns(m.signs)
  return { dials: (record(m.dials) ? m.dials : {}) as GameSetup['dials'], look: look as GameSetup['look'], minutes: minutes > 0 && minutes <= 60 ? minutes : 0, ...(signs !== undefined && { signs }), ...(record(m.picture) && { picture: readPictures(m.picture) }), ...(record(m.room) ? { room: m.room as unknown as FirstSetup['room'] } : (m.save === null || typeof m.save === 'string') && { save: m.save }) }
}

const TIMES = ['dawn', 'day', 'dusk', 'night'], WEATHERS = ['clear', 'fog', 'rain', 'snow', 'embers']
/** The manifest with the creator's numbers and light in it. The game never knows the difference. */
export function withSetup(manifest: Manifest, setup: GameSetup): Manifest {
  const params = { ...manifest.params }, { time, weather } = lookIn(setup.look, manifest.without)
  for (const d of manifest.dials) { const v = setup.dials[d.key]; if (typeof v === 'number' && Number.isFinite(v) && typeof params[d.key] === 'number') params[d.key] = clamp(v, d.min, d.max) }
  return { ...manifest, params, theme: { ...manifest.theme, ...(TIMES.includes(time!) && { time }), ...(WEATHERS.includes(weather!) && { weather }) } }
}
