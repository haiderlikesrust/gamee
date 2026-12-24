import * as THREE from 'three'
import { SunLight } from 'three/addons/lights/SunLight.js'
import { Rng, toColor, type ColorLike } from './math'
import { shared, surface } from './materials'
import { plain } from './plain'
import type { Renderer } from './render'
import { Sculpt } from './sculpt'

export type TimeOfDay = 'dawn' | 'day' | 'dusk' | 'night'
export type Weather = 'clear' | 'fog' | 'rain' | 'snow' | 'embers'
export interface SkyOptions { time?: TimeOfDay; weather?: Weather; sky?: ColorLike; horizon?: ColorLike; ground?: ColorLike; /** Bigger is thicker. 0.005 is clear, 0.02 is dense. */ fog?: number; sunHeight?: number; sunTurn?: number; /** Strength of the sun, about 4 on a clear day. */ sunPower?: number; clouds?: number; /** false: the game draws its own rain, snow and embers and reads `weather` for them. */ drops?: boolean }
export interface Theme { primary: string; secondary: string; accent: string; sky: string; ground: string; fog: string; time: TimeOfDay; weather: Weather }

const TIMES: Record<TimeOfDay, { up: number; around: number; sun: string; power: number; hemi: number; env: number; sky: number; glow: number; stars: number; cloud: string; cloudGlow: number }> = {
  dawn: { up: 0.3, around: -0.9, sun: '#ffcf9e', power: 3.6, hemi: 1.1, env: 0.5, sky: 1.05, glow: 1.1, stars: 0.15, cloud: '#ffe3d3', cloudGlow: 0.25 },
  day: { up: 0.78, around: 0.75, sun: '#fff0d6', power: 4.2, hemi: 1.25, env: 0.55, sky: 1.25, glow: 0.5, stars: 0, cloud: '#ffffff', cloudGlow: 0.3 },
  dusk: { up: 0.24, around: 2.3, sun: '#ffa566', power: 3.8, hemi: 1.6, env: 0.75, sky: 1, glow: 1.5, stars: 0.35, cloud: '#ffc9b0', cloudGlow: 0.22 },
  night: { up: 0.72, around: -0.6, sun: '#a9c1ff', power: 2.6, hemi: 1.5, env: 0.65, sky: 0.55, glow: 0.35, stars: 1, cloud: '#8a8f9d', cloudGlow: 0.03 },
}
const light = (c: THREE.Color) => c.r * 0.3 + c.g * 0.6 + c.b * 0.1
const lift = (c: THREE.Color, min: number) => { const l = light(c); if (l >= min) return; c.multiplyScalar(min / Math.max(l, 0.004)); const g = light(c); c.lerp(new THREE.Color(g, g, g), 0.3) }
const FOG: Record<Weather, number> = { clear: 0.0052, fog: 0.02, rain: 0.0105, snow: 0.011, embers: 0.0085 }

