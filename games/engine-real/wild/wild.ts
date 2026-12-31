import * as THREE from 'three'
import { clamp } from '../../engine/math'
import type { Ctx } from '../../engine/types'
import { antlers, hornMaterial } from './antlers'
import { Flock, table, type Table } from './bake'
import { bone, NOSE, RED, sizes, SKELETON } from './bones'
import { Flesh, type Sheet } from './flesh'
import { inside, oldBoneMaterial, oldBones, skullAt } from './remains'
import { beastFile, Coat, coatMaps, HIND_COAT, openBeast, RED_COAT, rut, strands, type CoatMaps, type RawBeast } from './coat'
import { Eyes, RED_EYE } from './eyes'
import type { RealRenderer } from '../lens'
import type { Hold } from './carried'
import { Pelt, cutOf, stage, type Cut } from './hide'
import { Walker, type Bar } from './gait'
import { fenceOf, Held, onSkin, SPOTS, spotOf, type Bite, type Grip } from './jaws'
import { BEAR } from './bear'
import { BOAR } from './boar'
import { FOX } from './fox'
import { WOLF } from './wolf'
import { bites, swing, type Clutch } from './maul'
import { lerp } from './poses'
import { FALLEN, LOG, SIZES, type Wood } from './land'
import { Stir } from './stir'
import { young } from './young'
import type { Animal, Beast, BeastFile, Herds, Kind, Land, Pose, Species, Stand, V3, Wild, Zone } from './types'

// Draws all animals. Whoever is large on the screen gets a body with legs that remember where they stand, a coat and
// eyes; the rest come out of one table. Nothing here decides anything: the places come from the herds.
//
//   const w = wild(ctx, land, herds); await w.load(['red'])
//   w.frame(dt, time, camera)        every step of the game, after the herds and after the camera has moved

const FOLDER = '/game-assets/real/wild/'
const BARE = { ...RED, horns: false }
export const KINDS: Partial<Record<Kind, Species>> = {
  red: { kind: 'red', plan: 'hoof', file: 'stag.beast', withers: 1.28, legs: sizes(SKELETON), gait: RED, coat: RED_COAT, antlers: 'red', hide: true },
  hind: { kind: 'hind', plan: 'hoof', file: 'hind.beast', withers: 1.28, scale: 0.87, legs: sizes(SKELETON), gait: BARE, coat: HIND_COAT, plain: true, hide: true },
  calf: { kind: 'calf', plan: 'hoof', file: 'hind.beast', withers: 1.28, scale: 0.66, legs: sizes(SKELETON), gait: BARE, coat: HIND_COAT, plain: true, young: true },
  boar: BOAR, fox: FOX, wolf: WOLF, bear: BEAR,
}
/** Heights on the screen in dots, from the ground to the withers, at which the next better version begins. */
const sizeOf = (s: Species, a: Animal) => (s.scale ?? 1) * (a.giant ? 1.21 : 0.94 + 0.12 * a.q)
const HERO = 120, NEAR = 30, MIDDLE = 12
interface Den { species: Species; raw: RawBeast; file: Omit<BeastFile, 'coat'>; maps: CoatMaps; table: Table; flesh: Flesh; flocks: [Flock, Flock]; /** Points of the skin where others bite. */ spots: Map<string, number>; /** What is under the coat of a carcass. */ inside?: THREE.BufferGeometry; /** Where its hide comes off. */ cut?: Cut }

