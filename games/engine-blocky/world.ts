import * as THREE from 'three'
import { tape } from '../engine/tape'
import { clamp, damp, type ColorLike, type PointLike, Rng, toVec, type Vec3 } from '../engine/math'
import { textureLoads } from '../engine/materials'
import type { Collider } from '../engine/physics'
import { FirstPerson } from '../engine/players'
import type { Ctx } from '../engine/types'
import { Blocks, type Block, type BlockOptions, type Sound } from './blocks'
import { BlockPhysics, shapeOf, type CellHit } from './collide'
import { Feel } from './feel'
import { BIOMES, emptyLand, makeLand, type Biome, type Land, type LandOptions } from './generate'
import { glow, useWorld } from './life'
import { Light } from './light'
import { cubeGeometry, FLIMSY, Matter } from './matter'
import { DIRS, WorldMesh } from './mesh'
import { BlockNav, route, type DigCost } from './nav'
import { packWorld, unpackWorld } from './pack'
import { attach } from './part'
import { BlockScreen } from './screen'
import { looseMaterial, type LooseMaterial } from './shade'
import type { WorldShare } from './together'
import { CRACKS, itemPaint, Pen, pixels, tiles } from './textures'

// The world of blocks: one object that a game reads, digs and builds in. It does
// what ctx.voxels does and adds light, regions, caves, water and falling sand.

export interface BlockHit {
  /** Block that was hit. */
  x: number; y: number; z: number
  name: string
  /** Free cell in front of the side that was hit. */
  nx: number; ny: number; nz: number
  distance: number
  point: THREE.Vector3
}
export interface BlockWorldOptions extends LandOptions {
  /** Blocks: [width, height, depth]. Default [160, 64, 160]. */
  size?: [number, number, number]
  /** Middle of the underside. Default [0, 0, 0]. */
  at?: Vec3
  /** Same number, same land. Default 7. */
  seed?: number
  /** 'island' (default) has all regions, 'flat' is a calm green island, 'empty' has nothing but the bottom. */
  land?: 'island' | 'flat' | 'empty'
  /** Height of the sea in blocks. 0 is dry. Default 24, or 0 with your own generate. */
  sea?: number
  /** Your own land: the block of every cell, or null for air. */
  generate?: (x: number, y: number, z: number) => string | null | undefined
  /** Your own blocks by name, or new values for ready ones: { ruby_ore: { color: '#e03050', pattern: 'ore' } }. */
  palette?: Record<string, BlockOptions | ColorLike>
  /** Main colours of the ready pictures: { grass: '#8fbf4a', water: '#1f9f8f' }. */
  colors?: Record<string, ColorLike>
  /** Invisible walls around the world. Default true. */
  walls?: boolean
  /** Mobs hop up single blocks by themselves, and on phones the player too. Default true. */
  hop?: boolean
  /** Mobs find their way around walls and through caves. Default true. */
  nav?: boolean
  /** Keeps what players built when a new run starts. Default false: every run gets the fresh world. */
  keep?: boolean
  /** Seconds a player can stay under water. Default 16, 0 is for ever. */
  breath?: number
}
export interface SpotOptions { /** How many. Default 1. */ count?: number; /** Around this point. Default the player. */ near?: PointLike; /** Distance in metres. Default 12 to 40. */ min?: number; max?: number; /** Only where it is dark (true) or bright (false). */ dark?: boolean; /** Only in caves (true) or under the open sky (false). */ cave?: boolean; biome?: Biome | readonly Biome[]; /** Free cells above the ground. Default 2. */ room?: number }

const dir = new THREE.Vector3(), eye = new THREE.Vector3(), tmp = new THREE.Vector3(), spot = new THREE.Vector3()
const FACTOR: Record<string, number> = { wood: 2.2, stone: 3.2, iron: 4.6, opal: 6.4, copper: 3.8 }
/** How much slower stone and ore give way to anything but a pick. */
const NO_PICK = 3
const now = () => tape.real()

export class BlockWorld {
  readonly size: readonly [number, number, number]
  private readonly seed: number
  /** Height of the sea in blocks. */
  get sea() { return this.land.sea }
  /** Edge of a block. Always one metre. */
  readonly cell = 1
  readonly blocks: Blocks
  /** Called after a block changed. null is air. */
  onChange: ((x: number, y: number, z: number, now: string | null, was: string | null) => void) | null = null
  /** Block the player looks at. Set by aim, dig, build and use. */
  aimed: BlockHit | null = null
  /** Name of the thing in the hand. The right tool digs faster. blockHand sets it. */
  tool: string | null = null
  /** Light of the thing in the hand, 0 to 15. A torch in the hand lights the way. blockHand sets it. */
  carried = 0
  /** What hurt the player last: the kind of a creature, the name of a block, or what the game writes here, like 'fall'. For the words at the end. */
  hurtBy: string | null = null
  /** Set by shareWorld(): whatever is dug and built here then goes to all others too. */
  link: WorldShare | null = null
  /** Swimming, breath and the view of the player. feel.breath can change during a run. */
  readonly feel: Feel
  /** Markers and messages of this look. screen.tell(text) puts one line under the middle of the view. */
  readonly screen: BlockScreen
  /** A good place to begin: open grass, looking at the mountain. */
  readonly start: { at: THREE.Vector3; yaw: number }
  /** Places worth a visit: cave, hall, den, tower, gate, ring, lake. Only those this land has. */
  readonly places: Record<string, THREE.Vector3> = {}
  /** Milliseconds: making the land, its light, all shapes, and the last change of a block. */
  readonly times = { land: 0, light: 0, shapes: 0, change: 0 }
  /** For blockHand and other parts of the look. */
  readonly tiles: { value: THREE.Texture | null }
  readonly origin = new THREE.Vector3()

