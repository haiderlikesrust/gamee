import { ramp, tiles, type Paint, type Pen } from './textures'
import type { ColorLike } from '../engine-next/math'

// What every block is: its tiles, its shape, how hard it is, what it drops and how
// it lets light through. The world keeps one number per cell, this file knows the rest.

export type Shape = 'cube' | 'leaves' | 'glass' | 'cross' | 'crop' | 'torch' | 'ladder' | 'door' | 'fence' | 'chest' | 'cactus' | 'farm' | 'fluid'
export type Tool = 'pick' | 'axe' | 'shovel' | null
export type Sound = 'stone' | 'wood' | 'soft' | 'sand' | 'glass'

export interface BlockOptions {
  /** Main colour. A pixel tile is painted from it. */
  color?: ColorLike
  /** Colour of the top, which hangs a little over the sides. */
  top?: ColorLike
  /** 'ore' paints a vein of the colour in stone, 'plain' (default) an even block. */
  pattern?: 'plain' | 'ore' | 'brick' | 'boards'
  /** Your own painter for all sides instead of a colour, or one per side. */
  paint?: Paint | { top?: Paint; side: Paint; bottom?: Paint; front?: Paint }
  /** Light it gives, 0 to 15. A torch gives 14. */
  light?: number
  /** Seconds to dig it with bare hands. Infinity cannot be broken. */
  hard?: number
  /** Tool that digs it faster. */
  tool?: Tool
  /** What it leaves: a name, [name, count], or null for nothing. Default: itself. */
  drops?: string | readonly [string, number] | null
  /** Falls like sand. */
  falls?: boolean
  shape?: Shape
  sound?: Sound
}

export interface Block {
  id: number; name: string; shape: Shape
  /** Tile numbers: top, bottom, side, front. */
  top: number; bottom: number; side: number; front: number
  /** Tops in other regions: forest, desert, snow. */
  tops?: readonly number[]; sides?: readonly number[]
  hard: number; tool: Tool; light: number
  /** Fills its whole cell and stops light. */
  opaque: boolean
  /** How much light it takes away when light passes. */
  cost: number
  /** Things bump into it. */
  solid: boolean
  liquid: boolean; falls: boolean
  /** Tile is turned at random from cell to cell, so large areas do not repeat. */
  spin: boolean
  /** Looks toward the player who placed it. */
  faces: boolean
  /** Needs a solid block under it. */
  stands: boolean
  /** Hurts who touches it, per half second. */
  hurts: number
  drops: readonly [string, number] | null
  sound: Sound
}

type Def = Partial<Omit<Block, 'id' | 'name' | 'top' | 'bottom' | 'side' | 'front' | 'drops'>> & { t: string | readonly [top: string, side: string, bottom?: string, front?: string]; drops?: string | readonly [string, number] | null }
const stone = { tool: 'pick', sound: 'stone', hard: 1.4 } as const, wood = { tool: 'axe', sound: 'wood', hard: 1 } as const, soil = { tool: 'shovel', sound: 'soft', hard: 0.5 } as const, plant = { shape: 'cross', hard: 0.05, sound: 'soft', stands: true } as const, ore = { tool: 'pick', sound: 'stone', hard: 1.9 } as const, cloth = { sound: 'soft', hard: 0.5 } as const
const leaf = { shape: 'leaves', hard: 0.2, sound: 'soft' } as const

