import * as THREE from 'three'
import { lerp, shade, TAU, type ColorLike, type Vec3 } from './math'
import type { HumanoidColors, HumanoidOptions } from './character'
import { RigSculpt } from './rig'
import type { BoneRef, Ring } from './sculpt'

// Clothes for people: body parts that take a cut and a colour, things to wear,
// and the registry behind humanoid({ look }). looks.ts holds the outfits.

export interface Frame { H: number; head: number; hipY: number; kneeY: number; ankle: number; spineY: number; chestY: number; neckY: number; headY: number; shY: number; shX: number; hipX: number; up: number; lo: number; T: number }
export type Paints = Required<HumanoidColors>
type Metal = { metal?: number; rough?: number }

/** What a drawing gets: the sculpt, the frame, colours and sizes. r() is a width that follows bulk. */
export class Tailor {
  readonly T: number; readonly H: number; readonly wide: number; readonly h: number; readonly w: number
  constructor(readonly s: RigSculpt, readonly d: Frame, readonly C: Paints, private bulk: number) { this.T = d.T; this.H = d.H; this.wide = d.shX; this.h = d.head; this.w = d.head * 0.44 }
  private belly = 0
  r(v: number) { return v * this.H * (0.45 + this.bulk * 0.55) }
  /** How far the front of the trunk stands out at a height, belly included. */
  front(t: number) { const u = Math.min(1, Math.max(0, t)), b = u < 0.18 ? lerp(0.8, 1.35, u / 0.18) : u < 0.38 ? lerp(1.35, 1.15, (u - 0.18) / 0.2) : lerp(1.15, 0.1, Math.min(1, (u - 0.38) / 0.26)); return 0.079 + 0.012 * Math.sin(u * Math.PI) + this.belly * b }
  /** Heights: 0 at the hips, 1 at the neck. Below 0 is the hip block. */
  y(t: number) { return this.d.hipY + this.T * t }

