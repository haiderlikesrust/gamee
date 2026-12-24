import * as THREE from 'three'
import { shared as engineShared, textureLoads } from '../engine/materials'
import { hint, plain } from '../engine/plain'
import { cutaway, whenOpen } from '../engine/cutaway'
import { toColor, type ColorLike } from '../engine/math'
import { SCAN_TILES } from './scan-tiles'

// Photographic materials that need no texture coordinates. A surface is a photo
// tile plus an age: chipped edges, dirt in the corners, stains, dust, rain. All
// surfaces of one name share their pictures, so ask for as many looks as you like.

export type RealSurface =
  | 'concrete' | 'concrete-painted' | 'plaster' | 'plaster-damaged' | 'brick' | 'asphalt' | 'asphalt-cracked' | 'paving' | 'dirt' | 'gravel' | 'mud' | 'sand' | 'grass' | 'rock' | 'snow'
  | 'planks' | 'wood-painted' | 'metal-painted' | 'metal-bare' | 'metal-rusted' | 'corrugated' | 'galvanised' | 'rubber' | 'plastic' | 'glass' | 'glass-dirty' | 'fabric' | 'canvas'
  | 'camo-desert' | 'camo-urban' | 'camo-woodland' | 'camo-winter' | 'webbing' | 'leather' | 'skin' | 'tile' | 'roof-tile' | 'rubble' | 'bark' | 'gunmetal' | 'polymer'
  | 'brick-red' | 'stone-wall' | 'plaster-stone' | 'concrete-panel' | 'concrete-rebar' | 'cobble' | 'dirt-stony' | 'wood-floor'
  | 'metal-peeled' | 'steel-rusted' | 'galvanised-rusted' | 'corrugated-rusted' | 'tread-plate'

/** What a footstep or a bullet meets. */
export type SurfaceKind = 'concrete' | 'metal' | 'wood' | 'dirt' | 'glass' | 'fabric' | 'flesh' | 'water' | 'snow'

export interface SurfaceOptions {
  /** The average colour you want. Stains and grain stay. */
  tint?: ColorLike
  /** Chipped edges, flaked paint, scratches, 0 to 1. */
  wear?: number
  /** Grime in cavities, in corners, near the ground and in streaks, 0 to 1. */
  dirt?: number
  /** Always wet, 0 to 1, on top of the weather. */
  wet?: number
  /** 2 makes the pattern twice as big. */
  scale?: number
  /** Another part of the tile and of the stains. */
  seed?: number
  /** 'world': neighbours line up, for things that never move. 'object': the pattern travels with the mesh. */
  space?: 'world' | 'object'
  /** Dust on top faces, 0 to 1. */
  dust?: number
  /** Snow on top faces, 0 to 1. The weather can add more. */
  snow?: number
  /** Height of the ground this stands on. Splashed dirt climbs from here. false: no ground near. */
  base?: number | false
  /** Turns the pattern, radians. Math.PI / 2 lays planks flat. */
  turn?: number
  /** Added to the roughness, -1 to 1. Negative is shinier. */
  gloss?: number
  /** Multiplies the tint with the geometry's color attribute. The geometry must have one. */
  vertexColors?: boolean
  doubleSided?: boolean
  /** Glass only: 0 is a dark mirror you cannot see through, 1 is clear. */
  clear?: number
  /** A material of its own that you may change, flash and dispose. Default is shared by everybody. */
  own?: boolean
}

type V4 = { value: THREE.Vector4 }
export type RealMaterial = THREE.MeshStandardMaterial & {
  /** rgb and strength of a hit flash. Give the material own: true first. */
  flash: V4
  real: Record<string, THREE.IUniform>
}

export interface Recipe {
  tile: TileName
  kind: SurfaceKind
  /** Metres per repeat. */
  size?: number
  /** Metres of the stain pattern. Default: size. Cloth is woven much finer than it gets dirty. */
  stain?: number
  /** Depth of soft creases, metres. */
  folds?: number
  /** Metres of depth that close-ups shift by. */
  relief?: number
  /** Multiplies the bumps of the tile. */
  bump?: number
  /** Regular patterns must not be shifted around. */
  regular?: boolean
  tint?: ColorLike
  /** Share of the photo's differences in hue, and in light and dark, that stay. */
  keep?: number
  contrast?: number
  /** How much darker the low spots are than in the photo, 0 to 1: mortar, cracks. */
  joint?: number
  /** Only parts of the tile higher than this take the tint: paint, not the rust under it. */
  tintAbove?: number
  rough: [number, number]
  metal?: number
  /** Red-brown parts are rust and not metal. */
  rust?: boolean
  /** Fine grain up close, and scratches instead of grain. */
  grain?: number
  scratch?: number
  /** Coat of paint on the tile: colour, share that is still there. */
  paint?: { color: ColorLike; cover: number; rough: number }
  /** What shows where an edge is chipped, how wide in metres, its roughness and metalness. */
  bare?: { color: ColorLike; width: number; rough: number; metal?: number }
  wear?: number
  dirt?: number
  dust?: number
  /** How much darker when wet. */
  soak?: number
  /** Large soft colour variation. */
  vary?: number
  streaks?: number
  /** Radius of the light on edges, metres. */
  bevel?: number
  fuzz?: number
  camo?: { colors: [ColorLike, ColorLike, ColorLike, ColorLike]; size: number; pixel?: number }
  skin?: boolean
  glass?: number
  /** Regular waves across the surface: metres per wave and depth. */
  waves?: [number, number]
  /** Square ceramic tiles: metres per tile and joint width. */
  grid?: [number, number]
  space?: 'world' | 'object'
}

const STONE = { color: '#a5a094', width: 0.03, rough: 0.95 }
const STEEL = { color: '#8b8a86', width: 0.012, rough: 0.42, metal: 1 }
const cloth = (o: Partial<Recipe>): Recipe => ({ tile: 'canvas', kind: 'fabric', size: 0.034, stain: 0.9, folds: 0.012, bump: 1, rough: [0.82, 0.98], grain: 0, wear: 0.25, dirt: 0.35, vary: 0.35, soak: 0.55, fuzz: 0.5, bevel: 0.004, space: 'object', ...o })

