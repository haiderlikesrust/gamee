import * as THREE from 'three'
import { Balls } from './balls'
import { Character } from './character'
import { Commander, type CommanderOptions } from './commander'
import { Creature } from './creatures'
import { clamp, dampAngle, shade, TAU, toColor, type ColorLike, type PointLike, type Vec3 } from './math'
import { shared, type SurfaceName } from './materials'
import { Bars, Copies, Route, type RouteOptions } from './path'
import type { Collider } from './physics'
import { pickBox, Pointer, rayBox, type Point } from './pointer'
import { Sculpt } from './sculpt'
import type { Ctx } from './types'
import { Voxels, type VoxelOptions } from './voxels'

// Square and hex grids: cells, occupancy, path finding, ranges, sight, marks and
// pieces that move cell by cell. Columns run to the right (+X), rows toward the
// viewer (+Z), as the commander camera sees it.

/** One field of a board. x, y, z is the middle of its top, so a cell can be used wherever a point is wanted. */
export interface Cell {
  readonly c: number; readonly r: number; readonly i: number
  x: number; y: number; z: number
  /** Nothing can enter it. */
  blocked: boolean
  /** Blocks sight. */
  opaque: boolean
  /** Price of entering it. Default 1. */
  cost: number
  /** What stands here, set by board.put and board.move. */
  piece: any
  /** Yours. */
  data: any
}
export interface FindOptions {
  /** Square boards: also move diagonally. */
  diagonal?: boolean
  /** Decides about every cell, in place of the usual rule (not blocked and no piece). The goal itself may be occupied. */
  pass?: (cell: Cell, from: Cell) => boolean
  /** Biggest step up or down between two cells, in metres. */
  climb?: number
}

const SQ = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]] as const
// Hex rows are shifted by half a cell: neighbours differ between even and odd rows.
const HEX = [[[1, 0], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1]], [[1, 0], [1, 1], [0, 1], [-1, 0], [0, -1], [1, -1]]] as const
const H3 = Math.sqrt(3)

