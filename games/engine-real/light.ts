import * as THREE from 'three'
import { clamp, type ColorLike } from '../engine/math'
import type { Renderer } from '../engine/render'
import type { Sky, Theme, TimeOfDay, Weather } from '../engine/sky'
import type { Ctx } from '../engine/types'
import { RealRenderer, type RealPost } from './lens'
import { PROBE_READ, type BounceOptions } from './probes'
import { CASCADES, extras, SHADOW_FUNCTIONS, SHADOW_SUN } from './shadows'
import { surfaceQuality, surfaceWeather } from './surface'
import { cut, plain, useShortBodies } from '../engine/plain'
import { HAZE, MOODS, RealSky, type Mood, type SkyOptions } from './sky'

// The lighting model of the realistic look and the one call that turns it on.
// It changes the shared shader parts of three.js before the first material is
// built, so everything in the level gets the same light: the plain engine's
// props, photographed surfaces, soldiers, foliage. No material has to know.

export { MOODS, RealSky, type Mood } from './sky'
export { RealRenderer, type RealPost } from './lens'
export type { BounceOptions } from './probes'

// ---- Uniforms for every material -------------------------------------------

/** Values every material shares. Filled while the realistic look is on. */
const common: Record<string, THREE.IUniform> = {}
let on = false
type Hook = THREE.Material['onBeforeCompile']
const hooks = new WeakMap<THREE.Material, { own: Hook; full: Hook }>()

/** three.js asks each material for its compile hook. This adds the shared values to whatever hook a material has. */
function hookMaterials() {
  const plain: Hook = () => {}
  const wrap = (own: Hook): { own: Hook; full: Hook } => {
    const full: Hook = function (this: THREE.Material, s, r) { own.call(this, s, r); if (on && !(this as THREE.RawShaderMaterial).isRawShaderMaterial) for (const k in common) s.uniforms[k] = common[k]!; if (on && extras.head && extras.in(this)) { Object.assign(s.uniforms, extras.uniforms); s.fragmentShader = extras.head + s.fragmentShader } }
    // The default cache key is the source of the hook, so it has to stay the source of the original.
    full.toString = () => own.toString()
    return { own, full }
  }
  const base = wrap(plain)
  Object.defineProperty(THREE.Material.prototype, 'onBeforeCompile', {
    configurable: true,
    get(this: THREE.Material) { return (hooks.get(this) ?? base).full },
    set(this: THREE.Material, own: Hook) { hooks.set(this, wrap(own)) },
  })
  // The same for the key, so that a change of the extras builds the shaders again. The one of the prototype stays the same function: others ask for that.
  const key = THREE.Material.prototype.customProgramCacheKey, keys = new WeakMap<() => string, () => string>(), mine = new WeakMap<THREE.Material, () => string>()
  const keyed = (own: () => string) => { let k = keys.get(own); if (!k) { k = function (this: THREE.Material) { return extras.key && extras.in(this) ? `${own.call(this)} ${extras.key}` : own.call(this) }; keys.set(own, k); keys.set(k, k) } return k }
  Object.defineProperty(THREE.Material.prototype, 'customProgramCacheKey', {
    configurable: true,
    get(this: THREE.Material) { return keyed(mine.get(this) ?? key) },
    set(this: THREE.Material, own: () => string) { mine.set(this, own) },
  })
  // three.js draws the far side of things into shadow maps, which lets light in under round things and along walls.
  const sides = new WeakMap<THREE.Material, THREE.Side>()
  Object.defineProperty(THREE.Material.prototype, 'shadowSide', {
    configurable: true,
    get(this: THREE.Material) { return sides.get(this) ?? (on && this.side === THREE.FrontSide ? THREE.FrontSide : null) },
    set(this: THREE.Material, side: THREE.Side | null) { if (side === null) sides.delete(this); else sides.set(this, side) },
  })
}

/**
 * Cut-out leaves and fur tell the lens a fixed share of sunlight. Without it the lens takes how much of a dot they cover for that share,
 * so every edge gets a black outline and the inside no contact shade. Give a material, or an object to do all cut-out materials on it.
 */
export function share(m: THREE.Material | THREE.Object3D, value = 0.45) {
  if ((m as THREE.Object3D).isObject3D) {
    (m as THREE.Object3D).traverse((o) => { const x = (o as THREE.Mesh).material; for (const k of Array.isArray(x) ? x : x ? [x] : []) if (k.alphaToCoverage && k.blending === THREE.NormalBlending && !k.transparent) share(k, value) })
    return
  }
  const k = m as THREE.Material; if (!k.alphaToCoverage && k.blending !== THREE.CustomBlending) k.needsUpdate = true
  k.blending = THREE.CustomBlending; k.blendSrc = THREE.OneFactor; k.blendDst = THREE.ZeroFactor; k.blendSrcAlpha = THREE.ConstantAlphaFactor; k.blendDstAlpha = THREE.ZeroFactor; k.blendAlpha = value
}