const RECIPES: Record<RealSurface, Recipe> = {
  concrete: { tile: 'concrete', kind: 'concrete', size: 3.2, tint: '#99958b', keep: 0.75, rough: [0.62, 0.96], grain: 0.8, bare: STONE, wear: 0.45, dirt: 0.5, streaks: 0.7, vary: 0.5, soak: 0.5, bevel: 0.012 },
  'concrete-painted': { tile: 'concrete', kind: 'concrete', size: 3.2, rough: [0.6, 0.95], grain: 0.5, paint: { color: '#86847b', cover: 0.84, rough: 0.6 }, bare: STONE, wear: 0.5, dirt: 0.5, streaks: 0.8, vary: 0.4, soak: 0.45, bevel: 0.012 },
  plaster: { tile: 'plaster-clean', kind: 'concrete', size: 2.4, tint: '#aba497', contrast: 0.8, rough: [0.3, 0.69], grain: 1, bare: { color: '#9c8f7c', width: 0.03, rough: 0.95 }, wear: 0.4, dirt: 0.5, streaks: 0.9, vary: 0.6, soak: 0.5, bevel: 0.012 },
  'plaster-damaged': { tile: 'plaster', kind: 'concrete', size: 3.6, relief: 0.012, bump: 0.5, contrast: 0.75, tintAbove: 0.52, rough: [0.72, 0.97], grain: 0.9, bare: { color: '#8f6a55', width: 0.05, rough: 0.95 }, wear: 0.6, dirt: 0.6, streaks: 0.8, vary: 0.5, soak: 0.5, bevel: 0.015 },
  brick: { tile: 'brick', kind: 'concrete', size: 2.1, relief: 0.005, bump: 0.6, regular: true, tint: '#75604f', keep: 0.95, contrast: 0.88, joint: 0.22, rough: [0.39, 0.91], grain: 0.8, bare: { color: '#7d5544', width: 0.022, rough: 0.95 }, wear: 0.45, dirt: 0.45, streaks: 0.45, vary: 0.6, soak: 0.5, bevel: 0.01 },
  asphalt: { tile: 'asphalt', kind: 'concrete', size: 1.7, bump: 0.5, tint: '#55524e', keep: 0.5, contrast: 0.6, rough: [0.72, 0.96], grain: 0.6, dirt: 0.35, vary: 0.6, soak: 0.45, wear: 0.3 },
  'asphalt-cracked': { tile: 'asphalt-cracked', kind: 'concrete', size: 3.8, relief: 0.004, bump: 0.42, tint: '#524f4b', keep: 0.45, contrast: 0.52, rough: [0.7, 0.96], grain: 0.8, dirt: 0.45, vary: 0.6, soak: 0.45, wear: 0.4 },
  paving: { tile: 'paving', kind: 'concrete', size: 2.4, relief: 0.006, bump: 0.65, contrast: 0.8, regular: true, rough: [0.62, 0.95], grain: 0.7, bare: STONE, wear: 0.4, dirt: 0.45, vary: 0.5, soak: 0.5, bevel: 0.012 },
  dirt: { tile: 'dirt', kind: 'dirt', size: 2.8, relief: 0.02, tint: '#776a5c', keep: 0.8, rough: [0.84, 1], grain: 0.8, dirt: 0.2, vary: 0.6, soak: 0.55 },
  gravel: { tile: 'rubble', kind: 'dirt', size: 1.05, relief: 0.012, tint: '#77736c', keep: 0.25, rough: [0.72, 0.96], grain: 0.3, dirt: 0.35, vary: 0.45, soak: 0.45 },
  mud: { tile: 'mud', kind: 'dirt', size: 2.8, relief: 0.045, tint: '#52473b', keep: 0.7, rough: [0.3, 0.86], grain: 0.35, dirt: 0.1, vary: 0.5, soak: 0.35 },
  sand: { tile: 'sand', kind: 'dirt', size: 2.4, relief: 0.016, tint: '#a19078', keep: 0.6, rough: [0.58, 0.74], grain: 1, dirt: 0.1, vary: 0.4, soak: 0.5 },
  grass: { tile: 'grass', kind: 'dirt', size: 2.6, relief: 0.03, tint: '#625f47', keep: 0.75, rough: [0.78, 0.98], dirt: 0.25, vary: 0.6, soak: 0.35, fuzz: 0.25 },
  rock: { tile: 'rock', kind: 'concrete', size: 3.6, relief: 0.05, rough: [0.62, 0.95], grain: 0.9, bare: { color: '#8a857c', width: 0.03, rough: 0.9 }, wear: 0.3, dirt: 0.35, vary: 0.5, soak: 0.45, bevel: 0.03 },
  snow: { tile: 'snow', kind: 'snow', size: 2.4, relief: 0.013, tint: '#cfd4d9', keep: 0, contrast: 0.5, rough: [0.41, 0.64], grain: 1, vary: 0.12, soak: 0.25, bevel: 0.04 },
  planks: { tile: 'planks', kind: 'wood', size: 1.5, relief: 0.012, regular: true, rough: [0.62, 0.93], grain: 0.25, bare: { color: '#a58d70', width: 0.014, rough: 0.85 }, wear: 0.4, dirt: 0.4, streaks: 0.3, vary: 0.45, soak: 0.55, bevel: 0.006 },
  'wood-painted': { tile: 'planks', kind: 'wood', size: 1.5, relief: 0.01, regular: true, rough: [0.6, 0.93], grain: 0.2, paint: { color: '#69786f', cover: 0.74, rough: 0.55 }, bare: { color: '#94806a', width: 0.016, rough: 0.85 }, wear: 0.5, dirt: 0.4, streaks: 0.4, vary: 0.35, soak: 0.4, bevel: 0.006 },
  'metal-painted': { tile: 'metal-painted', kind: 'metal', size: 2.2, tint: '#5b6054', tintAbove: 0.5, rough: [0.34, 0.86], metal: 1, rust: true, scratch: 0.5, bare: { color: '#5d4a3c', width: 0.014, rough: 0.7, metal: 0.4 }, wear: 0.5, dirt: 0.45, streaks: 0.7, vary: 0.3, soak: 0.1, bevel: 0.006 },
  'metal-bare': { tile: 'steel', kind: 'metal', size: 1.4, tint: '#8c8b88', rough: [0.28, 0.62], metal: 1, scratch: 1, bare: STEEL, wear: 0.4, dirt: 0.4, streaks: 0.3, vary: 0.3, soak: 0.05, bevel: 0.005 },
  'metal-rusted': { tile: 'metal-rusted', kind: 'metal', size: 2, rough: [0.62, 0.98], metal: 1, rust: true, grain: 0.7, bare: { color: '#6b4128', width: 0.02, rough: 0.9 }, wear: 0.4, dirt: 0.35, streaks: 0.5, vary: 0.5, soak: 0.3, bevel: 0.005 },
  corrugated: { tile: 'metal-painted', kind: 'metal', size: 3, tint: '#7c7f7b', tintAbove: 0.5, rough: [0.38, 0.85], metal: 1, rust: true, waves: [0.076, 0.018], scratch: 0.3, bare: { color: '#6d4a34', width: 0.02, rough: 0.8, metal: 0.2 }, wear: 0.5, dirt: 0.55, streaks: 1, vary: 0.4, soak: 0.1 },
  galvanised: { tile: 'steel', kind: 'metal', size: 2, tint: '#a2a7a8', rough: [0.34, 0.66], metal: 0.85, scratch: 0.6, bare: STEEL, wear: 0.3, dirt: 0.4, streaks: 0.7, vary: 0.35, soak: 0.05, bevel: 0.005 },
  rubber: { tile: 'concrete', kind: 'fabric', size: 0.7, bump: 0.35, tint: '#23221f', rough: [0.72, 0.95], grain: 0.7, dirt: 0.5, dust: 0.2, vary: 0.3, soak: 0.15, bevel: 0.006, bare: { color: '#3a3936', width: 0.01, rough: 0.95 }, wear: 0.3, space: 'object' },
  plastic: { tile: 'steel', kind: 'wood', size: 0.6, bump: 0.5, tint: '#504e49', rough: [0.42, 0.7], grain: 0.35, scratch: 0.5, dirt: 0.35, vary: 0.2, soak: 0.05, bevel: 0.004, bare: { color: '#7b817c', width: 0.004, rough: 0.7 }, wear: 0.3, space: 'object' },
  glass: { tile: 'steel', kind: 'glass', size: 2, bump: 0.08, tint: '#10161a', rough: [0.02, 0.08], glass: 0.12, dirt: 0.25, streaks: 0.15, vary: 0 },
  'glass-dirty': { tile: 'concrete', kind: 'glass', size: 1.8, bump: 0.05, tint: '#141a1c', rough: [0.05, 0.4], glass: 0.55, dirt: 0.8, streaks: 0.45, vary: 0 },
  fabric: cloth({ tint: '#5b5a50' }),
  canvas: cloth({ size: 0.075, stain: 1.6, bump: 1.2, tint: '#6d6751', dirt: 0.5 }),
  'camo-desert': cloth({ camo: { colors: ['#8f836d', '#74684f', '#a69a82', '#5a5143'], size: 0.75 } }),
  'camo-urban': cloth({ camo: { colors: ['#6f7173', '#4b4d4f', '#8e9091', '#303233'], size: 0.7, pixel: 0.007 } }),
  'camo-woodland': cloth({ camo: { colors: ['#55563f', '#3f4433', '#665b47', '#25251f'], size: 0.75 } }),
  'camo-winter': cloth({ camo: { colors: ['#b3b6b7', '#8d9193', '#c3c6c7', '#62666a'], size: 0.75 } }),
  webbing: cloth({ size: 0.05, stain: 0.5, folds: 0.004, bump: 1.5, tint: '#585340', rough: [0.72, 0.92], fuzz: 0.25, wear: 0.35 }),
  leather: { tile: 'skin', kind: 'fabric', size: 0.16, bump: 1.5, tint: '#33261c', rough: [0.38, 0.72], dirt: 0.3, vary: 0.35, soak: 0.25, bevel: 0.004, bare: { color: '#6d5139', width: 0.006, rough: 0.7 }, wear: 0.5, space: 'object' },
  skin: { tile: 'skin', kind: 'flesh', size: 0.13, bump: 0.8, tint: '#917562', keep: 0.5, rough: [0.42, 0.62], dirt: 0.12, vary: 0.25, soak: 0.1, skin: true, space: 'object' },
  tile: { tile: 'tile', kind: 'concrete', size: 1.2, bump: 0.7, contrast: 0.8, regular: true, tint: '#b0b2aa', rough: [0.02, 0.8], dirt: 0.55, streaks: 0.4, vary: 0.25, soak: 0.1, bevel: 0.006, bare: STONE, wear: 0.3 },
  'roof-tile': { tile: 'roof-tile', kind: 'concrete', size: 2.2, relief: 0.03, regular: true, rough: [0.7, 0.95], grain: 0.6, dirt: 0.4, vary: 0.5, soak: 0.5, wear: 0.3, bevel: 0.01 },
  rubble: { tile: 'rubble', kind: 'concrete', size: 2.6, relief: 0.05, rough: [0.78, 0.98], grain: 0.7, dirt: 0.4, vary: 0.45, soak: 0.5, wear: 0.2 },
  bark: { tile: 'bark', kind: 'wood', size: 1.1, relief: 0.03, rough: [0.78, 0.97], grain: 0.4, dirt: 0.3, vary: 0.5, soak: 0.5, space: 'object' },
  gunmetal: { tile: 'steel', kind: 'metal', size: 0.3, bump: 0.35, tint: '#2e2d2b', rough: [0.36, 0.6], metal: 0.75, grain: 0.12, scratch: 0.6, bare: { color: '#9a9995', width: 0.0022, rough: 0.35, metal: 1 }, wear: 0.4, dirt: 0.25, vary: 0.2, soak: 0.02, bevel: 0.0012, space: 'object' },
  polymer: { tile: 'concrete', kind: 'metal', size: 0.12, bump: 0.35, tint: '#262725', rough: [0.55, 0.78], grain: 0.8, scratch: 0.25, bare: { color: '#4d4d49', width: 0.002, rough: 0.5 }, wear: 0.3, dirt: 0.3, vary: 0.2, soak: 0.02, bevel: 0.0016, space: 'object' },
  'brick-red': { tile: 'brick-red', kind: 'concrete', size: 1.5, relief: 0.004, bump: 0.6, regular: true, keep: 0.8, contrast: 0.8, joint: 0.12, rough: [0.55, 0.82], grain: 0.8, bare: { color: '#7d5544', width: 0.022, rough: 0.95 }, wear: 0.45, dirt: 0.45, streaks: 0.45, vary: 0.6, soak: 0.5, bevel: 0.01 },
  'stone-wall': { tile: 'stone-wall', kind: 'concrete', size: 2.6, relief: 0.006, bump: 0.75, regular: true, keep: 0.8, contrast: 0.85, joint: 0.3, rough: [0.42, 0.82], grain: 0.8, bare: STONE, wear: 0.45, dirt: 0.45, streaks: 0.45, vary: 0.6, soak: 0.5, bevel: 0.02 },
  'plaster-stone': { tile: 'plaster-stone', kind: 'concrete', size: 3.4, relief: 0.01, bump: 0.6, tint: '#a29c8f', tintAbove: 0.55, rough: [0.33, 0.87], grain: 0.9, bare: { color: '#8f6a55', width: 0.05, rough: 0.95 }, wear: 0.6, dirt: 0.6, streaks: 0.8, vary: 0.5, soak: 0.5, bevel: 0.015 },
  'concrete-panel': { tile: 'concrete-panel', kind: 'concrete', size: 4.8, regular: true, tint: '#a19d93', keep: 0.75, rough: [0.51, 0.85], grain: 0.8, bare: STONE, wear: 0.45, dirt: 0.4, streaks: 0.7, vary: 0.5, soak: 0.5, bevel: 0.012 },
  'concrete-rebar': { tile: 'concrete-rebar', kind: 'concrete', size: 3, relief: 0.02, tint: '#99958b', keep: 0.75, rough: [0.51, 0.84], grain: 0.8, bare: STONE, wear: 0.45, dirt: 0.5, streaks: 0.7, vary: 0.5, soak: 0.5, bevel: 0.012 },
  cobble: { tile: 'cobble', kind: 'concrete', size: 5.4, relief: 0.01, regular: true, rough: [0.33, 0.76], grain: 0.7, bare: STONE, wear: 0.4, dirt: 0.45, vary: 0.5, soak: 0.5, bevel: 0.012 },
  'dirt-stony': { tile: 'dirt-stony', kind: 'dirt', size: 2.1, relief: 0.012, keep: 0.8, rough: [0.36, 0.83], grain: 0.8, dirt: 0.2, vary: 0.6, soak: 0.55 },
  'wood-floor': { tile: 'wood-floor', kind: 'wood', size: 1.9, regular: true, rough: [0.57, 0.69], grain: 0.25, bare: { color: '#a58d70', width: 0.014, rough: 0.85 }, wear: 0.4, dirt: 0.4, streaks: 0.3, vary: 0.45, soak: 0.55, bevel: 0.006 },
  'metal-peeled': { tile: 'metal-peeled', kind: 'metal', size: 2, tint: '#5b6054', tintAbove: 0.48, rough: [0.15, 0.95], metal: 1, rust: true, scratch: 0.5, bare: { color: '#5d4a3c', width: 0.014, rough: 0.7, metal: 0.4 }, wear: 0.5, dirt: 0.45, streaks: 0.7, vary: 0.3, soak: 0.1, bevel: 0.006 },
  'steel-rusted': { tile: 'steel-rusted', kind: 'metal', size: 1.5, tint: '#85807b', keep: 0.7, rough: [0.18, 0.86], metal: 0.9, rust: true, scratch: 1, bare: STEEL, wear: 0.4, dirt: 0.4, streaks: 0.3, vary: 0.3, soak: 0.05, bevel: 0.005 },
  'galvanised-rusted': { tile: 'galvanised-rusted', kind: 'metal', size: 2.6, regular: true, keep: 0.7, contrast: 0.85, rough: [0.23, 0.86], metal: 0.85, rust: true, scratch: 0.6, bare: STEEL, wear: 0.3, dirt: 0.4, streaks: 0.7, vary: 0.35, soak: 0.05, bevel: 0.005 },
  'corrugated-rusted': { tile: 'corrugated-rusted', kind: 'metal', size: 2.4, tint: '#5f564d', tintAbove: 0.48, keep: 0.7, rough: [0.46, 1], metal: 1, rust: true, waves: [0.076, 0.018], scratch: 0.3, bare: { color: '#6d4a34', width: 0.02, rough: 0.8, metal: 0.2 }, wear: 0.5, dirt: 0.55, streaks: 1, vary: 0.4, soak: 0.1 },
  'tread-plate': { tile: 'tread-plate', kind: 'metal', size: 0.8, regular: true, tint: '#72716d', rough: [0.2, 0.73], metal: 1, scratch: 1, bare: STEEL, wear: 0.4, dirt: 0.4, streaks: 0.3, vary: 0.3, soak: 0.05, bevel: 0.005 },
}

