import * as THREE from 'three'

// Drawing without a graphics card. Some players have none, and neither do the
// servers that test games. There the processor builds every shader and paints
// every pixel, so this look keeps shapes, colours, daylight and fog and leaves
// out the rest: shadows, reflections, photos on surfaces, bounce light, depth.
//
// The full shaders stay what they are. cut() marks a part of one and says what
// stands in its place here. With a graphics card nothing is marked and nothing
// changes. What a game does, and what chance decides, never depends on this.

/** on: set by the first renderer that finds no graphics card, before any shader is built. whole: shaders that had to be built in full after all, for tests. */
export const plain = { on: false, whole: 0 }

/** One version of a marked text. Parts may lie inside each other, because the shader parts of three.js are marked as well. */
function version(text: string, whole: boolean) {
  const out: string[] = [], open: boolean[] = []
  let off = 0
  for (const line of text.split('\n')) {
    if (line === '//<full') { open.push(!whole); if (!whole) off++ }
    else if (line === '//<plain') { const was = open.pop(); if (was) off--; open.push(whole); if (whole) off++ }
    else if (line === '//>') { if (open.pop()) off-- }
    else if (!off) out.push(line)
  }
  return out.join('\n')
}
/** A part of a shader, and what stands in its place without a graphics card. Both must leave the same names behind for what follows. */
export const cut = (full: string, short: string) => (plain.on ? `//<full\n${full}\n//<plain\n${short}\n//>\n` : full)
const wholeOf = (text: string) => version(text, true), shortOf = (text: string) => version(text, false)

/**
 * For materials that are too rich to be cut: the plain look gives them a short body of its own, and these lines say what colour they are.
 * They run after `vec4 diffuseColor` and `vec3 glow` have the values of the material, its picture and its vertices. `open` and `sunny` say how much of the sky
 * and of the sun gets there, `more` is light of its own. To everybody else they are a comment.
 */
export const hint = (glsl: string) => `\n${glsl.trim().split('\n').map((l) => `//@plain ${l.trim()}`).join('\n')}\n`
/** Marks a shader that keeps its own cuts. */
export const OWN = '//@own\n'

