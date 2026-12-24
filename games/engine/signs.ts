import * as THREE from 'three'
import type { Signs } from '../../src/lib/signs'
import { cutaway, whenOpen } from './cutaway'
import { clayMaterial, shared, textureLoads, type ClayMaterial } from './materials'
import { clamp, toColor, type ColorLike, type Vec3 } from './math'
import { sculpt } from './sculpt'
import { colorsOf, HIGH, paintPicture, paintSheet, paintStrip, PARTS, SHEET, STRIP_HIGH, type Colors, type Look, type Part } from './signs-paint'
import { tape } from './tape'
import type { Ctx } from './types'

// The coin inside the game: posters, billboards, flags and lit bands with its logo, its ticker and its name.
// The page says what stands on them (src/lib/signs.ts). A game only says where they are, and never learns more.
//
// They are looks and nothing else. A run that is played again on our server has nothing on them, so no shape
// depends on the words or the picture, nothing here can be walked into, and nothing takes chance from the run.
// Everything that is printed lies on one sheet and shares one material, so a sign costs one or two draw calls.

/** What stands on a sign. Left out: the design that fits its shape, with logo and ticker. */
export type SignShows = 'logo' | 'ticker' | 'name'
interface Place {
  /** Middle of the underside. For a mark it is the middle. */
  at?: Vec3 | THREE.Vector3
  /** Which way the front looks, in radians. 0 is +Z. */
  turn?: number
  /** Hangs on this object and moves with it. `at` is then a place on it. */
  on?: THREE.Object3D
}
export interface PosterOptions extends Place { /** Metres. It is one and a half times as high. Default 1.2. */ width?: number; /** 2 is a second design, with the ticker down the side. */ design?: 1 | 2; /** A box with a lamp in it instead of paper on the wall. */ lit?: boolean }
export interface BoardOptions extends Place { /** Metres, default 6. It is half as high. */ width?: number; /** Metres between the ground and the board. Default 2.6. 0 hangs it on a wall. */ posts?: number; /** Lit from behind. */ lit?: boolean; /** 'ticker' is a long low board, for a gate or a shop. */ show?: 'ticker' }
export interface FlagOptions extends Place { /** Metres, pole included. Default 6. */ height?: number }
export interface BandOptions extends Place { /** Metres, when there is no path. Default 12. */ width?: number; /** Metres, default 0.9. */ height?: number; /** Runs along these points, each on its underside: around a pitch, along a stand. */ path?: readonly (Vec3 | THREE.Vector3)[]; /** The path ends where it begins. */ closed?: boolean; /** A ring of this radius around `at`. */ radius?: number; /** An open path is read from the right of the way along it, a closed one and a ring from inside. true turns them around. */ out?: boolean; /** Metres a second. Default 1.4. */ speed?: number; /** false: a printed banner that stands still. */ lit?: boolean; /** Metres between the ground and the band. Default 0. */ posts?: number }
export interface MarkOptions extends Place { /** Metres across. Default 0.6. */ size?: number; /** Lies on the floor. */ flat?: boolean; /** Of the surface, instead of turn. */ normal?: Vec3 | THREE.Vector3; show?: SignShows; /** Paint of ticker and name. Default white. */ color?: ColorLike }
export interface Sign { readonly object: THREE.Group; remove(): void }

