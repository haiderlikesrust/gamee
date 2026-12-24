import { readFileSync } from 'node:fs'
import path from 'node:path'
import * as THREE from 'three'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import { SignShop } from '../games/engine/signs'
import { colorsOf, paintSheet, paintStrip, PARTS, type Colors } from '../games/engine/signs-paint'
import type { Ctx } from '../games/engine/types'
import { signPath, type Signs } from '../src/lib/signs'
import { kit } from './kit'

// The logos and names nobody thinks of when he paints a sign: white on nothing, dark on nothing, nothing at all, a
// name in letters that need a lot of room. Each of these was once unreadable or cut off.

await kit('signs-hard')
const server = await import('../src/lib/server/signs')
const { saveImage } = await import('../src/lib/server/uploads')
const { GET } = await import('../src/app/api/uploads/[file]/route')
const { default: sharp } = await import('sharp')

/** A round emblem of one colour, on nothing or on a ground of its own. */
const emblem = (color: string, back = 'none') => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="${back}"/><circle cx="256" cy="256" r="150" fill="${color}"/></svg>`)).png().toBuffer()
const brightAt = async (bytes: Buffer, x: number, y: number) => {
  const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true }), i = (y * info.width + x) * info.channels
  return (data[i]! + data[i + 1]! + data[i + 2]!) / 3
}

describe('a logo with see-through parts', () => {
  test.each([['#ffffff', 'dark'], ['#f4e9a8', 'dark'], ['#101218', 'pale'], ['#c0392b', 'pale']])('%s stands on a %s ground, where it can be seen', async (color, ground) => {
    const small = await server.shrink(await emblem(color)), corner = await brightAt(small, 4, 4), middle = await brightAt(small, 128, 128)
    if (ground === 'dark') expect(corner).toBeLessThan(60)
    else expect(corner).toBeGreaterThan(200)
    expect(Math.abs(corner - middle)).toBeGreaterThan(80)
    // Nothing is left that a print could shine through.
    expect((await sharp(small).stats()).isOpaque).toBe(true)
  })
  test('one with a ground of its own stays as it is', async () => {
    expect(await brightAt(await server.shrink(await emblem('#ffffff', '#ffffff')), 4, 4)).toBeGreaterThan(250)
  })
  test('one with nothing on it is no logo, so the ticker stands there', async () => {
    const saved = await saveImage(await emblem('none'), { width: 512, height: 512 }), file = path.basename(signPath(saved)!)
    expect([await server.signFile(saved), await server.signFile(saved)]).toEqual([null, null])
    const res = await GET(new Request(`http://localhost:3101/uploads/${file}`), { params: Promise.resolve({ file }) })
    expect(res.status).toBe(404)
    const row = { name: 'Goblin Wars', symbol: 'GOW', logo: saved, settings: {} } as unknown as Parameters<typeof server.signsWithLogo>[0]
    expect(await server.signsWithLogo(row)).toEqual({ name: 'Goblin Wars', ticker: 'GOW', line: '' })
  })
})