  /** Shirt from hips to collar plus the neck. belly rounds the front out. */
  torso(color: ColorLike, o: { belly?: number; tuck?: ColorLike } = {}) {
    const { s, d, T, H, wide } = this, r = (v: number) => this.r(v), b = (this.belly = o.belly ?? 0), fwd = b * 0.35
    s.loft([
      { at: [0, d.hipY - T * 0.1, 0], w: r(0.08), d: r(0.068), n: 2.4, bone: 'hips', color: o.tuck ?? color }, { at: [0, d.hipY + T * 0.04, r(fwd * 0.5)], w: r(0.095 + b * 0.5), d: r(0.078 + b * 0.6), n: 2.4, bone: 'hips', color: o.tuck ?? color },
      { at: [0, d.spineY + T * 0.04, r(fwd)], w: r(0.088 + b * 0.8), d: r(0.071 + b), n: 2.3, bone: [['hips', 0.4], ['spine', 0.6]] }, { at: [0, d.chestY - T * 0.04, 0.004 * H + r(fwd)], w: r(0.095 + b * 0.6), d: r(0.073 + b * 0.8), n: 2.3, bone: [['spine', 0.5], ['chest', 0.5]] },
      { at: [0, d.chestY + T * 0.16, 0.008 * H], w: Math.max(r(0.114), wide * 0.86), d: r(0.085 + b * 0.2), n: 2.5, bone: 'chest' }, { at: [0, d.shY, 0], w: wide * 0.98, d: r(0.075), n: 2.3, bone: 'chest' }, { at: [0, d.shY + T * 0.09, -0.004 * H], w: wide * 0.62, d: r(0.057), n: 2.1, bone: 'chest' },
    ], { color, seg: 18 })
    s.loft([{ at: [0, d.shY + T * 0.05, 0], w: r(0.04), bone: 'chest' }, { at: [0, d.neckY + T * 0.02, 0], w: r(0.036), bone: [['chest', 0.4], ['neck', 0.6]] }, { at: [0, d.headY + T * 0.06, 0], w: r(0.033), bone: 'neck' }], { color: this.C.skin, seg: 12 })
    return this
  }
  /** One arm: skin, then a sleeve of `len` (0 none, 0.45 short, 1 long). */
  arm(q: 1 | -1, o: { sleeve?: ColorLike; len?: number; cuff?: ColorLike; wide?: number; glove?: ColorLike; big?: number }) {
    const { s, d, C } = this, r = (v: number) => this.r(v), A = q > 0 ? 'armL' : 'armR', F = q > 0 ? 'foreL' : 'foreR', h = q > 0 ? 'handL' : 'handR', x = q * this.wide, el = d.shY - d.up, wr = el - d.lo, len = o.sleeve === undefined ? 0 : o.len ?? 1
    const long = len >= 1, col = long ? o.sleeve! : C.skin, k = long ? 1.08 : 1, wide = long ? o.wide ?? 0 : 0, g = 1 + wide * 0.35
    s.loft([
      { at: [x - q * r(0.012), d.shY + r(0.03), 0], w: r(0.03), bone: [['chest', 0.3], [A, 0.7]] }, { at: [x, d.shY - r(0.008), 0], w: r(0.05) * k, bone: A }, { at: [x, lerp(d.shY, el, 0.45), r(0.004)], w: r(0.047) * k * g, d: r(0.049) * k * g, bone: A }, { at: [x, lerp(d.shY, el, 0.85), 0], w: r(0.038) * k * g, bone: [[A, 0.75], [F, 0.25]] },
      { at: [x, el - r(0.008), 0], w: r(0.037) * k * g, bone: [[A, 0.35], [F, 0.65]] }, { at: [x, lerp(el, wr, 0.32), 0], w: r(0.042) * k * g, bone: F }, { at: [x, lerp(el, wr, 0.95), 0], w: r(long ? 0.036 + wide * 0.03 : 0.028), bone: F },
    ], { color: col, seg: 12 })
    if (len > 0 && !long) { const y = d.shY - d.up * Math.min(1.5, len * 1.6), low = y < el, b = low ? F : A; s.loft([{ at: [x - q * r(0.006), d.shY + r(0.036), 0], w: r(0.036), bone: [['chest', 0.25], [A, 0.75]] }, { at: [x, d.shY - r(0.004), 0], w: r(0.056), bone: A }, { at: [x, lerp(d.shY, y, 0.6), 0], w: r(0.055), bone: A }, { at: [x, y, 0], w: r(0.055) - (low ? r(0.004) : 0), bone: b }], { color: o.sleeve!, seg: 12 }); s.torus(r(low ? 0.05 : 0.053), r(0.0095), { at: [x, y, 0], color: o.cuff ?? shade(o.sleeve!, -0.12), bone: b, seg: 14 }) }
    if (long && o.cuff !== undefined) s.loft([{ at: [x, wr + r(0.05), 0], w: r(0.039 + (o.wide ?? 0) * 0.026), bone: F }, { at: [x, wr + r(0.006), 0], w: r(0.043 + (o.wide ?? 0) * 0.036), bone: F }], { color: o.cuff, seg: 12 })
    const hc = o.glove ?? C.skin, hs = r(0.047) * (o.big ?? 1.06)
    s.ball([hs * 0.72, hs * 0.95, hs * 0.95], { at: [x, wr - hs * 0.62, hs * 0.08], color: hc, bone: h, seg: 12 })
    for (let i = 0; i < 4; i++) s.capsule(hs * 0.25, hs * 1.0, { at: [x - q * hs * 0.12, wr - hs * 1.28, (i - 1.5) * hs * 0.42 + hs * 0.05], rot: [0, 0, q * 0.6], color: shade(hc, 0.03), bone: h, seg: 8 })
    s.capsule(hs * 0.27, hs * 1.05, { at: [x - q * hs * 0.34, wr - hs * 0.62, hs * 0.86], rot: [0.7, 0, q * 0.35], color: shade(hc, 0.03), bone: h, seg: 8 })
    return this
  }
  arms(o: Parameters<Tailor['arm']>[1]) { this.arm(1, o); return this.arm(-1, o) }
  /** Trousers, or shorts over bare legs. baggy 0 to 1. sock covers the shin. */
  legs(color: ColorLike, o: { short?: number; baggy?: number; sock?: ColorLike; thin?: number } = {}) {
    const { s, d, C } = this, r = (v: number) => this.r(v) * (o.thin ?? 1), g = 1 + (o.baggy ?? 0) * 0.3
    s.mirror((q) => {
      const L = q > 0 ? 'legL' : 'legR', S = q > 0 ? 'shinL' : 'shinR', x = q * d.hipX, col = o.short ? C.skin : color, k = o.short ? 1 : g
      const shin = o.short ? o.sock ?? C.skin : color
      s.loft([
        { at: [x * 0.96, d.hipY + r(0.01), 0], w: r(0.054), d: r(0.063), bone: [['hips', 0.5], [L, 0.5]] }, { at: [x, lerp(d.hipY, d.kneeY, 0.25), 0], w: r(0.063) * k, d: r(0.067) * k, bone: L }, { at: [x, lerp(d.hipY, d.kneeY, 0.82), r(0.003)], w: r(0.047) * k, bone: [[L, 0.8], [S, 0.2]] },
        { at: [x, d.kneeY - r(0.008), r(0.004)], w: r(0.044) * k, bone: [[L, 0.4], [S, 0.6]], color: shin }, { at: [x, lerp(d.kneeY, d.ankle, 0.34), -r(0.006)], w: r(0.048) * k, bone: S, color: shin }, { at: [x, lerp(d.kneeY, d.ankle, 0.95), 0], w: r(0.033) * (1 + (k - 1) * 1.6), bone: S, color: shin },
      ], { color: col, seg: 12 })
      if (o.short) { const y = lerp(d.hipY, d.kneeY, o.short); s.loft([{ at: [x * 0.9, d.hipY + r(0.02), 0], w: r(0.056), d: r(0.066), bone: [['hips', 0.6], [L, 0.4]] }, { at: [x, lerp(d.hipY, y, 0.4), 0], w: r(0.07), d: r(0.074), bone: L }, { at: [x, y, 0], w: r(0.072), d: r(0.076), bone: L }], { color, seg: 12 }); s.torus(r(0.07), r(0.008), { at: [x, y, 0], color: shade(color, -0.12), bone: L, seg: 14 }) }
      if (o.sock) s.torus(r(0.045), r(0.009), { at: [x, d.kneeY - r(0.03), 0], color: shade(o.sock, 0.12), bone: S, seg: 12 })
    })
    return this
  }
  /** Boots or shoes. high is how far the shaft climbs toward the knee. */
  boots(color: ColorLike, o: { high?: number; big?: number; sole?: ColorLike; toe?: ColorLike; fold?: ColorLike; point?: number } = {}) {
    const { s, d, H } = this, r = (v: number) => this.r(v), L2 = H * 0.052, bw = r(0.049) * (o.big ?? 1), sole = o.sole ?? shade(color, -0.35), long = 1 + (o.point ?? 0) * 0.28
    s.mirror((q) => {
      const S = q > 0 ? 'shinL' : 'shinR', F = q > 0 ? 'footL' : 'footR', x = q * d.hipX, top = lerp(d.ankle + H * 0.03, d.kneeY, o.high ?? 0)
      const shaft: Ring[] = [{ at: [x, d.ankle, 0], w: bw, bone: F }, { at: [x, d.ankle + H * 0.03, 0], w: bw * 0.94, bone: [[S, 0.5], [F, 0.5]] }]
      if (o.high) shaft.push({ at: [x, lerp(d.ankle + H * 0.03, top, 0.6), -r(0.003)], w: bw * 1.08, bone: S }, { at: [x, top, 0], w: bw * 1.18, bone: S })
      s.loft(shaft, { color, seg: 12 })
      if (o.fold) s.loft([{ at: [x, top - r(0.045), 0], w: bw * 1.3, bone: S }, { at: [x, top + r(0.004), 0], w: bw * 1.36, bone: S }], { color: o.fold, seg: 12 })
      s.loft([{ at: [x, d.ankle * 0.62, -L2 * 0.95], w: bw * 0.8, d: d.ankle * 0.5, n: 2.6 }, { at: [x, d.ankle * 0.72, -L2 * 0.2], w: bw * 1.02, d: d.ankle * 0.66, n: 2.6 }, { at: [x + q * bw * 0.05, d.ankle * 0.6, L2 * 0.9], w: bw * 1.12, d: d.ankle * 0.54, n: 2.6, color: o.toe ?? color }, { at: [x + q * bw * 0.06, d.ankle * 0.5, L2 * 1.75 * long], w: bw * (o.point ? 0.7 : 0.98), d: d.ankle * 0.42, n: 2.4, color: o.toe ?? color }], { color, bone: F, seg: 14 })
      s.loft([{ at: [x, d.ankle * 0.13, -L2 * 1.12], w: bw * 0.82, d: d.ankle * 0.13, n: 3 }, { at: [x, d.ankle * 0.13, 0], w: bw * 1.05, d: d.ankle * 0.13, n: 3 }, { at: [x + q * bw * 0.05, d.ankle * 0.13, L2 * 1.1], w: bw * 1.16, d: d.ankle * 0.13, n: 3 }, { at: [x + q * bw * 0.06, d.ankle * 0.14, L2 * 1.95 * long], w: bw * (o.point ? 0.66 : 0.9), d: d.ankle * 0.12, n: 3 }], { color: sole, bone: F, seg: 12, shade: 0 })
    })
    return this
  }
  /** Skirt, tunic hem or robe from the waist down. len 1 reaches the ankles. open leaves the front free, for coats. */
  skirt(color: ColorLike, len: number, o: { flare?: number; from?: number; hem?: ColorLike; open?: boolean } = {}) {
    const { s, d } = this, r = (v: number) => this.r(v), a = d.hipY + this.T * (o.from ?? 0.12), y = (t: number) => lerp(d.hipY, d.ankle * 1.2, len * t), f = o.flare ?? 0.03, side = Math.max(r(0.118), d.hipX + r(0.076)), z = o.open ? -r(0.042) : 0, thin = o.open ? r(0.036) : 0
    const mid: BoneRef = [['hips', 0.5], ['legL', 0.25], ['legR', 0.25]], low: BoneRef = len > 0.6 ? [['legL', 0.25], ['legR', 0.25], ['shinL', 0.25], ['shinR', 0.25]] : [['hips', 0.2], ['legL', 0.4], ['legR', 0.4]]
    const rows: Ring[] = [{ at: [0, a, z], w: r(0.1), d: r(0.084) - thin * 0.6, n: 2.4, bone: 'hips' }, { at: [0, y(0.12), z], w: side, d: r(0.1) - thin, n: 2.6, bone: 'hips' }, { at: [0, y(0.55), z], w: side + r(f * 0.6), d: r(0.112 + f * 0.7) - thin, n: 2.5, bone: mid }, { at: [0, y(1), z], w: side + r(0.008 + f), d: r(0.126 + f) - thin, n: 2.4, bone: low }]
    s.loft(rows, { color, seg: 18 })
    if (o.hem !== undefined) s.loft([{ at: [0, y(0.9), z], w: side + r(0.012 + f * 0.95), d: r(0.13 + f * 0.95) - thin, n: 2.4, bone: low }, { at: [0, y(1.01), z], w: side + r(0.015 + f), d: r(0.133 + f) - thin, n: 2.4, bone: low }], { color: o.hem, seg: 18 })
    return this
  }
  belt(color: ColorLike, o: { buckle?: ColorLike; at?: number; big?: number } = {}) {
    const { s } = this, r = (v: number) => this.r(v), y = this.y(o.at ?? 0.13), k = o.big ?? 1, b = this.belly, w = r(0.106 + b * 0.7), d = r(0.09 + b), z = r(b * 0.3)
    s.loft([{ at: [0, y - r(0.016) * k, z], w, d, n: 2.4 }, { at: [0, y + r(0.016) * k, z], w, d, n: 2.4 }], { color, bone: 'hips', seg: 18 })
    if (o.buckle !== undefined) s.box([r(0.042) * k, r(0.036) * k, r(0.014)], { at: [0, y, z + d + r(0.002)], color: o.buckle, metal: 0.6, rough: 0.35, bone: 'hips', round: r(0.006) })
    return this
  }
  /** Flat panel on the chest or belly, from height a to b (see y()). */
  panel(color: ColorLike, a: number, b: number, w0: number, w1: number, o: { z?: number; thick?: number; x?: number } & Metal = {}) {
    const { s } = this, r = (v: number) => this.r(v), t = o.thick ?? 0.01, z = (k: number) => r(this.front(k) + (o.z ?? 0)), x = r(o.x ?? 0), m = (a + b) / 2
    s.loft([{ at: [x, this.y(a), z(a)], w: r(w0), d: r(t), n: 3.2, bone: this.at(a) }, { at: [x, this.y(m), z(m)], w: r((w0 + w1) / 2), d: r(t), n: 3.2, bone: this.at(m) }, { at: [x, this.y(b), z(b)], w: r(w1), d: r(t), n: 3.2, bone: this.at(b) }], { color, seg: 12, ...(o.metal !== undefined ? { metal: o.metal } : {}), ...(o.rough !== undefined ? { rough: o.rough } : {}) })
    return this
  }
  /** The joint that moves the trunk at a height. */
  at(t: number): BoneRef { return t < 0.1 ? 'hips' : t < 0.28 ? 'spine' : t < 0.42 ? [['spine', 0.4], ['chest', 0.6]] : 'chest' }
  buttons(color: ColorLike, a: number, b: number, n: number, x = 0, z = 0.012) { for (let i = 0; i < n; i++) { const t = lerp(a, b, n === 1 ? 0 : i / (n - 1)), k = this.r(this.front(t) + z); this.s.ball([this.r(0.009), this.r(0.009), this.r(0.005)], { at: [this.r(x), this.y(t), k], color, bone: this.at(t), seg: 8 }) } return this }
  /** Straps over both shoulders, front to back. */
  straps(color: ColorLike, o: { x?: number; w?: number; low?: number } = {}) {
    const { s, wide } = this, r = (v: number) => this.r(v), x = wide * (o.x ?? 0.5), w = r(o.w ?? 0.016), lo = o.low ?? 0.42
    s.mirror((q) => s.loft([{ at: [q * x * 0.9, this.y(lo), r(0.09)], w, d: r(0.007), n: 3 }, { at: [q * x, this.y(0.72), r(0.084)], w, d: r(0.007), n: 3 }, { at: [q * x, this.y(0.9), r(0.034)], w, d: r(0.008), n: 3 }, { at: [q * x, this.y(0.9), -r(0.034)], w, d: r(0.008), n: 3 }, { at: [q * x * 0.9, this.y(0.7), -r(0.082)], w, d: r(0.007), n: 3 }, { at: [q * x * 0.7, this.y(0.3), -r(0.08)], w, d: r(0.007), n: 3 }], { color, bone: 'chest', seg: 8 }))
    return this
  }
  collar(color: ColorLike, o: { big?: number; open?: boolean } = {}) {
    const { s, d, T } = this, r = (v: number) => this.r(v), k = o.big ?? 1
    s.torus(r(0.05), r(0.013) * k, { at: [0, d.shY + T * 0.125, r(0.002)], rot: [0.12, 0, 0], color, bone: 'chest', seg: 16 })
    s.mirror((q) => s.loft([{ at: [q * r(0.052), d.shY + T * 0.135, r(0.03)], w: r(0.02), d: r(0.008), n: 3 }, { at: [q * r(o.open ? 0.04 : 0.024), d.shY + T * 0.06, r(0.07)], w: r(0.022) * k, d: r(0.007), n: 3 }, { at: [q * r(o.open ? 0.04 : 0.02), d.shY - T * 0.01 * k, r(0.084)], w: r(0.005), d: r(0.005), n: 3 }], { color, bone: 'chest', seg: 8 }))
    return this
  }
  /** Runs fn in head space: origin in the middle of the head, h its height, w its half width. */
  onHead(fn: (s: RigSculpt, h: number, w: number) => void) { this.s.group({ at: [0, this.d.headY + this.h * 0.5, this.h * 0.02] }, () => { this.s.paint({ bone: 'head' }); fn(this.s, this.h, this.w) }); return this }
}