  private land: Land; private light: Light; private mesh: WorldMesh; private matter: Matter; private solids: BlockPhysics; private nav: BlockNav | null = null
  private fresh: Uint8Array; private firstMeta: Uint8Array; private grown: Uint8Array; private begun = false
  private changed: number[] = []; private was: number[] = []
  private walls: Collider[] = []; private floor: Collider; private group = new THREE.Group()
  /** Parts of 16 by 16 by 16 cells in which something is not as it was made. pack() looks at nothing else. */
  private worked = new Set<number>()
  private outline: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; private thin = { value: 1 }; private crack: THREE.Mesh; private crackLooks: THREE.MeshBasicMaterial[]
  private digging = -1; private dug = 0; private showFor = 0; private tapT = 0
  private sample: THREE.Mesh<THREE.BufferGeometry, LooseMaterial> | null = null
  private hits: BlockHit = { x: 0, y: 0, z: 0, name: '', nx: 0, ny: 0, nz: 0, distance: 0, point: new THREE.Vector3() }
  private glowing = { sky: 1, block: 0 }

  constructor(private ctx: Ctx, private o: BlockWorldOptions = {}) {
    const [w, h, d] = (this.size = (o.size ?? [160, 64, 160]).map((v) => Math.max(8, Math.round(v))) as [number, number, number]), { physics } = ctx, begin = now()
    if (w > 256 || h > 128 || d > 256) throw new Error('blockWorld: at most 256 by 128 by 256 blocks')
    if (o.colors) tiles.recolor(o.colors)
    this.blocks = new Blocks(o.palette)
    const at = o.at ?? [0, 0, 0], sea = o.sea ?? (o.generate || o.land === 'empty' ? 0 : Math.round(Math.min(24, h * 0.4))), seed = this.seed = o.seed ?? 7
    this.origin.set(at[0] - w / 2, at[1], at[2] - d / 2)
    if (o.generate || o.land === 'empty') {
      this.land = emptyLand(w, h, d); this.land.sea = sea
      const c = this.land.cells, g = o.generate, core = this.blocks.id('core'), water = this.blocks.id('water')
      for (let y = 0, i = 0; y < h; y++) for (let z = 0; z < d; z++) for (let x = 0; x < w; x++, i++) { const n = g ? g(x, y, z) : null; c[i] = n ? this.blocks.id(n) : y === 0 ? core : y < sea ? water : 0 }
    } else this.land = makeLand(w, h, d, seed, sea, this.blocks, o.land === 'flat' ? { regions: [], hills: 0, caves: false, ruins: false, trees: false, ores: 0, ...o } : o)
    const { cells, meta } = this.land
    this.times.land = now() - begin
    this.light = new Light(w, h, d, cells, this.blocks)
    const t1 = now(); this.light.fill(); this.times.light = now() - t1
    this.fresh = cells.slice(); this.firstMeta = meta.slice()
    // Trunks and leaves that grew here do not count as ground.
    this.grown = new Uint8Array(Math.ceil(cells.length / 8))
    for (let i = 0; i < cells.length; i++) { const b = this.blocks.list[cells[i]!]; if (b && (b.shape === 'leaves' || b.shape === 'cactus' || (b.name.endsWith('wood') && b.sound === 'wood'))) this.grown[i >> 3]! |= 1 << (i & 7) }
    this.mesh = new WorldMesh({ w, h, d, cells, meta, biome: this.land.tint, blocks: this.blocks, light: this.light, sea }, this.origin)
    this.tiles = this.mesh.shades.u.uTiles
    this.group.name = 'block world'; this.group.add(this.mesh.group); ctx.scene.add(this.group)
    this.matter = new Matter(ctx, this)
    this.solids = new BlockPhysics({ w, h, d, cells, meta, blocks: this.blocks, origin: this.origin }, physics)
    // Under everything there is a floor, and around it walls nobody sees.
    this.floor = physics.addField(() => 0, Math.max(w, d) + 60, at)
    if (o.walls !== false) for (const [x, z, sx, sz] of [[w / 2 + 0.5, 0, 1, d + 2], [-w / 2 - 0.5, 0, 1, d + 2], [0, d / 2 + 0.5, w + 2, 1], [0, -d / 2 - 0.5, w + 2, 1]] as const) this.walls.push(physics.add({ at: [at[0] + x, at[1], at[2] + z], size: [sx, h + 40, sz], seeThrough: true, tag: 'edge' }))
    const s = this.land.start
    let sy = h - 1
    while (sy > 0 && !this.block(s.x, sy - 1, s.z)?.solid) sy--
    this.start = { at: this.center(s.x, o.generate ? sy : s.y, s.z).setY(this.origin.y + (o.generate ? sy : s.y)), yaw: s.yaw }
    for (const [k, p] of Object.entries(this.land.places)) this.places[k] = this.center(p.x, p.y, p.z).setY(this.origin.y + p.y)

    // The frame around the aimed block and its cracks.
    this.outline = frame(this.thin)
    this.crackLooks = Array.from({ length: CRACKS }, (_, n) => { const p = tiles.paint(`crack${n}`); return new THREE.MeshBasicMaterial({ map: pixels(`crack${n}`, (q) => q.data.set(p.data)), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }) })
    this.crack = new THREE.Mesh(new THREE.BoxGeometry(1.002, 1.002, 1.002), this.crackLooks[0]!); this.crack.renderOrder = 4
    this.outline.visible = this.crack.visible = false; ctx.scene.add(this.outline, this.crack)
    this.feel = new Feel(ctx, this, this.solids, o.breath ?? 16); this.screen = new BlockScreen(ctx)

    sounds(ctx)
    const post = ctx.renderer.post; post.ao = 0; post.vignette = Math.min(post.vignette, 0.16); post.saturation = 1; post.contrast = 0.1; post.lift.setRGB(0.24, 0.25, 0.29)
    if (o.nav !== false) { this.nav = new BlockNav(this); ctx.navGrid = this.nav as never }
    useWorld(this as never)
    this.gather()
  }
  /** Shapes near the start are ready before the title shows. The rest follows frame by frame. */
  private gather() {
    const wait = new Promise<void>((done) => {
      const next = () => { if (!this.mesh) return done(); const t = now(); this.settle(); this.mesh.grow(24, this.start.at.x - this.origin.x, this.start.at.z - this.origin.z); this.times.shapes += now() - t; if (this.mesh.waiting > 0) setTimeout(next, 0); else done() }
      setTimeout(next, 0)
    })
    textureLoads.add(wait)
    void wait.then(() => textureLoads.delete(wait))
  }

