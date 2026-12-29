import * as THREE from 'three'
import { defineGame as defineClay } from '../engine/boot'
import { Character } from '../engine/character'
import { surface as clay, type SurfaceName } from '../engine/materials'
import type { ColorLike, Vec3 } from '../engine/math'
import { clamp } from '../engine/math'
import { softSky } from '../engine/sky'
import type { MobOptions } from '../engine/mobs'
import type { FirstPersonOptions, ThirdPersonOptions } from '../engine/players'
import type { Ctx, Game } from '../engine/types'
import { blastFx } from './blast'
import { decal, preloadDecals } from './decal'
import { gun, GUN_KINDS, type GunKind } from './guns'
import { bits, grain, impact, sparks } from './impacts'
import { realLight, type RealLight, type RealLightOptions } from './light'
import { spare } from './later'
import { casing, muzzle, tracer } from './muzzle'
import type { Mood } from './sky'
import { effects } from './smoke'
import { blastSound, footstep, gunSound, sound, sounds, type Place } from './sounds'
import { RealBody } from './soldier'
import { isRealSurface, surface as photo, surfaceQuality, type RealMaterial, type RealSurface, type SurfaceOptions } from './surface'
import { touched, touchedAt, underfoot } from './touch'
import { hudStyle, warmHud } from './hudstyle'
import { viewGun, type ViewGunLook } from './viewgun'
import { company, grounded } from './company'
import { luck } from './luck'

// "look": "real" in manifest.json turns a game realistic. It puts the
// light, the lens and the effects in place before the game's own setup runs, and
// lets the ordinary calls of the engine (fx.explosion, audio.play('rifle'),
// world.box) give the realistic version of what they give in a soft game.

export interface RealLook extends RealLightOptions {
  /** Metres per second. Moves smoke, dust and leaves. */ wind?: Vec3
  /** Echo of shots: street, room, open. Left out, the walls around the camera decide. */ place?: Place
  /** false: a game without fights. The sounds of guns, steps and shouts are not worked out ahead. */ guns?: boolean
  /** Shows damage numbers over enemies. Off: people do not bleed digits. */ numbers?: boolean
  /** Degrees the player sees from the left to the right edge of a wide screen. 85 is natural, 100 shows more and makes people smaller. */ view?: number
}
export interface RealGame extends Game {
  /** Settings of the light on top of "look": "real" in manifest.json: { mood: 'dusk', weather: 'rain' }. Left out, the manifest decides alone. */
  look?: 'real' | 'clay' | RealLook
  /** Light of a realistic game: overcast, dusk, noon, night, storm, dawn. */
  mood?: Mood
}
declare module '../engine/types' {
  interface Ctx { /** Light of a realistic game: ctx.light.set({ mood: 'night' }). */ light?: RealLight }
}

/** Checks a game description and returns it. The default export of main.js. */
export function defineGame(game: RealGame): Game {
  const asked = game?.look ?? (game?.manifest as { look?: unknown } | undefined)?.look, made = defineClay(game)
  if (asked === undefined || asked === 'clay' || asked === 'soft') return made
  if (asked !== 'real' && (typeof asked !== 'object' || !asked)) throw new Error(`look: '${String(asked)}' is unknown. Use 'real', or an object with settings of the light`)
  const o: RealLook = { ...(asked === 'real' ? {} : (asked as RealLook)), ...(game.mood && { mood: game.mood }) }
  softSky.off = true
  return {
    ...made,
    async setup(ctx) { realLook(ctx, o); await game.setup(ctx); if (ctx.navGrid || ctx.physics.colliders.size) preloadDecals(ctx) },
  }
}

const on = new WeakSet<Ctx>()
let real = false

// ---- Surfaces ----------------------------------------------------------------