// ---- Things to wear -----------------------------------------------------------

type HeadPiece = (s: RigSculpt, h: number, w: number, c: ColorLike, C: Paints) => void
type BodyPiece = (k: Tailor, c: ColorLike, C: Paints) => void
const dome = (s: RigSculpt, h: number, w: number, c: ColorLike, o: { y?: number; grow?: number; tall?: number; look?: object } = {}) => { const y = o.y ?? 0.13, g = o.grow ?? 1.12, t = o.tall ?? 1; s.loft([{ at: [0, h * y, 0], w: w * g }, { at: [0, h * (y + 0.14 * t), 0], w: w * (g + 0.04) }, { at: [0, h * (y + 0.29 * t), -w * 0.03], w: w * (g - 0.05) }, { at: [0, h * (y + 0.4 * t), -w * 0.05], w: w * (g - 0.34) }, { at: [0, h * (y + 0.46 * t), -w * 0.06], w: w * (g - 0.76) }], { color: c, seg: 18, ...o.look }) }
const brim = (s: RigSculpt, h: number, w: number, c: ColorLike, y: number, out: number, o: { curl?: number; thick?: number; look?: object } = {}) => { const t = h * (o.thick ?? 0.03), u = h * (o.curl ?? 0.03); s.lathe([[w * 0.9, h * y - t / 2], [w * out * 0.8, h * y - t / 2], [w * out, h * y + u - t * 0.2], [w * out, h * y + u + t * 0.3], [w * out * 0.8, h * y + t / 2], [w * 0.9, h * y + t / 2]], { color: c, seg: 24, ...o.look }) }
const peak = (s: RigSculpt, h: number, w: number, c: ColorLike, y = 0.15, long = 1) => s.loft([{ at: [0, h * y, w * 0.8], w: w * 0.88, d: h * 0.035, n: 2.4 }, { at: [0, h * (y - 0.01), w * (0.8 + 0.5 * long)], w: w * 0.8, d: h * 0.03, n: 2.4 }, { at: [0, h * (y - 0.06), w * (0.8 + 0.85 * long)], w: w * 0.5, d: h * 0.02, n: 2.2 }], { color: c, seg: 14 })
/** Brim that folds up between `lobes` corners: three for a sea captain, two for a rider. */
function foldedBrim(s: RigSculpt, h: number, w: number, c: ColorLike, lobes: number, o: { out: number; swing: number; up: number; dip: number; turn?: number; edge?: ColorLike }) {
  const n = 36, pos: number[] = [], idx: number[] = [], rim: Vec3[] = []
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + (o.turn ?? 0), k = Math.cos((i / n) * TAU * lobes), R = o.out + o.swing * k, Y = 0.17 + (o.up - o.dip) / 2 - ((o.up + o.dip) / 2) * k, x = Math.sin(a) * w, z = Math.cos(a) * w
    for (const [r, y] of [[0.96, 0.14], [lerp(1, R, 0.55), 0.14 + (Y - 0.17) * 0.18], [R, Y], [R - 0.05, Y + 0.035], [lerp(1, R, 0.5), 0.2 + (Y - 0.17) * 0.18], [0.96, 0.21]] as const) pos.push(x * r, h * y, z * r)
    if (i % 2 === 0) rim.push([x * R, h * (Y + 0.02), z * R])
    for (let j = 0; j < 5; j++) { const p = i * 6 + j, q = ((i + 1) % n) * 6 + j; idx.push(p, q, q + 1, p, q + 1, p + 1) }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); s.geometry(g, { color: c }); g.dispose()
  if (o.edge !== undefined) s.tube([...rim, rim[0]!], w * 0.055, { color: o.edge, seg: 6, steps: 48 })
}
const shine = { metal: 0.65, rough: 0.35 }

