import * as THREE from 'three'
import { tape } from './tape'
import { bell, bp, env, hp, INST2, LOOPS2, lp, MOODS2, notes, nz, osc, sat, Score, soft, SOUNDS2, type Mood2, type Recipe, type Written } from './audio2'
import { compose, Song, type SongOptions } from './beat'
import { clamp, Rng, TAU } from './math'

// Every sound is computed when it is first needed. No files. Nothing plays
// before the player clicks or presses a key, because browsers do not allow it.
// audio2.ts holds the second half of the sounds and moods, beat.ts the songs.

const rng = new Rng(99)
const gun = (body: number, noiseHz: number, len: number, zap: number, grit = 1): Recipe['make'] => (sr) => {
  const o = osc(sr), z = osc(sr), l = lp(sr), tail = lp(sr), h = hp(sr)
  return (t) => {
    const n = nz()
    return sat(o(body * (0.35 + Math.exp(-t / 0.022) * 1.6)) * env(t, 0.001, len * 0.42) * 1.1 + l(n, noiseHz * (0.12 + Math.exp(-t / 0.03))) * env(t, 0.0006, len * 0.34) * 1.5 * grit + h(n, 4200) * Math.exp(-t / 0.0045) * 0.8 + z(zap * (0.18 + Math.exp(-t / 0.028))) * env(t, 0.001, 0.045) * 0.36 + tail(n, 700) * Math.exp(-t / (len * 1.4)) * 0.7, 1.7) * 0.8
  }
}

