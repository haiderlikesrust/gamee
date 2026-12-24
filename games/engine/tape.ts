import { Rng, settle, stir } from './math'
import { sha256 } from '../../src/lib/sha256'
import { DOT, KINDS, OP, Pen, Reader, TapeError, UNIT, unwrap, wrap, LONGEST, type Head, type Kind } from '../../src/lib/tape-form'
import type { HostToGame } from '../../src/lib/bridge'

// Everything that comes into a game from outside goes through here: the time of
// every frame, chance, keys, mouse, fingers and gamepad, messages of the page,
// the window. From the moment the game is ready it is written down. Our side can
// then play the same visit again, without drawing it, and see which scores come
// out. It is the whole visit and not one run, because a game may remember things:
// what was chosen on the title, or how far the last run got.
//
// For that the browser's own clock, chance and timers are replaced, also for code
// that an AI writes later and that never heard of this:
//   Math.random          a row of numbers that follows from the seed of the run
//   performance.now, Date  the time of this frame. It stands still inside one
//   setTimeout, setInterval, requestAnimationFrame   run at the start of a frame
//   navigator.getGamepads  the same answer during a whole frame
// Drawing, sound and effects take their chance from the browser, inside aside().
//
// While a run goes on the page hands in seals: the SHA-256 of everything that was
// written since the last one. So nobody can change it later. The server answers
// with a fresh number that goes into all chance from there on, and it stands on
// the tape too. How the page and the server do it stands in src/lib/fair-wire.ts.

const win = globalThis as unknown as Window & typeof globalThis
const own = {
  random: Math.random, now: performance.now.bind(performance), now2: win.Date.now.bind(win.Date), Date: win.Date,
  setTimeout: win.setTimeout?.bind(win), clearTimeout: win.clearTimeout?.bind(win), setInterval: win.setInterval?.bind(win), clearInterval: win.clearInterval?.bind(win),
  raf: win.requestAnimationFrame?.bind(win), caf: win.cancelAnimationFrame?.bind(win), pads: win.navigator?.getGamepads?.bind(win.navigator),
}
/** Numbers of our own timers start here, so they never meet one of the browser's. */
const FIRST = 1e9
/** Calls of performance.now() within one frame after which it goes on, so code that waits for it in a loop comes to an end. */
const PATIENCE = 20_000
/** Updates between two marks. */
export const MARK = 300
/** Milliseconds between two seals. */
export const SEAL = 20_000
/** What leaves the game at a seal. t: milliseconds since the seed was there. steps: updates of the run so far. */
export interface Seal { n: number; t: number; steps: number; sum: string }

type PadNow = { axes: number[]; buttons: number[] }
type Later = { id: number; at: number; every: number; fn: (...a: unknown[]) => void; args: unknown[]; frame: boolean; ms: number; own?: unknown }
/** What stands on a tape apart from frames and events. The player of a tape hands these on. */
export type Step = { t: 'frame'; now: number } | { t: 'event'; e: Event; to: EventTarget; size?: [number, number] } | { t: 'host'; m: HostToGame } | { t: 'picture'; quality: number; scale: number } | { t: 'end' }
/** One run of a tape that was played again. */
export interface Again { score: number; /** The score that stands on the tape. */ said: number; /** Second of the run at which the two first differed, or null. */ apart: number | null; /** Clock at its first moment, in milliseconds since the tape began, and the seed it began with. */ from: number; seed: number; /** How often it was stopped, from the pause menu or by the page. */ breaks: number; /** It went on from saved progress. */ carried?: boolean }

const MOUSE = new Set<Kind>(['mousemove', 'mousedown', 'mouseup', 'dblclick'])
const POINTER = new Set<Kind>(['pointermove', 'pointerdown', 'pointerup', 'pointercancel', 'pointerover', 'pointerenter', 'pointerleave', 'click', 'auxclick', 'contextmenu'])
const TYPES = ['mouse', 'touch', 'pen', ''] as const
const dot = (v: number) => Math.round(v * DOT)
/** Points of a swipe that phones bundle into one event. */
const BUNDLE = 12