const DOME_FRAG = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform vec3 uTop, uHorizon, uBelow, uSun, uSunColor; uniform float uGlow, uStars, uDisc, uTime, uWisps;
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h21(i), h21(i + vec2(1., 0.)), f.x), mix(h21(i + vec2(0., 1.)), h21(i + vec2(1.)), f.x), f.y); }
void main(){
  vec3 d = normalize(vDir);
  float up = max(d.y, 0.);
  vec3 c = mix(uHorizon, uTop, 1. - pow(1. - smoothstep(0., .5, up), 2.3));
  c = mix(c, uBelow, smoothstep(0., -.25, d.y));
  float s = max(dot(d, uSun), 0.);
  c += uSunColor * (pow(s, 5.) * .16 + pow(s, 40.) * .3) * uGlow * smoothstep(-.15, .1, d.y);
  if (uDisc > .5) {
    c += uSunColor * smoothstep(.9992, .99955, s) * 9.;
    if (uWisps > 0. && d.y > .02) {
      vec2 q = d.xz / (d.y + .25) * 1.6 + uTime * .004;
      float f = n2(q * vec2(1., 2.2)) * .55 + n2(q * vec2(2.3, 4.6) + 3.7) * .3 + n2(q * 9.) * .15;
      c = mix(c, uHorizon * 1.25 + uSunColor * .1, smoothstep(.55, .95, f) * uWisps * smoothstep(.02, .25, d.y));
    }
    if (uStars > 0. && d.y > 0.) {
      vec3 a = abs(d); vec2 g = (a.y > a.x && a.y > a.z ? d.xz / a.y : a.x > a.z ? d.yz / a.x : d.xy / a.z) * 90.;
      vec2 id = floor(g); float r = h21(id);
      float k = smoothstep(.32, 0., length(fract(g) - .5 - (vec2(h21(id + 7.), h21(id + 3.)) - .5) * .5));
      c += vec3(.8, .88, 1.) * step(.965, r) * k * uStars * (1.3 + sin(uTime * 2. + r * 90.) * .5) * smoothstep(0., .3, d.y);
    }
  }
  gl_FragColor = vec4(c, 1.);
}`

const DROP_VERT = /* glsl */ `
attribute vec3 seed; uniform vec3 uCam, uFall, uBox; uniform float uTime, uSize, uLong; varying vec2 vP; varying float vA;
void main(){
  vec3 vel = uFall * (.8 + .4 * seed.y);
  vec3 sway = uLong > .5 ? vec3(0.) : vec3(sin(uTime * 1.3 + seed.x * 40.), 0., cos(uTime * 1.1 + seed.z * 40.)) * .5;
  vec3 p = mod(seed * uBox + vel * uTime + sway - uCam, uBox) - uBox * .5 + uCam;
  vec4 mv = viewMatrix * vec4(p, 1.);
  vP = position.xy;
  float size = uSize * (.6 + .8 * seed.z);
  if (uLong > .5) { vec3 dir = normalize((viewMatrix * vec4(vel, 0.)).xyz); vec3 side = normalize(cross(dir, mv.xyz)); mv.xyz += side * position.x * size + dir * position.y * size * 34.; }
  else mv.xyz += vec3(position.xy, 0.) * size;
  float dist = length(p - uCam);
  vA = smoothstep(uBox.x * .5, uBox.x * .32, dist) * smoothstep(.6, 2., dist);
  gl_Position = projectionMatrix * mv;
}`
const DROP_FRAG = /* glsl */ `
uniform vec3 uColor; uniform float uAlpha; varying vec2 vP; varying float vA;
void main(){ float a = smoothstep(1., .15, length(vP)) * vA * uAlpha; if (a < .004) discard; gl_FragColor = vec4(uColor, a); }`

/** A look that brings its own sky says so before the game starts. Then this one is never drawn: it would hold up the start for half a second. */
export const softSky = { off: false }

export class Sky {
  /** The sun (or moon). */
  readonly sun: THREE.DirectionalLight | THREE.Light
  readonly hemi: THREE.HemisphereLight
  readonly fog: THREE.FogExp2
  /** Direction toward the sun. */
  readonly sunDirection = new THREE.Vector3()
  time: TimeOfDay = 'day'
  weather: Weather = 'clear'
  private dome: THREE.Mesh
  private u: Record<string, THREE.IUniform>
  private drops: THREE.Mesh | null = null
  private clouds: THREE.InstancedMesh | null = null
  private env: THREE.WebGLRenderTarget | null = null

  /** picked: the light the creator chose for this game. It stays, whatever the game asks for. */
  constructor(private scene: THREE.Scene, private r: Renderer, private theme: Theme, private picked: { time?: TimeOfDay; weather?: Weather } = {}) {
    const sun = new SunLight('#ffffff', 3) as unknown as THREE.DirectionalLight
    sun.castShadow = true
    const sh = sun.shadow
    sh.mapSize.set(2048, 2048); sh.camera.far = 85; sh.bias = -0.0004; sh.normalBias = 0.035; sh.radius = 2.4
    this.sun = sun
    this.hemi = new THREE.HemisphereLight('#ffffff', '#888888', 1)
    this.fog = new THREE.FogExp2('#ffffff', 0.005)
    this.u = {
      uTop: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uBelow: { value: new THREE.Color() }, uSun: { value: this.sunDirection }, uSunColor: { value: new THREE.Color() },
      uGlow: { value: 1 }, uStars: { value: 0 }, uDisc: { value: 1 }, uTime: shared.time, uWisps: { value: 0.5 },
    }
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), new THREE.ShaderMaterial({
      uniforms: this.u, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position * 100., 1.); gl_Position = p; }',
      fragmentShader: DOME_FRAG,
    }))
    this.dome.frustumCulled = false
    this.dome.renderOrder = -1000
    scene.add(this.dome, this.sun, this.hemi)
    scene.fog = this.fog
    r.onQuality = (q) => {
      sh.mapSize.setScalar(q === 2 ? 2048 : 1024)
      sh.map?.dispose()
      sh.map = null as never
    }
    if (r.quality < 2) sh.mapSize.setScalar(1024)
    this.set({ time: theme.time, weather: theme.weather })
  }

  /** Light and weather a rule has put over everything else, until the run is over. */
  private over: { time?: TimeOfDay; weather?: Weather } = {}
  /** What the game itself asked for last. */
  private asked: SkyOptions = {}
  private own: { time: TimeOfDay; weather: Weather } = { time: 'day', weather: 'clear' }

  /**
   * Called right after the light has changed, by set() and by a rule of the creator. A game with light of its own,
   * a room or a cave, puts it on top here and reads `time` and `weather` to know what is asked for.
   */
  onChange: (() => void) | null = null

  /** True when the creator picked a time of day. A game that lets the time pass keeps still then. */
  get fixed() { return !!this.picked.time }
  /** Set by a sky that has its own clock, like blockSky(). It hears which time of day a rule asks for. */
  onTime: ((time: TimeOfDay) => void) | null = null

  /** For rules. The game's own light comes back with null, also when the game has changed it meanwhile. */
  look(over: { time?: TimeOfDay; weather?: Weather } | null) {
    if (!over && !this.over.time && !this.over.weather) return
    this.over = over ? { ...this.over, ...over } : {}; this.show()
    if (over?.time) this.onTime?.(over.time)
  }

  /** Changes time of day, weather, colours or fog. Everything is optional. */
  set(o: SkyOptions) {
    this.own = { time: o.time ?? this.own.time, weather: o.weather ?? this.own.weather }; this.asked = o
    return this.show()
  }
  private show() {
    const { own, picked } = this, over = { ...picked, ...this.over }, o = { ...this.asked }
    this.time = over.time ?? own.time; this.weather = over.weather ?? own.weather
    // What the game asked for was meant for its own light.
    if (this.time !== own.time) { delete o.sunHeight; delete o.sunPower; delete o.sky; delete o.horizon; delete o.ground }
    if (this.weather !== own.weather) { delete o.fog; delete o.sunPower; if (o.clouds) delete o.clouds } // 0 means this game never has any.
    const t = TIMES[this.time], wet = this.weather === 'rain' || this.weather === 'fog' || this.weather === 'snow'
    const el = o.sunHeight ?? t.up, az = o.sunTurn ?? t.around
    this.sunDirection.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).normalize()
    this.sun.position.copy(this.sunDirection)
    this.sun.color.set(t.sun)
    this.sun.intensity = o.sunPower ?? t.power * (wet ? 0.45 : 1)
    const top = toColor(o.sky ?? this.theme.sky), hor = toColor(o.horizon ?? this.theme.fog), ground = toColor(o.ground ?? this.theme.ground)
    if (wet) top.lerp(hor, 0.55)
    // Bright daytime palettes still have to read as night.
    if (this.time === 'night') for (const c of [top, hor]) { const l = c.r * 0.3 + c.g * 0.6 + c.b * 0.1; if (l > 0.12) c.lerp(new THREE.Color(0.16, 0.24, 0.5).multiplyScalar(0.5 + l), Math.min(0.8, l * 1.1)) }
    // Very dark palettes would hide enemies, so the backdrop and the light never drop below a floor.
    lift(top, 0.045); lift(hor, this.time === 'night' ? 0.13 : 0.09)
    const dark = 1 - THREE.MathUtils.smoothstep(light(ground), 0, 0.16)
    this.sun.intensity *= 1 + dark * 0.7
    this.u.uTop!.value.copy(top).multiplyScalar(t.sky)
    this.u.uHorizon!.value.copy(hor).multiplyScalar(t.sky * 1.05)
    this.u.uBelow!.value.copy(hor).lerp(ground, 0.45).multiplyScalar(t.sky * 0.8)
    this.u.uSunColor!.value.set(t.sun).multiplyScalar(wet ? 0.25 : 1)
    this.u.uGlow!.value = t.glow
    this.u.uStars!.value = wet ? 0 : t.stars
    this.u.uWisps!.value = wet ? 0.8 : 0.45
    this.hemi.color.copy(top).lerp(new THREE.Color('#ffffff'), 0.45)
    this.hemi.groundColor.copy(ground).lerp(hor, 0.35)
    this.hemi.intensity = t.hemi * (wet ? 1.25 : 1) * (1 + dark * 1.5)
    this.fog.color.copy(this.u.uHorizon!.value)
    this.fog.density = o.fog ?? FOG[this.weather]
    shared.rim.value.copy(top).lerp(hor, 0.5).multiplyScalar(0.34 * t.sky)
    this.r.post.lift.copy(top)
    if (softSky.off) return this
    this.precipitation()
    this.makeClouds(o.clouds ?? (wet ? 0 : 16), t.cloud, t.cloudGlow)
    this.bake()
    this.onChange?.()
    return this
  }

  /** Rebuilds reflections. Called by set and after a lost graphics context. */
  bake() {
    const pm = new THREE.PMREMGenerator(this.r.three), s = new THREE.Scene()
    this.u.uDisc!.value = 0
    const d = new THREE.Mesh(this.dome.geometry, this.dome.material)
    d.frustumCulled = false
    s.add(d)
    const old = this.env
    this.env = pm.fromScene(s, 0.03, 0.1, 200)
    this.u.uDisc!.value = 1
    this.scene.environment = this.env.texture
    this.scene.environmentIntensity = TIMES[this.time].env
    old?.dispose()
    pm.dispose()
  }

  private makeClouds(count: number, color: string, glow: number) {
    if (this.clouds) { this.scene.remove(this.clouds); this.clouds.geometry.dispose(); this.clouds.dispose(); this.clouds = null }
    if (count <= 0) return
    const s = new Sculpt(), rng = new Rng(11)
    for (let i = 0; i < 6; i++) {
      const x = (i - 2.5) * 0.62, big = 1.15 - Math.abs(i - 2.4) * 0.26
      s.puff([big * 1.25, big, big * 1.1], { at: [x, big * 0.34, rng.range(-0.2, 0.2)], seed: i + 3, lumps: 9, detail: 3, color, glow, shade: 0.22, rough: 1 })
    }
    const g = s.build(), m = surface('plain').clone()
    // Cloning drops the compile hook, so carry it over and keep clouds out of the fog.
    m.onBeforeCompile = surface('plain').onBeforeCompile
    m.customProgramCacheKey = () => 'clay'
    m.fog = false
    const inst = new THREE.InstancedMesh(g, m, count), o = new THREE.Object3D()
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rng.range(-0.15, 0.15), d = rng.range(230, 330), k = rng.range(20, 44)
      o.position.set(Math.sin(a) * d, rng.range(34, 105), Math.cos(a) * d)
      o.rotation.y = a + rng.range(-0.3, 0.3)
      o.scale.set(k, k * rng.range(0.5, 0.75), k * 0.7)
      o.updateMatrix()
      inst.setMatrixAt(i, o.matrix)
    }
    inst.frustumCulled = false
    this.clouds = inst
    this.scene.add(inst)
  }

  private precipitation() {
    if (this.drops) { this.scene.remove(this.drops); this.drops.geometry.dispose(); (this.drops.material as THREE.Material).dispose(); this.drops = null }
    const kinds: Partial<Record<Weather, { n: number; box: [number, number, number]; fall: [number, number, number]; size: number; long: number; color: string; gain: number; alpha: number; add: boolean }>> = {
      rain: { n: 1100, box: [34, 22, 34], fall: [2, -26, 1], size: 0.011, long: 1, color: '#dbe8f7', gain: 1, alpha: 0.42, add: false },
      snow: { n: 1300, box: [38, 22, 38], fall: [0.9, -1.7, 0.4], size: 0.045, long: 0, color: '#ffffff', gain: 1.25, alpha: 0.95, add: false },
      embers: { n: 260, box: [40, 16, 40], fall: [0.7, 1.1, 0.3], size: 0.035, long: 0, color: '#ff8b3d', gain: 5, alpha: 0.9, add: true },
      fog: { n: 60, box: [70, 9, 70], fall: [0.5, 0.02, 0.3], size: 7, long: 0, color: `#${toColor(this.theme.fog).getHexString()}`, gain: 1, alpha: 0.05, add: false },
    }
    const k = kinds[this.weather]
    if (!k || this.asked.drops === false) return
    const g = new THREE.InstancedBufferGeometry(), rng = new Rng(5), n = plain.on ? k.n >> 3 : k.n, seeds = new Float32Array(n * 3)
    for (let i = 0; i < seeds.length; i++) seeds[i] = rng.next()
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
    g.setIndex([0, 1, 2, 0, 2, 3])
    g.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 3))
    g.instanceCount = n
    this.drops = new THREE.Mesh(g, new THREE.ShaderMaterial({
      vertexShader: DROP_VERT, fragmentShader: DROP_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: k.add ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uCam: { value: new THREE.Vector3() }, uFall: { value: new THREE.Vector3(...k.fall) }, uBox: { value: new THREE.Vector3(...k.box) }, uTime: shared.time, uSize: { value: k.size }, uLong: { value: k.long }, uColor: { value: toColor(k.color).multiplyScalar(k.gain) }, uAlpha: { value: k.alpha } },
    }))
    this.drops.frustumCulled = false
    this.scene.add(this.drops)
  }

  frame(camera: THREE.Camera) {
    if (this.drops) (this.drops.material as THREE.ShaderMaterial).uniforms.uCam!.value.setFromMatrixPosition(camera.matrixWorld)
    if (this.clouds) this.clouds.rotation.y = shared.time.value * 0.0012
  }
}