const R: Record<string, Recipe> = {
  ...SOUNDS2,
  rifle: { seconds: 0.42, volume: 0.42, make: gun(120, 5200, 0.16, 1500) }, pistol: { seconds: 0.36, volume: 0.42, make: gun(165, 6400, 0.12, 2100, 0.8) }, shotgun: { seconds: 0.7, volume: 0.6, make: gun(82, 3600, 0.28, 700, 1.4) }, cannon: { seconds: 0.9, volume: 0.65, make: gun(58, 2200, 0.4, 420, 1.2) },
  laser: { seconds: 0.3, volume: 0.32, make: (sr) => { const o = osc(sr), p = osc(sr); return (t) => sat(o(240 + 1100 * Math.exp(-t / 0.05)) + 0.5 * p(122 + 560 * Math.exp(-t / 0.05)), 1.3) * env(t, 0.003, 0.07) * 0.6 } },
  impact: { seconds: 0.18, volume: 0.35, make: (sr) => { const l = lp(sr), o = osc(sr); return (t) => l(nz(), 2600 * Math.exp(-t / 0.04) + 300) * env(t, 0.0005, 0.03) * 1.3 + o(210 * Math.exp(-t / 0.05) + 60) * env(t, 0.001, 0.03) * 0.5 } },
  hit: { seconds: 0.12, volume: 0.5, make: (sr) => { const o = osc(sr), h = hp(sr); return (t) => o(1050 * Math.exp(-t / 0.05) + 380) * env(t, 0.0006, 0.022) * 0.8 + h(nz(), 3000) * Math.exp(-t / 0.006) * 0.4 } },
  headshot: { seconds: 0.5, volume: 0.42, make: () => (t) => bell(t, 1320, [[1, 0.6, 0.09], [1.5, 0.4, 0.13], [2.76, 0.25, 0.05]]) * env(t, 0.0008, 0.4) },
  kill: { seconds: 0.45, volume: 0.42, make: () => notes([523, 784], 0.055, (t, f) => bell(t, f, [[1, 0.6, 0.12], [2, 0.25, 0.08], [3.01, 0.12, 0.04]]) * Math.min(1, t * 500)) },
  step: { seconds: 0.14, volume: 0.17, make: (sr) => { const l = lp(sr), b = bp(sr); return (t) => l(nz(), 900 * Math.exp(-t / 0.03) + 140) * env(t, 0.002, 0.028) * 1.7 + b(nz(), 320, 0.5) * env(t, 0.002, 0.018) * 0.7 } },
  jump: { seconds: 0.2, volume: 0.24, make: (sr) => { const b = bp(sr), o = osc(sr); return (t) => b(nz(), 500 + 1500 * t * 5, 0.6) * env(t, 0.03, 0.05) * 0.9 + o(180 + 420 * t * 4) * env(t, 0.006, 0.05) * 0.28 } },
  land: { seconds: 0.24, volume: 0.38, make: (sr) => { const l = lp(sr), o = osc(sr); return (t) => o(95 * Math.exp(-t / 0.08) + 42) * env(t, 0.002, 0.06) + l(nz(), 700) * env(t, 0.002, 0.04) * 1.1 } },
  pickup: { seconds: 0.4, volume: 0.32, make: () => notes([587, 880, 1175], 0.05, soft(0.09)) }, coin: { seconds: 0.5, volume: 0.3, make: () => notes([988, 1319], 0.07, (t, f) => bell(t, f, [[1, 0.6, 0.16], [2, 0.2, 0.08], [3, 0.15, 0.05]]) * Math.min(1, t * 700)) },
  heal: { seconds: 0.8, volume: 0.3, make: () => notes([440, 554, 659, 880], 0.08, soft(0.2)) }, powerup: { seconds: 0.9, volume: 0.34, make: () => notes([392, 523, 659, 784, 1047], 0.07, soft(0.18)) },
  reload: { seconds: 0.62, volume: 0.4, make: (sr) => { const b = bp(sr), c = bp(sr); const ck = (u: number, f: number, g: number) => (u > 0 ? g * Math.exp(-u / 0.012) * (b(nz(), f, 0.25) + 0.4 * Math.sin(u * TAU * f * 0.5)) : 0); return (t) => ck(t - 0.02, 1500, 0.9) + ck(t - 0.28, 1100, 0.8) + ck(t - 0.46, 2100, 1.1) + (t > 0.3 && t < 0.44 ? c(nz(), 1700, 0.7) * 0.12 : 0) } },
  empty: { seconds: 0.08, volume: 0.35, make: (sr) => { const b = bp(sr); return (t) => b(nz(), 2400, 0.3) * Math.exp(-t / 0.008) } }, click: { seconds: 0.07, volume: 0.22, make: () => (t) => Math.sin(t * TAU * 900) * env(t, 0.001, 0.012) }, buy: { seconds: 0.7, volume: 0.34, make: () => notes([659, 988, 1319], 0.08, (t, f) => bell(t, f, [[1, 0.6, 0.2], [2, 0.2, 0.1]]) * Math.min(1, t * 500)) }, deny: { seconds: 0.26, volume: 0.28, make: () => notes([233, 196], 0.09, soft(0.07)) },
  explosion: { seconds: 1.5, volume: 0.7, make: (sr) => { const l = lp(sr), r = lp(sr), o = osc(sr); return (t) => sat(l(nz(), 3800 * Math.exp(-t / 0.13) + 130) * env(t, 0.002, 0.24) * 2 + o(70 * Math.exp(-t / 0.25) + 28) * env(t, 0.003, 0.3) + r(nz(), 260) * env(t, 0.05, 0.5) * 1.4, 1.5) * 0.8 } },
  swing: { seconds: 0.3, volume: 0.36, make: (sr) => { const b = bp(sr); return (t) => b(nz(), 380 + 2100 * Math.sin(Math.min(1, t / 0.2) * Math.PI), 0.55) * Math.sin(Math.min(1, t / 0.24) * Math.PI) ** 2 * 0.9 } }, clang: { seconds: 0.8, volume: 0.36, make: (sr) => { const h = hp(sr); return (t) => bell(t, 620, [[1, 0.4, 0.1], [1.48, 0.35, 0.16], [2.31, 0.3, 0.12], [3.9, 0.2, 0.07], [5.2, 0.12, 0.05]]) * Math.min(1, t * 900) + h(nz(), 3500) * Math.exp(-t / 0.008) * 0.5 } },
  slash: { seconds: 0.26, volume: 0.45, make: (sr) => { const b = bp(sr), l = lp(sr); return (t) => b(nz(), 2900 * Math.exp(-t / 0.08) + 500, 0.45) * env(t, 0.004, 0.05) * 0.8 + l(nz(), 480) * env(t, 0.004, 0.05) * 1.3 } }, hurt: { seconds: 0.34, volume: 0.5, make: (sr) => { const o = osc(sr), l = lp(sr); return (t) => sat(o(150 * Math.exp(-t / 0.09) + 55) * env(t, 0.002, 0.08) + l(nz(), 900) * env(t, 0.001, 0.045), 1.4) * 0.8 } },
  death: { seconds: 0.8, volume: 0.45, make: (sr) => { const o = osc(sr), l = lp(sr); return (t) => sat(o(300 * Math.exp(-t / 0.2) + 48) * env(t, 0.003, 0.2) * 0.8 + l(nz(), 1500 * Math.exp(-t / 0.1) + 120) * env(t, 0.002, 0.12) * 0.9, 1.3) * 0.7 } },
  dash: { seconds: 0.36, volume: 0.34, make: (sr) => { const b = bp(sr); return (t) => b(nz(), 2400 * Math.exp(-t / 0.13) + 260, 0.6) * env(t, 0.015, 0.09) * 1.1 } }, boost: { seconds: 0.9, volume: 0.42, make: (sr) => { const b = bp(sr), o = osc(sr); return (t) => b(nz(), 500 + 2600 * Math.min(1, t * 4), 0.5) * env(t, 0.05, 0.25) * 0.8 + o(110 + 260 * Math.min(1, t * 3)) * env(t, 0.03, 0.2) * 0.4 } },
  splash: { seconds: 0.7, volume: 0.4, make: (sr) => { const b = bp(sr), l = lp(sr); return (t) => b(nz(), 900 + 600 * Math.sin(t * 60), 0.5) * env(t, 0.006, 0.13) + l(nz(), 500) * env(t, 0.004, 0.08) } }, alarm: { seconds: 0.9, volume: 0.24, make: (sr) => { const o = osc(sr); return (t) => sat(o(t % 0.3 < 0.15 ? 620 : 830), 1.8) * 0.5 * Math.min(1, (0.9 - t) * 12) } }, warn: { seconds: 0.5, volume: 0.3, make: () => notes([415, 415], 0.16, soft(0.07)) },
  wave: { seconds: 1.9, volume: 0.34, make: (sr) => { const l = lp(sr); return (t) => { let s = 0; for (const f of [130.8, 196, 261.6, 392]) s += ((t * f * 1.002) % 1) - 0.5 + (((t * f * 0.997) % 1) - 0.5); return l(s, 400 + 2200 * Math.min(1, t * 2.4) * Math.exp(-t / 0.8)) * env(t, 0.09, 0.55) * 0.42 } } },
  win: { seconds: 1.8, volume: 0.36, make: () => notes([523, 659, 784, 1047, 1319], 0.11, soft(0.34)) }, lose: { seconds: 1.6, volume: 0.36, make: () => notes([440, 415, 370, 294], 0.19, soft(0.3)) }, roar: { seconds: 1.4, volume: 0.6, make: (sr) => { const b = bp(sr), l = lp(sr); let p = 0; return (t) => { p += (62 + 34 * Math.sin(Math.min(1, t / 0.9) * Math.PI) + nz() * 9) / sr; const s = ((p % 1) - 0.5) * 2; return sat(b(s + nz() * 0.45, 420 + 380 * Math.sin(t * 5), 0.35) + l(s, 260), 1.6) * Math.sin(Math.min(1, t / 1.35) * Math.PI) ** 0.7 * 0.75 } } },
  // Loops
  engine: { seconds: 1, loop: true, volume: 0.2, make: (sr) => { const l = lp(sr); return (t) => { let s = 0; for (const [f, a] of [[55, 1], [110, 0.7], [165, 0.35], [220, 0.3], [27.5, 0.5]] as const) s += (((t * f) % 1) - 0.5) * a; return sat(l(s, 900), 1.6) * 0.8 } } }, skid: { seconds: 1, loop: true, volume: 0.17, make: (sr) => { const b = bp(sr), c = bp(sr); return () => { const n = nz(); return b(n, 1250, 0.12) * 0.4 + c(n, 2100, 0.2) * 0.25 } } },
  wind: { seconds: 3, loop: true, volume: 0.15, make: (sr) => { const b = bp(sr); return (t) => b(nz(), 420 + 180 * Math.sin((t / 3) * TAU), 0.5) * (0.6 + 0.3 * Math.sin((t / 3) * TAU * 2)) } }, rain: { seconds: 2, loop: true, volume: 0.15, make: (sr) => { const h = hp(sr), l = lp(sr); return () => h(l(nz(), 7000), 1200) * 0.7 } }, hum: { seconds: 1, loop: true, volume: 0.13, make: () => (t) => Math.sin(t * TAU * 90) * 0.5 + Math.sin(t * TAU * 180) * 0.25 + Math.sin(t * TAU * 271) * 0.1 }, fire: { seconds: 2, loop: true, volume: 0.2, make: (sr) => { const l = lp(sr); let c = 0; return () => { if (rng.next() < 9 / sr) c = 1; c *= 0.992; return l(nz(), 420) * 1.1 + nz() * c * 0.4 } } },
}
export type SoundName = 'rifle' | 'pistol' | 'shotgun' | 'cannon' | 'laser' | 'impact' | 'hit' | 'headshot' | 'kill' | 'step' | 'jump' | 'land' | 'pickup' | 'coin' | 'heal' | 'powerup' | 'reload' | 'empty' | 'click' | 'buy' | 'deny' | 'explosion' | 'swing' | 'clang' | 'slash' | 'hurt' | 'death' | 'dash' | 'boost' | 'splash' | 'alarm' | 'warn' | 'wave' | 'win' | 'lose' | 'roar'
  | 'bow' | 'magic' | 'freeze' | 'chop' | 'dig' | 'plant' | 'water' | 'reel' | 'bite' | 'moo' | 'cluck' | 'bark' | 'growl' | 'kick' | 'whistle' | 'crowd' | 'goal' | 'net' | 'bounce' | 'putt' | 'hole' | 'card' | 'flip' | 'stone' | 'door' | 'creak' | 'chest' | 'key' | 'heartbeat' | 'whisper' | 'thunder' | 'horn' | 'siren' | 'screech' | 'turbine' | 'rotor' | 'missile' | 'shield' | 'teleport' | 'levelup' | 'combo' | 'tick' | 'gong'
