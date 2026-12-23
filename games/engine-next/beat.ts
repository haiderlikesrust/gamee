import { clamp, Rng } from './math'
import { SCALES, Score, type Out } from './audio2'

// Songs for rhythm games. A song is written from a seed: sections, chords, a tune,
// bass, drums and fills. The notes the player has to hit are taken from what is
// heard, so the chart always fits the music. The clock follows the sound card.

export type SongStyle = 'electro' | 'funk' | 'chiptune' | 'tropical'
export type Level = 'easy' | 'normal' | 'hard'
export interface SongOptions { bpm?: number; seed?: number; /** Length in bars of four beats, 16 to 128. */ bars?: number; style?: SongStyle }
export type SectionName = 'intro' | 'verse' | 'build' | 'chorus' | 'break' | 'outro'
export interface Section { name: SectionName; /** First beat and length in beats. */ beat: number; beats: number; /** 0 to 1, for lights and speed. */ energy: number }
export interface SongNote { beat: number; /** Seconds from the start of the song. */ time: number; /** 0 is the leftmost lane. */ lane: number; /** Beats to hold, 0 for a tap. */ length: number; accent: boolean; section: SectionName; /** What the player did with it: '' while it is still to come. */ hit: '' | 'Perfect' | 'Great' | 'Good' | 'Miss'; holding: boolean }
export interface Judgement { word: string; /** 0 for a miss up to 1 for perfect. */ points: number; lane: number; /** Seconds, negative is early. */ error: number; note: SongNote | null }
/** One press or release on a lane, as hud.lanes() reports it. */
export interface Tap { lane: number; down: boolean; /** performance.now() / 1000 of the press. */ at: number }

// ---- Writing the song ---------------------------------------------------------

interface Tone { i: number; d: number; n: number; accent: boolean }
interface Bar { section: Section; first: boolean; last: boolean; chord: number[]; tones: Tone[] }
interface Event { beat: number; inst: string; midi: number; vol: number; pan: number; len: number }
interface Onset { beat: number; midi: number; n: number; accent: boolean; tune: boolean; section: SectionName }
export interface Arrangement { bpm: number; beats: number; style: SongStyle; sections: Section[]; events: Event[]; onsets: Onset[]; insts: string[] }

const STYLES: Record<SongStyle, { bpm: number; scale: number[]; swing: number; roads: number[][]; insts: string[] }> = {
  electro: { bpm: 126, scale: SCALES.minor, swing: 0, roads: [[0, 5, 2, 6], [5, 6, 0, 0], [0, 3, 5, 4], [3, 5, 0, 6]], insts: ['thump', 'clap', 'chipH', 'bassE', 'lead', 'stab', 'glass', 'ping', 'rise', 'cymbal', 'snap', 'shaker'] },
  funk: { bpm: 108, scale: SCALES.dorian, swing: 0.16, roads: [[0, 0, 3, 3], [0, 3, 0, 4], [5, 4, 3, 4], [0, 2, 3, 0]], insts: ['thump', 'snap', 'chipH', 'slap', 'clav', 'organ', 'stab', 'steel', 'cymbal', 'clap', 'rise'] },
  chiptune: { bpm: 148, scale: SCALES.minor, swing: 0, roads: [[0, 5, 2, 6], [0, 6, 5, 4], [3, 0, 5, 4], [2, 6, 0, 5]], insts: ['chipA', 'chipB', 'chipL', 'tri', 'chipK', 'chipS', 'chipH', 'rise'] },
  tropical: { bpm: 112, scale: SCALES.major, swing: 0.06, roads: [[0, 4, 5, 3], [0, 3, 0, 4], [5, 3, 0, 4], [3, 4, 2, 5]], insts: ['thump', 'snap', 'shaker', 'conga', 'upright', 'marimba', 'uke', 'steel', 'flute', 'cymbal', 'rise', 'clap'] },
}
const CELLS: Record<'verse' | 'chorus' | 'break' | 'build', string[]> = {
  verse: ['x...x.x...x.x...', 'x..x..x...x...x.', 'x...x...x.x.x...', '..x.x...x.x.x...', 'x.x...x.x...x...'], chorus: ['x..x..x.x..x..x.', 'x.x.x..x..x.x...', 'x..x..x.x...x.x.', 'x...x.x.x..x..x.', 'x.x.x.x.x..x..x.'],
  break: ['x.......x.......', 'x.......x...x...', 'x.....x.x.......'], build: ['x...x...x...x...', 'x...x...x.x.x.x.'],
}
const ENDS = ['x...x...x.......', 'x..x..x.........', 'x.x.x...x.......']
const ENERGY: Record<SectionName, number> = { intro: 0.35, verse: 0.55, build: 0.7, chorus: 1, break: 0.3, outro: 0.45 }

