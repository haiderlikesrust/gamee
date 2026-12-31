import type { RawBeast } from './coat'

// A young one of this year, made out of the grown body at loading: high on its legs, short in the back, a shallow breast, a short neck and a
// short head with large eyes. Same skin, same places in the atlas, so it needs neither a file nor a coat of its own.

const soft = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const SKULL = new Set(['head', 'jaw', 'earL', 'earR', 'eyeL', 'eyeR', 'lidL', 'lidR'])
/** Line of the head, from the joint at the neck to the nose (y, z), and what stays of it: long, deep, wide. */
const ALONG = [-0.4, 0.9165] as const, LONG = 0.80, DEEP = 0.93, WIDE = 0.97, EYE = 0.94

export function young(r: RawBeast): RawBeast {
  const joint = r.bones.find((b) => b.name === 'head')!.at, eye = r.bones.find((b) => b.name === 'eyeL')!.at, skull = r.bones.map((b) => (SKULL.has(b.name) ? 1 : b.name === 'neck4' ? 0.25 : 0)), v = [0, 0, 0]
  /** In the head: shorter along its line, less deep. Round the eye everything keeps its form, or the lids would not fit the ball. */
  const head = (x: number, y: number, z: number) => { const dy = y - joint[1], dz = z - joint[2], a = dy * ALONG[0] + dz * ALONG[1], u = dy * ALONG[1] - dz * ALONG[0], b = a * (a > 0 ? LONG : 0.95), c = u * DEEP; v[0] = x * WIDE; v[1] = joint[1] + b * ALONG[0] + c * ALONG[1]; v[2] = joint[2] + b * ALONG[1] - c * ALONG[0] }
  head(eye[0], eye[1], eye[2]); const seat = [v[0]!, v[1]!, v[2]!]
  const to = (x: number, y: number, z: number, share: number): readonly [number, number, number] => {
    if (share > 0) {
      const s = Math.sign(x) || 1, d = Math.hypot(Math.abs(x) - eye[0], y - eye[1], z - eye[2]), near = 1 - soft(0.036, 0.075, d); head(x, y, z)
      const hx = v[0]! + ((seat[0]! + (Math.abs(x) - eye[0]) * EYE) * s - v[0]!) * near, hy = v[1]! + (seat[1]! + (y - eye[1]) * EYE - v[1]!) * near, hz = v[2]! + (seat[2]! + (z - eye[2]) * EYE - v[2]!) * near; x += (hx - x) * share; y += (hy - y) * share; z += (hz - z) * share
    }
    // The breast rises, the neck becomes shorter, the back between the legs too.
    const up = 0.05 * soft(0.48, 0.70, y) * (1 - soft(0.72, 1.12, y)), down = 0.075 * soft(1.12, 1.48, y) * soft(0.45, 0.72, z)
    return [x * (1 - 0.07 * soft(0.55, 0.85, y)), y + up - down, z - 0.12 * soft(-0.36, 0.34, z) - 0.02 * soft(0.55, 0.85, z)]
  }
  const move = (p: Float32Array, bone: Uint8Array, weight: Uint8Array) => { const o = new Float32Array(p.length); for (let i = 0; i < p.length / 3; i++) { let w = 0; for (let k = 0; k < 4; k++) w += (skull[bone[i * 4 + k]!]! * weight[i * 4 + k]!) / 255; o.set(to(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!, Math.min(1, w)), i * 3) } return o }
  return { ...r, p: move(r.p, r.bone, r.weight), strips: { ...r.strips, p: move(r.strips.p, r.strips.bone, r.strips.weight) }, bones: r.bones.map((b, i) => ({ ...b, at: to(b.at[0], b.at[1], b.at[2], b.name === 'head' ? 0 : Math.floor(skull[i]!)) })), extra: { ...r.extra, eye: { ...r.extra.eye, ball: r.extra.eye.ball * EYE } } }
}
