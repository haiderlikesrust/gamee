import { STEP_MS, type Candle } from '@/lib/candles'
import { candleTime, changeText, priceTicks, roundText, tickName, timeEvery, timeTicks, valueText } from './scale'
import { beginOf, columns, firstAt, shown, type Columns, type Mode, type Series } from './series'

// Draws the candles and moves them. Everything that glides is a value that walks to its goal, frame by frame.
// When nothing walks any more there are no frames: a chart that stands still costs nothing.
//
// Places on the time axis are counted in candles from the launch ("slots"), as fractions. right is the slot at the
// right edge of the picture and slot is the width of one candle with its air, in pixels.

export type Kind = 'candles' | 'line'
export interface Look { kind: Kind; mode: Mode; log: boolean }

/** What the cross hair stands on. */
export interface Reading { t: number; /** Null where nobody traded. */ candle: Candle | null; /** The close before it, in SOL, and what a SOL cost then. */ before: number; rate: number }
/** What is in the picture, told when it comes to rest. */
export interface View { from: number; to: number; /** The present price is in the picture. */ now: boolean; /** Highest over lowest price in the picture. */ ratio: number }
export interface Hooks { onRead: (r: Reading | null) => void; onView: (v: View) => void; /** The picture comes near the oldest candle it has. */ onOlder: () => void }

const MIN_SLOT = 2.2, MAX_SLOT = 26, MAX_BODY = 15
/** Widest candles of the first picture, so that a coin with few of them does not leave half of it empty. */
const FEW_SLOT = 24
const TIME_H = 28, TOP = 16
/** How fast a value walks: after this many ms a third of the way is left. */
const TAU = { zoom: 55, pan: 110, range: 95, live: 130, fade: 90 }
const FRICTION = 340
const HOLD_MS = 260
/** Wheel events closer together than this belong to one turn of the wheel. Somebody who is zooming may be slower about it. */
const GESTURE_MS = 200, ZOOMING_MS = 900

type Soft = { o: number; h: number; l: number; c: number; v: number }
type Mark = { a: number; on: boolean; text: string; w: number; strong: boolean }
type Colours = Record<'ink' | 'ink2' | 'ink3' | 'line' | 'up' | 'down' | 'upTag' | 'downTag' | 'surface' | 'bg', string>
/**
 * Up and down, both solid, as everybody who trades knows them. The green is clearly lighter than the red: that is what somebody
 * sees who cannot tell the two colours apart. The green and red of the site are equally light, which is right for words.
 */
const CANDLES = { light: ['#12a374', '#b3271f'], dark: ['#5fdcae', '#de4c43'] } as const

export class ChartEngine {
  private readonly g: CanvasRenderingContext2D
  private w = 0; private h = 0; private dpr = 1
  private font = 'sans-serif'
  private colours!: Colours
  private calm: boolean

  private series: Series | null = null
  private look: Look
  private cols: Columns = columns([], { unit: 'usd', of: 'cap' })
  private ms = 60_000
  private base = 0

  private slot = 10; private slotTo = 10
  private right = 0; private rightTo = 0
  /** The slot that stays under the pointer while the width of a candle changes. */
  private pin: { x: number; i: number } | null = null
  private speed = 0
  /** Nobody has moved or zoomed yet, so a change of size may lay everything out again. */
  private untouched = true

  private lin = { lo: 0, hi: 1, loTo: 0, hiTo: 1 }
  private log = { lo: 0, hi: 1, loTo: 0, hiTo: 1 }
  private logK = 0
  private vol = 1; private volTo = 1
  private axis = 64; private axisTo = 64
  private dim = 1; private dimTo = 1
  private shownK = 0
  private snap = true
  private fresh = true
  private soft = new Map<number, Soft>()
  private ping = 0
  private pricesAt = new Map<number, Mark>()
  private timesAt = new Map<number, Mark>()
  private ratio = 1

  private cross: { t: number; y: number | null; by: 'mouse' | 'touch' | 'keys' } | null = null
  private said = ''
  private viewSaid = ''
  private toldNow = true

  private raf = 0; private last = 0
  private clock: ReturnType<typeof setInterval> | undefined
  private drawnNow = 0
  private readonly undo: (() => void)[] = []

  constructor(private readonly box: HTMLElement, private readonly canvas: HTMLCanvasElement, look: Look, private readonly hooks: Hooks) {
    this.g = canvas.getContext('2d')!
    this.look = look
    this.logK = look.log ? 1 : 0
    const calm = matchMedia('(prefers-reduced-motion: reduce)')
    this.calm = calm.matches
    const onCalm = () => { this.calm = calm.matches; this.wake() }
    calm.addEventListener('change', onCalm)
    this.undo.push(() => calm.removeEventListener('change', onCalm))

    this.dress()
    const theme = new MutationObserver(() => { this.dress(); this.wake() })
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    this.undo.push(() => theme.disconnect())
    void document.fonts?.ready.then(() => { if (this.undo.length) { this.forget(); this.wake() } })

    const size = new ResizeObserver(() => this.measure())
    size.observe(box)
    this.undo.push(() => size.disconnect())
    this.listen()
    // Time goes on without a trade: the flat line grows, a hair at a time.
    this.clock = setInterval(() => {
      if (this.calm || document.visibilityState === 'hidden' || !this.series) return
      if (Math.abs(this.nowAt() - this.drawnNow) * this.slot > 0.2) this.wake()
    }, 1000)
    this.measure()
  }

  destroy() {
    cancelAnimationFrame(this.raf)
    clearInterval(this.clock)
    clearTimeout(this.hold)
    this.undo.splice(0).forEach((f) => f())
  }

  // ---- What the page tells it ----------------------------------------------