  // ---- Reading ------------------------------------------------------------------

  /** Number of a cell in `raw`, -1 outside. */
  index(x: number, y: number, z: number) { const [w, h, d] = this.size; return x < 0 || y < 0 || z < 0 || x >= w || y >= h || z >= d ? -1 : (y * d + z) * w + x }
  /** The cells themselves, for whoever sends them to somebody else. Read only: set() is the way to change one. */
  get raw() { this.made(); return { cells: this.land.cells, meta: this.land.meta, fresh: this.fresh, freshMeta: this.firstMeta } }
  /** Everything about the block in a cell, or null for air. */
  block(x: number, y: number, z: number): Block | null { const i = this.index(x, y, z); return i < 0 ? null : this.blocks.list[this.land.cells[i]!]! }
  /** Name of the block in a cell, or null for air. */
  get(x: number, y: number, z: number): string | null { return this.block(x, y, z)?.name ?? null }
  solid(x: number, y: number, z: number) { return this.block(x, y, z)?.solid ?? false }
  /** Extra number of a cell: side of a torch, step of wheat (0 to 3), level of water. */
  metaOf(x: number, y: number, z: number) { const i = this.index(x, y, z); return i < 0 ? 0 : this.land.meta[i]! }
  /** Name of the block that was in a cell when the first run began, or null for air. */
  first(x: number, y: number, z: number): string | null { const i = this.index(x, y, z); return i < 0 ? null : this.blocks.list[this.fresh[i]!]?.name ?? null }
  /**
   * Points to walk along from one place to another, or null when there is no way. Looks at up to 40000 cells, so call it for a new goal, not in every update.
   * With dig the way may lead through blocks: dig(name) says how many steps a block is worth, Infinity when it must stay.
   */
  route(from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }, near = 1.5, dig?: DigCost): THREE.Vector3[] | null { return route(this, from, to, near, dig) }
  /** True when a point in the world lies inside a full block. */
  solidAt(x: number, y: number, z: number) { const o = this.origin, b = this.block(Math.floor(x - o.x), Math.floor(y - o.y), Math.floor(z - o.z)); return !!b && b.solid && b.shape !== 'fence' && b.shape !== 'door' }
  /** Cell that contains a point of the world: [x, y, z]. */
  cellAt(p: { x: number; y: number; z: number }): [number, number, number] { const o = this.origin; return [Math.floor(p.x - o.x), Math.floor(p.y - o.y), Math.floor(p.z - o.z)] }
  /** Middle of a cell in the world. */
  center(x: number, y: number, z: number, out = new THREE.Vector3()) { return out.set(x + 0.5, y + 0.5, z + 0.5).add(this.origin) }
  /** Point on top of the highest solid block at x, z in the world. Trees that grew by themselves do not count. */
  top(x: number, z: number, out = new THREE.Vector3()) {
    const cx = Math.floor(x - this.origin.x), cz = Math.floor(z - this.origin.z), h = this.size[1]
    let y = h
    while (y > 0) { const i = this.index(cx, y - 1, cz); if (i < 0) break; const b = this.blocks.list[this.land.cells[i]!]; if (b?.solid && !((this.grown[i >> 3]! >> (i & 7)) & 1 && this.land.cells[i] === this.fresh[i])) break; y-- }
    return out.set(x, this.origin.y + y, z)
  }
  /** True when a point is in water or lava. */
  inLiquid(p: { x: number; y: number; z: number }) { const b = this.block(Math.floor(p.x - this.origin.x), Math.floor(p.y - this.origin.y), Math.floor(p.z - this.origin.z)); return !!b?.liquid }
  count(name: string) { const i = this.blocks.id(name); let n = 0; for (const x of this.land.cells) if (x === i) n++; return n }
  /** Region at a point: plains, forest, desert, snow, mountain, beach, lake or sea. */
  biomeAt(x: number, z: number): Biome { const [w, , d] = this.size; return BIOMES[this.land.biome[clamp(Math.floor(z - this.origin.z), 0, d - 1) * w + clamp(Math.floor(x - this.origin.x), 0, w - 1)]!]! }
  /** Light of a point, 0 to 1: sky under the open sky, block near torches. The result is reused by the next call. */
  lightAt(p: { x: number; y: number; z: number }): { sky: number; block: number } {
    const o = this.origin, x = p.x - o.x - 0.5, y = p.y - o.y - 0.5, z = p.z - o.z - 0.5, i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), data = this.light.data, out = this.glowing
    let sum = 0, sky = 0, blk = 0
    for (let c = 0; c < 8; c++) {
      const a = c & 1, b = (c >> 1) & 1, e = c >> 2, q = (a ? x - i : 1 - x + i) * (b ? y - j : 1 - y + j) * (e ? z - k : 1 - z + k) + 1e-4, at = this.index(i + a, j + b, k + e), v = at < 0 ? 240 : data[at]!
      if (v === 255) continue
      sum += q; sky += q * (v >> 4); blk += q * (v & 15)
    }
    out.sky = sum ? sky / sum / 15 : 0; out.block = sum ? blk / sum / 15 : 0
    const e = this.ctx.player?.eye
    if (this.carried && e) out.block = Math.max(out.block, (this.carried - 1 - Math.hypot(p.x - e.x, p.y - e.y, p.z - e.z) * 0.85) / 15)
    return out
  }
  /** What a block leaves behind when it is dug: [{ name, count }]. */
  items(name: string): { name: string; count: number }[] { const d = this.blocks.of(name).drops; return d ? [{ name: d[0], count: d[1] }] : [] }
  /** Data URL of a block or a thing for the interface, for example as an icon of hud.bar. */
  picture(name: string, size = 48) { return blockPicture(name, size, this.blocks) }

  /** Free places to stand on, for mobs, treasure and drops. May return fewer than asked. */
  spawnSpots(o: SpotOptions = {}): THREE.Vector3[] {
    const near = o.near ? toVec(o.near, spot) : spot.copy(this.ctx.player?.position ?? this.start.at), min = o.min ?? 12, max = o.max ?? 40, room = o.room ?? 2, out: THREE.Vector3[] = [], rng: Rng = this.ctx.rng, [, h] = this.size, want = o.count ?? 1, homes = o.biome ? ([] as Biome[]).concat(o.biome as Biome) : null
    for (let k = 0; k < want * 60 && out.length < want; k++) {
      const a = rng.range(0, 6.283), r = Math.sqrt(rng.range(min * min, max * max)), x = near.x + Math.sin(a) * r, z = near.z + Math.cos(a) * r, cx = Math.floor(x - this.origin.x), cz = Math.floor(z - this.origin.z)
      if (this.index(cx, 0, cz) < 0 || (homes && !homes.includes(this.biomeAt(x, z)))) continue
      const roof = Math.round(this.top(x, z, tmp).y - this.origin.y), from = o.cave ? rng.int(2, Math.max(3, roof - 4)) : roof
      for (let y = from; y < (o.cave ? Math.min(roof - 3, from + 14) : roof + 1) && y < h - room; y++) {
        const under = this.block(cx, y - 1, cz)
        if (!under?.solid || !under.opaque) continue
        let free = true
        for (let v = 0; v < room && free; v++) { const b = this.block(cx, y + v, cz); free = !b || (!b.solid && !b.liquid) }
        if (!free) continue
        const p = this.center(cx, y, cz).setY(this.origin.y + y)
        if (o.dark !== undefined) { const l = this.lightAt(tmp.copy(p).setY(p.y + 0.5)); if ((l.sky < 0.3 && l.block < 0.4) !== o.dark) continue }
        out.push(p); break
      }
    }
    return out
  }

  // ---- Changing -----------------------------------------------------------------

  /** Changes one cell. null makes it air. state is the extra number of metaOf. Returns false outside the world. */
  set(x: number, y: number, z: number, name: string | null, state = 0): boolean {
    const i = this.index(x, y, z)
    if (i < 0) return false
    const { cells, meta } = this.land, was = cells[i]!, id = name ? this.blocks.id(name) : 0
    if (was === id && meta[i] === state) return true
    cells[i] = id; meta[i] = state
    if (was !== id) { this.changed.push(i); this.was.push(was) }
    if (this.begun) this.worked.add(partOf(x, y, z))
    this.mesh.mark(x, y, z); this.matter.touched(x, y, z); this.link?.noted(x, y, z)
    if (was !== id) this.onChange?.(x, y, z, name, this.blocks.list[was]?.name ?? null)
    return true
  }
  /** Fills a box of cells, both corners included. */
  fill(a: Vec3, b: Vec3, name: string | null, state = 0) {
    for (let y = Math.min(a[1], b[1]); y <= Math.max(a[1], b[1]); y++) for (let z = Math.min(a[2], b[2]); z <= Math.max(a[2], b[2]); z++) for (let x = Math.min(a[0], b[0]); x <= Math.max(a[0], b[0]); x++) this.set(x, y, z, name, state)
    return this
  }
  /** Blows a round hole. Unbreakable blocks stay. Returns how many blocks went. */
  blast(at: { x: number; y: number; z: number }, radius: number) {
    if (this.link && !this.link.open) return this.link.blasts(at, radius)
    const [cx, cy, cz] = this.cellAt(at), r = Math.ceil(radius)
    let n = 0
    for (let y = cy - r; y <= cy + r; y++) for (let z = cz - r; z <= cz + r; z++) for (let x = cx - r; x <= cx + r; x++) {
      if (y < 1 || this.center(x, y, z, tmp).distanceTo(at as THREE.Vector3) > radius) continue
      const b = this.block(x, y, z)
      if (b && !b.liquid && b.hard < Infinity) { if (n++ % 4 === 0) this.matter.burst(b, tmp, 3, { speed: 6 }); this.set(x, y, z, null) }
    }
    return n
  }
  /**
   * What the player changed, as one short text for ctx.save: save.keep.land = world.pack(). About 11 KB after 5,000 blocks of
   * tunnels, and a save holds 32 KB. An untouched world gives ''. Where the world helps in a run, it belongs in `start`.
   */
  pack(): string {
    this.made()
    const { cells, meta } = this.land, { fresh, firstMeta } = this, [w, h, d] = this.size, at: number[] = []
    for (const p of this.worked) {
      const x0 = (p & 15) * 16, z0 = ((p >> 4) & 15) * 16, y0 = (p >> 8) * 16
      let n = 0
      for (let y = y0; y < Math.min(h, y0 + 16); y++) for (let z = z0; z < Math.min(d, z0 + 16); z++) for (let x = x0, i = (y * d + z) * w + x0; x < Math.min(w, x0 + 16); x++, i++) if (cells[i] !== fresh[i] || meta[i] !== firstMeta[i]) { at.push(i); n++ }
      if (!n) this.worked.delete(p)
    }
    return packWorld({ size: this.size, seed: this.seed, cells, meta, fresh, freshMeta: firstMeta }, (id) => this.blocks.list[id]!.name, at)
  }
  /** Puts back what pack() gave, in startRun. False, and an untouched world, when the text is empty, broken or from a world of another size or seed. Blocks this game no longer has are left out. */
  unpack(text: string): boolean {
    this.made()
    const edits = typeof text === 'string' && text ? unpackWorld(text, { size: this.size, seed: this.seed }, (name) => (this.blocks.has(name) ? this.blocks.id(name) : undefined)) : null
    this.load(edits ?? [])
    return edits !== null
  }
  /** From here on the world counts as made, and every change to it as the work of a player. */
  private made() { if (!this.begun) { this.begun = true; this.worked.clear(); this.fresh.set(this.land.cells); this.firstMeta.set(this.land.meta) } }
  /** Changes since the world was made, for a variable that lives as long as the page. Give it to load(). */
  save(): number[] { const out: number[] = [], { cells, meta } = this.land; for (let i = 0; i < cells.length; i++) if (cells[i] !== this.fresh[i] || meta[i] !== this.firstMeta[i]) out.push(i, cells[i]! + meta[i]! * 256); return out }
  /** Brings saved changes back. Without an argument the world is new again. */
  load(edits: readonly number[] = []) {
    const [w, , d] = this.size, { cells, meta } = this.land, next = this.fresh.slice(), extra = this.firstMeta.slice()
    this.worked.clear()
    for (let k = 0; k < edits.length; k += 2) { const i = edits[k]!; next[i] = edits[k + 1]! & 255; extra[i] = edits[k + 1]! >> 8; this.worked.add(partOf(i % w, Math.floor(i / (w * d)), Math.floor(i / w) % d)) }
    this.matter.clear()
    for (let i = 0; i < next.length; i++) if (next[i] !== cells[i] || extra[i] !== meta[i]) { if (next[i] !== cells[i]) { this.changed.push(i); this.was.push(cells[i]!) } cells[i] = next[i]!; meta[i] = extra[i]!; this.mesh.mark(i % w, Math.floor(i / (w * d)), Math.floor(i / w) % d) }
    return this
  }

  // ---- Aiming, digging, building --------------------------------------------------

  /** First block along a ray, or null. Water is looked through. The result is reused by the next call. */
  ray(from: THREE.Vector3, along: THREE.Vector3, reach: number, solid = true): BlockHit | null {
    const l = along.length() || 1, c = this.solids.cast(from, along.x / l, along.y / l, along.z / l, reach, solid)
    return c ? this.told(c, from, along, l) : null
  }
  private told(c: CellHit, from: THREE.Vector3, along: THREE.Vector3, l: number) { const h = this.hits; h.x = c.x; h.y = c.y; h.z = c.z; h.nx = c.x + c.nx; h.ny = c.y + c.ny; h.nz = c.z + c.nz; h.name = c.block.name; h.distance = c.t; h.point.copy(from).addScaledVector(along, c.t / l); return h }
  /** Block the player looks at within reach, or the one under the pointer when there is no controller. Shows a frame around it. */
  aim(reach = 5): BlockHit | null {
    const p = this.ctx.player
    let h: BlockHit | null
    if (p instanceof FirstPerson) h = this.ray(p.eye, p.forward, reach, false)
    else if (p) { const c = this.ctx.camera; c.getWorldDirection(dir); eye.copy(c.position); h = this.ray(eye, dir, reach + 12, false); if (h && h.point.distanceTo(p.eye) > reach) h = null }
    else h = this.ctx.pointer.present ? this.ray(this.ctx.pointer.ray.origin, this.ctx.pointer.ray.direction, 400, false) : null
    this.aimed = h
    if (h) { this.showFor = 0.05; this.frameOn(this.outline, h.x, h.y, h.z, 0.004) } else this.showFor = 0
    return h
  }
  private frameOn(m: THREE.Object3D, x: number, y: number, z: number, more: number) { const s = shapeOf(this.block(x, y, z)!, this.metaOf(x, y, z)), o = this.origin; m.position.set(o.x + x + (s[0] + s[3]) / 2, o.y + y + (s[1] + s[4]) / 2, o.z + z + (s[2] + s[5]) / 2); m.scale.set(s[3] - s[0] + more, s[4] - s[1] + more, s[5] - s[2] + more) }
  /** Seconds a block takes with the thing in the hand. */
  digTime(name: string, tool = this.tool) { const b = this.blocks.of(name), m = tool?.match(/^(?:(\w+)_)?(pick|axe|shovel)$/); return m && m[2] === b.tool ? b.hard / (FACTOR[m[1] ?? 'stone'] ?? 3) : b.tool === 'pick' && b.sound === 'stone' ? b.hard * NO_PICK : b.hard }
  /** Is something left of a block that is dug with this in the hand? Stone and ore break to dust without a pick. */
  yields(name: string, tool = this.tool): boolean { const b = this.blocks.of(name); return b.tool !== 'pick' || b.sound !== 'stone' || b.faces || /pick$/.test(tool ?? '') }
  /** Digs the aimed block. Call it every update, with dt while the button is held and 0 otherwise. Returns the name of a block that broke. */
  dig(work: number, reach = 5): string | null {
    const h = this.aim(reach), key = h ? this.index(h.x, h.y, h.z) : -1
    if (!h || !(work > 0) || key !== this.digging) { this.digging = work > 0 ? key : -1; this.dug = 0; this.tapT = 0; this.crack.visible = false; if (!h || !(work > 0)) return null }
    const b = this.blocks.of(h.name), hard = h.y === 0 ? Infinity : this.digTime(h.name)
    this.dug += work; this.tapT -= this.ctx.time.dt
    if (this.tapT <= 0 && hard > 0.1) { this.tapT = 0.21; this.sound(b, 'hit', h.point); this.matter.burst(b, h.point, 2, { spread: 0.28, speed: 1.7, size: 0.085, nx: h.nx - h.x, ny: h.ny - h.y, nz: h.nz - h.z }) }
    if (this.dug < hard) { this.crack.visible = hard < Infinity && b.hard > 0.1; if (this.crack.visible) { this.frameOn(this.crack, h.x, h.y, h.z, 0.002); this.crack.material = this.crackLooks[clamp(Math.floor((this.dug / hard) * CRACKS), 0, CRACKS - 1)]! } return null }
    this.digging = -1; this.dug = 0; this.crack.visible = false
    return this.breakAt(h.x, h.y, h.z)
  }
  /** Breaks a block with pieces and sound. Returns its name, or null when it cannot break. */
  breakAt(x: number, y: number, z: number): string | null {
    const b = this.block(x, y, z)
    if (!b || b.liquid || y === 0 || b.hard === Infinity) return null
    if (this.link && !this.link.open) return this.link.breaks(x, y, z)
    const m = this.metaOf(x, y, z)
    this.set(x, y, z, null)
    if (b.shape === 'door') { const o = y + (m & 4 ? -1 : 1); if (this.block(x, o, z) === b) this.set(x, o, z, null) }
    this.pieces(b, x, y, z)
    return b.name
  }
  /** The pieces and the sound of a block that breaks. */
  pieces(b: Block, x: number, y: number, z: number) { const c = this.center(x, y, z, new THREE.Vector3()); this.matter.burst(b, c, b.opaque || b.shape === 'leaves' ? 16 : 5, { speed: 3, size: b.shape === 'cross' || b.shape === 'crop' ? 0.06 : 0.13 }); this.sound(b, 'break', c) }
  /** Whether the block could stay in this cell: plants need ground, torches a wall or a floor. */
  stands(b: Block, x: number, y: number, z: number, m: number): boolean {
    const full = (i: number, j: number, k: number) => { const n = this.block(i, j, k); return !!n && n.solid && n.shape !== 'cactus' }
    if (b.shape === 'torch') return m === 0 ? full(x, y - 1, z) : full(x + [-1, 1, 0, 0][m - 1]!, y, z + [0, 0, -1, 1][m - 1]!)
    if (b.shape === 'ladder') return full(x - DIRS[m & 3]![0], y, z - DIRS[m & 3]![1])
    if (b.shape === 'door') return m & 4 ? this.block(x, y - 1, z)?.name === b.name : full(x, y - 1, z)
    if (b.shape === 'crop') return this.get(x, y - 1, z) === 'farmland'
    if (b.shape === 'cactus') return ['sand', b.name].includes(this.get(x, y - 1, z) ?? '')
    return !b.stands || full(x, y - 1, z)
  }
  /** Places a block against the aimed side. Refuses where somebody stands. Returns true when it was placed. */
  build(name: string, reach = 5): boolean {
    const h = this.aim(reach), b = this.blocks.of(name)
    if (!h) return false
    // Grass gives way, everything else gets the block in front of it.
    const soft = this.block(h.x, h.y, h.z)?.shape === 'cross', x = soft ? h.x : h.nx, y = soft ? h.y : h.ny, z = soft ? h.z : h.nz, there = this.block(x, y, z), dx = h.nx - h.x, dy = h.ny - h.y, dz = h.nz - h.z
    if (this.index(x, y, z) < 0 || (there && !there.liquid && there.shape !== 'cross')) return false
    let m = 0
    const yaw = this.ctx.player?.yaw ?? 0, sx = Math.sin(yaw), sz = Math.cos(yaw), side = (a: number, c: number) => (a > 0 ? 0 : a < 0 ? 1 : c > 0 ? 2 : 3), toMe = Math.abs(sx) > Math.abs(sz) ? side(-sx, 0) : side(0, -sz)
    if (b.shape === 'torch') { if (dy < 0) return false; m = dy > 0 || soft ? 0 : dx > 0 ? 1 : dx < 0 ? 2 : dz > 0 ? 3 : 4 } else if (b.shape === 'ladder') { if (dy) return false; m = side(dx, dz) } else if (b.faces) m = toMe
    else if (b.top !== b.side && b.sound === 'wood' && b.shape === 'cube' && b.top === b.bottom) m = dx ? 1 : dz ? 2 : 0
    if (!this.stands(b, x, y, z, m) || (b.shape === 'door' && this.block(x, y + 1, z))) return false
    if (b.solid && this.taken(x, y, z, b.shape === 'door' ? 2 : 1)) return false
    if (this.link && !this.link.open) return this.link.puts(x, y, z, name, m)
    if (!this.set(x, y, z, name, m)) return false
    if (b.shape === 'door') this.set(x, y + 1, z, name, m | 4)
    this.sound(b, 'place', this.center(x, y, z, tmp))
    return true
  }
  /** True when the player or a mob is in the cell. A friend gives way and does not count. */
  taken(x: number, y: number, z: number, tall = 1): boolean {
    const c = this.center(x, y, z, spot), hits = (p: { x: number; y: number; z: number }, r: number, h: number) => Math.abs(p.x - c.x) < 0.5 + r - 0.02 && Math.abs(p.z - c.z) < 0.5 + r - 0.02 && p.y < c.y - 0.52 + tall && p.y + h > c.y - 0.48, p = this.ctx.player
    if (p && hits(p.position, p.radius, p.height)) return true
    if (this.link) for (const q of this.ctx.room.folk) if (!q.dead && hits(q.position, q.radius, q.height)) return true
    for (const m of this.ctx.mobs.list) if (!m.dead && !m.data.friendly && hits(m.position, m.radius, m.height)) return true
    return false
  }
  /** Uses the aimed block: opens and closes doors. Returns its name, so the game can open a chest or a workbench. */
  use(reach = 5): string | null {
    const h = this.aim(reach), b = h && this.block(h.x, h.y, h.z)
    if (!h || !b) return null
    if (b.shape === 'door' && this.link) this.link.turns(h.x, h.y, h.z)
    else if (b.shape === 'door') { const m = this.metaOf(h.x, h.y, h.z), o = h.y + (m & 4 ? -1 : 1); this.set(h.x, h.y, h.z, b.name, m ^ 8); if (this.block(h.x, o, h.z) === b) this.set(h.x, o, h.z, b.name, this.metaOf(h.x, o, h.z) ^ 8); this.sound(b, 'place', h.point) }
    return b.name
  }
  /** Sound of a block. */
  sound(b: Block, what: 'hit' | 'break' | 'place' | 'land', at: THREE.Vector3) { this.ctx.audio.play(`block_${b.sound}`, { at, volume: what === 'hit' ? 0.4 : what === 'break' ? 1 : 0.75, pitch: what === 'hit' ? 1.25 : what === 'break' ? 0.8 : 1, vary: 0.12 }) }

  // ---- Per step -------------------------------------------------------------------

  step(dt: number) {
    const held = this.mesh.shades.u.uHeld.value
    held.w = damp(held.w, Math.max(0, this.carried - 1), 10, dt)
    this.showFor -= dt; this.matter.step(dt); this.nav?.step(dt)
    this.feel.step(dt)
    if (this.o.hop === false) return
    const jump = Math.sqrt(2 * this.ctx.physics.gravity * 1.35)
    for (const m of this.ctx.mobs.list) if (!m.dead && !m.o.fly) {
      const w = (m as unknown as { wish: THREE.Vector3 }).wish
      if (this.inLiquid(m.position)) { m.velocity.y = Math.min(m.velocity.y + 44 * dt, 2.4); continue }
      if (m.grounded) { if (this.ledge(m.position, w.x, w.z, m.radius, m.height)) m.jump(jump, w.x, w.z) }
      // The block stopped the jump at its side. Above it the way is free again.
      else if (Math.hypot(m.velocity.x, m.velocity.z) < 0.5 * Math.hypot(w.x, w.z)) { m.velocity.x = w.x; m.velocity.z = w.z }
    }
    const p = this.ctx.player
    if (p && p.grounded && !p.dead && this.ctx.input.device === 'touch' && this.ctx.input.move.length() > 0.4) { const m = this.ctx.input.move, s = Math.sin(p.yaw), c = Math.cos(p.yaw); if (this.ledge(p.position, s * m.y - c * m.x, c * m.y + s * m.x, p.radius, p.height)) p.push(0, jump, 0) }
  }
  /** One block in the way with room above it. */
  private ledge(p: { x: number; y: number; z: number }, x: number, z: number, radius: number, height: number) {
    const l = Math.hypot(x, z), o = this.origin
    if (l < 0.3) return false
    const r = radius + 0.2, cx = Math.floor(p.x + (x / l) * r - o.x), cz = Math.floor(p.z + (z / l) * r - o.z), y = Math.floor(p.y + 0.1 - o.y), tall = Math.ceil(height)
    if (!this.solid(cx, y, cz) || this.block(cx, y, cz)!.shape === 'fence' || this.solid(Math.floor(p.x - o.x), y + tall, Math.floor(p.z - o.z))) return false
    for (let i = 1; i <= tall; i++) if (this.solid(cx, y + i, cz)) return false
    return true
  }

  /** Brings light up to date with changed cells. */
  private settle() {
    const n = this.changed.length
    if (!n) return
    if (n > 3000) this.light.fill(); else this.light.update(this.changed, this.was)
    this.changed.length = this.was.length = 0
  }
  /** Called by the engine for every drawn frame. */
  frame(alpha: number) {
    const { camera, renderer } = this.ctx, t = this.changed.length ? now() : 0
    this.showcase(camera); this.feel.frame()
    this.settle(); this.mesh.flush(renderer.three)
    if (t) this.times.change = now() - t
    if (this.mesh.waiting) this.mesh.grow(5, camera.position.x - this.origin.x, camera.position.z - this.origin.z)
    this.matter.frame(alpha); this.mesh.frame(camera.getWorldPosition(eye), renderer.quality)
    this.outline.visible = this.showFor > 0
    if (this.outline.visible) {
      // A black frame would not show in the dark.
      const l = this.lightAt(this.outline.position), bright = Math.max(l.sky * l.sky * (0.25 + 0.75 * glow.day.value), l.block * l.block * 1.5), thin = clamp(eye.distanceTo(this.outline.position) * 0.3 - 0.06, 0.12, 1)
      // As thin close by as it is at arm's length.
      this.thin.value = thin
      this.outline.material.color.setScalar(damp(0.3, 0.003, 14, bright))
    }
    const held = this.mesh.shades.u.uHeld.value, player = this.ctx.player
    if (this.carried && player) { spot.copy(player.eye); if (player instanceof FirstPerson) spot.copy(eye); spot.applyMatrix4(camera.matrixWorldInverse); held.x = spot.x; held.y = spot.y; held.z = spot.z }
  }
  /** The engine's own view of the title is made for ground at height 0. A game that sets no view gets a look over the land. */
  private showcase(camera: THREE.PerspectiveCamera) {
    const c = camera.position
    if (this.ctx.run.active || camera.fov !== 52 || Math.abs(c.y - 7) > 0.26 || Math.abs(Math.hypot(c.x, c.z) - 20) > 0.01) return
    const s = this.start, turn = s.yaw + Math.atan2(c.x, c.z) * 0.8, y = s.at.y + 5.2
    eye.set(s.at.x - Math.sin(turn) * 2, y, s.at.z - Math.cos(turn) * 2)
    for (let k = 0; k < 30 && this.block(...this.cellAt(eye)); k++) eye.y++
    c.copy(eye); camera.lookAt(s.at.x + Math.sin(turn) * 16, s.at.y + 4.2, s.at.z + Math.cos(turn) * 16)
  }
  /** Numbers for a test: faces and meshes on screen, times in milliseconds. */
  get stats() { return { ...this.mesh.stats, ...this.times, waiting: this.mesh.waiting } }
  /** Draws everything rare once behind the title, so its shader is ready. */
  warm(on: boolean) {
    this.outline.visible = this.crack.visible = on; this.matter.warm(on); this.feel.warm(on)
    // One loose block stands for everything that is held, dropped or falls later.
    if (!this.sample) { const m = (this.sample = new THREE.Mesh(cubeGeometry(this.blocks.of('stone'), 1), looseMaterial(this.tiles))); m.scale.setScalar(1e-4); m.position.copy(this.start.at); m.castShadow = true; m.frustumCulled = false }
    if (on) this.group.add(this.sample); else this.sample.removeFromParent()
    for (const m of [this.outline, this.crack]) { m.scale.setScalar(on ? 0 : 1); m.frustumCulled = !on }
  }
  /** Called before a new run. What setup() dug and built belongs to the world. */
  reset() {
    this.made()
    this.digging = -1; this.dug = 0; this.aimed = null; this.showFor = 0; this.crack.visible = false; this.tool = this.hurtBy = null; this.carried = 0; this.feel.reset()
    if (!this.o.keep) this.load(); else this.matter.clear()
  }
  dispose() {
    this.group.removeFromParent(); this.outline.removeFromParent(); this.crack.removeFromParent(); this.feel.dispose(); this.screen.dispose()
    this.mesh.dispose(); this.matter.dispose(); this.solids.dispose(); for (const w of this.walls) w.remove(); this.floor.remove()
    for (const m of [this.outline, this.crack]) { m.geometry.dispose(); (m.material as THREE.Material).dispose() }
    for (const m of this.crackLooks) m.dispose()
    if (this.sample) { this.sample.geometry.dispose(); this.sample.material.dispose() }
    if (this.nav && (this.ctx.navGrid as unknown) === this.nav) this.ctx.navGrid = null
    useWorld(null)
  }
}

