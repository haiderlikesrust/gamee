import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { readChoices } from '../src/components/chart/choices'
import { ChartEngine, type Look, type Reading, type View } from '../src/components/chart/engine'
import { changeText, day, priceTicks, roundText, tickName, timeEvery, timeTicks, valueText, volumeText } from '../src/components/chart/scale'
import { beginOf, bestStep, columns, firstAt, fromAnswer, nearestStep, newer, older, type Mode } from '../src/components/chart/series'
import { STEP_MS, STEPS, type Candle, type CandlesAnswer } from '../src/lib/candles'
import { answer, COINS, type CoinName } from './chart-answers'

const NOW = 1_800_000_030_000
const HOUR = 3_600_000, DAY = 24 * HOUR
const usdCap: Mode = { unit: 'usd', of: 'cap' }, usdPrice: Mode = { unit: 'usd', of: 'price' }, solCap: Mode = { unit: 'sol', of: 'cap' }, solPrice: Mode = { unit: 'sol', of: 'price' }
const candle = (t: number, c = 20, v = 1): Candle => [t, c, c * 1.1, c * 0.9, c, 150, v]
const reply = (over: Partial<CandlesAnswer> = {}): CandlesAnswer => ({ step: '1m', candles: [], more: false, launchedAt: NOW - HOUR, start: 13, bond: 200, now: NOW, live: [NOW - 30_000, 13, 13, 13, 13, 150, 0], steps: ['1m', '5m'], ...over })

describe('the candles a chart keeps', () => {
  test('the open candle is one of them once somebody traded in it', () => {
    expect(fromAnswer(reply()).candles).toEqual([])
    const live = candle(NOW - 30_000)
    expect(fromAnswer(reply({ live })).candles).toEqual([live])
  })
  test('what cannot be drawn is left out, and a broken answer is no answer', () => {
    const good = candle(NOW - HOUR / 2)
    const s = fromAnswer(reply({ candles: [[1, NaN, 1, 1, 1, 1, 1], good, [2, 0, 0, 0, 0, 150, 1]] as Candle[] }))
    expect(s.candles).toEqual([good])
    expect(() => fromAnswer({} as CandlesAnswer)).toThrow()
    expect(() => fromAnswer(reply({ live: null as unknown as Candle }))).toThrow()
  })
  test('a newer answer takes over the newest part and leaves what was dragged in', () => {
    const t = (i: number) => NOW - 30_000 - i * 60_000
    const old = { ...fromAnswer(reply({ candles: [candle(t(9)), candle(t(5)), candle(t(2))], more: true })) }
    const next = newer(old, fromAnswer(reply({ candles: [candle(t(5), 30), candle(t(2), 31), candle(t(1), 32)], more: true })))
    expect(next.candles.map((c) => [c[0], c[4]])).toEqual([[t(9), 20], [t(5), 30], [t(2), 31], [t(1), 32]])
    expect(next.more).toBe(true)
  })
  test('after a long absence the chart starts again instead of hiding a hole', () => {
    const old = fromAnswer(reply({ candles: [candle(NOW - 20 * DAY)], more: false }))
    const next = newer(old, fromAnswer(reply({ candles: [candle(NOW - HOUR)], more: true })))
    expect(next.candles).toHaveLength(1)
    expect(next.more).toBe(true)
  })
  test('older pages join until the first candle, each once, and nothing is asked for ever', () => {
    const coin = COINS.many(NOW)
    let s = fromAnswer(answer(coin, '5m', NOW)), pages = 0
    while (s.more && pages++ < 30) s = older(s, answer(coin, '5m', NOW, s.candles[0]![0]))
    expect(s.more).toBe(false)
    expect(s.candles.length).toBeGreaterThan(4000)
    expect(s.candles.every((c, i) => i === 0 || c[0] > s.candles[i - 1]![0])).toBe(true)
    // A server that promises more and sends nothing.
    expect(older({ ...s, more: true }, reply({ more: true })).more).toBe(false)
  })
  test('where the candles of a step begin is kept while new ones come, and only believed when it makes sense', () => {
    const since = NOW - 8 * DAY, launchedAt = NOW - 20 * DAY
    const s = fromAnswer(reply({ candles: [candle(NOW - 7 * DAY), candle(NOW - DAY)], launchedAt, since }))
    expect([s.since, beginOf(s)]).toEqual([since, since])
    expect(newer(s, fromAnswer(reply({ candles: [candle(NOW - DAY)], launchedAt, more: true }))).since).toBe(since)
    const cut = fromAnswer(reply({ candles: [candle(NOW - DAY)], launchedAt, more: true }))
    expect([cut.since, older(cut, reply({ candles: [candle(NOW - 7 * DAY)], launchedAt, since })).since]).toEqual([null, since])
    for (const odd of [{}, { since: NaN }, { since: launchedAt - DAY }, { since, more: true }]) expect(fromAnswer(reply({ candles: [candle(NOW - DAY)], launchedAt, ...odd })).since).toBeNull()
    expect(beginOf(fromAnswer(reply({ launchedAt })))).toBe(launchedAt)
  })
  test('the step fits the age of the coin, and a wish is met as far as it goes', () => {
    expect([2 * 60_000, 2 * HOUR, 9 * HOUR, DAY, 5 * DAY, 20 * DAY, 400 * DAY].map((a) => bestStep(a))).toEqual(['1m', '1m', '5m', '15m', '1h', '4h', '1d'])
    expect(bestStep(9 * HOUR, ['1m'])).toBe('1m')
    expect(nearestStep('1d', ['1m', '5m'])).toBe('5m')
    expect(nearestStep('5m', STEPS)).toBe('5m')
  })
  test('one market cap in SOL is four different numbers', () => {
    const c: Candle = [0, 10, 20, 5, 15, 150, 2]
    const at = (m: Mode) => { const k = columns([c], m); return [k.o[0], k.c[0], k.v[0]] }
    expect(at(usdCap)).toEqual([1500, 2250, 300])
    expect(at(solCap)).toEqual([10, 15, 2])
    expect(at(usdPrice)[1]).toBeCloseTo(2.25e-6, 12)
    expect(at(solPrice)[1]).toBeCloseTo(1.5e-8, 14)
  })
  test('finding a candle by its time', () => {
    const ts = Float64Array.from([1, 3, 5])
    expect([0, 1, 2, 5, 6].map((t) => firstAt(ts, t))).toEqual([0, 0, 1, 2, 3])
  })
})