/** The walker counts in metres of its own body, the logs lie in metres of the wood. */
export const barsFor = (bars: Walker['bars'], k: number): Walker['bars'] => bars && ((x, z, dx, dz, far) => { const b = bars(x * k, z * k, dx, dz, far * k); return b && { far: b.far / k, top: b.top / k, half: b.half / k } })
/** Trunks that lie across a way, for the legs: a deer leaps what is between 12 cm and 1.2 m high. */
export function lying(land: Land): Walker['bars'] {
  const w = land as Partial<Wood>, list: { x: number; z: number; ex: number; ez: number; long: number; r0: number; r1: number; top0: number; top1: number }[] = []
  for (const p of w.plants ?? []) if (p.kind === 'log' || p.kind === 'fallen') { const s = p.size, f = p.kind === 'fallen', long = (f ? FALLEN : LOG) * s, ex = Math.sin(p.turn), ez = Math.cos(p.turn), back = f ? 0 : long / 2, r = SIZES[p.kind].trunk * s; list.push({ x: p.x - ex * back, z: p.z - ez * back, ex, ez, long, r0: r, r1: r * (f ? 0.58 : 0.62), top0: (f ? 1.15 : 0.27) * s, top1: (f ? 0.56 : 0.2) * s }) }
  return (x, z, dx, dz, far): Bar | null => {
    let best: Bar | null = null
    for (const l of list) {
      const ox = l.x - x, oz = l.z - z; if (ox * ox + oz * oz > (far + l.long + 1) ** 2) continue; const d = dx * l.ez - dz * l.ex; if (Math.abs(d) < 0.35) continue
      const t = (ox * l.ez - oz * l.ex) / d, u = (ox * dz - oz * dx) / d; if (t < 0.6 || t > far || u < -0.2 || u > l.long + 0.2 || (best && best.far < t)) continue
      const k = clamp(u / l.long), top = l.top0 + (l.top1 - l.top0) * k; if (top < 0.16) continue; const cx = x + dx * t, cz = z + dz * t; best = { far: t, top: top + land.height(l.x + l.ex * u, l.z + l.ez * u) - Math.min(land.height(cx - dx, cz - dz), land.height(cx + dx, cz + dz)), half: (l.r0 + (l.r1 - l.r0) * k) / Math.abs(d) }
    }
    return best
  }
}