// A canvas that only remembers what was written on it. Letters are six tenths as wide as high, Chinese ones square.
interface Word { text: string; ink: string; x: number; y: number; end: number; low: number; turned: boolean }
let words: Word[] = [], dots: readonly number[] = [0, 0, 0]
const deep = (text: string) => (/[gjpqy]/.test(text) ? 0.2 : 0)
function paper(): HTMLCanvasElement {
  let at = { x: 0, y: 0, sx: 1, sy: 1, turned: false }
  const kept: (typeof at)[] = [], state: Record<string, unknown> = { font: '10px x', fillStyle: '#000000', textAlign: 'left' }
  const px = () => Number(/([\d.]+)px/.exec(String(state.font))![1]), wide = (t: string) => [...t].reduce((a, c) => a + (c > '⺀' ? 1 : 0.6), 0) * px()
  const calls: Record<string, unknown> = {
    save: () => { kept.push({ ...at }) },
    restore: () => { at = kept.pop()! },
    translate: (x: number, y: number) => { at = { ...at, x: at.x + x * at.sx, y: at.y + y * at.sy } },
    scale: (x: number, y: number) => { at = { ...at, sx: at.sx * x, sy: at.sy * y } },
    rotate: () => { at = { ...at, turned: true } },
    measureText: (t: string) => ({ width: wide(t), actualBoundingBoxAscent: px() * 0.72, actualBoundingBoxDescent: px() * deep(t) }),
    fillText: (text: string, x: number, y: number, most = Infinity) => {
      const w = Math.min(wide(text), most) * at.sx, left = at.x + x * at.sx - (state.textAlign === 'center' ? w / 2 : 0)
      words.push({ text, ink: String(state.fillStyle), x: left, y: at.y + y * at.sy, end: left + w, low: at.y + (y + px() * deep(text)) * at.sy, turned: at.turned })
    },
    getImageData: () => ({ data: Uint8ClampedArray.from({ length: 32 * 32 * 4 }, (_, i) => (i % 4 === 3 ? 255 : dots[i % 4]!)) }),
    createLinearGradient: () => ({ addColorStop: () => {} }),
    createRadialGradient: () => ({ addColorStop: () => {} }),
  }
  const g = new Proxy(state, { get: (t, k: string) => t[k] ?? calls[k] ?? (() => undefined) })
  return { width: 300, height: 150, getContext: () => g } as unknown as HTMLCanvasElement
}
const picture = {} as CanvasImageSource
const coin = (more: Partial<Signs> = {}): Signs => ({ name: 'Goblin Wars', ticker: 'GOW', line: '', ...more })
const colors = (...rgb: number[]): Colors => { dots = rgb; return colorsOf(picture, { primary: '#5fd38a', accent: '#ffd766' }) }
/** How bright a colour is to the eye. */
const light = (color: string) => {
  const rgb = color.startsWith('#') ? [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)) : color.match(/\d+/g)!.map(Number), f = (v: number) => (v / 255) ** 2.2
  return 0.2126 * f(rgb[0]!) + 0.7152 * f(rgb[1]!) + 0.0722 * f(rgb[2]!)
}

describe('what is painted', () => {
  beforeAll(() => { vi.stubGlobal('document', { createElement: paper }) })
  afterAll(() => { vi.unstubAllGlobals() })

  test.each([[250, 225, 40], [150, 250, 60], [24, 30, 92], [210, 40, 30], [128, 128, 128]])('the ticker on the dark poster can be read with a logo in rgb %i %i %i', (r, g, b) => {
    const c = colors(r, g, b)
    words = []
    paintSheet(paper(), coin(), picture, c, 'soft')
    // It is the one print whose ticker runs upwards.
    const there = words.filter((o) => o.text === '$GOW' && o.turned)
    expect(there).toHaveLength(1)
    expect((light(there[0]!.ink) + 0.05) / (light(c.dark) + 0.05)).toBeGreaterThan(3)
  })

  test.each(['The goblins never sleep', 'Every night they play for the big gold'])('a long line on a poster stands in two rows that stay off the edge: %s', (line) => {
    const [x, y, w, h] = PARTS.poster
    words = []
    paintSheet(paper(), coin({ line }), picture, colors(40, 160, 90), 'soft')
    const rows = words.filter((r) => r.x >= x && r.end <= x + w && r.y >= y && r.y < y + h && r.text !== '$GOW')
    expect([rows.length, rows.map((r) => r.text).join(' ')]).toEqual([2, line])
    for (const r of rows) expect(r.low, r.text).toBeLessThanOrEqual(y + h - 24)
  })

  test.each([
    ['short', coin()],
    ['wide letters', coin({ name: 'W'.repeat(32), ticker: 'W'.repeat(10), line: 'M'.repeat(40) })],
    ['Chinese', coin({ name: '龍'.repeat(32), ticker: '虎'.repeat(10), line: '金'.repeat(40) })],
  ])('the running text is never longer than a phone takes, and every word of it is there: %s', (_name, s) => {
    const strip = paper()
    words = []
    paintStrip(strip, s, picture, colors(40, 160, 90), 'soft', true)
    expect(strip.width).toBeLessThanOrEqual(4096)
    expect(words.map((w) => w.text)).toEqual([`$${s.ticker}`, s.name, s.line].filter(Boolean))
    for (const [i, w] of words.entries()) {
      expect(w.end, w.text).toBeLessThanOrEqual(strip.width)
      if (i) expect(w.x, w.text).toBeGreaterThan(words[i - 1]!.end)
    }
  })
})