describe('the numbers on the scale', () => {
  test.each([[1960, 2100], [0, 0.00042], [9000, 1_250_000], [1.2e-8, 1.9e-8]])('from %s to %s there are a few round values', (lo, hi) => {
    const t = priceTicks(lo, hi, 5, false)
    expect(t.length).toBeGreaterThanOrEqual(2)
    expect(t.length).toBeLessThanOrEqual(7)
    expect(t.every((v) => v >= lo * 0.999 && v <= hi * 1.001)).toBe(true)
  })
  test('a hundredfold on a log scale is counted in ones, twos and fives', () => {
    expect(priceTicks(1900, 260_000, 6, true)).toEqual([2000, 5000, 10_000, 20_000, 50_000, 100_000, 200_000])
    expect(priceTicks(5, 5, 4, false)).toEqual([])
  })
  test('small prices count their zeros, and in the table they are written out', () => {
    expect(valueText(0.0000024, usdPrice)).toBe('$0.0₅24')
    expect(valueText(0.0000024, usdPrice, undefined, true)).toBe('$0.0000024')
    expect(valueText(0.0000000249, solPrice, undefined, true)).toBe('0.0000000249 SOL')
    expect(valueText(12_431.4, usdCap)).toBe('$12,431')
    expect(valueText(2_345_678, usdCap)).toBe('$2.346M')
    expect(valueText(0, usdCap)).toBe('$0')
  })
  test('the price of now has enough digits to move, and keeps their number', () => {
    // On a scale with a line every 0.000005 dollars the tag still says more than "0.0₄83".
    expect([valueText(0.00008433, usdPrice, 5e-6 / 40), valueText(0.0000830, usdPrice, 5e-6 / 40)]).toEqual(['$0.0₄843', '$0.0₄830'])
    expect(valueText(1.445e-6, solPrice, 1e-7 / 40)).toBe('0.0₅1445')
  })
  test('neighbours on the scale never read the same', () => {
    for (const [lo, hi] of [[2000, 2010], [13.31, 13.52], [2e-6, 2.1e-6], [0.1, 0.13]] as const) for (const m of [usdCap, solPrice]) {
      const t = priceTicks(lo, hi, 5, false), names = t.map((v) => valueText(v, m, t[1]! - t[0]!))
      expect(new Set(names).size, names.join()).toBe(names.length)
    }
  })
  test('changes, volume, and a bonding price that is only roughly known in dollars', () => {
    expect([changeText(100, 105), changeText(100, 92.5), changeText(100, 100.01), changeText(100, 5000)]).toEqual(['+5.0%', '-7.5%', '0%', '50x'])
    expect([volumeText(0, usdCap), volumeText(1234.5, usdCap), volumeText(0.004, solCap)]).toEqual(['$0', '$1,235', '0.004 SOL'])
    expect([volumeText(5.9, usdCap), volumeText(76.9, usdCap), volumeText(5.9, solCap)]).toEqual(['$5.90', '$76.90', '5.9 SOL'])
    expect([roundText(30_574, usdCap), roundText(200, solCap)]).toEqual(['about $30,600', '200 SOL'])
    expect(roundText(4.857e-7, solPrice)).toBe('0.0₆4857 SOL')
  })
  test('times are round, in the clock of the reader, and midnight is the day that begins', () => {
    const from = new Date(2027, 0, 13, 18, 5).getTime()
    const t = timeTicks(from, from + 9 * HOUR, 3 * HOUR)
    expect(t.map((x) => tickName(x, false))).toEqual(['21:00', '14 Jan', '03:00'])
    expect(timeTicks(Date.UTC(2027, 0, 1), Date.UTC(2027, 0, 20), 7 * DAY, true).map((x) => day(x, true))).toEqual(['4 Jan', '11 Jan', '18 Jan'])
    expect(timeEvery(6000, 80, 60_000)).toBe(600_000)
    expect(timeEvery(1, 80, STEP_MS['4h'])).toBe(6 * HOUR)
  })
  test('what is kept on the device is only taken as far as it makes sense', () => {
    expect(readChoices(null)).toEqual({ kind: 'candles', unit: 'usd', of: 'cap', log: false, step: null })
    expect(readChoices('{"kind":"line","unit":"sol","of":"price","log":true,"step":"4h"}')).toEqual({ kind: 'line', unit: 'sol', of: 'price', log: true, step: '4h' })
    expect(readChoices('{"kind":3,"step":"7m"}').step).toBeNull()
    expect(readChoices('[broken').kind).toBe('candles')
  })
})

