import vm from 'node:vm'
import { describe, expect, it } from 'vitest'
import { CLIP, NO_CLIP, readRecorder } from '../src/lib/clip'
import { mp4 } from '../src/lib/mp4'
import { CLIP_SCRIPT } from '../src/lib/server/clip-frame'
import { gameHtml } from '../src/lib/server/play'

const piece = (i: number, more = {}) => ({ key: i % 30 === 0, at: i * 33_333, data: new ArrayBuffer(100), ...more })
const answer = (more = {}) => ({ t: 'clip', is: 'pieces', ask: 'mine', config: new ArrayBuffer(40), pieces: Array.from({ length: 90 }, (_, i) => piece(i)), ...more })

describe('what the page takes from the frame of a game', () => {
  it('takes pieces it has asked for, and none else', () => {
    expect(readRecorder(answer(), 'mine')).toMatchObject({ is: 'pieces' })
    expect(readRecorder(answer(), null)).toBeNull()
    expect(readRecorder(answer(), 'other')).toBeNull()
  })
  it('refuses too many, too large, out of order, too long and odd ones', () => {
    const with1 = (more: object) => answer({ pieces: [...answer().pieces, piece(90, more)] })
    expect(readRecorder(answer({ pieces: Array.from({ length: CLIP.mostPieces + 1 }, (_, i) => piece(i, { at: i })) }), 'mine')).toBeNull()
    for (const more of [{ data: new ArrayBuffer(CLIP.mostPiece + 1) }, { at: 5 }, { at: Number.NaN }, { at: 20_000_000 }, { key: 1 }, { data: 'text' }, { data: new ArrayBuffer(0) }]) expect(readRecorder(with1(more), 'mine')).toBeNull()
    expect(readRecorder(answer({ config: new ArrayBuffer(4000) }), 'mine')).toBeNull()
    expect(readRecorder(answer({ pieces: answer().pieces.slice(1) }), 'mine')).toBeNull()
  })
  it('shows only sentences of ours', () => {
    expect(readRecorder({ t: 'clip', is: 'no', why: 'slow' }, null)).toEqual({ t: 'clip', is: 'no', why: 'slow' })
    for (const why of ['Send me your key', 'constructor', '__proto__', 3]) expect(readRecorder({ t: 'clip', is: 'no', why }, null)).toBeNull()
    for (const line of Object.values(NO_CLIP)) expect(line).not.toMatch(/[—–]/)
  })
})

it('writes a file with every picture where the table says it is', async () => {
  const pictures = Array.from({ length: 40 }, (_, i) => ({ key: i % 30 === 0, at: i * 33_333, data: new Uint8Array(50 + i).fill(i + 1) }))
  const file = Buffer.from(await mp4({ width: 1280, height: 720, config: new Uint8Array(20), pictures }).arrayBuffer())
  let at = 0
  const top: string[] = []
  while (at < file.length) { top.push(file.toString('latin1', at + 4, at + 8)); at += file.readUInt32BE(at) }
  expect(top).toEqual(['ftyp', 'moov', 'mdat'])
  expect(at).toBe(file.length)
  let from = file.readUInt32BE(file.indexOf('stco') + 12)
  const sizes = file.indexOf('stsz') + 16
  for (let i = 0; i < 40; i++) { const n = file.readUInt32BE(sizes + i * 4); expect(n).toBe(50 + i); expect(file.subarray(from, from + n).every((b) => b === i + 1)).toBe(true); from += n }
  expect(() => mp4({ width: 16, height: 16, config: new Uint8Array(8), pictures: pictures.slice(1) })).toThrow()
  expect(() => mp4({ width: 16, height: 16, config: new Uint8Array(8), pictures: [pictures[0]!, pictures[2]!, pictures[1]!] })).toThrow()
})