  setSeries(s: Series) {
    const old = this.series
    const sameCoin = old && old.step === s.step && old.launchedAt === s.launchedAt
    const was = this.cols, liveWas = old?.live
    // A place somebody dragged to is looked up again in the new step, as long as there are candles for it.
    const middle = old && !sameCoin && old.launchedAt === s.launchedAt && !this.untouched && !this.seesNow() ? this.timeAt(this.right - this.plotW() / this.slot / 2) : null
    this.series = s
    this.cols = columns(s.candles, this.look.mode)
    this.ms = STEP_MS[s.step]
    if (!sameCoin) {
      this.base = Math.floor(s.launchedAt / this.ms) * this.ms
      this.soft.clear()
      this.cross = null
      this.untouched = true
      this.shownK = old ? 0.2 : 0
      this.forget()
      this.layout()
      if (middle !== null && this.cols.n && middle > this.cols.t[0]!) { this.untouched = false; this.right = this.rightTo = this.slotOf(middle) + this.plotW() / this.slot / 2 }
      this.tellCross()
      return this.wake()
    }
    // The newest candles walk to their new values. A new one grows out of its opening price.
    const c = this.cols
    for (let i = Math.max(0, c.n - 3); i < c.n; i++) {
      const t = c.t[i]!
      const j = firstAt(was.t, t)
      const had = j < was.n && was.t[j] === t
      const from = this.soft.get(t) ?? (had ? { o: was.o[j]!, h: was.h[j]!, l: was.l[j]!, c: was.c[j]!, v: was.v[j]! } : { o: c.o[i]!, h: c.o[i]!, l: c.o[i]!, c: c.o[i]!, v: 0 })
      if (from.c !== c.c[i] || from.h !== c.h[i] || from.l !== c.l[i] || from.v !== c.v[i] || from.o !== c.o[i]) this.soft.set(t, from)
    }
    if (liveWas && liveWas[4] !== s.live[4]) this.ping = performance.now()
    // The first trade: from the whole life of the coin the picture goes in to where a candle has its usual width.
    if (!was.n && c.n && this.untouched) this.reset()
    // The present candle was in sight, so it stays in sight.
    const at = this.slotOf(s.live[0]), before = this.slotOf(liveWas![0])
    if (at > before && this.rightTo >= before + 0.5) this.rightTo = Math.max(this.rightTo, this.follow())
    this.tellCross(true)
    this.wake()
  }

  setLook(look: Look) {
    const unit = look.mode.unit !== this.look.mode.unit || look.mode.of !== this.look.mode.of
    this.look = look
    if (unit && this.series) {
      this.cols = columns(this.series.candles, look.mode)
      this.soft.clear()
      this.forget()
      this.snap = true
      this.shownK = 0.35
    }
    this.wake()
  }

  /** Dimmed: what is shown may be old. */
  setDim(on: boolean) { this.dimTo = on ? 0.4 : 1; this.wake() }

  toNow() {
    this.speed = 0
    this.pin = null
    this.rightTo = Math.max(this.follow(), this.home())
    this.wake()
  }

  // ---- Places ---------------------------------------------------------------

  private plotW() { return Math.max(1, this.w - this.axis) }
  private priceBottom() { return this.h - TIME_H - this.volH() - 10 }
  private volH() { return Math.min(76, Math.max(26, (this.h - TIME_H) * 0.15)) }
  private slotOf(t: number) { return (t - this.base) / this.ms }
  private timeAt(slot: number) { return this.base + slot * this.ms }
  private x(slot: number) { return this.plotW() - (this.right - slot) * this.slot }
  private slotAt(x: number) { return this.right - (this.plotW() - x) / this.slot }
  /** Air between the present candle and the scale. */
  private air() { return Math.max(2.5, Math.min(64, this.plotW() * 0.08) / this.slotTo) }
  private follow() { return this.slotOf(this.series!.live[0]) + 1 + this.air() }
  /** Where the candles begin: at the launch, or where older ones of this step are not kept any more. */
  private begin() { return this.slotOf(beginOf(this.series!)) }
  /** The beginning at the left edge. */
  private home() { return this.begin() - 14 / this.slotTo + this.plotW() / this.slotTo }
  /** Where the present is, as a slot. Between candles it is the middle of the open one, like every other candle. */
  private nowAt() {
    const { live, ahead, candles } = this.series!
    if (candles.length) return this.slotOf(live[0]) + 0.5
    return this.slotOf(live[0]) + Math.min(1, Math.max(0, (Date.now() + ahead - live[0]) / this.ms))
  }
  private seesNow() { return !this.series || this.slotOf(this.series.live[0]) + 0.5 <= this.rightTo + 0.01 }

  private y(v: number) {
    const { lin, log, logK: k } = this
    const a = k < 1 ? (v - lin.lo) / (lin.hi - lin.lo) : 0
    const b = k > 0 ? (Math.log(Math.max(v, 1e-300)) - log.lo) / (log.hi - log.lo) : 0
    return TOP + (1 - (a * (1 - k) + b * k)) * (this.priceBottom() - TOP)
  }
  private valueAt(y: number) {
    const f = 1 - (y - TOP) / (this.priceBottom() - TOP)
    return this.logK > 0.5 ? Math.exp(this.log.lo + f * (this.log.hi - this.log.lo)) : this.lin.lo + f * (this.lin.hi - this.lin.lo)
  }

  /** The first picture of a coin: a young one begins at the left and grows to the right, an old one shows its newest part. */
  private layout() {
    const s = this.series
    if (!s || !this.w) return
    const age = this.slotOf(s.live[0]) + 1 - this.begin()
    const wide = this.plotW()
    const usual = this.w < 480 ? 8 : 10
    // Without a single trade there is only the line since the launch, and all of it is shown.
    const slots = s.candles.length ? age + 2.5 : Math.max(age * 1.35, 1_800_000 / this.ms)
    this.slot = this.slotTo = Math.min(s.candles.length ? FEW_SLOT : MAX_SLOT, Math.max(s.candles.length ? usual : 0.02, (wide - 14) / slots))
    this.right = this.rightTo = Math.max(this.follow(), this.home())
    this.speed = 0
    this.pin = null
    this.snap = true
  }

  private bounds(): [number, number] {
    const s = this.series!, wide = this.plotW() / this.slot
    const first = s.more ? this.slotOf(s.candles[0]?.[0] ?? s.live[0]) : this.begin()
    const max = Math.max(this.slotOf(s.live[0]) + 1 + wide * 0.55, this.home())
    return [Math.min(first + wide * 0.4, max), max]
  }

  private measure() {
    const r = this.box.getBoundingClientRect()
    const w = Math.round(r.width), h = Math.round(r.height), dpr = Math.min(3, window.devicePixelRatio || 1)
    if (!w || !h || (w === this.w && h === this.h && dpr === this.dpr)) return
    this.w = w; this.h = h; this.dpr = dpr
    this.canvas.width = Math.round(w * dpr)
    this.canvas.height = Math.round(h * dpr)
    if (this.untouched) this.layout()
    this.snap = true
    // A canvas is empty after a change of its size. Drawing in the same moment keeps it from blinking.
    this.frame(performance.now())
  }

  private dress() {
    const s = getComputedStyle(this.box)
    const v = (n: string) => s.getPropertyValue(n).trim()
    const dark = this.dark(), [up, down] = CANDLES[dark ? 'dark' : 'light']
    // White words need a darker green under them.
    this.colours = { ink: v('--ink'), ink2: v('--ink-2'), ink3: v('--ink-3'), line: v('--line'), up, down, upTag: dark ? up : v('--up'), downTag: down, surface: v('--surface'), bg: v('--bg') }
    this.font = s.fontFamily
  }
  private forget() { this.pricesAt.clear(); this.timesAt.clear(); this.axisTo = 0; this.fresh = true }

  // ---- Moving ---------------------------------------------------------------

  private wake() {
    if (this.raf || !this.undo.length) return
    this.last = 0
    this.raf = requestAnimationFrame(this.frame)
  }