interface Look { x: number; y: number; mx: number; my: number; button: number; buttons: number; detail: number; id: number; type: number; keys: number; at: number; more: [number, number][] }
const still = (): Look => ({ x: 0, y: 0, mx: 0, my: 0, button: 0, buttons: 0, detail: 0, id: 1, type: 0, keys: 0, at: 0, more: [] })
const put = (o: object, all: Record<string, unknown>) => { for (const k in all) Object.defineProperty(o, k, { value: all[k], configurable: true }) }
const modifiers = (e: MouseEvent | KeyboardEvent) => (e.ctrlKey ? 1 : 0) | (e.altKey ? 2 : 0) | (e.shiftKey ? 4 : 0) | (e.metaKey ? 8 : 0)

export class Tape {
  mode: 'off' | 'rec' | 'play' = 'off'
  /** Set once a run is too long to be written down. It goes on as before. */
  full = false
  head: Head | null = null
  /** Updates in this run, and how often it was stopped. */
  steps = 0; breaks = 0
  /** The runs of a tape that is played again. */
  runs: Again[] = []
  /** Runs before every callback of a timer of the game, so its mistakes are reported like others. */
  guard: (fn: () => void) => void = (fn) => fn()
  /** Hears about every real press and move of the player. */
  onAct: ((what: 'press' | 'move', far: number) => void) | null = null
  /** Tests let events of their own count as real. */
  mine: WeakSet<Event> | null = null

  private pen = new Pen(); private tape: Reader | null = null
  /** Clock of the run, in units. */
  private clock = 0; /** The same as somebody reads it off the tape: without what read() adds in a game that waits for time to pass. */ private onTape = 0
  private began = 0; private sown = 0; private last = 0; private step = 0; private calls = 0
  private sim = new Rng(1); private page = new Rng(0x2f6b3a91)
  private besides = 0
  /** Chance for looks that a player hardly sees, like the first step of a walk. Bodies that a game made ahead use up nothing of the run. */
  readonly looks = new Rng(7)
  private later: Later[] = []; private ids = FIRST
  private look = still(); private target: EventTarget | null = null; private words: string[] = []; private known = new Map<string, number>()
  private pads: PadNow | null = null; private padKey = ''; private shown: (Gamepad | null)[] = []
  private marked = 0; private real_ = new WeakSet<Event>(); private written = 0; private apart: number | null = null
  /** Where the next seal begins, when the last one was, how many there were, and when the seed came. */
  private sealed = 0; private sealedAt = 0; private seals = 0; private seedAt = 0; private going = false
  /** The seal of the end of the run that was cut last. */
  closing: Seal | null = null
  frames = 0

  /** Takes the place of the browser's own functions. Once, before anything of a game runs. */
  install() {
    Math.random = () => (this.besides ? own.random() : this.mode === 'off' ? this.page.next() : this.sim.next())
    performance.now = () => (this.mode === 'off' || this.besides ? own.now() : this.read())
    const date = () => Math.floor(this.head!.d0 + (this.read() - this.head!.t0 / UNIT)), free = () => this.mode === 'off' || this.besides > 0
    win.Date = new Proxy(own.Date, {
      construct: (t, a: [], n) => Reflect.construct(t, a.length || free() ? a : [date()], n as Function) as object,
      apply: (t) => (free() ? t() : new t(date()).toString()),
      get: (t, k, r) => (k === 'now' ? () => (free() ? own.now2() : date()) : Reflect.get(t, k, r)),
    })
    win.setTimeout = ((fn: TimerHandler, ms = 0, ...a: unknown[]) => (this.besides || typeof fn !== 'function' ? own.setTimeout(fn, ms, ...a) : this.plan(fn as Later['fn'], ms, 0, a))) as typeof setTimeout
    win.setInterval = ((fn: TimerHandler, ms = 0, ...a: unknown[]) => (this.besides || typeof fn !== 'function' ? own.setInterval(fn, ms, ...a) : this.plan(fn as Later['fn'], ms, Math.max(4, Number(ms) || 0), a))) as typeof setInterval
    win.clearTimeout = win.clearInterval = ((id?: number) => { if (id && id >= FIRST) { const t = this.later.find((x) => x.id === id); if (t) { this.later.splice(this.later.indexOf(t), 1); this.halt(t) } } else own.clearTimeout(id) }) as typeof clearTimeout
    win.requestAnimationFrame = (fn) => (this.besides ? own.raf(fn) : this.plan(fn as Later['fn'], 0, 0, [], true))
    win.cancelAnimationFrame = (id) => { if (id >= FIRST) win.clearTimeout(id); else own.caf(id) }
    if (own.pads) navigator.getGamepads = () => (this.mode === 'off' ? own.pads!() : this.shown)
    for (const k of KINDS) addEventListener(k, (e) => this.heard(k, e), true)
  }

