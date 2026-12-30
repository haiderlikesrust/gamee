import { readdirSync, readFileSync } from 'node:fs'
import { deflateRawSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Hands } from '../games/engine/played'
import { makeSure, SURE } from '../games/engine/sure'
import { parseGameMessage, TAPE_BYTES, TAPE_PIECE, TapeBox } from '../src/lib/bridge'
import { playedOnTape, somebodyPlayed } from '../src/lib/fair'
import { parseAgain } from '../src/lib/server/ai/again'
import { bundle } from '../src/lib/server/ai/policy'
import { LONGEST, pack, Pen, Reader, SMALL, TapeError, unpack, unwrap, wrap, type Head } from '../src/lib/tape-form'
import { tell } from '../src/lib/tape-tell'

/** Two runs that were really played in Chrome, as the engine sent them. */
const sample = JSON.parse(readFileSync(new URL('./fixtures/tape.json', import.meta.url), 'utf8')) as { game: string; pieces: string[] }
const raw = async () => new Uint8Array(Buffer.concat(await Promise.all(sample.pieces.map((p) => unpack(new Uint8Array(Buffer.from(p, 'base64')))))))
const head: Head = { v: 1, seed: 5, t0: 16000, d0: 1.7e12, w: 1280, h: 720, dpr: 1, touch: false, fingers: 0, focus: true, quality: 2, scale: 1 }

describe('the tape of a visit', () => {
  it('keeps every number as it was', () => {
    const p = new Pen(), whole = [0, 1, 127, 128, 300, 65535, 2 ** 32, 2 ** 45], both = [0, -1, 1, -64, 64, -100000, 2 ** 40, -(2 ** 40)], any = [0.1, -1e300, Number.MIN_VALUE, 1 / 3]
    for (const v of whole) p.uint(v)
    for (const v of both) p.int(v)
    for (const v of any) p.num(v)
    p.text('Größe 🎮')
    const r = new Reader(p.bytes())
    expect(whole.map(() => r.uint())).toEqual(whole)
    expect(both.map(() => r.int())).toEqual(both)
    expect(any.map(() => r.num())).toEqual(any)
    expect(r.text()).toBe('Größe 🎮')
    expect(r.done).toBe(true)
  })

  it('tells what happened in two real runs', async () => {
    const t = tell(await raw())
    expect(t.runs).toHaveLength(2)
    expect(t.page[0]!.m.t).toBe('init')
    for (const r of t.runs) {
      expect(r.score).toBeGreaterThan(0)
      expect(r.seconds).toBeGreaterThan(5)
      expect(r.course.length).toBe(Math.floor(Math.round(r.seconds * 60) / 300))
      expect(somebodyPlayed(playedOnTape(r))).toBe(true)
    }
    expect(t.runs[0]!.seed).toBeGreaterThan(0)
    expect(t.runs[1]!.end).toBeGreaterThan(t.runs[0]!.end)
  })

  it('ends in a TapeError when a byte is wrong or missing, and never hangs', async () => {
    const good = await raw()
    let n = 7
    const dice = (most: number) => { n = (n * 1103515245 + 12345) % 2147483648; return n % most }
    for (let i = 0; i < 3000; i++) {
      const bad = i % 3 ? good.slice() : good.slice(0, dice(good.length))
      for (let k = 0; k < 1 + (i % 4) && bad.length; k++) bad[dice(bad.length)] = dice(256)
      try { const t = tell(bad); expect(t.runs.length).toBeGreaterThan(0) } catch (e) { if (!(e instanceof TapeError)) throw e }
    }
  })

  it('refuses heads that no browser has', () => {
    const body = new Uint8Array([134, 5, 60])
    expect(unwrap(wrap(head, body)).head).toEqual(head)
    for (const bad of [{ w: 1e9 }, { h: 0 }, { dpr: NaN }, { seed: -1 }, { t0: '5' }, { d0: Infinity }]) expect(() => unwrap(wrap({ ...head, ...bad } as Head, body))).toThrow(TapeError)
    expect(() => unwrap(new Uint8Array([1, 2, 3, 4]))).toThrow(TapeError)
  })

  it('refuses texts that a game could take for a piece of a page', () => {
    const p = new Pen()
    p.byte(160 + 2); p.int(0); p.byte(1); p.uint(0); p.text('<img onerror=x>'); p.uint(0); p.text('a'); p.byte(0); p.byte(134); p.uint(1); p.uint(60)
    expect(() => tell(wrap(head, p.bytes()))).toThrow(/code/)
  })

  it('does not unpack a few bytes into gigabytes', async () => {
    const bomb = new Uint8Array(deflateRawSync(Buffer.alloc(LONGEST * 4)))
    expect(bomb.length).toBeLessThan(SMALL)
    await expect(unpack(bomb)).rejects.toThrow(TapeError)
    await expect(unpack(new Uint8Array(SMALL + 1))).rejects.toThrow(TapeError)
    await expect(unpack(new Uint8Array([255, 255, 255]))).rejects.toThrow(TapeError)
    const some = new Uint8Array(5000).map((_, i) => i % 7)
    expect(await unpack(await pack(some))).toEqual(some)
  })
})