/** Photographs for the names of the soft look. */
const PHOTO: Record<string, [RealSurface, SurfaceOptions?]> = {
  wood: ['planks'], metal: ['metal-painted', { wear: 0.5 }], cobble: ['cobble'], tiles: ['tile'], roof: ['roof-tile'], ice: ['snow', { gloss: 0.6 }], leaves: ['grass'], marble: ['tile'], carpet: ['fabric'], hay: ['grass', { tint: '#8f7a4a' }], moss: ['grass', { tint: '#5a5f3a' }],
  dungeon: ['rubble'], panel: ['metal-painted'], circuit: ['metal-bare'], rust: ['metal-rusted'], turf: ['grass'], plain: ['concrete-painted', { wear: 0.25 }],
}
const known = (name: string): name is SurfaceName => name in PHOTO || ['concrete', 'grass', 'sand', 'rock', 'brick', 'snow', 'lava', 'dirt', 'mud', 'bark', 'asphalt', 'planks', 'plaster', 'fabric', 'leaf', 'glass'].includes(name)

/** Material by name. Photographic in a realistic game or when options are given, soft clay otherwise. */
export function surface(name: RealSurface | SurfaceName, o?: SurfaceOptions): RealMaterial {
  if (isRealSurface(name) && (real || o || !known(name))) return photo(name, o)
  const p = real || o ? PHOTO[name] : undefined
  return p ? photo(p[0], { ...p[1], ...o }) : (clay(name as SurfaceName) as unknown as RealMaterial)
}

const HSL = { h: 0, s: 0, l: 0 }, C = new THREE.Color(), done = new WeakSet<THREE.BufferGeometry>()
/** Paint of the real world is dull: at most a third of full colour, never black or white. */
function mute(g: THREE.BufferGeometry) {
  const c = g.getAttribute('color') as THREE.BufferAttribute | undefined
  if (!c || done.has(g)) return
  done.add(g)
  for (let i = 0; i < c.count; i++) { C.fromBufferAttribute(c, i).getHSL(HSL); C.setHSL(HSL.h, Math.min(HSL.s * 0.55, 0.34), clamp(HSL.l, 0.035, 0.6)); c.setXYZ(i, C.r, C.g, C.b) }
  c.needsUpdate = true
}
const BLANK = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg=='
/** Gives the ready-made pieces of ctx.world photographed surfaces. */
function dressWorld(ctx: Ctx) {
  // The soft pictures are not needed. Their addresses tell which names the level uses.
  const w = ctx.world, used = new Set<SurfaceName>(['plain']), of = new Map<THREE.Material, SurfaceName>(), seen = new WeakSet<THREE.Object3D>()
  THREE.DefaultLoadingManager.setURLModifier((url) => { const n = /\/game-assets\/textures\/([\w-]+)\.png$/.exec(url)?.[1]; if (!n) return url; used.add(n as SurfaceName); return BLANK })
  const nameOf = (m: THREE.Material) => { if (of.size < used.size) for (const n of used) of.set(clay(n), n); return of.get(m) }
  const dress = (root: THREE.Object3D) => root.traverse((x) => {
    const m = x as THREE.Mesh
    if (!m.isMesh || seen.has(m)) return
    seen.add(m)
    const n = nameOf(m.material as THREE.Material)
    if (!n) return
    const p = PHOTO[n] ?? [n as RealSurface]
    mute(m.geometry); m.material = photo(p[0], { ...p[1], vertexColors: true, space: (m as unknown as THREE.InstancedMesh).isInstancedMesh ? 'object' : 'world' })
  })
  const build = w.build.bind(w)
  let count = -1
  w.build = () => { build(); if (ctx.scene.children.length !== count) { for (const o of ctx.scene.children) if (!(o as THREE.Light).isLight && o !== ctx.camera && !seen.has(o) && !(o as { isBone?: boolean }).isBone) { if (!o.userData.realSeen) { o.userData.realSeen = true; dress(o) } } count = ctx.scene.children.length } }
}

// ---- Effects and sounds ------------------------------------------------------

const P = new THREE.Vector3(), D = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0)