/** The pure part of a board: no drawing, so it can be tested. */
export class Grid {
  readonly cells: Cell[] = []
  readonly hex: boolean
  readonly width: number; readonly depth: number
  private x0: number; private z0: number; private rowStep: number
  private g: Float32Array; private from: Int32Array; private state: Int32Array; private heap: Int32Array; private f: Float32Array; private size = 0; private run = 0
  constructor(readonly cols: number, readonly rows: number, readonly cell = 1, readonly at: Point = { x: 0, y: 0, z: 0 }, kind: 'square' | 'hex' = 'square') {
    if (!(cols > 0 && rows > 0) || cols * rows > 40000) throw new Error('A board needs 1 to 40000 cells')
    this.hex = kind === 'hex'; this.rowStep = this.hex ? (cell * H3) / 2 : cell
    this.width = (cols + (this.hex && rows > 1 ? 0.5 : 0)) * cell; this.depth = this.hex ? this.rowStep * (rows - 1) + (cell * 2) / H3 : rows * cell
    this.x0 = at.x - this.width / 2 + cell / 2; this.z0 = at.z - this.depth / 2 + (this.hex ? cell / H3 : cell / 2)
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) this.cells.push({ c, r, i: this.cells.length, x: this.x0 + (c + (this.hex && r & 1 ? 0.5 : 0)) * cell, y: at.y, z: this.z0 + r * this.rowStep, blocked: false, opaque: false, cost: 1, piece: null, data: null })
    const n = cols * rows
    this.g = new Float32Array(n); this.f = new Float32Array(n); this.from = new Int32Array(n); this.state = new Int32Array(n); this.heap = new Int32Array(n * 8 + 8)
  }
  /** Cell by column and row, or null outside the board. */
  get(c: number, r: number): Cell | null { return c >= 0 && r >= 0 && c < this.cols && r < this.rows ? this.cells[r * this.cols + c]! : null }
  /** Cell that contains a point, or null. */
  cellAt(p: { x: number; z: number }): Cell | null {
    if (!this.hex) return this.get(Math.floor((p.x - this.x0) / this.cell + 0.5), Math.floor((p.z - this.z0) / this.cell + 0.5))
    const r = (p.z - this.z0) / this.rowStep, q = (p.x - this.x0) / this.cell - r / 2
    return this.fromCube(q, r)
  }
  private fromCube(q: number, r: number) {
    const s = -q - r
    let a = Math.round(q), b = Math.round(r)
    const c = Math.round(s), da = Math.abs(a - q), db = Math.abs(b - r), dc = Math.abs(c - s)
    if (da > db && da > dc) a = -b - c; else if (db > dc) b = -a - c
    return this.get(a + ((b - (b & 1)) >> 1), b)
  }
  private cube(c: Cell) { return c.c - ((c.r - (c.r & 1)) >> 1) }
  /** Touching cells: 4 on a square board (8 with diagonal), 6 on a hex board. */
  neighbours(c: Cell, diagonal = false): Cell[] { const out: Cell[] = [], n = this.hex ? 6 : diagonal ? 8 : 4; for (let s = 0; s < n; s++) { const x = this.next(c, s); if (x) out.push(x) } return out }
  /** Neighbour in direction s. Square: right, down, left, up, then diagonals. */
  next(c: Cell, s: number): Cell | null { const d = this.hex ? HEX[c.r & 1 ? 1 : 0]![s]! : SQ[s]!; return this.get(c.c + d[0], c.r + d[1]) }
  /** Steps between two cells on an empty board. */
  distance(a: Cell, b: Cell, diagonal = false) {
    if (this.hex) { const dq = this.cube(a) - this.cube(b), dr = a.r - b.r; return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2 }
    const x = Math.abs(a.c - b.c), z = Math.abs(a.r - b.r)
    return diagonal ? Math.max(x, z) : x + z
  }
  /** Cells from min to max steps away. Round on square boards, so attack ranges look right. */
  range(from: Cell, max: number, o: { min?: number; sight?: boolean } = {}): Cell[] {
    const min = o.min ?? 1
    return this.cells.filter((c) => { const d = this.hex ? this.distance(from, c) : Math.hypot(c.c - from.c, c.r - from.r); return d <= max + 0.35 && d >= min - 1e-6 && (!o.sight || this.sees(from, c)) })
  }
  /** Straight line of cells, both ends included. */
  line(a: Cell, b: Cell): Cell[] {
    const out: Cell[] = [], n = this.hex ? this.distance(a, b) : Math.max(Math.abs(a.c - b.c), Math.abs(a.r - b.r)), qa = this.cube(a), qb = this.cube(b)
    for (let i = 0; i <= n; i++) {
      const t = n ? i / n : 0
      // A tiny nudge picks the same side whenever the line runs between two cells.
      const c = this.hex ? this.fromCube(qa + (qb - qa) * t + 1e-4, a.r + (b.r - a.r) * t + 1e-4) : this.get(Math.round(a.c + (b.c - a.c) * t + 1e-4), Math.round(a.r + (b.r - a.r) * t + 1e-4))
      if (c && c !== out[out.length - 1]) out.push(c)
    }
    return out
  }
  /** Whether nothing opaque stands between two cells. It is the same both ways. */
  sees(a: Cell, b: Cell): boolean { const l = a.i < b.i ? this.line(a, b) : this.line(b, a); for (let i = 1; i < l.length - 1; i++) if (l[i]!.opaque) return false; return true }

  // A binary heap over cell numbers, sorted by f. It never allocates.
  private push(i: number) { const h = this.heap, f = this.f; let k = this.size++; while (k > 0) { const p = (k - 1) >> 1; if (f[h[p]!]! <= f[i]!) break; h[k] = h[p]!; k = p } h[k] = i }
  private pop() {
    const h = this.heap, f = this.f, top = h[0]!, last = h[--this.size]!
    let k = 0
    for (;;) { let j = k * 2 + 1; if (j >= this.size) break; if (j + 1 < this.size && f[h[j + 1]!]! < f[h[j]!]!) j++; if (f[h[j]!]! >= f[last]!) break; h[k] = h[j]!; k = j }
    h[k] = last
    return top
  }
  private search(start: Cell, goal: Cell | null, limit: number, o: FindOptions) {
    const { g, f, from, state, cells } = this, open = ++this.run * 2, done = open + 1, dirs = this.hex ? 6 : o.diagonal ? 8 : 4, out: Cell[] = []
    this.size = 0; g[start.i] = 0; f[start.i] = 0; from[start.i] = -1; state[start.i] = open; this.push(start.i)
    while (this.size) {
      const i = this.pop()
      if (state[i] === done) continue
      state[i] = done
      const c = cells[i]!
      if (c === goal) return out
      if (!goal && c !== start) out.push(c)
      for (let s = 0; s < dirs; s++) {
        const n = this.next(c, s)
        if (!n || state[n.i] === done) continue
        if (!(o.pass ? o.pass(n, c) : !n.blocked && (!n.piece || n === goal))) continue
        if (o.climb !== undefined && Math.abs(n.y - c.y) > o.climb) continue
        // No squeezing between two corners.
        if (!this.hex && s > 3) { const p = this.get(n.c, c.r), q = this.get(c.c, n.r); if (!p || !q || p.blocked || q.blocked) continue }
        const cost = g[i]! + n.cost * (!this.hex && s > 3 ? 1.414 : 1)
        if (cost > limit + 1e-4 || (state[n.i] === open && cost >= g[n.i]! - 1e-6) || this.size >= this.heap.length - 1) continue
        g[n.i] = cost; from[n.i] = i; state[n.i] = open
        f[n.i] = cost + (goal ? this.guess(n, goal, !!o.diagonal) * this.cheapest : 0)
        this.push(n.i)
      }
    }
    return out
  }
  private cheapest = 1
  private guess(a: Cell, b: Cell, diagonal: boolean) { if (this.hex || !diagonal) return this.distance(a, b); const x = Math.abs(a.c - b.c), z = Math.abs(a.r - b.r); return Math.max(x, z) + 0.414 * Math.min(x, z) }
  /** Cheapest way from a to b, without a itself. Empty when there is none. */
  path(a: Cell, b: Cell, o: FindOptions = {}): Cell[] {
    if (a === b) return []
    this.cheapest = Infinity; for (const c of this.cells) if (c.cost < this.cheapest) this.cheapest = Math.max(0, c.cost)
    this.search(a, b, Infinity, o)
    if (this.state[b.i] !== this.run * 2 + 1) return []
    const out: Cell[] = []
    for (let i = b.i; i !== a.i; i = this.from[i]!) out.push(this.cells[i]!)
    return out.reverse()
  }
  /** Every cell that can be reached for at most `points`, nearest first. costOf(cell) tells the price afterwards. */
  reach(from: Cell, points: number, o: FindOptions = {}): Cell[] { return this.search(from, null, points, o) }
  /** Price of a cell from the last reach or path call. */
  costOf(c: Cell) { return this.state[c.i] === this.run * 2 + 1 ? this.g[c.i]! : Infinity }
  /** Cells of a block, with `cell` near its middle. Cells outside the board are null. */
  area(cell: Cell, w = 1, d = 1): (Cell | null)[] { const out: (Cell | null)[] = []; for (let r = 0; r < d; r++) for (let c = 0; c < w; c++) out.push(this.get(cell.c + c - ((w - 1) >> 1), cell.r + r - ((d - 1) >> 1))); return out }
  /** True when a block fits: on the board, not blocked, nothing on it. */
  fits(cell: Cell, w = 1, d = 1) { return this.area(cell, w, d).every((c) => c && !c.blocked && !c.piece) }
}

