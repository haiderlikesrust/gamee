import { describe, expect, it } from 'vitest'
import { Pace } from '../games/engine/pace'

/** Plays frames to a Pace. ms gets the scale and quality and says how long this frame takes. */
function play(p: Pace, seconds: number, ms: (p: Pace, i: number) => number, script = 3) {
  let t = 0, changes = 0, i = 0
  const low = { scale: p.scale, quality: p.quality }
  while (t < seconds * 1000) { const f = ms(p, i++); t += f; if (p.step(f, script)) changes++; low.scale = Math.min(low.scale, p.scale); low.quality = Math.min(low.quality, p.quality) }
  return { changes, low }
}
/** A screen that shows a picture every `beat` ms, and a graphics card that needs `work` ms for the full picture. */
const screen = (beat: number, work: (p: Pace) => number) => { let owed = 0; return (p: Pace) => { const w = work(p); let n = Math.max(1, Math.floor((w + owed) / beat)); owed = Math.max(0, w + owed - n * beat); if (owed > beat * 0.02) { n++; owed = Math.max(0, owed - beat) } return n * beat } }
const steady = (v: number) => (_: Pace, i: number) => v + (i % 3 - 1) * 0.2

describe('sharpness and richness of the picture', () => {
  it('leaves the picture alone on 60, 50 and 48 Hz and with a cap at 40', () => {
    for (const rate of [144, 60, 50, 48, 40]) {
      const p = new Pace(), r = play(p, 60, steady(1000 / rate))
      expect([rate, r.changes, p.scale, p.quality]).toEqual([rate, 0, 1, 2])
    }
  })
  it('keeps the picture when the screen gets slower in the middle of a run', () => {
    const p = new Pace()
    play(p, 20, steady(16.7)); const r = play(p, 60, steady(20))
    expect(r.changes).toBe(0); expect(p.quality).toBe(2)
  })
  it('lowers the picture when the graphics card cannot follow, and stops where it can', () => {
    const p = new Pace()
    play(p, 60, screen(16.7, (x) => 26 * x.scale ** 2 + 2))
    expect(p.scale).toBeLessThan(0.8); expect(p.scale).toBeGreaterThan(0.55); expect(p.quality).toBe(2)
  })
  it('gives up shadows and depth when a smaller picture is not enough', () => {
    const p = new Pace()
    play(p, 40, screen(16.7, (x) => 20 * x.scale ** 2 + 9 * x.quality + 2))
    expect(p.quality).toBeLessThan(2)
  })
  it('gets both back when the load is gone, and does not swing up and down', () => {
    const p = new Pace()
    play(p, 40, screen(16.7, (x) => 30 * x.scale ** 2 + 10 * x.quality + 4))
    expect(p.quality).toBeLessThan(2)
    play(p, 400, steady(16.7))
    expect([p.scale, p.quality]).toEqual([1, 2])
    expect(play(p, 60, steady(16.7)).changes).toBe(0)
  })
  it('takes back a step up that was too much and waits longer before the next try', () => {
    const p = new Pace(), slow = screen(16.7, (x) => (x.quality === 2 ? 24 : 9) + 3 * x.scale)
    play(p, 60, slow)
    const r = play(p, 600, slow)
    expect(p.quality).toBeLessThan(2); expect(r.changes).toBeLessThan(24)
  })
  it('hands the picture back when a lower one changes nothing, as in a browser held at 30', () => {
    const p = new Pace(), r = play(p, 40, steady(33.3))
    expect(r.low.quality).toBe(0)
    expect([p.scale, p.quality]).toEqual([1, 2])
    expect(play(p, 300, steady(33.3)).changes).toBe(0)
  })
  it('does not blame the picture for slow scripts: it looks once whether fewer things help, and gives the picture back', () => {
    const p = new Pace(), r = play(p, 30, steady(30), 24)
    expect(r.low.scale).toBe(1); expect([p.scale, p.quality]).toEqual([1, 2])
    expect(play(p, 300, steady(30), 24).changes).toBe(0)
  })
  it('draws fewer things on a slow processor instead of a smaller picture, at 60 and at 144 pictures a second', () => {
    for (const beat of [16.7, 1000 / 144]) {
      // 9 ms for the game and 6 ms of drawing calls for every step of quality; the graphics card is bored.
      const p = new Pace(), s = screen(beat, (x) => 9 + 6 * x.quality); let t = 0, low = 1
      while (t < 60_000) { const f = s(p); t += f; p.step(f, 9 + 6 * p.quality); low = Math.min(low, p.scale) }
      expect([beat, low, p.quality < 2]).toEqual([beat, 1, true]); expect(p.aim).toBeLessThan(17)
    }
  })
  it('never takes a busy processor for a slow screen', () => {
    const p = new Pace(); play(p, 5, steady(1000 / 144)); let t = 0
    while (t < 20_000) { const f = 21 - 3 * (2 - p.quality) + (t % 3 - 1) * 0.1; t += f; p.step(f, f - 1) }
    expect(p.quality).toBeLessThan(2); expect(p.aim).toBeLessThan(18)
  })
  it('starts where the device was put and never goes above it', () => {
    const p = new Pace({ quality: 1 })
    play(p, 40, steady(33.3 * 1.4)); play(p, 600, steady(16.7))
    expect(p.quality).toBe(1)
  })
})