function plan(bars: number): Section[] {
  const order: [SectionName, number][] = [['verse', 8], ['build', 4], ['chorus', 8], ['verse', 8], ['chorus', 8], ['break', 4], ['chorus', 8]], body: [SectionName, number][] = []
  let left = bars - 8
  for (let i = 0; left >= 8 || (left >= 4 && order[i % 7]![1] === 4); i++) { const p = order[i % 7]!; body.push([p[0], p[1]]); left -= p[1] }
  if (left >= 4) body.splice(Math.max(0, body.length - 1), 0, [body.at(-2)?.[0] === 'build' ? 'verse' : 'build', 4])
  // End on the best part.
  const last = body.at(-1); if (last && last[1] === 8) last[0] = 'chorus'
  let beat = 0
  return ([['intro', 4], ...body, ['outro', 4]] as [SectionName, number][]).map(([name, n]) => { const s = { name, beat, beats: n * 4, energy: ENERGY[name] }; beat += n * 4; return s })
}

/** Writes a whole song. The same options always give the same song. */
export function compose(o: SongOptions = {}): Arrangement {
  const style = o.style ?? 'electro', st = STYLES[style]
  if (!st) throw new Error(`Unknown song style "${style}". Use one of: ${Object.keys(STYLES).join(', ')}`)
  const seed = o.seed ?? 1, rng = new Rng(seed * 7919 + style.length * 131), bpm = clamp(o.bpm ?? st.bpm, 60, 200), bars = clamp(Math.round((o.bars ?? 48) / 4) * 4, 16, 128), scale = st.scale, root = 57 + rng.int(-4, 3)
  const triad = (d: number) => [0, 2, 4, 7].map((k) => pitch(scale, d + k - (d > 3 ? 7 : 0)))
  const roads = rng.shuffle([...st.roads]), sections = plan(bars), sheet: Bar[] = [], themes = new Map<string, Tone[][]>()
  const near = (d: number, chord: number) => { for (const k of [0, 1, -1, 2, -2]) if ([0, 2, 4].includes((((d + k - chord) % 7) + 7) % 7)) return d + k; return d }

  /** Two bars of melody, an answer, and an ending. */
  const theme = (kind: keyof typeof CELLS, road: number[], high: number): Tone[][] => {
    const cells = [rng.pick(CELLS[kind]), rng.pick(CELLS[kind])], end = kind === 'break' ? CELLS.break[0]! : rng.pick(ENDS), out: Tone[][] = []
    let d = high + rng.int(-1, 2)
    const steps: number[] = []
    for (let b = 0; b < 8; b++) {
      const tail = b % 4 === 3, cell = tail ? end : cells[b % 2]!, chord = road[b % road.length]!, bar: Tone[] = []
      let k = 0
      for (let i = 0; i < 16; i++) {
        if (cell[i] !== 'x') continue
        // Bars 3 and 4 answer bars 1 and 2 with the same moves on other chords.
        const id = (b % 2) * 16 + k++, move = b % 4 < 2 && b < 4 ? (steps[id] = Number(rng.weighted({ 1: 3, '-1': 3, 2: 2, '-2': 2, 0: 1, 4: 0.6 }))) : steps[id] ?? rng.sign()
        d = clamp(d + move, high - 4, high + 6)
        if (i % 8 === 0 || tail) d = near(d, chord)
        let n = 1; while (i + n < 16 && cell[i + n] !== 'x' && n < 8) n++
        bar.push({ i, d, n, accent: i % 8 === 0 })
      }
      out.push(bar)
    }
    return out
  }
  for (const s of sections) {
    const n = s.beats / 4, kind = s.name === 'intro' || s.name === 'outro' ? 'verse' : s.name, road = roads[s.name === 'chorus' ? 1 : s.name === 'break' ? 2 : 0]!
    if (!themes.has(kind)) themes.set(kind, theme(kind, road, kind === 'chorus' ? 9 : kind === 'break' ? 7 : 6))
    const t = themes.get(kind)!
    for (let b = 0; b < n; b++) {
      let tones = s.name === 'intro' && b < 2 ? [] : s.name === 'outro' && b >= 2 ? (b === 2 ? [{ i: 0, d: near(7, road[2]!), n: 8, accent: true }] : [{ i: 0, d: 7, n: 12, accent: true }]) : t[b % 8]!
      if (s.name === 'build' && b === n - 1) tones = Array.from({ length: 12 }, (_, i) => ({ i: i < 4 ? i * 2 : i + 4, d: near(5 + Math.floor(i / 2), road[b % 4]!), n: 1, accent: i % 4 === 0 }))
      sheet.push({ section: s, first: b === 0, last: b === n - 1, chord: triad(s.name === 'outro' && b === n - 1 ? 0 : road[b % road.length]!), tones })
    }
  }

  const events: Event[] = [], onsets: Onset[] = []
  const score = new Score((inst, beat, midi, vol, pan, len) => { events.push({ beat, inst, midi, vol, pan, len }) })
  score.root = root; score.scale = scale
  sheet.forEach((bar, b) => {
    for (let i = 0; i < 16; i++) {
      const beat = b * 4 + i / 4 + (i % 2 ? st.swing / 4 : 0), tone = bar.tones.find((t) => t.i === i)
      score.place(i, b, beat, 0.25, bar.chord, bar.section.energy)
      if (tone) onsets.push({ beat, midi: root + 12 + pitch(scale, tone.d), n: tone.n, accent: tone.accent || (bar.first && i === 0), tune: true, section: bar.section.name })
      const beats = BANDS[style](score, bar, tone ?? null)
      if (beats && !tone && bar.section.name !== 'intro' && bar.section.name !== 'outro') onsets.push({ beat, midi: root, n: 1, accent: beats > 1, tune: false, section: bar.section.name })
    }
  })
  events.sort((a, b) => a.beat - b.beat)
  return { bpm, beats: bars * 4, style, sections, events, onsets, insts: st.insts }
}
const pitch = (scale: number[], d: number) => scale[((d % 7) + 7) % 7]! + 12 * Math.floor(d / 7)