// ---- Board ------------------------------------------------------------------

export interface BoardOptions {
  cols: number; rows: number
  /** Width of a cell in metres. Default 1. */
  cell?: number
  /** Middle of the underside. */
  at?: Vec3 | Point
  kind?: 'square' | 'hex'
  /** 'tiles' draws soft clay tiles in a tray, 'lines' a thin grid on the ground, 'none' nothing. Default 'tiles'. */
  look?: 'tiles' | 'lines' | 'none'
  /** Tile colours, one or two (checkered). */
  colors?: [ColorLike, ColorLike?]
  surface?: SurfaceName
  /** Raises cells, in metres. */
  height?: (c: number, r: number) => number
  /** Rim around the tiles. Default true for flat boards. */
  frame?: boolean | ColorLike
  /** Shows the cell under the pointer. Default true. */
  hover?: boolean
}
export type MarkStyle = 'fill' | 'ring' | 'dot' | 'cross'
export interface MoveOptions {
  /** Cells per second. Default 5. */
  speed?: number
  /** Height of the hop on every cell. Default 0.35 for objects, 0 for characters. */
  hop?: number
  /** Falls and lands with a small bounce. For pieces that drop into place. */
  drop?: boolean
  /** Turns to where it goes. Default true for characters. */
  face?: boolean
  onStep?: (cell: Cell) => void
  onDone?: () => void
}
type Piece = THREE.Object3D | { object: THREE.Object3D }
const nodeOf = (p: Piece): THREE.Object3D => ((p as THREE.Object3D).isObject3D ? (p as THREE.Object3D) : (p as { object: THREE.Object3D }).object)
interface Standing { thing: any; node: THREE.Object3D; cell: Cell; more: Cell[] | null; actor: Character | Creature | null; yaw: number; size: number; squash: number; keep: boolean }
interface Moving { s: Standing; path: Cell[]; k: number; t: number; from: THREE.Vector3; o: MoveOptions; speed: number; hop: number }