  /** One step towards a goal. Returns the goal itself once the rest cannot be seen. */
  private walk(from: number, to: number, tau: number, dt: number, eps: number) {
    if (this.calm || Math.abs(to - from) <= eps) return to
    return from + (to - from) * (1 - Math.exp(-dt / tau))
  }

  private frame = (now: number) => {
    this.raf = 0
    const s = this.series
    if (!s || !this.w) return
    const dt = this.last ? Math.min(64, Math.max(1, now - this.last)) : 16
    this.last = now
    let busy = false

    if (this.axisTo && this.axis !== this.axisTo) {
      const keep = this.w - this.axis
      this.axis = this.snap ? this.axisTo : this.walk(this.axis, this.axisTo, TAU.range, dt, 0.4)
      if (this.untouched && this.snap) this.layout()
      else if (this.pin) this.pin.x += this.w - this.axis - keep
      busy = true
    }

    // Zooming keeps the slot under the pointer where it is.
    if (this.slot !== this.slotTo) {
      this.slot = this.walk(this.slot, this.slotTo, TAU.zoom, dt, this.slotTo * 0.0015)
      if (this.pin) this.right = this.rightTo = this.pin.i + (this.plotW() - this.pin.x) / this.slot
      busy = true
    } else if (this.pin && this.mode !== 'pinch') this.pin = null

    const [min, max] = this.bounds()
    if (this.speed) {
      this.right += (this.speed * dt) / this.slot
      this.speed *= Math.exp(-dt / FRICTION)
      this.rightTo = this.right
      if (Math.abs(this.speed) < 0.025 || this.right < min || this.right > max || this.calm) this.speed = 0
      busy = true
    }
    if (this.mode !== 'drag' && this.mode !== 'pinch' && !this.speed && !this.pin) {
      this.rightTo = Math.min(max, Math.max(min, this.rightTo))
      if (this.right !== this.rightTo) { this.right = this.walk(this.right, this.rightTo, TAU.pan, dt, 0.15 / this.slot); busy = true }
    }

    this.goals()
    const r = this.snap ? 0 : dt
    for (const a of [this.lin, this.log]) {
      const eps = (a.hiTo - a.loTo) * 0.0008
      const lo = r ? this.walk(a.lo, a.loTo, TAU.range, r, eps) : a.loTo, hi = r ? this.walk(a.hi, a.hiTo, TAU.range, r, eps) : a.hiTo
      if (lo !== a.lo || hi !== a.hi) busy = true
      a.lo = lo; a.hi = hi
    }
    const vol = r ? this.walk(this.vol, this.volTo, TAU.range, r, this.volTo * 0.002) : this.volTo
    if (vol !== this.vol) { this.vol = vol; busy = true }
    const k = this.look.log ? 1 : 0
    if (this.logK !== k) { this.logK = this.walk(this.logK, k, TAU.pan, dt, 0.002); busy = true }
    if (this.dim !== this.dimTo) { this.dim = this.walk(this.dim, this.dimTo, TAU.pan, dt, 0.01); busy = true }
    if (this.shownK !== 1) { this.shownK = this.walk(this.shownK, 1, TAU.pan, dt, 0.01); busy = true }
    this.snap = false

    for (const [t, a] of this.soft) {
      const i = firstAt(this.cols.t, t)
      if (this.cols.t[i] !== t) { this.soft.delete(t); continue }
      const c = this.cols, e = (this.lin.hi - this.lin.lo) * 0.0006
      a.o = this.walk(a.o, c.o[i]!, TAU.live, dt, e); a.h = this.walk(a.h, c.h[i]!, TAU.live, dt, e); a.l = this.walk(a.l, c.l[i]!, TAU.live, dt, e)
      a.c = this.walk(a.c, c.c[i]!, TAU.live, dt, e); a.v = this.walk(a.v, c.v[i]!, TAU.live, dt, this.vol * 0.002)
      if (a.o === c.o[i] && a.h === c.h[i] && a.l === c.l[i] && a.c === c.c[i] && a.v === c.v[i]) this.soft.delete(t)
      busy = true
    }
    if (this.ping) { if (this.calm || now - this.ping > 800) this.ping = 0; else busy = true }

    if (this.draw(now, dt)) busy = true
    // Only the labels say how wide the scale has to be. The first picture is made again at once, so that nobody sees it move.
    if (this.fresh) {
      this.fresh = false
      if (this.axis !== this.axisTo) {
        this.axis = this.axisTo
        if (this.untouched) this.layout()
        this.goals()
        for (const a of [this.lin, this.log]) { a.lo = a.loTo; a.hi = a.hiTo }
        this.vol = this.volTo
        this.snap = false
        this.pricesAt.clear(); this.timesAt.clear()
        if (this.draw(now, dt)) busy = true
      }
    }
    if (s.more && this.slotAt(0) - (this.plotW() / this.slot) * 1.2 < this.slotOf(s.candles[0]?.[0] ?? s.live[0])) this.hooks.onOlder()
    // The page hears of the picture once it stands still, and at once when the present price comes or goes.
    if (!busy || this.seesNow() !== this.toldNow) this.tellView()
    if (busy) this.raf = requestAnimationFrame(this.frame)
    else this.last = 0
  }

  /** The highest and lowest price in the picture, and the scale that shows them well. */
  private goals() {
    const s = this.series!, c = this.cols
    const from = this.slotAt(0), to = this.right
    const a = firstAt(c.t, this.timeAt(Math.floor(from))), b = firstAt(c.t, this.timeAt(to))
    let lo = Infinity, hi = -Infinity, vol = 0
    for (let i = a; i < b; i++) {
      if (c.h[i]! > hi) hi = c.h[i]!
      if (c.l[i]! < lo) lo = c.l[i]!
      if (c.v[i]! > vol) vol = c.v[i]!
    }
    const add = (v: number) => { if (v < lo) lo = v; if (v > hi) hi = v }
    // The flat line that comes in from the left, and the present price.
    if (a > 0 && c.t[a] !== this.timeAt(Math.floor(from))) add(c.c[a - 1]!)
    if (a === 0 && !s.more && this.begin() >= from - 1) add(c.n ? c.o[0]! : this.now())
    if (this.slotOf(s.live[0]) <= to) add(this.now())
    if (!(hi >= lo)) { lo = hi = this.now() }
    const n = b - a
    this.ratio = hi / lo
    // Without a trade the line lies low, because that is where a coin starts. A few candles do not fill the whole height.
    const least = n ? 0.05 + 0.3 * Math.exp(-(n - 1) / 5) : 0.05
    let l0 = lo, h0 = hi
    if (!c.n) { l0 = lo * 0.82; h0 = hi * 1.6 }
    else if (h0 - l0 < h0 * least) { const more = h0 * least - (h0 - l0); l0 -= more * 0.4; h0 += more * 0.6 }
    // The bonding line comes into the picture once it is near.
    const bond = s.bond === null ? 0 : shown(s.bond, s.live[5], this.look.mode)
    const span = h0 - l0
    if (bond > h0 && bond < h0 + span * 0.5) h0 = bond + span * 0.02
    this.lin.loTo = Math.max(0, l0 - (h0 - l0) * 0.05)
    this.lin.hiTo = h0 + (h0 - l0) * 0.08
    const a0 = Math.log(l0), b0 = Math.log(h0)
    this.log.loTo = a0 - (b0 - a0) * 0.05
    this.log.hiTo = b0 + (b0 - a0) * 0.08
    this.volTo = vol || this.volTo || 1
  }