const READY: Record<string, Def> = {
  grass: { t: ['grass_top', 'grass_side', 'dirt'], ...soil, spin: true, drops: 'dirt' }, dirt: { t: 'dirt', ...soil, spin: true }, stone: { t: 'stone', ...stone, spin: true, drops: 'cobble' }, slate: { t: 'slate', ...stone, spin: true, hard: 1.8 }, cobble: { t: 'cobble', ...stone }, moss_cobble: { t: 'moss_cobble', ...stone },
  sand: { t: 'sand', ...soil, sound: 'sand', falls: true, spin: true }, sandstone: { t: ['sandstone_top', 'sandstone_side'], ...stone, hard: 1 }, snow: { t: 'snow_top', ...soil, hard: 0.35, sound: 'sand', spin: true }, snowy_grass: { t: ['snow_top', 'snow_side', 'dirt'], ...soil, drops: 'dirt' }, ice: { t: 'ice', ...stone, hard: 0.6, sound: 'glass', tool: 'pick' },
  gravel: { t: 'gravel', ...soil, sound: 'sand', falls: true, spin: true }, clay: { t: 'clay', ...soil, hard: 0.6 }, core: { t: 'core', ...stone, hard: Infinity, spin: true },
  wood: { t: ['wood_top', 'wood_side'], ...wood }, birch_wood: { t: ['birch_top', 'birch_side'], ...wood }, pine_wood: { t: ['pine_top', 'pine_side'], ...wood }, plank: { t: 'plank', ...wood }, birch_plank: { t: 'birch_plank', ...wood }, pine_plank: { t: 'pine_plank', ...wood },
  leaves: { t: 'leaves', ...leaf, drops: null }, birch_leaves: { t: 'birch_leaves', ...leaf, drops: null }, pine_leaves: { t: 'pine_leaves', ...leaf, drops: null },
  cactus: { t: ['cactus_top', 'cactus_side'], shape: 'cactus', hard: 0.5, sound: 'soft', hurts: 1, stands: true },
  coal_ore: { t: 'coal_ore', ...ore, hard: 1.6, drops: 'coal' }, copper_ore: { t: 'copper_ore', ...ore, drops: 'copper' }, iron_ore: { t: 'iron_ore', ...ore, drops: 'iron' }, gold_ore: { t: 'gold_ore', ...ore, drops: 'gold' }, azure_ore: { t: 'azure_ore', ...ore, hard: 2.4, light: 7, drops: 'azure' },
  brick: { t: 'brick', ...stone }, stone_brick: { t: 'stone_brick', ...stone }, glass: { t: 'glass', shape: 'glass', hard: 0.3, sound: 'glass', drops: null }, lamp: { t: 'lamp', hard: 0.4, sound: 'glass', light: 15 },
  torch: { t: 'torch', shape: 'torch', hard: 0.05, sound: 'wood', light: 14 }, workbench: { t: ['workbench_top', 'workbench_side', 'plank'], ...wood }, furnace: { t: ['furnace_side', 'furnace_side', 'furnace_side', 'furnace_front'], ...stone, light: 9, faces: true }, chest: { t: ['chest_top', 'chest_side', 'chest_top', 'chest_front'], ...wood, shape: 'chest', faces: true },
  ladder: { t: 'ladder', shape: 'ladder', hard: 0.4, sound: 'wood', tool: 'axe', faces: true }, door: { t: ['door_top', 'door_bottom'], ...wood, shape: 'door', faces: true }, fence: { t: 'plank', ...wood, shape: 'fence' },
  wool: { t: 'wool', ...cloth }, red_wool: { t: 'red_wool', ...cloth }, blue_wool: { t: 'blue_wool', ...cloth }, yellow_wool: { t: 'yellow_wool', ...cloth }, green_wool: { t: 'green_wool', ...cloth },
  farmland: { t: ['farm_top', 'dirt'], ...soil, shape: 'farm', drops: 'dirt' }, wheat: { t: ['wheat3', 'wheat0', 'wheat1', 'wheat2'], ...plant, shape: 'crop', drops: 'wheat' },
  tall_grass: { t: 'tall_grass', ...plant, drops: null }, dry_bush: { t: 'dry_bush', ...plant, drops: 'stick' }, red_flower: { t: 'red_flower', ...plant }, yellow_flower: { t: 'yellow_flower', ...plant }, blue_flower: { t: 'blue_flower', ...plant }, mushroom: { t: 'mushroom', ...plant },
  water: { t: 'water', shape: 'fluid', hard: Infinity, drops: null }, lava: { t: 'lava', shape: 'fluid', hard: Infinity, light: 15, hurts: 8, drops: null },
}
/** Second names, so games written for ctx.voxels work too. */
const ALIAS: Record<string, string> = { ore: 'gold_ore', log: 'wood', planks: 'plank', flower: 'red_flower' }
export const blockNames = Object.keys(READY)

