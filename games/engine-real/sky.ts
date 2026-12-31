import * as THREE from 'three'
import { loadTexture, shared } from '../engine/materials'
import { cut, plain } from '../engine/plain'
import { Rng, toColor, type ColorLike } from '../engine/math'
import type { Renderer } from '../engine/render'
import type { Theme, TimeOfDay, Weather } from '../engine/sky'
import { PROBE_READ } from './probes'
import { SCAN_SKIES } from './scan-skies'
import { CASCADES, CascadeShadow, realSun, SHADOW_AIR } from './shadows'

// A photographed sky that also lights the level. The picture is only half of it:
// highlights are stretched back to real brightness, the sun is a separate light
// with its own disc and glow, and haze near the horizon has the colour of the fog.

export type Mood = 'overcast' | 'dusk' | 'noon' | 'night' | 'storm' | 'dawn'

/** Treatment of the finished picture. */
export interface Grade {
  /** Exposure limits. The eye adapts between them. */ exposure: [number, number]
  /** Brightness the picture is pulled to. 0.18 is a normal photograph. */ key: number
  contrast: number; saturation: number
  /** Colour of the dark and of the bright parts, 1 is neutral. */ shade: [number, number, number]; light: [number, number, number]
}
export interface MoodDef {
  /** Height of the sun in radians. */ up: number
  /** Where in the picture the sun is, 0 to 1. */ at: number
  /** Direction of the sun in the level, radians. */ around: number
  sun: string
  /** Light of the sun on a white wall facing it. */ power: number
  /** Average light of the sky. */ sky: number
  soft: number
  /** Average colour of the picture, so sky can be a real amount. */ mean: [number, number, number]
  /** Haze at the horizon toward the sun and away from it, before sky. */ near: [number, number, number]; far: [number, number, number]
  /** How much brighter than the picture its highlights really are. */ boost: number
  disc: number; glow: number
  /** Haze per metre at the ground and the height where it thins out. */ haze: number; high: number
  /** Light shafts and dust in the sun. */ shafts: number
  tint: [number, number, number]
  grade: Grade
}

export const MOODS: Record<Mood, MoodDef> = {
  overcast: { up: 0.72, at: 0.48, around: -0.9, sun: '#f2f1ec', power: 1.15, sky: 0.5, soft: 0.055, mean: [0.347, 0.366, 0.4], near: [0.36, 0.375, 0.392], far: [0.318, 0.332, 0.35], boost: 0.5, disc: 0, glow: 0, haze: 0.0024, high: 60, shafts: 0.35, tint: [1.02, 1, 0.97], grade: { exposure: [0.42, 11], key: 0.18, contrast: 0.72, saturation: 0.92, shade: [0.97, 1, 1.03], light: [1.01, 1, 0.985] } },
  dusk: { up: 0.225, at: 0.528, around: -2.94, sun: '#ffbe8e', power: 2.9, sky: 0.29, soft: 0.014, mean: [0.143, 0.138, 0.168], near: [0.25, 0.2, 0.18], far: [0.153, 0.142, 0.152], boost: 2.2, disc: 14, glow: 0.42, haze: 0.0032, high: 45, shafts: 0.9, tint: [0.9, 1, 1.1], grade: { exposure: [0.4, 14], key: 0.155, contrast: 0.52, saturation: 0.84, shade: [0.87, 1.01, 1.1], light: [1.03, 1, 0.95] } },
  noon: { up: 0.84, at: 0.46, around: 0.62, sun: '#fff6ec', power: 3.7, sky: 0.54, soft: 0.0085, mean: [0.289, 0.363, 0.497], near: [0.45, 0.47, 0.5], far: [0.4, 0.42, 0.455], boost: 1.6, disc: 40, glow: 0.32, haze: 0.0022, high: 80, shafts: 0.5, tint: [1.12, 1.02, 0.86], grade: { exposure: [0.26, 9], key: 0.185, contrast: 0.6, saturation: 0.88, shade: [0.965, 1, 1.045], light: [1.012, 1, 0.98] } },
  night: { up: 0.62, at: 0.525, around: -0.7, sun: '#b4c4de', power: 0.16, sky: 0.028, soft: 0.01, mean: [0.031, 0.04, 0.057], near: [0.05, 0.058, 0.072], far: [0.03, 0.037, 0.05], boost: 1.5, disc: 3, glow: 0.12, haze: 0.0055, high: 40, shafts: 0.9, tint: [1.02, 1, 0.94], grade: { exposure: [1, 60], key: 0.063, contrast: 0.42, saturation: 0.62, shade: [0.94, 1, 1.09], light: [1.02, 1, 0.97] } },
  storm: { up: 0.6, at: 0.473, around: 0.9, sun: '#dfe6e2', power: 0.55, sky: 0.3, soft: 0.07, mean: [0.044, 0.068, 0.076], near: [0.082, 0.098, 0.09], far: [0.058, 0.074, 0.075], boost: 0.8, disc: 0, glow: 0, haze: 0.0055, high: 50, shafts: 0.25, tint: [1.28, 1, 0.98], grade: { exposure: [0.6, 13], key: 0.13, contrast: 0.55, saturation: 0.8, shade: [0.97, 1, 1.02], light: [1.01, 1, 0.98] } },
  dawn: { up: 0.24, at: 0.48, around: -1, sun: '#ffd3a6', power: 1.9, sky: 0.4, soft: 0.02, mean: [0.37, 0.391, 0.442], near: [0.6, 0.47, 0.38], far: [0.345, 0.34, 0.35], boost: 1.4, disc: 12, glow: 0.45, haze: 0.0038, high: 26, shafts: 1.2, tint: [1, 1, 0.96], grade: { exposure: [0.45, 10], key: 0.165, contrast: 0.54, saturation: 0.86, shade: [0.96, 1, 1.05], light: [1.03, 1, 0.96] } },
}