export const recipeOf = (name: RealSurface): Recipe => RECIPES[name]
export const REAL_SURFACES = Object.keys(RECIPES) as RealSurface[]
export const isRealSurface = (name: string): name is RealSurface => Object.hasOwn(RECIPES, name)

// ---- Weather ----------------------------------------------------------------

/** x wet, y rain falling, z snow, w detail level 0 to 2. One object for every surface. */
export const realWeather = { value: new THREE.Vector4(0, 0, 0, 2) }
/** Colour of the grime and of the dust that settles. */
export const realGrime = { dirt: { value: new THREE.Color('#3f372c') }, dust: { value: new THREE.Color('#8d8068') } }

/** Weather for every surface at once: wet 1 is a rainy street with puddles, rain draws ripples, snow settles on top. */
export function surfaceWeather(o: { wet?: number; rain?: number; snow?: number; dirtColor?: ColorLike; dustColor?: ColorLike }) {
  const v = realWeather.value
  if (o.wet !== undefined) v.x = o.wet
  if (o.rain !== undefined) v.y = o.rain
  if (o.snow !== undefined) v.z = o.snow
  if (o.dirtColor !== undefined) realGrime.dirt.value.copy(toColor(o.dirtColor))
  if (o.dustColor !== undefined) realGrime.dust.value.copy(toColor(o.dustColor))
}

/** 2 everything, 1 no depth in close-ups, 0 plain. Textures of phones start at 1. */
export function surfaceQuality(level: number) { realWeather.value.w = level }

// ---- Tiles ------------------------------------------------------------------

/** One photo each, made by scripts/make-surface.ts. Colour, depth of the relief as a share of the tile width, steepest slope kept. */
const TILES = {
  concrete: ['#aaa08f', 0.004, 0.6], plaster: ['#aa9f8c', 0.012, 1.4], 'asphalt-cracked': ['#63605b', 0.006, 1.2], asphalt: ['#67645e', 0.005, 1],
  paving: ['#888075', 0.008, 1.2], dirt: ['#847462', 0.012, 1.2], mud: ['#524137', 0.03, 1.6], grass: ['#756f50', 0.03, 1.8], rock: ['#736f68', 0.035, 1.8], planks: ['#83776d', 0.007, 1.2],
  'metal-painted': ['#abaaa8', 0.0014, 0.6], 'metal-rusted': ['#573c31', 0.0035, 0.9], steel: ['#72716d', 0.0009, 0.3], canvas: ['#aea799', 0.007, 1.2], skin: ['#b8856b', 0.006, 0.8],
  bark: ['#6e665b', 0.045, 1.8], rubble: ['#8d837d', 0.035, 1.8], 'roof-tile': ['#846657', 0.016, 1.6],
  ...SCAN_TILES,
} as const satisfies Record<string, readonly [string, number, number]>
export type TileName = keyof typeof TILES
type Tex = { value: THREE.Texture }
interface TileSet { color: Tex; map: Tex; slope: { value: number }; images: [Picture?, Picture?]; baked: THREE.WebGLRenderTarget[] }

const flat = (c: number[], srgb = false) => { const t = new THREE.DataTexture(new Uint8Array(c), 1, 1); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; return t }
const GREY = flat([128, 128, 128, 0]), small = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
const sets = new Map<TileName, TileSet>(), macro: Tex = { value: GREY }, detail: Tex = { value: GREY }, camouflage: Tex = { value: GREY }
let gpu: THREE.WebGLRenderer | null = null, noises: THREE.WebGLRenderTarget[] = [], queued = false

type Picture = HTMLImageElement | ImageBitmap
/**
 * Loads a picture and has it unpacked beside the game. An ordinary image is only unpacked when the graphics card asks for it, and then everything waits.
 * It comes upside down, the way the graphics card wants it, because that cannot be turned round later.
 */
export async function unpacked(url: string): Promise<Picture> {
  const plain = () => new Promise<HTMLImageElement>((ok, no) => new THREE.ImageLoader().load(url, ok, undefined, () => no(new Error(url))))
  if (typeof createImageBitmap !== 'function') return plain()
  try { const r = await fetch(url); if (!r.ok) throw new Error(url); return await createImageBitmap(await r.blob(), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }) } catch { return plain() }
}
const image = (url: string) => {
  const p = unpacked(url)
  // The loading screen waits for these.
  const quiet = p.catch(() => { console.warn(`Surface picture ${url} could not be loaded. Its surfaces stay plain.`) })
  textureLoads.add(quiet); void quiet.then(() => textureLoads.delete(quiet))
  return p
}

/** The pictures of a tile. Plain colour until they have arrived. */
export function tileSet(name: TileName): TileSet {
  let s = sets.get(name)
  if (s) return s
  const c = new THREE.Color(TILES[name][0]).getHex(), set: TileSet = { color: { value: flat([c >> 16, (c >> 8) & 255, c & 255, 255], true) }, map: { value: flat([128, 128, 160, 150]) }, slope: { value: TILES[name][2] }, images: [], baked: [] }
  sets.set(name, (s = set))
  const at = `/game-assets/real/${name in SCAN_TILES ? 'surface-scan' : 'surface'}/${name}`
  // Without a graphics card a surface keeps the plain colour.
  if (plain.on) return s
  void Promise.all([image(`${at}-c.webp`), image(`${at}-m.webp`)]).then((i) => { set.images = i; soon() }, () => {})
  return s
}