const V = new THREE.Vector3(), W = new THREE.Vector3(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), HEAD = bone('head'), LOIN = bone('loin1'), HOOFS = [0, 1, 2, 3], BED = ['head', 'neck3', 'neck1', 'belly', 'chest2', 'pelvis', 'pasternHL', 'pasternHR', 'pasternFL', 'pasternFR'].map(bone)
/** An animal with legs of its own. */
class Body implements Beast {
  readonly object = new THREE.Group(); readonly caster: THREE.Object3D; readonly coat: Coat; readonly eyes: Eyes; walker: Walker; level: Beast['level'] = 'hero'
  readonly at: Stand = { x: 0, z: 0, yaw: 0, speed: 0, way: 0, act: 'still', since: 0, fear: 0, look: NaN }; readonly own: Stand = { ...this.at }; pose!: Pose; private horn: THREE.Mesh | null = null; private blows = 0; private next = 0; private readonly spots: [number, number, number][] = Array.from({ length: 10 }, () => [0, 0, 1]); fresh = true
  private sheet: Sheet | null = null; readonly trails: THREE.Object3D[]
  constructor(private readonly w: Wilds, readonly den: Den, readonly herd: number, readonly i: number) {
    const a = w.herds.about(herd, i), q = w.ctx.renderer.quality as 0 | 1 | 2; this.size = sizeOf(den.species, a); this.walker = new Walker(den.species.gait, den.file.bones, a.seed); this.walker.bars = barsFor(w.bars, this.size)
    const tone = 0.92 * (0.94 + ((a.seed * 0.618) % 1) * 0.12), coat = (this.coat = new Coat(den.file, den.maps, den.species.coat, { step: q, tone: [tone, tone, tone] })); this.tone = tone; this.eyes = new Eyes(den.raw, coat, den.species.eye ?? RED_EYE); this.tempo = den.species.tempo ?? 1; this.nose = den.species.gait.build?.nose ?? NOSE; this.caster = coat.caster; this.object.add(coat.object)
    if (den.species.antlers && a.sex === 'male') {
      const g = w.antlers(den, herd, i)!, h = (this.horn = new THREE.Mesh(g, hornMaterial())); h.receiveShadow = true; coat.head.add(h)
      const s = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })), hold = new THREE.Group(); s.castShadow = true; hold.add(s); this.caster.add(coat.hold('head', hold))
    }
    this.trails = coat.trail(this.horn?.geometry); this.caster.userData.ball = new THREE.Sphere(new THREE.Vector3(0, 1, 0.2), 2.1); this.object.name = `${a.kind} ${herd}.${i}`; this.object.traverse((o) => { o.userData.noBounce = true }); this.object.scale.setScalar(this.size); this.caster.scale.setScalar(this.size)
    this.walker.onSkid = (x, z, speed) => w.stir.skid(x * this.size, z * this.size, this.way0, speed * this.size)
    this.walker.onStep = (leg, x, z, speed) => { void leg; w.stir.step(x * this.size, z * this.size, this.at.yaw, speed * this.size, den.species.heavy); w.onStep?.(a.kind, x * this.size, z * this.size, speed) }
  }
  readonly size: number; private readonly tone: number; private readonly tempo: number; private readonly nose: V3
  /** dots: height of the withers on the screen. */
  dress(dots: number, layers: number, hero: boolean) {
    const c = this.coat; c.level = dots > (c.level ? 170 : 140) ? 0 : 1; const n = hero ? Math.round(clamp(dots / 20, 6, layers)) : Math.min(3, layers); if (c.layers !== n) c.layers = n
    // Fewer layers are a little darker: 3 % at six, 4.5 % at three.
    const k = this.tone * (1 + 0.047 * clamp((12 - n) / 9)); c.uniforms.uTone.value.setScalar(k); this.level = hero ? 'hero' : 'near'; c.flesh = dots > (this.walker.sunk ? 18 : c.flesh ? 60 : 80) * (this.w.ctx.renderer.quality ? 1 : 1.7) ? (this.sheet ??= this.den.flesh.own()) : null
  }
  step(dt: number) {
    const s = this.size, a = this.at, o = this.own, h = this.w.land, tempo = this.tempo; o.x = a.x / s; o.z = a.z / s; o.yaw = a.yaw; o.speed = a.speed / s / tempo; o.way = a.way / s; o.act = a.act; o.since = a.since * tempo; o.fear = a.fear; o.look = a.look; o.pulled = a.pulled; o.side = a.side; o.kick = a.kick; o.brace = a.brace; o.tall = a.tall; o.swat = a.swat; o.swing = a.swing; this.bleed(a); this.mauls(a); this.bristles(a, dt); if (this.fresh) { this.fresh = false; this.walker.start(o) }
    const p = (this.pose = this.walker.step(dt * tempo, o, (x, z) => h.height(x * s, z * s) / s)); this.object.position.set(a.x, h.height(a.x, a.z), a.z); this.object.rotation.y = a.yaw; this.caster.position.copy(this.object.position); this.caster.rotation.y = a.yaw; const m = this.walker.life, gone = this.at.act === 'fall' ? Math.min(1, Math.max(0, (this.at.since - 0.6) / 1.5)) : 0; this.coat.pose(p, this.at.act === 'fall' ? 0.04 * gone : m.breath * (0.006 + 0.014 * m.effort), this.at.act === 'fall' ? -0.03 * gone : 0.1 * Math.min(1, Math.max(0, (this.at.speed - 3) / 5)), this.walker.sunk, m.belly[1] * 1.6); this.eyes.pose(p)
  }
  private stands = 0
  /** The hair on its neck stands up while it threatens, and lies down again slowly. */
  private bristles(a: Stand, dt: number) { const h = this.den.species.coat.hackles; if (!h) return; const to = a.act === 'warn' || a.act === 'charge' || a.maul ? h : a.act === 'stalk' ? h * 0.6 : 0, was = this.stands; this.stands += (to - was) * (1 - Math.exp(-dt * (to > was ? 5 : 0.9))); if (Math.abs(this.stands - was) > 1e-4) this.coat.raise(this.stands, this.den.species.legs.hip[2] - 0.05, this.den.file.bones[HEAD]!.at[2] + 0.04) }
  private readonly spotted = new Map<object, number>(); private bloody = false
  /** Its wounds spread through the coat, a muzzle in the prey gets red, and what is eaten is gone. */
  private bleed(a: Stand) {
    const k = this.w.blood, c = this.coat, all = k ? (a.wounds ?? null) : null, gore = k ? (a.gore ?? 0) : 0, eaten = k ? (a.eaten ?? 0) : 0, peel = k ? (a.peel ?? 0) : 0; if (!all?.length && !gore && !eaten && !peel && !this.bloody) return; this.bloody = !!(all?.length || gore || eaten || peel); const p = this.den.raw.p, much = k > 1 ? 1.4 : 1
    for (let i = 0; i < 5; i++) { const w = all?.[Math.max(0, all.length - 5) + i]; if (!w) { c.wound(i, 0, 0, 0, 0); continue } let v = this.spotted.get(w); if (v === undefined) this.spotted.set(w, (v = spotOf(this.den.raw, [w.x, w.y, w.z], 1) * 3)); c.wound(i, p[v]!, p[v + 1]!, p[v + 2]!, w.r * much * (0.3 + 0.7 * (1 - Math.exp(-w.age / 6)))) }
    const m = this.den.species.gait.build?.mouth, h = this.den.file.bones[HEAD]!.at; if (m) c.wound(5, 0, h[1] + m[1] - 0.01, h[2] + m[2], gore > 0.02 ? (0.05 + 0.12 * gore) * much : 0)
    if ((eaten > 0 || peel > 0) && this.pose) this.lies(); if (this.den.cut && this.top) { const s = stage(peel); c.peeled(s.k, peel ? s.cut : 0.5, this.top, this.den.cut.mid) }
    if (eaten > 0 && this.pose) { c.eaten(eaten, this.top, () => (this.den.inside ??= inside(this.den.raw))) } else c.eaten(0, 1, () => this.den.inside!)
  }
  private top: 0 | 1 | -1 = 0
  /** The side that lies on top. */
  private lies() { const b = this.pose.bones, n = LOIN * 7; Q.set(b[n]!, b[n + 1]!, b[n + 2]!, b[n + 3]!); return (this.top ||= V.set(1, 0, 0).applyQuaternion(Q).y > 0 ? 1 : -1) }
  /** Its hide as a thing of its own (skinning.ts), null when this kind has none. */
  hide(layers: number) { const d = this.den; return d.cut && this.pose ? new Pelt(d.raw, this.coat, d.cut, this.lies(), this.size, layers) : null }
  /** Out of the nostrils while it breathes out. */
  breathe(dt: number, stir: Stir) {
    // While it noses the air it draws it in.
    if (this.at.act === 'sniff') { this.blows = 0; return } const m = this.walker.life; if (m.puff) { this.blows = this.at.speed > 5 ? 0.12 : 0.75; this.next = 0 } if (this.blows <= 0) return; this.blows -= dt
    const b = this.pose.bones, a = HEAD * 7; for (this.next -= dt; this.next <= 0; this.next += 0.045) { Q.set(b[a]!, b[a + 1]!, b[a + 2]!, b[a + 3]!); this.point(V.set(0.012, this.nose[1] - 0.012, this.nose[2] - 0.012).applyQuaternion(Q).add(W.set(b[a + 4]!, b[a + 5]!, b[a + 6]!))); W.set(0, -0.35, 1).normalize().applyQuaternion(Q).applyAxisAngle(Y, this.at.yaw); stir.breath(V, W, m.effort, this.at.speed * 0.6) }
  }
  /** The way it really goes, for one that is dragged. */ private get way0() { return this.at.grip?.way ?? this.at.yaw }
  private point(v: THREE.Vector3) { return v.multiplyScalar(this.size).applyAxisAngle(Y, this.at.yaw).add(this.object.position) }
  /** Its teeth stay in the skin of the other one, which has moved already in this picture. */ private teeth: Held | null = null
  grab(dt: number, g: Grip, prey: Body) {
    const h = (this.teeth ??= new Held()), a = this.at, [root, neck] = this.walker.arm, s = this.size; prey.skin(g.spot, g.side, V, W); h.place(dt, g, V, prey.at.x, prey.at.z, a.yaw, neck * s * 0.97, root * s, a); h.floor = this.w.land.height(V.x, V.z); this.walker.bite = h.aim(dt, g, V, s, a.brace); if (this.pose) { const f = prey.walker.fences, key = this.herd * 1000 + this.i; f.set(key, fenceOf(this.pose, s, (v) => this.point(v), prey.size, f.get(key) ?? null)) }
  }
  /** What it leaps at: places on a man, moved already in this picture. */ clutch: Clutch | null = null; private readonly arm: Bite = { x: 0, y: 0, z: 0, k: 0, way: 0, pitch: 0, roll: 0, jaw: 0 }
  private mauls(a: Stand) {
    const m = a.maul, w = this.walker; if (!m) { if (w.leaps) w.leaps = w.bite = null; return } const t = m.at ?? m.t, s = this.size, l = (w.leaps ??= { m, t, size: s, clutch: null }), c = this.clutch; l.m = m; l.t = t; l.clutch = c; w.bite = null
    const k = c ? bites(m, t) : 0; if (k <= 0) return; const b = this.arm, q = c!.teeth, tug = m.free < 0 ? clamp((t - 0.1) / 0.2) : 0; b.x = q.x / s; b.y = q.y / s; b.z = q.z / s; b.k = k; b.way = a.yaw + 0.62 * tug * swing(t); b.pitch = lerp(0.1, -0.75, clamp(t / 0.35)); b.roll = -0.25 * m.side + 0.6 * tug * swing(t - 0.02); b.jaw = lerp(0.6, 0.27, clamp((k - 0.85) / 0.15)); w.bite = b
  }
  loose() { if (this.teeth) for (const s of this.w.others()) s.walker.fences.delete(this.herd * 1000 + this.i); this.teeth = null; this.walker.bite = null }
  /** A place on its skin in the world, and the way out of it. */
  skin(spot: keyof typeof SPOTS, side: 1 | -1, at: THREE.Vector3, out: THREE.Vector3) { const d = this.den, key = side > 0 ? spot : `-${spot}`; let v = d.spots.get(key); if (v === undefined) d.spots.set(key, (v = spotOf(d.raw, SPOTS[spot], side))); onSkin(d.raw, d.file.bones, this.pose, v, at, out); this.point(at); out.applyAxisAngle(Y, this.at.yaw) }
  /** For somebody who lifts it: what holds it, null when he lets go. */ aloft = false
  held(h: Hold | null) { this.aloft = this.walker.held(h, this.size) && !!h }
  /** Middle and turn of its trunk, once it lies. */
  middle(at: THREE.Vector3, turn: THREE.Quaternion) { return this.walker.middle(at, turn, this.size) }
  /** Where legs and trunk push plants aside. */
  legs() { if (this.down > 0.25) return this.bed()
    const s = this.size, h = this.pose.hoofs, c = Math.cos(this.at.yaw), n = Math.sin(this.at.yaw); for (const i of HOOFS) { const y = h[i * 4 + 1]! * s - this.w.land.height(h[i * 4]! * s, h[i * 4 + 2]! * s), q = this.spots[i]!; q[0] = h[i * 4]! * s; q[1] = h[i * 4 + 2]! * s; this.spots[i]![2] = clamp(1.25 - y / 0.16) } this.spots[4]![0] = this.at.x + n * 0.45 * s; this.spots[4]![1] = this.at.z + c * 0.45 * s; this.spots[5]![0] = this.at.x - n * 0.4 * s; this.spots[5]![1] = this.at.z - c * 0.4 * s; return this.spots }
  /** How far it lies, 0 to 1. */
  get down() { const a = this.at; return this.aloft ? 0 : a.act === 'fall' ? clamp((a.since - 0.5) / 0.6) : a.act === 'lie' ? clamp((a.since - 2) / 1.5) : 0 }
  /** Lying: neck, head and trunk press the grass flat. */
  private bed() { const b = this.pose.bones; BED.forEach((n, i) => { this.point(V.set(b[n * 7 + 4]!, b[n * 7 + 5]!, b[n * 7 + 6]!)); this.spots[i]![0] = V.x; this.spots[i]![1] = V.z }); return this.spots }
  struck(zone: Zone, from: THREE.Vector3) { this.walker.struck(zone, from) }
  dispose() { this.object.removeFromParent(); this.caster.removeFromParent(); this.eyes.dispose(); this.coat.dispose(); this.horn?.geometry.dispose(); (this.horn?.material as THREE.Material | undefined)?.dispose() }
}