export type LoopName = 'engine' | 'skid' | 'wind' | 'rain' | 'hum' | 'fire' | 'turbine' | 'rotor' | 'water' | 'night' | 'crowd' | 'train' | 'tracks'
type Mood1 = 'tense' | 'heroic' | 'drive' | 'bright' | 'calm' | 'dark'
export type Mood = Mood1 | Mood2

// Chords are scale steps above the root, in semitones.
const MOODS: Record<Mood1, { bpm: number; root: number; chords: number[][]; swing: number; lead: number[]; kick: string; snare: string; hat: string }> = {
  tense: { bpm: 112, root: 50, chords: [[0, 7, 12, 15], [0, 7, 12, 15], [-4, 3, 8, 12], [-2, 5, 10, 14]], swing: 0, lead: [0, 3, 5, 7, 10, 12], kick: 'x...x...x..xx...', snare: '....x.......x..x', hat: 'x.xxx.xxx.xxx.xx' },
  heroic: { bpm: 98, root: 45, chords: [[0, 7, 12, 16], [-4, 3, 8, 12], [3, 10, 15, 19], [-2, 5, 10, 14]], swing: 0, lead: [0, 2, 3, 7, 8, 12], kick: 'x..x..x.x..x..x.', snare: '....x..x....x.xx', hat: 'x...x...x...x...' },
  drive: { bpm: 128, root: 48, chords: [[0, 7, 12, 16], [5, 12, 16, 21], [-3, 4, 9, 12], [-5, 2, 7, 14]], swing: 0, lead: [0, 2, 4, 7, 9, 12, 14], kick: 'x...x...x...x...', snare: '....x.......x...', hat: '..x...x...x...x.' },
  bright: { bpm: 116, root: 53, chords: [[0, 4, 7, 12], [-3, 4, 9, 12], [5, 9, 12, 17], [-5, 2, 7, 11]], swing: 0.12, lead: [0, 2, 4, 7, 9, 12, 16], kick: 'x.....x.x.....x.', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.xx' },
  calm: { bpm: 84, root: 48, chords: [[0, 7, 11, 16], [-4, 3, 7, 12], [-7, 0, 5, 9], [-5, 2, 7, 11]], swing: 0.08, lead: [0, 2, 4, 7, 11, 12], kick: 'x.......x.......', snare: '........x.......', hat: '....x.......x...' },
  dark: { bpm: 92, root: 43, chords: [[0, 7, 12, 13], [0, 6, 12, 15], [-4, 3, 8, 11], [1, 8, 13, 17]], swing: 0, lead: [0, 1, 3, 6, 7, 12], kick: 'x.....x...x.....', snare: '........x.......', hat: 'x..x..x..x..x..x' },
}
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)
/** Rising steps for combos, a scale in which every note fits every other. */
const STEPS = [0, 2, 4, 7, 9]

