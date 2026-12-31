import * as THREE from 'three'
import { Rng } from '../../engine/math'
import type { Ctx } from '../../engine/types'
import { realLight, type Mood } from '../light'
import { sunMap, type SunMap } from '../shadows'
import { Hook } from '../terrain'
import { beyond } from './beyond'
import { Undergrowth } from './fern'
import { Floor, tidy } from './floor'
import { shady, Trees } from './grove'
import { SIZES, type Wood } from './land'
import type { Grove, Stage } from './types'

// The wood of the first gate: three fixed lights, two places to look from, everything in one call.

/** One light for a whole run. up: height of the sun in radians. */
interface Light { mood: Mood; up: number; power: number; haze: number; /** Mist that lies low: thickness, metres until it thins out. */ mist: [number, number]; /** Widest soft edge of the sun. */ soft: number; /** Colour of the mist, towards the sun and away from it. */ air: [near: number, far: number]; post: Record<string, number> }
export const LIGHTS = {
  gold: { mood: 'dawn', up: 0.3, power: 2.1, haze: 0.42, mist: [1, 12], soft: 0.0065, air: [0xc9dbe6, 0xbfd6dc], post: { steady: 1, exposure: 1, contrast: 0.12, shafts: 0.07, saturation: 0.93, grain: 0.02 } },
  clear: { mood: 'noon', up: 0.46, power: 0.95, haze: 0.45, mist: [1, 16], soft: 0.0055, air: [0xe6eef0, 0xc4d6da], post: { steady: 1, exposure: 1, contrast: 0.12, shafts: 0.07, saturation: 0.93, grain: 0.018 } },
  overcast: { mood: 'overcast', up: 0.6, power: 0.55, haze: 0.95, mist: [1, 18], soft: 0.055, air: [0xdde8e4, 0xccd9d6], post: { steady: 1, exposure: 1, contrast: 0.12, shafts: 0.1, saturation: 0.95, grain: 0.02 } },
} satisfies Record<string, Light>
export type LightName = keyof typeof LIGHTS
export interface Gate { light(name: LightName): void; floor: Floor; trees: Trees; low: Undergrowth | null; stage: Stage; dispose(): void }

/** Only the bounce light sees this: rough shapes of trunks and crowns, so that it is as dark under them as it should be. */
function dark(wood: Wood) {
  const pos: number[] = [], col: number[] = [], r = new Rng(17), quad = (a: number[], b: number[], c: number[], d: number[], C: number[]) => { pos.push(...a, ...b, ...c, ...a, ...c, ...d); for (let i = 0; i < 6; i++) col.push(...C) }
  for (const p of wood.plants) {
    const s = SIZES[p.kind]; if (s.height < 8 || p.kind === 'snag' || Math.abs(p.x) > 80 || Math.abs(p.z) > 80) continue
    const w = Math.max(0.3, s.trunk * p.size), H = s.height * p.size, L = s.low * p.size; for (const [dx, dz] of [[1, 0], [0, 1]] as const) quad([p.x - dx * w, p.y - 0.5, p.z - dz * w], [p.x + dx * w, p.y - 0.5, p.z + dz * w], [p.x + dx * w, p.y + L, p.z + dz * w], [p.x - dx * w, p.y + L, p.z - dz * w], [0.12, 0.1, 0.08])
    const floors = p.kind === 'spruce' ? 6 : 4, C = p.kind === 'spruce' ? [0.03, 0.045, 0.02] : [0.16, 0.13, 0.03]
    for (let k = 0; k < floors; k++) { const y = p.y + L + ((H - L) * k) / floors, R = s.crown * p.size * (p.kind === 'spruce' ? 1 - (k / floors) * 0.85 : k === floors - 1 ? 0.6 : 0.95), n = Math.max(1, Math.round(R / 0.9)); for (let i = -n; i < n; i++) for (let j = -n; j < n; j++) { const x = ((i + 0.5) / n) * R, z = ((j + 0.5) / n) * R, h = R / n / 2; if (Math.hypot(x, z) > R || r.next() > 0.5) continue; const t = r.range(-0.6, 0.6); quad([p.x + x - h, y - t, p.z + z - h], [p.x + x - h, y - t, p.z + z + h], [p.x + x + h, y + t, p.z + z + h], [p.x + x + h, y + t, p.z + z - h], C) } }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).fill(0.577), 3))
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide })); m.layers.set(31); m.name = 'dark'; m.castShadow = false; return m
}

