import { SAVE_BYTES, saveProblem } from '../../src/lib/saves'

// ctx.save: what a game keeps for its player until next time. The game says once what
// there is and then only changes it. When it is written, and what counts in which run,
// is decided here. The page keeps the text and gives it back before the game is built.
//
// `start` is whatever makes a run easier, longer or worth more. A run from the start
// begins with its defaults, always. `keep` is the rest, and it is there in every run.

type Json = Record<string, unknown>
const isRecord = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const kindOf = (v: unknown) => (Array.isArray(v) ? 'list' : v === null ? 'null' : typeof v)
/** JSON.parse makes them like any other key, and writing them into an object does something else. */
const NEVER = new Set(['__proto__', 'constructor', 'prototype'])
/** Lists in lists in lists. No game goes this deep, but somebody can put any text into his own save. */
const DEEP = 16

/** A copy that shares nothing with v. What JSON cannot say, or what is nested without an end, is left out. */
function copy(v: unknown, deep = 0): unknown {
  if (Array.isArray(v)) return deep > DEEP ? [] : v.map((x) => copy(x, deep + 1) ?? null)
  if (isRecord(v)) { const out: Json = {}; if (deep <= DEEP) for (const [k, x] of Object.entries(v)) { const c = NEVER.has(k) ? undefined : copy(x, deep + 1); if (c !== undefined) out[k] = c } return out }
  return v === null || typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) ? v : undefined
}
const same = (a: unknown, b: unknown): boolean => Array.isArray(a) && Array.isArray(b) ? a.length === b.length && a.every((x, i) => same(x, b[i]))
  : isRecord(a) && isRecord(b) ? Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => Object.hasOwn(b, k) && same(a[k], b[k])) : Object.is(a, b)

/** Defaults with everything from had whose kind fits. Keys nobody knows are carried along: they belong to another version of the game. */
function fill(want: Json, had: Json): Json {
  const out = copy(want) as Json
  for (const [k, v] of Object.entries(had)) {
    if (!Object.hasOwn(want, k)) out[k] = v
    else if (kindOf(v) === kindOf(want[k])) out[k] = isRecord(v) ? fill(want[k] as Json, v) : v
  }
  return out
}
/** After a run from the start: the larger number stays, and anything else stays as it was saved. What nobody had saved yet is taken over. */
function better(want: Json, saved: Json, now: Json): Json {
  const out = copy(saved) as Json
  for (const [k, v] of Object.entries(now)) {
    const was = out[k], of = want[k]
    if (typeof was === 'number' && typeof v === 'number') out[k] = Math.max(was, v)
    else if (isRecord(was) && isRecord(v)) out[k] = better(isRecord(of) ? of : {}, was, v)
    else if (!Object.hasOwn(out, k) || same(was, of)) out[k] = v
  }
  return out
}
/** Whether somebody who starts with this has an advantage over the defaults. Keys this version does not know give none. */
const above = (want: Json, has: Json) => Object.entries(want).some(([k, d]) => (typeof d === 'number' ? typeof has[k] === 'number' && (has[k] as number) > d : !same(has[k], d)))

/** Throws when a default cannot be kept, and says which one. */
function check(v: unknown, at: string): void {
  if (Array.isArray(v)) return v.forEach((x, i) => check(x, `${at}[${i}]`))
  if (typeof v === 'object' && v !== null && [Object.prototype, null].includes(Object.getPrototypeOf(v))) { for (const [k, x] of Object.entries(v)) { if (NEVER.has(k)) throw new Error(`ctx.save: ${at}.${k} is not a name for a value`); check(x, `${at}.${k}`) } return }
  if (typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) return
  throw new Error(`ctx.save: ${at} is ${v === null ? 'null' : typeof v === 'object' ? 'an object of a class' : String(v).slice(0, 40)}. It can be a number, a text, true or false, a list or a plain object, and its default is of the kind it will always have`)
}

export class Saves {
  private want: { start: Json; keep: Json } | null = null
  private live = { start: {} as Json, keep: {} as Json }
  private before: (() => void) | undefined
  /** What was saved in `start` when a run from the start began. It waits here while the run has the defaults. */
  private waits: Json | null = null
  /** The text the page has. */
  private last = ''
  private shut = false
  private t = 0
  private told = false
  /** This run goes on from what was saved. */
  carried = false

  /**
   * given: the text of the page, null when there is none yet, undefined when nobody keeps anything: in a match with others, or
   * outside the site. Then the game has its defaults, and what it changes lives as long as the page.
   */
  constructor(private readonly given: string | null | undefined, private readonly send: (text: string) => void, private readonly report: (e: unknown) => void) {}