describe('the tape on its way through the page', () => {
  const piece = (i: unknown, of: unknown, data: unknown) => parseGameMessage({ t: 'tape', i, of, data })
  it('takes only pieces of the right size and number', () => {
    const data = new ArrayBuffer(10)
    expect(piece(0, 1, data)).toEqual({ t: 'tape', i: 0, of: 1, data })
    for (const bad of [[-1, 1, data], [1, 1, data], [0, 1e6, data], [0.5, 2, data], ['0', 1, data], [0, 1, new ArrayBuffer(0)], [0, 1, new ArrayBuffer(TAPE_PIECE + 1)], [0, 1, 'x'], [0, 1, new Uint8Array(5)], [0, 1, { byteLength: 5 }]]) expect(piece(...(bad as [unknown, unknown, unknown]))).toBeNull()
  })
  it('puts pieces together in order and drops everything else', () => {
    const box = new TapeBox(), m = (i: number, of: number, v: number) => ({ t: 'tape' as const, i, of, data: new Uint8Array([v, v]).buffer })
    expect(box.add(m(0, 2, 1))).toBeNull()
    expect([...box.add(m(1, 2, 2))!]).toEqual([1, 1, 2, 2])
    expect(box.add(m(1, 2, 2))).toBeNull()
    // A new tape begins in the middle of another one.
    box.add(m(0, 3, 9)); box.add(m(0, 2, 5))
    expect([...box.add(m(1, 2, 6))!]).toEqual([5, 5, 6, 6])
    // A piece is missing, or belongs to another tape.
    box.add(m(0, 3, 1)); expect(box.add(m(2, 3, 1))).toBeNull(); expect(box.add(m(1, 3, 1))).toBeNull()
    box.add(m(0, 3, 1)); expect(box.add(m(1, 2, 1))).toBeNull()
  })
  it('never hands on more than one tape may have', () => {
    const box = new TapeBox(), of = Math.ceil(TAPE_BYTES / TAPE_PIECE)
    let out: Uint8Array | null = null
    for (let i = 0; i < of; i++) out = box.add({ t: 'tape', i, of, data: new ArrayBuffer(TAPE_PIECE) })
    expect(out).toBeNull()
  })
  it('always knows how much was played, and doubts what is strange', () => {
    const end = (played: unknown) => { const m = parseGameMessage({ t: 'runEnd', score: 5, durationMs: 60000, played }); return m?.t === 'runEnd' ? m.played : null }
    expect(end({ acts: 12, minutes: 1, of: 1 })).toEqual({ acts: 12, minutes: 1, of: 1 })
    for (const odd of [undefined, null, 'yes', { acts: 'many', minutes: NaN }, { acts: -5, minutes: -1, of: -1 }]) expect(end(odd)).toEqual({ acts: 0, minutes: 0, of: 1 })
    expect(end({ acts: 1e12, minutes: 50, of: 3 })).toEqual({ acts: 1e6, minutes: 3, of: 3 })
  })
  it('believes a replay only when its answer has the right form', () => {
    const runs = [{ score: 10, said: 10, apart: null }]
    expect(parseAgain({ t: 'againEnd', why: 'end', runs, ms: 5 })).toEqual({ ok: true, runs: [{ ...runs[0], rules: {}, used: {} }], ms: 5 })
    const two = parseAgain({ t: 'againEnd', why: 'end', runs: [runs[0], runs[0]], ms: 5 }, ['boss', 'boss', '__proto__', '<b>', 7, { use: 'heart' }, { use: '<i>' }, { plain: 8, rules: [['boss', 3], ['<b>', 5], 'x', ['gate', 1.5]] }, 'gate', { plain: 'much' }, 'late'])
    expect(two.ok && two.runs.map((r) => r.rules)).toEqual([{ boss: 2 }, { gate: 1 }])
    expect(two.ok && two.runs.map((r) => [r.used, r.plain, r.points])).toEqual([[{ heart: 1 }, 8, { boss: 3 }], [{}, undefined, {}]])
    for (const bad of [null, 'x', { t: 'againEnd' }, { t: 'againEnd', why: 'too slow', runs }, { t: 'againEnd', why: 'end', runs: [{ score: '10', said: 10, apart: null }] }, { t: 'againEnd', why: 'end', runs: [null] }, { t: 'againEnd', why: 'end', runs: new Array(2000).fill(runs[0]) }]) expect(parseAgain(bad).ok).toBe(false)
  })
})