const BAKE_HEAD = /* glsl */ `precision highp float; precision highp int; in vec2 vUv; out vec4 o;
uint hh(uvec2 v){ v = v * 1664525u + 1013904223u; v.x += v.y * 1664525u; v.y += v.x * 1664525u; v ^= v >> 16u; v.x += v.y * 1664525u; v.y += v.x * 1664525u; v ^= v >> 16u; return v.x ^ v.y; }
float rnd(ivec2 p, int n){ return float(hh(uvec2(p + n * 7919)) & 0xffffffu) / 16777215.; }
float ns(vec2 uv, ivec2 f, int n){ vec2 p = uv * vec2(f); ivec2 i = ivec2(floor(p)); vec2 k = fract(p); k = k * k * k * (k * (k * 6. - 15.) + 10.); ivec2 a = ((i % f) + f) % f, b = (a + 1) % f; return mix(mix(rnd(a, n), rnd(ivec2(b.x, a.y), n), k.x), mix(rnd(ivec2(a.x, b.y), n), rnd(b, n), k.x), k.y); }
float fb(vec2 uv, ivec2 f, int oct, float keep, int n){ float s = 0., a = 1., t = 0.; for (int i = 0; i < oct; i++) { s += ns(uv, f, n + i) * a; t += a; a *= keep; f *= 2; uv += .137; } return s / t; }
float even(float x, float w){ return smoothstep(.5 - w, .5 + w, x); }
`
const BAKES = {
  color: 'uniform sampler2D t, h; void main(){ o = vec4(texture(t, vUv).rgb, texture(h, vUv).b); }',
  // Slopes from the height picture, fine and broad together. x and y share one scale: metres up per metre along.
  map: `uniform sampler2D h; uniform float uAmp, uTop; uniform vec2 uPx;
    float H(vec2 d, float l){ return textureLod(h, vUv + d, l).g; }
    vec2 G(float k, float l){ vec2 e = uPx * k; vec2 a = vec2(H(vec2(e.x, 0.), l) - H(vec2(-e.x, 0.), l), H(vec2(0., e.y), l) - H(vec2(0., -e.y), l)) * 2.;
      a += vec2(H(e, l) - H(vec2(-e.x, e.y), l) + H(vec2(e.x, -e.y), l) - H(-e, l), H(e, l) + H(vec2(-e.x, e.y), l) - H(vec2(e.x, -e.y), l) - H(-e, l)); return a / (8. * e); }
    void main(){ vec2 s = (G(1., 0.) * .7 + G(2., 1.) * .4 + G(5., 2.) * .25) * uAmp / uTop; vec3 m = texture(h, vUv).rgb; o = vec4(clamp(s, -1., 1.) * .5 + .5, m.r, m.g); }`,
  // Stains, chips, streaks and puddles for all surfaces.
  macro: `void main(){ vec2 w = vec2(fb(vUv, ivec2(5), 4, .5, 40), fb(vUv, ivec2(5), 4, .5, 60)) - .5;
    float r = even(fb(vUv + w * .12, ivec2(3), 6, .55, 1), .24), c = fb(vUv + w * .09, ivec2(7), 7, .62, 11), k = abs(fb(vUv - w * .05, ivec2(9), 5, .5, 21) - .5) * 2.;
    float s = fb(vUv + vec2(w.x * .02, 0.), ivec2(38, 2), 4, .6, 31) * .62 + fb(vUv, ivec2(9, 3), 3, .5, 35) * .38;
    o = vec4(r, even(c * .82 + (1. - k) * .18, .2), even(s, .23), even(fb(vUv + w * .06, ivec2(4), 3, .45, 51), .27)); }`,
  // Grain and scratches for close-ups.
  detail: `float D(vec2 u){ return fb(u, ivec2(24), 5, .72, 3) + pow(ns(u, ivec2(90), 9), 6.) * .5; }
    void main(){ float e = 1. / 512., d = D(vUv); vec2 s = vec2(D(vUv + vec2(e, 0.)) - D(vUv - vec2(e, 0.)), D(vUv + vec2(0., e)) - D(vUv - vec2(0., e))) * 1.9; float c = 0.;
    for (int i = 0; i < 120; i++) { vec2 p = vec2(rnd(ivec2(i, 1), 7), rnd(ivec2(i, 2), 7)), q = fract(vUv - p + .5) - .5; float a = rnd(ivec2(i, 3), 7) * 1.1 + (i % 4 == 0 ? 1.4 : -.3), l = .04 + .3 * pow(rnd(ivec2(i, 4), 7), 3.); vec2 t = vec2(cos(a), sin(a)); float along = dot(q, t), off = abs(dot(q, vec2(-t.y, t.x)) + along * along * (rnd(ivec2(i, 5), 7) - .5)); c = max(c, smoothstep(.0022, .0004, off) * smoothstep(l, l * .5, abs(along)) * (.3 + .7 * rnd(ivec2(i, 6), 7))); }
    o = vec4(clamp(s, -1., 1.) * .5 + .5, even(d * .9, .3), c); }`,
  // Three layers of brushed shapes, coloured by the camouflage.
  camo: `float L(int n, vec2 st, float cut, float soft){ vec2 r = vec2(vUv.x + vUv.y, vUv.y - vUv.x), w = vec2(fb(r, ivec2(4), 4, .55, n + 3), fb(r, ivec2(4), 4, .55, n + 6)) - .5; float v = fb(vUv + w * .24, ivec2(st), 6, .56, n); return smoothstep(cut - soft, cut + soft, v); }
    void main(){ o = vec4(L(101, vec2(4, 7), .505, .008), L(131, vec2(5, 9), .55, .008), L(171, vec2(5, 8), .585, .008), 1.); }`,
}

const quad = /*@__PURE__*/ (() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); const m = new THREE.Mesh(g); m.frustumCulled = false; const s = new THREE.Scene(); s.add(m); return { m, s, cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) } })()

/** Runs one of the bakes, or your own shader, into a repeating texture with all its smaller sizes. */
export function bakeTexture(frag: string, size: number, uniforms: Record<string, THREE.IUniform> = {}, srgb = false, repeat = true) {
  const r = gpu!, wrap = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping
  const rt = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: wrap, wrapT: wrap, colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace, anisotropy: Math.min(small ? 4 : 8, r.capabilities.getMaxAnisotropy()) })
  drawInto(rt, frag, uniforms)
  return rt
}