/** Plays one step of the band. Returns 1 or 2 when the drums hit something worth tapping. */
const BANDS: Record<SongStyle, (s: Score, bar: Bar, tone: Tone | null) => number> = {
  electro(s, bar, tone) {
    const name = bar.section.name, full = name === 'chorus', low = s.root - 24 + s.chord[0]!
    if (name === 'verse' || full || (name === 'intro' && s.bar > 1)) s.hit('thump', 'x...x...x...x...', full ? 0.5 : 0.42); else if (name === 'build') s.hit('thump', bar.last ? 'x.x.x.x.xxxxxxxx' : 'x...x...x...x...', 0.4)
    if (name === 'verse' || full) s.hit('clap', '....x.......x...', full ? 0.3 : 0.2)
    if (name === 'build') s.hit('snap', bar.last ? 'x.x.x.x.xxxx....' : 'x...x...x...x...', 0.14)
    if (name !== 'break') s.hit('chipH', full ? 'x.X.x.X.x.X.x.X.' : '..x...x...x...x.', 0.1, 0.2)
    if (full || name === 'verse') s.hit('shaker', 'xoxoxoxoxoxoxoxo', 0.06, -0.3)
    if (full ? s.i % 4 !== 0 && s.i % 2 === 0 : name === 'verse' ? 'x.....x...x.....'[s.i] === 'x' : name === 'build' && s.i % 2 === 0) s.put('bassE', low + (full && s.i === 14 ? 7 : 0), full ? 0.42 : 0.36, 0, 2)
    if (s.i === 0 && name !== 'chorus') for (let j = 0; j < 4; j++) s.put('glass', s.root + s.chord[j]!, 0.09, (j - 1.5) * 0.3, 16)
    if (full && (s.i === 0 || s.i === 3 || s.i === 6 || s.i === 10)) s.stack('stab', 0.11, 0)
    if ((name === 'verse' || name === 'break') && s.i % 2 === 0) s.put('ping', s.root + 12 + s.tone([0, 2, 1, 3, 2, 3, 1, 2][s.i / 2]!), 0.09, s.i % 4 ? 0.5 : -0.5)
    if (tone) s.put('lead', s.root + 12 + pitch(s.scale, tone.d), full ? 0.2 : 0.15, 0, tone.n * 0.9)
    accents(s, bar)
    return s.i % 4 === 0 && name !== 'break' ? 1 : 0
  },
  funk(s, bar, tone) {
    const name = bar.section.name, full = name === 'chorus', calm = name === 'break' || name === 'intro', low = s.root - 24 + s.chord[0]!
    if (!calm || s.bar > 1) s.hit('thump', bar.last ? 'X.....x...x.x...' : 'X.....x...x..x..', 0.42)
    if (!calm) s.hit('snap', bar.last ? '....X..o.o..X.xx' : '....X..o.o..X..o', 0.3)
    s.hit('chipH', 'x.xox.xxx.xox.xx', calm ? 0.07 : 0.11, 0.25)
    const b = (full ? ['0..0..7.0..7.a..', '0..0..7.a.7.5.7.'] : ['0--.0.7...a.7...', '0--.0...7..a..c.'])[s.bar % 2]![s.i]!
    if (b !== '.' && b !== '-') s.put('slap', low + parseInt(b, 36), 0.44, 0, 2)
    const c = '..x..x.x..x..xo.'[s.i]; if (c !== '.' && name !== 'break') for (let j = 1; j < 4; j++) s.put('clav', s.root + 12 + s.chord[j]!, c === 'o' ? 0.06 : 0.12, 0.35)
    if (s.i === 0 && (name === 'break' || full)) for (let j = 0; j < 4; j++) s.put('organ', s.root + s.chord[j]!, 0.06, (j - 1.5) * 0.3, 15)
    if (full && (s.i === 0 || s.i === 6)) s.stack('stab', 0.14, 0, 12)
    if (tone) s.put(full ? 'steel' : 'organ', s.root + 12 + pitch(s.scale, tone.d), full ? 0.26 : 0.17, -0.1, tone.n * 0.8)
    accents(s, bar)
    return s.i === 4 || s.i === 12 ? 2 : s.i === 0 || s.i === 10 ? 1 : 0
  },
  chiptune(s, bar, tone) {
    const name = bar.section.name, full = name === 'chorus', calm = name === 'break'
    if (!calm) s.hit('chipK', full ? 'x...x...x...x.x.' : 'x.......x.x.....', 0.3)
    if (!calm && name !== 'intro') s.hit('chipS', name === 'build' ? (bar.last ? 'x.x.x.x.xxxxxxxx' : 'x...x...x...x...') : bar.last ? '....x.......x.xx' : '....x.......x...', 0.24)
    s.hit('chipH', full ? 'xoxoxoxoxoxoxoxo' : 'x.o.x.o.x.o.x.o.', 0.1, 0.2)
    if (s.i % 2 === 0) s.put('tri', s.root - 24 + s.chord[0]! + (s.i % 4 === 2 ? 12 : 0), 0.4, 0, 1.7)
    s.put('chipB', s.root + 12 + s.tone(s.i % 4), full ? 0.08 : 0.055, 0.4)
    if (tone) { s.put(calm ? 'chipL' : 'chipA', s.root + 12 + pitch(s.scale, tone.d), calm ? 0.14 : 0.2, -0.1, tone.n * 0.85); if (full) s.put('chipB', s.root + 24 + pitch(s.scale, tone.d), 0.07, 0.3) }
    if (bar.first && s.i === 0 && name === 'build') s.put('rise', 60, 0.14)
    return s.i === 4 || s.i === 12 ? 2 : s.i === 0 || s.i === 8 ? 1 : 0
  },
  tropical(s, bar, tone) {
    const name = bar.section.name, full = name === 'chorus', calm = name === 'break', low = s.root - 24 + s.chord[0]!
    if (!calm) s.hit('thump', full ? 'x...x...x...x...' : 'x..x....x..x....', 0.42)
    if (full) s.hit('snap', '...x..x....x..x.', 0.16, 0.1)
    s.hit('shaker', 'XoxoXoxoXoxoXoxo', 0.12, 0.4)
    if (!calm) { s.hit('conga', '......x...x...x.', 0.2, -0.4); s.hit('conga', '..o.x.....o.x...', 0.16, -0.25, 67) }
    if (s.i === 0 || s.i === 6 || s.i === 8 || s.i === 14) s.put('upright', low + (s.i === 6 ? 7 : 0), s.i ? 0.38 : 0.5)
    if (s.i % 4 === 2 && name !== 'intro') s.stack('uke', full ? 0.16 : 0.12, 0, 0, 0.06)
    if (s.i % 8 === 0 || s.i % 8 === 3 || s.i % 8 === 6) s.put('marimba', s.root + s.tone(s.i % 8 === 0 ? 0 : s.i % 8 === 3 ? 2 : 1), 0.2, -0.35)
    if (tone) s.put(calm ? 'flute' : 'steel', s.root + 12 + pitch(s.scale, tone.d), calm ? 0.2 : full ? 0.32 : 0.26, 0.1, tone.n * 0.9)
    accents(s, bar)
    return s.i === 0 || s.i === 8 ? 1 : full && (s.i === 6 || s.i === 14) ? 1 : 0
  },
}
function accents(s: Score, bar: Bar) {
  if (bar.first && s.i === 0 && (bar.section.name === 'chorus' || bar.section.name === 'outro')) s.put('cymbal', 60, 0.24, 0.15)
  if (bar.section.name === 'build' && s.bar % 4 === 2 && s.i === 0) s.put('rise', 60, 0.2)
}