const CLEAR: readonly Shape[] = ['cross', 'crop', 'torch', 'ladder', 'fence', 'door', 'chest', 'cactus', 'glass', 'fluid', 'leaves']
const FREE: readonly Shape[] = ['cross', 'crop', 'torch', 'fluid', 'ladder']

/** All blocks of one world. */
export class Blocks {
  readonly list: (Block | null)[] = [null]
  private ids = new Map<string, number>()
  constructor(own: Record<string, BlockOptions | ColorLike> = {}) {
    for (const [name, d] of Object.entries(READY)) this.add(name, d)
    const g = this.of('grass'), l = this.list
    // Grass has the colour of its region: plain, forest, dry, cold.
    const kinds = ['', '_forest', '_dry', '_cold'].map((k, i) => (k ? REGIONS[i - 1]!.map((c, j) => tiles.layer(`grass${j ? '_side' : '_top'}${k}`, (p) => regional(p, j, c))) : [g.top, g.side]))
    l[g.id] = { ...g, tops: kinds.map((k) => k[0]!), sides: kinds.map((k) => k[1]!) }
    for (const [name, o] of Object.entries(own)) this.own(name, typeof o === 'object' && !('isColor' in o) ? (o as BlockOptions) : { color: o as ColorLike })
    if (l.length > 255) throw new Error('blockWorld: at most 254 kinds of blocks')
  }
  private add(name: string, d: Def) {
    const t = typeof d.t === 'string' ? [d.t, d.t] : d.t, shape = d.shape ?? 'cube', clear = CLEAR.includes(shape), side = tiles.layer(t[1]!), top = tiles.layer(t[0]!), bottom = t[2] ? tiles.layer(t[2]) : top, id = this.ids.get(name) ?? this.list.length
    const drops = d.drops === undefined ? ([name, 1] as const) : typeof d.drops === 'string' ? ([d.drops, 1] as const) : d.drops
    this.ids.set(name, id)
    this.list[id] = {
      id, name, shape, top, bottom, side, front: t[3] ? tiles.layer(t[3]) : side, hard: d.hard ?? 0.6, tool: d.tool ?? null, light: d.light ?? 0, opaque: !clear, cost: shape === 'leaves' ? 2 : shape === 'fluid' ? 2 : 1,
      solid: !FREE.includes(shape), liquid: shape === 'fluid', falls: d.falls ?? false, spin: d.spin ?? false, faces: d.faces ?? false, stands: d.stands ?? false, hurts: d.hurts ?? 0, drops, sound: d.sound ?? 'stone',
    }
  }
  /** Adds or changes a block of the game itself. */
  own(name: string, o: BlockOptions) {
    const c = o.color ?? '#b0a89c', paint = o.paint, all = typeof paint === 'function' ? paint : null, parts = typeof paint === 'object' ? paint : null, cut = !!o.shape && CLEAR.includes(o.shape) && o.shape !== 'chest' && o.shape !== 'fence'
    const known = this.ids.has(name) && !o.color && !paint ? this.list[this.ids.get(name)!]! : null
    if (known) { this.list[known.id] = { ...known, hard: o.hard ?? known.hard, light: o.light ?? known.light, tool: o.tool ?? known.tool, falls: o.falls ?? known.falls, sound: o.sound ?? known.sound, drops: o.drops === undefined ? known.drops : typeof o.drops === 'string' ? [o.drops, 1] : o.drops }; return }
    const plain: Paint = (p) => (o.pattern === 'ore' ? lode(p, c, o.light ?? 0) : o.pattern === 'brick' ? masonry(p, c) : o.pattern === 'boards' ? slats(p, c) : even(p, c, o.light ?? 0))
    const side = all ?? parts?.side ?? (o.top !== undefined ? (p: Pen) => { plain(p); hem(p, o.top!) } : plain), top = all ?? parts?.top ?? (o.top !== undefined ? (p: Pen) => even(p, o.top!, 0) : plain), bottom = all ?? parts?.bottom ?? (parts ? parts.side : plain)
    tiles.layer(`own ${name} top`, top, cut); tiles.layer(`own ${name} side`, side, cut); tiles.layer(`own ${name} bottom`, bottom, cut)
    if (parts?.front) tiles.layer(`own ${name} front`, parts.front, cut)
    this.add(name, { t: [`own ${name} top`, `own ${name} side`, `own ${name} bottom`, parts?.front ? `own ${name} front` : `own ${name} side`], shape: o.shape, light: o.light, hard: o.hard ?? (o.pattern === 'ore' ? 1.9 : 0.6), tool: o.tool ?? (o.pattern === 'ore' || o.pattern === 'brick' ? 'pick' : null), drops: o.drops, falls: o.falls, sound: o.sound, faces: !!parts?.front })
  }
  has(name: string) { return this.ids.has(ALIAS[name] ?? name) }
  id(name: string): number { const i = this.ids.get(name) ?? this.ids.get(ALIAS[name] ?? ''); if (i === undefined) throw new Error(`Unknown block "${name}". Ready blocks: ${[...this.ids.keys()].join(', ')}. Add your own with the palette option of blockWorld.`); return i }
  of(name: string): Block { return this.list[this.id(name)]! }
}