  /** This is ctx.save. before: runs right before we look at it. */
  readonly open = <S extends object, K extends object>(d: { start?: S; keep?: K }, before?: () => void): { start: S; keep: K } => {
    if (this.shut) throw new Error('ctx.save belongs into setup(). Ask for it once there, and then only change what it gives you')
    if (this.want) throw new Error('ctx.save was already called. There is one save in a game: put everything into one call')
    const o: unknown = d, wrong = isRecord(o) ? Object.keys(o).find((k) => k !== 'start' && k !== 'keep') : undefined
    if (!isRecord(o) || wrong !== undefined || !Object.values(o).every(isRecord)) throw new Error(`ctx.save takes { start: { ... }, keep: { ... } }${wrong === undefined ? '' : ` and nothing else, not "${wrong}"`}`)
    check(o.start ?? {}, 'start'); check(o.keep ?? {}, 'keep')
    this.before = before
    const want = this.want = { start: copy(o.start ?? {}) as Json, keep: copy(o.keep ?? {}) as Json }
    let had: Json = {}
    // The page has looked at it too. A text nobody can read is like none.
    if (this.given && !saveProblem(this.given)) had = copy(JSON.parse(this.given)) as Json
    this.live = { start: better(want.start, fill(want.start, (had.start ?? {}) as Json), want.start), keep: fill(want.keep, (had.keep ?? {}) as Json) }
    this.last = this.text()
    return this.live as unknown as { start: S; keep: K }
  }
  /** The game is built. From now on nobody can ask for a save. */
  close() { this.shut = true }

  /** What `start` would be for whoever goes on now. */
  private get progress(): Json { const now = isRecord(this.live.start) ? this.live.start : {}; return this.waits && this.want ? better(this.want.start, this.waits, copy(now) as Json) : now }
  /** There is something to go on from, so the title offers both ways. */
  get further() { return !!this.want && above(this.want.start, this.progress) }

  /** Before every run. goOn: the player pressed "Continue". */
  begin(goOn: boolean) {
    if (!this.want) { this.carried = false; return }
    const has = copy(this.progress) as Json
    this.carried = goOn && above(this.want.start, has)
    this.waits = this.carried ? null : has
    if (!isRecord(this.live.start)) this.live.start = {}
    // The same object for the whole visit, so whoever holds on to it sees what counts now.
    const s = this.live.start
    for (const k of Object.keys(s)) delete s[k]
    Object.assign(s, this.carried ? has : copy(this.want.start))
  }

  private text() { return JSON.stringify({ start: copy(this.progress), keep: copy(isRecord(this.live.keep) ? this.live.keep : {}) }) }
  /** Gives the page what has changed. all: also when nothing has, so that a test sees what there is. */
  flush(all = false) {
    this.t = 0
    if (!this.want || this.given === undefined) return
    try {
      this.before?.()
      const text = this.text()
      if (text === this.last && !all) return
      if (saveProblem(text)) throw new Error(`What this game keeps in ctx.save is ${Math.ceil(new TextEncoder().encode(text).length / 1024)} KB, and ${SAVE_BYTES / 1024} KB is the most. The last state that fits stays saved`)
      this.last = text
      this.send(text)
    } catch (e) { if (!this.told) { this.told = true; this.report(e) } }
  }
  /** Looks now and then whether something has changed. dt: real seconds. */
  step(dt: number) { if ((this.t += dt) >= EVERY) this.flush() }
}
/** Seconds between two looks. The page writes less often, but it should know the newest when it is closed. */
const EVERY = 10

/**
 * Makes two ways to play out of the buttons for one. buttons: those of playButtons() in room-ui.ts. Whoever has just played
 * from the start gets that as the main button again: only such a run counts.
 */
export function goOnButtons(buttons: string, o: { further: boolean; /** On the result, and the last run went on. */ after?: 'start' | 'carried'; practice?: boolean }): string {
  if (!o.further) return buttons
  const on = (go: boolean) => `<button type="button" class="${go ? 'go' : 'cg-mode'}" data-a="play" data-id="${GO_ON}">Continue</button>`
  // People can play together here, and that menu has its own words for playing alone.
  if (buttons.includes('data-a="with"')) return buttons + on(false)
  const start = (go: boolean) => `<button type="button" class="${go ? 'go' : 'cg-mode'}" data-a="play">From the start (ranked)</button>`
  if (o.after === 'start') return start(true) + on(false)
  return on(true) + start(false) + (o.after || o.practice ? '' : '<p style="font-size:15px">Only a run from the start counts for coins and the board.</p>')
}
/** The id of the button "Continue". A mode of a game has another kind of id. */
export const GO_ON = ':on'