describe('the page that plays a tape again', () => {
  afterEach(() => { vi.unstubAllGlobals() })
  it('moves the keyboard from button to button, also when its window has lost the focus', async () => {
    const { goBlind } = await import('../games/engine/blind')
    class Node_ extends EventTarget { tabIndex = 0; isConnected = true; hasAttribute() { return false } focus() {} blur() {} }
    const win = new EventTarget(), body = new Node_(), doc = Object.assign(new EventTarget(), { head: { append() {} }, body, createElement: () => ({}), hasFocus: () => true, exitPointerLock() {} })
    for (const [k, v] of Object.entries({ window: win, addEventListener: win.addEventListener.bind(win), document: doc, navigator: {}, matchMedia: () => ({}), HTMLElement: Node_, Element: class {}, HTMLCanvasElement: class { getContext() {} }, AudioContext: 1, webkitAudioContext: 1, AudioBuffer: 1 })) vi.stubGlobal(k, v)
    const eyes = goBlind({ ...head, focus: true }), button = new Node_()
    eyes.pressed(new Event('blur'))
    expect(document.hasFocus()).toBe(false)
    button.focus()
    expect((document as unknown as { activeElement: unknown }).activeElement).toBe(button)
  })
  it('lets a game finish a screen that a word of the page has drawn again, before the next click', () => {
    // A race puts its own buttons on the title a moment after it is drawn. Without that moment a second click on Play started a free flight.
    const boot = readFileSync(new URL('../games/engine/boot.ts', import.meta.url), 'utf8')
    expect(boot).toMatch(/s\.t === 'host'\) \{ coin\.receive\(s\.m\); await Promise\.resolve\(\) \}/)
  })
  it('never guesses whether the page had the keyboard: the engine asks the tape', () => {
    // On one side "Resume" had the focus and on the other it had not, so a press of Space was another press.
    const direct = ['engine', 'engine-blocky', 'engine-real'].flatMap((d) => readdirSync(new URL(`../games/${d}`, import.meta.url)).filter((f) => f.endsWith('.ts')).flatMap((f) => readFileSync(new URL(`../games/${d}/${f}`, import.meta.url), 'utf8').split('\n').filter((l) => /document\.hasFocus/.test(l)).map((l) => `${f}: ${l.trim().slice(0, 40)}`)))
    expect(direct).toEqual([expect.stringMatching(/^blind\.ts: document\.hasFocus = /), expect.stringMatching(/^boot\.ts: if \(coin\.hosted && room\.solo\) last = tap/), expect.stringMatching(/^tape\.ts: focused\(\)/)])
  })
})

describe('what counts as playing', () => {
  it('counts presses, and seconds with movement', () => {
    const h = new Hands()
    for (let i = 0; i < 5; i++) h.act('press', i * 10)
    for (let i = 0; i < 60; i++) h.act('move', 70 + i / 60, 5)
    h.act('move', 90, 3); h.act('move', 90.5, 3)
    expect(h.count(125)).toEqual({ acts: 6, minutes: 2, of: 3 })
    h.clear()
    expect(h.count(48)).toEqual({ acts: 0, minutes: 0, of: 1 })
  })
})