// The drawing itself, on a canvas that only checks what it is told. How it looks is for eyes, but it must never stop.
describe('drawing', () => {
  let frames: ((t: number) => void)[], clock: number, drawn: number, calm: boolean, size: { width: number; height: number }
  const listeners = new Map<string, (e: unknown) => void>()
  const numbers = (name: string, a: unknown[]) => { for (const n of a.flat()) if (typeof n === 'number' && !Number.isFinite(n)) throw new Error(`${name}(${a.join()})`) }
  const words: string[] = []
  const surface = () => new Proxy({} as Record<string, unknown>, {
    get: (o, k: string) => k in o ? o[k] : k === 'measureText' ? (s: string) => ({ width: s.length * 7 }) : k === 'createLinearGradient' ? () => ({ addColorStop: () => {} })
      : (...a: unknown[]) => { if (k === 'fillText') words.push(String(a[0])); numbers(k, a); if (k === 'clearRect') drawn++; if (k === 'arc' && (a[2] as number) < 0) throw new Error('negative radius') },
    set: (o, k: string, v) => { if (typeof v === 'number') numbers(k, [v]); o[k] = v; return true },
  })
  beforeEach(() => {
    frames = []; clock = 1000; drawn = 0; calm = false; size = { width: 900, height: 480 }
    listeners.clear(); words.length = 0
    vi.useFakeTimers({ now: NOW, toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] })
    vi.stubGlobal('performance', { now: () => clock })
    vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => frames.push(f))
    vi.stubGlobal('cancelAnimationFrame', () => {})
    vi.stubGlobal('matchMedia', () => ({ matches: calm, addEventListener: () => {}, removeEventListener: () => {} }))
    vi.stubGlobal('MutationObserver', class { observe() {} disconnect() {} })
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    vi.stubGlobal('Path2D', class { constructor() { return surface() as object } })
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '#123456', fontFamily: 'x' }))
    vi.stubGlobal('window', { devicePixelRatio: 2, addEventListener: () => {}, removeEventListener: () => {} })
    vi.stubGlobal('document', { documentElement: { dataset: {} }, visibilityState: 'visible' })
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  const setup = (look: Partial<Look> = {}) => {
    const told: { read: (Reading | null)[]; view: View[]; older: number } = { read: [], view: [], older: 0 }
    const box = { addEventListener: (k: string, f: (e: unknown) => void) => listeners.set(k, f), removeEventListener: () => {}, getBoundingClientRect: () => ({ left: 0, top: 0, ...size }), setPointerCapture: () => {}, contains: () => true, dataset: {} }
    const g = surface()
    const e = new ChartEngine(box as unknown as HTMLElement, { getContext: () => g } as unknown as HTMLCanvasElement, { kind: 'candles', mode: usdCap, log: false, ...look }, { onRead: (r) => told.read.push(r), onView: (v) => told.view.push(v), onOlder: () => { told.older++ } })
    return { e, told }
  }
  /** Runs frames until nothing moves any more, and says how many there were. */
  const rest = (most = 2000) => { let n = 0; while (frames.length) { if (++n > most) throw new Error('it never comes to rest'); clock += 16; frames.splice(0).forEach((f) => f(clock)) } return n }
  const hand = (type: string, x: number, y = 100, more = {}) => listeners.get(type)!({ type, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', button: 0, timeStamp: clock, target: { closest: () => null }, preventDefault: () => {}, ...more })

  test.each(Object.keys(COINS) as CoinName[])('%s: every step, unit, kind and size is drawn and comes to rest', (name) => {
    const coin = COINS[name](NOW)
    for (const [w, h] of [[290, 220], [900, 480], [1100, 700]] as const) for (const kind of ['candles', 'line'] as const) for (const mode of [usdCap, solPrice]) for (const log of [false, true]) {
      size = { width: w, height: h }
      const { e } = setup({ kind, mode, log })
      for (const step of answer(coin, '1m', NOW).steps) { e.setSeries(fromAnswer(answer(coin, step, NOW), NOW)); rest() }
      expect(drawn).toBeGreaterThan(0)
      e.destroy()
    }
  })
  test('a chart that stands still draws nothing', () => {
    const { e } = setup()
    e.setSeries(fromAnswer(answer(COINS.busy(NOW), '5m', NOW), NOW))
    rest(); drawn = 0
    vi.advanceTimersByTime(60_000)
    expect([frames.length, drawn]).toEqual([0, 0])
    e.destroy()
  })
  test('the line of a coin without a trade grows by itself, but not for somebody who wants it calm', () => {
    for (const still of [false, true]) {
      calm = still
      const { e } = setup()
      e.setSeries(fromAnswer(answer(COINS.fresh(NOW), '1m', NOW), NOW))
      rest(); drawn = 0
      for (let i = 0; i < 30; i++) { vi.advanceTimersByTime(1000); rest() }
      expect(drawn > 0).toBe(!still)
      e.destroy()
    }
  })
  test('a new price glides, and calm people see it at once', () => {
    const coin = COINS.one(NOW), after = { ...coin, trades: [...coin.trades, [NOW, 18, 2] as [number, number, number]] }
    const count = [false, true].map((still) => {
      calm = still
      const { e } = setup()
      e.setSeries(fromAnswer(answer(coin, '1m', NOW), NOW)); rest()
      e.setSeries(fromAnswer(answer(after, '1m', NOW), NOW))
      const n = rest(); e.destroy()
      return n
    })
    expect(count[0]).toBeGreaterThan(12)
    expect(count[1]).toBeLessThanOrEqual(3)
  })
  test('the first trade gets a candle of the usual width, also on a coin that waited long for it', () => {
    const coin = { ...COINS.none(NOW), age: 3 * HOUR }, { e, told } = setup()
    const width = () => (e as unknown as { slot: number }).slot
    e.setSeries(fromAnswer(answer(coin, '1m', NOW), NOW)); rest()
    expect(width()).toBeLessThan(5)
    e.setSeries(fromAnswer(answer({ ...coin, trades: [[NOW, 15, 1]] }, '1m', NOW), NOW)); rest()
    expect(width()).toBeGreaterThanOrEqual(10)
    expect(told.view.at(-1)!.now).toBe(true)
    e.destroy()
  })
  test('a trade a moment after the time of the frame does not stop the drawing', () => {
    const coin = COINS.busy(NOW), { e } = setup()
    e.setSeries(fromAnswer(answer(coin, '1m', NOW), NOW)); rest()
    clock += 40
    e.setSeries(fromAnswer(answer({ ...coin, trades: [...coin.trades, [NOW, 99, 2]] }, '1m', NOW), NOW))
    clock -= 60
    expect(() => rest()).not.toThrow()
    e.destroy()
  })
  test('dragging goes back in time, on by itself for a while, and asks for older candles', () => {
    const { e, told } = setup()
    e.setSeries(fromAnswer(answer(COINS.many(NOW), '5m', NOW), NOW)); rest()
    const first = told.view.at(-1)!
    expect(first.now).toBe(true)
    for (let k = 0; k < 6; k++) {
      hand('pointerdown', 100)
      for (let i = 1; i <= 10; i++) { clock += 8; hand('pointermove', 100 + i * 60); }
      hand('pointerup', 700)
      expect(rest()).toBeGreaterThan(20)
    }
    const last = told.view.at(-1)!
    expect(last.now).toBe(false)
    // Further than the hand went: 6 x 600 pixels of 10 pixels each.
    expect(first.from - last.from).toBeGreaterThan(360 * STEP_MS['5m'])
    expect(told.older).toBeGreaterThan(0)
    e.toNow(); rest()
    expect(told.view.at(-1)!.now).toBe(true)
    e.destroy()
  })
  test('the wheel keeps the candle under the pointer', () => {
    const { e, told } = setup()
    e.setSeries(fromAnswer(answer(COINS.busy(NOW), '5m', NOW), NOW)); rest()
    hand('pointermove', 303); rest()
    const at = told.read.at(-1)!.t
    for (let i = 0; i < 5; i++) { (e as unknown as { zoomBy: (f: number, x: number) => void }).zoomBy(1.2, 303); frames.splice(0).forEach((f) => f(clock += 16)) }
    rest(); hand('pointermove', 303.5); rest()
    expect(told.read.at(-1)!.t).toBe(at)
    e.destroy()
  })
  test('the keys go from candle to candle and over the times without a trade', () => {
    const coin = COINS.quiet(NOW), { e, told } = setup()
    const s = fromAnswer(answer(coin, '1h', NOW), NOW)
    e.setSeries(s); rest()
    e.key('Home'); rest()
    expect(told.read.at(-1)!.t).toBe(s.candles[0]![0])
    e.key('ArrowRight'); rest()
    expect(told.read.at(-1)!.candle).toEqual(s.candles[1])
    e.key('End'); rest()
    expect(told.read.at(-1)!.t).toBe(s.live[0])
    expect(e.key('Escape')).toBe(true)
    expect(told.read.at(-1)).toBeNull()
    expect(e.key('a')).toBe(false)
    e.destroy()
  })
  test('what is only kept in longer candles is not drawn and not told as a flat time', () => {
    const since = NOW - 8 * DAY, kept = [candle(since + 2 * HOUR, 40), candle(since + 3 * HOUR, 42)]
    const { e, told } = setup()
    e.setSeries(fromAnswer(reply({ step: '1m', launchedAt: NOW - 20 * DAY, since, candles: kept, live: candle(NOW - 30_000, 42) }), NOW)); rest()
    // Far before the first candle: as far back as it goes is where this step begins, and the price there is the one it opens with.
    e.key('Home'); rest()
    for (let i = 0; i < 300; i++) e.key('ArrowLeft')
    rest()
    const last = told.read.at(-1)!
    expect(last.t).toBeGreaterThanOrEqual(since)
    expect(last.candle).toBeNull()
    expect(last.before).toBe(kept[0]![1])
    e.key('Escape')
    for (let k = 0; k < 4; k++) { hand('pointerdown', 100); for (let i = 1; i <= 10; i++) { clock += 8; hand('pointermove', 100 + i * 60) } hand('pointerup', 700); rest() }
    expect(words).toContain('Earlier: 15m or longer')
    expect(words).not.toContain('Launch')
    e.destroy()
  })
  test('the way to bonding is said while the line is too far up, and never on a coin that has bonded', () => {
    const at = (name: CoinName, width = 900) => { size = { width, height: 480 }; words.length = 0; const { e } = setup({ mode: solCap }); e.setSeries(fromAnswer(answer(COINS[name](NOW), '15m', NOW), NOW)); rest(); e.destroy(); return words.filter((w) => w.startsWith('Bonds at')) }
    expect(at('ten').at(-1)).toMatch(/^Bonds at 200 SOL, .+ from here$/)
    // On a phone only what fits, and never half a word.
    expect(at('ten', 290).at(-1)).toMatch(/^Bonds at 200 SOL, [^ ]+$/)
    expect(at('ten', 200).at(-1)).toBe('Bonds at 200 SOL')
    expect(at('wild')).toEqual([])
  })
  test('a price that falls to a hundredth and back is still drawn in both scales', () => {
    const t = (i: number) => NOW - 30_000 - i * 60_000
    const cs: Candle[] = [[t(3), 2000, 2000, 20, 20, 150, 1], [t(2), 20, 2000, 0.0001, 2000, 150, 1]]
    for (const log of [false, true]) { const { e, told } = setup({ log }); e.setSeries(fromAnswer(reply({ candles: cs, live: candle(t(0), 2000) }), NOW)); rest(); expect(told.view.at(-1)!.ratio).toBeGreaterThan(1000); e.destroy() }
  })
})