// ---- Notes to hit -------------------------------------------------------------

const LEVELS: Record<Level, { gap: number; grid: number; drums: number }> = { easy: { gap: 1, grid: 1, drums: 2 }, normal: { gap: 0.5, grid: 0.5, drums: 1 }, hard: { gap: 0.25, grid: 0.25, drums: 0.5 } }

/** Picks the notes for a difficulty and spreads them over the lanes. */
export function writeChart(a: Arrangement, level: Level = 'normal', lanes = 4): SongNote[] {
  const L = LEVELS[level]
  if (!L) throw new Error(`Unknown difficulty "${level}". Use easy, normal or hard`)
  const on = (beat: number, k: number) => Math.abs(beat / k - Math.round(beat / k)) < 0.18
  const wanted = a.onsets.filter((o) => o.beat >= 4 && on(o.beat, L.grid)).map((o) => ({ o, weight: (on(o.beat, 4) ? 4 : on(o.beat, 2) ? 3 : on(o.beat, 1) ? 2 : on(o.beat, 0.5) ? 1 : 0) + (o.tune ? 2.5 : 0) + (o.accent ? 0.5 : 0) }))
  const chosen: Onset[] = []
  for (const { o } of [...wanted].sort((x, y) => y.weight - x.weight || x.o.beat - y.o.beat)) {
    // Drums only fill the holes the tune leaves.
    const gap = (o.tune ? L.gap : Math.max(L.drums, L.gap)) - 0.09
    if (!chosen.some((c) => Math.abs(c.beat - o.beat) < gap)) chosen.push(o)
  }
  chosen.sort((x, y) => x.beat - y.beat)

  const spb = 60 / a.bpm, out: SongNote[] = [], range = new Map<SectionName, [number, number]>()
  for (const o of chosen) if (o.tune) { const r = range.get(o.section); range.set(o.section, r ? [Math.min(r[0], o.midi), Math.max(r[1], o.midi)] : [o.midi, o.midi]) }
  let lane = Math.min(1, lanes - 1), midi = 0, same = 0
  chosen.forEach((o, k) => {
    const [lo, hi] = range.get(o.section) ?? [o.midi, o.midi + 1], next = chosen[k + 1], gap = k ? o.beat - chosen[k - 1]!.beat : 9
    let to = o.tune ? clamp(Math.floor(((o.midi - lo) / (hi - lo + 0.001)) * lanes), 0, lanes - 1) : (lane + 2) % lanes
    if (lanes > 1 && to === lane && k && (o.midi !== midi || gap < 0.45 || same > 1)) { const way = Math.sign(o.midi - midi) || (k % 2 ? 1 : -1); to = lane + way; if (to < 0 || to >= lanes) to = lane - way }
    same = to === lane ? same + 1 : 0; lane = to; midi = o.midi
    const room = (next ? next.beat - o.beat : 4) - 0.5, hold = o.tune && o.n >= 6 && room >= 1 ? Math.min(o.n / 4, Math.floor(room * 2) / 2) : 0
    const note = (l: number, length: number): SongNote => ({ beat: o.beat, time: o.beat * spb, lane: l, length, accent: o.accent, section: o.section, hit: '', holding: false })
    out.push(note(lane, hold))
    if (level === 'hard' && lanes > 2 && o.accent && o.section === 'chorus' && on(o.beat, 4)) out.push(note((lane + 2) % lanes, 0))
  })
  return out
}