/** A sound that is not finished yet. */
interface Making { key: string; r: Recipe; rate: number; b: AudioBuffer; g: ReturnType<Recipe['make']>; i: number; top: number }

export interface Loop { volume(v: number): void; pitch(v: number): void; stop(): void }

/** A continuous sound with a place in the world. */
export interface Voice {
  /** volume 1 is the loudness of the recipe, rate 2 an octave up. at: where it is, left out it sits at the ear. cut: the highest pitch that comes through, in Hertz, for walls and distance. */
  set(o: { volume: number; rate: number; at?: THREE.Vector3; cut?: number }): void
  stop(): void
}

/** What arrives of a sound at the ear: how loud, from which side, and the highest pitch that the air lets through. */
export function hearing(at: THREE.Vector3 | null, ear: THREE.Vector3, right: THREE.Vector3, volume: number, cut = 20000) {
  if (!at) return { volume, pan: 0, cut: clamp(cut, 60, 20000) }
  const dx = at.x - ear.x, dy = at.y - ear.y, dz = at.z - ear.z, d = Math.hypot(dx, dy, dz)
  // The same fall as play() near by. Far out it goes on, down to nothing at 400 m.
  return { volume: volume * Math.min(1, 7 / (7 + Math.max(0, d - 3) * 0.75)) * clamp((400 - d) / 200), pan: d > 0.5 ? clamp((dx * right.x + dz * right.z) / d, -1, 1) * 0.75 * clamp(d / 3) : 0, cut: clamp(Math.min(cut, 20000 / (1 + (d / 90) ** 1.4)), 60, 20000) }
}

export class AudioEngine {
  /** Overall loudness, 0 to 1. */
  volume = 0.9
  musicVolume = 0.5
  muted = false
  private ctx: AudioContext | null = null
  /** Lets sounds and music go on through the next suspend(true). Set by menus that open in the middle of a run. */
  keep = false
  /** Seconds the player hears the music late. Rhythm games use it. */
  delay = 0
  private master!: GainNode; private fx!: GainNode; private music_!: GainNode; private wet!: GainNode; private loops_!: GainNode; private room!: GainNode; private written!: GainNode
  private buffers = new Map<string, AudioBuffer>()
  private last = new Map<string, number>()
  private live = 0
  private custom = new Map<string, Recipe>()
  private ear = new THREE.Vector3(); private right = new THREE.Vector3(1, 0, 0)
  private mood: Mood | null = null; private energy = 0.3; private energyNow = 0.3
  private beat = 0; private nextAt = 0; private warm: string[] = []; private live_: Song | null = null; private ducked = false
  private loops = new Set<{ start: () => void }>()