for (const m in SCAN_SKIES) Object.assign(MOODS[m as Mood], SCAN_SKIES[m as Mood])
/** value: how much of the light behind windows shows outside, 0 in the sun, 1 at night. day: 1 by day, less in the dark, for things that shine by themselves and must not be blinding there. */
export const evening = { value: 0, day: 1 }
const EVENING: Partial<Record<Mood, number>> = { dusk: 0.8, night: 0.8, dawn: 0.4, storm: 0.5, overcast: 0.12 }
const FOR_TIME: Record<TimeOfDay, Mood> = { dawn: 'dawn', day: 'noon', dusk: 'dusk', night: 'night' }
const TIME_OF: Record<Mood, TimeOfDay> = { overcast: 'day', storm: 'day', noon: 'day', dusk: 'dusk', night: 'night', dawn: 'dawn' }
/** What a creator or one of his rules asks for. */
type Wish = { time?: TimeOfDay; weather?: Weather }
const moodFor = (time: TimeOfDay, w: Weather): Mood => (time === 'day' && w !== 'clear' && w !== 'embers' ? (w === 'rain' ? 'storm' : 'overcast') : FOR_TIME[time])
const WET: Record<Weather, number> = { clear: 0, fog: 0.018, rain: 0.004, snow: 0.006, embers: 0.004 }

/** Haze colour in a direction. The sky fades into it and so does everything far away. */
export const HAZE = /* glsl */ `
uniform vec3 uRlNear, uRlFar, uRlSun, uRlSunC;
vec3 rlHaze(vec3 d){
  float a = .5 + .5 * dot(normalize(d.xz + 1e-5), normalize(uRlSun.xz + 1e-5)), g = max(dot(d, uRlSun), 0.);
  return mix(uRlFar, uRlNear, a * a * a) + uRlSunC * (pow(g, 6.) * .035 + pow(g, 40.) * .06);
}`

