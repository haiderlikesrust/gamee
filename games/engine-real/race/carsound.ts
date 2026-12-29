import type { Ctx } from '../../engine/types'

// The sounds of the race car, computed by scripts/hero/sound/make.mjs and packed at four bits a sample (IMA).
// After loading, audio.play('car:up') and audio.voiceAt('car:on5000') know them.

const FILE = '/game-assets/real/race/car-sound.bin'
const STEPS = [7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767], MOVE = [-1, -1, -1, -1, 2, 4, 6, 8]

/** rpm: the revs a loop was made at, 0 for everything else. gain: how loud it is meant to be. */
export interface CarSound { name: string; at: number; samples: number; gain: number; loop: boolean; rpm: number }

export function readSounds(b: ArrayBuffer): { rate: number; sounds: CarSound[]; data: (s: CarSound) => Float32Array } {
  const d = new DataView(b); if (d.getUint32(0, false) !== 0x43534e44) throw new Error('These are not the sounds of a car')
  const start = 8 + d.getUint32(4, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 8, start - 8))) as { rate: number; sounds: CarSound[] }
  return { ...head, data: (s) => {
    const q = new Uint8Array(b, start + s.at), o = new Float32Array(s.samples); let p = 0, i = 20
    for (let n = 0; n < s.samples; n++) { const c = n & 1 ? q[n >> 1]! >> 4 : q[n >> 1]! & 15, t = STEPS[i]!; let m = t >> 3; if (c & 4) m += t; if (c & 2) m += t >> 1; if (c & 1) m += t >> 2; p = Math.max(-32768, Math.min(32767, c & 8 ? p - m : p + m)); i = Math.max(0, Math.min(88, i + MOVE[c & 7]!)); o[n] = p / 32768 }
    return o
  } }
}

/** Loads them and tells the audio about them, each as 'car:' and its name. Without the file there is silence, and the race goes on. */
export async function carSounds(ctx: Ctx): Promise<CarSound[]> {
  const r = await fetch(FILE); if (!r.ok) throw new Error('car-sound.bin did not load')
  const { rate, sounds, data } = readSounds(await r.arrayBuffer())
  for (const s of sounds) {
    let d: Float32Array | null = null
    ctx.audio.define(`car:${s.name}`, s.samples / rate, () => {
      const a = (d ??= data(s)), n = a.length, at = s.loop ? (i: number) => a[(i + n) % n]! : (i: number) => a[i] ?? 0
      return (t) => { const x = t * rate, i = Math.floor(x), f = x - i, p = at(i - 1), q = at(i), u = at(i + 1), v = at(i + 2); return q + 0.5 * f * (u - p + f * (2 * p - 5 * q + 4 * u - v + f * (3 * (q - u) + v - p))) }
    }, s.gain, true, s.loop)
  }
  return sounds
}