/** Strips of faces with everything the clay material wants to know about them. */
class Faces {
  private pos: number[] = []; private nor: number[] = []; private uv: number[] = []; private col: number[] = []; private mat: number[] = []; private wave: number[] = []; private idx: number[] = []
  /** Corners from the lower left one, against the clock, seen from the front. */
  quad(p: readonly Vec3[], uv: readonly (readonly [number, number])[], o: { n: Vec3; color?: ColorLike; rough?: number; metal?: number; glow?: number; wave?: readonly number[] }) {
    const at = this.pos.length / 3, c = toColor(o.color ?? '#ffffff')
    p.forEach((v, i) => { this.pos.push(...v); this.nor.push(...o.n); this.uv.push(...uv[i]!); this.col.push(c.r, c.g, c.b); this.mat.push(o.rough ?? 0.62, o.metal ?? 0, o.glow ?? 0); this.wave.push(o.wave?.[i] ?? 0) })
    this.idx.push(at, at + 1, at + 2, at, at + 2, at + 3)
    return this
  }
  geometry() {
    const g = new THREE.BufferGeometry(), set = (k: string, a: number[], n: number) => g.setAttribute(k, new THREE.Float32BufferAttribute(a, n))
    set('position', this.pos, 3); set('normal', this.nor, 3); set('uv', this.uv, 2); set('color', this.col, 3); set('aMat', this.mat, 3); set('aWave', this.wave, 1); g.setIndex(this.idx)
    return g
  }
}
/** Where a part lies on the sheet. */
const spot = (part: Part) => { const [x, y, w, h] = PARTS[part]; return { u: x / SHEET, v: 1 - (y + h) / HIGH, w: w / SHEET, h: h / HIGH } }
const corners = (part: Part): (readonly [number, number])[] => { const s = spot(part); return [[s.u, s.v], [s.u + s.w, s.v], [s.u + s.w, s.v + s.h], [s.u, s.v + s.h]] }
const FRONT: Vec3 = [0, 0, 1], STEEL = '#3b4048', EDGE = '#2a2e35'
const vec = (v: Vec3 | THREE.Vector3) => (v instanceof THREE.Vector3 ? v.clone() : new THREE.Vector3(...v))

/** Cloth on a pole. aWave is the distance to the pole. */
const WAVE = /* glsl */ `
attribute float aWave; uniform float uFlagTime; uniform vec3 uFlagWind;
vec3 flagWave(float y){
  float t = uFlagTime * (2.6 + uFlagWind.z) + modelMatrix[3].x * .7 + modelMatrix[3].z, k = aWave * 2.7 - t + y * .45, l = aWave * 6.1 - t * 1.7 - y * .8, a = min(aWave, 1.4);
  return vec3(a * (.15 * sin(k) + .035 * sin(l)), a * (.405 * cos(k) + .21 * cos(l)), -.05 * aWave * aWave);
}`

export class SignShop {
  private signs: Signs | null = null
  private readonly made = new Map<Sign, THREE.Group>()
  private picture_: HTMLImageElement | null = null
  private colors: Colors | null = null
  private sheet: THREE.CanvasTexture | null = null
  private strips: (THREE.CanvasTexture | null)[] = [null, null]
  private readonly own = new Map<SignShows, THREE.CanvasTexture>()
  private print_: ClayMaterial | null = null; private paint_: ClayMaterial | null = null; private banner_: ClayMaterial | null = null
  private readonly bands: { map: THREE.Texture; speed: number }[] = []; private readonly led = new Map<number, THREE.MeshBasicMaterial>()
  private readonly glow = { value: 0 }
  private readonly look: Look

  /** blank: a run is played again, or nobody looks. Then the shapes are there and nothing is painted. */
  constructor(private readonly ctx: Ctx, signs: Signs | null, private readonly blank: boolean) {
    this.look = (ctx.manifest.look as Look | undefined) ?? 'soft'
    tape.asideAll(this, ['constructor'])
    this.set(signs)
  }

  /** What the page says about the coin. It can say it again when the picture has arrived. */
  set(signs: Signs | null) {
    const { logo } = signs ?? {}, had = this.signs?.logo
    this.signs = signs
    for (const inner of this.made.values()) inner.visible = !!signs
    if (this.blank) return
    if (logo && logo !== had) {
      const img = new Image()
      const load = new Promise<void>((done) => { img.onload = () => { tape.aside(() => { this.picture_ = img; this.colors = null; this.repaint() }); done() }; img.onerror = () => done() })
      textureLoads.add(load); void load.then(() => textureLoads.delete(load)); img.src = logo
    }
    this.repaint()
  }
  /** The small round picture of the menus. */
  get face(): string | null { return this.signs?.logo ?? null }

  // ---- What a game can ask for --------------------------------------------------