const SKY = /* glsl */ `
precision highp float;
${HAZE}
uniform sampler2D uMap; uniform vec4 uTurn; uniform vec3 uGain, uGround, uDisc; uniform float uLod, uTime, uBoost, uHazy, uHas;
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h21(i), h21(i + vec2(1., 0.)), f.x), mix(h21(i + vec2(0., 1.)), h21(i + vec2(1.)), f.x), f.y); }
vec3 photo(vec3 d, float shift){
  // The picture drifts on a flat layer overhead: fast above, slow at the horizon.
  d = normalize(vec3(d.xz + uTurn.zw * shift * (d.y + .06), d.y).xzy);
  return textureLod(uMap, vec2(atan(d.x, d.z) * .15915494 + uTurn.x, asin(clamp(d.y, 0., 1.)) * .63661977 * .996 + .002), uLod).rgb;
}
vec3 skyColor(vec3 d){
  vec3 haze = rlHaze(d);
  float up = max(d.y, 0.), s = max(dot(d, uRlSun), 0.);
  vec3 c = uGain * .4;
  float cloud = .5;
  if (uHas > .5) {
    float t = uTime / 95., p = fract(t), q = fract(t + .5);
    vec3 e = normalize(vec3(d.x, up, d.z));
    c = mix(photo(e, p - .5), photo(e, q - .5), abs(p * 2. - 1.));
    float l = dot(c, vec3(.3, .6, .1));
    cloud = clamp(1. - (c.b - c.r) / max(c.b, .01) * 2.6, 0., 1.);
    if (uLod < .5) { vec2 g = d.xz / (up + .12); float n = n2(g * 21.) * .5 + n2(g * 47.) * .3 + n2(g * 96.) * .2; c *= 1. + (n - .5) * .16 * cloud * smoothstep(.05, .3, up); }
    c = uGain * c / (1. - uBoost * c);
  }
  // Light the sun spreads in thin cloud and dust around itself.
  c += uRlSunC * (pow(s, 5.) * .03 + pow(s, 28.) * .1 + pow(s, 220.) * .5) * (.45 + .55 * cloud);
  c += uDisc * smoothstep(.99994, .99998, s) * (1. - cloud * .85) + uDisc * .02 * pow(s, 2600.);
  c = mix(c, haze, exp(-up * uHazy));
  // Under the horizon the haze goes on for a bit, then comes the lit ground, for reflections and bounce.
  return mix(c, uGround, smoothstep(.01, .22, -d.y));
}`
const DOME = /* glsl */ `${SKY}
varying vec3 vDir;
void main(){ gl_FragColor = vec4(skyColor(normalize(vDir)), 1.); }`
/** Without a graphics card: haze below, the middle colour of the sky above, a pale sun. */
const PLAIN_DOME = /* glsl */ `
uniform vec3 uRlNear, uRlFar, uRlSun, uRlSunC, uGain, uGround; varying vec3 vDir;
void main(){
  vec3 d = normalize(vDir), c = mix((uRlNear + uRlFar) * .5, uGain * vec3(.3, .37, .5), smoothstep(0., .5, d.y)); float s = max(dot(d, uRlSun), 0.); s *= s; s *= s; s *= s;
  gl_FragColor = vec4(mix(c + uRlSunC * s * s * .3, uGround, smoothstep(.01, .2, -d.y)), 1.);
}`
const EQUIRECT = /* glsl */ `${SKY}
varying vec2 vUv;
void main(){ float a = (vUv.x - .5) * 6.2831853, e = (vUv.y - .5) * 3.14159265; gl_FragColor = vec4(skyColor(vec3(sin(a) * cos(e), sin(e), cos(a) * cos(e))), 1.); }`