const LAMP = 'vec3 l = pointLights[ k ].position + vViewPosition; float d = dot( l, l ), far = pointLights[ k ].distance, in1 = far > 0. ? max( 1. - d / ( far * far ), 0. ) : 1.; lamp += pointLights[ k ].color * ( max( dot( normal, l ), 0. ) * inversesqrt( d + .01 ) * in1 * in1 / ( d + .3 ) );'
const CONE = 'vec3 l = spotLights[ k ].position + vViewPosition; float d = dot( l, l ), s = inversesqrt( d + .01 ); lamp += spotLights[ k ].color * ( max( dot( normal, l ), 0. ) * s * smoothstep( spotLights[ k ].coneCos, spotLights[ k ].penumbraCos, dot( l, spotLights[ k ].direction ) * s ) / ( d + .3 ) );'
/** Daylight from the sky, the sun and the lamps, as a matt surface takes it. */
const LIGHT = /* glsl */ `
vec3 geometryPosition = - vViewPosition, geometryNormal = normal, geometryViewDir = normalize( vViewPosition ), geometryClearcoatNormal = normal;
IncidentLight directLight;
vec3 irradiance = ambientLightColor, radiance = vec3( 0. ), clearcoatRadiance = vec3( 0. ), lamp = vec3( 0. );
#if NUM_HEMI_LIGHTS > 0
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_HEMI_LIGHTS; i ++ ) { irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], normal ) * 1.5; }
	#pragma unroll_loop_end
#endif
#if NUM_SUN_LIGHTS > 0
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SUN_LIGHTS; i ++ ) { lamp += sunLights[ i ].color * max( dot( normal, sunLights[ i ].direction ), 0. ); }
	#pragma unroll_loop_end
#endif
#if NUM_DIR_LIGHTS > 0
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) { lamp += directionalLights[ i ].color * max( dot( normal, directionalLights[ i ].direction ), 0. ); }
	#pragma unroll_loop_end
#endif
#if NUM_POINT_LIGHTS > 0
	for ( int k = 0; k < NUM_POINT_LIGHTS; k ++ ) { ${LAMP} }
#endif
#if NUM_SPOT_LIGHTS > 0
	for ( int k = 0; k < NUM_SPOT_LIGHTS; k ++ ) { ${CONE} }
#endif
reflectedLight.directDiffuse += lamp * diffuseColor.rgb * RECIPROCAL_PI;
`
const chunks = THREE.ShaderChunk as unknown as Record<string, string>
const SHORT: Record<string, string> = {
  lights_fragment_begin: LIGHT, lights_fragment_maps: '', lights_fragment_end: 'reflectedLight.indirectDiffuse += irradiance * diffuseColor.rgb * RECIPROCAL_PI;',
  lights_physical_fragment: 'PhysicalMaterial material; material.diffuseColor = material.diffuseContribution = diffuseColor.rgb; material.metalness = metalnessFactor; material.roughness = roughnessFactor; material.specularColor = material.specularColorBlended = vec3( .04 ); material.specularF90 = 1.;\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat = material.clearcoatF90 = 0.; material.clearcoatF0 = vec3( 0. );\n#endif',
  normal_fragment_maps: '', roughnessmap_fragment: 'float roughnessFactor = roughness;', metalnessmap_fragment: 'float metalnessFactor = metalness;', aomap_fragment: '', clearcoat_normal_fragment_begin: '#ifdef USE_CLEARCOAT\nvec3 clearcoatNormal = normal;\n#endif', clearcoat_normal_fragment_maps: '',
  transmission_fragment: '#ifdef USE_TRANSMISSION\nmaterial.transmissionAlpha = 1.;\n#endif', dithering_fragment: '',
  // Nothing casts a shadow here.
  shadowmap_vertex: '#if NUM_SPOT_LIGHT_COORDS > 0\nvec4 shadowWorldPosition;\n#endif',
}

/** What the picture goes through on its way to the screen: one short step instead of all the others. */
const PRINT = /* glsl */ `precision highp float; in vec2 vUv; out vec4 o;
uniform sampler2D t; uniform float uExposure, uVignette, uWound, uSat; uniform vec4 uTint;
void main(){
  vec3 c = texture(t, vUv).rgb * uExposure; c = clamp((c * (2.51 * c + .03)) / (c * (2.43 * c + .59) + .14), 0., 1.);
  float l = dot(c, vec3(.2126, .7152, .0722)); vec2 q = vUv - .5; float v = dot(q, q);
  c = mix(vec3(l), c, uSat * (1. - uWound * .6)) * (1. - uVignette * smoothstep(.18, .62, v));
  c = mix(c, uTint.rgb, uTint.a * smoothstep(.02, .42, v)); c = mix(c, c * vec3(.6, .15, .12), uWound * smoothstep(.05, .4, v));
  o = vec4(pow(c, vec3(1. / 2.2)), 1.);
}`
export const plainPrint = (tint: THREE.Vector4) => new THREE.ShaderMaterial({
  glslVersion: THREE.GLSL3, vertexShader: 'out vec2 vUv; void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: PRINT, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
  uniforms: { t: { value: null }, uExposure: { value: 1 }, uVignette: { value: 0 }, uWound: { value: 0 }, uSat: { value: 1 }, uTint: { value: tint } },
})

// ---- The way to the graphics card ---------------------------------------------

type GL = WebGL2RenderingContext
/** True once a look with rich materials is on. From then on every standard material without cuts of its own gets the short body. */
const rich = { on: false }
export const useShortBodies = () => { rich.on = true }