const WINDOWS = [['Perfect', 0.045, 1], ['Great', 0.09, 0.7], ['Good', 0.135, 0.4]] as const
export const LAST_WINDOW = WINDOWS[2][1]
/** Turns a timing error in seconds into a word and points. Null when it is too far off to count. */
export function judge(error: number, ease = 1): { word: 'Perfect' | 'Great' | 'Good'; points: number } | null {
  for (const [word, within, points] of WINDOWS) if (Math.abs(error) <= within * ease) return { word, points }
  return null
}

/** The notes of one difficulty and what became of them. */
export class Chart {
  private from = 0
  private seen: SongNote[] = []
  private said: Judgement[] = []
  /** Widens every timing window. 1.3 is forgiving. */
  ease = 1
  constructor(readonly notes: SongNote[], private readonly beatSeconds: number, private readonly clock: (at?: number) => number) {}
  /** Notes to draw: from `behind` beats ago to `ahead` beats from now. The list is reused, do not keep it. */
  near(ahead = 6, behind = 1): SongNote[] {
    const now = this.clock() / this.beatSeconds, list = this.seen; list.length = 0
    while (this.from < this.notes.length && this.notes[this.from]!.beat + this.notes[this.from]!.length < now - 8) this.from++
    for (let i = this.from; i < this.notes.length; i++) { const n = this.notes[i]!; if (n.beat > now + ahead) break; if (n.beat + n.length >= now - behind) list.push(n) }
    return list
  }
  /** A press on a lane. Returns the judgement, or null when no note was close. */
  tap(lane: number, at?: number): Judgement | null {
    const t = this.clock(at)
    let best: SongNote | null = null
    for (let i = this.from; i < this.notes.length; i++) { const n = this.notes[i]!; if (n.time > t + 0.4) break; if (n.lane === lane && !n.hit && (!best || Math.abs(n.time - t) < Math.abs(best.time - t))) best = n }
    const j = best && judge(t - best.time, this.ease)
    if (!best || !j) return null
    best.hit = j.word; best.holding = best.length > 0
    return { word: j.word, points: j.points, lane, error: t - best.time, note: best }
  }
  /** A release. Only matters for notes that have to be held. */
  lift(lane: number, at?: number): Judgement | null {
    const n = this.notes.find((x) => x.holding && x.lane === lane)
    if (!n) return null
    n.holding = false
    const left = n.time + n.length * this.beatSeconds - this.clock(at)
    return left > 0.2 * this.ease ? { word: 'Let go', points: 0, lane, error: -left, note: n } : { word: 'Held', points: 0.5, lane, error: 0, note: n }
  }
  /** One update of the game: give it hud.lanes() and it returns every hit, hold and miss. The list is reused. */
  play(taps: readonly Tap[]): Judgement[] {
    const out = this.said; out.length = 0
    for (const t of taps) { const j = t.down ? this.tap(t.lane, t.at) : this.lift(t.lane, t.at); if (j) out.push(j) }
    const now = this.clock()
    for (let i = this.from; i < this.notes.length; i++) {
      const n = this.notes[i]!
      if (n.time > now) break
      if (!n.hit && now - n.time > LAST_WINDOW * this.ease + 0.02) { n.hit = 'Miss'; out.push({ word: 'Miss', points: 0, lane: n.lane, error: now - n.time, note: n }) }
      else if (n.holding && now >= n.time + n.length * this.beatSeconds) { n.holding = false; out.push({ word: 'Held', points: 0.5, lane: n.lane, error: 0, note: n }) }
    }
    return out
  }
}