const AIR_VERT = /* glsl */ `
attribute vec3 seed; uniform vec3 uCam, uFall, uBox, uSunC, uShade; uniform float uTime, uSize, uLong, uLit; varying vec2 vP; varying vec4 vC;
${SHADOW_AIR}
${PROBE_READ}
void main(){
  vec3 vel = uFall * (.75 + .5 * seed.y), sway = uLong > .01 ? vec3(0.) : vec3(sin(uTime * .6 + seed.x * 40.), sin(uTime * .43 + seed.y * 50.) * .5, cos(uTime * .5 + seed.z * 40.)) * .35;
  vec3 p = mod(seed * uBox + vel * uTime + sway - uCam, uBox) - uBox * .5 + uCam;
  vec4 mv = viewMatrix * vec4(p, 1.);
  vP = position.xy;
  float d = length(mv.xyz), size = uSize * (.5 + seed.z);
  // Never thinner than a pixel, only fainter: thin moving lines would flicker.
  float w = max(size, d * .0008), thin = pow(size / w, uLong > .1 ? .7 : 1.);
  if (uLong > 0.) { vec3 dir = normalize((viewMatrix * vec4(vel, 0.)).xyz), side = normalize(cross(dir, mv.xyz)); mv.xyz += side * position.x * w + dir * position.y * uLong * (.6 + .5 * seed.x); }
  else mv.xyz += vec3(position.xy, 0.) * w;
  vec3 toSun = normalize(uRlSunDir()), eye = normalize(p - uCam);
  float phase = .25 + .75 * pow(max(dot(eye, toSun), 0.), 3.) * 3.;
  vC = vec4(uShade + uSunC * phase * mix(1., sunAt(p), uLit), (1. - smoothstep(uBox.x * .3, uBox.x * .5, d)) * smoothstep(.25, .9, d) * thin);
  // Rain and snow stay outside: a roof keeps the light of the sky away as well.
  if (uLit < .5 && uRlMin.w > 0.) { mat4 h; float k = rlProbe(p, vec3(0.), h); vC.a *= mix(1., smoothstep(.12, .35, dot(h[0].rgb, vec3(.3, .6, .1)) / uRlFill.x), k); }
  gl_Position = projectionMatrix * mv;
}`
const AIR_FRAG = /* glsl */ `
uniform vec3 uColor; uniform float uAlpha; varying vec2 vP; varying vec4 vC;
void main(){ float a = (1. - smoothstep(.2, 1., length(vP))) * vC.a * uAlpha; if (a < .003) discard; gl_FragColor = vec4(uColor * vC.rgb, a); }`

let nothing: THREE.Texture | undefined
const noPicture = () => (nothing ??= new THREE.Texture())
interface AirKind { n: number; box: [number, number, number]; fall: [number, number, number]; size: number; long: number; color: string; gain: number; alpha: number; add?: boolean; self?: boolean; /** Falls outside only. */ out?: boolean }
const AIR: Record<'dust' | Exclude<Weather, 'clear' | 'fog'>, AirKind> = {
  dust: { n: 420, box: [11, 6, 11], fall: [0.05, -0.015, 0.03], size: 0.0016, long: 0, color: '#fff2dc', gain: 0.8, alpha: 0.5, add: true },
  rain: { n: 8500, box: [24, 14, 24], fall: [1.6, -17, 0.7], size: 0.0011, long: 0.21, color: '#e4e9ee', gain: 1.25, alpha: 0.55, out: true },
  snow: { n: 9000, box: [20, 10, 20], fall: [0.8, -1.35, 0.35], size: 0.0075, long: 0.009, color: '#f4f6f8', gain: 1.5, alpha: 0.9, out: true },
  embers: { n: 130, box: [26, 12, 26], fall: [0.6, 0.7, 0.25], size: 0.006, long: 0, color: '#ff7a30', gain: 6, alpha: 0.95, add: true, self: true },
}

export interface SkyOptions {
  mood?: Mood; time?: TimeOfDay; weather?: Weather
  /** Tints for a sky of another colour. Leave them out for the photographed one. */ sky?: ColorLike; horizon?: ColorLike; ground?: ColorLike
  /** 1 is the haze of the mood. Values under 0.1 mean the density of the plain engine: 0.005 clear, 0.02 dense. */ fog?: number
  /** Radians. */ sunHeight?: number; sunTurn?: number
  /** Haze per metre at the ground, and the height in metres where it thins out. Replaces fog and the mood's own. */ air?: { density: number; high: number }
  /** Strength of the sun, 1 is the mood's own. */ sunPower?: number
  clouds?: number
  /** Floodlights instead of the sun: the light from above has this colour, and no sun stands in the sky. */ lamps?: ColorLike
}