describe('math that is the same in every browser', () => {
  /** Steps between two neighbouring numbers. */
  const off = (a: number, b: number) => { if (Object.is(a, b) || (Number.isNaN(a) && Number.isNaN(b))) return 0; const v = new DataView(new ArrayBuffer(16)); v.setFloat64(0, a); v.setFloat64(8, b); const d = v.getBigInt64(0) - v.getBigInt64(8); return Math.abs(Number(d)) }
  let s = 42
  const next = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296 }
  it('is as exact as the one of the browser', () => {
    const one = ['sin', 'cos', 'atan', 'exp', 'log', 'log2', 'log10', 'log1p', 'expm1', 'cbrt', 'sinh', 'tanh', 'asinh'] as const
    for (let i = 0; i < 20_000; i++) {
      const x = (next() - 0.5) * 40, p = next() * 50 + 1e-6, unit = next() * 2 - 1
      for (const k of one) { const v = /^log/.test(k) ? p : x; expect(off(SURE[k](v), Math[k](v)), `${k}(${v})`).toBeLessThanOrEqual(4) }
      for (const k of ['asin', 'acos', 'atanh'] as const) expect(off(SURE[k](unit), Math[k](unit)), `${k}(${unit})`).toBeLessThanOrEqual(4)
      expect(off(SURE.atan2(x, unit), Math.atan2(x, unit))).toBeLessThanOrEqual(2)
      expect(off(SURE.pow(p, x / 4), Math.pow(p, x / 4)), `pow(${p}, ${x / 4})`).toBeLessThanOrEqual(2)
      expect(off(SURE.hypot(x, p, unit), Math.hypot(x, p, unit))).toBeLessThanOrEqual(3)
    }
  })
  it('gives the values the language asks for at the edges', () => {
    const odd = [0, -0, 1, -1, 0.5, -0.5, 2, 3, -3, Infinity, -Infinity, NaN, 1e-320, 1e308]
    for (const k of ['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'exp', 'log', 'log2', 'log10', 'log1p', 'expm1', 'sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh'] as const) for (const x of odd) if (Math.abs(x) < 1e300 || !Number.isFinite(x)) expect(off(SURE[k](x), Math[k](x)), `${k}(${x})`).toBeLessThanOrEqual(4)
    for (const a of odd) for (const b of odd) { expect(off(SURE.pow(a, b), Math.pow(a, b)), `pow(${a}, ${b})`).toBeLessThanOrEqual(2); expect(off(SURE.atan2(a, b), Math.atan2(a, b)), `atan2(${a}, ${b})`).toBeLessThanOrEqual(2) }
  })
  it('gives exactly these numbers, today and after every change', () => {
    // Written down once. If a line here changes, tapes from before can no longer be played again.
    let sum = 0
    for (let i = 1; i < 4000; i++) sum += SURE.sin(i) + SURE.exp(i / 4000) + SURE.pow(i, 0.37) + SURE.atan2(i, 17) + SURE.log(i) + SURE.hypot(i, 3) + SURE.cbrt(i) + SURE.tan(i / 3000)
    expect(sum).toMatchInlineSnapshot(`8155017.803382746`)
  })
  it('takes the place of the old functions, also behind **', async () => {
    const m = { ...Object.fromEntries(Object.keys(SURE).map((k) => [k, () => 0])) } as unknown as Math
    makeSure(m)
    expect(m.sin(1)).toBe(SURE.sin(1))
    const { mkdtempSync, rmSync, writeFileSync } = await import('node:fs'), dir = mkdtempSync(`${(await import('node:os')).tmpdir()}/ploot-pow-`)
    try {
      writeFileSync(`${dir}/main.js`, "import { defineGame } from '@ploot/engine'\nexport default defineGame({ a: (x) => x ** 1.5, b(x) { x **= 2; return x } })\n")
      const b = await bundle(dir)
      if ('errors' in b) throw new Error(JSON.stringify(b.errors))
      expect(b.code).not.toContain('**')
      expect(b.code).toContain('Math.pow')
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
})