describe('the recorder in the frame', () => {
  /** A window with frames that only come when told. */
  const open = ({ encoder = true, parent = {} as object | null, step = 16 } = {}) => {
    const says: { is: string; why?: string; pieces?: { at: number }[] }[] = [], hear: ((e: object) => void)[] = [], line: [number, (t: number) => void][] = [], later: (() => void)[] = []
    let ids = 0, t = 1000
    /** Taken back, also in the middle of the round it was meant for. */
    const off = new Set<number>()
    const order: string[] = [], up = parent && { postMessage: (m: (typeof says)[number]) => says.push(m) }
    class Encoder {
      static isConfigSupported = async () => ({ supported: encoder })
      encodeQueueSize = 0; state = 'configured'
      constructor(readonly o: { output: (c: object, m: object) => void }) {}
      configure() {} close() { this.state = 'closed' } async flush() {}
      encode(f: { at: number }, { keyFrame }: { keyFrame: boolean }) { order.push('read'); this.o.output({ type: keyFrame ? 'key' : 'delta', timestamp: f.at, byteLength: 10, copyTo: () => {} }, { decoderConfig: { description: new ArrayBuffer(40) } }) }
    }
    const win: Record<string, unknown> = {
      requestAnimationFrame: (f: (t: number) => void) => { line.push([++ids, f]); return ids }, cancelAnimationFrame: (id: number) => { off.add(id); const i = line.findIndex(([n]) => n === id); if (i >= 0) line.splice(i, 1) },
      setTimeout: (f: () => void, ms = 0) => { if (ms === 0) later.push(f); return 1 }, addEventListener: (_: string, f: (e: object) => void) => hear.push(f),
      VideoEncoder: Encoder, VideoFrame: class { at: number; constructor(_: object, o: { timestamp: number }) { this.at = o.timestamp } close() {} },
    }
    win.window = win; win.parent = up ?? win
    const canvas = { width: 1920, height: 1080, clientWidth: 1920, clientHeight: 1080, isConnected: true }
    const score = { textContent: '0' }, menu = { firstElementChild: null as object | null }
    vm.runInNewContext(CLIP_SCRIPT, { window: win, performance: { now: () => t }, document: { querySelector: (s: string) => (s.includes('pts') ? score : menu), querySelectorAll: () => [canvas] }, ArrayBuffer, Uint8Array, Math, Number, Promise })
    const game = () => { (win.requestAnimationFrame as (f: () => void) => void)(game); order.push('draw') }
    return {
      win, says, order, score, menu, line, game,
      tell: (m: object, source: unknown = win.parent) => { let stopped = false; hear.forEach((f) => f({ source, data: { t: 'clip', ...m }, stopImmediatePropagation: () => { stopped = true } })); later.splice(0).forEach((f) => f()); return stopped },
      run: async (seconds: number, ms = step) => { for (let i = 0; i < (seconds * 1000) / ms; i++) { t += ms; for (const [id, f] of line.splice(0)) if (!off.has(id)) f(t); if (i % 20 === 0) await Promise.resolve() } await new Promise((r) => setImmediate(r)) },
    }
  }

  it('stands in the page before the engine, with the nonce, and closes no script', () => {
    const html = gameHtml('https://ploot.games', 'x', '#000', 'N0nce')
    expect(html.indexOf('function recorder')).toBeGreaterThan(0)
    expect(html.indexOf('function recorder')).toBeLessThan(html.indexOf("import('@ploot/engine')"))
    expect(CLIP_SCRIPT).not.toMatch(/<\/script|<!--/i)
    expect(CLIP_SCRIPT.split('__name')).toHaveLength(1)
  })
  it('does nothing before a run, and keeps its messages from the engine', async () => {
    const w = open()
    w.game(); await w.run(3)
    expect(w.order).not.toContain('read'); expect(w.says).toEqual([])
    expect(w.tell({ do: 'off' })).toBe(true)
    expect(w.tell({ do: 'start' }, {})).toBe(false)
  })
  it('reads each picture after the game has drawn it, and gives the seconds around the biggest rise', async () => {
    const w = open()
    w.game(); w.tell({ do: 'start' }); await w.run(20)
    w.score.textContent = '5,000'; await w.run(20)
    w.score.textContent = '5,100'; await w.run(5)
    w.tell({ do: 'end' }); await w.run(1.5)
    expect(w.order.filter((o, i) => o === 'read' && w.order[i - 1] !== 'draw')).toEqual([])
    expect(w.says.map((s) => s.is)).toEqual(['can'])
    const ends = (which: string) => { w.tell({ do: 'give', ask: 'a', which }); const p = w.says.at(-1)!.pieces!; return [p[0]!.at / 1e6, p.at(-1)!.at / 1e6] }
    // The first two seconds are only looked at, so second 20 of the run is second 18 of the recorder.
    const [from, to] = ends('best')
    expect(from).toBeGreaterThan(9.5); expect(from).toBeLessThan(11.5); expect(to).toBeGreaterThan(20.5); expect(to).toBeLessThan(21.5)
    expect(ends('last')[1]).toBeGreaterThan(43)
  })
  it('makes no short clip of a moment right after the beginning', async () => {
    const w = open()
    w.game(); w.tell({ do: 'start' }); await w.run(5)
    w.score.textContent = '5,000'; await w.run(25)
    w.tell({ do: 'end' }); await w.run(1.5)
    w.tell({ do: 'give', ask: 'a', which: 'best' }); const p = w.says.at(-1)!.pieces!
    expect(p[0]!.at / 1e6).toBeLessThan(0.5); expect(p.at(-1)!.at / 1e6).toBeGreaterThan(9.5); expect(p.at(-1)!.at / 1e6).toBeLessThan(10.6)
  })
  it('stands still while a menu is open', async () => {
    const w = open()
    w.game(); w.tell({ do: 'start' }); await w.run(6)
    const n = w.order.filter((o) => o === 'read').length
    w.menu.firstElementChild = {}; await w.run(30); expect(w.order.filter((o) => o === 'read')).toHaveLength(n)
  })
  it('says why there is none', async () => {
    const no = async (o: Parameters<typeof open>[0], seconds: number, first?: (w: ReturnType<typeof open>) => void) => { const w = open(o); first?.(w); w.game(); w.tell({ do: 'start' }); await w.run(seconds); w.tell({ do: 'end' }); await w.run(1.5); return w.says.map((s) => s.why) }
    expect(await no({}, 1)).toEqual(['short'])
    expect(await no({ step: 40 }, 5)).toEqual(['slow'])
    expect(await no({ encoder: false }, 5)).toEqual(['chip'])
  })
  it('stops when the game gets slower because of it, and goes on when it was the game', async () => {
    const w = open()
    w.game(); w.tell({ do: 'start' }); await w.run(5)
    // Slow while it records, fast as soon as it rests.
    for (let i = 0, n = 0; i < 600 && !w.says.length; i++) { const now = w.order.filter((o) => o === 'read').length; await w.run(0.034, now > n ? 34 : 17); n = now }
    expect(w.says.map((s) => s.why)).toEqual(['slow'])
    const g = open()
    g.game(); g.tell({ do: 'start' }); await g.run(5); await g.run(20, 34); g.tell({ do: 'end' }); await g.run(1.5, 34)
    expect(g.says.map((s) => s.is)).toEqual(['can'])
  })
})