  private now() { const l = this.series!.live; return shown(l[4], l[5], this.look.mode) }

  // ---- Drawing --------------------------------------------------------------

  /** Returns true while a label is still coming or going. */
  private draw(now: number, dt: number): boolean {
    const { g, w, h, dpr, colours: K, series: s, cols: c } = this
    if (!s) return false
    let busy = false
    const plot = this.plotW(), bottom = this.priceBottom(), floor = h - TIME_H
    const px = (v: number) => Math.round(v * dpr) / dpr
    const hair = Math.max(1, Math.floor(dpr * 0.7)) / dpr
    const small = w < 480
    const size = small ? 11.5 : 12.5
    const plain = `500 ${size}px ${this.font}`, bold = `650 ${size}px ${this.font}`
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, w, h)
    g.lineCap = 'butt'
    g.textBaseline = 'middle'
    const mode = this.look.mode
    const nowV = this.now()
    const soft = this.soft.get(s.live[0])
    const nowY = this.y(soft?.c ?? nowV)
    const liveOn = this.slotOf(s.live[0]) <= this.right

    // ---- The scale on the right ----
    const logOn = this.logK > 0.5
    const lo = this.valueAt(bottom), hi = this.valueAt(TOP)
    const want = Math.max(2, Math.floor((bottom - TOP) / (small ? 46 : 62)))
    const ticks = priceTicks(Math.max(0, lo), hi, want, logOn)
    const apart = ticks.length > 1 ? ticks[1]! - ticks[0]! : hi - lo
    const { pricesAt, timesAt } = this
    for (const m of pricesAt.values()) m.on = false
    let lastY = Infinity
    const firstPrices = this.calm || !pricesAt.size, firstTimes = this.calm || !timesAt.size
    for (const v of ticks) {
      const y = this.y(v)
      if (lastY - y < 24) continue
      lastY = y
      let m = pricesAt.get(v)
      if (!m) { g.font = plain; const text = valueText(v, mode, apart); pricesAt.set(v, m = { a: firstPrices ? 1 : 0, on: true, text, w: g.measureText(text).width, strong: false }) }
      m.on = true
    }
    g.font = plain
    g.textAlign = 'left'
    let widest = 0
    for (const [v, m] of pricesAt) {
      m.a = this.walk(m.a, m.on ? 1 : 0, TAU.fade, dt, 0.02)
      if (m.a === 0) { pricesAt.delete(v); continue }
      if (m.a !== 1) busy = true
      const y = this.y(v)
      if (y < TOP - 8 || y > bottom + 6) continue
      g.globalAlpha = m.a
      g.fillStyle = K.line
      g.fillRect(0, px(y), plot, hair)
      if (m.on && m.w > widest) widest = m.w
      // The label of the present price needs the place.
      g.globalAlpha = m.a * (liveOn ? Math.min(1, Math.max(0, (Math.abs(y - nowY) - 16) / 5)) : 1)
      g.fillStyle = K.ink3
      g.fillText(m.text, plot + 9, y + 0.5)
    }

    // ---- The times below ----
    const utc = this.ms >= 86_400_000
    const from = this.slotAt(-30), to = this.slotAt(plot + 30)
    const every = timeEvery(this.ms / this.slot, small ? 62 : 86, this.ms)
    for (const m of timesAt.values()) m.on = false
    // A time stands under the middle of the candle that begins then.
    for (const t of timeTicks(this.timeAt(from - 0.5), this.timeAt(to - 0.5), every, utc)) {
      let m = timesAt.get(t)
      if (!m) { const text = tickName(t, utc); const strong = !utc && !text.includes(':'); g.font = strong ? bold : plain; timesAt.set(t, m = { a: firstTimes ? 1 : 0, on: true, text, w: g.measureText(text).width, strong }) }
      m.on = true
    }
    // The label of the cross hair needs the place.
    const crossSlot = this.cross ? Math.round(this.slotOf(this.cross.t)) : null
    const crossX = crossSlot === null ? null : this.x(crossSlot + 0.5)
    g.textAlign = 'center'
    for (const [t, m] of timesAt) {
      m.a = this.walk(m.a, m.on ? 1 : 0, TAU.fade, dt, 0.02)
      const x = this.x(this.slotOf(t) + 0.5)
      if (m.a === 0 || x < -120 || x > plot + 120) { timesAt.delete(t); continue }
      if (m.a !== 1) busy = true
      // Fades at the edges instead of being cut.
      const edge = Math.min(1, Math.max(0, Math.min(x - m.w / 2, plot - x - m.w / 2 + 6) / 14))
      if (!edge || (crossX !== null && Math.abs(crossX - x) < m.w / 2 + 52)) continue
      g.globalAlpha = m.a * edge
      g.font = m.strong ? bold : plain
      g.fillStyle = m.strong ? K.ink2 : K.ink3
      g.fillText(m.text, x, floor + TIME_H / 2 + 2)
    }

    // ---- Everything that belongs to the candles is cut at the scale ----
    g.save()
    g.beginPath()
    g.rect(0, 0, plot, floor)
    g.clip()
    const alpha = this.dim * this.shownK

    if (crossSlot !== null && this.slot >= 4 && this.look.kind === 'candles') {
      g.globalAlpha = 0.05
      g.fillStyle = K.ink
      g.beginPath()
      g.roundRect(this.x(crossSlot), 0, this.slot, floor, 4)
      g.fill()
    }

