import { describe, expect, it } from 'vitest'
import { Pace } from '../games/engine/pace'
import { byName, firstPicture, readPictures } from '../src/lib/picture'
import { parseGameMessage } from '../src/lib/bridge'

const angle = (who: string, name: string) => `ANGLE (${who}, ${name} (0x00005917) Direct3D11 vs_5_0 ps_5_0, D3D11)`

describe('the first picture of a visit', () => {
  it('knows the graphics of ordinary laptops by name', () => {
    const q = (n: string) => byName(n).quality
    for (const n of [angle('Intel', 'Intel(R) UHD Graphics 620'), angle('Intel', 'Intel(R) HD Graphics 4000'), angle('Intel', 'Intel(R) Iris(R) Xe Graphics'), angle('AMD', 'AMD Radeon(TM) Graphics'), angle('AMD', 'AMD Radeon(TM) Vega 8 Graphics'), angle('NVIDIA', 'NVIDIA GeForce MX450'), angle('NVIDIA', 'NVIDIA GeForce GTX 960M'), angle('NVIDIA', 'NVIDIA GeForce GTX 1050'), angle('NVIDIA', 'NVIDIA GeForce 940MX'), angle('NVIDIA', 'NVIDIA GeForce GT 730')]) expect([n, q(n)]).toEqual([n, 0])
    for (const n of [angle('Intel', 'Intel(R) Arc(TM) Graphics'), angle('NVIDIA', 'NVIDIA GeForce GTX 1650'), angle('NVIDIA', 'NVIDIA GeForce GTX 1060 6GB'), angle('NVIDIA', 'NVIDIA GeForce RTX 3050 Laptop GPU'), angle('NVIDIA', 'NVIDIA GeForce RTX 2050'), angle('AMD', 'AMD Radeon RX 580 Series'), angle('AMD', 'AMD Radeon(TM) 780M'), 'ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)', 'Apple GPU']) expect([n, q(n)]).toEqual([n, 1])
    for (const n of [angle('NVIDIA', 'NVIDIA GeForce RTX 5090'), angle('NVIDIA', 'NVIDIA GeForce RTX 4060 Laptop GPU'), angle('NVIDIA', 'NVIDIA GeForce RTX 2060'), angle('NVIDIA', 'NVIDIA GeForce GTX 1080'), angle('AMD', 'AMD Radeon RX 6700 XT'), angle('Intel', 'Intel(R) Arc(TM) A770 Graphics'), 'ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Max, Unspecified Version)', 'something new']) expect([n, q(n)]).toEqual([n, 2])
  })
  it('gives the light looks more, few cores less, and what was kept comes first', () => {
    const uhd = angle('Intel', 'Intel(R) UHD Graphics 620'), rtx = angle('NVIDIA', 'NVIDIA GeForce RTX 4070')
    expect(firstPicture({ card: uhd, cores: 8, touch: false, real: true })).toEqual({ quality: 0, scale: 0.7 })
    expect(firstPicture({ card: uhd, cores: 8, touch: false, real: false }).quality).toBe(1)
    expect(firstPicture({ card: rtx, cores: 4, touch: false, real: true }).quality).toBe(1)
    expect(firstPicture({ card: rtx, cores: 16, touch: true, real: true }).quality).toBe(1)
    expect(firstPicture({ card: rtx, cores: 16, touch: false, real: true }, { quality: 0, scale: 0.6, most: 1 })).toEqual({ quality: 0, scale: 0.6, most: 1 })
  })
  it('takes nothing odd from a page or a game', () => {
    expect(readPictures({ real: { quality: 3, scale: 1 }, light: { quality: 1, scale: 0.7, most: 7, chosen: 1, more: 'x' } })).toEqual({ light: { quality: 1, scale: 0.7 } })
    expect(readPictures(null)).toEqual({}); expect(readPictures({ real: { quality: 1, scale: NaN } })).toEqual({})
    expect(parseGameMessage({ t: 'picture', real: true, quality: 0, scale: 0.5, most: 1, chosen: true, x: 1 })).toEqual({ t: 'picture', real: true, quality: 0, scale: 0.5, most: 1, chosen: true })
    expect(parseGameMessage({ t: 'picture', real: true, quality: 9, scale: 0.5 })).toBeNull()
  })
})

describe('a computer that is far too slow', () => {
  const run = (p: Pace, seconds: number, ms: () => number, calm = true) => { let t = 0; while (t < seconds * 1000) { const f = ms(); t += f; p.step(f, 3, calm) } }
  it('reaches a picture it can draw within a few seconds', () => {
    const p = new Pace({ least: 0.7 })
    run(p, 7, () => 14 + 60 * p.scale ** 2 * (p.quality + 1) / 3)
    expect(p.quality).toBeLessThan(2); expect(p.scale).toBeLessThanOrEqual(0.7)
  })
  it('goes straight to the lightest picture when it needs longer than a quarter of a second for one', () => {
    const p = new Pace(); run(p, 2, () => 400)
    expect([p.quality, p.scale]).toEqual([0, 0.5])
  })
  it('does not fall for one long picture, or for a tab that was hidden', () => {
    const p = new Pace(); run(p, 5, () => 16.7); p.step(900, 3); p.step(16.7, 3); p.step(900, 3); for (let i = 0; i < 5; i++) p.step(60_000, 3)
    expect([p.quality, p.scale]).toEqual([2, 1])
  })
  it('raises the quality only while nobody plays, and remembers one that was too much', () => {
    const p = new Pace({ quality: 0, top: 2 }); run(p, 60, () => 16.7, false); expect(p.quality).toBe(0)
    run(p, 60, () => (p.quality > 1 ? 30 : 16.7)); expect(p.quality).toBe(1); expect(p.most).toBe(1)
    run(p, 300, () => (p.quality > 1 ? 30 : 16.7)); expect(p.quality).toBe(1)
  })
  it('keeps the quality the player picked and only makes it less sharp', () => {
    const p = new Pace(); p.hold(2); run(p, 30, () => 10 + 40 * p.scale ** 2)
    expect(p.quality).toBe(2); expect(p.scale).toBeLessThan(0.75)
  })
})