// ---- Shader parts -----------------------------------------------------------

function swap(name: string, changes: [RegExp | string, string][]) {
  const chunks = THREE.ShaderChunk as unknown as Record<string, string>
  let s: string = chunks[name] ?? ''
  for (const [from, to] of changes) { const next: string = s.replace(from, () => to); if (next === s) throw new Error(`The realistic light does not fit this version of three.js (${name})`); s = next }
  chunks[name] = s
}

const FOG_PARS = /* glsl */ `
#ifdef USE_FOG
uniform vec3 fogColor; varying float vFogDepth; varying vec3 vRlRay;
#ifdef FOG_EXP2
uniform float fogDensity;
#else
uniform float fogNear, fogFar;
#endif
uniform vec4 uRlAir;
${HAZE}
${PROBE_READ}
/** Haze in a room is lit by the room. */
float rlMurk(vec3 ray){
  if (uRlMin.w <= 0.) return 1.;
  vec3 q = (cameraPosition + ray * min(.45, 8. / length(ray)) - uRlMin.xyz) / uRlSize;
  if (any(lessThan(q, vec3(0.))) || any(greaterThan(q, vec3(1.)))) return 1.;
  vec4 a = textureLod(uRlProbes, vec3(q.xz, clamp(q.y * uRlRes.y, .5, uRlRes.y - .5) / (4. * uRlRes.y)), 0.);
  return a.a < .0004 ? 1. : min(dot(a.rgb, vec3(.3, .6, .1)) / a.a / uRlFill.x * 2.2, 1.);
}
/** Share of the haze between the eye and the surface. Thick at the ground, gone above the roofs. */
float rlFog(vec3 ray){
  #ifdef FOG_EXP2
  float dense = fogDensity;
  #else
  float dense = 1.2 / max(fogFar, 1.);
  #endif
  float h = ray.y / uRlAir.z, k = abs(h) < .001 ? 1. - h * .5 : (1. - exp(-h)) / h;
  return uRlAir.w * (1. - exp(-dense * uRlAir.x * exp(-max(cameraPosition.y - uRlAir.y, 0.) / uRlAir.z) * k * length(ray)));
}
#endif
`

const ASIDE = /* glsl */ `
/** Beside a wall the grid also holds the light of the other side. The eye always stands on the right side, so the place to read moves toward it, in cells. */
vec3 rlAside(vec3 p, vec3 n, vec3 v){
  if (uRlMin.w <= 0.) return vec3(0.);
  vec3 q = (p + n * .5 * uRlSize / uRlRes - uRlMin.xyz) / uRlSize; float far = length((p - cameraPosition).xz) * uRlRes.x / uRlSize.x;
  float open = textureLod(uRlProbes, vec3(q.xz, clamp(q.y * uRlRes.y, .5, uRlRes.y - .5) / (4. * uRlRes.y)), 0.).a;
  return vec3(v.x, 0., v.z) / max(length(v.xz), .2) * (1. - open) * min(far, 1.1);
}`