    // The bonding line, under the candles.
    const bond = s.bond === null ? 0 : shown(s.bond, s.live[5], mode)
    if (bond > lo && bond <= hi * 1.0001) {
      const y = px(this.y(bond))
      g.globalAlpha = 0.75
      g.strokeStyle = K.ink2
      g.lineWidth = 1.5
      g.setLineDash([6, 4])
      g.beginPath(); g.moveTo(0, y); g.lineTo(plot, y); g.stroke()
      g.setLineDash([])
      g.font = bold
      g.textAlign = 'left'
      const text = `Bonds at ${roundText(bond, mode)}`
      const tw = g.measureText(text).width
      g.globalAlpha = 1
      g.fillStyle = K.surface
      g.fillRect(8, y - 9, tw + 12, 18)
      g.fillStyle = K.ink2
      g.fillText(text, 14, y + 0.5)
    } else if (bond > hi && c.n && liveOn) {
      // Too far up for this picture. The way there is what people ask about first, so it stands at the top edge.
      g.globalAlpha = 1
      g.strokeStyle = g.fillStyle = K.ink3
      g.lineWidth = 1.5
      g.lineCap = g.lineJoin = 'round'
      g.beginPath(); g.moveTo(5, 13.5); g.lineTo(5, 4.5); g.moveTo(1.5, 8); g.lineTo(5, 4.5); g.lineTo(8.5, 8); g.stroke()
      g.lineCap = 'butt'
      g.font = plain
      g.textAlign = 'left'
      const goal = `Bonds at ${roundText(bond, mode)}`, way = `${goal}, ${changeText(nowV, bond)}`
      // As much of it as a phone has room for.
      g.fillText([`${way} from here`, way].find((t) => 15 + g.measureText(t).width <= plot) ?? goal, 15, 9.5)
    }

    const a = Math.max(0, firstAt(c.t, this.timeAt(Math.floor(this.slotAt(0)) - 1)) - 1)
    const b = Math.min(c.n, firstAt(c.t, this.timeAt(this.right + 1)) + 1)
    const nowX = this.x(this.nowAt())
    this.drawnNow = this.nowAt()
    const liveSlot = this.slotOf(s.live[0])
    const idle = !c.n || c.t[c.n - 1] !== s.live[0]
    const line = this.look.kind === 'line'
    const val = (i: number) => this.soft.get(c.t[i]!)

    // ---- Volume ----
    let bw = Math.max(1, Math.round(Math.min(MAX_BODY, this.slot * 0.68) * dpr))
    const ww = Math.max(1, Math.round(1.15 * dpr))
    if (bw > ww && (bw - ww) % 2) bw -= 1
    bw = Math.max(bw, ww)
    const body = bw / dpr, wick = ww / dpr
    const left = (slot: number) => Math.round(this.x(slot + 0.5) * dpr - bw / 2) / dpr
    const volH = this.volH()
    const rise = [new Path2D(), new Path2D()] as const
    for (let i = a; i < b; i++) {
      const q = val(i), v = q?.v ?? c.v[i]!
      if (!(v > 0)) continue
      const tall = Math.max(1.5, (v / this.vol) * volH)
      const p = rise[(q?.c ?? c.c[i]!) >= (q?.o ?? c.o[i]!) ? 0 : 1]
      const x = left(this.slotOf(c.t[i]!))
      if (body >= 4) p.roundRect(x, floor - tall, body, tall, [Math.min(2.5, tall), Math.min(2.5, tall), 0, 0])
      else p.rect(x, floor - tall, body, tall)
    }
    g.globalAlpha = alpha * 0.26
    g.fillStyle = K.up; g.fill(rise[0])
    g.fillStyle = K.down; g.fill(rise[1])

    // ---- Where nobody traded: a thin line at the last close ----
    const calmLine = new Path2D()
    const strip = (x0: number, y0: number, x1: number, y1: number) => { if (x1 > x0) { calmLine.moveTo(x0, y0); calmLine.lineTo(x1, y1) } }
    const half = Math.max(this.slot / 2, body / 2)
    if (!line) {
      for (let i = a; i < b; i++) {
        const end = i + 1 < c.n ? this.slotOf(c.t[i + 1]!) : liveSlot
        const at = this.slotOf(c.t[i]!)
        if (i + 1 < c.n ? end - at > 1 : idle) {
          const y0 = this.y(val(i)?.c ?? c.c[i]!)
          if (i + 1 < c.n) strip(this.x(at + 0.5) + half, y0, this.x(end + 0.5) - half, y0)
          else {
            strip(this.x(at + 0.5) + half, y0, nowX, y0)
            // Nobody traded since, but a SOL costs something else by now, and so the coin does in dollars.
            if (Math.abs(nowY - y0) > 1) { calmLine.moveTo(nowX, y0); calmLine.lineTo(nowX, nowY) }
          }
        }
      }
    }
    if (a === 0 && !s.more) {
      // From the launch to the first trade.
      const x0 = this.x(this.begin())
      if (c.n) strip(x0, this.y(c.o[0]!), this.x(this.slotOf(c.t[0]!) + 0.5) - half, this.y(c.o[0]!))
      else strip(x0, nowY, nowX, nowY)
    }
    g.globalAlpha = alpha * (c.n ? 0.55 : 0.9)
    g.strokeStyle = c.n ? K.ink3 : K.ink
    g.lineWidth = c.n ? 1.25 : 2
    g.lineCap = 'round'
    g.stroke(calmLine)
    g.lineCap = 'butt'

    if (line && c.n) this.drawLine(a, b, alpha, bottom, nowX, nowY, idle)
    else if (c.n) {
      // ---- Candles ----
      const parts = [new Path2D(), new Path2D()] as const
      for (let i = a; i < b; i++) {
        const q = val(i)
        const o = q?.o ?? c.o[i]!, cl = q?.c ?? c.c[i]!
        const p = parts[cl >= o ? 0 : 1]
        const x = left(this.slotOf(c.t[i]!)), wx = x + (body - wick) / 2
        const yo = this.y(o), yc = this.y(cl), yh = this.y(q?.h ?? c.h[i]!), yl = this.y(q?.l ?? c.l[i]!)
        let y0 = Math.min(yo, yc), y1 = Math.max(yo, yc)
        if (y1 - y0 < 2) { const mid = (y0 + y1) / 2; y0 = mid - 1; y1 = mid + 1 }
        if (y0 - yh > 0.5) p.rect(wx, yh, wick, y0 - yh)
        if (yl - y1 > 0.5) p.rect(wx, y1, wick, yl - y1)
        const r = Math.min(3.5, body * 0.28, (y1 - y0) / 2)
        if (r < 1) p.rect(x, y0, body, y1 - y0)
        else p.roundRect(x, y0, body, y1 - y0, r)
      }
      g.globalAlpha = alpha
      g.fillStyle = K.up; g.fill(parts[0])
      g.fillStyle = K.down; g.fill(parts[1])
    }

    // ---- The beginning ----
    if (!s.more) {
      const x = this.x(this.begin()), y = c.n ? this.y(c.o[0]!) : nowY
      g.globalAlpha = alpha
      g.font = plain
      g.fillStyle = K.ink3
      if (!c.n && s.since === null && x > -40 && x < plot) {
        g.fillStyle = K.surface; g.beginPath(); g.arc(x, y, 5.5, 0, 7); g.fill()
        g.fillStyle = K.ink; g.beginPath(); g.arc(x, y, 3.5, 0, 7); g.fill()
        g.fillStyle = K.ink3
        g.textAlign = 'left'
        g.fillText('Launch', Math.max(4, x - 3), y + 18)
      } else if (c.n && x < plot) {
        // Said beside the first candle, once there is room for it.
        const text = s.since === null ? 'Launch' : `Earlier: ${this.ms < 900_000 ? '15m' : '1h'} or longer`
        g.textAlign = 'right'
        if (x > g.measureText(text).width + 14) g.fillText(text, x - 8, y)
      }
    }