// ---- Playing it ---------------------------------------------------------------

/**
 * The sound card's clock only moves in blocks of a few milliseconds. This follows it
 * with the smooth clock of the page, so notes glide and presses are timed exactly.
 */
export class BeatClock {
  private base = NaN
  sync(page: number, sound: number) { const d = sound - page; if (!(Math.abs(d - this.base) < 0.06)) this.base = d; else this.base += (d - this.base) * 0.08 }
  at(page: number) { return page + this.base }
  get set() { return !Number.isNaN(this.base) }
}

const LOOK_AHEAD = 0.4
export class Song {
  readonly bpm: number
  /** Length in beats and in seconds. */
  readonly beats: number; readonly length: number
  readonly sections: Section[]
  /** Seconds a player hears the music late, for example with wireless headphones. The settings screen changes it. */
  offset = 0
  playing = false
  private clock = new BeatClock()
  private zero: number | null = null
  private still = -9; private lost = 0; private next = 0; private counted = 0; private latency = 0; private live = false; private lead = 0
  constructor(readonly arrangement: Arrangement, private out: Out) { const a = arrangement; this.bpm = a.bpm; this.beats = a.beats; this.length = (a.beats * 60) / a.bpm; this.sections = a.sections }
  /** Starts after four counted beats. Call it in startRun. */
  start() { this.lead = 240 / this.bpm + 0.4; this.still = -this.lead; this.zero = null; this.next = 0; this.counted = 0; this.clock = new BeatClock(); this.playing = true; return this }
  stop() { this.playing = false }
  /** Seconds into the song as the player hears it. Negative while counting in. */
  get time() { return this.timeAt(performance.now() / 1000) }
  /** The same for a moment in the past, in seconds of performance.now(). */
  timeAt(page: number) { return (this.live && this.zero !== null ? this.clock.at(page) - this.zero : this.still) - this.latency - this.offset }
  get beat() { return (this.time * this.bpm) / 60 }
  /** 0 to 1. */
  get progress() { return clamp(this.time / this.length) }
  get done() { return this.time > this.length + 1.2 }
  get section(): Section { const b = this.beat; let s = this.sections[0]!; for (const x of this.sections) if (x.beat <= b) s = x; return s }
  /** 1 on the beat, falling to 0 before the next one. For lights and bouncing. */
  get pulse() { const b = this.beat; return b < 0 ? 0 : (1 - (b % 1)) ** 2 }
  /** Notes for the player. Call it once in startRun and keep the result. */
  chart(level: Level = 'normal', lanes = 4) { return new Chart(writeChart(this.arrangement, level, lanes), 60 / this.bpm, (at) => (at === undefined ? this.time : this.timeAt(at))) }
  judge(error: number, ease = 1) { return judge(error, ease) }