/** The effects of the engine, in the realistic version. Same calls, same arguments. */
function dressEffects(ctx: Ctx, o: RealLook) {
  const { fx, audio } = ctx, f = effects(ctx), S = f.sprites
  // The pieces of the other look would need a shader of their own.
  ;(fx['chunks'] as THREE.InstancedMesh).material = grain()
  const near = (p: THREE.Vector3) => p.distanceToSquared(f.eye) < 2.6
  const puffs = (at: THREE.Vector3, n: number, size: number, color: ColorLike, rise: number, life: number, spread: number) => {
    const sun = f.sunAt(at.x, at.y + 0.2, at.z), floor = f.floorAt(at.x, at.y, at.z)
    for (let i = 0; i < n; i++) {
      const s = S.next(i % 3 === 2 ? 'wisp' : 'smoke'), a = luck() * 6.2832, r = Math.sqrt(luck()) * spread
      s.x = at.x + Math.cos(a) * r * 0.3; s.y = at.y + luck() * size * 0.4; s.z = at.z + Math.sin(a) * r * 0.3; s.vx = Math.cos(a) * r * 2.4; s.vz = Math.sin(a) * r * 2.4; s.vy = rise * (0.5 + luck())
      s.size = size * (0.6 + luck() * 0.5); s.grow = 3.2; s.rush = 2.6; s.life = life * (0.7 + luck() * 0.6); s.alpha = 0.42; s.fadeOut = 0.15; s.drag = 2.6; s.wind = 0.7; s.floor = floor; s.shade = sun; s.soft = 0.2; s.color(color); S.put()
    }
  }
  /** Asked for bright dust, it takes the hue and stays dull. */
  const dull = (c: ColorLike | undefined, l: number) => { C.set(c instanceof THREE.Color ? c.getHex() : ((c ?? '#8b8172') as string)).getHSL(HSL); return new THREE.Color().setHSL(HSL.h, Math.min(HSL.s * 0.4, 0.22), l) }

  fx.impact = (at, normal, k = {}) => { const t = touchedAt(ctx, at, normal); impact(ctx, { at, normal, kind: t.kind, on: t.on, size: clamp((k.size ?? 1) * 0.9, 0.6, 1.8), mark: k.mark, sound: false }) }
  fx.sparks = (at, _color, count = 14, dir) => {
    for (const c of ctx.physics.overlap(at, 0.35, 'enemy')) { const b = (c.owner as { body?: unknown } | null)?.body; if (b instanceof Character) { D.subVectors(at, f.eye).normalize(); const own = b instanceof RealBody; if (own) { b.wound(at, D, 1); b.surface(at, D, P) } else P.copy(at); impact(ctx, { at: P, normal: D.negate(), kind: 'flesh', size: count > 10 ? 1.1 : 1, sound: false, mark: false }); return } }
    sparks(ctx, at, dir ?? UP, count, 1)
  }
  fx.smoke = (at, k = {}) => puffs(at, Math.min(8, k.count ?? 5), (k.size ?? 0.4) * 1.1, dull(k.color, 0.42), 0.5 + (k.speed ?? 1.2) * 0.4, (k.life ?? 1.4) * 1.5, k.speed ?? 1)
  fx.dust = (at, amount = 1, color) => puffs(P.copy(at).setY(at.y + 0.06), Math.round(3 + amount * 2), 0.2 * Math.sqrt(amount), dull(color, 0.4), 0.25, 1.1, 0.7 * Math.sqrt(amount))
  fx.muzzle = (at, dir, _color, size = 1) => muzzle(ctx, { at, dir, gun: size > 1.5 ? 'shotgun' : 'rifle', own: near(at) })
  fx.tracer = (a, b) => { tracer(ctx, a, b) }
  fx.explosion = (at, k = {}) => { const s = k.size ?? 1; blastFx(ctx, { at, size: s < 1.3 ? 'grenade' : s < 2.6 ? 'vehicle' : 'building', scale: s < 1.3 ? clamp(s, 0.6, 1.2) : clamp(s / (s < 2.6 ? 1.8 : 3.2), 0.8, 1.3), shake: k.shake === undefined ? 1 : k.shake * 1.6, sound: false }) }
  fx.debris = (at, k = {}) => { const b = bits(ctx), n = Math.min(16, k.count ?? 8), v = k.speed ?? 5; if ((k.size ?? 1) < 0.05 && n === 1) { casing(ctx, at, k.dir ?? UP); return } for (let i = 0; i < n; i++) { D.set(luck() - 0.5, luck() - 0.5, luck() - 0.5).normalize().multiplyScalar(v * (0.4 + luck() * 0.6)); if (k.dir) D.addScaledVector(k.dir, v * 0.6); b.add('chip', at.x, at.y, at.z, { size: (k.size ?? 0.12) * (0.4 + luck() * 0.7), vx: D.x, vy: Math.abs(D.y) + v * 0.3, vz: D.z, life: k.life, color: dull(k.color, 0.3) }) } }
  fx.decal = (at, normal, k = {}) => { const big = (k.size ?? 0.12) > 0.45; decal(ctx, big ? { kind: 'scorch', at, normal, size: k.size! * 2 } : { kind: 'bullet', at, normal, on: touchedAt(ctx, at, normal).on, size: k.size }) }
  fx.flashLight = (at, color, power = 20, seconds = 0.1) => f.flash(at, color, power * 2, seconds)
  // Rings, stars and floating numbers are the language of soft games. Warnings on the ground stay.
  fx.ring = () => {}; fx.pickup = () => {}
  // Health given back shows at the rim of the picture and can be heard: a breath, no sparkling stars.
  fx.heal = () => { fx.tint('#9fc7a4', 0.34, 0.9); sound(ctx, 'cloth', { volume: 1.1, pitch: 0.82 }) }
  if (!o.numbers) fx.number = () => {}

  const play = audio.play.bind(audio), shots: Record<string, string> = { rifle: 'rifle', pistol: 'pistol', shotgun: 'shotgun', cannon: 'launcher' }
  const heard: Record<string, [string, number, number]> = { impact: ['hit-concrete', 0.9, 1], hit: ['hit-body', 1, 1], headshot: ['hit-body', 1.2, 1.25], kill: ['gear', 1, 0.8], jump: ['cloth', 0.7, 1], dash: ['gear', 0.9, 1], reload: ['reload-rifle', 1, 1], empty: ['dry-fire', 1, 1], swing: ['cloth', 1, 1.2], clang: ['hit-metal', 0.8, 0.7], hurt: ['hit-body', 1.3, 0.7], death: ['hit-body', 1.2, 0.55], pickup: ['gear', 1.2, 1.1], powerup: ['shout-pain', 0.9, 0.8], heal: ['cloth', 1, 0.9] }
  // Chimes belong to soft games. Winning and losing get the low swell that also announces an attack.
  const swell: Record<string, number> = { win: 1.12, lose: 0.6 }
  audio.play = (name, k = {}) => {
    if (name === 'step') { const p = ctx.player, at = k.at ?? p?.position; if (at) footstep(ctx, underfoot(ctx, at), k.at, { run: (k.volume ?? 0) >= 1 }) } else if (shots[name]) gunSound(ctx, shots[name]!, k.at, { volume: k.volume }); else if (name === 'explosion') blastSound(ctx, 'grenade', k.at ?? P.copy(f.eye).setY(f.eye.y - 3)); else {
      const h = heard[name]
      // Hits of the player's own bullets come without a place. They also tick in his ear.
      if (!k.at && (name === 'hit' || name === 'headshot' || name === 'kill')) sound(ctx, name === 'hit' ? 'mark-hit' : name === 'kill' ? 'mark-kill' : 'mark-head', { vary: 0.02 })
      if (swell[name]) play('wave', { ...k, pitch: swell[name] }); else if (h) sound(ctx, h[0], { at: k.at, volume: (k.volume ?? 1) * h[1], pitch: (k.pitch ?? 1) * h[2] }); else play(name, k)
    }
  }
}