  /** Paper on a wall, or a lit box. */
  poster(o: PosterOptions): Sign {
    const w = this.size('poster', o.width, 1.2, 0.2, 12), h = w * 1.5, part = o.design === 2 ? 'second' : 'poster', f = new Faces(), { look } = this
    if (o.lit) {
      const d = 0.1
      f.quad([[-w / 2, 0.05, d], [w / 2, 0.05, d], [w / 2, h + 0.05, d], [-w / 2, h + 0.05, d]], corners(part), { n: FRONT, rough: 0.18, glow: 0.075 })
      const s = this.body().box([w + 0.12, h + 0.12, d], { at: [0, h / 2 + 0.05, d / 2 - 0.012], color: EDGE, rough: 0.45, metal: 0.6, round: look === 'blocky' ? 0 : 0.015 })
      return this.hang('poster', o, [f, s])
    }
    if (look === 'real') {
      // Paper is never quite flat.
      const { u, v, w: pw, h: ph } = spot(part), nx = 4, ny = 6, z = (i: number, j: number) => 0.012 + (i % nx && j % ny ? 0.004 * Math.sin(i * 2.3 + j * 1.7) : 0) + ((i === 0 || i === nx) && (j === ny || j === 0) ? 0.01 : 0)
      const p = (i: number, j: number): Vec3 => [(i / nx - 0.5) * w, (j / ny) * h, z(i, j)], t = (i: number, j: number) => [u + (pw * i) / nx, v + (ph * j) / ny] as const
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const a = (z(i + 1, j) - z(i, j)) * (nx / w), b = (z(i, j + 1) - z(i, j)) * (ny / h), l = Math.hypot(a, b, 1); f.quad([p(i, j), p(i + 1, j), p(i + 1, j + 1), p(i, j + 1)], [t(i, j), t(i + 1, j), t(i + 1, j + 1), t(i, j + 1)], { n: [-a / l, -b / l, 1 / l], rough: 0.88 }) }
      return this.hang('poster', o, [f])
    }
    const d = look === 'blocky' ? 1 / 16 : 0.04
    f.quad([[-w / 2, 0, d], [w / 2, 0, d], [w / 2, h, d], [-w / 2, h, d]], corners(part), { n: FRONT, rough: 0.8 })
    this.rim(f, w, h, d, '#d9d4c6')
    return this.hang('poster', o, [f])
  }

  /** A billboard on posts, or a board on a wall. */
  board(o: BoardOptions): Sign {
    const long = o.show === 'ticker', w = this.size('board', o.width, 6, 0.5, 40), h = long ? (w * 288) / 1024 : w / 2, up = clamp(Number(o.posts ?? 2.6) || 0, 0, 40), { look } = this, f = new Faces(), k = Math.sqrt(w / 6)
    const z = up ? 0.1 * k : 0.08, y = up + 0.06
    f.quad([[-w / 2, y, z], [w / 2, y, z], [w / 2, y + h, z], [-w / 2, y + h, z]], corners(long ? 'wide' : 'board'), { n: FRONT, rough: o.lit ? 0.2 : 0.55, glow: o.lit ? 0.075 : 0 })
    const s = this.body(), e = 0.07 * k, t = look === 'blocky' ? 0 : 0.012
    const steel = { color: STEEL, rough: 0.55, metal: 0.55 }, edge = { color: EDGE, rough: 0.5, metal: 0.5 }
    s.box([w + e * 2, h + e * 2, z - 0.012], { at: [0, y + h / 2, (z - 0.012) / 2], ...edge, round: t })
    // A lip around the print.
    for (const side of [-1, 1]) { s.box([w + e * 2, e, 0.05 * k], { at: [0, y + h / 2 + side * (h / 2 + e / 2), z], ...edge, round: t }); s.box([e, h, 0.05 * k], { at: [side * (w / 2 + e / 2), y + h / 2, z], ...edge, round: t }) }
    if (up) {
      const n = w < 2.4 ? 1 : w < 11 ? 2 : 3, r = 0.1 * k
      for (let i = 0; i < n; i++) {
        const x = n === 1 ? 0 : (i / (n - 1) - 0.5) * w * 0.66
        this.pole(s, [x, 0, -r], y + h * 0.92, r, steel)
        // Struts to the ground behind, as every tall board has them.
        if (w >= 5) { const run = Math.min(up * 0.7, 3), len = Math.hypot(run, up); s.box([r * 0.9, len, r * 0.9], { at: [x, up / 2, -r - run / 2], rot: [Math.atan2(run, up), 0, 0], ...steel, round: t }) }
        s.box([r * 5, 0.12 * k, r * 5], { at: [x, 0.05 * k, -r], color: '#8d8a82', rough: 0.95, round: t })
      }
      for (const v of [0.25, 0.75]) s.box([w * 0.86, r * 0.8, r * 0.8], { at: [0, y + h * v, -r * 0.6], ...steel, round: t })
    }
    // Lamps on arms, above a board that has none in it.
    if (!o.lit && w >= 3) for (let i = 0, n = Math.max(2, Math.round(w / 3)); i < n; i++) {
      const x = ((i + 0.5) / n - 0.5) * w, top = y + h + e
      s.box([0.035 * k, 0.035 * k, 0.62 * k], { at: [x, top + 0.05 * k, z + 0.28 * k], ...steel, round: 0 })
      s.box([0.3 * k, 0.07 * k, 0.13 * k], { at: [x, top + 0.03 * k, z + 0.6 * k], ...edge, round: t }); s.box([0.24 * k, 0.012, 0.08 * k], { at: [x, top - 0.012 * k, z + 0.6 * k], color: '#fff1cf', glow: 0.9 })
    }
    return this.hang('board', o, [f, s])
  }

  /** A flag on a pole. The cloth goes to the right of the pole, seen from the front. */
  flag(o: FlagOptions): Sign {
    const h = this.size('flag', o.height, 6, 1, 40), k = h / 6, w = h * 0.37, high = w / 1.5, top = h - 0.14 * k, f = new Faces(), { u, v, w: pw, h: ph } = spot('flag'), n = 14, m = 3, gap = 0.006
    for (const back of [false, true]) for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
      const x = (a: number) => 0.05 * k + (a / n) * w, y = (b: number) => top - high + (b / m) * high, z = back ? -gap : gap
      const a = back ? i + 1 : i, b = back ? i : i + 1, t = (c: number, d: number) => [u + pw * (back ? 1 - c / n : c / n), v + (ph * d) / m] as const
      f.quad([[x(a), y(j), z], [x(b), y(j), z], [x(b), y(j + 1), z], [x(a), y(j + 1), z]], [t(a, j), t(b, j), t(b, j + 1), t(a, j + 1)], { n: [0, 0, back ? -1 : 1], rough: 0.86, wave: [a, b, b, a].map((c) => (c / n) * w) })
    }
    const s = this.body()
    this.pole(s, [0, 0, 0], h, 0.045 * k, { color: '#c3c6ca', rough: 0.35, metal: 0.75 })
    if (this.look === 'blocky') s.box([0.14 * k, 0.14 * k, 0.14 * k], { at: [0, h + 0.05 * k, 0], color: '#d8b65a' }); else s.ball(0.07 * k, { at: [0, h + 0.04 * k, 0], color: '#c9a856', rough: 0.3, metal: 0.8 })
    s.box([0.42 * k, 0.1 * k, 0.42 * k], { at: [0, 0.05 * k, 0], color: '#8d8a82', rough: 0.95 })
    return this.hang('flag', o, [f, s], 1.6 * k)
  }

  /** A band with running light, as around a stadium. */
  band(o: BandOptions): Sign {
    const h = this.size('band', o.height, 0.9, 0.15, 12), up = clamp(Number(o.posts ?? 0) || 0, 0, 40), lit = o.lit !== false, w = this.size('band', o.width, 12, 0.5, 400)
    let path: THREE.Vector3[], closed = o.closed === true
    if (o.radius) { const r = this.size('band', o.radius, 5, 0.5, 200), n = Math.round(clamp(r * 5, 20, 72)); path = Array.from({ length: n }, (_, i) => new THREE.Vector3(Math.sin((i / n) * Math.PI * 2) * r, 0, Math.cos((i / n) * Math.PI * 2) * r)); closed = true } else path = o.path ? o.path.map(vec) : [new THREE.Vector3(-w / 2, 0, 0), new THREE.Vector3(w / 2, 0, 0)]
    if (path.length < 2 || path.some((p) => !Number.isFinite(p.x + p.y + p.z))) throw new Error('ctx.signs.band({ path }) needs at least two points, each [x, y, z]')
    if (closed && path.length > 2 && path[0]!.distanceTo(path.at(-1)!) < 0.01) path.pop()
    // The front is on the right of the way along the path, so a closed path is turned to have the middle there. An open one stays as it was drawn.
    if (closed && path.length > 2) { let area = 0; path.forEach((p, i) => { const q = path[(i + 1) % path.length]!; area += p.x * q.z - q.x * p.z }); if ((area < 0) !== (o.out === true)) path.reverse() } else if (o.out) path.reverse()
    const n = closed ? path.length : path.length - 1, d = 0.12, face = new Faces(), box = new Faces(), metal = { color: '#23262c', rough: 0.5, metal: 0.5 }, [pu, pv] = corners('paper')[0]!, dot = [pu + 0.012, pv + 0.006] as const, dots = [dot, dot, dot, dot], s = up ? this.body() : null
    const out = path.map((_, i) => { // At a corner the box is cut at half the angle.
      const a = closed || i > 0 ? path[(i - 1 + path.length) % path.length]! : null, c = closed || i < path.length - 1 ? path[(i + 1) % path.length]! : null, b = path[i]!, side = (p: THREE.Vector3, q: THREE.Vector3) => new THREE.Vector3(-(q.z - p.z), 0, q.x - p.x).normalize()
      const one = a && side(a, b), two = c && side(b, c), v = one && two ? one.clone().add(two) : (one ?? two)!.clone()
      return v.multiplyScalar(one && two ? 1 / Math.max(0.35, 1 + one.dot(two)) : 1)
    })
    let run = 0, last = -Infinity
    for (let i = 0; i < n; i++) {
      const a = path[i]!, j = (i + 1) % path.length, b = path[j]!, len = a.distanceTo(b); if (len < 1e-4) continue
      const nx = -(b.z - a.z) / len, nz = (b.x - a.x) / len, front: Vec3 = [nx, 0, nz], back: Vec3 = [-nx, 0, -nz], y0 = up, y1 = up + h, p = (q: THREE.Vector3, k: number, y: number, t: number): Vec3 => [q.x + out[k]!.x * t, q.y + y, q.z + out[k]!.z * t], e = 0.04 * Math.min(1, h)
      // One time around the text for as many heights as it is long, see `repeat`.
      face.quad([p(a, i, y0, d / 2), p(b, j, y0, d / 2), p(b, j, y1, d / 2), p(a, i, y1, d / 2)], [[run / h, 0], [(run + len) / h, 0], [(run + len) / h, 1], [run / h, 1]], { n: front, rough: 0.6 })
      box.quad([p(b, j, y0 - e, -d / 2), p(a, i, y0 - e, -d / 2), p(a, i, y1 + e, -d / 2), p(b, j, y1 + e, -d / 2)], dots, { n: back, ...metal })
      box.quad([p(a, i, y1 + e, d / 2 + 0.02), p(b, j, y1 + e, d / 2 + 0.02), p(b, j, y1 + e, -d / 2), p(a, i, y1 + e, -d / 2)], dots, { n: [0, 1, 0], ...metal }); box.quad([p(a, i, y0 - e, -d / 2), p(b, j, y0 - e, -d / 2), p(b, j, y0 - e, d / 2 + 0.02), p(a, i, y0 - e, d / 2 + 0.02)], dots, { n: [0, -1, 0], ...metal })
      for (const [lo, hi] of [[y0 - e, y0], [y1, y1 + e]] as const) box.quad([p(a, i, lo, d / 2 + 0.02), p(b, j, lo, d / 2 + 0.02), p(b, j, hi, d / 2 + 0.02), p(a, i, hi, d / 2 + 0.02)], dots, { n: front, ...metal })
      if (!closed) for (const [q, k, way, on] of [[a, i, -1, i === 0], [b, j, 1, i === n - 1]] as const) if (on) { const c = [p(q, k, y0 - e, d / 2 + 0.02), p(q, k, y0 - e, -d / 2), p(q, k, y1 + e, -d / 2), p(q, k, y1 + e, d / 2 + 0.02)]; box.quad(way > 0 ? c : c.reverse(), dots, { n: [((b.x - a.x) / len) * way, 0, ((b.z - a.z) / len) * way], ...metal }) }
      if (s) for (let at = 0; at <= len + 1e-3; at += Math.max(2.5, len / Math.max(1, Math.round(len / 4)))) if (run + at - last > 2) { last = run + at; const q = a.clone().lerp(b, Math.min(1, at / len)); this.pole(s, [q.x - nx * 0.02, q.y, q.z - nz * 0.02], up, 0.06, { color: STEEL, rough: 0.55, metal: 0.55 }) }
      run += len
    }
    return this.hang('band', o, [{ faces: face, strip: lit ? clamp(Number(o.speed ?? 1.4), -20, 20) / h : null }, box, ...(s ? [s] : [])])
  }

  /** Paint or a sticker on something else: a wall, a crate, a floor. It bends around nothing. */
  mark(o: MarkOptions): Sign {
    const show = o.show ?? 'logo', w = this.size('mark', o.size, 0.6, 0.05, 80), h = show === 'logo' ? w : (w * 160) / 508, off = this.look === 'blocky' ? 0.015 : 0.008, f = new Faces()
    if (!['logo', 'ticker', 'name'].includes(show)) throw new Error(`ctx.signs.mark: show is 'logo', 'ticker' or 'name', not '${String(show)}'`)
    f.quad([[-w / 2, -h / 2, off], [w / 2, -h / 2, off], [w / 2, h / 2, off], [-w / 2, h / 2, off]], corners(show), { n: FRONT, rough: 0.7, color: show === 'logo' ? undefined : o.color })
    const sign = this.hang('mark', o, [{ faces: f, paint: true }])
    if (o.normal) sign.object.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), vec(o.normal).normalize()); else if (o.flat) sign.object.rotation.set(-Math.PI / 2, 0, o.turn ?? 0)
    return sign
  }

  /** The logo, the ticker or the name as a picture for a mesh of the game's own. Square for the logo, four times as wide as high for the others. */
  picture(what: SignShows): THREE.Texture {
    if (!['logo', 'ticker', 'name'].includes(what)) throw new Error(`ctx.signs.picture: use 'logo', 'ticker' or 'name', not '${String(what)}'`)
    let t = this.own.get(what)
    if (!t) { t = this.texture(what === 'logo' ? 256 : 512, what === 'logo' ? 256 : 128); this.own.set(what, t); if (!this.blank) { paintPicture(t.image as HTMLCanvasElement, what, this.signs, this.picture_, this.color()); t.needsUpdate = true } }
    return t
  }

  /** Before every picture. */
  frame() {
    if (this.blank || !this.made.size) return
    const t = shared.time.value
    for (const b of this.bands) b.map.offset.x = (t * b.speed * b.map.repeat.x) % 1
    // Prints are lit by the lamps of the game. In the dark a little of their own keeps them readable, as if a lamp hung over them.
    const { time } = this.ctx.sky
    this.glow.value = time === 'night' ? 0.15 : time === 'dusk' ? 0.05 : 0
  }

  // ---- Making it ------------------------------------------------------------------

  private size(what: string, v: number | undefined, usual: number, least: number, most: number) {
    if (v === undefined) return usual
    if (!Number.isFinite(v) || v <= 0) throw new Error(`ctx.signs.${what}: a size in metres must be a number above 0, not ${String(v)}`)
    return clamp(v, least, most)
  }
  /** Posts and frames. In a realistic game they get photographed metal, as all of its metal does. */
  private body() { return sculpt({ surface: this.look === 'real' ? 'metal' : 'plain', shade: 0 }) }
  private pole(s: ReturnType<typeof sculpt>, at: Vec3, h: number, r: number, o: { color: string; rough: number; metal: number }) { if (this.look === 'blocky') s.box([r * 2.2, h, r * 2.2], { at: [at[0], at[1] + h / 2, at[2]], ...o }); else s.cylinder(r, r * 0.85, h, { at: [at[0], at[1] + h / 2, at[2]], seg: 14, ...o }) }
  /** The four thin sides of a flat board. */
  private rim(f: Faces, w: number, h: number, d: number, color: string) {
    const [u, v] = corners('paper')[0]!, c = [u + 0.012, v + 0.006] as const, uv = [c, c, c, c], x = w / 2
    f.quad([[x, 0, d], [x, 0, 0], [x, h, 0], [x, h, d]], uv, { n: [1, 0, 0], color }).quad([[-x, 0, 0], [-x, 0, d], [-x, h, d], [-x, h, 0]], uv, { n: [-1, 0, 0], color }).quad([[-x, h, d], [x, h, d], [x, h, 0], [-x, h, 0]], uv, { n: [0, 1, 0], color }).quad([[-x, 0, 0], [x, 0, 0], [x, 0, d], [-x, 0, d]], uv, { n: [0, -1, 0], color })
  }

  /** more: how far a part moves beyond its shape, so that it is not left out at the edge of the picture. */
  private hang(what: string, o: Place, parts: (Faces | ReturnType<typeof sculpt> | { faces: Faces; strip?: number | null; paint?: boolean })[], more = 0): Sign {
    const { ctx } = this, object = new THREE.Group(), inner = new THREE.Group(), around = what === 'band' && !!(o as BandOptions).path
    if (!o.at && !around && !o.on) throw new Error(`ctx.signs.${what}({ at: [x, y, z] }) needs a place`)
    const at = o.at ? vec(o.at) : new THREE.Vector3()
    if (!Number.isFinite(at.x + at.y + at.z)) throw new Error(`ctx.signs.${what}: at must be three numbers, not ${at.toArray().join(', ')}`)
    for (const p of parts) {
      if ('mesh' in p) inner.add(...p.mesh().children); else {
        const { faces, strip, paint } = p instanceof Faces ? { faces: p, strip: undefined, paint: false } : p
        const m = new THREE.Mesh(faces.geometry(), strip === undefined ? (paint ? this.paint() : this.print()) : strip === null ? this.banner() : this.lamps(strip))
        m.receiveShadow = typeof strip !== 'number'; m.castShadow = what === 'flag' || what === 'board'
        if (more) { m.geometry.computeBoundingSphere(); m.geometry.boundingSphere!.radius += more }
        if (paint) m.renderOrder = 1
        inner.add(m)
      }
    }
    object.name = `sign-${what}`; object.position.copy(at); object.rotation.y = o.turn ?? 0
    // A game may hide, move and turn `object` as it likes. Whether signs are shown at all is decided one step below it.
    inner.name = object.name; inner.visible = !!this.signs; object.add(inner)
    ;(o.on ?? ctx.scene).add(object)
    const sign: Sign = { object, remove: () => { if (!this.made.delete(sign)) return; object.removeFromParent(); object.traverse((x) => { if (x instanceof THREE.Mesh) x.geometry.dispose() }) } }
    this.made.set(sign, inner)
    // Made in setup it stays. Made during a run it goes with the run.
    if (ctx.run.active) ctx.run.own({ dispose: sign.remove })
    ctx.hud.root.dataset.signs = String(this.made.size)
    return sign
  }

  private texture(w: number, h: number) {
    const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h
    const t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8
    if (this.look === 'blocky') t.magFilter = THREE.NearestFilter
    return t
  }
  private color() { return (this.colors ??= colorsOf(this.signs ? this.picture_ : null, this.ctx.manifest.theme)) }
  /** One sheet for everything that is printed. Phones get a smaller one. */
  private prints(): THREE.Texture {
    if (this.sheet) return this.sheet
    const k = this.look === 'blocky' ? 1 / 4 : this.ctx.renderer.quality === 2 ? 1 : 0.75
    this.sheet = this.texture(SHEET * k, HIGH * k)
    if (!this.blank) { paintSheet(this.sheet.image as HTMLCanvasElement, this.signs, this.picture_, this.color(), this.look); this.sheet.needsUpdate = true }
    return this.sheet
  }
  private strip(lit: boolean): THREE.Texture {
    const i = lit ? 0 : 1
    let t = this.strips[i]
    if (!t) { t = this.strips[i] = this.texture(256, STRIP_HIGH); t.wrapS = THREE.RepeatWrapping; if (!this.blank) this.write(t, lit) }
    return t
  }
  /** The text can be of any length, and only the picture knows it. The shape of a band counts in heights. */
  private write(t: THREE.CanvasTexture, lit: boolean) { const canvas = t.image as HTMLCanvasElement; t.dispose(); paintStrip(canvas, this.signs, this.picture_, this.color(), this.look, lit); t.repeat.x = canvas.height / canvas.width; t.needsUpdate = true }
  private repaint() {
    if (this.sheet) { paintSheet(this.sheet.image as HTMLCanvasElement, this.signs, this.picture_, this.color(), this.look); this.sheet.needsUpdate = true }
    this.strips.forEach((t, i) => { if (t) this.write(t, i === 0) })
    for (const b of this.bands) { const s = this.strips[0]!; if (b.map !== s) { b.map.repeat.x = s.repeat.x; b.map.dispose(); b.map.needsUpdate = true } }
    for (const [what, t] of this.own) { paintPicture(t.image as HTMLCanvasElement, what, this.signs, this.picture_, this.color()); t.needsUpdate = true }
  }

  private clay(map: THREE.Texture) {
    const m = clayMaterial(), { glow } = this; m.map = map
    const compile = m.onBeforeCompile, key = m.customProgramCacheKey
    m.onBeforeCompile = function (s, r) {
      compile.call(this, s, r)
      s.uniforms.uFlagTime = shared.time; s.uniforms.uFlagWind = shared.wind; s.uniforms.uSignGlow = glow
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${WAVE}`).replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvec3 flagAt = flagWave(position.y); objectNormal = normalize(objectNormal - vec3(flagAt.y * objectNormal.z, 0., 0.));').replace('#include <project_vertex>', 'transformed.z += flagAt.x; transformed.y += flagAt.z;\n#include <project_vertex>')
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uSignGlow;').replaceAll('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * uSignGlow;')
        // Print stays readable in haze: air takes only a good half of what it takes from a wall beside it.
        .replace('#include <fog_fragment>', 'vec3 signPrint = gl_FragColor.rgb;\n#include <fog_fragment>\ngl_FragColor.rgb = mix(gl_FragColor.rgb, signPrint, .45);')
    }
    m.customProgramCacheKey = function () { return `${key.call(this)}sign` }
    whenOpen(() => cutaway(m))
    return m
  }
  private print() { return (this.print_ ??= this.clay(this.prints())) }
  private banner() { return (this.banner_ ??= this.clay(this.strip(false))) }
  private paint() { if (!this.paint_) { const m = (this.paint_ = this.clay(this.prints())); m.transparent = true; m.depthWrite = false; m.polygonOffset = true; m.polygonOffsetFactor = m.polygonOffsetUnits = -2 } return this.paint_ }
  /** Lamps shine by themselves. Bands with the same speed share one material. speed: heights a second. */
  private lamps(speed: number) {
    const key = Math.round(speed * 100) / 100
    let m = this.led.get(key)
    if (!m) { const map = this.led.size ? this.strip(true).clone() : this.strip(true); map.needsUpdate = true; m = new THREE.MeshBasicMaterial({ map, color: new THREE.Color().setScalar(this.look === 'real' ? 1.9 : 2.1), toneMapped: false }); this.led.set(key, m); this.bands.push({ map, speed: key }) }
    return m
  }
}

/** The calls a game has. The rest stays with the engine. */
export interface SignCalls { poster(o: PosterOptions): Sign; board(o: BoardOptions): Sign; flag(o: FlagOptions): Sign; band(o: BandOptions): Sign; mark(o: MarkOptions): Sign; picture(what: SignShows): THREE.Texture }
export const signCalls = (s: SignShop): SignCalls => ({ poster: (o) => s.poster(o ?? {}), board: (o) => s.board(o ?? {}), flag: (o) => s.flag(o ?? {}), band: (o) => s.band(o ?? {}), mark: (o) => s.mark(o ?? {}), picture: (w) => s.picture(w) })