    // ---- The present price ----
    const last = c.n - 1
    const rising = c.n > 0 && (soft?.c ?? c.c[last]!) >= c.o[last]!
    const colour = !c.n ? K.ink : rising ? K.up : K.down
    const liveX = idle ? nowX : this.x(liveSlot + 0.5)
    if (liveOn) {
      g.globalAlpha = alpha * 0.7
      g.strokeStyle = colour
      g.lineWidth = 1
      g.setLineDash([2, 4])
      g.beginPath(); g.moveTo(Math.max(0, liveX + (idle ? 6 : half)), px(nowY) + 0.5 / dpr); g.lineTo(plot, px(nowY) + 0.5 / dpr); g.stroke()
      g.setLineDash([])
      if (idle || line) {
        g.globalAlpha = alpha
        const r = line || !c.n ? 4.5 : Math.min(4.5, Math.max(2.5, half * 0.7))
        g.fillStyle = K.surface; g.beginPath(); g.arc(liveX, nowY, r + (r > 4 ? 2 : 1), 0, 7); g.fill()
        g.fillStyle = line || !c.n ? K.ink : colour; g.beginPath(); g.arc(liveX, nowY, r, 0, 7); g.fill()
      }
      if (this.ping) {
        // The time of a frame can lie a moment before the trade that asked for it.
        const k = Math.min(1, Math.max(0, (now - this.ping) / 800))
        g.globalAlpha = alpha * (1 - k) * 0.55
        g.strokeStyle = colour
        g.lineWidth = 2
        g.beginPath(); g.arc(liveX, nowY, 5 + 15 * (1 - (1 - k) ** 3), 0, 7); g.stroke()
      }
    }
    g.restore()

    // ---- Labels on the scale ----
    g.globalAlpha = 1
    if (liveOn) {
      g.globalAlpha = 0.45 + 0.55 * this.dim
      const tw = this.pill(valueText(soft?.c ?? nowV, mode, apart / 40), plot + 3, Math.min(bottom, Math.max(TOP - 4, nowY)), !c.n ? K.ink : rising ? K.upTag : K.downTag, c.n ? (this.dark() ? K.bg : '#ffffff') : K.bg, bold)
      if (tw > widest) widest = tw
    }
    this.axisTo = Math.max(this.axisTo, Math.ceil((widest + 22) / 4) * 4)
    if (this.axisTo !== this.axis) busy = true