let patched = false
function patchShaders() {
  if (patched) return
  patched = true
  swap('shadowmap_pars_fragment', [
    ['#define SUN_LIGHT_CASCADES 2', `#define SUN_LIGHT_CASCADES ${CASCADES}\nuniform vec2 uRlTaps;`],
    [/float getSunShadow\([\s\S]*?\n\t\t\}\n/, `${SHADOW_FUNCTIONS}\n${SHADOW_SUN}\n`],
  ])
  swap('envmap_physical_pars_fragment', [['#ifdef USE_ENVMAP', `#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )\n${PROBE_READ}${ASIDE}\n#endif\n#ifdef USE_ENVMAP`]])
  // A flame or a bulb has a size. As a point it would burn everything beside it to white.
  swap('lights_pars_begin', [['1.0 / max( pow( lightDistance, decayExponent ), 0.01 )', '1.0 / ( pow( lightDistance, decayExponent ) + 0.3 )']])
  // Remembers how much of the colour is direct light.
  swap('lights_fragment_begin', [
    ['#if ( NUM_SUN_LIGHTS > 0 ) && defined( RE_Direct )', '#define RL_LIT\nvec3 rlSun = vec3( 0. );\n#if ( NUM_SUN_LIGHTS > 0 ) && defined( RE_Direct )\n\tvec3 rlBefore = reflectedLight.directDiffuse + reflectedLight.directSpecular;'],
    [/(\t#pragma unroll_loop_end\s*#endif\s*)(?=#if \( NUM_DIR_LIGHTS > 0 \))/, '\t#pragma unroll_loop_end\n\trlSun = reflectedLight.directDiffuse + reflectedLight.directSpecular - rlBefore;\n\n#endif\n\n'],
    // three.js writes the sum over all lamps out one by one. With ten lamps that doubles the time a shader takes to build, and lamps out of reach are worked out as well.
    [/\t#pragma unroll_loop_start(\s*for \( int i = 0; i < NUM_POINT_LIGHTS)/, `	#if ! ( defined( USE_SHADOWMAP ) && NUM_POINT_LIGHT_SHADOWS > 0 )
	for ( int k = 0; k < NUM_POINT_LIGHTS; k ++ ) {
		pointLight = pointLights[ k ];
		getPointLightInfo( pointLight, geometryPosition, directLight );
		if ( directLight.visible ) { RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight ); }
	}
	#else
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_POINT_LIGHTS`],
    [/(#pragma unroll_loop_end\s*)(?=#endif\s*#if \( NUM_SPOT_LIGHTS > 0 \))/, '#pragma unroll_loop_end\n\t#endif\n\n'],
  ])
  swap('lights_fragment_maps', [
    ['irradiance += getIBLIrradiance( geometryNormal );', /* glsl */ `
      vec3 rlAt = ( ( vec4( geometryPosition, 1.0 ) - viewMatrix[ 3 ] ) * viewMatrix ).xyz, rlN = transformNormalByInverseViewMatrix( geometryNormal, viewMatrix );
      // The flat face says where to read. The relief would move that place at every pore.
      vec3 rlFace = transformNormalByInverseViewMatrix( nonPerturbedNormal, viewMatrix );
      vec3 rlV = transformDirectionByInverseViewMatrix( geometryViewDir, viewMatrix );
      mat4 rlH; float rlK = rlProbe( rlAt, rlFace * .5 + rlV * .35 + rlAside( rlAt, rlFace, rlV ), rlH );
      float rlF = rlFill( rlH ), rlGrey = .5 * smoothstep( 1.5, 14., rlF );
      // Deep in a building the eye gets used to the colour of the walls, not only to the dark.
      rlH = rlPale( rlH, rlGrey ) * rlF; rlH[ 0 ].rgb += uRlFill.x * uRlFill.z;
      irradiance += mix( getIBLIrradiance( geometryNormal ), rlLight( rlH, rlN ) * PI, rlK );`],
    ['radiance += iblRadiance;', /* glsl */ `
      #if defined( RE_IndirectDiffuse ) && defined( ENVMAP_TYPE_PMREM )
      {
        // The sky reflects only where it can be seen. Indoors, the same reflection takes the light of the room.
        vec3 rlR = reflect( - geometryViewDir, geometryNormal ), rlW = transformDirectionByInverseViewMatrix( rlR, viewMatrix ), rlHere = rlLight( rlH, rlW ), rlOpen = getIBLIrradiance( rlR ) / PI;
        float rlQ = dot( rlHere, vec3( .3, .6, .1 ) ) / max( dot( rlOpen, vec3( .3, .6, .1 ) ), 1e-4 );
        vec3 rlTint = rlHere / max( dot( rlHere, vec3( .3, .6, .1 ) ), 1e-4 ), rlSky = rlOpen / max( dot( rlOpen, vec3( .3, .6, .1 ) ), 1e-4 );
        iblRadiance *= mix( vec3( 1. ), clamp( rlTint / max( rlSky, .05 ), .4, 2.5 ) * min( rlQ, 1.6 ), rlK );
      }
      #endif
      radiance += iblRadiance;`],
  ])
  // A highlight on lacquer is a thousand times as bright as the lacquer. Past a point it only makes the bloom swim.
  const chunk = THREE.ShaderChunk as unknown as Record<string, string>
  chunk.lights_fragment_end += /* glsl */ `
#if defined( RL_GLINT ) && defined( RE_Direct )
{ vec3 s = reflectedLight.directSpecular; reflectedLight.directSpecular = s * min( 1., uRlGlint / max( max( s.r, max( s.g, s.b ) ), 1e-4 ) );
#ifdef USE_CLEARCOAT
  s = clearcoatSpecularDirect; clearcoatSpecularDirect = s * min( 1., uRlGlint / max( max( s.r, max( s.g, s.b ) ), 1e-4 ) );
#endif
}
#endif`
  swap('lights_pars_begin', [['uniform bool receiveShadow;', '#ifdef RL_GLINT\nuniform float uRlGlint;\n#endif\nuniform bool receiveShadow;']])
  swap('opaque_fragment', [['gl_FragColor = vec4( outgoingLight, diffuseColor.a );', /* glsl */ `gl_FragColor = vec4( outgoingLight, diffuseColor.a );
#if defined( RL_LIT ) && defined( OPAQUE )
gl_FragColor.a = clamp( dot( rlSun + totalEmissiveRadiance, vec3( .3, .6, .1 ) ) / max( dot( outgoingLight, vec3( .3, .6, .1 ) ), 1e-4 ), 0., 1. );
#endif`]])
  const chunks = THREE.ShaderChunk as unknown as Record<string, string>
  chunks.fog_pars_vertex = '#ifdef USE_FOG\nvarying float vFogDepth; varying vec3 vRlRay;\n#endif'
  chunks.fog_vertex = '#ifdef USE_FOG\nvFogDepth = - mvPosition.z; vRlRay = mvPosition.xyz * mat3( viewMatrix );\n#endif'
  chunks.fog_pars_fragment = FOG_PARS
  chunks.fog_fragment = cut(/* glsl */ `
#ifdef USE_FOG
{
  float fogFactor = rlFog( vRlRay ); vec3 rlAir = rlHaze( normalize( vRlRay ) ) * mix( rlMurk( vRlRay ), 1., smoothstep( 20., 90., length( vRlRay ) ) );
  #if defined( RL_LIT ) && defined( OPAQUE )
  gl_FragColor.a = 1. - ( 1. - gl_FragColor.a ) * ( 1. - fogFactor );
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, rlAir, fogFactor );
}
#endif`, '#ifdef USE_FOG\n{ float far = vFogDepth * fogDensity * uRlAir.x; gl_FragColor.rgb = mix( gl_FragColor.rgb, ( uRlNear + uRlFar ) * .5, uRlAir.w * far / ( 1. + far ) ); }\n#endif')
  if (plain.on) useShortBodies()
}

hookMaterials()

/** Prepares the shaders. Has to run before the first material is drawn: a RealRenderer does it by itself. */
export function useRealShaders(r: RealRenderer, sky: RealSky) {
  patchShaders()
  on = true
  const taps = { value: new THREE.Vector2() }, set = (q: number) => { taps.value.set(q === 2 ? 1 : 0, q === 2 ? 14 : q === 1 ? 8 : r.software ? 1 : 4); surfaceQuality(q as 0 | 1 | 2) }
  set(r.quality)
  const before = r.onQuality
  r.onQuality = (q) => { before?.(q); set(q) }
  Object.assign(common, r.probes.uniforms, sky.haze, { uRlTaps: taps })
  r.use(sky)
}

/** The sky for a RealRenderer. boot calls it instead of new Sky() when a game asks for the realistic look. */
export function realSky(scene: THREE.Scene, r: RealRenderer | Renderer, theme: Theme, start?: SkyOptions, picked?: { time?: TimeOfDay; weather?: Weather }): RealSky {
  const sky = new RealSky(scene, r as Renderer, theme, start, picked)
  useRealShaders(r as unknown as RealRenderer, sky)
  return sky
}

// ---- One call ---------------------------------------------------------------

export interface RealLightOptions {
  /** overcast, dusk, noon, night, storm, dawn. */ mood?: Mood
  weather?: Weather; time?: TimeOfDay
  /** Direction of the sun in radians, 0 is +Z. Shadows of a street look best at an angle to it. */ sunTurn?: number
  /** Height of the sun in radians. */ sunHeight?: number
  /** Strength of the sun, 1 is the mood's own. */ sunPower?: number
  /** Floodlights instead of the sun: the light from above has this colour, and no sun stands in the sky. For a stadium in the evening, with sunHeight around 1.2. */ lamps?: ColorLike
  /** 1 is the haze of the mood, 0 none, 4 thick. */ haze?: number
  /** Haze per metre at the ground and the height where it thins out, for wide land: { density: 0.0002, high: 350 }. Stands above haze. */ air?: { density: number; high: number }
  /** Colour of the open ground, for the light it throws back. */ ground?: ColorLike
  /** Area of the bounce light. Default: 64 m around the level or the player. */ bounce?: BounceOptions
  /** Any setting of the camera: exposure, contrast, saturation, grain, shafts, motionBlur ... */ post?: Partial<RealPost>
}

export interface RealLight {
  sky: RealSky; renderer: RealRenderer
  /** Changes mood or weather during play. */
  set(o: RealLightOptions): RealLight
  /** Works out the bounce light again after the level changed: a wall fell, a big door opened. */
  refresh(): void
}

/** Puts a new object behind an old one, so code that kept the old one uses the new one. */
function stepInFor(old: object, now: object, methods: string[], fields: string[]) {
  const o = old as Record<string, unknown>, n = now as Record<string, unknown>
  for (const k of methods) o[k] = (...a: unknown[]) => (n[k] as (...a: unknown[]) => unknown).apply(now, a)
  for (const k of fields) Object.defineProperty(o, k, { configurable: true, enumerable: true, get: () => n[k], set: (v) => { n[k] = v } })
}

const skyOptions = ({ post, bounce, haze, ...o }: RealLightOptions): SkyOptions => ({ ...o, ...(haze === undefined ? {} : { fog: haze === 0 ? 0.0001 : Math.max(0.11, haze) }) })
/** Rain and snow lie on every surface() as well. */
const soak = (w: Weather) => surfaceWeather({ wet: w === 'rain' ? 0.8 : w === 'snow' ? 0.3 : 0, rain: w === 'rain' ? 1 : 0, snow: w === 'snow' ? 0.55 : 0 })
const lights = new WeakMap<object, RealLight>()

/**
 * Turns on the realistic light. Call it once at the start of setup, then again whenever the mood should change.
 * Works with any engine: when the game was not started with the realistic renderer, this puts it in place.
 */
export function realLight(ctx: Ctx, o: RealLightOptions = {}): RealLight {
  const known = lights.get(ctx)
  if (known) return known.set(o)
  let renderer: RealRenderer, sky: RealSky
  const has = ctx.renderer as unknown
  if (has instanceof RealRenderer) { renderer = has; sky = ctx.sky as unknown as RealSky } else {
    const old = ctx.renderer as Renderer, oldSky = ctx.sky as Sky, gone = oldSky as unknown as Record<string, THREE.Object3D | null>, parts = old as unknown as Record<string, { dispose?: () => void } | { dispose(): void }[] | undefined>
    renderer = new RealRenderer(old)
    for (const k of ['dome', 'sun', 'hemi', 'clouds', 'drops']) { const x = gone[k]; if (x) { ctx.scene.remove(x); (x as THREE.Light).dispose?.(); (x as THREE.Mesh).geometry?.dispose() } }
    for (const k of ['main', 'aoA', 'aoB']) (parts[k] as { dispose?: () => void } | undefined)?.dispose?.()
    for (const t of (parts.chain as { dispose(): void }[] | undefined) ?? []) t.dispose()
    const { onLost, onRestored } = old
    // What the creator chose for the light was handed to the sky of the core.
    sky = realSky(ctx.scene, renderer, ctx.theme, skyOptions(o), oldSky['picked'])
    renderer.onLost = onLost; renderer.onRestored = onRestored
    stepInFor(old, renderer, ['render', 'resize', 'adapt', 'setQuality', 'sample', 'compile', 'begin', 'allocate', 'cutTo'], ['post', 'shadow', 'trails', 'quality', 'scale', 'width', 'height', 'drawCalls', 'triangles', 'onQuality', 'onLost', 'onRestored'])
    stepInFor(oldSky, sky, ['set', 'look', 'bake', 'frame'], ['sun', 'hemi', 'fog', 'sunDirection', 'time', 'weather', 'mood', 'fixed', 'onChange'])
  }
  renderer.aiming = () => (ctx.player as { aim?: number } | null)?.aim ?? 0
  renderer.hurting = () => { const p = ctx.player as { aim?: number; health: number; maxHealth: number } | null; return p?.aim !== undefined && p.maxHealth > 1 && ctx.run.active && !ctx.room.watched ? clamp((0.5 - p.health / p.maxHealth) / 0.4) : 0 }
  const light: RealLight = {
    sky, renderer,
    set(k) {
      const look = skyOptions(k)
      if (k.bounce) renderer.bounce(k.bounce)
      if (Object.keys(look).length) sky.set(look)
      if (k.post) Object.assign(renderer.post, k.post)
      return light
    },
    refresh() { renderer.relight(ctx.scene) },
  }
  lights.set(ctx, light); sky.onWeather = soak; soak(sky.weather)
  // A sky made just now already has these options.
  return light.set(has === renderer ? o : { ...(o.bounce && { bounce: o.bounce }), ...(o.post && { post: o.post }) })
}

/** Moods with a hint for whoever picks one. */
export const MOOD_NAMES = Object.keys(MOODS) as Mood[]