const HEADWEAR: Record<string, { color: (C: Paints) => ColorLike; draw: HeadPiece }> = {
  cap: { color: (C) => C.trim, draw: (s, h, w, c) => { dome(s, h, w, c); peak(s, h, w, shade(c, -0.12)); s.ball([w * 0.12, h * 0.035, w * 0.12], { at: [0, h * 0.57, -w * 0.06], color: shade(c, 0.1), seg: 8 }) } },
  strawhat: { color: () => '#e6c15a', draw: (s, h, w, c, C) => { brim(s, h, w, c, 0.2, 2.1, { curl: 0.05, thick: 0.04 }); dome(s, h, w, c, { y: 0.18, grow: 1.08, tall: 1.05 }); s.loft([{ at: [0, h * 0.21, 0], w: w * 1.13 }, { at: [0, h * 0.3, 0], w: w * 1.13 }], { color: C.trim, seg: 18 }); for (const k of [1.35, 1.7]) s.torus(w * k, h * 0.012, { at: [0, h * (0.225 + (k - 1.35) * 0.05), 0], color: shade(c, -0.18), seg: 24 }) } },
  tophat: { color: () => '#2c2a36', draw: (s, h, w, c, C) => { brim(s, h, w, c, 0.24, 1.6, { curl: 0.04 }); s.loft([{ at: [0, h * 0.2, 0], w: w * 1.08 }, { at: [0, h * 0.5, -w * 0.02], w: w * 0.98 }, { at: [0, h * 0.86, -w * 0.04], w: w * 1.08 }], { color: c, seg: 18 }); s.loft([{ at: [0, h * 0.26, 0], w: w * 1.1 }, { at: [0, h * 0.36, 0], w: w * 1.07 }], { color: C.trim, seg: 18 }) } },
  piratehat: { color: () => '#4a3140', draw: (s, h, w, c, C) => { dome(s, h, w, c, { y: 0.14, grow: 1.1, tall: 1.1 }); foldedBrim(s, h, w, c, 3, { out: 1.5, swing: 0.28, up: 0.42, dip: 0.0, edge: C.trim }); s.ball([w * 0.2, h * 0.09, w * 0.08], { at: [0, h * 0.38, w * 1.3], color: '#f3ecdc', seg: 10 }); s.box([w * 0.2, h * 0.06, w * 0.09], { at: [0, h * 0.29, w * 1.3], color: '#f3ecdc', round: h * 0.015 }); s.mirror((q) => s.ball([w * 0.055, h * 0.028, w * 0.05], { at: [q * w * 0.08, h * 0.385, w * 1.365], color: '#2b2530', seg: 8 })) } },
  cowboyhat: { color: () => '#8a5c38', draw: (s, h, w, c, C) => { s.loft([{ at: [0, h * 0.14, 0], w: w * 1.1 }, { at: [0, h * 0.42, -w * 0.02], w: w * 1.0, d: w * 1.08 }, { at: [0, h * 0.62, -w * 0.02], w: w * 0.8, d: w * 1.0 }, { at: [0, h * 0.66, -w * 0.02], w: w * 0.4, d: w * 0.7 }], { color: c, seg: 18 }); foldedBrim(s, h, w, c, 2, { out: 1.72, swing: 0.2, up: 0.2, dip: 0.05 }); s.loft([{ at: [0, h * 0.2, 0], w: w * 1.12, d: w * 1.13 }, { at: [0, h * 0.28, 0], w: w * 1.1, d: w * 1.12 }], { color: C.dark, seg: 18 }) } },
  wizardhat: { color: (C) => C.main, draw: (s, h, w, c, C) => {
    brim(s, h, w, c, 0.2, 2.0, { curl: -0.03, thick: 0.045 })
    s.loft([{ at: [0, h * 0.18, 0], w: w * 1.12 }, { at: [0, h * 0.42, -w * 0.05], w: w * 0.88 }, { at: [0, h * 0.75, -w * 0.18], w: w * 0.6 }, { at: [0, h * 1.05, -w * 0.45], w: w * 0.36 }, { at: [w * 0.08, h * 1.25, -w * 0.9], w: w * 0.2 }, { at: [w * 0.16, h * 1.28, -w * 1.3], w: w * 0.05 }], { color: c, seg: 16 })
    s.loft([{ at: [0, h * 0.23, 0], w: w * 1.13 }, { at: [0, h * 0.33, -w * 0.02], w: w * 1.03 }], { color: C.trim, seg: 18 }); s.box([w * 0.42, h * 0.13, w * 0.1], { at: [0, h * 0.28, w * 1.08], color: C.glow, ...shine, round: h * 0.02 })
    for (const [x, y, z, k] of [[0.45, 0.55, 0.66, 1], [-0.4, 0.72, 0.42, 0.8]] as const) s.group({ at: [w * x, h * y, w * z], rot: [-0.5, x, 0], scale: k }, () => { for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU + Math.PI / 2; s.spike([0, 0, 0], [Math.cos(a) * w * 0.2, Math.sin(a) * w * 0.2, 0], w * 0.07, { color: C.glow, glow: 1.2, seg: 5 }) } })
  } },
  chefhat: { color: () => '#fbf8f0', draw: (s, h, w, c) => { s.loft([{ at: [0, h * 0.18, 0], w: w * 1.08 }, { at: [0, h * 0.46, 0], w: w * 1.12 }], { color: shade(c, -0.05), seg: 18 }); s.puff([w * 3.0, h * 0.62, w * 2.8], { at: [0, h * 0.72, -w * 0.05], seed: 5, color: c, detail: 2, lumps: 9, shade: 0.12 }) } },
  beret: { color: (C) => C.trim, draw: (s, h, w, c) => { s.torus(w * 0.98, h * 0.04, { at: [0, h * 0.24, 0], color: shade(c, -0.2), seg: 18 }); s.ball([w * 1.34, h * 0.17, w * 1.3], { at: [w * 0.2, h * 0.38, -w * 0.05], rot: [0, 0, -0.22], color: c, seg: 18 }); s.capsule(w * 0.05, h * 0.12, { at: [w * 0.22, h * 0.57, -w * 0.05], color: c, seg: 8 }) } },
  beanie: { color: (C) => C.trim, draw: (s, h, w, c) => { dome(s, h, w, c, { y: 0.16, tall: 1.1 }); s.torus(w * 1.12, h * 0.055, { at: [0, h * 0.17, 0], scale: [1, 1.5, 1], color: shade(c, -0.14), seg: 20 }); s.puff(w * 0.62, { at: [0, h * 0.68, -w * 0.06], seed: 2, color: '#f6efe0', detail: 2 }) } },
  helmet: { color: (C) => C.main, draw: (s, h, w, c, C) => s.group({ at: [0, h * 0.05, 0] }, () => { s.loft([{ at: [0, h * 0.08, -w * 0.08], w: w * 1.24, d: w * 1.28 }, { at: [0, h * 0.12, -w * 0.06], w: w * 1.24, d: w * 1.3 }, { at: [0, h * 0.34, -w * 0.05], w: w * 1.12, d: w * 1.18 }, { at: [0, h * 0.52, -w * 0.05], w: w * 0.74, d: w * 0.8 }, { at: [0, h * 0.58, -w * 0.05], w: w * 0.34, d: w * 0.38 }], { color: c, seg: 20 }); s.torus(w * 1.25, h * 0.022, { at: [0, h * 0.09, -w * 0.07], scale: [1, 1, 1.03], color: shade(c, -0.2), seg: 22 }); s.mirror((q) => { s.box([w * 0.1, h * 0.16, w * 0.3], { at: [q * w * 1.2, h * 0.14, -w * 0.05], color: C.dark, round: w * 0.04 }); s.capsule(w * 0.045, h * 0.62, { at: [q * w * 0.96, -h * 0.2, w * 0.22], rot: [0.1, 0, q * 0.12], color: C.dark, seg: 8 }) }) }) },
  hardhat: { color: () => '#f2b632', draw: (s, h, w, c, C) => { dome(s, h, w, c, { y: 0.16, grow: 1.16, tall: 1.05, look: { rough: 0.35 } }); brim(s, h, w, c, 0.18, 1.36, { curl: 0, look: { rough: 0.35 } }); peak(s, h, w, c, 0.18, 0.7); s.loft([{ at: [0, h * 0.42, w * 0.85], w: w * 0.14, d: h * 0.03 }, { at: [0, h * 0.62, 0], w: w * 0.16, d: h * 0.035 }, { at: [0, h * 0.42, -w * 0.95], w: w * 0.14, d: h * 0.03 }], { color: shade(c, 0.1), seg: 8 }); s.cylinder(w * 0.26, w * 0.3, w * 0.26, { at: [0, h * 0.36, w * 1.08], rot: [Math.PI / 2, 0, 0], color: C.dark, seg: 12 }); s.cylinder(w * 0.22, w * 0.22, w * 0.05, { at: [0, h * 0.36, w * 1.22], rot: [Math.PI / 2, 0, 0], color: '#fff3c4', glow: 3.5, seg: 12 }) } },
  crown: { color: () => '#f2c037', draw: (s, h, w, c, C) => { s.lathe([[w * 0.96, h * 0.26], [w * 1.08, h * 0.26], [w * 1.12, h * 0.46], [w * 1.0, h * 0.46], [w * 0.96, h * 0.26]], { color: c, ...shine, seg: 24 }); for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU, x = Math.sin(a) * w * 1.07, z = Math.cos(a) * w * 1.07; s.spike([x, h * 0.44, z], [x * 1.08, h * 0.68, z * 1.08], w * 0.17, { color: c, ...shine, seg: 6 }); s.ball(w * 0.075, { at: [x * 1.08, h * 0.69, z * 1.08], color: c, ...shine, seg: 8 }); s.ball([w * 0.09, h * 0.04, w * 0.06], { at: [x * 1.04, h * 0.35, z * 1.04], rot: [0, a, 0], color: i % 2 ? C.trim : C.glow, glow: 0.8, rough: 0.2, seg: 8 }) } } },
  headband: { color: (C) => C.trim, draw: (s, h, w, c) => { s.loft([{ at: [0, h * 0.18, -w * 0.02], w: w * 1.08, d: w * 1.1 }, { at: [0, h * 0.29, -w * 0.02], w: w * 1.07, d: w * 1.09 }], { color: c, seg: 20 }); s.ball([w * 0.15, h * 0.06, w * 0.12], { at: [0, h * 0.23, -w * 1.12], color: c, seg: 8 }); s.mirror((q) => s.loft([{ at: [q * w * 0.06, h * 0.22, -w * 1.14], w: w * 0.12, d: w * 0.035, n: 3 }, { at: [q * w * 0.28, h * 0.02, -w * 1.34], w: w * 0.13, d: w * 0.03, n: 3 }, { at: [q * w * 0.36, -h * 0.24, -w * 1.36], w: w * 0.1, d: w * 0.03, n: 3 }], { color: shade(c, -0.08), seg: 8 })) } },
  bandana: { color: (C) => C.trim, draw: (s, h, w, c) => { dome(s, h, w, c, { y: 0.16, grow: 1.07, tall: 0.98 }); s.ball([w * 0.16, h * 0.07, w * 0.14], { at: [w * 0.2, h * 0.16, -w * 1.08], color: c, seg: 8 }); s.mirror((q) => s.loft([{ at: [w * 0.2, h * 0.15, -w * 1.1], w: w * 0.1, d: w * 0.03, n: 3 }, { at: [w * (0.2 + q * 0.22), -h * 0.08, -w * 1.3], w: w * 0.14, d: w * 0.03, n: 3 }, { at: [w * (0.2 + q * 0.3), -h * 0.24, -w * 1.32], w: w * 0.04, d: w * 0.02, n: 3 }], { color: shade(c, -0.08), seg: 8 })); for (let i = 0; i < 7; i++) { const a = (i / 7) * TAU; s.ball(w * 0.07, { at: [Math.sin(a) * w * 1.06, h * 0.27, Math.cos(a) * w * 1.06], color: '#f8f0de', seg: 8 }) } } },
  horns: { color: () => '#e6dac2', draw: (s, h, w, c) => { s.mirror((q) => s.tube([[q * w * 0.62, h * 0.36, w * 0.2], [q * w * 0.95, h * 0.6, w * 0.24], [q * w * 0.98, h * 0.88, w * 0.02]], (t) => w * lerp(0.22, 0.03, t), { color: c, seg: 9 })) } },
  halo: { color: (C) => C.glow, draw: (s, h, w, c) => { s.torus(w * 0.72, h * 0.03, { at: [0, h * 0.78, -w * 0.05], rot: [0.14, 0, 0], color: c, glow: 3.2, seg: 24 }) } },
  catears: { color: (C) => C.hair, draw: (s, h, w, c) => { s.mirror((q) => { s.spike([q * w * 0.58, h * 0.36, 0], [q * w * 0.78, h * 0.78, w * 0.04], w * 0.36, { color: c, seg: 8 }); s.spike([q * w * 0.59, h * 0.38, w * 0.12], [q * w * 0.76, h * 0.7, w * 0.14], w * 0.22, { color: '#e79a96', seg: 7 }) }) } },
  bunnyears: { color: () => '#f6efe4', draw: (s, h, w, c) => { s.mirror((q) => { s.loft([{ at: [q * w * 0.4, h * 0.38, -w * 0.05], w: w * 0.18, d: w * 0.12 }, { at: [q * w * 0.5, h * 0.75, -w * 0.08], w: w * 0.26, d: w * 0.12 }, { at: [q * w * 0.62, h * 1.1, -w * 0.18], w: w * 0.2, d: w * 0.09 }, { at: [q * w * 0.68, h * 1.25, -w * 0.24], w: w * 0.06, d: w * 0.05 }], { color: c, seg: 10 }); s.loft([{ at: [q * w * 0.45, h * 0.55, w * 0.02], w: w * 0.1, d: w * 0.05 }, { at: [q * w * 0.51, h * 0.76, w * 0.03], w: w * 0.16, d: w * 0.05 }, { at: [q * w * 0.62, h * 1.08, -w * 0.09], w: w * 0.09, d: w * 0.04 }], { color: '#eba8a2', seg: 8 }) }) } },
  glasses: { color: () => '#2f2a30', draw: (s, h, w, c) => { s.mirror((q) => { s.torus(w * 0.3, w * 0.05, { at: [q * w * 0.4, -h * 0.03, w * 1.06], rot: [Math.PI / 2, 0, q * -0.32], color: c, seg: 16 }); s.box([w * 0.06, h * 0.03, w * 1.0], { at: [q * w * 0.92, -h * 0.02, w * 0.5], rot: [0, q * 0.22, 0], color: c, round: h * 0.01 }) }); s.box([w * 0.22, h * 0.03, w * 0.06], { at: [0, -h * 0.02, w * 1.12], color: c, round: h * 0.01 }) } },
  sunglasses: { color: () => '#1d1c26', draw: (s, h, w, c, C) => { s.mirror((q) => { s.box([w * 0.66, h * 0.21, w * 0.12], { at: [q * w * 0.42, -h * 0.04, w * 1.03], rot: [0, q * 0.34, 0], color: c, rough: 0.12, round: h * 0.055 }); s.box([w * 0.06, h * 0.035, w * 0.9], { at: [q * w * 0.95, -h * 0.0, w * 0.4], rot: [0, q * 0.16, 0], color: C.trim, round: h * 0.01 }) }); s.box([w * 0.3, h * 0.04, w * 0.06], { at: [0, h * 0.02, w * 1.12], color: C.trim, round: h * 0.012 }) } },
  goggles: { color: () => '#4a3a30', draw: (s, h, w, c, C) => { s.loft([{ at: [0, h * 0.24, -w * 0.02], w: w * 1.15, d: w * 1.16 }, { at: [0, h * 0.32, -w * 0.02], w: w * 1.13, d: w * 1.14 }], { color: c, seg: 20 }); s.mirror((q) => { s.cylinder(w * 0.32, w * 0.28, w * 0.22, { at: [q * w * 0.36, h * 0.28, w * 1.08], rot: [Math.PI / 2, 0, q * -0.3], color: C.metal, ...shine, seg: 14 }); s.cylinder(w * 0.22, w * 0.22, w * 0.05, { at: [q * w * 0.4, h * 0.28, w * 1.2], rot: [Math.PI / 2, 0, q * -0.3], color: C.glow, glow: 0.8, rough: 0.15, seg: 14 }) }) } },
  eyepatch: { color: () => '#221e28', draw: (s, h, w, c) => { s.ball([w * 0.27, h * 0.13, w * 0.1], { at: [w * 0.4, -h * 0.04, w * 0.95], rot: [0, 0.4, 0], color: c, seg: 12 }); s.torus(w * 1.04, h * 0.016, { at: [0, h * 0.06, 0], rot: [0.1, 0, 0.26], color: c, seg: 22 }) } },
  mask: { color: (C) => C.dark, draw: (s, h, w, c) => { s.loft([{ at: [0, -h * 0.4, h * 0.05], w: w * 0.62, d: w * 0.72 }, { at: [0, -h * 0.32, h * 0.04], w: w * 0.86, d: w * 0.92, n: 2.2 }, { at: [0, -h * 0.14, h * 0.02], w: w * 1.03, d: w * 1.04, n: 2.3 }], { color: c, seg: 18 }); s.ball([w * 0.16, h * 0.08, w * 0.14], { at: [0, -h * 0.13, w * 1.0], color: c, seg: 10 }) } },
  headphones: { color: (C) => C.trim, draw: (s, h, w, c, C) => { s.torus(w * 1.16, w * 0.12, { at: [0, h * 0.02, -w * 0.05], rot: [Math.PI / 2, 0, 0], arc: 0.5, color: c, seg: 24 }); s.mirror((q) => { s.cylinder(w * 0.44, w * 0.44, w * 0.3, { at: [q * w * 1.16, -h * 0.03, -w * 0.05], rot: [0, 0, Math.PI / 2], color: c, seg: 16 }); s.cylinder(w * 0.3, w * 0.3, w * 0.08, { at: [q * w * 1.34, -h * 0.03, -w * 0.05], rot: [0, 0, Math.PI / 2], color: C.glow, glow: 2.4, seg: 14 }) }) } },
  moustache: { color: (C) => C.hair, draw: (s, h, w, c) => { s.mirror((q) => s.loft([{ at: [q * w * 0.02, -h * 0.2, w * 1.04], w: h * 0.03, d: w * 0.08 }, { at: [q * w * 0.24, -h * 0.215, w * 1.02], w: h * 0.05, d: w * 0.1 }, { at: [q * w * 0.46, -h * 0.2, w * 0.92], w: h * 0.034, d: w * 0.07 }, { at: [q * w * 0.62, -h * 0.14, w * 0.84], w: h * 0.01, d: w * 0.03 }], { color: c, seg: 9 })) } },
  flower: { color: (C) => C.trim, draw: (s, h, w, c) => { s.group({ at: [w * 0.86, h * 0.26, w * 0.4], rot: [0, 0.9, -0.3] }, () => { for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; s.ball([w * 0.17, w * 0.17, w * 0.07], { at: [Math.cos(a) * w * 0.2, Math.sin(a) * w * 0.2, 0], color: c, seg: 8 }) } s.ball([w * 0.14, w * 0.14, w * 0.1], { at: [0, 0, w * 0.04], color: '#f6c945', seg: 8 }) }) } },
}
const BODYWEAR: Record<string, { color: (C: Paints) => ColorLike; draw: BodyPiece }> = {
  apron: { color: () => '#f4ecdc', draw: (k, c) => { k.panel(c, 0.02, 0.62, 0.095, 0.062, { z: 0.014, thick: 0.009 }); const { s, d } = k, r = (v: number) => k.r(v); s.loft([{ at: [0, k.y(0.08), r(k.front(0.08) + 0.015)], w: r(0.098), d: r(0.009), n: 3, bone: 'hips' }, { at: [0, lerp(d.hipY, d.kneeY, 0.35), r(0.112 + (k.front(0) - 0.079) * 0.8)], w: r(0.112), d: r(0.009), n: 3, bone: [['hips', 0.5], ['legL', 0.25], ['legR', 0.25]] }, { at: [0, lerp(d.hipY, d.kneeY, 0.85), r(0.112)], w: r(0.116), d: r(0.008), n: 3, bone: [['legL', 0.5], ['legR', 0.5]] }], { color: c, seg: 12 }); k.belt(shade(c, -0.1), { at: 0.13, big: 0.6 }); s.mirror((q) => s.loft([{ at: [q * r(0.056), k.y(0.6), r(k.front(0.6) + 0.013)], w: r(0.009), d: r(0.006), n: 3 }, { at: [q * r(0.05), k.y(0.86), r(0.056)], w: r(0.009), d: r(0.006), n: 3 }, { at: [q * r(0.044), k.y(0.94), -r(0.02)], w: r(0.009), d: r(0.006), n: 3 }], { color: shade(c, -0.1), bone: 'chest', seg: 6 })); s.box([r(0.09), r(0.05), r(0.01)], { at: [0, k.y(-0.06), r(k.front(0) + 0.03)], color: shade(c, -0.06), bone: 'hips', round: r(0.005) }) } },
  backpack: { color: (C) => C.dark, draw: (k, c, C) => { const { s, d, T } = k, r = (v: number) => k.r(v); s.box([r(0.17), T * 0.46, r(0.09)], { at: [0, d.chestY + T * 0.12, -r(0.125)], color: c, bone: 'chest', round: r(0.034), seg: 2 }); s.box([r(0.18), T * 0.17, r(0.1)], { at: [0, d.chestY + T * 0.28, -r(0.127)], color: shade(c, 0.12), bone: 'chest', round: r(0.03) }); s.box([r(0.11), T * 0.16, r(0.04)], { at: [0, d.chestY + T * 0.02, -r(0.178)], color: shade(c, 0.06), bone: 'chest', round: r(0.014) }); s.box([r(0.03), r(0.034), r(0.012)], { at: [0, d.chestY + T * 0.2, -r(0.18)], color: C.glow, metal: 0.4, bone: 'chest', round: r(0.006) }); k.straps(c, { x: 0.6 }) } },
  quiver: { color: (C) => C.dark, draw: (k, c, C) => { const { s, d, T } = k, r = (v: number) => k.r(v); s.group({ at: [r(0.02), d.chestY + T * 0.24, -r(0.115)], rot: [0.1, 0, 0.5] }, () => { s.paint({ bone: 'chest' }); s.cylinder(r(0.032), r(0.042), T * 0.55, { color: c, seg: 12 }); for (const y of [-0.2, 0.22]) s.torus(r(0.04), r(0.008), { at: [0, T * y, 0], color: C.trim, seg: 14 }); for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU; s.brick([r(0.004), T * 0.24, r(0.022)], { at: [Math.cos(a) * r(0.02), T * 0.36, Math.sin(a) * r(0.02)], rot: [0, a, 0], color: i % 2 ? C.glow : C.main }) } }); s.loft([{ at: [k.wide * 0.66, k.y(0.9), r(0.02)], w: r(0.014), d: r(0.01), n: 3 }, { at: [k.wide * 0.4, k.y(0.7), r(0.086)], w: r(0.014), d: r(0.008), n: 3 }, { at: [-k.wide * 0.4, k.y(0.36), r(0.09)], w: r(0.014), d: r(0.008), n: 3 }, { at: [-k.wide * 0.78, k.y(0.22), r(0.02)], w: r(0.014), d: r(0.01), n: 3 }], { color: c, bone: 'chest', seg: 8 }) } },
  shoulderpads: { color: (C) => C.metal, draw: (k, c, C) => { const { s, d } = k, r = (v: number) => k.r(v); s.mirror((q) => { const b: BoneRef = [['chest', 0.4], [q > 0 ? 'armL' : 'armR', 0.6]]; s.ball([r(0.084), r(0.06), r(0.08)], { at: [q * (k.wide + r(0.014)), d.shY + r(0.024), 0], rot: [0, 0, -q * 0.25], color: c, ...shine, bone: b, seg: 16 }); s.torus(r(0.074), r(0.011), { at: [q * (k.wide + r(0.018)), d.shY + r(0.006), 0], rot: [0, 0, -q * 0.25], color: C.trim, bone: b, seg: 16 }); s.spike([q * (k.wide + r(0.04)), d.shY + r(0.07), 0], [q * (k.wide + r(0.085)), d.shY + r(0.13), 0], r(0.02), { color: C.trim, ...shine, bone: b }) }) } },
  tie: { color: (C) => C.trim, draw: (k, c) => { const { s } = k, r = (v: number) => k.r(v); s.box([r(0.026), r(0.024), r(0.016)], { at: [0, k.y(0.86), r(0.078)], color: c, bone: 'chest', round: r(0.007) }); s.loft([{ at: [0, k.y(0.84), r(0.082)], w: r(0.01), d: r(0.006), n: 3 }, { at: [0, k.y(0.6), r(0.099)], w: r(0.019), d: r(0.006), n: 3 }, { at: [0, k.y(0.4), r(0.096)], w: r(0.022), d: r(0.006), n: 3 }, { at: [0, k.y(0.34), r(0.093)], w: r(0.004), d: r(0.004), n: 3 }], { color: c, bone: 'chest', seg: 8 }) } },
  bowtie: { color: (C) => C.trim, draw: (k, c) => { const { s } = k, r = (v: number) => k.r(v), y = k.y(0.88), z = r(0.078); s.mirror((q) => s.loft([{ at: [q * r(0.006), y, z], w: r(0.009), d: r(0.008), n: 3 }, { at: [q * r(0.05), y, z], w: r(0.03), d: r(0.011), n: 3 }], { color: c, bone: 'chest', seg: 8 })); s.ball([r(0.013), r(0.014), r(0.013)], { at: [0, y, z + r(0.004)], color: shade(c, -0.15), bone: 'chest', seg: 8 }) } },
  medal: { color: () => '#f2c037', draw: (k, c, C) => { const { s } = k, r = (v: number) => k.r(v); s.mirror((q) => s.loft([{ at: [q * r(0.05), k.y(0.9), r(0.05)], w: r(0.01), d: r(0.005), n: 3 }, { at: [0, k.y(0.56), r(0.1)], w: r(0.01), d: r(0.005), n: 3 }], { color: C.trim, bone: 'chest', seg: 6 })); s.cylinder(r(0.032), r(0.032), r(0.012), { at: [0, k.y(0.5), r(0.106)], rot: [Math.PI / 2 - 0.08, 0, 0], color: c, ...shine, bone: 'chest', seg: 16 }) } },
  jetpack: { color: (C) => C.metal, draw: (k, c, C) => { const { s, d, T } = k, r = (v: number) => k.r(v); s.mirror((q) => { s.capsule(r(0.048), T * 0.62, { at: [q * r(0.058), d.chestY + T * 0.16, -r(0.13)], color: c, rough: 0.4, bone: 'chest', seg: 14 }); s.cylinder(r(0.045), r(0.028), r(0.05), { at: [q * r(0.058), d.chestY - T * 0.2, -r(0.13)], color: C.dark, bone: 'chest', seg: 12 }); s.ball([r(0.026), r(0.05), r(0.026)], { at: [q * r(0.058), d.chestY - T * 0.29, -r(0.13)], color: C.glow, glow: 3.5, bone: 'chest', seg: 10 }); s.torus(r(0.049), r(0.009), { at: [q * r(0.058), d.chestY + T * 0.24, -r(0.13)], color: C.trim, bone: 'chest', seg: 14 }) }); s.box([r(0.06), T * 0.3, r(0.05)], { at: [0, d.chestY + T * 0.16, -r(0.115)], color: C.dark, bone: 'chest', round: r(0.014) }); k.straps(C.dark, { x: 0.55 }) } },
  wings: { color: () => '#fbf6ea', draw: (k, c) => { const { s, d, T } = k, r = (v: number) => k.r(v); s.mirror((q) => { s.paint({ bone: 'chest' }); for (let i = 0; i < 6; i++) { const a = 0.95 - i * 0.34, l = r(0.3 - Math.abs(i - 1.2) * 0.035), x = q * (r(0.05) + r(0.03) * i * 0.6), y = d.chestY + T * (0.42 - i * 0.05), z = -r(0.1 + i * 0.004); s.loft([{ at: [x, y, z], w: r(0.018), d: r(0.012) }, { at: [x + q * Math.cos(a) * l * 0.55, y + Math.sin(a) * l * 0.55, z - r(0.03)], w: r(0.034), d: r(0.012) }, { at: [x + q * Math.cos(a) * l, y + Math.sin(a) * l, z - r(0.03)], w: r(0.012), d: r(0.008) }], { color: i % 2 ? shade(c, -0.05) : c, seg: 9 }) } }) } },
}
/** Hats that take the place of a cap drawn with the hair. */
const COVERS = ['piratehat', 'cowboyhat', 'cap', 'strawhat', 'tophat', 'wizardhat', 'chefhat', 'beret', 'beanie', 'helmet', 'hardhat', 'bandana']
export const covered = (list: readonly Wear[]) => list.some((x) => COVERS.includes(typeof x === 'string' ? x : x.item))
export const WEAR = [...Object.keys(HEADWEAR), ...Object.keys(BODYWEAR)]
export type WearName = 'piratehat' | 'cowboyhat' | 'cap' | 'strawhat' | 'tophat' | 'wizardhat' | 'chefhat' | 'beret' | 'beanie' | 'helmet' | 'hardhat' | 'crown' | 'headband' | 'bandana' | 'horns' | 'halo' | 'catears' | 'bunnyears' | 'glasses' | 'sunglasses' | 'goggles' | 'eyepatch' | 'mask' | 'headphones' | 'moustache' | 'flower' | 'apron' | 'backpack' | 'quiver' | 'shoulderpads' | 'tie' | 'bowtie' | 'medal' | 'jetpack' | 'wings'
export type Wear = WearName | { item: WearName; color: ColorLike }