interface Seen { herd: number; i: number; den: Den; dots: number; far: number; at: Stand; phase: number; there: number; body: Body | null; last: number; /** How it lies, kept while nobody sees it. */ bed?: Walker }
const BUDGETS = [{ triangles: 70e3, hero: 1, near: 3, layers: 6 }, { triangles: 150e3, hero: 1, near: 4, layers: 12 }, { triangles: 250e3, hero: 2, near: 6, layers: 24 }] as const
export class Wilds implements Wild {
  budget: Wild['budget']; onStep?: Wild['onStep']; readonly stir: Stir; readonly bars: Walker['bars']; readonly object = new THREE.Group()
  /** Blood: 0 none, 1 as it is, 2 more of it. Only what is drawn, nothing else depends on it. */ blood = 1
  /** Bodies with legs only from this height on the screen. For measuring. */ least = NEAR
  private readonly dens = new Map<Kind, Den>(); private readonly seen = new Map<number, Seen>(); private readonly ids: number[] = []; private readonly rank: Seen[] = []; private round = 0
  constructor(readonly ctx: Ctx, readonly land: Land, readonly herds: Herds, o: { leaves?: number; floating?: number } = {}) { this.budget = { ...BUDGETS[ctx.renderer.quality as 0 | 1 | 2] }; this.stir = new Stir(ctx, land, o); this.bars = lying(land); this.object.name = 'wild'; ctx.scene.add(this.object) }
  async load(kinds: readonly Kind[], progress?: (share: number) => void) {
    let done = 0; const files = new Map<string, Promise<ArrayBuffer>>(), coats = new Map<string, CoatMaps>(), file1 = (f: string) => { let p = files.get(f); if (!p) files.set(f, (p = fetch(FOLDER + f).then((r) => { if (!r.ok) throw new Error(`${f} could not be loaded`); return r.arrayBuffer() }))); return p }
    // All files are asked for at once.
    for (const k of kinds) { const s = KINDS[k]; if (!s || this.dens.has(k)) continue; file1(s.file).catch(() => {}); if (!coats.has(s.coat.maps.colour)) coats.set(s.coat.maps.colour, coatMaps(FOLDER + s.coat.maps.colour, FOLDER + s.coat.maps.comb)) }
    for (const k of kinds) {
      const species = KINDS[k]; if (!species) throw new Error(`There is no body for "${k}" yet`); if (this.dens.has(k)) continue
      const own = openBeast(await file1(species.file)), raw = species.young ? young(own) : species.plain ? own : rut(own), file = beastFile(raw), maps = coats.get(species.coat.maps.colour)!, t = table(new Walker(species.gait, file.bones, 7), file.bones); await maps.combed
      const flock = (level: 2 | 3, max: number) => { const f = new Flock(file, maps, species.coat, t, species.antlers ? { shape: antlers(species.antlers, 0.6, 5, level === 2 ? 1 : 2, raw.extra.antler), material: hornMaterial(), bone: HEAD } : null, level, max); this.object.add(f.object); return f }
      this.dens.set(k, { spots: new Map(), species, raw, file, maps, table: t, flesh: new Flesh(raw, [file.levels[1]!.index!.array, file.shell.index!.array, file.strips.attributes.aNear!.array]), flocks: [flock(2, 40), flock(3, 60)], cut: species.hide ? cutOf(raw) : undefined }); progress?.(++done / kinds.length)
    }
    this.ahead()
  }
  /** What the first look at a body does not need: lashes, the inside of a carcass, a loose hide. Built once out of sight, so that the shaders are there before anybody plays. The first of them would stop the picture for most of a second. */
  private ahead() { for (const d of this.dens.values()) if (d.cut) d.inside ??= inside(d.raw);
    if (this.object.getObjectByName('ahead')) return; const g = new THREE.Group(); g.name = 'ahead'; g.visible = false; const dens = [...this.dens.values()], one = dens.find((d) => d.cut), more = dens.find((d) => d !== one && d.species.eye?.lashes)
    for (const d of [one, more]) { if (!d) continue; const c = new Coat(d.file, d.maps, d.species.coat, { step: this.ctx.renderer.quality as 0 | 1 | 2 }); new Eyes(d.raw, c, d.species.eye ?? RED_EYE); if (d === one) { c.eaten(0.5, 1, () => (d.inside ??= inside(d.raw))); g.add(new Pelt(d.raw, c, d.cut!, 1, 1, 3).object) } g.add(c.object) }
    g.traverse((o) => { o.userData.noBounce = true }); this.object.add(g)
  }
  /** Old bones of one of them on the ground. antlers: 0 none, else how strong. For the picture only: nobody runs into them. */
  rests(kind: Kind, x: number, z: number, yaw: number, seed = 1, horns = 0) {
    const den = this.dens.get(kind)!, g = new THREE.Group(), size = den.species.scale ?? 1, mesh = new THREE.Mesh(oldBones(den.raw, seed), oldBoneMaterial(strands().map)), h = (a: number, b: number) => this.land.height(x + a, z + b), n = new THREE.Vector3(h(-0.5, 0) - h(0.5, 0), 1, h(0, -0.5) - h(0, 0.5)).normalize()
    mesh.castShadow = mesh.receiveShadow = true; g.add(mesh); if (horns && den.species.antlers) { const a = new THREE.Mesh(antlers(den.species.antlers, horns, seed, 1, den.raw.extra.antler), hornMaterial()), at = this.dens.get(kind)!.file.bones[HEAD]!.at; (a.material as THREE.MeshStandardMaterial).color.set(0.42, 0.44, 0.36); a.castShadow = a.receiveShadow = true; a.applyMatrix4(skullAt().multiply(new THREE.Matrix4().makeTranslation(-at[0], -at[1], -at[2]))); g.add(a) }
    g.position.set(x, this.land.height(x, z) - 0.012, z); g.quaternion.setFromUnitVectors(Y, n).multiply(Q.setFromAxisAngle(Y, yaw)); g.scale.setScalar(size); g.traverse((o) => { o.userData.noBounce = true }); g.name = 'old bones'; this.object.add(g); return g
  }
  others() { const out: Body[] = []; for (const s of this.seen.values()) if (s.body) out.push(s.body); return out }
  beast(herd: number, i: number): Body | null { return this.seen.get(herd * 1000 + i)?.body ?? null }

