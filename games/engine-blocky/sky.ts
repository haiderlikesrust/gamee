import * as THREE from 'three'
import { clamp, lerp, noise, smooth, TAU, toColor, type ColorLike } from '../engine/math'
import { shared } from '../engine/materials'
import type { Sky, TimeOfDay, Weather } from '../engine/sky'
import type { Ctx } from '../engine/types'
import type { Reader, Writer } from '../engine/wire'
import { glow, lifeWorld, speck } from './life'

// Day and night of the blocky look: a square sun and a square moon that cross the
// sky, square stars that turn with them, flat clouds made of blocks, and light and
// fog that follow. Everything is worked out on the graphics card or from a few
// colours, so a whole day costs no more than a still picture.
//
// The creator of a game can pick a light and a weather, and a rule can change both.
// Weather lies over the colours of the hour. A light the creator picked stands still
// while the clock goes on, and a rule moves the clock itself: "make it night" lets
// the night begin.

export interface BlockSkyOptions {
  /** Real minutes of a full day. Default 8. 0 stops the clock. */
  minutes?: number
  /** Hour the first day starts, 0 to 24. Default 8. */
  start?: number
  /** Metres until fog has taken everything. Default 78. */
  view?: number
  /** Height of the clouds in metres. Default 64. false leaves them out. */
  clouds?: number | false
  /** How much of the sky they cover, 0 to 1. Default 0.42. */
  cover?: number
  /** How dark the night is under the open sky: 0 is a bright night, 1 almost black. Default 0.4. */
  dark?: number
  /** Colours of the day. Default: sky and fog of the game's theme. */
  top?: ColorLike; horizon?: ColorLike
}

const COLORS = /* glsl */ `
uniform vec3 uTop, uFar, uGlow, uSun; uniform float uNight;
// Colour of the air in a direction: bands of one shade, warm around a low sun.
vec3 air(vec3 d){
  float up = clamp(d.y, 0., 1.), t = 1. - pow(1. - smoothstep(0., .62, up), 2.2);
  vec3 c = mix(uFar, uTop, t);
  vec2 a = normalize(d.xz + 1e-5), b = normalize(uSun.xz + 1e-5);
  float near = pow(max(0., .5 + .5 * dot(a, b)), 1.6);
  return mix(c, uGlow, near * (1. - smoothstep(0., .42, up)) * uNight);
}`