  /** Called by the engine on the first click, tap or key. Safe to call often. */
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended' && !this.paused) void this.ctx.resume().catch(() => {}); return }
    if (typeof AudioContext === 'undefined') return
    const c = (this.ctx = new AudioContext({ latencyHint: 'interactive' }))
    this.wire(c)
    if (c.state === 'suspended') void c.resume().catch(() => {})
    for (const l of this.loops) l.start()
    this.nextAt = c.currentTime + 0.1; this.tune()
  }
  private wire(c: BaseAudioContext) {
    const squash = c.createDynamicsCompressor()
    squash.threshold.value = -14; squash.ratio.value = 5; squash.attack.value = 0.003; squash.release.value = 0.16
    this.master = c.createGain(); this.fx = c.createGain(); this.music_ = c.createGain(); this.wet = c.createGain(); this.loops_ = c.createGain(); this.room = c.createGain(); this.written = c.createGain()
    this.master.gain.value = this.muted ? 0 : this.volume; this.music_.gain.value = this.musicVolume; this.wet.gain.value = 0.22; this.room.gain.value = 0
    // Short room made from fading noise.
    const len = Math.floor(c.sampleRate * 1.3), ir = c.createBuffer(2, len, c.sampleRate)
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch), l = lp(c.sampleRate); for (let i = 0; i < len; i++) d[i] = l(nz(), 3800 - (3000 * i) / len) * (1 - i / len) ** 3.2 * 0.9 }
    const room = c.createConvolver(); room.buffer = ir
    this.fx.connect(this.master); this.wet.connect(room); room.connect(this.master); this.music_.connect(this.master); this.master.connect(squash)
    // The last word: whatever adds up in one moment, no sample gets over full scale. Below 0.8 nothing is changed.
    const half = c.createGain(), edge = c.createWaveShaper(), n = 4097, curve = new Float32Array(n); half.gain.value = 0.5
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 4 - 2, a = Math.abs(x); curve[i] = Math.sign(x) * (a < 0.8 ? a : 0.8 + 0.18 * Math.tanh((a - 0.8) / 0.18)) }
    edge.curve = curve; squash.connect(half); half.connect(edge); edge.connect(c.destination)
    this.loops_.connect(this.fx); this.written.connect(this.music_); this.music_.connect(this.room); this.room.connect(room)
  }

  private buffer(name: string, kind: '' | 'loop:' | 'inst:' = ''): AudioBuffer | null {
    // A sound of the game is the same whether it plays once or in a loop.
    const key = kind !== 'inst:' && this.custom.has(name) ? name : kind + name, hit = this.buffers.get(key)
    if (hit) return hit
    if (this.making?.key === key) { const m = this.making; this.making = null; return this.write(m, Infinity) }
    const m = this.begin(name, kind, key)
    return m && this.write(m, Infinity)
  }
  /** The sound that is being calculated ahead of time, a few milliseconds per frame. */
  private making: Making | null = null
  /** Keys of what comes next: the plain name, 'loop:' or 'inst:' in front. */
  private ahead: string[] = []
  private queue(key: string, first = false) { if (this.buffers.has(key) || this.ahead.includes(key)) return; if (first) this.ahead.unshift(key); else this.ahead.push(key) }
  private begin(name: string, kind: '' | 'loop:' | 'inst:', key: string): Making | null {
    const r = kind === 'inst:' ? INST[name] : this.custom.get(name) ?? (kind === 'loop:' ? LOOPS2[name] : undefined) ?? R[name]
    // Before the first click there is no audio yet. A sound made then is at most converted once when it plays.
    const rate = this.ctx?.sampleRate ?? 48000
    return r ? { key, r, rate, b: new AudioBuffer({ numberOfChannels: 1, length: Math.max(1, Math.floor(r.seconds * rate)), sampleRate: rate }), g: r.make(rate), i: 0, top: 0 } : null
  }
  /**
   * Calculates sounds before they are needed, a little in every frame, so that their first play does not hold up
   * the picture. Call it in setup with the sounds a run will use. What you add with define() is prepared by itself.
   */
  prepare(names: readonly (SoundName | LoopName | (string & {}))[]) {
    for (const n of names) { if (!this.custom.has(n) && !R[n] && !LOOPS2[n]) throw new Error(`Unknown sound "${n}". Built in: ${Object.keys(R).join(', ')}`); this.queue(this.custom.has(n) || R[n] ? n : `loop:${n}`) }
    return this
  }
  private work() {
    if (typeof AudioBuffer === 'undefined') { this.ahead.length = 0; return }
    if (!this.making) { const key = this.ahead.shift(); if (key === undefined) return; if (this.buffers.has(key)) return; const [, kind, n] = /^(loop:|inst:)?(.*)$/.exec(key)!; this.making = this.begin(n!, (kind ?? '') as '' | 'loop:' | 'inst:', key) }
    if (this.making && this.write(this.making, tape.real() + 2.5)) this.making = null
  }
  /** Goes on with a sound until the clock says stop. The buffer once it is finished. */
  private write(m: Making, until: number): AudioBuffer | null {
    const { b, r, g, rate, key } = m, n = b.length, d = b.getChannelData(0)
    let top = m.top
    for (let i = m.i; i < n; i++) {
      const v = g(i / rate, i); d[i] = Number.isFinite(v) ? (r.even ? v : clamp(v, -1, 1)) : 0; top = Math.max(top, Math.abs(d[i]!))
      if ((i & 255) === 255 && tape.real() > until) { m.i = i + 1; m.top = top; return null }
    }
    if (r.even && top > 0) for (let i = 0; i < n; i++) d[i]! *= 0.85 / top
    if (r.loop) { const f = Math.floor(n * 0.08); for (let i = 0; i < f; i++) { const k = i / f; d[i] = d[i]! * k + d[n - f + i]! * (1 - k) } const cut = new AudioBuffer({ numberOfChannels: 1, length: n - f, sampleRate: rate }); cut.getChannelData(0).set(d.subarray(0, n - f)); this.buffers.set(key, cut); return cut }
    if (!r.round) for (let i = 0; i < 200 && i < n; i++) d[n - 1 - i]! *= i / 200
    this.buffers.set(key, b)
    return b
  }

  /** Plays a sound. at places it in the world. pitch 2 is an octave up. */
  play(name: SoundName | (string & {}), o: { at?: THREE.Vector3; volume?: number; pitch?: number; /** Random pitch change, 0 to 1. Default 0.06. */ vary?: number } = {}) {
    const known = this.custom.get(name) ?? R[name]
    if (!known) throw new Error(`Unknown sound "${name}". Built in: ${Object.keys(R).join(', ')}`)
    const c = this.ctx
    if (!c || c.state !== 'running' || this.muted) return
    const now = c.currentTime
    if (now - (this.last.get(name) ?? -1) < 0.028 || this.live > 28) return
    let vol = (known.volume ?? 0.4) * (o.volume ?? 1), pan = 0
    if (o.at) { const dx = o.at.x - this.ear.x, dy = o.at.y - this.ear.y, dz = o.at.z - this.ear.z, d = Math.hypot(dx, dy, dz); vol *= Math.min(1, 7 / (7 + Math.max(0, d - 3) * 0.75)); pan = d > 0.5 ? clamp((dx * this.right.x + dz * this.right.z) / d, -1, 1) * 0.75 : 0; if (d > 90) return }
    if (vol < 0.004) return
    this.last.set(name, now)
    const s = c.createBufferSource(), g = c.createGain(), p = c.createStereoPanner(), v = o.vary ?? 0.06
    s.buffer = this.buffer(name); s.playbackRate.value = (o.pitch ?? 1) * (1 + (Math.random() - 0.5) * 2 * v)
    g.gain.value = vol; p.pan.value = pan
    s.connect(g); g.connect(p); p.connect(this.fx); p.connect(this.wet)
    this.live++; s.onended = () => { this.live--; p.disconnect() }
    s.start()
  }

  /** Adds your own sound. make receives the sample rate and returns a function of time giving -1 to 1. ahead: false when make itself takes long: call prepare([name]) once it is quick. round: true for a loop whose end already fits its beginning: nothing is faded. */
  define(name: string, seconds: number, make: (sampleRate: number) => (t: number) => number, volume = 0.4, ahead = true, round = false) { this.custom.set(name, { seconds, make, volume, round }); this.buffers.delete(name); if (this.making?.key === name) this.making = null; if (ahead) this.queue(name) }

  /** The sound of a growing streak: each step is one note higher, up to 14. */
  combo(step: number, volume = 1) { const n = clamp(Math.floor(step), 0, 14); this.play('combo', { pitch: 2 ** ((STEPS[n % 5]! + 12 * Math.floor(n / 5)) / 12), vary: 0, volume }) }

  /** Quick musical tone, for scores and combos. */
  tone(o: { note?: number; freq?: number; seconds?: number; volume?: number; type?: OscillatorType } = {}) {
    const c = this.ctx
    if (!c || c.state !== 'running' || this.muted) return
    const s = c.createOscillator(), g = c.createGain(), t = c.currentTime, d = o.seconds ?? 0.18
    s.type = o.type ?? 'triangle'; s.frequency.value = o.freq ?? hz(o.note ?? 72)
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.2 * (o.volume ?? 1), t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + d)
    s.connect(g); g.connect(this.fx); g.connect(this.wet); s.start(t); s.stop(t + d + 0.02); s.onended = () => g.disconnect()
  }

  /** Continuous sound such as an engine. Starts by itself once audio is allowed. */
  loop(name: LoopName | (string & {}), volume = 1): Loop {
    const known = this.custom.get(name) ?? LOOPS2[name] ?? R[name]
    if (!known) throw new Error(`Unknown loop "${name}". Built in: engine, skid, wind, rain, hum, fire, ${Object.keys(LOOPS2).join(', ')}`)
    let src: AudioBufferSourceNode | null = null, gain: GainNode | null = null, vol = volume, rate = 1, dead = false
    const entry = { start: () => { const c = this.ctx; if (!c || dead || src) return; src = c.createBufferSource(); gain = c.createGain(); src.buffer = this.buffer(name, 'loop:'); src.loop = true; src.playbackRate.value = rate; gain.gain.value = vol * (known.volume ?? 0.3); src.connect(gain); gain.connect(this.loops_); src.start() } }
    this.loops.add(entry); entry.start()
    if (!src) this.queue(this.custom.has(name) ? name : `loop:${name}`)
    return {
      volume: (v) => { vol = v; if (gain && this.ctx) gain.gain.setTargetAtTime(v * (known.volume ?? 0.3), this.ctx.currentTime, 0.05) }, pitch: (v) => { rate = v; if (src && this.ctx) src.playbackRate.setTargetAtTime(v, this.ctx.currentTime, 0.04) },
      stop: () => { dead = true; this.loops.delete(entry); if (src && gain && this.ctx) { gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05); src.stop(this.ctx.currentTime + 0.3) } },
    }
  }

  /** Like loop(), with a place: it gets quieter and duller with the distance and comes from its side. Doppler is part of the rate you give. */
  voiceAt(name: LoopName | (string & {})): Voice {
    const known = this.custom.get(name) ?? LOOPS2[name] ?? R[name]
    if (!known) throw new Error(`Unknown loop "${name}". Built in: engine, skid, wind, rain, hum, fire, ${Object.keys(LOOPS2).join(', ')}`)
    let on: { src: AudioBufferSourceNode; gain: GainNode; dull: BiquadFilterNode; pan: StereoPannerNode } | null = null, want = { volume: 0, rate: 1, pan: 0, cut: 20000 }, dead = false
    const entry = { start: () => {
      const c = this.ctx; if (!c || dead || on) return
      on = { src: c.createBufferSource(), gain: c.createGain(), dull: c.createBiquadFilter(), pan: c.createStereoPanner() }
      on.src.buffer = this.buffer(name, 'loop:'); on.src.loop = true; on.src.playbackRate.value = want.rate; on.gain.gain.value = want.volume; on.dull.type = 'lowpass'; on.dull.Q.value = 0.4; on.dull.frequency.value = want.cut; on.pan.pan.value = want.pan
      on.src.connect(on.dull); on.dull.connect(on.gain); on.gain.connect(on.pan); on.pan.connect(this.loops_); on.src.start()
    } }
    this.loops.add(entry); entry.start()
    if (!on) this.queue(this.custom.has(name) ? name : `loop:${name}`)
    return {
      set: (o) => {
        want = { rate: Math.max(0.01, o.rate), ...hearing(o.at ?? null, this.ear, this.right, o.volume * (known.volume ?? 0.3), o.cut) }
        const c = this.ctx; if (!on || !c) return
        const t = c.currentTime
        on.gain.gain.setTargetAtTime(want.volume, t, 0.04); on.src.playbackRate.setTargetAtTime(want.rate, t, 0.03); on.pan.pan.setTargetAtTime(want.pan, t, 0.05); on.dull.frequency.setTargetAtTime(want.cut, t, 0.06)
      },
      stop: () => { dead = true; this.loops.delete(entry); const c = this.ctx; if (!on || !c) return; const { src, gain, pan } = on; gain.gain.setTargetAtTime(0, c.currentTime, 0.05); src.stop(c.currentTime + 0.3); src.onended = () => pan.disconnect() },
    }
  }

  /** Starts background music in a mood, or stops it with null. */
  music(mood: Mood | null, intensity?: number) {
    if (mood !== null && !(mood in MOODS) && !(mood in MOODS2)) throw new Error(`Unknown mood "${String(mood)}". Built in: ${[...Object.keys(MOODS), ...Object.keys(MOODS2)].join(', ')}`)
    if (mood !== this.mood) { this.mood = mood; this.beat = 0; for (const n of this.players(mood)) this.queue(`inst:${n}`); if (this.ctx) { this.nextAt = this.ctx.currentTime + 0.15; this.tune() } }
    if (intensity !== undefined) this.energy = clamp(intensity)
    return this
  }
  private players(mood: Mood | null): readonly string[] { return !mood ? [] : (MOODS2[mood as Mood2] as Written | undefined)?.insts ?? ['pad', 'bass', 'pluck', 'kick', 'snare', 'hat'] }
  /** Gets the instruments and the room of the current mood ready. */
  private tune() {
    if (this.live_) return
    const m = this.mood ? MOODS2[this.mood as Mood2] as Written | undefined : undefined
    this.warm = [...this.players(this.mood)]
    if (this.ctx) { this.room.gain.setTargetAtTime(m?.room ?? 0, this.ctx.currentTime, 0.2); this.written.gain.setTargetAtTime(1, this.ctx.currentTime, 0.02) }
  }

  /**
   * Writes a song for a rhythm game. Call it in startRun, take the notes with song.chart('normal'),
   * then song.start(). The background music waits until the song is over or stopped.
   */
  song(o: SongOptions = {}): Song {
    this.stopSong()
    const s = new Song(compose(o), (inst, at, midi, vol, pan, len) => this.emit(inst, at, midi, vol * SONG, pan, len))
    s.offset = this.delay; this.warm = [...s.arrangement.insts, 'block']; this.live_ = s; this.fadeBack = 0
    if (this.ctx) { this.written.gain.setTargetAtTime(1, this.ctx.currentTime + 0.45, 0.02); this.room.gain.setTargetAtTime(0.15, this.ctx.currentTime, 0.1) }
    return s
  }
  /** The song that was started last, or null. */
  get current() { return this.live_ }
  stopSong() { if (!this.live_) return; this.live_.stop(); this.live_ = null; const c = this.ctx; if (c && this.written) { this.written.gain.setTargetAtTime(0, c.currentTime, 0.12); this.nextAt = c.currentTime + 1; this.fadeBack = 0.9 } }
  private fadeBack = 0
  /** 0 is a quiet pad, 0.4 adds bass, 0.6 drums, 0.8 everything. Changes smoothly. */
  intensity(v: number) { this.energy = clamp(v) }

  mute(on: boolean) { this.muted = on; this.applyVolume() }
  applyVolume() { if (this.ctx) { this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.03); this.music_.gain.setTargetAtTime(this.musicVolume, this.ctx.currentTime, 0.05) } }
  private paused = false
  /** Silences everything while the game is paused. */
  suspend(on: boolean) {
    const c = this.ctx
    // A song has to stand still together with its notes.
    if (on && this.keep && !this.live_?.playing) { this.ducked = true; if (c) { this.loops_.gain.setTargetAtTime(0, c.currentTime, 0.08); this.music_.gain.setTargetAtTime(this.musicVolume * 0.45, c.currentTime, 0.15) } return }
    this.paused = on
    if (!c) return
    if (!on && this.ducked) { this.ducked = false; this.loops_.gain.setTargetAtTime(1, c.currentTime, 0.1); this.music_.gain.setTargetAtTime(this.musicVolume, c.currentTime, 0.2) }
    if (on) void c.suspend().catch(() => {}); else void c.resume().then(() => { this.nextAt = Math.max(this.nextAt, c.currentTime + 0.05) }).catch(() => {})
  }

  /** Called by the engine every frame. */
  frame(dt: number, camera: THREE.Camera) {
    this.ear.setFromMatrixPosition(camera.matrixWorld); this.right.setFromMatrixColumn(camera.matrixWorld, 0)
    const c = this.ctx
    this.energyNow += (this.energy - this.energyNow) * (1 - Math.exp(-1.2 * dt))
    const on = c?.state === 'running', song = this.live_
    if (this.making || this.ahead.length) this.work()
    // The instruments are made a little in every frame, so starting the music never makes the picture stutter.
    if (on && this.warm.length) { this.warm = this.warm.filter((n) => INST[n] && !this.buffers.has(`inst:${n}`)); for (const n of this.warm) if (this.making?.key !== `inst:${n}`) this.queue(`inst:${n}`, true); this.nextAt = Math.max(this.nextAt, c!.currentTime + 0.08) }
    if (song) this.lead(song, dt)
    if (!c || !on || !this.mood || song?.playing || this.warm.length) return
    if (this.fadeBack > 0) { this.fadeBack -= dt; if (this.fadeBack > 0) return; this.beat = 0; this.tune(); this.nextAt = c.currentTime + 0.1; return }
    if (this.nextAt < c.currentTime - 0.3) this.nextAt = c.currentTime + 0.05
    this.pump(c.currentTime + 0.18)
  }
  /** The one place where sound decides something in a game: its clock is the clock of the notes. */
  private lead(song: Song, dt: number) {
    const c = this.ctx, sound = tape.ask(() => (c?.state === 'running' ? c.currentTime : -1)), late = tape.ask(() => (c?.outputLatency || c?.baseLatency) ?? 0)
    song.offset = this.delay; song.frame(dt, sound < 0 ? null : sound, late, this.paused)
    if (song.done) this.stopSong()
  }
  private loud = 1
  private score = new Score((inst, at, midi, vol, pan, len) => this.emit(inst, at, midi, vol * this.loud, pan, len))
  /** Writes the music up to a moment of the audio clock. */
  private pump(until: number) {
    const w = MOODS2[this.mood as Mood2] as Written | undefined
    if (w) { const step = 60 / w.bpm / w.beat; this.loud = w.gain * (0.75 + 0.55 * this.energyNow); while (this.nextAt < until) { this.score.set(this.beat, w, this.energyNow, this.nextAt, step); w.play(this.score); this.beat++; this.nextAt += step } return }
    const m = MOODS[this.mood as Mood1], step = 60 / m.bpm / 4
    while (this.nextAt < until) { this.note(m, this.beat, this.nextAt + (this.beat % 2 ? step * m.swing : 0), step); this.beat++; this.nextAt += step }
  }
  private hitNote(name: string, at: number, rate: number, vol: number, pan = 0) {
    const c = this.ctx!, s = c.createBufferSource(), g = c.createGain(), p = c.createStereoPanner()
    s.buffer = this.buffer(name, 'inst:'); s.playbackRate.value = rate; g.gain.value = vol; p.pan.value = pan
    s.connect(g); g.connect(p); p.connect(this.music_); s.start(at); s.onended = () => p.disconnect()
  }
  /** One note of a written mood or a song. len is how long it is held in seconds, 0 lets it ring. */
  private emit(name: string, at: number, midi: number, vol: number, pan: number, len: number) {
    const c = this.ctx!, s = c.createBufferSource(), g = c.createGain(), p = c.createStereoPanner(), b = this.buffer(name, 'inst:')
    if (!b) throw new Error(`Unknown instrument "${name}"`)
    s.buffer = b; s.playbackRate.value = 2 ** ((midi - (INST[name]!.note ?? 60)) / 12); g.gain.value = vol; p.pan.value = clamp(pan, -1, 1)
    if (len > 0) { g.gain.setValueAtTime(vol, at + len * 0.94); g.gain.setTargetAtTime(0, at + len * 0.94, Math.min(0.09, 0.02 + len * 0.06)) }
    s.connect(g); g.connect(p); p.connect(this.written); s.start(at); if (len > 0) s.stop(at + len + 0.55); s.onended = () => p.disconnect()
  }
  private note(m: (typeof MOODS)[Mood1], n: number, at: number, step: number) {
    const e = this.energyNow, i = n % 16, bar = Math.floor(n / 16), chord = m.chords[bar % m.chords.length]!, base = 60
    if (i === 0) chord.forEach((k, j) => this.hitNote('pad', at, 2 ** ((m.root + 12 + k - base) / 12), 0.12 * (1 - e * 0.35), (j - 1.5) * 0.35))
    if (e > 0.32 && (i % 4 === 0 || (e > 0.6 && i % 2 === 0) || (e > 0.6 && i === 11))) this.hitNote('bass', at, 2 ** ((m.root - 12 + chord[i === 6 || i === 14 ? 1 : 0]! - base) / 12), 0.42 * Math.min(1, (e - 0.25) * 3))
    if (e > 0.5) { const k = Math.min(1, (e - 0.45) * 3); if (m.kick[i] === 'x') this.hitNote('kick', at, 1, 0.62 * k); if (m.snare[i] === 'x') this.hitNote('snare', at, 1, (i === 4 || i === 12 ? 0.3 : 0.13) * k); if (m.hat[i] === 'x') this.hitNote('hat', at, 1, (i % 4 === 2 ? 0.11 : 0.06) * k, 0.2) }
    // A small tune, the same every four bars so it feels written.
    const h = Math.imul(i * 7 + (bar % 4) * 31 + m.bpm, 2654435761) >>> 24, busy = 34 + e * 70
    if (i % 2 === 0 && h < busy) { const k = m.lead[h % m.lead.length]!; this.hitNote('pluck', at, 2 ** ((m.root + 24 + k - base) / 12), 0.1 + e * 0.07, h % 2 ? 0.3 : -0.3); if (e > 0.75) this.hitNote('pluck', at + step * 1.5, 2 ** ((m.root + 24 + k - base) / 12), 0.05, h % 2 ? -0.5 : 0.5) }
  }
  /** True once a click or key has allowed sound. */
  get ready() { return this.ctx?.state === 'running' }
}