/** Places of a level say turn, controllers say yaw. Both work. */
type Turned = { turn?: number }

// ---- Angle of view ------------------------------------------------------------

/** Angle from top to bottom for a view of so many degrees from left to right. Tall and very wide screens stay between 48 and 66, or people look like insects or fill the picture. */
export const viewAngle = (across: number, aspect: number) => { const wide = Math.tan((across * Math.PI) / 360); return Math.min(Math.max((Math.atan(wide / aspect) * 360) / Math.PI, (Math.atan(wide / 2.06) * 360) / Math.PI), (Math.atan(wide / 1.41) * 360) / Math.PI) }
/** Follows the shape of the screen until the game sets an angle of its own. The guns' aim angles are made for a view of 70 degrees and keep their zoom. */
function natural(ctx: Ctx, p: ReturnType<Ctx['firstPerson']>, across: number, own: number | undefined) {
  let fov = own, aim = p.aimFov
  const tan = (a: number) => Math.tan((a * Math.PI) / 360), now = () => fov ?? viewAngle(across, ctx.camera.aspect)
  Object.defineProperty(p, 'fov', { get: now, set: (v: number) => { fov = v }, configurable: true, enumerable: true })
  // Whoever aims or shoots stops running. Otherwise a held run key, or a thumb pushed all the way up, blocks the sights.
  let running = false
  Object.defineProperty(p, 'sprinting', { get: () => running, set: (v: boolean) => { running = v && !ctx.input.down('aim') && !ctx.input.down('fire') }, configurable: true, enumerable: true })
  Object.defineProperty(p, 'aimFov', { get: () => (Math.atan((tan(aim) / tan(70)) * tan(Math.min(now(), 80))) * 360) / Math.PI, set: (v: number) => { aim = v }, configurable: true, enumerable: true })
  return p
}