/** Same outside as Sky in engine/sky.ts. */
export class RealSky {
  readonly sun: THREE.DirectionalLight
  readonly shadow: CascadeShadow
  /** Kept so that games which change it do not break. Bounce light replaces it. */
  readonly hemi = new THREE.HemisphereLight('#ffffff', '#888888', 0)
  readonly fog = new THREE.FogExp2('#ffffff', 0.005)
  readonly sunDirection = new THREE.Vector3(0, 1, 0)
  time: TimeOfDay = 'day'
  weather: Weather = 'clear'
  mood: Mood = 'noon'
  /** Light of sun and sky as set by the mood, for everything that has to match. */
  readonly sunLight = new THREE.Color()
  readonly ground = new THREE.Color()
  /** Small panorama of the sky without its sun, for bounce light. */
  readonly small = new THREE.WebGLRenderTarget(64, 32, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping })
  /** Shared by every material: see light.ts. */
  readonly haze = { uRlNear: { value: new THREE.Color() }, uRlFar: { value: new THREE.Color() }, uRlSun: { value: this.sunDirection }, uRlSunC: { value: new THREE.Color() }, uRlAir: { value: new THREE.Vector4(0.003, 0, 60, 0.96) } }
  /** Runs after the light changed, so bounce light can follow. */
  onLight: (() => void) | null = null
  private u: Record<string, THREE.IUniform>
  private dome: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  private flat: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  private env: THREE.WebGLRenderTarget | null = null
  private airs: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>[] = []
  /** Air of the light before: a program that is thrown away while the graphics card still builds it is an error, so it stays for 600 more pictures. */
  private past: { m: THREE.ShaderMaterial; left: number }[] = []
  private airU = { uRlSun: { value: this.sunDirection }, uSunC: { value: new THREE.Color() }, uShade: { value: new THREE.Color() }, tSun: { value: null as THREE.Texture | null }, uSunM: { value: Array.from({ length: CASCADES }, () => new THREE.Matrix4()) }, uSunK: { value: Array.from({ length: CASCADES }, () => new THREE.Vector4()) }, uCam: { value: new THREE.Vector3() }, uTime: shared.time }
  private picture: THREE.Texture | null = null
  /** Everything the game has asked for so far, and the light that made. */
  private last: SkyOptions = {}
  private own: { mood: Mood; weather: Weather } = { mood: 'noon', weather: 'clear' }
  /** Light and weather a rule has put over everything else, until the run is over. */
  private over: Wish = {}
  /** Until when the old light stays while the picture of a new sky is on its way. */
  private wait = 0
  /** Called right after the light has changed, by set() and by a rule of the creator. The game switches its lamps here. */
  onChange: (() => void) | null = null
  /** The same for the look itself: wet ground, snow. */
  onWeather: ((w: Weather) => void) | null = null

  /** `picked` is what the creator chose. It stands above whatever the game sets. */
  constructor(private scene: THREE.Scene, private r: Renderer, private theme: Theme, start: SkyOptions = {}, private picked: Wish = {}) {
    const { light, shadow } = realSun()
    this.sun = light; this.shadow = shadow
    this.u = {
      ...this.haze, uMap: { value: null }, uTurn: { value: new THREE.Vector4(0, 0, 0.09, 0.05) }, uGain: { value: new THREE.Color() }, uGround: { value: this.ground }, uDisc: { value: new THREE.Color() },
      uLod: { value: 0 }, uTime: shared.time, uBoost: { value: 1 }, uHazy: { value: 16 }, uHas: { value: 0 },
    }
    const state = { side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false, toneMapped: false } as const
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), new THREE.ShaderMaterial({ ...state, uniforms: this.u, fragmentShader: cut(DOME, PLAIN_DOME), vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position * 100., 1.); }' }))
    this.dome.frustumCulled = false; this.dome.renderOrder = -1000; this.dome.userData.noBounce = true
    const tri = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
    this.flat = new THREE.Mesh(tri, new THREE.ShaderMaterial({ ...state, side: THREE.DoubleSide, uniforms: { ...this.u, uLod: { value: 4 }, uDisc: { value: new THREE.Color(0) } }, fragmentShader: EQUIRECT, vertexShader: 'varying vec2 vUv; void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }' }))
    this.flat.frustumCulled = false
    scene.add(this.dome, this.sun)
    // Bounce light is worked out by the graphics card. Without one, sky and ground light everything from above and below.
    if (plain.on) scene.add(this.hemi)
    scene.fog = this.fog
    const size = (q: number) => { shadow.mapSize.setScalar(q === 2 ? 1536 : 1024); shadow.quality = q; shadow.slow = q < 2 }
    r.onQuality = (q) => { size(q); shadow.map?.dispose(); shadow.map = null }
    size(r.quality)
    this.set({ time: theme.time, weather: theme.weather, ...start })
  }

  /** True when the creator picked a time of day. A game that lets the time pass keeps still then. */
  get fixed() { return !!this.picked.time }

  /** For rules. The game's own light comes back with null, also when the game has changed it meanwhile. */
  look(over: Wish | null) {
    if (!over && !this.over.time && !this.over.weather) return
    this.over = over ? { ...this.over, ...over } : {}; this.show()
  }

  /** Changes mood, weather, haze or the place of the sun. Everything is optional, the rest stays as it was. */
  set(o: SkyOptions) {
    this.last = { ...this.last, ...o }
    const { mood, weather } = this.own, now = o.weather ?? weather
    this.own = { mood: o.mood ?? (o.time || o.weather ? moodFor(o.time ?? TIME_OF[mood], now) : mood), weather: now }
    return this.show()
  }

  private shown = ''
  private show() {
    const { own } = this, want = { ...this.picked, ...this.over }, time = want.time ?? TIME_OF[own.mood], weather = want.weather ?? own.weather, same = time === TIME_OF[own.mood]
    const mood = same && (weather === own.weather || time !== 'day') ? own.mood : moodFor(time, weather), path = `/game-assets/real/light-scan/sky-${mood}.webp`, t = plain.on ? noPicture() : loadTexture(path), now = performance.now()
    // In a run, the sky changes when its picture is there and not before.
    if (!t.image && this.u.uHas!.value) { if (!this.wait) this.wait = now + 3000; if (now < this.wait) return this }
    this.wait = 0; this.mood = mood; this.time = time; this.weather = weather; evening.value = EVENING[this.mood] ?? 0; evening.day = Math.min(1, Math.max(0.08, MOODS[this.mood].sky * 2))
    // What the game asked for was meant for its own light.
    const k = { ...this.last }
    const lit = k.lamps !== undefined // Floodlights shine the same whatever the sky does.
    if (!same) { if (!lit) { delete k.sunHeight; delete k.sunPower } delete k.sky; delete k.horizon }
    if (weather !== own.weather && !lit) { delete k.fog; delete k.sunPower }
    // The light that is there already needs no work. Every mission asks for its mood, also the one the menu showed.
    const state = JSON.stringify([mood, weather, time, k, this.theme.ground, !!t.image]); if (state === this.shown) return this
    this.shown = state
    const m = MOODS[this.mood], wet = this.weather === 'rain' || this.weather === 'snow' || this.weather === 'fog'
    const el = k.sunHeight ?? m.up, az = k.sunTurn ?? m.around
    this.sunDirection.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).normalize()
    this.sun.position.copy(this.sunDirection); this.sun.updateMatrixWorld()
    this.sun.color.copy(toColor(k.lamps ?? m.sun)); const power = (lit ? MOODS[own.mood].power : m.power) * (k.sunPower ?? 1) * (wet && m.disc && !lit ? 0.35 : 1)
    this.sun.intensity = power * Math.PI
    this.sunLight.copy(this.sun.color).multiplyScalar(power)
    this.shadow.softness = wet ? Math.max(m.soft, 0.04) : m.soft
    const lum = m.mean[0] * 0.3 + m.mean[1] * 0.6 + m.mean[2] * 0.1, gain = this.u.uGain!.value as THREE.Color
    gain.setRGB(...m.tint).multiplyScalar(m.sky / lum)
    // A colour from the game only leans the photograph, it never paints over it.
    const lean = (c: THREE.Color, to?: ColorLike) => { if (to === undefined) return; const t = toColor(to), l = Math.max(0.02, t.r * 0.3 + t.g * 0.6 + t.b * 0.1), q = new THREE.Color(t.r / l, t.g / l, t.b / l); c.multiply(q.lerp(new THREE.Color(1, 1, 1), 0.62)) }
    lean(gain, k.sky)
    const near = this.haze.uRlNear.value.setRGB(...m.near).multiply(gain), far = this.haze.uRlFar.value.setRGB(...m.far).multiply(gain)
    lean(near, k.horizon); lean(far, k.horizon)
    this.haze.uRlSunC.value.copy(this.sunLight).multiplyScalar(lit ? 0 : m.glow)
    ;(this.u.uDisc!.value as THREE.Color).copy(this.sunLight).multiplyScalar(wet || lit ? 0 : m.disc)
    this.u.uBoost!.value = m.boost
    ;(this.u.uTurn!.value as THREE.Vector4).x = m.at - az / (Math.PI * 2)
    const f = k.fog === undefined ? 1 : k.fog > 0.1 ? k.fog : k.fog / 0.005, dense = (k.air?.density ?? m.haze * f) + WET[this.weather] * (lit ? 0.4 : 1), high = k.air?.high ?? m.high
    this.fog.density = dense; this.fog.color.copy(near).lerp(far, 0.5)
    this.haze.uRlAir.value.set(1, 0, high, 0.97)
    this.u.uHazy!.value = k.air ? THREE.MathUtils.clamp(0.8 / (dense * high), 1.6, 24) : THREE.MathUtils.clamp(0.07 / dense, 1.6, 24)
    const g = toColor(k.ground ?? this.theme.ground), grey = g.r * 0.3 + g.g * 0.6 + g.b * 0.1, albedo = new THREE.Color(grey, grey, grey).lerp(g, 0.45)
    albedo.multiplyScalar(Math.min(1, 0.24 / Math.max(grey, 0.02)))
    this.ground.copy(this.sunLight).multiplyScalar(this.sunDirection.y).add(new THREE.Color().setRGB(...m.mean).multiply(gain)).multiply(albedo)
    if (plain.on) { this.hemi.color.setRGB(...m.mean).multiply(gain); this.hemi.groundColor.copy(this.ground); this.hemi.intensity = Math.PI / 1.5 }
    // The painted rim light of the clay look has no place in a photograph.
    shared.rim.value.setRGB(0, 0, 0)
    this.airU.uSunC.value.copy(this.sunLight); this.airU.uShade.value.copy(near).lerp(far, 0.5)
    if (t !== this.picture) { this.picture = t; t.wrapT = THREE.ClampToEdgeWrapping; this.u.uHas!.value = 0; this.u.uMap!.value = null }
    this.makeAir()
    this.bake()
    this.onWeather?.(this.weather); this.onChange?.()
    return this
  }

  /** Kept, or its shaders would be built again for every change of the light, in the middle of a run. */
  private blur: THREE.PMREMGenerator | null = null
  /** Rebuilds reflections and the light of the sky. Called by set and after a lost graphics context. */
  bake() {
    if (plain.on) { this.onLight?.(); return }
    const r = this.r.three, pm = (this.blur ??= new THREE.PMREMGenerator(r)), s = new THREE.Scene(), disc = this.u.uDisc!.value as THREE.Color, keep = disc.clone(), old = this.env
    if (this.picture?.image) { this.u.uMap!.value = this.picture; this.u.uHas!.value = 1 }
    const target = r.getRenderTarget(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
    disc.setRGB(0, 0, 0); this.u.uLod!.value = 2
    const d = new THREE.Mesh(this.dome.geometry, this.dome.material); d.frustumCulled = false; s.add(d)
    this.env = pm.fromScene(s, 0.01, 0.1, 200)
    s.remove(d); s.add(this.flat); r.setRenderTarget(this.small); r.render(s, cam); r.setRenderTarget(target)
    this.u.uLod!.value = 0; disc.copy(keep)
    this.scene.environment = this.env.texture
    this.scene.environmentIntensity = 1
    old?.dispose()
    this.onLight?.()
  }

  private makeAir() {
    for (const a of this.airs) { this.scene.remove(a); a.geometry.dispose(); this.past.push({ m: a.material, left: 600 }) }
    this.airs.length = 0
    const add = (k: AirKind) => {
      const g = new THREE.InstancedBufferGeometry(), rng = new Rng(5), n = plain.on ? k.n >> 3 : k.n, seeds = new Float32Array(n * 3)
      for (let i = 0; i < seeds.length; i++) seeds[i] = rng.next()
      g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3])
      g.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 3)); g.instanceCount = n
      const self = k.self ? { uSunC: { value: new THREE.Color(0, 0, 0) }, uShade: { value: new THREE.Color(1, 1, 1) } } : {}
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
        vertexShader: AIR_VERT.replace('uRlSunDir()', 'uRlSun').replace('attribute vec3 seed;', 'attribute vec3 seed; uniform vec3 uRlSun;'), fragmentShader: AIR_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: k.add ? THREE.AdditiveBlending : THREE.NormalBlending,
        uniforms: { ...this.airU, ...self, uFall: { value: new THREE.Vector3(...k.fall) }, uBox: { value: new THREE.Vector3(...k.box) }, uSize: { value: k.size }, uLong: { value: k.long }, uLit: { value: k.out ? 0 : 1 }, uColor: { value: toColor(k.color).multiplyScalar(k.gain) }, uAlpha: { value: k.alpha } },
      }))
      m.frustumCulled = false; m.renderOrder = 20; m.userData.noBounce = true
      this.scene.add(m); this.airs.push(m); if (k === AIR.dust) m.userData.dust = k.alpha
    }
    if (this.weather === 'rain' || this.weather === 'snow' || this.weather === 'embers') add(AIR[this.weather])
    if (!plain.on && MOODS[this.mood].shafts > 0.45 && this.weather !== 'rain') add(AIR.dust)
  }

  frame(camera: THREE.Camera) {
    if (this.wait) this.show()
    if (this.past.length) this.past = this.past.filter((p) => --p.left > 0 || p.m.dispose())
    // The picture arrives after setup, so light the level again once it is there.
    if (!this.u.uHas!.value && this.picture?.image) this.bake()
    this.airU.uCam.value.setFromMatrixPosition(camera.matrixWorld)
    const map = this.shadow.map?.depthTexture ?? null
    this.airU.tSun.value = map; this.airU.uSunM.value = this.shadow.matrices; this.airU.uSunK.value = this.shadow._cascadeData
    for (const a of this.airs) a.visible = !!map && this.r.quality > 0 || a.material.uniforms.uLit!.value === 0
    // Dust belongs over land: a sea with clearAir takes it away.
    const clear = (this.r.post as { clear?: number }).clear ?? 0; for (const a of this.airs) if (a.userData.dust !== undefined) { a.material.uniforms.uAlpha!.value = a.userData.dust * (1 - clear); if (clear > 0.99) a.visible = false }
  }

  dispose() {
    this.scene.remove(this.dome, this.sun); this.dome.geometry.dispose(); this.dome.material.dispose(); this.flat.geometry.dispose(); this.flat.material.dispose()
    for (const a of this.airs) { this.scene.remove(a); a.geometry.dispose(); a.material.dispose() }
    for (const p of this.past) p.m.dispose()
    this.env?.dispose(); this.small.dispose(); this.sun.dispose()
  }
}