const STYLES: Record<MarkStyle, number> = { fill: 0, ring: 1, dot: 2, cross: 3 }
const MARK_VERT = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
attribute vec3 aAt; attribute vec4 aColor, aLook; attribute vec2 aTilt; uniform float uCell; varying vec2 vP; varying vec4 vC, vL;
void main(){
  vec3 p = vec3(aAt.x + position.x * uCell * .62, aAt.y, aAt.z + position.z * uCell * .62);
  p.y += dot(aTilt, vec2(position.x, position.z) * uCell * .62);
  vP = position.xz * .62; vC = aColor; vL = aLook;
  vec4 mvPosition = viewMatrix * vec4(p, 1.); mvPosition.xyz *= .9985;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`
// Distances are shares of a cell. A set of cells is drawn as one shape: the border only shows where the neighbour is not in the set.
const MARK_FRAG = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform float uTime, uHex; varying vec2 vP; varying vec4 vC, vL;
float bit(float i){ return mod(floor(floor(vL.y + .5) / exp2(i)), 2.); }
void main(){
  vec2 p = vP; float w = fwidth(p.x) + fwidth(p.y), inside, a = 0.;
  float style = floor(vL.x + .5), pulse = 1. - vL.z * (.5 + .5 * sin(uTime * 4.)) * .45;
  float open_ = 9.;
  if (uHex > .5) {
    inside = 9.;
    for (int i = 0; i < 6; i++) { float t = float(i) * 1.0471976; float d = .5 - dot(p, vec2(cos(t), sin(t))); inside = min(inside, d); if (bit(float(i)) < .5) open_ = min(open_, d); }
  } else {
    vec4 d = vec4(.5 - p.x, .5 - p.y, .5 + p.x, .5 + p.y); inside = min(min(d.x, d.y), min(d.z, d.w));
    for (int i = 0; i < 4; i++) if (bit(float(i)) < .5) open_ = min(open_, d[i]);
    // Round the corner where two open sides meet.
    vec2 q = abs(p) - .3; bool rx = p.x > 0. ? bit(0.) < .5 : bit(2.) < .5, ry = p.y > 0. ? bit(1.) < .5 : bit(3.) < .5;
    if (rx && ry && q.x > 0. && q.y > 0.) open_ = .2 - length(q);
  }
  float edge = open_ - .035, cover = smoothstep(-w, w, inside + .001) * smoothstep(-w, w, edge);
  if (style < .5) a = cover * mix(.46, 1., 1. - smoothstep(.045, .045 + w, edge));
  else if (style < 1.5) a = cover * (1. - smoothstep(.07, .07 + w, edge));
  else if (style < 2.5) a = 1. - smoothstep(.13 - w, .13 + w, length(p));
  else { vec2 r = abs(mat2(.7071, -.7071, .7071, .7071) * p); float x = min(max(r.x - .27, r.y - .055), max(r.y - .27, r.x - .055)); a = max(1. - smoothstep(-w, w, x), cover * .3); }
  a *= vC.a * pulse; if (a < .01) discard;
  gl_FragColor = vec4(vC.rgb, a);
  #include <fog_fragment>
}`

const V = new THREE.Vector3(), V2 = new THREE.Vector3(), WHITE = new THREE.Color(1, 1, 1)

export class Board extends Grid {
  /** Cell under the pointer. A piece that stands on a cell counts as its cell. */
  hover: Cell | null = null
  /** Cell that was tapped in this update, or null. */
  tapped: Cell | null = null
  /** Set in the update in which a press is dragged to a neighbour: for swapping gems. */
  swiped: { from: Cell; to: Cell } | null = null
  /** Cell where the current press began. */
  pressed: Cell | null = null
  /** Width of the rim, so the camera can fit it too. */
  rim = 0
  /** false ignores the pointer, for example while the other side plays. */
  enabled = true
  private sets = new Map<string, { cells: readonly Cell[]; color: THREE.Color; style: number; alpha: number; pulse: number }>(); private dirty = true
  private pieces = new Map<any, Standing>(); private moves: Moving[] = []
  private marks: THREE.Mesh; private room = 0; private tray: THREE.Group | null = null; private tiles: THREE.Mesh | null = null; private perTile = 0; private colliders: Collider[] = []; private slopes: Float32Array | null = null
  private raise: number; private inSet: Uint8Array; private cursor = false; private showHover: boolean; private hoverWas: Cell | null = null

  constructor(private ctx: Ctx, private pointer: Pointer, o: BoardOptions) {
    const at = o.at ? (Array.isArray(o.at) ? { x: o.at[0], y: o.at[1], z: o.at[2] } : (o.at as Point)) : { x: 0, y: 0, z: 0 }, look = o.look ?? 'tiles'
    super(o.cols, o.rows, o.cell ?? 1, at, o.kind)
    // Without tiles a dirt path may cross the cells, and marks have to clear it.
    this.raise = look === 'tiles' ? 0.02 : 0.065
    this.showHover = o.hover ?? true; this.inSet = new Uint8Array(this.cells.length)
    if (look === 'tiles') this.build(o)
    else {
      // The grid lies on whatever is there.
      this.slopes = new Float32Array(this.cells.length * 2)
      for (const c of this.cells) {
        const y = ctx.physics.groundAt(c.x, c.z)
        if (y > -Infinity) c.y = y
        const e = this.cell * 0.4, h = (dx: number, dz: number) => { const k = ctx.physics.groundAt(c.x + dx, c.z + dz, c.y + this.cell * 0.6); return k > c.y - this.cell ? k : c.y }
        this.slopes[c.i * 2] = (h(e, 0) - h(-e, 0)) / (2 * e); this.slopes[c.i * 2 + 1] = (h(0, e) - h(0, -e)) / (2 * e)
      }
    }
    this.marks = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ vertexShader: MARK_VERT, fragmentShader: MARK_FRAG, transparent: true, depthWrite: false, fog: true, uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: shared.time, uHex: { value: this.hex ? 1 : 0 }, uCell: { value: this.cell } } }))
    this.marks.frustumCulled = false; this.marks.renderOrder = 4; this.marks.visible = false
    ctx.scene.add(this.marks)
    if (look === 'lines') this.mark('_grid', this.cells.map((c) => c), { color: '#ffffff', style: 'ring', alpha: 0.3 })
  }

  // ---- Marks ------------------------------------------------------------------

  /** Shows a set of cells until the next call with the same name. null takes it away. */
  mark(name: string, cells: Cell | readonly (Cell | null)[] | null, o: { color?: ColorLike; style?: MarkStyle; alpha?: number; pulse?: boolean } = {}) {
    const list = cells === null ? [] : Array.isArray(cells) ? (cells as (Cell | null)[]).filter((c): c is Cell => c !== null) : [cells as Cell]
    this.dirty = true
    if (!list.length) { this.sets.delete(name); return this }
    this.sets.set(name, { cells: list, color: toColor(o.color ?? this.ctx.theme.accent).multiplyScalar(name === '_grid' ? 1 : 1.25), style: STYLES[o.style ?? 'fill'], alpha: o.alpha ?? 0.9, pulse: o.pulse ? 1 : 0 })
    return this
  }
  /** Takes all marks away. */
  clearMarks() { const g = this.sets.get('_grid'); this.sets.clear(); if (g) this.sets.set('_grid', g); this.dirty = true; return this }
  /** Shows where a block of cells would go, green or red, and returns whether it fits. ok adds your own rule. null hides it. */
  preview(cell: Cell | null, size: [number, number] = [1, 1], ok?: (cells: Cell[]) => boolean): boolean {
    if (!cell) { if (this.sets.has('_preview')) this.mark('_preview', null); return false }
    const cells = this.area(cell, size[0], size[1]).filter((c): c is Cell => c !== null), good = this.fits(cell, size[0], size[1]) && (ok?.(cells) ?? true)
    this.mark('_preview', cells, { color: good ? '#2fd673' : '#ff4436', style: good ? 'fill' : 'cross' })
    return good
  }
  private drawMarks() {
    this.dirty = false
    let n = 0
    for (const s of this.sets.values()) n += s.cells.length
    this.marks.visible = n > 0
    if (!n) return
    let g = this.marks.geometry as THREE.InstancedBufferGeometry
    if (n > this.room) {
      g.dispose(); this.room = Math.max(32, Math.ceil(n * 1.5)); g = new THREE.InstancedBufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], 3)); g.setIndex([0, 2, 1, 0, 3, 2])
      for (const [k, size] of [['aAt', 3], ['aColor', 4], ['aLook', 4], ['aTilt', 2]] as const) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(this.room * size), size).setUsage(THREE.DynamicDrawUsage))
      this.marks.geometry = g
    }
    const arr = (k: string) => (g.getAttribute(k) as THREE.InstancedBufferAttribute).array as Float32Array, at = arr('aAt'), col = arr('aColor'), look = arr('aLook'), tilt = arr('aTilt'), sides = this.hex ? 6 : 4, off = this.raise + this.cell * 0.012
    let k = 0, layer = 0
    for (const [name, s] of this.sets) {
      this.inSet.fill(0); for (const c of s.cells) this.inSet[c.i] = 1
      layer++
      for (const c of s.cells) {
        let bits = 0
        // Cells of a grid and of different heights keep their own border.
        if (name !== '_grid') for (let d = 0; d < sides; d++) { const m = this.next(c, d); if (m && this.inSet[m.i] && Math.abs(m.y - c.y) < 0.05) bits |= 1 << d }
        at[k * 3] = c.x; at[k * 3 + 1] = c.y + off + layer * 0.002; at[k * 3 + 2] = c.z
        col[k * 4] = s.color.r; col[k * 4 + 1] = s.color.g; col[k * 4 + 2] = s.color.b; col[k * 4 + 3] = s.alpha
        look[k * 4] = s.style; look[k * 4 + 1] = bits; look[k * 4 + 2] = s.pulse; look[k * 4 + 3] = 0
        tilt[k * 2] = this.slopes ? this.slopes[c.i * 2]! : 0; tilt[k * 2 + 1] = this.slopes ? this.slopes[c.i * 2 + 1]! : 0
        k++
      }
    }
    g.instanceCount = n
    for (const x of ['aAt', 'aColor', 'aLook', 'aTilt']) g.getAttribute(x).needsUpdate = true
  }

  // ---- Pieces -----------------------------------------------------------------

  /** Puts a piece on a cell at once. The board then moves, turns and animates it. size: how many cells it covers. */
  put<T extends Piece>(thing: T, cell: Cell, o: { turn?: number; size?: [number, number] } = {}): T {
    this.lift(thing)
    const node = nodeOf(thing), more = o.size && (o.size[0] > 1 || o.size[1] > 1) ? this.area(cell, o.size[0], o.size[1]).filter((c): c is Cell => c !== null) : null, actor = thing instanceof Character || thing instanceof Creature ? thing : null
    const s: Standing = { thing, node, cell, more, actor, yaw: o.turn ?? node.rotation.y, size: node.scale.x || 1, squash: 0, keep: !this.ctx.run.active }
    this.pieces.set(thing, s); for (const c of more ?? [cell]) c.piece = thing
    if (!node.parent && !('isCopy' in node)) this.ctx.scene.add(node)
    // Turning past a quarter is only safe with this order once the engine blends the object.
    node.rotation.reorder('YXZ'); this.ctx.smooth(node)
    let x = cell.x, z = cell.z
    if (more) { x = z = 0; for (const c of more) { x += c.x / more.length; z += c.z / more.length } }
    node.position.set(x, cell.y, z); node.rotation.y = s.yaw
    return thing
  }
  /** Cell a piece stands on. */
  cellOf(thing: any): Cell | null { return this.pieces.get(thing)?.cell ?? null }
  /** Frees the cell but leaves the object in the scene. */
  lift(thing: any) {
    const s = this.pieces.get(thing)
    if (!s) return
    for (const c of s.more ?? [s.cell]) if (c.piece === thing) c.piece = null
    this.pieces.delete(thing); this.moves = this.moves.filter((m) => m.s !== s)
  }
  /** Takes a piece off the board and out of the scene. */
  take(thing: any) {
    const s = this.pieces.get(thing)
    this.lift(thing)
    const node = s?.node ?? nodeOf(thing)
    if (thing.dispose) thing.dispose()
    node.removeFromParent()
  }
  /** Moves a piece to a cell, or along a path cell by cell. It takes the last cell at once, so nothing else goes there. */
  move(thing: any, to: Cell | readonly Cell[], o: MoveOptions = {}) {
    const s = this.pieces.get(thing), path = Array.isArray(to) ? [...(to as Cell[])] : [to as Cell]
    if (!s) throw new Error('board.move: this piece is not on the board. Use board.put first.')
    if (!path.length) { o.onDone?.(); return }
    this.moves = this.moves.filter((m) => m.s !== s)
    if (s.cell.piece === thing) s.cell.piece = null
    s.cell = path[path.length - 1]!; s.cell.piece = thing
    this.moves.push({ s, path, k: 0, t: 0, from: s.node.position.clone(), o, speed: o.speed ?? 5, hop: o.hop ?? (s.actor || o.drop ? 0 : 0.35) })
  }
  /** True while any piece is on its way. */
  get busy() { return this.moves.length > 0 }
  isMoving(thing: any) { return this.moves.some((m) => m.s.thing === thing) }
  /** Changes the colour of a tile. null brings the first colour back. */
  paint(cell: Cell, color: ColorLike | null) {
    if (!this.tiles) return this
    const a = this.tiles.geometry.getAttribute('color'), k = color === null ? this.base(cell) : toColor(color), n = this.perTile
    for (let j = 0; j < n; j++) { const s = j < n / 5 ? 0.62 : 1; a.setXYZ(cell.i * n + j, k.r * s, k.g * s, k.b * s) }
    a.needsUpdate = true
    return this
  }

  // ---- Per step ---------------------------------------------------------------

  /** Called by the engine each update. */
  step(dt: number) {
    const p = this.pointer, { input } = this.ctx
    this.tapped = this.swiped = null
    this.hover = this.enabled ? this.under() : null
    // Without a movable camera the arrow keys walk over the cells and Space taps.
    if (this.enabled && this.keys) {
      const dx = (input.pressed('right') ? 1 : 0) - (input.pressed('left') ? 1 : 0), dz = (input.pressed('down') ? 1 : 0) - (input.pressed('up') ? 1 : 0)
      if ((dx || dz) && (p.kind !== 'pad' || !p.cursor)) { const h = this.at_ ?? this.get(this.cols >> 1, this.rows >> 1)!; this.at_ = this.cursor ? this.get(h.c + dx, h.r + dz) ?? h : this.hover ?? h; this.cursor = true; this.last.copy(p.live) }
      if (this.cursor && (this.last.distanceTo(p.live) > 4 || p.down)) this.cursor = false
      if (this.cursor) { this.hover = this.at_; if (this.at_ && (dx || dz)) this.onWalk?.(this.at_); if (input.pressed('jump')) this.tapped = this.at_ }
    }
    if (p.pressed) this.pressed = this.hover
    if (p.tapped && this.enabled) this.tapped = this.hover
    if (this.pressed && p.dragging && !this.swept && this.hover && this.hover !== this.pressed) {
      const a = this.pressed, dx = this.hover.x - a.x, dz = this.hover.z - a.z
      let best: Cell | null = null, d = -Infinity
      for (const n of this.neighbours(a)) { const k = (n.x - a.x) * dx + (n.z - a.z) * dz; if (k > d) { d = k; best = n } }
      if (best) { this.swiped = { from: a, to: best }; this.swept = true }
    }
    if (!p.down) { this.swept = false; if (!p.released) this.pressed = null }
    if (this.hover !== this.hoverWas) { this.hoverWas = this.hover; if (this.showHover) this.mark('_hover', this.hover, { color: '#ffffff', style: 'ring', alpha: 0.95 }) }
    for (let i = this.moves.length - 1; i >= 0; i--) this.advance(this.moves[i]!, dt)
    for (const s of this.pieces.values()) {
      if (s.squash > 0) { s.squash = Math.max(0, s.squash - dt * 6); const k = Math.sin(s.squash * Math.PI) * 0.2 * s.squash; s.node.scale.set(s.size * (1 + k * 0.6), s.size * (1 - k), s.size * (1 + k * 0.6)) }
      if (s.actor) { if (!this.isMoving(s.thing)) s.actor.move(0, 0); s.actor.update(dt) }
    }
  }
  private at_: Cell | null = null; private last = new THREE.Vector2(); private swept = false
  /** Set by the engine: whether arrow keys choose cells. */
  keys = true
  /** Set by the engine: hears of each cell the keys went to. */
  onWalk: ((cell: Cell) => void) | null = null

  private under(): Cell | null {
    const p = this.pointer
    if (!p.present) return null
    let best: Cell | null = null, near = Infinity
    for (const s of this.pieces.values()) {
      if (p.grabbed?.object === s.node) continue
      const size = s.actor ? actorBox.set(V.set(-s.actor.radius, 0, -s.actor.radius), V2.set(s.actor.radius, s.actor.height, s.actor.radius)) : pickBox(s.node)
      if ('isCopy' in s.node) { s.node.updateMatrix(); s.node.matrixWorld.copy(s.node.matrix) } else s.node.updateWorldMatrix(true, false)
      const d = rayBox(p.ray, s.node.matrixWorld, size)
      if (d < near) { near = d; best = s.cell }
    }
    const o = p.ray.origin, d = p.ray.direction
    if (d.y > -1e-3) return best
    // Walk down the ray and stop at the first cell whose top it meets.
    let hi = -Infinity, lo = Infinity
    for (const c of this.cells) { if (c.y > hi) hi = c.y; if (c.y < lo) lo = c.y }
    const t0 = Math.max(0, (hi - o.y) / d.y), t1 = (lo - o.y) / d.y, n = hi - lo < 0.01 ? 0 : Math.min(300, Math.ceil(((t1 - t0) * Math.hypot(d.x, d.z)) / (this.cell * 0.2)) + 1)
    for (let i = 0; i <= n; i++) { const t = n ? t0 + ((t1 - t0) * i) / n : t1; if (t > near) return best; const c = this.cellAt(V.copy(o).addScaledVector(d, t)); if (c && V.y <= c.y + 0.02) return c }
    return best
  }

  private advance(m: Moving, dt: number) {
    const { s, o } = m, to = m.path[m.k]!, p = s.node.position, solo = m.path.length === 1, dist = Math.hypot(to.x - m.from.x, to.z - m.from.z), high = Math.abs(to.y - m.from.y)
    m.t += (dt * m.speed * this.cell) / Math.max(this.cell * 0.5, dist, o.drop ? high : 0)
    const t = clamp(m.t), e = o.drop ? t * t : solo || m.hop ? t * t * (3 - 2 * t) : t
    p.set(m.from.x + (to.x - m.from.x) * e, m.from.y + (to.y - m.from.y) * e + Math.sin(Math.PI * t) * m.hop, m.from.z + (to.z - m.from.z) * e)
    if ((o.face ?? !!s.actor) && dist > 0.01) { s.yaw = dampAngle(s.yaw, Math.atan2(to.x - m.from.x, to.z - m.from.z), 14, dt); s.node.rotation.y = s.yaw }
    if (s.actor) { const v = m.speed * this.cell / (dist || 1); s.actor.move((to.x - m.from.x) * v, (to.z - m.from.z) * v) }
    if (t < 1) return
    p.set(to.x, to.y, to.z); m.from.copy(p); m.t = 0; m.k++
    if (m.hop || o.drop) { s.squash = 1; if (m.hop) this.ctx.audio.play('step', { at: p, volume: 0.7 }) }
    o.onStep?.(to)
    if (m.k < m.path.length) return
    const i = this.moves.indexOf(m)
    if (i >= 0) this.moves.splice(i, 1)
    o.onDone?.()
  }

  // ---- Looks ------------------------------------------------------------------

  private tones: [THREE.Color, THREE.Color] = [WHITE, WHITE]
  private base(c: Cell) { return this.tones[this.hex ? 0 : (c.c + c.r) & 1]! }
  private build(o: BoardOptions) {
    const { theme, physics } = this.ctx, one = toColor(o.colors?.[0] ?? theme.secondary), two = o.colors ? toColor(o.colors[1] ?? o.colors[0]) : shade(one, -0.09), k = this.cell, thick = 0.16 * k, base = this.at.y, name = o.surface ?? 'plain', raised = !!o.height
    this.tones = [one, two]
    for (const c of this.cells) c.y = base + thick + 0.08 * k + (o.height?.(c.c, c.r) ?? 0)
    const sides = this.hex ? 6 : 4, per = this.hex ? 2 : 3, R = this.hex ? (k * 0.965) / H3 : k * 0.482, round = k * (this.hex ? 0.1 : 0.13), ring: [number, number, number, number][] = []
    // Outline of one tile with rounded corners: point and outward direction.
    for (let i = 0; i < sides; i++) { const a = this.hex ? (i / 6) * TAU : Math.PI / 4 + (i / 4) * TAU, reach = this.hex ? R - round * 1.155 : (R - round) * Math.SQRT2, cx = Math.sin(a) * reach, cz = Math.cos(a) * reach, span = Math.PI / sides; for (let j = 0; j < per; j++) { const b = a - span + (j / (per - 1)) * span * 2; ring.push([cx + Math.sin(b) * round, cz + Math.cos(b) * round, Math.sin(b), Math.cos(b)]) } }
    const m = ring.length, bevel = 0.045 * k, rows: [number, number, number, number][] = [[0, -1, 1, 0], [0, -bevel, 1, 0], [bevel * 0.3, -bevel * 0.3, 0.7, 0.7], [bevel, 0, 0.05, 1], [round + 0.02, 0, 0, 1]], pos: number[] = [], nor: number[] = [], idx: number[] = []
    for (const c of this.cells) {
      const b = pos.length / 3, y = c.y, foot = base + 0.02
      for (const [inset, dy, side, up] of rows) for (const [x, z, nx, nz] of ring) { pos.push(c.x + x - nx * inset, dy === -1 ? foot : y + dy, c.z + z - nz * inset); nor.push(nx * side, up, nz * side) }
      for (let r = 0; r < rows.length - 1; r++) for (let j = 0; j < m; j++) { const p = b + r * m + j, q = b + r * m + ((j + 1) % m); idx.push(p, q, q + m, p, q + m, p + m) }
      const top = b + (rows.length - 1) * m
      for (let j = 1; j < m - 1; j++) idx.push(top, top + j, top + j + 1)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx)
    const s = new Sculpt(); s.geometry(g, { surface: name, shade: 0, rough: 0.8 }); g.dispose()
    if (o.frame !== false) {
      const w = this.width, d = this.depth, rim = 0.34 * k, col = typeof o.frame === 'object' || typeof o.frame === 'string' || typeof o.frame === 'number' ? o.frame : theme.primary, h = (this.rim = rim * 1.2, thick + 0.08 * k), tall = raised ? h * 0.6 : h + 0.1 * k
      s.box([w + rim * 0.6, h * 0.55, d + rim * 0.6], { at: [this.at.x, base + h * 0.275, this.at.z], color: shade(one, -0.62), round: 0.02, shade: 0 })
      s.mirror((q) => { s.box([rim, tall, d + rim * 2.3], { at: [this.at.x + q * (w / 2 + rim * 0.62), base + tall / 2, this.at.z], color: col, round: Math.min(rim, tall) * 0.42, seg: 3 }); s.box([w + rim * 2.3, tall, rim], { at: [this.at.x, base + tall / 2, this.at.z + q * (d / 2 + rim * 0.62)], color: col, round: Math.min(rim, tall) * 0.42, seg: 3 }) })
    }
    this.tray = s.mesh()
    this.tiles = this.tray.children.find((x) => (x as THREE.Mesh).geometry.getAttribute('position').count >= pos.length / 3) as THREE.Mesh
    this.perTile = m * rows.length
    for (const c of this.cells) this.paint(c, null)
    this.ctx.scene.add(this.tray)
    if (raised) for (const c of this.cells) this.colliders.push(physics.add({ at: [c.x, base, c.z], size: [k, c.y - base, k] }))
    else this.colliders.push(physics.add({ at: [this.at.x, base, this.at.z], size: [this.width, thick + 0.08 * k, this.depth] }))
  }

  /** Called by the engine for every drawn frame. */
  frame() { if (this.dirty) this.drawMarks() }
  /** Takes pieces and marks of the last run away. */
  warm(on: boolean) { if (on) this.marks.visible = true; else this.dirty = true }
  reset() { for (const s of [...this.pieces.values()]) if (!s.keep) this.take(s.thing); this.moves.length = 0; this.clearMarks(); this.enabled = true; this.hover = this.tapped = this.pressed = this.hoverWas = this.at_ = null; this.cursor = false }
  dispose() {
    for (const s of [...this.pieces.values()]) this.take(s.thing)
    this.marks.removeFromParent(); this.marks.geometry.dispose(); (this.marks.material as THREE.Material).dispose()
    this.tray?.removeFromParent(); this.tray?.traverse((m) => (m as THREE.Mesh).geometry?.dispose())
    for (const c of this.colliders) c.remove()
  }
}
const actorBox = new THREE.Box3()