// ---- One call ----------------------------------------------------------------

const isGun = (k: string): k is GunKind => (GUN_KINDS as readonly string[]).includes(k)

/**
 * Turns the realistic look on. defineGame calls it before setup, so games do not need it.
 */
export function realLook(ctx: Ctx, o: RealLook = {}): RealLight {
  const { wind, place, guns = true, numbers: _numbers, view = 85, ...light } = o
  if (on.has(ctx)) return realLight(ctx, light)
  on.add(ctx); real = true
  ctx.light = realLight(ctx, light)
  surfaceQuality(ctx.renderer.quality as 0 | 1 | 2)
  effects(ctx, { wind, guns }); if (guns) sounds(ctx, { place: place ?? null })
  dressEffects(ctx, o); dressWorld(ctx); hudStyle(); warmHud(ctx.hud.root)
  // Other people carry the guns of this look and are shown its way.
  ctx.room.weapons = () => [...GUN_KINDS]; ctx.room.give = (k) => gun(k as GunKind); ctx.room.look = company(ctx)

  // People walk and run at the pace of people.
  const first = ctx.firstPerson, third = ctx.thirdPerson, add = ctx.mobs.add.bind(ctx.mobs), plainHands = ctx.viewModel
  ctx.firstPerson = (k: FirstPersonOptions & Turned = {}) => { spare.now = spare.play; return natural(ctx, first({ walk: 4.3, sprint: 6.4, jump: 6, yaw: k.turn, ...k, fov: k.fov ?? viewAngle(view, ctx.camera.aspect) }), view, k.fov) }
  ctx.thirdPerson = (k: ThirdPersonOptions & Turned) => { spare.now = spare.play; return third({ walk: 3.4, run: 5.6, jump: 6, dodge: false, distance: 3.4, shoulder: 0.5, yaw: k.turn, ...k }) }
  ctx.viewModel = ((kind: string, look?: ViewGunLook) => (isGun(kind) ? viewGun(ctx, kind, look) : plainHands(kind as never, look as never))) as Ctx['viewModel']
  ctx.mobs.add = (k: MobOptions) => {
    // Bodies stay where they fell for a while instead of dissolving in front of the player.
    const m = add({ linger: 16, ...k }), b = m.body
    if (b instanceof RealBody) grounded(ctx, b, m)
    return m
  }
  return ctx.light
}
export { gun, touched }