  frame(dt: number, time: number, eye: THREE.Camera) {
    const cam = eye as THREE.PerspectiveCamera, at = V.setFromMatrixPosition(cam.matrixWorld), ex = at.x, ey = at.y, ez = at.z, e = cam.matrixWorld.elements, k = innerHeight / (2 * Math.tan((cam.fov * Math.PI) / 360)), wide = Math.hypot(1, Math.tan((cam.fov * Math.PI) / 360) * Math.hypot(1, cam.aspect)), glass = cam.fov < 20, rank = this.rank; rank.length = 0; this.round++
    for (const id of this.herds.near(ex, ez, glass ? 320 : 200, this.ids)) {
      const herd = this.herds.list.find((h) => h.id === id)!
      for (let i = 0; i < herd.size; i++) {
        if (herd.gone.has(i)) continue; const key = id * 1000 + i; let s = this.seen.get(key); if (!s) { const den = this.dens.get(this.herds.about(id, i).kind); if (!den) continue; this.seen.set(key, (s = { herd: id, i, den, dots: 0, far: 0, at: { x: 0, z: 0, yaw: 0, speed: 0, way: 0, act: 'still', since: 0, fear: 0, look: NaN }, phase: (key * 0.618) % 1, there: 0, body: null, last: 0 })) }
        this.herds.one(id, i, time, s.at); const dx = s.at.x - ex, dz = s.at.z - ez, dy = this.land.height(s.at.x, s.at.z) + 0.9 - ey, d = Math.hypot(dx, dy, dz), ahead = -(dx * e[8]! + dy * e[9]! + dz * e[10]!), side = Math.sqrt(Math.max(0, d * d - ahead * ahead)), out = d > 9 && (ahead < 0 || side > ahead * Math.sqrt(Math.max(0, wide * wide - 1)) + 4.5)
        s.far = d; s.last = this.round; const tall = s.den.species.withers * (s.den.species.scale ?? 1); s.dots = out ? 0 : (tall * k) / Math.max(d, 0.5); rank.push(s)
      }
    }
    rank.sort((a, b) => b.dots - a.dots); let hero = 0, near = 0, body: Body | null = null; const flocks = new Set<Flock>(); for (const d of this.dens.values()) for (const f of d.flocks) { f.begin(); flocks.add(f) }
    // Who has his teeth in another one moves after that one.
    if (rank.some((s) => s.at.grip)) for (const s of rank.slice()) if (s.at.grip) { const g = s.at.grip, p = rank.findIndex((o) => o.herd === g.herd && o.i === g.i), me = rank.indexOf(s); if (p > me) { rank.splice(p + 1, 0, s); rank.splice(me, 1) } }
    for (const s of rank) {
      const den = s.den, had = s.body, want = s.dots > this.least * (had ? 0.85 : 1) && hero + near < this.budget.hero + this.budget.near, first = want && s.dots > HERO * (had?.level === 'hero' ? 0.8 : 1) && hero < this.budget.hero
      if (want) {
        const b = (s.body ??= this.wake(den, s)); first ? hero++ : near++; Object.assign(b.at, s.at); b.object.visible = b.caster.visible = true; b.dress(s.dots, this.budget.layers, first); const prey = s.at.grip && this.beast(s.at.grip.herd, s.at.grip.i); if (prey?.pose) b.grab(dt, s.at.grip!, prey); else b.loose(); b.step(dt); if (s.far < 60 && !s.at.maul && !(s.at.act === 'warn' && den.species.coat.hackles) && !(s.at.grip && s.at.grip.k > 0.5)) b.breathe(dt, this.stir); if (!body && s.far < 45 && !b.aloft) body = b
        s.phase = b.walker.phase; s.there = Math.max(0, s.there - dt / 0.25)
      } else if (s.dots > 0) { s.there = Math.min(1, s.there + dt / 0.25); if (had) { Object.assign(had.at, s.at); had.step(dt); s.phase = had.walker.phase; if (s.there >= 1) { this.drop(s) } } } else if (had && s.far < 60 && hero + near < this.budget.hero + this.budget.near) { /* Behind the camera: only its shadow and its steps count. */ near++; had.coat.flesh = null; Object.assign(had.at, s.at); had.step(dt) } else { if (had) this.drop(s); s.there = 1 }
      if (s.there > 0 && s.dots > 0) { const f = den.flocks[s.dots > MIDDLE * 2.5 ? 0 : 1], a = this.herds.about(s.herd, s.i), size = sizeOf(den.species, a), tempo = den.species.tempo ?? 1, v = s.at.speed / size / tempo, stride = f.stride(s.at.act, v) * size; if (!s.body && stride) s.phase = (s.phase + (s.at.speed * dt) / stride) % 1; f.add(s.at.x, this.land.height(s.at.x, s.at.z), s.at.z, s.at.yaw, size, s.at.act, v, s.phase, s.at.since * tempo, s.there, a.sex === 'male') }
    }
    if (this.woke !== this.round) for (const s of rank) { const den = s.den, had = this.racks.has(s.herd * 1000 + s.i); if (!had && this.antlers(den, s.herd, s.i)) break }
    for (const f of flocks) f.end(); for (const [k, s] of this.seen) if (s.last !== this.round) { if (s.body) this.drop(s); this.seen.delete(k) }
    if (body) this.stir.legs(body.legs(), body.at.x, body.at.z, body.down); else this.stir.legs(null); this.stir.frame(dt, W.set(ex, ey, ez))
  }
  /** Antlers take 6 to 12 ms to build. They are made ahead, one in a picture in which no animal wakes, and stay for as long as the game runs. */
  private readonly racks = new Map<number, THREE.BufferGeometry | null>()
  antlers(den: Den, herd: number, i: number) {
    const key = herd * 1000 + i; let g = this.racks.get(key); if (g !== undefined) return g
    const a = this.herds.about(herd, i); g = den.species.antlers && a.sex === 'male' ? antlers(den.species.antlers, a.q, a.seed, this.ctx.renderer.quality ? 0 : 1, den.raw.extra.antler) : null; this.racks.set(key, g); return g
  }
  private get trails() { return (this.ctx.renderer as unknown as RealRenderer).trails }
  private get movers() { return (this.ctx.renderer as unknown as RealRenderer).shadow.movers }
  /** One body of every kind stays: with the last one its shaders would go, and the next would stop the picture for 70 ms while they are built again. */
  private readonly kept = new Map<Den, Body>()
  private woke = 0
  private wake(den: Den, s: Seen) { this.woke = this.round; const b = new Body(this, den, s.herd, s.i); if (s.bed && s.at.act === 'fall') { b.walker = s.bed; b.fresh = false } this.object.add(b.object, b.caster); this.movers.push(b.caster); this.trails.push(...b.trails); return b }
  private drop(s: Seen) { const b = s.body!; if (b.at.act === 'fall') s.bed = b.walker; const m = this.movers, i = m.indexOf(b.caster); if (i >= 0) m.splice(i, 1); for (const t of b.trails) { const k = this.trails.indexOf(t); if (k >= 0) this.trails.splice(k, 1) } if (!this.kept.has(b.den)) { this.kept.set(b.den, b); b.object.removeFromParent(); b.caster.removeFromParent() } else b.dispose(); s.body = null }
  dispose() { for (const s of this.seen.values()) if (s.body) this.drop(s); for (const b of this.kept.values()) b.dispose(); this.kept.clear(); for (const g of this.racks.values()) g?.dispose(); this.racks.clear(); for (const d of this.dens.values()) { for (const f of d.flocks) f.dispose(); d.maps.colour.dispose(); d.maps.comb.dispose(); d.table.map.dispose() } this.stir.dispose(); this.object.removeFromParent() }
}
export const wild = (ctx: Ctx, land: Land, herds: Herds, o?: { leaves?: number; floating?: number }) => new Wilds(ctx, land, herds, o)