// ---- Kit --------------------------------------------------------------------

/** What this part adds to ctx. */
export interface BoardCtx {
  /** Mouse, finger and gamepad cursor: what is under it, taps and drags. */
  readonly pointer: Pointer
  /** Rolling and bouncing balls, goals, holes and pins. */
  readonly balls: Balls
  /** Camera above the field. */
  commander(o?: CommanderOptions): Commander
  /** Square or hex grid. */
  board(o: BoardOptions): Board
  /** Route with walkers for tower defence. */
  path(points: readonly (Vec3 | Point)[], o?: RouteOptions): Route
  /** Many copies of one model in one draw call. */
  copies(draw: (s: Sculpt) => void, o?: { max?: number; shadow?: boolean }): Copies
  /** World made of blocks. */
  voxels(o?: VoxelOptions): Voxels
  /** Small bar at a point, for health above a head. Call it every update to keep it. */
  barOver(at: PointLike, fill: number, o?: { color?: ColorLike; width?: number }): void
}

interface Part { warm?(on: boolean): void; step?(dt: number): void; before?(): void; frame?(alpha: number): void; reset?(): void; dispose(): void }

/** Creates the parts when a game first asks for them, updates them and cleans up between runs. */
export class BoardKit {
  private parts: { part: Part; keep: boolean }[] = []; private camera: Commander | null = null
  private pointer_: Pointer | null = null; private balls_: Balls | null = null; private bars_: Bars | null = null; private trial: Copies | null = null; private first: THREE.Group | null = null; private drawn = 0
  constructor(private ctx: Ctx, root: HTMLElement) {
    const kit = this, pointer = () => (this.pointer_ ??= new Pointer(ctx, ctx.renderer.canvas, root)), bars = () => (this.bars_ ??= new Bars(ctx.scene)), copies = (draw: (s: Sculpt) => void, o?: { max?: number; shadow?: boolean }) => new Copies(ctx, draw, o)
    const api: Omit<BoardCtx, 'pointer' | 'balls'> = {
      commander: (o) => { this.camera?.dispose(); return (this.camera = new Commander(ctx, pointer(), o)) },
      board: (o) => this.own(new Board(ctx, pointer(), o)),
      path: (points, o) => this.own(new Route(ctx, bars(), (draw) => this.own(copies(draw)), points, o)),
      copies: (draw, o) => this.own(copies(draw, o)),
      voxels: (o) => { pointer(); return this.own(new Voxels(ctx, o)) },
      barOver: (at, fill, o) => bars().add(at, fill, o),
    }
    Object.assign(ctx, api)
    Object.defineProperty(ctx, 'pointer', { get: pointer, enumerable: true })
    Object.defineProperty(ctx, 'balls', { get: () => (kit.balls_ ??= new Balls(ctx, pointer)), enumerable: true })
  }
  private own<T extends Part>(part: T): T {
    const end = part.dispose.bind(part)
    this.parts.push({ part, keep: !this.ctx.run.active })
    // A game may take a part away by itself before the run is over.
    part.dispose = () => { this.parts = this.parts.filter((p) => p.part !== part); end() }
    return part
  }
  /** On the title and behind the result the game moves its own things. Bars are asked for anew each time. */
  rest() { this.bars_?.begin() }
  private show = (cell: Cell) => this.camera?.show(cell)
  /** Before the game's update. */
  step(dt: number) {
    this.bars_?.begin(); this.pointer_?.step(dt); this.camera?.step(dt)
    const cam = this.camera, table = !cam?.enabled || cam.fixed || !cam.pan || cam.keys === 'cells'
    for (const { part } of this.parts) { part.before?.(); if (part instanceof Board) { part.keys = table && !this.ctx.player; part.onWalk = cam?.keys === 'cells' ? this.show : null } }
    for (let i = 0; i < this.parts.length; i++) this.parts[i]!.part.step?.(dt)
    this.balls_?.step(dt)
  }
  /**
   * Draws what is still hidden once behind the title: cell marks, bars, cracks,
   * copies, outlines. A shader that is built in the middle of a run stalls the picture.
   */
  private warm() {
    if (this.drawn > 2 || this.ctx.run.active || !(this.parts.length || this.balls_)) return
    const on = ++this.drawn < 3
    if (on && !this.trial) { this.trial = new Copies(this.ctx, (s) => s.ball(0.1), { max: 1 }); this.bars_ ??= new Bars(this.ctx.scene); const m = (this.first = new Sculpt().ball(0.1).mesh()); m.scale.setScalar(0); m.children[0]!.frustumCulled = false; this.ctx.scene.add(m) }
    this.bars_?.warm(on); this.pointer_?.warm(on)
    for (const { part } of this.parts) part.warm?.(on)
    if (!on) { this.trial?.dispose(); this.trial = null; if (this.first) { this.first.removeFromParent(); this.first.traverse((m) => (m as THREE.Mesh).geometry?.dispose()); this.first = null } }
  }
  /** For every drawn frame, after the controller placed the camera. */
  frame(dt: number, alpha: number, playing: boolean) {
    if (playing) this.camera?.frame(dt)
    this.pointer_?.frame(); this.bars_?.frame()
    for (let i = 0; i < this.parts.length; i++) this.parts[i]!.part.frame?.(alpha)
    this.balls_?.frame(alpha, dt); this.warm()
  }
  /** Before a new run. What was made in setup stays. */
  clear() {
    this.camera?.dispose(); this.camera = null
    const old = this.parts
    this.parts = old.filter((p) => p.keep)
    for (const p of old) if (p.keep) p.part.reset?.(); else p.part.dispose()
    this.balls_?.clear(); this.bars_?.begin(); this.pointer_?.clear()
  }
}