// ---- Tiles for blocks of a game ----------------------------------------------

const REGIONS = [['#4c8c3e', '#4c8c3e'], ['#a5a552', '#a5a552'], ['#7ba36a', '#7ba36a']] as const
function regional(p: Pen, part: number, c: string) { const t = ramp(tint(c), part ? 5 : 5, part ? 0.055 : 0.042); if (part) { even(p, tiles.color('dirt'), 0); hem(p, tint(c)) } else { p.grain(t, { sx: 3.4, rough: 0.5 }); for (let i = 0; i < 9; i++) { const x = p.rng.int(0, 15), y = p.rng.int(0, 14); p.px(x, y, ramp(tint(c), 5, 0.07)[4]!).px(x, y + 1, t[1]!) } } }
/** When a game changes the colour of grass, the regions follow half way. */
function tint(c: string) { const g = parseInt(tiles.color('grass').slice(1), 16), a = parseInt(c.slice(1), 16); if (tiles.color('grass') === '#69a546') return a; let out = 0; for (const s of [16, 8, 0]) out |= Math.round((((a >> s) & 255) + ((g >> s) & 255) * 2) / 3) << s; return out }
const even = (p: Pen, c: ColorLike, light: number) => { p.grain(ramp(c, 5, 0.042), { sx: 3, sy: 2.6, rough: 0.5 }); if (light) for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) p.glow(x, y, Math.min(1, light / 15) * 0.8) }
const hem = (p: Pen, c: ColorLike) => { const t = ramp(c, 5, 0.055); for (let x = 0; x < 16; x++) { const low = 3 + Math.floor(p.cloud(x, 0, 2, 16) * 3.4); for (let y = 0; y <= low; y++) p.px(x, y, t[y === low ? 0 : y === 0 ? 3 : p.rng.int(1, 3)]!) } }
const lode = (p: Pen, c: ColorLike, light: number) => { even(p, tiles.color('stone'), 0); const t = ramp(c, 5, 0.085); for (const [x, y] of [[2, 2], [10, 1], [6, 6], [12, 9], [1, 11], [8, 12]] as const) for (const [i, j, k] of [[1, 0, 4], [2, 0, 3], [0, 1, 3], [1, 1, 3], [2, 1, 1], [1, 2, 0], [0, 2, 1]] as const) { p.px(x + i, y + j, t[k]!); if (light) p.glow(x + i, y + j, Math.min(1, light / 7) * (k > 2 ? 0.9 : 0.5)) } }
const masonry = (p: Pen, c: ColorLike) => { const t = ramp(c, 6, 0.045), dark = ramp(c, 3, 0.16)[0]!; for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const r = y >> 2, q = x + (r % 2 ? 4 : 0); p.px(x, y, y % 4 === 3 || q % 8 === 7 ? dark : t[1 + ((r * 3 + ((q >> 3) % 2) * 5) % 3) + (y % 4 === 0 ? 1 : 0)]!) } }
const slats = (p: Pen, c: ColorLike) => { const t = ramp(c, 6, 0.045); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) p.px(x, y, t[y % 4 === 3 ? 0 : 2 + (y % 4 === 0 ? 1 : 0) + (p.cloud(x, y, 7, 1) > 0.6 ? 1 : 0)]!) }