test('what is burnt into the card table lies beside the creatures, and a phone shows it too', () => {
  const find = (file: string, line: RegExp) => { const m = line.exec(readFileSync(file, 'utf8'))!; return [Number(m[1]), Number(m[2])] as const }
  const ticker = find('games/templates/cards/posters.js', /mark\(\{ at: \[(-?[\d.]+),.*? size: ([\d.]+)/), logo = find('src/lib/server/ai/demo-wiring.ts', /cards: 'mark\(\{ at: \[(-?[\d.]+),.*? size: ([\d.]+)/)
  // Three creatures in a row reach 1.6 to each side. What a phone shows ends at 3.02.
  for (const [x, size] of [ticker, logo]) { expect(Math.abs(x) - size / 2).toBeGreaterThan(1.6); expect(Math.abs(x) + size / 2).toBeLessThan(3.02) }
})

describe('which way a band looks', () => {
  beforeAll(() => { vi.stubGlobal('document', { createElement: paper }) })
  afterAll(() => { vi.unstubAllGlobals() })
  type Point = [number, number, number]
  /** Whether the lamps at the first piece look to this place. */
  const looksTo = (o: Parameters<SignShop['band']>[0], x: number, z: number) => {
    const ctx = { manifest: { look: 'soft', theme: { primary: '#5fd38a', accent: '#ffd766' } }, scene: new THREE.Scene(), run: { active: false }, hud: { root: { dataset: {} } }, renderer: { quality: 2 } } as unknown as Ctx
    const { geometry } = new SignShop(ctx, null, true).band(o).object.children[0]!.children[0] as THREE.Mesh, at = geometry.getAttribute('position'), n = geometry.getAttribute('normal')
    return (x - at.getX(0)) * n.getX(0) + (z - at.getZ(0)) * n.getZ(0) > 0
  }
  test('an open one to the right of the way along it, however it bends, as the guide says', () => {
    for (const path of [[[0, 0, 0], [20, 0, 0]], [[0, 0, 0], [20, 0, 0], [30, 0, 10]], [[0, 0, 0], [20, 0, 0], [30, 0, -10]]] as Point[][]) {
      expect([looksTo({ path }, 10, 50), looksTo({ path }, 10, -50)]).toEqual([true, false])
      expect(looksTo({ path, out: true }, 10, -50)).toBe(true)
    }
  })
  test('a closed one inwards, whichever way it was drawn', () => {
    const round: Point[] = [[0, 0, 0], [20, 0, 0], [20, 0, 20], [0, 0, 20]]
    for (const path of [round, [...round].reverse()]) expect([looksTo({ path, closed: true }, 10, 10), looksTo({ path, closed: true, out: true }, 10, 10)]).toEqual([true, false])
    expect(looksTo({ at: [0, 0, 0], radius: 10 }, 0, 0)).toBe(true)
  })
})

test('no traffic light stands before the big board of the shooter, seen from where a run begins', () => {
  const m = /board\(\{ at: \[([\d.]+), [\d.]+, ([\d.]+)\], turn: (-?[\d.]+), width: ([\d.]+)/.exec(readFileSync('games/templates/fps/posters.js', 'utf8'))!.slice(1).map(Number), [x, z, turn, width] = m as [number, number, number, number]
  // The light stands at the crossing (engine-real/street.ts), the player comes from the south and walks up the road.
  const light = { x: 4.4, z: 35.1 }, right = x + (width / 2) * Math.cos(turn)
  for (const eye of [{ x: -0.5, z: 44.6 }, { x: 0.8, z: 45 }, { x: 2.2, z: 45 }, { x: 2.2, z: 41 }]) expect(eye.x + ((light.x - eye.x) / (light.z - eye.z)) * (z - eye.z), JSON.stringify(eye)).toBeGreaterThan(right)
})

test('the night runner has a sign on the way itself, because a phone sees only the edge of the boards beside it', async () => {
  const { createPosters } = (await import(path.resolve('games/templates/dash/posters.js'))) as { createPosters: (ctx: { signs: unknown }) => unknown }, laid: { at: number[]; size: number; flat?: boolean }[] = []
  const sign = () => ({ object: new THREE.Group() })
  createPosters({ signs: { board: sign, band: sign, mark: (o: (typeof laid)[number]) => { laid.push(o); return sign() } } })
  // A phone shows about 6 m of the roof there, and the runner is past it within two seconds.
  const seen = laid.filter((o) => o.flat && Math.abs(o.at[0]!) + o.size / 2 < 3 && o.at[2]! > 6 && o.at[2]! < 25)
  expect(seen).toHaveLength(1)
})