  /** Called by the engine every frame. sound is the audio clock, or null while it stands still. */
  frame(dt: number, sound: number | null, latency: number, paused: boolean) {
    if (!this.playing) return
    const page = performance.now() / 1000
    if (sound === null) {
      this.live = false
      if (paused) return
      // No sound at all: the song still has to go on.
      this.lost += dt; if (this.zero !== null && this.lost > 1) this.zero = null
      if (this.zero === null) this.still += dt
      return
    }
    this.lost = 0; this.latency = clamp(latency, 0, 0.35)
    this.clock.sync(page, sound); this.live = true
    if (this.zero === null) { this.zero = this.clock.at(page) - this.still; const from = (this.still * this.bpm) / 60; while (this.next < this.arrangement.events.length && this.arrangement.events[this.next]!.beat < from) this.next++ }
    this.still = this.clock.at(page) - this.zero
    const beat = 60 / this.bpm, until = sound + LOOK_AHEAD
    while (this.counted < 4 && this.zero + (this.counted - 4) * beat < until) { const at = this.zero + (this.counted - 4) * beat; if (at > sound - 0.02) this.out('block', Math.max(sound, at), this.counted ? 67 : 72, 0.3, 0, 0); this.counted++ }
    for (const list = this.arrangement.events; this.next < list.length; this.next++) { const e = list[this.next]!, at = this.zero + e.beat * beat; if (at > until) break; if (at > sound - 0.03) this.out(e.inst, Math.max(sound, at), e.midi, e.vol, e.pan, e.len * beat) }
  }
}