/** Draws accessories into the body, so they cost no draw calls. */
export const drawWear = (s: RigSculpt, d: Frame, list: readonly Wear[], C: Paints, bulk: number) => dress(new Tailor(s, d, C, bulk), list)
function dress(k: Tailor, list: readonly Wear[]) {
  const C = k.C
  for (const x of list) {
    const name = typeof x === 'string' ? x : x.item, a = HEADWEAR[name], b = BODYWEAR[name]
    if (!a && !b) throw new Error(`Unknown thing to wear "${name}". There is: ${WEAR.join(', ')}`)
    const c = typeof x === 'string' ? (a ?? b)!.color(C) : x.color
    if (a) k.onHead((s2, h, w) => a.draw(s2, h, w, c, C)); else b!.draw(k, c, C)
  }
}

// ---- Registry -----------------------------------------------------------------

export interface LookDef extends Required<Pick<HumanoidOptions, 'height' | 'heads' | 'bulk' | 'head' | 'hair' | 'beard' | 'pack'>> {
  colors: HumanoidColors; cape?: ColorLike; scarf?: ColorLike
  wear?: readonly Wear[]
  /** Set when draw() makes its own head. */
  ownHead?: boolean
  /** How it carries itself: 'shamble' reaches forward and drags its feet. */
  manner?: 'shamble'
  draw(k: Tailor): void
}
export const LOOKS: Record<string, LookDef> = {}
/** The usual size and head, to spread into a new look. */
export const PERSON = { height: 1.75, heads: 4.3, bulk: 1, head: 'face', hair: 'short', beard: false, pack: false } as const
/** Adds a look of your own to humanoid({ look }). */
export function defineLook(name: string, def: LookDef) { LOOKS[name] = def }

/** Draws a look from the registry. drawHead comes from character.ts, which needs this file first. */
export function drawLook(s: RigSculpt, d: Frame, def: LookDef, o: { bulk: number; head: string; hair: string; wear: readonly Wear[] }, C: Paints, drawHead: () => void) {
  const k = new Tailor(s, d, C, o.bulk)
  def.draw(k)
  if (!def.ownHead) drawHead()
  // Hair down to the nape, so nobody looks bald from behind.
  if (!def.ownHead && o.head === 'face' && (o.hair === 'short' || o.hair === 'topknot')) k.onHead((_, h, w) => s.loft([{ at: [0, -h * 0.3, -w * 0.52], w: w * 0.62, d: w * 0.4 }, { at: [0, -h * 0.12, -w * 0.42], w: w * 0.92, d: w * 0.64 }, { at: [0, h * 0.12, -w * 0.32], w: w * 1.0, d: w * 0.8 }], { color: C.hair, seg: 14 }))
  dress(k, o.wear)
}