const presses = new Map<string, THREE.ShaderMaterial>()
/** One material per bake. It is kept, so its shader is built only once, however many pictures it makes. */
function press(frag: string, names: readonly string[]) {
  let m = presses.get(frag)
  if (!m) presses.set(frag, m = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: 'out vec2 vUv; void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: BAKE_HEAD + frag, uniforms: Object.fromEntries(names.map((k) => [k, { value: null }])), depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false }))
  return m
}
/** The bakes every level needs, for the lens to have them built early. */
export const bakeShaders = (): THREE.Material[] => [press(BAKES.macro, []), press(BAKES.detail, []), press(BAKES.camo, []), press(BAKES.color, ['t', 'h']), press(BAKES.map, ['h', 'uAmp', 'uTop', 'uPx'])]

/** Draws a full picture into a target, or into one layer of an array. */
export function drawInto(rt: THREE.WebGLRenderTarget, frag: string, uniforms: Record<string, THREE.IUniform>, layer = 0) {
  const r = gpu!, m = press(frag, Object.keys(uniforms))
  for (const k in uniforms) m.uniforms[k]!.value = uniforms[k]!.value
  const before = r.getRenderTarget(), auto = r.autoClear
  quad.m.material = m; r.autoClear = false
  r.setRenderTarget(rt, layer); r.render(quad.s, quad.cam); r.setRenderTarget(before)
  r.autoClear = auto
  for (const k in uniforms) m.uniforms[k]!.value = null
}

/** Turns the loaded pictures into textures. Runs between frames, as soon as pictures and graphics card are both there. */
function bake() {
  queued = false
  if (!gpu) return
  if (!noises.length) {
    noises = [bakeTexture(BAKES.macro, 512), bakeTexture(BAKES.detail, 512), bakeTexture(BAKES.camo, small ? 512 : 1024)]
    macro.value = noises[0]!.texture; detail.value = noises[1]!.texture; camouflage.value = noises[2]!.texture
  }
  for (const [name, s] of sets) {
    const [c, m] = s.images
    if (!c || !m || s.baked.length) continue
    const n = Math.min(c.width, small ? 512 : 1024), tex = (i: Picture, srgb: boolean) => { const t = new THREE.Texture(i); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; return t }
    const a = tex(c, true), b = tex(m, false), h = { value: b }
    s.baked = [bakeTexture(BAKES.color, n, { t: { value: a }, h }, true), bakeTexture(BAKES.map, n, { h, uAmp: { value: TILES[name][1] }, uTop: { value: TILES[name][2] }, uPx: { value: new THREE.Vector2(1 / m.width, 1 / m.height) } })]
    a.dispose(); b.dispose()
    s.color.value = s.baked[0]!.texture; s.map.value = s.baked[1]!.texture
  }
  for (const f of afterBake) f()
}
const afterBake = new Set<() => void>()
/** Counts how often the graphics card has lost its memory. */
export const card = { age: 0 }
/** Calls fn now if the graphics card is known, and again whenever its memory was lost. */
export function onBake(fn: () => void) { afterBake.add(fn); if (noises.length) fn() }
const soon = () => { if (queued || !gpu) return; queued = true; void (built ?? Promise.resolve()).then(() => { if (queued) bake() }) }
/** Bakes at once what still waits for its shaders. */
export function bakeNow() { if (queued) bake() }
let built: Promise<unknown> | null = null

/** Tells the surfaces which renderer draws them. Every material does this by itself when it is first compiled. The bakes wait for `shaders`, so that nobody stands still while the graphics card builds them. */
export function useRenderer(r: THREE.WebGLRenderer, shaders?: Promise<unknown>) {
  if (plain.on) return
  if (gpu === r) { if (!noises.length) soon(); return }
  gpu = r; if (shaders) built = shaders.catch(() => {}).then(() => { built = null })
  // A lost graphics card forgets everything that was drawn, so draw it again.
  r.domElement.addEventListener('webglcontextrestored', () => { card.age++; for (const t of noises) t.dispose(); noises = []; for (const s of sets.values()) { for (const t of s.baked) t.dispose(); s.baked = [] } soon() })
  soon()
}

/** The textures and values every surface shader needs. */
export const sharedUniforms = (flash: V4) => ({ tMacro: macro, tDetail: detail, uReal: realWeather, uDirtC: realGrime.dirt, uDustC: realGrime.dust, uRTime: engineShared.time, uFlash: flash })

// ---- Shader -----------------------------------------------------------------

const VERT_HEAD = /* glsl */ `
attribute vec4 aEdge; uniform vec2 uObject;
varying highp vec3 vRP; varying vec3 vRN; varying highp vec4 vRE;
`
const VERT_MAIN = /* glsl */ `
vRE = aEdge;
if (uObject.x > .5) {
  vec3 rs = vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz)), ro = vec3(0.);
  #ifdef USE_INSTANCING
  rs *= vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  ro = fract(instanceMatrix[3].xyz * vec3(.731, .517, .913)) * 7.;
  #endif
  vRP = position * rs + ro; vRN = normal / rs;
} else {
  vec4 rw = vec4(transformed, 1.);
  #ifdef USE_BATCHING
  rw = batchingMatrix * rw;
  #endif
  #ifdef USE_INSTANCING
  rw = instanceMatrix * rw;
  #endif
  vRP = (modelMatrix * rw).xyz; vRN = transformNormalByInverseViewMatrix(transformedNormal, viewMatrix);
}
`

/** Everything the surface shaders share. The ground and the decals build on it. */
export const FRAG_HEAD = /* glsl */ `
varying highp vec3 vRP; varying vec3 vRN; varying highp vec4 vRE;
uniform sampler2D tC, tM, tMacro, tDetail;
uniform vec3 uDirtC, uDustC, uBareC; uniform float uSlope, uGloss, uTintAbove, uRTime;
uniform vec4 uReal, uTile, uOff, uLook, uAge, uAge2, uTintC, uPaint, uBare, uFine, uBase, uWave, uFlash; uniform vec2 uGlass, uObject; uniform vec4 uKeep; uniform float uSkin;
// Filled while the tiles are read: colour, slope in mapping space, height, roughness, occlusion, stains.
vec3 rC = vec3(0.), rG = vec3(0.); float rH = 0., rR = 0., rAO = 0., rMetal = 0., rAlpha = 1., rJoint = 0., rFuzz = 0., rPool = 0., rTrod = 0.;
vec4 rM1 = vec4(0.), rM2 = vec4(0.), rD = vec4(0.); vec2 rBump = vec2(0.);
float rLum(vec3 c) { return dot(c, vec3(.2126, .7152, .0722)); }
float rSat(vec3 c) { float a = max(c.r, max(c.g, c.b)); return (a - min(c.r, min(c.g, c.b))) / max(a, .004); }
vec2 rHash(float n) { return fract(sin(vec2(n * 12.9898, n * 78.233 + 4.1)) * 43758.5453); }
vec2 rHash2(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
// Rings of rain drops on standing water, as a slope.
vec2 rRipple(vec2 p) {
  vec2 s = vec2(0.);
  for (int k = 0; k < 2; k++) {
    vec2 q = p * (k == 0 ? 5.5 : 8.7) + float(k) * 3.7, id = floor(q), h = rHash2(id + float(k) * 17.), f = fract(q) - .5 - (h - .5) * .5;
    float t = fract(uRTime * (.9 + h.x * .5) + h.y), d = length(f), w = (d - t * .45) * 34.;
    s += f / max(d, .02) * sin(w) * exp(-w * w * .06) * (1. - t) * step(.35, h.x) * .13;
  }
  return s;
}
void rMacro(vec2 q, vec2 qx, vec2 qy, float w) {
  float a = uPaint.z * .233, b = uPaint.z * 1.63;
  rM1 += textureGrad(tMacro, q * a + uOff.yx, qx * a, qy * a) * w;
  rM2 += textureGrad(tMacro, q.yx * b + uOff.xy, qx.yx * b, qy.yx * b) * w;
}
`

const FRAG_TILE = /* glsl */ `
uniform sampler2D tCamo; uniform vec3 uCamo[4]; uniform vec2 uCamoAt;
void realAdd(vec3 T, vec3 B, vec3 N, vec3 dx, vec3 dy, vec3 V, float dist, float w) {
  vec2 q = vec2(dot(vRP, T), dot(vRP, B)), qx = vec2(dot(dx, T), dot(dx, B)), qy = vec2(dot(dy, T), dot(dy, B));
  mat2 tr = mat2(uOff.z, -uOff.w, uOff.w, uOff.z);
  vec2 uv = tr * q * uTile.x + uOff.xy, ux = tr * qx * uTile.x, uy = tr * qy * uTile.x;
  vec4 keep = rM1; rMacro(q, qx, qy, w); vec4 m = (rM1 - keep) / w;
  if (uTile.y > 0. && dist < 11. && uReal.w > 1.5) {
    vec2 k = tr * vec2(dot(V, T), dot(V, B)) / max(dot(V, N), .3) * uTile.y * uTile.x * (1. - smoothstep(6., 11., dist)), o = vec2(0.);
    for (int i = 0; i < 3; i++) o = mix(o, (textureGrad(tM, uv + o, ux, uy).w - .75) * k, i == 0 ? 1. : .6);
    uv += o;
  }
  vec2 at = uv; float f = 0.; vec2 at2 = uv;
  if (uTile.w > .5) {
    // Every few metres another part of the photo, joined along the high and low spots.
    float l = m.a * 7. + (m.g - .5) * .9, i = floor(l); f = l - i;
    vec2 oa = rHash(i), ob = rHash(i + 1.); at += f < .5 ? oa : ob; at2 += f < .5 ? ob : oa;
  }
  vec4 a = textureGrad(tC, at, ux, uy), b = textureGrad(tM, at, ux, uy);
  if (f > .3 && f < .7) {
    vec4 b2 = textureGrad(tM, at2, ux, uy); float way = f < .5 ? 1. : -1.;
    f = smoothstep(.38, .62, .5 + (f - .5) * way + (b2.w - b.w) * .8 * smoothstep(.3, .4, f) * smoothstep(.7, .6, f));
    a = mix(a, textureGrad(tC, at2, ux, uy), f); b = mix(b, b2, f);
  }
  if (uReal.w > .5) {
    // The same photo, much bigger and blurred, so that a long wall shows no grid of repeats.
    vec3 far = textureGrad(tC, uv * .217 + .31, ux * 1.7, uy * 1.7).rgb, mean = textureLod(tC, vec2(.5), 12.).rgb;
    a.rgb *= mix(1., rLum(far) / max(rLum(mean), .01), .38);
  }
  vec2 s = (b.xy * 2. - 1.) * uSlope * uTile.z;
  if (uFine.x + uFine.y > 0. && dist < 9.) {
    float k = clamp(uTile.x * 8., 2.6, 40.), near = 1. - smoothstep(3., 9., dist);
    vec4 d = textureGrad(tDetail, uv * k / uTile.x + .21, ux * k / uTile.x, uy * k / uTile.x);
    s += (d.xy * 2. - 1.) * uFine.x * near * .55;
    rD += vec4(d.xy, d.z, d.w) * w * near;
    if (dist < 2.6) {
      // With the nose at the wall a photo is only blur: a finer grain takes over.
      float n2 = 1. - smoothstep(.5, 2.6, dist), k2 = k * 9. / uTile.x;
      vec4 d2 = textureGrad(tDetail, uv * k2 + .63, ux * k2, uy * k2);
      s += (d2.xy * 2. - 1.) * max(uFine.x, .5) * n2 * .4; a.rgb *= 1. + (d2.z - .5) * .5 * n2;
    }
  }
  s = s * tr;
  if (uWave.x > 0.) {
    float px = max(length(qx), length(qy)), p = q.x / uWave.x * 6.2831853, on = 1. - smoothstep(.2, .55, px / uWave.x);
    s.x += cos(p) * uWave.y / uWave.x * 3.14159 * on;
    b.w = mix(b.w, .5 + .5 * sin(p), .5 * on); a.a *= mix(1., .62 + .38 * smoothstep(-1., .4, sin(p)), on);
  }
  if (uWave.z > 0.) {
    vec2 c = q / uWave.z, id = floor(c), f = (.5 - abs(fract(c) - .5)) * uWave.z, h = rHash2(id);
    float px = max(length(qx), length(qy)), j = 1. - smoothstep(uWave.w * .5, uWave.w * .5 + max(px, .0008), min(f.x, f.y));
    // No two tiles are laid at quite the same angle. Reflections break at every joint.
    s += (h - .5) * .022; a.rgb *= .93 + h.x * .12; a.rgb = mix(a.rgb, vec3(.16, .15, .13), j * .8);
    rJoint += j * w; b.w = mix(.75, .05, j); a.a *= 1. - j * .4;
  }
  rC += a.rgb * w; rAO += a.a * w; rG += (T * s.x + B * s.y) * w; rR += b.z * w; rH += b.w * w;
}
`

/** Shading that follows once the tiles are read. Needs N, dist and wide. */
export const FRAG_AGE = /* glsl */ `
  vec3 up = transformNormalByInverseViewMatrix(normalize(vNormal), viewMatrix) * (gl_FrontFacing ? 1. : -1.);
  float wall = 1. - smoothstep(.35, .75, abs(up.y)), chipF = rM2.g * .62 + rM1.g * .38, pix = wide * .5;
  float mask = uTintAbove >= 0. ? smoothstep(uTintAbove - .07, uTintAbove + .07, rH) : 1.;
  rR = mix(uLook.x, uLook.y, rR); rAO = mix(1., rAO, min(1., uKeep.y * 1.5));
  vec3 mean = textureLod(tC, vec2(.5), 12.).rgb;
  vec3 want = mix(mean, uTintC.rgb, uTintC.a);
  #if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
  want *= mix(vec3(1.), vColor.rgb, uObject.y);
  #endif
  if (uPaint.x <= 0.) { vec3 k = rC / max(mean, vec3(.012)); k = mix(vec3(rLum(k)), k, uKeep.x); rC = mix(rC, mix(vec3(1.), k, uKeep.y) * want, mask); }
  rC *= 1. - uKeep.w * (1. - smoothstep(.22, .55, rH));
  rMetal = uLook.z;
  if (uLook.w > 0.) rMetal *= uTintAbove >= 0. ? (1. - mask) * (1. - smoothstep(.2, .45, rSat(rC))) : 1. - smoothstep(.2, .5, rSat(rC));
  // Soft change over metres, a little of it in hue.
  rC *= 1. + ((rM1.r - .5) * vec3(.72, .68, .6) + (rM2.r - .5) * .5 + (rM1.a - .5) * .3) * uAge2.y;
  if (uPaint.x > 0.) {
    float t = 1. - (1. - uPaint.x) * uAge.x * 2., on = smoothstep(t + .05, t - .03, chipF + (.5 - rH) * .22);
    vec3 coat = want * (1. + (rM1.a - .5) * .3) * mix(1., rLum(rC) / max(rLum(mean), .01), .3);
    rC = mix(rC, coat, on); rR = mix(rR, uPaint.y + (rM2.r - .5) * .18, on);
    rBump += vec2(dFdx(on), dFdy(on)) * .0007;
  }
  //CAMO
  if (uCamoAt.x > 0.) {
    vec3 an = abs(N); vec2 q = an.y > max(an.x, an.z) ? vRP.xz : an.x > an.z ? vRP.zy : vRP.xy, qx = dFdx(q), qy = dFdy(q);
    if (uCamoAt.y > 0.) q = (floor(q / uCamoAt.y) + .5) * uCamoAt.y;
    // A jump between two projections would read a tiny mip there.
    float big = length(wide) * uCamoAt.x; vec3 c = textureGrad(tCamo, q * uCamoAt.x + uOff.xy, clamp(qx * uCamoAt.x, -big, big), clamp(qy * uCamoAt.x, -big, big)).rgb;
    vec3 cloth = uCamo[0]; cloth = mix(cloth, uCamo[1], c.r); cloth = mix(cloth, uCamo[2], c.g); cloth = mix(cloth, uCamo[3], c.b);
    rC = rC / max(want, vec3(.02)) * cloth;
  }
  //END
  rFuzz = uFine.z;
  if (uFine.x + uFine.y > 0.) {
    rC *= 1. + (rD.z - .5) * step(.001, rD.z) * uFine.x * .5;
    float sc = rD.w * uFine.y * (.4 + uAge.x); rR = clamp(rR - sc * .22, .03, 1.); rC = mix(rC, rC * 1.5 + .02, sc * .5);
  }
  if (uPaint.w > 0.) { float c = rM2.r + rM2.a * .6 + rM1.g * .5; rBump += vec2(dFdx(c), dFdy(c)) * uPaint.w; rC *= .8 + rM2.r * .4; }
  float edge = 1e3, corner = 1e3;
  if (vRE.w > 1000.) {
    vec4 inner = step(vec4(4000.), vRE), d = abs(vRE - 2000. - inner * 4000.), dex = dFdx(vRE), dey = dFdy(vRE);
    vec4 o = d + inner * 1e3, c = d + (1. - inner) * 1e3;
    float m = min(min(o.x, o.y), min(o.z, o.w)), n = min(min(c.x, c.y), min(c.z, c.w));
    vec4 pick = vec4(equal(o, vec4(m))); vec2 gd = vec2(dot(dex, pick), dot(dey, pick));
    // Scaled meshes carry unscaled distances. The slope of the distance across the screen gives the scale back.
    float k = clamp(length(gd) / max(length(vec2(length(dFdx(vRP)), length(dFdy(vRP)))), 1e-7), .02, 60.);
    edge = m < 400. ? m : 1e3; corner = n < 400. ? n : 1e3;
    float r = max(uBare.w, pix * .8), s = clamp(1. - edge / r, 0., 1.);
    if (uBare.w > 0. && s > 0.) rBump += gd * s * min(1., uBare.w / (pix * .8)) * .9;
  }
  if (edge < .4 && uBare.x > 0.) {
    vec2 q = vec2(vRP.x + vRP.z * .81, vRP.y + vRP.z * .53) * min(.14 / uBare.x, 60.); float fine = textureGrad(tMacro, q, dFdx(q), dFdy(q)).g;
    float k = uAge.x * 1.9 * (1. - edge / (uBare.x * (.25 + 2.4 * rM1.g * fine))) - (chipF * .5 + fine * .75), on = smoothstep(.0, .12, k);
    rC = mix(rC, uBareC * (.62 + .5 * fine + .25 * rM2.r) * mix(1., clamp(rLum(rC) / max(rLum(want), .01), .5, 1.6), .5), on * .9); rR = mix(rR, uBare.y, on); rMetal = mix(rMetal, uBare.z, on); rFuzz *= 1. - on;
    rBump += vec2(dFdx(on), dFdy(on)) * -min(uBare.x * .12, .003); mask *= 1. - on;
  }
  {
    float cav = (1. - smoothstep(.12, .6, rH)) * .8 + (1. - rAO) * .7;
    float low = wall * exp(-max(vRP.y - uBase.x, 0.) * 2.6) * step(uBase.x - 1., vRP.y) * smoothstep(.1, .75, rM1.r * .6 + rM2.r * .5 + .12);
    float inC = exp(-corner * 7.) * (.45 + .8 * rM1.r), run = 0.;
    if (uAge2.z > 0. && wall > .2) {
      vec2 q = vec2(dot(vRP, normalize(vec3(N.z, 0., -N.x) + 1e-5)), vRP.y), w = vec2(.19, .06);
      run = smoothstep(.28, .7, rM2.r * .7 + rM1.a * .3) * smoothstep(.45, .9, textureGrad(tMacro, q * w + uOff.yx, dFdx(q) * w, dFdy(q) * w).b) * uAge2.z * wall;
    }
    float g = clamp(uAge.y * (cav * .9 + low * 1.3 + inC * 1.1 + run * .85 + max(rM1.r - .45, 0.) * uKeep.z * smoothstep(.2, .8, rM2.g * .7 + rM2.r * .3)), 0., 1.);
    rC = mix(rC, rC * .3 + uDirtC * .42, g * .82); rR = mix(rR, max(rR, .9), g * .75); rMetal *= 1. - g * .75; rJoint = max(rJoint, g);
    rAlpha = max(rAlpha, g);
  }
  float top = smoothstep(.55, .9, up.y + (rM2.r - .5) * .35 + (rH - .5) * .12);
  if (uAge.w > 0.) {
    float d = top * clamp(uAge.w * (.35 + 1.3 * rM1.r) + (1. - rAO) * .4, 0., 1.) * min(1., uAge.w * 3.);
    rC = mix(rC, uDustC * (.8 + .4 * rM2.r), d * .72); rR = mix(rR, .97, d); rMetal *= 1. - d; rG *= 1. - d * .4;
  }
  float wet = clamp(uReal.x * mix(.2, 1., smoothstep(-.6, .1, up.y)) + uAge.z, 0., 1.);
  if (wet > 0.) {
    float soak = uAge2.x, flatly = smoothstep(.93, .99, up.y), film = wet * mix(.22 + .5 * smoothstep(.3, .7, rM2.r), 1., flatly);
    rC *= mix(1., 1. - soak, film * (1. - rMetal * .8)); rR = mix(rR, max(.07, rR * mix(.5, .38, flatly)), film);
    // Water stands where the ground is low, and the same place is dry earth a hand higher.
    float pool = uObject.x > .5 ? 0. : flatly * smoothstep(.02, .3, edge) * smoothstep(.0, .1 + min(dist * .004, .3), wet * .98 - 1.06 + rPool - (rH - .35) * .22 - (rM1.a * .72 + rM2.a * .28 - .5) * 2.1);
    rC = mix(rC, rC * .5 + vec3(.004, .0035, .0025), pool * .85); rR = mix(rR, .035, pool); rMetal *= 1. - pool; rAO = mix(rAO, 1., pool);
    rG *= 1. - pool * .97; rBump *= 1. - pool; rFuzz *= 1. - film;
    if (uReal.y > 0. && pool > .05 && dist < 11.) { vec2 k = rRipple(vRP.xz) * uReal.y * pool * (1. - smoothstep(3., 11., dist)); rG += vec3(k.x, 0., k.y); }
  }
  float white = clamp(uReal.z + uAge2.w - rTrod, 0., 1.);
  if (white > 0.) {
    float s = smoothstep(.0, .22, white * 1.35 - (1. - top) * 1.25 - (rH - .3) * .35 - (rM1.a - .4) * .5 - (1. - white) * .35);
    // The wind leaves some at the foot of walls.
    s = max(s, wall * smoothstep(.0, .06, white * (.05 + .3 * rM1.a * rM2.r) - abs(vRP.y - uBase.x)));
    rC = mix(rC, vec3(.7, .74, .79) * (.93 + .14 * rM2.r), s); rR = mix(rR, .72, s); rMetal *= 1. - s; rG *= 1. - s * .7; rAO = mix(rAO, 1., s * .7); rFuzz *= 1. - s; rAlpha = max(rAlpha, s);
  }
  rC = clamp(rC, 0., .95); rR = clamp(rR + uGloss, .03, 1.);
  diffuseColor.rgb = rC;
`

const FRAG_MAIN = /* glsl */ `
{
  vec3 dx = dFdx(vRP), dy = dFdy(vRP), N = normalize(vRN), nw = fwidth(vRN);
  float dist = length(vViewPosition), wide = length(dx) + length(dy);
  vec3 V = uObject.x > .5 ? N : normalize(cameraPosition - vRP), w = vec3(1., 0., 0.), side = vec3(N.x < 0. ? -1. : 1., N.y < 0. ? -1. : 1., N.z < 0. ? -1. : 1.);
  // Flat faces, at any angle, get one undistorted projection that runs along the face.
  bool one = nw.x + nw.y + nw.z < .03 * wide, lying = abs(N.y) > .995;
  if (!one) { w = max(abs(N) - .28, 0.); w *= w; w = max(w / (w.x + w.y + w.z) - .03, 0.); w /= w.x + w.y + w.z; }
  // A loop instead of four calls: the shader then compiles in a third of the time.
  int faces = one ? 1 : 3;
  for (int i = 0; i < faces; i++) {
    float k = i == 0 ? w.x : i == 1 ? w.y : w.z;
    if (k <= 0.) continue;
    vec3 T, B, M;
    if (one) { M = N; T = lying ? vec3(1., 0., 0.) : normalize(vec3(N.z, 0., -N.x)); B = lying ? vec3(0., 0., -side.y) : cross(N, T); }
    else if (i == 0) { M = vec3(side.x, 0., 0.); T = vec3(0., 0., -side.x); B = vec3(0., 1., 0.); }
    else if (i == 1) { M = vec3(0., side.y, 0.); T = vec3(1., 0., 0.); B = vec3(0., 0., -side.y); }
    else { M = vec3(0., 0., side.z); T = vec3(side.z, 0., 0.); B = vec3(0., 1., 0.); }
    realAdd(T, B, M, dx, dy, V, dist, k);
  }
  #ifdef REAL_GLASS
  rAlpha = uGlass.y * .35;
  #endif
  ${FRAG_AGE}
}
`

const FRAG_NORMAL = /* glsl */ `
{
  vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx);
  float det = dot(sx, r1);
  vec2 dh = vec2(dot(rG, dFdx(vRP)), dot(rG, dFdy(vRP))) + rBump;
  normal = normalize(abs(det) * normal - sign(det) * (dh.x * r1 + dh.y * r2) + 1e-20);
  vec3 toEye = normalize(vViewPosition); float away = dot(normal, toEye);
  if (away < .04) normal = normalize(normal + toEye * (.04 - away));
  // Bumps smaller than a pixel become roughness, so nothing sparkles.
  vec3 nx = dFdx(normal), ny = dFdy(normal);
  roughnessFactor = pow(pow(roughnessFactor, 4.) + min(.4 * (dot(nx, nx) + dot(ny, ny)), .16), .25);
  totalEmissiveRadiance += uFlash.rgb * uFlash.a;
}
`

const FRAG_LIGHT = /* glsl */ `
void RE_Direct_Real(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
  IncidentLight l = directLight;
  float nl = dot(geometryNormal, l.direction);
  // Small hollows shadow themselves when the light comes in low.
  l.color *= clamp(max(nl, 0.) + 2. * rAO * rAO - 1. + .12, 0., 1.);
  RE_Direct_Physical(l, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
  if (uSkin > 0.)
  // Light that entered the skin comes out red, a little past the edge of the shadow.
  reflectedLight.directDiffuse += l.color * (clamp((nl + .35) / 1.35, 0., 1.) - max(nl, 0.)) * material.diffuseContribution * vec3(.24, .08, .05);
  if (rFuzz > 0.) reflectedLight.directDiffuse += l.color * max(nl, 0.) * material.diffuseContribution * rFuzz * .3 * pow(1. - saturate(dot(geometryNormal, geometryViewDir)), 3.);
}
#undef RE_Direct
#define RE_Direct RE_Direct_Real
`

const FRAG_AO = /* glsl */ `
{
  float nv = saturate(dot(geometryNormal, geometryViewDir)), below = saturate(1. + dot(reflect(-geometryViewDir, geometryNormal), nonPerturbedNormal) * 1.4);
  reflectedLight.indirectDiffuse *= computeMultiBounceOcclusion(rAO, material.diffuseContribution) * (1. + rFuzz * pow(1. - nv, 3.));
  reflectedLight.indirectSpecular *= computeMultiBounceOcclusion(computeSpecularOcclusion(nv, rAO, material.roughness), material.specularColorBlended) * below * below;
}
`

const FRAG_OPAQUE = /* glsl */ `
#ifdef REAL_GLASS
if (uGlass.x > 0.) {
  // Reflections stay at full strength however clear the pane is.
  float body = 1. - uGlass.x * (1. - clamp(rAlpha, 0., .95)), shine = clamp(max(totalSpecular.r, max(totalSpecular.g, totalSpecular.b)), 0., 1.), a = body + shine * (1. - body);
  gl_FragColor = vec4((totalDiffuse * body + totalSpecular + totalEmissiveRadiance) / max(a, .02), a);
} else
#endif
{
#include <opaque_fragment>
}
`

// ---- Materials --------------------------------------------------------------

const cache = new Map<string, RealMaterial>()
const v4 = (x: number, y: number, z: number, w: number): V4 => ({ value: new THREE.Vector4(x, y, z, w) })

function build(name: RealSurface, o: SurfaceOptions): RealMaterial {
  const r = RECIPES[name], set = tileSet(r.tile), size = (r.size ?? 3) * (o.scale ?? 1), glass = r.glass !== undefined, clear = glass ? o.clear ?? (name === 'glass' ? 0.75 : 0.45) : 0
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, vertexColors: true, side: o.doubleSided ? THREE.DoubleSide : THREE.FrontSide }) as RealMaterial
  // Always compiled in, white where a mesh has none, so that painted meshes need no second shader.
  ;(m as { defaultAttributeValues?: object }).defaultAttributeValues = { color: [1, 1, 1] }
  m.name = name
  m.userData.surface = name
  m.userData.surfaceKind = r.kind
  m.flash = v4(1, 1, 1, 0)
  if (clear > 0) { m.transparent = true; m.depthWrite = false; m.forceSinglePass = true }
  const space = o.space ?? r.space ?? 'world', wear = o.wear ?? r.wear ?? 0, dirt = o.dirt ?? r.dirt ?? 0, seed = o.seed ?? 0
  const tint = toColor(o.tint ?? r.paint?.color ?? r.tint ?? '#ffffff'), tinted = o.tint !== undefined || r.tint !== undefined || !!r.paint
  const bare = r.bare ?? { color: '#8f8a80', width: 0, rough: 0.9, metal: 0 }, bareColor = toColor(bare.color)
  // Chips of brick or wood take a hint of the asked colour, bare steel does not.
  if (o.tint !== undefined && !bare.metal) bareColor.lerp(toColor(o.tint).multiplyScalar(1.25), 0.3)
  const camo = r.camo
  const u: Record<string, THREE.IUniform> = {
    tC: set.color, tM: set.map, uSlope: set.slope, ...sharedUniforms(m.flash),
    uTile: v4(1 / size, space === 'world' ? r.relief ?? 0 : 0, (r.bump ?? 1) / (o.scale ?? 1), r.regular ? 0 : 1),
    uOff: v4(seed * 0.377, seed * 0.619, Math.cos(o.turn ?? 0), Math.sin(o.turn ?? 0)),
    uLook: v4(r.rough[0], r.rough[1], r.metal ?? 0, r.rust ? 1 : 0), uGloss: { value: o.gloss ?? 0 },
    uAge: v4(wear, dirt, o.wet ?? 0, o.dust ?? r.dust ?? 0), uAge2: v4(r.soak ?? 0.4, r.vary ?? 0.4, r.streaks ?? 0, o.snow ?? 0),
    uTintC: { value: new THREE.Vector4(tint.r, tint.g, tint.b, tinted ? 1 : 0) }, uTintAbove: { value: r.paint ? -1 : r.tintAbove ?? -1 },
    uPaint: v4(r.paint ? r.paint.cover : 0, r.paint?.rough ?? 0.6, 1 / (r.stain ? r.stain * (o.scale ?? 1) : size), r.folds ?? 0),
    uBareC: { value: bareColor }, uBare: v4(bare.width, bare.rough, bare.metal ?? 0, r.bevel ?? 0),
    uFine: v4(r.grain ?? 0, r.scratch ?? 0, r.fuzz ?? 0, 0), uBase: v4(o.base === false || o.base === undefined && space === 'object' ? -1e6 : o.base ?? 0, 0, 0, 0),
    uWave: v4(r.waves?.[0] ?? 0, r.waves?.[1] ?? 0, (r.grid?.[0] ?? 0) * (o.scale ?? 1), r.grid?.[1] ?? 0),
    uGlass: { value: new THREE.Vector2(clear, r.glass ?? 0) }, uKeep: v4(r.keep ?? 1, r.contrast ?? 1, glass ? 0.2 : 1.1, r.joint ?? 0),
  }
  u.tCamo = camouflage; u.uCamo = { value: (camo?.colors ?? ['#000', '#000', '#000', '#000']).map((c) => { const k = toColor(c); return new THREE.Vector3(k.r, k.g, k.b) }) }; u.uCamoAt = { value: new THREE.Vector2(camo ? 1 / (camo.size * (o.scale ?? 1)) : 0, camo?.pixel ?? 0) }
  u.uObject = { value: new THREE.Vector2(space === 'object' ? 1 : 0, o.vertexColors ? 1 : 0) }; u.uSkin = { value: r.skin ? 1 : 0 }
  m.real = u
  // One shader for all but glass, because every other one costs half a second at the start.
  if (glass) m.defines = { ...m.defines, REAL_GLASS: '' }
  m.onBeforeCompile = (s, renderer) => {
    useRenderer(renderer as THREE.WebGLRenderer)
    Object.assign(s.uniforms, u)
    dressShader(s, FRAG_MAIN, PLAIN)
  }
  m.customProgramCacheKey = () => (glass ? 'real-glass' : 'real')
  whenOpen(() => cutaway(m))
  // A plain clone would lose the shader, so it makes a second material of the same look.
  m.clone = function () { const c = build(name, { ...o, own: true }); c.side = this.side; return c as never }
  return m
}