/** Number of the part of 16 by 16 by 16 cells a cell is in. */
const partOf = (x: number, y: number, z: number) => ((y >> 4) << 8) | ((z >> 4) << 4) | (x >> 4)
/** Twelve thin beams along the edges of a block, in one draw call. thin is how thick they are now, 1 is 22 millimetres: the shader knows for every corner to which side its beam grows. */
function frame(thin: { value: number }) {
  const g = new THREE.BufferGeometry(), box = new THREE.BoxGeometry(), v = box.getAttribute('position'), pos: number[] = [], side: number[] = [], idx: number[] = [], k = 0.022
  for (const a of [-0.5, 0.5]) for (const b of [-0.5, 0.5]) for (let n = 0; n < 3; n++) {
    for (const i of box.index!.array) idx.push(i + pos.length / 3)
    for (let i = 0; i < v.count; i++) for (let q = 0; q < 3; q++) { const c = v.getComponent(i, q); if (q === n) { pos.push(c * (1 + k)); side.push(0) } else { pos.push(q === (n + 1) % 3 ? a : b); side.push(c * k) } }
  }
  box.dispose()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 3)); g.setIndex(idx)
  const m = new THREE.MeshBasicMaterial({ color: '#08080b', transparent: true, opacity: 0.6, fog: false })
  m.onBeforeCompile = (s) => { s.uniforms.uThin = thin; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aSide; uniform float uThin;').replace('#include <begin_vertex>', 'vec3 transformed = position + aSide * uThin;') }
  m.customProgramCacheKey = () => 'blocky-frame'
  return new THREE.Mesh(g, m)
}