/** The wood as the other parts ask for it. Autumn is the only season so far, and the hour picks one of the three fixed lights. */
export async function grove(ctx: Ctx, land: Wood, o: { season: 'autumn' | 'winter' | 'spring' | 'summer'; light?: LightName; far?: boolean }): Promise<Grove & { gate: Gate }> {
  const g = await gate(ctx, land, o), object = new THREE.Group(); object.name = 'wood'; ctx.scene.add(object); object.add(g.trees.object); if (g.low) object.add(g.low.object)
  return { object, gate: g, fade: null, frame() {}, hour(h) { g.light(h < 8.5 || h > 17 ? 'gold' : 'clear') }, season() {}, dispose() { object.removeFromParent(); g.dispose() } }
}

/** Puts up the wood with one of its lights. Call it in setup and wait for it. */
export async function gate(ctx: Ctx, wood: Wood, o: { light?: LightName; far?: boolean; skip?: string[] } = {}): Promise<Gate> {
  const skip = o.skip ?? [], stage = wood.stages.find((s) => s.far === (o.far ?? true)) ?? wood.stages[0]!, place = wood.places[stage.place]!; let now: Light = LIGHTS[o.light ?? 'gold']
  const set = (l: Light) => realLight(ctx, { mood: l.mood, sunTurn: stage.sunYaw, sunHeight: l.up, sunPower: l.power, haze: l.haze, post: l.post, bounce: { size: 100, height: 26, floor: -5 } }), light = set(now), { sky, renderer } = light
  const floor = new Floor(ctx, wood), trees = new Trees(ctx, wood, floor.lies, sky.sunDirection, skip), low = skip.includes('low') ? null : new Undergrowth(ctx, wood, floor.lies, trees.sight, skip), proxy = dark(wood), rim = skip.includes('beyond') ? null : beyond(wood, 2 + ctx.renderer.quality); if (!skip.includes('dark')) ctx.scene.add(proxy); if (rim) ctx.scene.add(rim)
  const n = 640, crowns = trees.crowns(n), out = new Float32Array(n * n), table = new THREE.DataTexture(out, n, n, THREE.RedFormat, THREE.FloatType), shade: SunMap = { map: table, size: wood.side, from: 45, through: 0.14 }, was = new THREE.Vector3(), foot = wood.height(place.x, place.z), mine = [new THREE.Color(), new THREE.Color()], tint = new THREE.Color()
  const hook = new Hook(() => {
    if (was.distanceToSquared(sky.sunDirection) > 1e-6) { was.copy(sky.sunDirection); sunMap(crowns, { n, size: wood.side, to: was, out }); table.needsUpdate = true; if (!skip.includes('table')) sky.shadow.sunMap = shade; shady.value.set(-was.x, 0, -was.z).normalize() }
    // Crowns are high: the soft edge of a hazy sun would wash every patch of light away.
    sky.shadow.softness = Math.min(sky.shadow.softness, now.soft)
    const air = sky.haze.uRlAir.value as THREE.Vector4; air.x = now.mist[0] * ((ctx.camera as THREE.PerspectiveCamera).fov < 20 ? 0.55 : 1) /* a good glass sees through the mist */; air.y = foot; air.z = now.mist[1]
    for (const [i, u] of [sky.haze.uRlNear, sky.haze.uRlFar].entries()) if (!u.value.equals(mine[i]!)) mine[i]!.copy(u.value.multiply(tint.setHex(now.air[i]!, THREE.LinearSRGBColorSpace)))
    tidy(); trees.frame(); low?.frame(); shade.from = trees.mid
  })
  ctx.scene.add(hook); void renderer
  // The table asks for a line in every shader. Said now and not in the first picture, or all of them would be built twice, one after the other, for six seconds.
  if (!skip.includes('table')) sky.shadow.sunMap = shade
  return { floor, trees, low, stage, light(name) { now = LIGHTS[name]; set(now) }, dispose() { hook.removeFromParent(); proxy.removeFromParent(); proxy.geometry.dispose(); if (rim) { rim.removeFromParent(); rim.geometry.dispose(); (rim.material as THREE.Material).dispose() } table.dispose(); floor.dispose(); trees.dispose(); low?.dispose(); if (sky.shadow.sunMap === shade) sky.shadow.sunMap = null } }
}