/** The declarations of a standard material with a short way through: colour, normal, daylight, haze. Null when it is some other shader. */
function shortBody(text: string): string | null {
  if (!text.includes('pc_fragColor;') || !/#define SHADER_TYPE Mesh(Standard|Physical|Lambert)Material\n/.test(text) || text.includes('//@own') || !(rich.on || text.includes('//@plain'))) return null
  const at = text.lastIndexOf('void main() {'); if (at < 0) return null
  const own = [...text.matchAll(/^[ \t]*\/\/@plain (.*)$/gm)].map((m) => m[1]).join('\n'), n = (name: string) => Number(new RegExp(`uniform \\w+ ${name}\\[ (\\d+) \\]`).exec(text)?.[1] ?? 0)
  const each = (name: string, line: string) => (n(name) ? `for ( int k = 0; k < ${n(name)}; k ++ ) { ${line} }` : '')
  return `${text.slice(0, at)}void main() {
vec4 diffuseColor = vec4( diffuse, opacity ); vec3 glow = emissive, more = vec3( 0. ); float sunny = 1., open = 1.;
#ifdef USE_MAP
diffuseColor *= texture2D( map, vMapUv );
#endif
${chunks.color_fragment}
#ifdef USE_EMISSIVEMAP
glow *= texture2D( emissiveMap, vEmissiveMapUv ).rgb;
#endif
${own}
${chunks.alphatest_fragment}
${chunks.normal_fragment_begin}
vec3 light = ambientLightColor, lamp = vec3( 0. );
${each('hemisphereLights', 'light += getHemisphereLightIrradiance( hemisphereLights[ k ], normal ) * 1.5;')}
${each('sunLights', 'lamp += sunLights[ k ].color * sunny * max( dot( normal, sunLights[ k ].direction ), 0. );')}
${each('directionalLights', 'lamp += directionalLights[ k ].color * sunny * max( dot( normal, directionalLights[ k ].direction ), 0. );')}
${each('pointLights', LAMP)}
${each('spotLights', CONE)}
gl_FragColor = vec4( diffuseColor.rgb * ( light * open + more + lamp ) * RECIPROCAL_PI + glow, diffuseColor.a );
#ifdef OPAQUE
gl_FragColor.a = 1.;
#endif
${chunks.tonemapping_fragment}
${chunks.colorspace_fragment}
${shortOf(chunks.fog_fragment!)}
${chunks.premultiplied_alpha_fragment}
}`
}

const search = typeof location === 'object' ? location.search : ''
/** Tests keep the full shaders too and try them at the end. */
const keep = /[?&]bot=1/.test(search)
const kept = new Map<string, { vertex: string; fragment: string }>()
/** Set while the full shaders are tried. Then nothing is shortened. */
let trying = false

/** True when the browser draws without a graphics card. */
export function drawsAlone(gl: WebGLRenderingContext | GL): boolean {
  const ext = gl.getExtension('WEBGL_debug_renderer_info')
  return /swiftshader|llvmpipe|software|basic render/i.test(String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)))
}

/** Turns the plain look on. "?full=1" is for covers, which are pictures and may take their time. */
export function usePlain(three: THREE.WebGLRenderer): boolean {
  if (/[?&]full=1/.test(search)) return false
  if (!plain.on) {
    plain.on = true
    for (const k in SHORT) chunks[k] = cut(chunks[k]!, SHORT[k]!)
    // Reflections are left out, so nobody has to paint what they would show.
    const p = THREE.PMREMGenerator.prototype as unknown as { _setSize(n: number): void; _allocateTarget(): THREE.WebGLCubeRenderTarget; fromScene: unknown; _fromTexture: unknown }
    p.fromScene = p._fromTexture = function (this: typeof p) { this._setSize(256); return this._allocateTarget() }
  }
  shorten(three.getContext() as GL)
  three.shadowMap.autoUpdate = false
  return true
}