    // ---- The cross hair ----
    if (this.cross && crossSlot !== null) {
      const x = this.x(crossSlot + 0.5)
      const at = this.readingAt(crossSlot)
      const closeY = at ? this.y(shown(at.candle ? at.candle[4] : at.before, at.candle?.[5] ?? at.rate, mode)) : nowY
      const y = this.cross.y ?? closeY
      if (x >= 0 && x <= plot) {
        g.globalAlpha = 0.55
        g.strokeStyle = K.ink3
        g.lineWidth = 1
        g.beginPath(); g.moveTo(px(x) + 0.5 / dpr, 0); g.lineTo(px(x) + 0.5 / dpr, floor); g.stroke()
        if (y < bottom + 4) { g.setLineDash([3, 4]); g.beginPath(); g.moveTo(0, px(y) + 0.5 / dpr); g.lineTo(plot, px(y) + 0.5 / dpr); g.stroke(); g.setLineDash([]) }
        g.globalAlpha = 1
        if (line) { g.fillStyle = K.surface; g.beginPath(); g.arc(x, closeY, 6.5, 0, 7); g.fill(); g.fillStyle = K.ink; g.beginPath(); g.arc(x, closeY, 4.5, 0, 7); g.fill() }
        if (y < bottom + 4) this.pill(valueText(this.valueAt(y), mode, apart / 40), plot + 3, y, K.ink, K.bg, bold)
        const text = candleTime(this.timeAt(crossSlot), this.ms)
        g.font = bold
        const tw = g.measureText(text).width + 16
        this.pill(text, Math.min(plot - tw, Math.max(0, x - tw / 2)), floor + TIME_H / 2 + 2, K.ink, K.bg, bold)
      }
    }
    return busy
  }

  private drawLine(a: number, b: number, alpha: number, bottom: number, nowX: number, nowY: number, idle: boolean) {
    const { g, cols: c, colours: K, series: s } = this
    const path = new Path2D()
    let x0 = 0, x1 = 0
    const start = a === 0 && !s!.more
    if (start) { x0 = this.x(this.begin()); path.moveTo(x0, this.y(c.o[0]!)) }
    for (let i = a; i < b; i++) {
      const at = this.slotOf(c.t[i]!), x = this.x(at + 0.5), y = this.y(this.soft.get(c.t[i]!)?.c ?? c.c[i]!)
      // The price holds until the next trade.
      if (i > 0 && at - this.slotOf(c.t[i - 1]!) > 1 || (start && i === 0)) path.lineTo(this.x(at), this.y(i > 0 ? c.c[i - 1]! : c.o[i]!))
      if (i === a && !start) { path.moveTo(x, y); x0 = x } else path.lineTo(x, y)
      x1 = x
    }
    if (b === c.n && idle) { path.lineTo(nowX, this.y(c.c[c.n - 1]!)); path.lineTo(nowX, nowY); x1 = nowX }
    const area = new Path2D(path)
    area.lineTo(x1, bottom + 6); area.lineTo(x0, bottom + 6); area.closePath()
    const wash = g.createLinearGradient(0, TOP, 0, bottom + 6)
    wash.addColorStop(0, K.ink); wash.addColorStop(1, 'transparent')
    g.globalAlpha = alpha * 0.11
    g.fillStyle = wash
    g.fill(area)
    g.globalAlpha = alpha
    g.strokeStyle = K.ink
    g.lineWidth = 2
    g.lineJoin = 'round'
    g.lineCap = 'round'
    g.stroke(path)
    g.lineCap = 'butt'
  }

  private dark() { return document.documentElement.dataset.theme === 'dark' }

  /** A label with a ground. Returns the width of its text. */
  private pill(text: string, x: number, y: number, ground: string, ink: string, font: string): number {
    const g = this.g
    g.font = font
    g.textAlign = 'left'
    const tw = g.measureText(text).width
    // A thin ring in the colour of the ground keeps two labels apart that lie on each other.
    g.fillStyle = this.colours.surface
    g.beginPath()
    g.roundRect(x - 1.5, y - 12.5, tw + 19, 25, 8.5)
    g.fill()
    g.fillStyle = ground
    g.beginPath()
    g.roundRect(x, y - 11, tw + 16, 22, 7)
    g.fill()
    g.fillStyle = ink
    g.fillText(text, x + 8, y + 0.5)
    return tw
  }

  // ---- What it tells the page -----------------------------------------------

  private readingAt(slot: number): Reading | null {
    const s = this.series
    if (!s) return null
    const t = this.timeAt(slot)
    const c = this.cols, i = firstAt(c.t, t)
    const hit = i < c.n && c.t[i] === t ? s.candles[i]! : null
    const was = i > 0 ? s.candles[i - 1]! : null
    return { t, candle: hit, before: was ? was[4] : hit?.[1] ?? s.candles[0]?.[1] ?? s.live[4], rate: was ? was[5] : hit?.[5] ?? s.candles[0]?.[5] ?? s.live[5] }
  }

  private tellCross(again = false) {
    const r = this.cross ? this.readingAt(Math.round(this.slotOf(this.cross.t))) : null
    const key = r ? `${r.t}|${r.candle?.join() ?? ''}` : ''
    if (!again && key === this.said) return
    if (again && key === this.said) return
    this.said = key
    this.hooks.onRead(r)
  }

  private tellView() {
    const s = this.series
    if (!s) return
    const v: View = { from: Math.round(this.timeAt(this.slotAt(0))), to: Math.round(this.timeAt(this.right)), now: this.seesNow(), ratio: Math.round(this.ratio * 10) / 10 }
    this.toldNow = v.now
    const key = `${Math.floor(v.from / this.ms)}|${Math.floor(v.to / this.ms)}|${v.now}|${v.ratio}|${s.step}`
    if (key === this.viewSaid) return
    this.viewSaid = key
    this.hooks.onView(v)
  }

  // ---- Hands ----------------------------------------------------------------

  private readonly fingers = new Map<number, { x: number; y: number }>()
  private mode: 'none' | 'press' | 'drag' | 'read' | 'pinch' = 'none'
  private from = { x: 0, y: 0, at: 0 }
  private trail: { x: number; at: number }[] = []
  private hold: ReturnType<typeof setTimeout> | undefined
  private pinch = { a: 0, b: 0 }
  private wheelAt = 0; private wheelMine = false

  private setCross(x: number, y: number | null, by: 'mouse' | 'touch' | 'keys') {
    if (!this.series) return
    const slot = this.look.kind === 'line' ? this.slotAt(x) - 0.5 : Math.floor(this.slotAt(x))
    const first = Math.floor(this.series.more ? this.slotOf(this.series.candles[0]?.[0] ?? this.series.launchedAt) : this.begin()), last = Math.round(this.slotOf(this.series.live[0]))
    const at = Math.min(last, Math.max(first, Math.round(slot)))
    this.cross = { t: this.timeAt(at), y, by }
    this.tellCross()
    this.wake()
  }
  private hideCross() { if (!this.cross) return; this.cross = null; this.tellCross(); this.wake() }

  private pan(dx: number) {
    const [min, max] = this.bounds()
    // Beyond the first and the last candle it pulls back like a rubber band.
    const out = (this.right < min && dx > 0) || (this.right > max && dx < 0)
    this.right -= (dx / this.slot) * (out ? 0.3 : 1)
    this.rightTo = this.right
    this.untouched = false
    this.wake()
  }

  private zoomBy(factor: number, x: number) {
    if (!this.series) return
    const least = this.least()
    const to = Math.min(MAX_SLOT, Math.max(least, this.slotTo * factor))
    if (to === this.slotTo) return
    this.speed = 0
    // The pin is taken where the pointer is now, also in the middle of an earlier zoom.
    if (!this.pin || Math.abs(this.pin.x - x) > 1) this.pin = { x, i: this.slotAt(x) }
    this.slotTo = to
    this.untouched = false
    this.wake()
  }
  /** Zooming out ends when the whole life of the coin is in the picture. */
  private least() {
    const s = this.series!
    const all = (this.plotW() * 0.8) / Math.max(1, this.slotOf(s.live[0]) + 1 - this.begin())
    return Math.min(s.candles.length ? 8 : MAX_SLOT, Math.max(s.candles.length ? MIN_SLOT : 0.02, all))
  }

  private listen() {
    const el = this.box
    const on = <K extends keyof HTMLElementEventMap>(type: K, f: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions) => { el.addEventListener(type, f, o); this.undo.push(() => el.removeEventListener(type, f, o)) }
    const place = (e: { clientX: number; clientY: number }) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } }

    on('pointerdown', (e) => {
      if (!this.series || (e.pointerType === 'mouse' && e.button !== 0) || (e.target as Element).closest('button, a')) return
      const p = place(e)
      this.fingers.set(e.pointerId, p)
      this.speed = 0
      this.pin = null
      this.slotTo = this.slot
      this.rightTo = this.right
      clearTimeout(this.hold)
      if (this.fingers.size === 2) {
        const [a, b] = [...this.fingers.values()] as [typeof p, typeof p]
        this.pinch = { a: this.slotAt(a.x), b: this.slotAt(b.x) }
        this.mode = 'pinch'
        this.hideCross()
        return
      }
      if (this.fingers.size > 2) return
      try { el.setPointerCapture(e.pointerId) } catch { /* the finger is already gone */ }
      this.mode = 'press'
      this.from = { ...p, at: e.timeStamp }
      this.trail = [{ x: p.x, at: e.timeStamp }]
      if (e.pointerType !== 'mouse') this.hold = setTimeout(() => { if (this.mode === 'press') { this.mode = 'read'; this.setCross(p.x, p.y, 'touch') } }, HOLD_MS)
    })

    on('pointermove', (e) => {
      const p = place(e)
      const finger = this.fingers.get(e.pointerId)
      if (!finger) { if (e.pointerType === 'mouse') this.setCross(p.x, p.y, 'mouse'); return }
      const dx = p.x - finger.x
      finger.x = p.x; finger.y = p.y
      if (this.mode === 'pinch') {
        const [a, b] = [...this.fingers.values()]
        if (!a || !b) return
        const { a: i, b: j } = this.pinch
        if (Math.abs(i - j) < 0.01 || Math.abs(a.x - b.x) < 8) return
        this.slot = this.slotTo = Math.min(MAX_SLOT, Math.max(this.least(), (a.x - b.x) / (i - j)))
        // The middle of the two fingers keeps its place in time.
        this.right = this.rightTo = (i + j) / 2 + (this.plotW() - (a.x + b.x) / 2) / this.slot
        this.untouched = false
        return this.wake()
      }
      if (this.mode === 'read') return this.setCross(p.x, p.y, 'touch')
      if (this.mode === 'press') {
        if (Math.hypot(p.x - this.from.x, p.y - this.from.y) < (e.pointerType === 'mouse' ? 3 : 7)) return
        clearTimeout(this.hold)
        // Up and down belongs to the page.
        if (e.pointerType !== 'mouse' && Math.abs(p.y - this.from.y) > Math.abs(p.x - this.from.x)) { this.mode = 'none'; return }
        this.mode = 'drag'
        el.dataset.drag = ''
        if (e.pointerType !== 'mouse') this.hideCross()
        this.pan(p.x - this.from.x)
      } else if (this.mode === 'drag') this.pan(dx)
      if (this.mode === 'drag') {
        if (e.pointerType === 'mouse') this.setCross(p.x, p.y, 'mouse')
        this.trail.push({ x: p.x, at: e.timeStamp })
        if (this.trail.length > 12) this.trail.shift()
      }
    })

    const up = (e: PointerEvent) => {
      if (!this.fingers.delete(e.pointerId)) return
      clearTimeout(this.hold)
      const mode = this.mode
      delete el.dataset.drag
      if (mode === 'pinch') {
        // The finger that stays goes on dragging.
        const rest = [...this.fingers.values()][0]
        this.mode = rest ? 'drag' : 'none'
        if (rest) this.trail = []
        return this.wake()
      }
      this.mode = 'none'
      if (e.type === 'pointerup' && mode === 'drag' && !this.calm) {
        // How fast the hand was in its last moment.
        const recent = this.trail.filter((q) => e.timeStamp - q.at < 90), a = recent[0], b = recent.at(-1)
        if (a && b && b.at - a.at > 8) this.speed = -Math.max(-4, Math.min(4, (b.x - a.x) / (b.at - a.at)))
      } else if (e.type === 'pointerup' && mode === 'press' && e.pointerType !== 'mouse') {
        const p = place(e)
        const had = this.cross?.by === 'touch' ? this.cross.t : null
        this.setCross(p.x, p.y, 'touch')
        if (had !== null && this.cross && had === this.cross.t) this.hideCross()
      }
      this.wake()
    }
    on('pointerup', up)
    on('pointercancel', up)
    on('pointerleave', (e) => { if (e.pointerType === 'mouse' && !this.fingers.size && this.cross?.by === 'mouse') this.hideCross() })
    on('dblclick', (e) => { if (!(e.target as Element).closest('button, a')) this.reset() })
    on('contextmenu', (e) => { if (this.mode === 'read' || this.fingers.size) e.preventDefault() })
    // Holding a finger still and then moving it reads the candles. Up and down without holding scrolls the page.
    on('touchmove', (e) => { if (e.cancelable && (this.mode === 'read' || this.mode === 'drag' || this.mode === 'pinch')) e.preventDefault() }, { passive: false })
    const outside = (e: PointerEvent) => { if (this.cross?.by === 'touch' && !el.contains(e.target as Node)) this.hideCross() }
    window.addEventListener('pointerdown', outside, { passive: true })
    this.undo.push(() => window.removeEventListener('pointerdown', outside))
    const pinched = (e: Event) => e.preventDefault()
    el.addEventListener('gesturestart', pinched)
    this.undo.push(() => el.removeEventListener('gesturestart', pinched))

    // Somebody who scrolls the page and comes over the chart goes on scrolling. A turn of the wheel that begins on the chart is for the chart.
    const turn = (e: WheelEvent) => {
      const fresh = e.timeStamp - this.wheelAt > (this.wheelMine ? ZOOMING_MS : GESTURE_MS), here = el.contains(e.target as Node)
      this.wheelAt = e.timeStamp
      if (fresh || !here) this.wheelMine = !!this.series && here && (Math.abs(e.deltaX) > Math.abs(e.deltaY) || (e.deltaY > 0 ? this.slotTo > this.least() * 1.001 : this.slotTo < MAX_SLOT * 0.999))
    }
    window.addEventListener('wheel', turn, { capture: true, passive: true })
    this.undo.push(() => window.removeEventListener('wheel', turn, { capture: true }))
    on('wheel', (e) => {
      if (!this.wheelMine && !e.ctrlKey) return
      e.preventDefault()
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1
      const p = place(e)
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) { this.speed = 0; this.pan(-(e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * unit) }
      else this.zoomBy(Math.exp(-Math.max(-240, Math.min(240, e.deltaY * unit)) * (e.ctrlKey ? 0.01 : 0.0022)), Math.min(p.x, this.plotW()))
      if (this.cross?.by === 'mouse') this.setCross(p.x, p.y, 'mouse')
    }, { passive: false })
  }

  /** Back to the first picture. */
  reset() {
    if (!this.series) return
    const { slot, right } = this
    this.layout()
    this.slotTo = this.slot
    const to = this.rightTo
    this.untouched = true
    this.snap = false
    if (!this.calm) {
      // Around the right edge, so that the present comes in from where it is.
      this.slot = slot
      this.right = right
      this.pin = null
      this.rightTo = to
    }
    this.wake()
  }

  /** Returns true when the key was for the chart. */
  key(k: string): boolean {
    const s = this.series
    if (!s) return false
    if (k === '+' || k === '=') { this.zoomBy(1.3, this.crossX()); return true }
    if (k === '-' || k === '_') { this.zoomBy(1 / 1.3, this.crossX()); return true }
    if (k === 'Escape') { if (!this.cross) return false; this.hideCross(); return true }
    const jump = ({ ArrowLeft: -1, ArrowRight: 1, PageUp: -10, PageDown: 10, Home: -Infinity, End: Infinity } as Record<string, number>)[k]
    if (jump === undefined) return false
    // From candle to candle, over the times without a trade.
    const ts = this.cols.t, n = this.cols.n
    const stops = n && ts[n - 1] === s.live[0] ? n : n + 1
    const at = (i: number) => (i < n ? ts[i]! : s.live[0])
    let i = this.cross ? firstAt(ts, this.cross.t) : stops - 1
    if (this.cross) i = Math.min(stops - 1, Math.max(0, i + jump))
    else if (jump === -Infinity) i = 0
    this.cross = { t: at(i), y: null, by: 'keys' }
    const slot = this.slotOf(at(i)), wide = this.plotW() / this.slotTo
    if (slot < this.rightTo - wide + 1) this.rightTo = slot + wide - 2
    if (slot > this.rightTo - 2) this.rightTo = Math.max(slot + 2, i === stops - 1 ? this.follow() : 0)
    this.speed = 0
    this.untouched = false
    this.tellCross()
    this.wake()
    return true
  }
  private crossX() { return this.cross ? Math.min(this.plotW(), Math.max(0, this.x(this.slotOf(this.cross.t) + 0.5))) : Math.min(this.plotW(), Math.max(0, this.x(this.slotOf(this.series!.live[0]) + 0.5))) }
  blur() { if (this.cross?.by === 'keys') this.hideCross() }
}