/** The same without a graphics card: the middle colour of the photo, its tint or its paint. */
const PLAIN = /*@__PURE__*/ hint(`
diffuseColor.rgb = mix(textureLod(tC, vec2(.5), 12.).rgb, uTintC.rgb, uTintC.a);
if (uCamoAt.x > 0.) diffuseColor.rgb = (uCamo[0] + uCamo[1] + uCamo[2]) / 3.;
diffuseColor.rgb = mix(diffuseColor.rgb * mix(vec3(1.), vColor.rgb, uObject.y), uFlash.rgb, uFlash.a * .7);
#ifdef REAL_GLASS
diffuseColor.a = 1. - uGlass.x * .7;
#endif`)

/** Puts the surface shader into a standard three.js shader. The ground uses it with its own way of mixing tiles. */
export function dressShader(s: { vertexShader: string; fragmentShader: string }, main = FRAG_MAIN, plainly = '') {
  s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERT_HEAD}`).replace('#include <project_vertex>', `#include <project_vertex>\n${VERT_MAIN}`)
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', `#include <common>\n${FRAG_HEAD}${main === FRAG_MAIN ? FRAG_TILE : ''}`)
    .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${FRAG_LIGHT}`)
    .replace('#include <map_fragment>', main + plainly)
    .replace('#include <color_fragment>', '')
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rR;')
    .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = rMetal;')
    .replace('#include <normal_fragment_maps>', FRAG_NORMAL)
    .replace('#include <aomap_fragment>', FRAG_AO)
    .replace('#include <opaque_fragment>', FRAG_OPAQUE)
}

/** A photographic material. Shared: the same call returns the same material, so never change or dispose it unless you pass own: true. */
export function surface(name: RealSurface, o: SurfaceOptions = {}): RealMaterial {
  if (!isRealSurface(name)) throw new Error(`surface('${String(name)}'): there is no such surface. Known: ${REAL_SURFACES.join(', ')}`)
  if (o.own) return build(name, o)
  const key = `${name}|${JSON.stringify(o, (_, v) => (v instanceof THREE.Color ? v.getHex() : v))}`
  let m = cache.get(key)
  if (!m) cache.set(key, (m = build(name, o)))
  return m
}

/** Starts loading pictures before they are needed. Call it in setup for surfaces that first appear during play. */
export function preloadSurfaces(...names: RealSurface[]) { for (const n of names) tileSet(RECIPES[n].tile) }

/** Kind for footsteps and bullet hits. Takes a material, a list of materials, a mesh or a surface name. */
export function surfaceKind(m: THREE.Material | readonly THREE.Material[] | THREE.Object3D | string | null | undefined): SurfaceKind {
  if (!m) return 'concrete'
  if (typeof m === 'string') return isRealSurface(m) ? RECIPES[m].kind : 'concrete'
  if (Array.isArray(m)) return surfaceKind(m[0] as THREE.Material)
  if ((m as THREE.Mesh).isMesh) return surfaceKind((m as THREE.Mesh).material as THREE.Material)
  return ((m as THREE.Material).userData.surfaceKind as SurfaceKind | undefined) ?? 'concrete'
}

// ---- Edges ------------------------------------------------------------------

/**
 * Tells the shader where the hard edges of a geometry are. Outer edges then catch light and chip, inner corners collect
 * dirt. Returns a new geometry without index. Call it once per geometry, before merging: merged parts must all have it.
 */
export function edges(source: THREE.BufferGeometry, o: { /** Degrees between two faces that count as an edge. */ angle?: number } = {}): THREE.BufferGeometry {
  const g = source.index ? source.toNonIndexed() : source.clone(), p = g.getAttribute('position') as THREE.BufferAttribute, tris = p.count / 3, limit = Math.cos(((o.angle ?? 28) * Math.PI) / 180)
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), key = (v: THREE.Vector3) => `${Math.round(v.x * 2e3)},${Math.round(v.y * 2e3)},${Math.round(v.z * 2e3)}`
  const normals = new Float32Array(tris * 3), parent = new Int32Array(tris).map((_, i) => i), sides = new Map<string, { t: number; a: THREE.Vector3; b: THREE.Vector3; far: THREE.Vector3 }[]>()
  const find = (i: number): number => { while (parent[i] !== i) { parent[i] = parent[parent[i]!]!; i = parent[i]! } return i }
  for (let t = 0; t < tris; t++) {
    a.fromBufferAttribute(p, t * 3); b.fromBufferAttribute(p, t * 3 + 1); c.fromBufferAttribute(p, t * 3 + 2)
    n.subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)); if (n.lengthSq() < 1e-14) continue
    n.normalize().toArray(normals, t * 3)
    for (const [x, y, z] of [[a, b, c], [b, c, a], [c, a, b]] as const) { const kx = key(x), ky = key(y), k = kx < ky ? `${kx}|${ky}` : `${ky}|${kx}`; let l = sides.get(k); if (!l) sides.set(k, (l = [])); l.push({ t, a: x.clone(), b: y.clone(), far: z.clone() }) }
  }
  const N = (t: number, v: THREE.Vector3) => v.fromArray(normals, t * 3), n2 = new THREE.Vector3(), d = new THREE.Vector3()
  // Triangles that lie flat against each other form one face, and every triangle of a face must know all its edges.
  const hard: { t: number; a: THREE.Vector3; dir: THREE.Vector3; inner: boolean }[] = []
  for (const l of sides.values()) {
    const s = l[0]!, q = l[1]
    if (q && N(s.t, n).dot(N(q.t, n2)) > 0.9995) { parent[find(s.t)] = find(q.t); continue }
    if (q && n.dot(n2) > limit) continue
    // An open border is where another part begins, not an edge that light could catch.
    if (!q) continue
    const inner = d.subVectors(q.far, s.a).dot(N(s.t, n)) > 1e-5
    for (const e of [s, q]) hard.push({ t: e.t, a: e.a, dir: new THREE.Vector3().subVectors(e.b, e.a).normalize().cross(N(e.t, n)).negate(), inner })
  }
  const faces = new Map<number, typeof hard>()
  for (const h of hard) { const f = find(h.t); const l = faces.get(f); if (l) l.push(h); else faces.set(f, [h]) }
  const out = new Float32Array(p.count * 4).fill(2500), mid = new THREE.Vector3()
  for (let t = 0; t < tris; t++) {
    const l = faces.get(find(t))
    if (!l) continue
    a.fromBufferAttribute(p, t * 3); b.fromBufferAttribute(p, t * 3 + 1); c.fromBufferAttribute(p, t * 3 + 2); mid.copy(a).add(b).add(c).divideScalar(3)
    const near = l.length <= 4 ? l : [...l].sort((x, y) => Math.abs(d.subVectors(mid, x.a).dot(x.dir)) - Math.abs(d.subVectors(mid, y.a).dot(y.dir))).slice(0, 4)
    near.forEach((e, k) => [a, b, c].forEach((v, i) => { out[(t * 3 + i) * 4 + k] = (e.inner ? 6000 : 2000) + d.subVectors(v, e.a).dot(e.dir) }))
  }
  g.setAttribute('aEdge', new THREE.BufferAttribute(out, 4))
  return g
}