/** Hands over the short text of every shader. One that cannot be built that way, because a game's own lines need what was cut, is built in full. */
function shorten(gl: GL) {
  const text = new WeakMap<WebGLShader, string>(), parts = new WeakMap<WebGLProgram, WebGLShader[]>(), open = new WeakSet<WebGLProgram>()
  const source = gl.shaderSource.bind(gl), attach = gl.attachShader.bind(gl), link = gl.linkProgram.bind(gl), ask = gl.getProgramParameter.bind(gl), log = gl.getProgramInfoLog.bind(gl)
  gl.shaderSource = (s, t) => { if (trying) return source(s, t); const full = wholeOf(t), cuts = shortOf(t), now = shortBody(cuts) ?? cuts; if (keep || now !== full) text.set(s, full); source(s, now) }
  gl.attachShader = (p, s) => { attach(p, s); const l = parts.get(p); if (l) l.push(s); else parts.set(p, [s]) }
  gl.linkProgram = (p) => {
    link(p)
    if (trying) return
    open.add(p)
    if (!keep) return
    const [a, b] = (parts.get(p) ?? []).map((s) => text.get(s))
    if (a && b) kept.set(`${a}\n${b}`, { vertex: a, fragment: b })
  }
  const settle = (p: WebGLProgram) => {
    if (!open.has(p)) return
    open.delete(p)
    const list = (parts.get(p) ?? []).filter((s) => text.get(s) !== undefined && text.get(s) !== gl.getShaderSource(s))
    if (!list.length || ask(p, gl.LINK_STATUS)) return
    for (const s of list) { source(s, text.get(s)!); gl.compileShader(s) }
    link(p); plain.whole++
  }
  gl.getProgramInfoLog = (p) => { settle(p); return log(p) }
  gl.getProgramParameter = (p, what) => { if (what === gl.LINK_STATUS) settle(p); return ask(p, what) }
}

/**
 * Builds the full version of every shader this game has used, without drawing anything, and tells what is wrong with the broken ones.
 * For the tests of games on a server: players with a graphics card get these shaders, and here they would otherwise never be tried.
 */
export async function tryShaders(three: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): Promise<{ tried: number; broken: string[]; whole: number }> {
  const gl = three.getContext() as GL
  // Shadows are not drawn here, so materials for them have not been built yet.
  const cast = new THREE.Scene()
  scene.traverse((o) => { for (const m of [o.customDepthMaterial, o.customDistanceMaterial]) if (m && (o as THREE.Mesh).geometry) { const x = new THREE.Mesh((o as THREE.Mesh).geometry, m); x.frustumCulled = false; cast.add(x) } })
  if (cast.children.length) three.compile(cast, camera)
  const bad = new Set<string>(), made = new Map<string, WebGLShader>(), list = [...kept.values()]
  const part = (type: number, text: string) => { let s = made.get(text); if (!s) { made.set(text, (s = gl.createShader(type)!)); gl.shaderSource(s, text); gl.compileShader(s) } return s }
  let from = performance.now()
  for (const { vertex, fragment } of list) {
    trying = true
    const v = part(gl.VERTEX_SHADER, vertex), f = part(gl.FRAGMENT_SHADER, fragment), p = gl.createProgram()
    gl.attachShader(p, v); gl.attachShader(p, f); gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      const why = [v, f].map((s) => (gl.getShaderParameter(s, gl.COMPILE_STATUS) ? '' : gl.getShaderInfoLog(s) || 'it does not compile')).find(Boolean) || gl.getProgramInfoLog(p) || 'it does not link'
      const text = why.trim().split('\n').slice(0, 3).join(' '), line = Number(/ERROR: 0:(\d+)/.exec(why)?.[1] ?? 0), of = (gl.getShaderParameter(v, gl.COMPILE_STATUS) ? fragment : vertex).split('\n')[line - 1]?.trim()
      bad.add(line && of ? `${text} In this line: ${of.slice(0, 160)}` : text)
    }
    trying = false
    gl.deleteProgram(p)
    if (performance.now() - from > 100) { await new Promise((r) => setTimeout(r, 0)); from = performance.now() }
  }
  for (const s of made.values()) gl.deleteShader(s)
  return { tried: list.length, broken: [...bad], whole: plain.whole }
}