/**
 * Makes the world of blocks. In setup() it stays for all runs and every run finds
 * it fresh. The engine updates it, draws it and takes it away by itself.
 */
export function blockWorld(ctx: Ctx, o: BlockWorldOptions = {}): BlockWorld {
  return attach(ctx, new BlockWorld(ctx, o))
}

/** Picture of a block or a thing as a data URL, for the interface. */
export function blockPicture(name: string, size = 48, blocks: Blocks = (plain ??= new Blocks())): string {
  const paint = blocks.has(name) ? null : itemPaint(name)
  if (paint) { const p = new Pen(16, 5); paint(p); return tiles.picture(name, size, null, p) }
  const b = blocks.of(name), flat = ['cross', 'torch', 'ladder', 'door', 'crop'].includes(b.shape)
  return flat ? tiles.picture(name, size, null, tiles.pens[b.top]!) : tiles.picture(name, size, [b.top, b.side, b.front], null)
}
let plain: Blocks | undefined

/** Short dry sounds for digging and building, one kind per sort of block. */
function sounds(ctx: Ctx) {
  const noise = () => { let a = 0, s = 12345; return (cut: number) => { s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x6d2b79f5; a += (((s >>> 0) / 2147483648 - 1) - a) * cut; return a } }
  const make: Record<Sound, [number, (t: number, n: (cut: number) => number) => number, number]> = {
    stone: [0.14, (t, n) => n(0.5) * Math.exp(-t * 38) * 1.5 + Math.sin(t * 2900) * Math.exp(-t * 90) * 0.3, 0.5],
    wood: [0.2, (t, n) => (Math.sin(t * 1240) * 0.6 + Math.sin(t * 2710) * 0.3) * Math.exp(-t * 34) + n(0.3) * Math.exp(-t * 60) * 0.8, 0.5],
    soft: [0.17, (t, n) => n(0.16) * Math.exp(-t * 24) * 3.2 * Math.min(1, t * 240), 0.5],
    sand: [0.24, (t, n) => n(0.55) * Math.exp(-t * 17) * (0.55 + 0.45 * Math.sin(t * 410)) * Math.min(1, t * 120), 0.42],
    glass: [0.42, (t, n) => (Math.sin(t * 13900) * Math.exp(-t * 14) + Math.sin(t * 21300) * Math.exp(-t * 20) * 0.7 + Math.sin(t * 30100) * Math.exp(-t * 28) * 0.4) * 0.4 + n(0.8) * Math.exp(-t * 50) * 0.7, 0.3],
  }
  for (const [k, [seconds, f, volume]] of Object.entries(make)) ctx.audio.define(`block_${k}`, seconds, () => { const n = noise(); return (t) => clamp(f(t, n), -1, 1) }, volume)
}
export { FLIMSY }
