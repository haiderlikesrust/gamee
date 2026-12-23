import { describe, expect, it } from 'vitest'
import { INST2, LOOPS2, MOODS2, Score, SOUNDS2, type Written } from '../games/engine/audio2'
import { BeatClock, Chart, compose, judge, writeChart, type SongStyle } from '../games/engine/beat'
import { Stock } from '../games/engine/coin'
import { icon, inkOn, mmss, nth, short } from '../games/engine/hud2'

const STYLES: SongStyle[] = ['electro', 'funk', 'chiptune', 'tropical']

describe('songs', () => {
  it('writes the same song for the same seed and another for another', () => {
    const a = compose({ bpm: 120, seed: 5, bars: 24, style: 'funk' })
    expect(compose({ bpm: 120, seed: 5, bars: 24, style: 'funk' })).toEqual(a)
    expect(compose({ bpm: 120, seed: 6, bars: 24, style: 'funk' }).events).not.toEqual(a.events)
  })

  it.each(STYLES)('fills the whole length in %s with notes that can be played', (style) => {
    const a = compose({ bpm: 128, seed: 2, bars: 32, style })
    expect(a.beats).toBe(128)
    expect(a.sections.reduce((n, s) => n + s.beats, 0)).toBe(a.beats)
    a.sections.forEach((s, i) => expect(s.beat).toBe(i ? a.sections[i - 1]!.beat + a.sections[i - 1]!.beats : 0))
    for (const e of a.events) { expect(Number.isFinite(e.midi)).toBe(true); expect(e.beat).toBeGreaterThanOrEqual(0); expect(e.beat).toBeLessThan(a.beats); expect(a.insts).toContain(e.inst) }
    for (let bar = 0; bar < 32; bar++) expect(a.events.some((e) => e.beat >= bar * 4 && e.beat < bar * 4 + 4)).toBe(true)
  })

  it('keeps bars and tempo inside sensible limits', () => {
    expect(compose({ bars: 1 }).beats).toBe(64)
    expect(compose({ bars: 5000 }).beats).toBe(512)
  })
})

describe('charts', () => {
  const song = compose({ bpm: 120, seed: 9, bars: 32, style: 'electro' })

  it('gets denser with the level and stays on the lanes', () => {
    const count = (['easy', 'normal', 'hard'] as const).map((l) => writeChart(song, l, 4).length)
    expect(count[0]).toBeGreaterThan(20)
    expect(count[1]).toBeGreaterThan(count[0]!)
    expect(count[2]).toBeGreaterThan(count[1]!)
    for (const lanes of [1, 2, 3, 4, 5, 6]) {
      const notes = writeChart(song, 'hard', lanes)
      expect(new Set(notes.map((n) => n.lane)).size).toBe(lanes)
      for (const n of notes) { expect(n.lane).toBeGreaterThanOrEqual(0); expect(n.lane).toBeLessThan(lanes) }
    }
  })

  it('never asks for a lane that is still held or for the same lane twice at once', () => {
    for (const style of STYLES) for (const lanes of [2, 4, 6]) {
      const free = new Array<number>(lanes).fill(-1)
      let last = -1
      for (const n of writeChart(compose({ bpm: 130, seed: 3, style }), 'hard', lanes)) {
        expect(n.beat).toBeGreaterThanOrEqual(last)
        expect(n.beat).toBeGreaterThan(free[n.lane]!)
        last = n.beat; free[n.lane] = n.beat + n.length
      }
    }
  })

  it('judges by distance, wider when eased', () => {
    expect(judge(0)?.word).toBe('Perfect')
    expect(judge(-0.03)?.word).toBe(judge(0.03)?.word)
    expect(judge(0.5)).toBeNull()
    const words = [0, 0.07, 0.12].map((e) => judge(e)?.points ?? 0)
    expect(words[0]).toBeGreaterThan(words[1]!)
    expect(words[1]).toBeGreaterThan(words[2]!)
    expect(judge(0.07, 1.6)!.points).toBeGreaterThan(judge(0.07)!.points)
  })

  it('returns hits, misses and holds once each', () => {
    let now = 0
    const note = (beat: number, lane: number, length = 0) => ({ beat, time: beat * 0.5, lane, length, accent: false, section: 'verse' as const, hit: '' as const, holding: false })
    const chart = new Chart([note(2, 0), note(4, 1, 2), note(8, 0), note(10, 1, 4)], 0.5, (at) => at ?? now)
    expect(chart.near(3, 1).length).toBe(1)
    now = 1.01
    expect(chart.play([{ lane: 0, down: true, at: 1.01 }]).map((j) => [j.word, j.lane])).toEqual([['Perfect', 0]])
    expect(chart.play([{ lane: 0, down: true, at: 1.02 }])).toEqual([])
    now = 2
    expect(chart.play([{ lane: 1, down: true, at: 2 }]).map((j) => j.word)).toEqual(['Perfect'])
    now = 3.01
    expect(chart.play([]).map((j) => j.word)).toEqual(['Held'])
    now = 4.5
    expect(chart.play([]).map((j) => j.word)).toEqual(['Miss'])
    expect(chart.play([])).toEqual([])
    now = 5
    chart.play([{ lane: 1, down: true, at: 5 }])
    now = 5.4
    expect(chart.play([{ lane: 1, down: false, at: 5.4 }]).map((j) => j.word)).toEqual(['Let go'])
  })

  it('follows the sound smoothly and jumps when it stalled', () => {
    const c = new BeatClock()
    expect(c.set).toBe(false)
    c.sync(10, 2)
    expect(c.at(10.5)).toBeCloseTo(2.5)
    c.sync(11, 3.01)
    expect(c.at(11)).toBeGreaterThan(3)
    expect(c.at(11)).toBeLessThan(3.01)
    c.sync(12, 3.5)
    expect(c.at(12)).toBeCloseTo(3.5)
  })
})