  // ---- Clock, chance and timers ---------------------------------------------------

  private read() { if (++this.calls > PATIENCE) this.clock++; return this.clock / UNIT }
  /** Chance of the browser itself, for what is only seen and heard. It takes no number away from the run. */
  luck() { return own.random() }
  /** The browser's own clock, for measuring how long something took. */
  real() { return own.now() }
  /** For drawing, sound and effects: chance and time of the browser, which leave no trace in the run. */
  aside<T>(fn: () => T): T { this.besides++; try { return fn() } finally { this.besides-- } }
  /** Puts every method of a system aside. */
  asideAll(o: object, but: readonly string[] = [], trouble?: (e: unknown) => void) {
    for (const k of Object.getOwnPropertyNames(Object.getPrototypeOf(o))) {
      const d = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(o), k)!
      if (k === 'constructor' || but.includes(k) || typeof d.value !== 'function') continue
      const fn = d.value as (...a: unknown[]) => unknown
      Object.defineProperty(o, k, { configurable: true, writable: true, value: (...a: unknown[]) => { this.besides++; try { return fn.apply(o, a) } catch (e) { if (!trouble) throw e; trouble(e) } finally { this.besides-- } } })
    }
  }
  private plan(fn: Later['fn'], ms: number, every: number, args: unknown[], frame = false) {
    const t: Later = { id: ++this.ids, ms: Math.round(Math.max(0, Number(ms) || 0) * UNIT), at: 0, every: Math.round(every * UNIT), fn, args, frame }
    t.at = this.clock + t.ms; this.later.push(t)
    if (this.mode === 'off') this.early(t)
    return t.id as unknown as ReturnType<typeof setTimeout> & number
  }
  /** While the game still loads the browser's own timers do the work. */
  private early(t: Later) {
    const go = (now: number) => { if (!t.every) this.later.splice(this.later.indexOf(t), 1); t.fn(...(t.frame ? [now] : t.args)) }
    t.own = t.frame ? own.raf(go) : t.every ? own.setInterval(go, t.every / UNIT) : own.setTimeout(go, t.ms / UNIT)
  }
  private halt(t: Later) { if (t.own === undefined) return; if (t.frame) own.caf(t.own as number); else own.clearTimeout(t.own as number); t.own = undefined }
  /** From here on they follow the clock of the tape. How long loading took must not matter, so they start over. */
  private adopt() { for (const t of this.later) { this.halt(t); t.at = this.clock + t.ms } }
  private ring() {
    const now = this.clock, last = this.ids
    for (let n = 0; n < 5000; n++) {
      let t: Later | null = null
      for (const x of this.later) if (x.at <= now && x.id <= last && (!t || x.at < t.at || (x.at === t.at && x.id < t.id))) t = x
      if (!t) return
      if (t.every) t.at = Math.max(t.at + t.every, now - t.every); else this.later.splice(this.later.indexOf(t), 1)
      const { fn, args, frame } = t
      this.guard(() => fn(...(frame ? [now / UNIT] : args)))
      if (this.mode === 'off') return
    }
  }
  // ---- Writing --------------------------------------------------------------------

  /** Begins to write, once, when the game is ready. raw is the time of its first frame. */
  begin(raw: number, head: Omit<Head, 'v' | 't0' | 'd0'>): number {
    this.clock = this.last = Math.round(raw * UNIT)
    this.head = { v: 1, ...head, t0: this.clock, d0: own.now2() }
    // In front of the first piece, so that its first seal is of the head as well.
    this.pen.raw(wrap(this.head, new Uint8Array()))
    this.seedAt = this.onTape = this.clock; this.sow(head.seed); this.mode = 'rec'; this.adopt()
    return this.clock / UNIT
  }
  /** Takes the tape that has to be played. */
  load(raw: Uint8Array): Head { const { head, body } = unwrap(raw); this.head = head; this.tape = body; return head }
  replay(): number { const h = this.head!; this.clock = this.last = h.t0; this.sow(h.seed); this.mode = 'play'; this.adopt(); return h.t0 / UNIT }
  private sow(seed: number) { settle(); this.sim.seed(seed); this.looks.seed(seed) }
  /** The page has said where chance starts in the next run. From here on its time counts. */
  seeded() { this.seedAt = this.onTape }
  /** A new run begins, with its own chance. */
  start(seed: number) { this.sow(seed); this.steps = this.breaks = this.marked = this.seals = 0; this.apart = null; this.began = this.sealedAt = this.clock; this.sown = seed; this.going = true }
  /** A fresh number of our server. One that comes when the run is over does nothing. */
  stir(v: number) { if (this.going) stir(v) }
  /** Time for another seal. */
  get due() { return this.mode === 'rec' && this.clock - this.sealedAt >= SEAL * UNIT }
  /** Closes what was written since the last seal. Only between two frames, because that is where a tape is read. */
  seal(end = false): Seal | null {
    if (this.mode !== 'rec' || this.full) return null
    if (!end) { this.pen.byte(OP.seal); this.pen.uint(this.steps) }
    const sum = sha256(this.pen.since(this.sealed))
    this.sealed = this.pen.n; this.sealedAt = this.clock
    return { n: ++this.seals, t: Math.round((this.onTape - this.seedAt) / UNIT), steps: this.steps, sum }
  }
  /** Nothing of this visit is ever played again, as in a room with others. So chance is the browser's own from here on. */
  free() { this.page.seed(this.dice()) }
  /** A number for whoever has none. */
  dice() { return Math.floor((this.mode === 'off' ? own.random() : this.sim.next()) * 0xffffffff) + 1 }

  /** Called with the browser's time at the start of every frame. Returns the time that the frame has to use. */
  tick(raw: number): number {
    // In a room nothing is written down, and still somebody has to be there.
    if (this.mode === 'off' ? this.onAct : this.mode === 'rec') this.readPads()
    if (this.mode !== 'rec') return raw
    const now = Math.max(this.clock, Math.round(raw * UNIT)), took = now - this.last, more = took - this.step
    if (!this.full) { if (more >= -64 && more < 64) this.pen.byte(more + 64); else { this.pen.byte(OP.frame); this.pen.uint(took) } if (this.written + this.pen.n > LONGEST - 65536) this.full = true }
    this.pass(now)
    return now / UNIT
  }
  private pass(now: number) { this.step = now - this.last; this.last = this.clock = this.onTape = now; this.calls = 0; this.frames++; this.ring() }

  /** Something the game can only know from the browser, like the clock of the sound card. */
  ask(get: () => number): number {
    if (this.mode === 'off') return this.aside(get)
    if (this.mode === 'rec') { const v = this.aside(get); if (!this.full) { this.pen.byte(OP.value); this.pen.num(v) } return v }
    if (this.tape!.peek() !== OP.value) { this.miss(); return NaN }
    this.tape!.byte(); return this.tape!.num()
  }
  /** Whether the keyboard belongs to the game right now. */
  focused() { return this.ask(() => (document.hasFocus() ? 1 : 0)) === 1 }
  /** The engine draws less or more from here on. */
  picture(quality: number, scale: number) { if (this.mode === 'rec' && !this.full) { this.pen.byte(OP.picture); this.pen.byte(quality); this.pen.num(scale) } }
  /** A message of the page. */
  host(m: unknown) { if (this.mode === 'rec' && !this.full) { this.pen.byte(OP.host); this.pen.text(JSON.stringify(m)) } }
  /** After every update of the game. Now and then the score and the state of chance are noted, to see later where two runs part. */
  stepped(score: number) {
    if (this.mode === 'off' || ++this.steps % MARK) return
    const s = this.sim.state
    if (this.mode === 'rec') { if (!this.full) { this.pen.byte(OP.mark); this.pen.int(score - this.marked); this.pen.uint(s) } this.marked = score; return }
    if (this.tape!.peek() !== OP.mark) return this.miss()
    this.tape!.byte()
    this.marked += this.tape!.int()
    if (this.tape!.uint() !== s || this.marked !== score) this.miss()
  }
  private miss() { this.apart ??= Math.round(this.steps / 60) }
  /** A run is over. While somebody plays it returns what was written since the last one. */
  cut(score: number): Uint8Array | null {
    this.going = false
    if (this.mode === 'off') return null
    if (this.mode === 'play') {
      let said = -1
      if (this.tape!.peek() === OP.end) { this.tape!.byte(); said = this.tape!.uint(); if (this.tape!.uint() !== this.steps) this.miss() } else this.miss()
      this.runs.push({ score, said, apart: this.apart, from: Math.round((this.began - this.head!.t0) / UNIT), seed: this.sown, breaks: this.breaks })
      return null
    }
    this.closing = null
    if (this.full) return null
    this.pen.byte(OP.end); this.pen.uint(score); this.pen.uint(this.steps)
    this.closing = this.seal(true)
    this.written += this.pen.n; this.sealed = 0
    return this.pen.take()
  }

  // ---- Events ---------------------------------------------------------------------

  /** True for a press of a person. While a tape is played, for one that was a person's when it was written. */
  trusted(e: Event) { return e.isTrusted || this.real_.has(e) }

  private heard(kind: Kind, e: Event) {
    const real = e.isTrusted || this.mine?.has(e) === true
    if (this.mode === 'play') { if (e.isTrusted && !this.windows(kind, e)) e.stopImmediatePropagation(); return }
    if (!real || this.windows(kind, e)) return
    if (this.onAct) this.act(kind, e)
    if (this.mode === 'rec') this.write(kind, e)
  }
  /** Focus moves between buttons too. Only the window's own is of interest. */
  private windows(kind: Kind, e: Event) { return (kind === 'blur' || kind === 'focus') && e.target !== win }
  private act(kind: Kind, e: Event) {
    if (kind === 'keydown') { if (!(e as KeyboardEvent).repeat) this.onAct!('press', 0) }
    else if (kind === 'pointerdown' || kind === 'wheel') this.onAct!('press', 0)
    else if (kind === 'pointermove') this.onAct!('move', Math.abs((e as PointerEvent).movementX) + Math.abs((e as PointerEvent).movementY))
  }

  private write(kind: Kind, e: Event) {
    const p = this.pen, at = Math.round(e.timeStamp * UNIT), L = this.look
    const mouse = MOUSE.has(kind) || POINTER.has(kind) || kind === 'wheel' ? (e as PointerEvent) : null
    const same = e.target === this.target
    if (this.full) { this.clock = Math.max(this.clock, at); return }
    // A mouse that moves always sends two events with the same content.
    if (kind === 'mousemove' && same && L.at === at && L.type === 0 && dot(mouse!.clientX) === L.x && dot(mouse!.clientY) === L.y && dot(mouse!.movementX) === L.mx && dot(mouse!.movementY) === L.my && mouse!.button <= 0 && mouse!.buttons === L.buttons && modifiers(mouse!) === L.keys && mouse!.detail === 0) { p.byte(OP.twin); this.shape(e, kind, L); return }
    p.byte(OP.event + KINDS.indexOf(kind)); p.int(at - this.clock); this.onTape += Math.max(0, at - this.clock); this.clock = Math.max(this.clock, at)
    this.where(e.target)
    if (mouse) {
      const x = dot(mouse.clientX), y = dot(mouse.clientY), mx = dot(mouse.movementX ?? 0), my = dot(mouse.movementY ?? 0), type = MOUSE.has(kind) || kind === 'wheel' ? 0 : Math.max(0, TYPES.indexOf((mouse.pointerType ?? '') as 'mouse')), id = POINTER.has(kind) ? Math.max(-1, mouse.pointerId ?? -1) : L.id, keys = modifiers(mouse)
      const more = type && kind === 'pointermove' ? (mouse.getCoalescedEvents?.() ?? []).slice(-BUNDLE).map((q): [number, number] => [dot(q.clientX), dot(q.clientY)]) : []
      const other = mouse.button !== L.button || mouse.buttons !== L.buttons || mouse.detail !== L.detail || id !== L.id || type !== L.type || keys !== L.keys
      p.byte((x !== L.x || y !== L.y ? 1 : 0) | (mx || my ? 2 : 0) | (other ? 4 : 0) | (more.length > 1 ? 8 : 0))
      if (x !== L.x || y !== L.y) { p.int(x - L.x); p.int(y - L.y) }
      if (mx || my) { p.int(mx); p.int(my) }
      if (other) { p.int(mouse.button); p.uint(mouse.buttons); p.uint(mouse.detail); p.int(id); p.byte(type); p.byte(keys) }
      if (more.length > 1) { p.byte(more.length); for (const [a, b] of more) { p.int(a - x); p.int(b - y) } }
      Object.assign(L, { x, y, mx, my, button: mouse.button, buttons: mouse.buttons, detail: mouse.detail, id, type, keys, at, more: more.length > 1 ? more : [] })
      if (kind === 'wheel') { const w = e as WheelEvent; p.int(dot(w.deltaX)); p.int(dot(w.deltaY)); p.byte(w.deltaMode); put(e, { deltaX: dot(w.deltaX) / DOT, deltaY: dot(w.deltaY) / DOT }) }
      this.shape(e, kind, L)
      return
    }
    put(e, { timeStamp: at / UNIT })
    if (kind === 'keydown' || kind === 'keyup') { const k = e as KeyboardEvent; this.word(k.code); this.word(k.key); p.byte(modifiers(k) | (k.repeat ? 16 : 0)) }
    else if (kind === 'input' || kind === 'change') { const i = e.target as HTMLInputElement; p.byte(i.checked ? 1 : 0); p.text(String(i.value ?? '').slice(0, 200)) }
    else if (kind === 'resize') { p.uint(innerWidth); p.uint(innerHeight) }
    else if (kind === 'visibilitychange') p.byte(document.hidden ? 1 : 0)
    else if (kind === 'pointerlockchange') p.byte(document.pointerLockElement ? 1 : 0)
  }
  private word(s: string) { const i = this.known.get(s); if (i !== undefined) return this.pen.uint(i + 1); this.known.set(s, this.known.size); this.pen.uint(0); this.pen.text(s.slice(0, 40)) }
  /** The place in the page: the way down from the top, which is the same whenever the same things have happened. */
  private where(t: EventTarget | null) {
    const p = this.pen
    if (t === this.target) return p.byte(0)
    this.target = t
    if (t === win || !t) return p.byte(1)
    if (t === document) return p.byte(2)
    const way: number[] = []
    for (let e = t as Element | null; e && e !== document.documentElement; e = e.parentElement) way.push(e.parentElement ? Array.prototype.indexOf.call(e.parentElement.children, e) : 0)
    p.byte(3); p.uint(way.length); for (const i of way.reverse()) p.uint(i)
  }
  /** Both runs see exactly the same numbers: those that are on the tape. */
  private shape(e: Event, kind: Kind, L: Look) {
    const x = L.x / DOT, y = L.y / DOT
    put(e, { timeStamp: L.at / UNIT, clientX: x, clientY: y, x, y, pageX: x, pageY: y, movementX: L.mx / DOT, movementY: L.my / DOT })
    if (kind === 'pointermove') { const more = L.more.length ? L.more : [[L.x, L.y] as [number, number]]; put(e, { getCoalescedEvents: () => more.map(([a, b]) => ({ clientX: a / DOT, clientY: b / DOT, timeStamp: L.at / UNIT, pointerId: e instanceof PointerEvent ? e.pointerId : 0 })) }) }
  }

  // ---- Gamepad ----------------------------------------------------------------------

  private readPads() {
    let pad: Gamepad | null | undefined = null
    try { pad = own.pads ? [...own.pads()].find((p) => p && p.connected && p.mapping === 'standard') : null } catch { /* not allowed in this frame */ }
    const now = pad ? { axes: [...pad.axes].slice(0, 4).map((v) => Math.round(v * 127)), buttons: [...pad.buttons].slice(0, 20).map((b) => Math.round((b.pressed ? Math.max(b.value, 0.5) : b.value) * 63)) } : null, key = now ? `${now.axes}|${now.buttons}` : ''
    if (key === this.padKey) return
    if (this.onAct && now) {
      if (now.buttons.some((v, i) => v > 22 && (this.pads?.buttons[i] ?? 0) <= 22)) this.onAct('press', 0)
      if (now.axes.some((v, i) => Math.abs(v) > 40 && Math.abs(v - (this.pads?.axes[i] ?? 0)) > 3)) this.onAct('move', 40)
    }
    this.padKey = key; this.showPad(now)
    if (this.full || this.mode !== 'rec') return
    this.pen.byte(OP.pad); this.pen.byte(now ? now.axes.length : 255)
    if (now) { for (const v of now.axes) this.pen.int(v); this.pen.byte(now.buttons.length); for (const v of now.buttons) this.pen.byte(v) }
  }
  private showPad(now: PadNow | null) { this.pads = now; this.shown = now ? [{ connected: true, mapping: 'standard', index: 0, id: 'pad', timestamp: 0, axes: now.axes.map((v) => v / 127), buttons: now.buttons.map((v) => ({ value: v / 63, pressed: v > 22, touched: v > 0 })) } as unknown as Gamepad] : [] }

  // ---- Reading ------------------------------------------------------------------------

  /** The next thing on the tape, or null at its end. */
  next(): Step | null {
    const r = this.tape!
    for (;;) {
      if (r.done) return null
      const op = r.byte()
      if (op < 128 || op === OP.frame) { const now = this.last + (op < 128 ? this.step + op - 64 : r.uint()); if (now < this.last) throw new TapeError('Time goes backwards on the tape'); this.pass(Math.max(this.clock, now)); return { t: 'frame', now: this.last / UNIT } }
      if (op === OP.twin) return this.made('mousemove', { ...this.look, button: 0 })
      if (op === OP.host) { let m: unknown; try { m = JSON.parse(r.text()) } catch { throw new TapeError('A message on the tape cannot be read') } return { t: 'host', m: m as HostToGame } }
      if (op === OP.pad) { const n = r.byte(); if (n === 255) { this.showPad(null); continue } const axes = Array.from({ length: Math.min(4, n) }, () => r.int()); this.showPad({ axes, buttons: Array.from({ length: Math.min(20, r.byte()) }, () => r.byte()) }); continue }
      if (op === OP.picture) return { t: 'picture', quality: Math.min(2, r.byte()), scale: r.num() }
      // These belong to a moment inside a frame. Here they mean that this run has gone another way.
      if (op === OP.value) { r.num(); this.miss(); continue }
      if (op === OP.mark) { this.marked += r.int(); r.uint(); this.miss(); continue }
      if (op === OP.seal) { if (r.uint() !== this.steps) this.miss(); continue }
      if (op === OP.end) { this.miss(); return { t: 'end' } }
      const kind = KINDS[op - OP.event]
      if (!kind) throw new TapeError(`There is something unknown on the tape (${op})`)
      return this.event(kind)
    }
  }
  private event(kind: Kind): Step {
    const r = this.tape!, L = this.look, at = this.clock + r.int()
    this.clock = Math.max(this.clock, at)
    const to = r.byte()
    if (to === 1) this.target = win; else if (to === 2) this.target = document; else if (to === 3) this.target = this.find()
    if (MOUSE.has(kind) || POINTER.has(kind) || kind === 'wheel') {
      const has = r.byte()
      if (has & 1) { L.x += r.int(); L.y += r.int() }
      if (has & 2) { L.mx = r.int(); L.my = r.int() } else L.mx = L.my = 0
      if (has & 4) { L.button = r.int(); L.buttons = r.uint(); L.detail = r.uint(); L.id = r.int(); L.type = Math.min(3, r.byte()); L.keys = r.byte() }
      L.more = has & 8 ? Array.from({ length: Math.min(BUNDLE, r.byte()) }, (): [number, number] => [L.x + r.int(), L.y + r.int()]) : []
      L.at = at
      return this.made(kind, L, kind === 'wheel' ? { deltaX: r.int() / DOT, deltaY: r.int() / DOT, deltaMode: r.byte() } : undefined)
    }
    let e: Event, size: [number, number] | undefined
    if (kind === 'keydown' || kind === 'keyup') { const code = this.heardWord(), key = this.heardWord(), m = r.byte(); e = new KeyboardEvent(kind, { code, key, repeat: !!(m & 16), ctrlKey: !!(m & 1), altKey: !!(m & 2), shiftKey: !!(m & 4), metaKey: !!(m & 8), bubbles: true, cancelable: true, composed: true }) }
    else {
      e = new Event(kind, { bubbles: kind !== 'blur' && kind !== 'focus' && kind !== 'resize', cancelable: false })
      if (kind === 'input' || kind === 'change') { const on = r.byte() === 1, value = r.text(1000), i = this.target as HTMLInputElement; if (i && 'value' in i) { i.checked = on; i.value = value } }
      else if (kind === 'resize') size = [Math.min(16384, r.uint()), Math.min(16384, r.uint())]
      else if (kind === 'visibilitychange') { const on = r.byte() === 1; put(document, { hidden: on, visibilityState: on ? 'hidden' : 'visible' }) }
      else if (kind === 'pointerlockchange') { const on = r.byte() === 1; put(document, { pointerLockElement: on ? document.querySelector('canvas.cg-canvas') : null }) }
    }
    put(e, { timeStamp: at / UNIT })
    return this.give(e, size)
  }
  private made(kind: Kind, L: Look, wheel?: WheelEventInit): Step {
    const init: PointerEventInit = { clientX: L.x / DOT, clientY: L.y / DOT, button: L.button, buttons: L.buttons, detail: L.detail, ctrlKey: !!(L.keys & 1), altKey: !!(L.keys & 2), shiftKey: !!(L.keys & 4), metaKey: !!(L.keys & 8), bubbles: kind !== 'pointerenter' && kind !== 'pointerleave', cancelable: true, composed: true, view: win }
    const e = wheel ? new WheelEvent(kind, { ...init, ...wheel }) : MOUSE.has(kind) ? new MouseEvent(kind, init) : new PointerEvent(kind, { ...init, pointerId: L.id, pointerType: TYPES[L.type]!, isPrimary: true })
    this.shape(e, kind, L)
    return this.give(e)
  }
  private give(e: Event, size?: [number, number]): Step { this.real_.add(e); if (!this.target) { this.miss(); this.target = document.body } return { t: 'event', e, to: this.target, size } }
  private heardWord() { const i = this.tape!.uint(); if (i) return this.words[i - 1] ?? ''; const s = this.tape!.text(200); this.words.push(s); return s }
  private find(): Element | null {
    const n = this.tape!.uint(); let e: Element | null = document.documentElement
    if (n > 200) throw new TapeError('A place on the tape is too deep')
    for (let i = 0; i < n; i++) { const k = this.tape!.uint(); e = e?.children[k] ?? null }
    return e
  }
}

export const tape = new Tape()