const DOME = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform vec3 uAxis, uLamp, uMoonColor; uniform float uStars, uTurn, uPhase, uTime, uSunUp, uVeil;
${COLORS}
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
void main(){
  vec3 d = normalize(vDir), c = air(d);
  c = mix(c, air(vec3(d.x, 0., d.z)) * .92, smoothstep(0., -.12, d.y));
  float clear = smoothstep(.0, .16, d.y);
  if (uStars > .01 && d.y > 0.) {
    // Stars sit on a cube that turns around the same axis as the sun.
    vec3 x = normalize(cross(uAxis, vec3(0., 1., 0.))), y = cross(uAxis, x); float s = sin(uTurn), k = cos(uTurn);
    vec3 q = vec3(dot(d, x) * k + dot(d, y) * s, dot(d, y) * k - dot(d, x) * s, dot(d, uAxis)), a = abs(q);
    float side = a.x > a.y && a.x > a.z ? (q.x > 0. ? 0. : 1.) : a.y > a.z ? (q.y > 0. ? 2. : 3.) : (q.z > 0. ? 4. : 5.);
    vec2 g = (side < 2. ? q.yz / a.x : side < 4. ? q.xz / a.y : q.xy / a.z) * 46. + side * 131.;
    vec2 id = floor(g), f = fract(g); float r = h21(id), size = r > .996 ? .34 : r > .985 ? .24 : .17;
    vec2 o = .5 + (vec2(h21(id + 7.), h21(id + 3.)) - .5) * .4;
    float on = step(.965, r) * step(max(abs(f.x - o.x), abs(f.y - o.y)), size * .5);
    c += mix(vec3(.75, .85, 1.), vec3(1., .86, .7), h21(id + 11.)) * on * uStars * clear * (.75 + .35 * sin(uTime * 1.7 + r * 700.)) * 1.5;
  }
  // Sun and moon are 10 by 10 pixels, facing the middle of the world.
  vec3 u = normalize(cross(uAxis, uSun)), v = uAxis;
  float w = dot(d, uSun);
  vec2 p = vec2(dot(d, u), dot(d, v)) / max(abs(w), .001);
  float edge = max(abs(p.x), abs(p.y));
  if (w > 0.) {
    // Three square halos, then the disc with a lighter heart.
    float halo = step(edge, .3) * .05 + step(edge, .215) * .08 + step(edge, .15) * .14;
    c += uLamp * halo * uSunUp;
    if (edge < .1) { vec2 px = floor((p + .1) / .02); float m = max(abs(px.x - 4.5), abs(px.y - 4.5)); if (!(m > 4. && min(abs(px.x - 4.5), abs(px.y - 4.5)) > 4.)) c = mix(c, uLamp * (m < 2. ? 9. : m < 3.6 ? 7. : 5.), smoothstep(-.1, -.03, d.y)); }
  } else {
    float halo = step(edge, .19) * .02 + step(edge, .12) * .03;
    c += uMoonColor * halo * uStars;
    if (edge < .076) {
      vec2 px = floor((p + .076) / .0152); float n = h21(px + 3.), shade = n > .78 ? .72 : n > .55 ? .88 : 1.;
      // The dark side moves on by two columns a day.
      float full = step(abs(px.x - 4.5 - uPhase * 10.) , 4.99);
      c = mix(c, mix(uTop * 1.3 + .01, uMoonColor * shade * 1.9, full), clear * smoothstep(.02, .3, uStars));
    }
  }
  // Behind fog and rain there is no sun, no moon and no star.
  gl_FragColor = vec4(mix(c, air(d), uVeil), 1.);
}`

const CLOUD_VERT = /* glsl */ `
attribute vec2 aCell; uniform vec2 uDrift; uniform float uSpan, uHigh; varying vec3 vWay; varying float vFar, vFace;
void main(){
  // Every block of cloud wraps around the camera, so the sheet never ends.
  vec2 c = aCell + uDrift - cameraPosition.xz; c = mod(c + uSpan * .5, uSpan) - uSpan * .5;
  vec3 p = vec3(position.x + c.x + cameraPosition.x, position.y + uHigh, position.z + c.y + cameraPosition.z);
  vWay = p - cameraPosition; vFar = length(c) / (uSpan * .5); vFace = (normal.y > .5 ? 1. : normal.y < -.5 ? .87 : abs(normal.x) > .5 ? .93 : .97) * (.97 + .06 * fract(sin(dot(aCell, vec2(.173, .391))) * 437.6));
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}`
const CLOUD_FRAG = /* glsl */ `
precision highp float;
varying vec3 vWay; varying float vFar, vFace; uniform vec3 uLit; uniform float uSolid;
${COLORS}
void main(){
  vec3 d = normalize(vWay), a = air(d);
  float k = (1. - smoothstep(.45, .97, vFar)) * uSolid;
  vec3 low = mix(uLit, uGlow * 1.15, uNight * pow(max(0., .5 + .5 * dot(normalize(d.xz + 1e-5), normalize(uSun.xz + 1e-5))), 2.) * .7);
  gl_FragColor = vec4(mix(a, low * vFace, k), 1.);
}`

/** What the light does when the sun stands this high (sine of its height), from midnight to noon. */
interface Mood { at: number; top: THREE.Color; far: THREE.Color; glow: THREE.Color; low: number; sun: THREE.Color; power: number; hemi: number; env: number; day: number; stars: number }

/** What a weather does to the air: how much of the view is left, how much of its own colour it brings, how much light comes through and how much of the clouds stays. */
const AIR: Record<Weather, { view: number; veil: number; light: number; solid: number; color: string }> = {
  clear: { view: 1, veil: 0, light: 1, solid: 1, color: '#c4def2' },
  fog: { view: 0.32, veil: 0.92, light: 0.55, solid: 0, color: '#bcc5cc' },
  rain: { view: 0.6, veil: 0.8, light: 0.42, solid: 0.55, color: '#76838f' },
  snow: { view: 0.5, veil: 0.75, light: 0.6, solid: 0.4, color: '#c3ccd8' },
  embers: { view: 0.7, veil: 0.6, light: 0.6, solid: 0.5, color: '#8f5a43' },
}
/** Hour a picked light shows, and the hour a rule moves the clock to. */
const SHOWN: Record<TimeOfDay, number> = { dawn: 6.7, day: 11, dusk: 17.35, night: 22.6 }, MOVED: Record<TimeOfDay, number> = { dawn: 5.8, day: 9, dusk: 17.4, night: 18.45 }
const isLate = (hour: number) => hour < 5.75 || hour >= 18.4

export class BlockSky {
  readonly object = new THREE.Group()
  private sample: THREE.SkinnedMesh | null = null
  /** Hour of the day, 0 to 24. Write it to jump. */
  hour: number
  /** Days since the start. The first is 1. */
  day = 1
  /** Real minutes of a day. 0 stops the clock. */
  minutes: number
  /** Called once when the sun sets and when it rises. */
  onNight: ((day: number) => void) | null = null
  onDay: ((day: number) => void) | null = null
  /** The hour in the picture. It follows the clock and glides when the clock jumps. */
  private shown: number
  private readonly air = { view: 1, veil: 0, light: 1, solid: 1, color: new THREE.Color(AIR.clear.color) }; private readonly tint = new THREE.Color()
  private wasNight: boolean; private readonly engine: Sky; private readonly view: number; private readonly moods: Mood[]
  private readonly axis = new THREE.Vector3(0.12, 0.62, 1).normalize(); private readonly east = new THREE.Vector3(); private readonly north = new THREE.Vector3(); private readonly toSun = new THREE.Vector3()
  private readonly u: Record<string, THREE.IUniform>; private readonly dome: THREE.Mesh; private readonly sheet: THREE.Mesh | null = null
  private readonly fog: THREE.Fog; private readonly was: { fog: THREE.Scene['fog']; env: number; rim: THREE.Color; hidden: THREE.Object3D[] }
  private readonly a = new THREE.Color(); private readonly b = new THREE.Color(); private readonly way = new THREE.Vector3(); private readonly ground = new THREE.Color()

  constructor(private ctx: Ctx, o: BlockSkyOptions = {}) {
    const { theme, scene } = ctx, engine = (this.engine = ctx.sky), top = o.top ?? theme.sky, far = o.horizon ?? theme.fog, dark = clamp(o.dark ?? 0.4)
    this.hour = o.start ?? 8; this.minutes = o.minutes ?? 8; this.wasNight = this.late; this.view = o.view ?? 78; this.shown = this.goal; this.weather(0)
    engine.onTime = (time) => this.moveTo(time)
    this.east.crossVectors(new THREE.Vector3(0, 1, 0), this.axis).normalize(); this.north.crossVectors(this.axis, this.east).normalize()
    this.ground.set(theme.ground)
    const night = lerp(0.85, 0.12, dark)
    const moods: (Omit<Mood, 'top' | 'far' | 'glow' | 'sun'> & Record<'top' | 'far' | 'glow' | 'sun', ColorLike>)[] = [
      { at: -0.32, top: toColor('#0a1230').multiplyScalar(lerp(1.3, 0.55, dark)), far: toColor('#1c2950').multiplyScalar(lerp(1.2, 0.6, dark)), glow: '#1c2950', low: 0, sun: '#a9c0ff', power: 1.5 * night, hemi: 1.15 * night + 0.1, env: 0.12, day: 0, stars: 1 },
      { at: -0.13, top: '#1a2350', far: '#43406f', glow: '#a4506a', low: 0.6, sun: '#a9c0ff', power: 0.35 * night, hemi: lerp(0.55, 0.38, dark), env: 0.16, day: 0.12, stars: 0.65 },
      { at: 0.02, top: '#3f5a9c', far: '#a987a0', glow: '#ff9159', low: 1, sun: '#ff8d4a', power: 0.25, hemi: 0.85, env: 0.3, day: 0.5, stars: 0.12 },
      { at: 0.16, top: toColor(top).lerp(toColor('#5a7fc0'), 0.3), far: toColor(far).lerp(toColor('#ffd7a8'), 0.45), glow: '#ffc27e', low: 0.8, sun: '#ffbf80', power: 2.3, hemi: 0.95, env: 0.36, day: 0.85, stars: 0 },
      { at: 0.42, top: toColor(top), far: toColor(far), glow: far, low: 0, sun: '#fff1d8', power: 2.6, hemi: 0.88, env: 0.36, day: 1, stars: 0 },
    ]
    this.moods = moods.map((m) => ({ ...m, top: toColor(m.top), far: toColor(m.far), glow: toColor(m.glow), sun: toColor(m.sun) }))
    const shareds = { uTop: { value: new THREE.Color() }, uFar: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() }, uSun: { value: this.toSun }, uNight: { value: 0 } }
    this.u = { ...shareds, uAxis: { value: this.axis }, uLamp: { value: new THREE.Color() }, uMoonColor: { value: new THREE.Color('#dfe8ff') }, uStars: { value: 0 }, uTurn: { value: 0 }, uPhase: { value: 0 }, uTime: shared.time, uSunUp: { value: 1 }, uVeil: { value: 0 }, uDrift: { value: new THREE.Vector2() }, uSpan: { value: SPAN }, uHigh: { value: 0 }, uLit: { value: new THREE.Color() }, uSolid: { value: 1 } }
    this.dome = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.ShaderMaterial({ uniforms: this.u, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false, vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position * 50., 1.); }', fragmentShader: DOME }))
    this.dome.frustumCulled = false; this.dome.renderOrder = -1000; this.object.add(this.dome)
    if (o.clouds !== false) {
      this.u.uHigh!.value = o.clouds ?? 64
      this.sheet = new THREE.Mesh(sheet(o.cover ?? 0.42), new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: CLOUD_VERT, fragmentShader: CLOUD_FRAG, fog: false }))
      this.sheet.frustumCulled = false; this.object.add(this.sheet)
    }
    // The engine keeps its lamps, its own dome and round clouds step aside.
    const own = this.parts
    this.was = { fog: scene.fog, env: scene.environmentIntensity, rim: shared.rim.value.clone(), hidden: [own.dome, own.clouds].filter((x): x is THREE.Object3D => !!x && x.visible) }
    for (const x of this.was.hidden) x.visible = false
    if (!ctx.run.active) this.object.add((this.sample = speck()))
    this.fog = new THREE.Fog('#ffffff', this.view * 0.42, this.view); scene.fog = this.fog
    this.paint()
  }
  /** Sets the clock for a new run. onNight and onDay are not called for it, ask night instead. */
  start(hour: number, day = 1) { this.hour = ((hour % 24) + 24) % 24; this.day = day; this.wasNight = this.late; this.shown = this.goal; return this }
  /** With others in the world everybody has the clock of the host. In startRun, after start(). */
  share() { this.shares = this.ctx.room.playing; return this }
  private shares = false; private tick = 0
  private together(dt: number) {
    const { room, time } = this.ctx, s = room.state.sky as unknown
    if (room.host) { if ((this.tick -= dt) <= 0) { this.tick = 1; room.state.sky = [this.hour, this.day, time.now] } return }
    if (!Array.isArray(s) || !s.every(Number.isFinite)) return
    // A little apart is nobody's trouble. After a jump, like an evening that comes early, everybody jumps.
    const passed = this.minutes > 0 ? (time.now - s[2]) * 24 / (this.minutes * 60) : 0, off = s[0] + (s[1] - this.day) * 24 + passed - this.hour
    if (Math.abs(off) > 0.4 && time.now - s[2] < 3) { this.hour = s[0]; this.day = s[1] }
  }
  /** For somebody who comes late. */
  save(w: Writer) { w.f32(this.hour).u16(this.day) }
  load(r: Reader) { const hour = r.f32(), day = r.u16(); if (!r.bad) this.start(hour, day) }
  /** True when the clock stands between sunset and sunrise. */
  get late() { return isLate(this.hour) }
  /** The light the creator picked for this game, or null. The clock goes on, so nights can be counted, only the light stands still. */
  get still(): TimeOfDay | null { return this.engine.fixed ? this.engine.time : null }
  /** True while it is dark: from sunset to sunrise, always when the creator picked night, and never when he picked day. */
  get night() { const s = this.still; return s === 'night' || (s !== 'day' && this.late) }
  /** How much of this day or this night is over, 0 to 1. */
  get part() { return this.late ? (((this.hour - 18.4 + 24) % 24) / 11.35) : (this.hour - 5.75) / 12.65 }
  /** Daylight: 0 at night, 1 in the day. */
  get light() { return glow.day.value }

  /** Called by the engine, also behind the title. */
  update(dt: number) {
    if (this.shares && this.ctx.room.playing) this.together(dt)
    if (this.minutes > 0) this.hour += (dt * 24) / (this.minutes * 60)
    while (this.hour >= 24) { this.hour -= 24; this.day++ }
    if (this.sample) { if (this.ctx.run.active) this.dropSample(); else this.sample.position.copy(this.ctx.camera.getWorldDirection(this.way)).multiplyScalar(6).add(this.ctx.camera.position) }
    const d = this.u.uDrift!.value as THREE.Vector2; d.x = (d.x + dt * 0.9) % SPAN; d.y = (d.y + dt * 0.25) % SPAN
    const n = this.late
    if (n !== this.wasNight) { this.wasNight = n; if (n) this.onNight?.(this.day); else this.onDay?.(this.day) }
    this.shown = (this.shown + (((this.goal - this.shown + 36) % 24) - 12) * Math.min(1, dt * 3.5) + 24) % 24
    this.weather(dt)
    this.paint()
  }
  private get goal() { const s = this.still; return s ? SHOWN[s] : this.hour }
  /** What the engine keeps to itself: its dome, its round clouds and the drops of rain. */
  private get parts() { return this.engine as unknown as { dome: THREE.Object3D; clouds: THREE.Object3D | null; drops: THREE.Object3D | null } }

  /** A rule asks for a time of day. A night can begin early and a morning can come early, both are told to the game. Back to dusk is not a new day. */
  private moveTo(time: TimeOfDay) {
    if (this.still) return
    const late = this.late
    if (time === 'night' && late) return
    if (late && time !== 'dusk') { if (this.hour > 12) this.day++ } else if (late && this.hour < 12) this.day--
    this.hour = MOVED[time]
    if (time === 'dusk') this.wasNight = false
  }
  private weather(dt: number) {
    const to = AIR[this.engine.weather], a = this.air, k = dt > 0 ? Math.min(1, dt * 1.4) : 1, own = this.parts
    a.view += (to.view - a.view) * k; a.veil += (to.veil - a.veil) * k; a.light += (to.light - a.light) * k; a.solid += (to.solid - a.solid) * k; a.color.lerp(this.tint.set(to.color), k)
    if (own.clouds) own.clouds.visible = false
    // It does not rain in a cave or in a house.
    if (own.drops) own.drops.visible = (lifeWorld()?.lightAt?.(this.ctx.camera.position).sky ?? 1) > 0.45
  }

  private paint() {
    const { ctx, engine, u, moods, toSun, air } = this, turn = ((this.shown - 6) / 24) * TAU, up = Math.sin(turn)
    // The day is a little longer than the night, as the sun moves around a leaning axis.
    toSun.copy(this.east).multiplyScalar(Math.cos(turn)).addScaledVector(this.north, up).normalize()
    let i = 0
    while (i < moods.length - 2 && toSun.y > moods[i + 1]!.at) i++
    const x = moods[i]!, y = moods[i + 1]!, t = smooth((toSun.y - x.at) / (y.at - x.at)), mix = (p: THREE.Color, q: THREE.Color, out: THREE.Color) => out.copy(p).lerp(q, t), num = (p: number, q: number) => lerp(p, q, t)
    mix(x.top, y.top, u.uTop!.value); mix(x.far, y.far, u.uFar!.value); mix(x.glow, y.glow, u.uGlow!.value); u.uNight!.value = num(x.low, y.low)
    const day = (glow.day.value = num(x.day, y.day)); (u.uTop!.value as THREE.Color).multiplyScalar(lerp(1, 1.2, day)); (u.uFar!.value as THREE.Color).multiplyScalar(lerp(1, 0.98, day))
    // Weather has a colour of its own, as bright as the hour allows.
    if (air.veil > 0.001) { this.tint.copy(air.color).multiplyScalar(lerp(0.055, 1, day)); (u.uFar!.value as THREE.Color).lerp(this.tint, air.veil); (u.uTop!.value as THREE.Color).lerp(this.tint.multiplyScalar(0.86), air.veil); (u.uGlow!.value as THREE.Color).lerp(u.uFar!.value, air.veil) }
    u.uVeil!.value = clamp(air.veil * 1.1); u.uSolid!.value = air.solid
    u.uStars!.value = num(x.stars, y.stars); u.uTurn!.value = turn; u.uPhase!.value = ((this.day * 0.2) % 2) - 1 + 0.8; u.uSunUp!.value = clamp(toSun.y * 6 + 0.9)
    mix(x.sun, y.sun, this.a); (u.uLamp!.value as THREE.Color).copy(this.a)
    // By night the lamp of the engine is the moon, which stands opposite. Both are out while they change over.
    const moon = toSun.y < -0.055, high = Math.abs(toSun.y + 0.055)
    engine.sunDirection.copy(toSun); if (moon) engine.sunDirection.negate()
    if (engine.sunDirection.y < 0.09) { engine.sunDirection.y = 0.09; engine.sunDirection.normalize() }
    const sun = engine.sun as THREE.DirectionalLight
    sun.position.copy(engine.sunDirection); sun.color.copy(this.a); sun.intensity = (moon ? moods[0]!.power : num(x.power, y.power)) * clamp(high * (moon ? 7 : 12)) * air.light
    if (moon) sun.color.copy(moods[0]!.sun)
    engine.hemi.color.copy(u.uTop!.value).lerp(WHITE, 0.42); engine.hemi.groundColor.copy(u.uFar!.value).multiplyScalar(0.62).lerp(this.ground, 0.3); engine.hemi.intensity = num(x.hemi, y.hemi)
    ctx.scene.environmentIntensity = num(x.env, y.env); shared.rim.value.copy(u.uTop!.value).multiplyScalar(0.3)
    ;(u.uLit!.value as THREE.Color).copy(WHITE).multiplyScalar(lerp(0.05, 1.12, day)).lerp(this.b.copy(u.uFar!.value), lerp(0.55, 0.12, day))
    this.fog.near = this.view * air.view * lerp(0.42, 0.12, air.veil); this.fog.far = this.view * air.view
    // Fog has the colour of the air where the camera looks, so the end of the world melts into the sky at sunset too.
    ctx.camera.getWorldDirection(this.way); const l = Math.hypot(this.way.x, this.way.z) || 1, s = Math.hypot(toSun.x, toSun.z) || 1, near = (0.5 + (0.5 * (this.way.x * toSun.x + this.way.z * toSun.z)) / (l * s)) ** 1.6
    this.fog.color.copy(u.uFar!.value).lerp(u.uGlow!.value, near * u.uNight!.value)
  }

  private dropSample() { const m = this.sample; if (!m) return; m.removeFromParent(); m.skeleton.dispose(); (m.material as THREE.Material).dispose(); this.sample = null }
  dispose() {
    this.dropSample(); this.object.removeFromParent()
    for (const m of [this.dome, this.sheet]) if (m) { m.geometry.dispose(); (m.material as THREE.Material).dispose() }
    for (const x of this.was.hidden) x.visible = true
    this.engine.onTime = null
    this.ctx.scene.fog = this.was.fog; this.ctx.scene.environmentIntensity = this.was.env; shared.rim.value.copy(this.was.rim); glow.day.value = 1
    this.engine.set({})
  }
}

const WHITE = new THREE.Color(1, 1, 1)
const CELL = 12, CELLS = 34, SPAN = CELL * CELLS
/** One sheet of cloud blocks. Faces between two blocks are left out, across the border too. */
function sheet(cover: number) {
  const on = (x: number, z: number) => { const i = ((x % CELLS) + CELLS) % CELLS, j = ((z % CELLS) + CELLS) % CELLS, a = (i / CELLS) * TAU, b = (j / CELLS) * TAU; return noise(Math.cos(a) * 1.9 + 5, Math.sin(a) * 1.9 + Math.cos(b) * 1.9, 3) + noise(Math.sin(b) * 2.1 + 9, Math.cos(a) * 2.6 + Math.cos(b) * 2.2, 8) * 0.7 + noise(i * 0.61, j * 0.61, 21) * 0.35 > 0.55 - cover * 1.25 }
  const pos: number[] = [], nor: number[] = [], cell: number[] = [], idx: number[] = [], h = CELL / 2, tall = 4
  const quad = (i: number, j: number, n: readonly [number, number, number], p: readonly (readonly [number, number, number])[]) => { const b = pos.length / 3; for (const q of p) { pos.push(...q); nor.push(...n); cell.push((i + 0.5) * CELL, (j + 0.5) * CELL) } idx.push(b, b + 1, b + 2, b, b + 2, b + 3) }
  for (let i = 0; i < CELLS; i++) for (let j = 0; j < CELLS; j++) {
    if (!on(i, j)) continue
    quad(i, j, [0, 1, 0], [[-h, tall, h], [h, tall, h], [h, tall, -h], [-h, tall, -h]]); quad(i, j, [0, -1, 0], [[-h, 0, -h], [h, 0, -h], [h, 0, h], [-h, 0, h]])
    if (!on(i + 1, j)) quad(i, j, [1, 0, 0], [[h, 0, h], [h, 0, -h], [h, tall, -h], [h, tall, h]]); if (!on(i - 1, j)) quad(i, j, [-1, 0, 0], [[-h, 0, -h], [-h, 0, h], [-h, tall, h], [-h, tall, -h]])
    if (!on(i, j + 1)) quad(i, j, [0, 0, 1], [[-h, 0, h], [h, 0, h], [h, tall, h], [-h, tall, h]]); if (!on(i, j - 1)) quad(i, j, [0, 0, -1], [[h, 0, -h], [-h, 0, -h], [-h, tall, -h], [h, tall, -h]])
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aCell', new THREE.Float32BufferAttribute(cell, 2)); g.setIndex(idx)
  return g
}

/**
 * Day and night. Call it in setup, so shaders are built once, and set the hour in startRun:
 * sky = blockSky(ctx, { minutes: 8 }); ... sky.start(8). Read sky.night, sky.hour and sky.day.
 */
export const blockSky = (ctx: Ctx, o: BlockSkyOptions = {}) => ctx.add(new BlockSky(ctx, o))