describe('music and sound data', () => {
  it.each(Object.entries(MOODS2) as [string, Written][])('%s has whole bars, finite notes and only its own instruments', (_name, mood) => {
    const heard = new Set<string>()
    let bad = 0, count = 0
    const score = new Score((inst, at, midi, vol) => { count++; heard.add(inst); if (!Number.isFinite(at) || !Number.isFinite(midi) || !(vol >= 0)) bad++ })
    for (const energy of [0.2, 0.5, 0.95]) for (let k = 0; k < mood.steps * mood.form.length * 4; k++) { score.set(k, mood, energy, k * 0.12, 0.12); mood.play(score) }
    expect(bad).toBe(0)
    expect(count).toBeGreaterThan(100)
    for (const i of heard) { expect(mood.insts).toContain(i); expect(INST2).toHaveProperty(i) }
    for (const f of mood.form) expect(mood.parts).toHaveProperty(f.toUpperCase())
    for (const p of Object.values(mood.parts)) for (const line of p.tune ?? []) expect(line.length).toBe(mood.steps)
  })

  it('makes sound without broken samples', () => {
    for (const [name, r] of [...Object.entries(SOUNDS2), ...Object.entries(LOOPS2)]) {
      const sr = 8000, make = r.make(sr), n = Math.floor(Math.min(1, r.seconds) * sr)
      let top = 0
      for (let i = 0; i < n; i++) { const v = make(i / sr, i); if (!Number.isFinite(v)) throw new Error(`${name} breaks at ${i}`); top = Math.max(top, Math.abs(v)) }
      expect(top, name).toBeGreaterThan(0.01)
      expect(r.seconds, name).toBeLessThanOrEqual(8)
    }
  })
})

describe('used items', () => {
  it('counts down at once and is not counted twice when the page answers', () => {
    const s = new Stock(true)
    s.set({ food: 3 }, 0)
    expect(s.take('food', 1)).toBe(true)
    expect(s.count('food')).toBe(2)
    s.set({ food: 2 }, 1.2)
    expect(s.count('food')).toBe(2)
  })

  it('keeps a use the page has not counted yet', () => {
    const s = new Stock(true)
    s.set({ food: 3 }, 0)
    s.take('food', 1)
    s.set({ food: 3 }, 1.05)
    expect(s.count('food')).toBe(2)
  })

  it('has nothing to take when it is empty and gives back what was not reported', () => {
    const s = new Stock(true)
    s.set({ life: 1 }, 0)
    expect(s.take('life', 1)).toBe(true)
    expect(s.take('life', 1)).toBe(false)
    s.undo(['life'])
    expect(s.count('life')).toBe(1)
  })
})

describe('display helpers', () => {
  it('writes times, places and short numbers', () => {
    expect([0, 9.2, 61, 600].map(mmss)).toEqual(['0:00', '0:10', '1:01', '10:00'])
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 103, 111].map(nth)).toEqual(['st', 'nd', 'rd', 'th', 'th', 'th', 'th', 'st', 'nd', 'rd', 'th'])
    expect([950, 9999, 12_500, 250_000, 1_500_000].map(short)).toEqual(['950', '9,999', '12.5k', '250k', '1.5M'])
  })

  it('finds icons by name, other name, picture and letters, and says which exist', () => {
    expect(icon('shield')).toContain('<svg')
    expect(icon('sword')).toBe(icon('blade'))
    expect(icon('assets/hat.png')).toContain('<img src="assets/hat.png"')
    expect(icon('A&')).toContain('A&#38;')
    expect(() => icon('dragon')).toThrow(/Unknown icon "dragon".*heart/)
    expect(() => icon('assets/x.png" onerror="y')).toThrow(/Unknown icon/)
  })

  it('puts dark ink on light colours and light ink on dark ones', () => {
    expect(inkOn('#ffd84d')).toBe('#1d1a14')
    expect(inkOn('#1f3a8a')).toBe('#ffffff')
  })
})