// Music instruments, tuned to middle C.
const C4 = 261.63
/** Songs are what a rhythm game is about, so they are louder than background music. */
const SONG = 1.25
const INST: Record<string, Recipe> = {
  ...INST2,
  pad: { seconds: 4.2, make: (sr) => { const l = lp(sr); return (t) => { let s = 0; for (const d of [0.996, 1, 1.0045]) s += ((t * C4 * d) % 1) - 0.5; return l(s, 700 + 260 * Math.sin(t * 1.5)) * Math.min(1, t / 0.7) * Math.min(1, (4.2 - t) / 1.6) * 0.6 } } },
  bass: { seconds: 0.55, make: (sr) => { const l = lp(sr); return (t) => sat(l(((t * C4) % 1) - 0.5 + Math.sin(t * TAU * C4 * 0.5) * 0.5, 500 + 1800 * Math.exp(-t / 0.08)), 1.6) * env(t, 0.004, 0.2) * 0.9 } },
  pluck: { seconds: 0.8, make: () => (t) => (Math.sin(t * TAU * C4) + 0.4 * Math.sin(t * TAU * C4 * 2) * Math.exp(-t / 0.08) + 0.2 * Math.sin(t * TAU * C4 * 4) * Math.exp(-t / 0.03)) * env(t, 0.003, 0.2) * 0.7 },
  kick: { seconds: 0.35, make: (sr) => { const o = osc(sr); return (t) => sat(o(46 + 120 * Math.exp(-t / 0.028)) * env(t, 0.001, 0.12), 1.4) } }, snare: { seconds: 0.24, make: (sr) => { const h = hp(sr), o = osc(sr); return (t) => h(nz(), 1400) * env(t, 0.001, 0.06) * 0.8 + o(190) * env(t, 0.001, 0.04) * 0.5 } }, hat: { seconds: 0.09, make: (sr) => { const h = hp(sr); return (t) => h(nz(), 7000) * env(t, 0.0008, 0.02) } },
}
