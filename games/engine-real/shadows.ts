import * as THREE from 'three'
import { SunLight } from 'three/addons/lights/SunLight.js'

// Sun shadows in three cascades. Each cascade is a ball of fixed size in front of
// the camera, moved in whole texels, so nothing crawls while you walk, turn or
// zoom. Edges are sharp where things touch the ground and widen with the distance
// to whatever casts the shadow, the way a real sun does it.
// The near one is drawn in every frame, the others in turns: they hold still in
// the world, so nobody sees it, and it saves more than half of the work.

export const CASCADES = 3
/** Column of each cascade in the map. The near one is in the middle, so that it touches both others. */
const COLUMN = [1, 0, 2], ALL = [0, 1, 2], TURNS = [[0, 1], [0, 2], [0, 1], [0]], SLOW = [[0, 1], [0], [0, 2], [0]]
/** Metres from the camera each cascade covers. */
const REACH = [8, 30, 115]
/** How far toward the sun things still cast into the picture. */
const BACK = 150

const M = new THREE.Matrix4(), RIGHT = new THREE.Vector3(), UP = new THREE.Vector3(), DIR = new THREE.Vector3(), C = new THREE.Vector3(), F = new THREE.Vector3(), ZERO = new THREE.Vector3(), Q = new THREE.Quaternion()

/** Column of a cascade in the shader. */
const GLSL_COLUMN = 'float rlColumn(int i){ return i == 0 ? 1. : i == 1 ? 0. : 2.; }'
interface Parts { _frameExtents: THREE.Vector2; _viewportCount: number; _viewports: THREE.Vector4[]; _updateMatrix(c: THREE.Camera, m: THREE.Matrix4, f: THREE.Frustum, v: THREE.Vector4): void }

/** What the widest map sees. Wheels, posts and guns are a few dots there and each would cost a call of its own, so they are left out. People stay. */
const BALL = new THREE.Sphere()
class Wide extends THREE.Frustum {
  override intersectsObject(o: THREE.Object3D) {
    const { geometry: g, isSkinnedMesh, isInstancedMesh } = o as THREE.SkinnedMesh & { isInstancedMesh?: boolean }
    if (g && !isSkinnedMesh && !isInstancedMesh) { if (!g.boundingSphere) g.computeBoundingSphere(); if (BALL.copy(g.boundingSphere!).applyMatrix4(o.matrixWorld).radius < 1.6) return false }
    return super.intersectsObject(o)
  }
}

/** Shadow settings of the real sun. three.js draws the maps, this places them. */
export class CascadeShadow extends THREE.LightShadow<THREE.OrthographicCamera> {
  readonly isSunLightShadow = true
  /** Half the angle of the light source, in radians. The real sun is 0.0047, haze and clouds make it wider. */
  softness = 0.011
  /** Half the diagonal of the view at one metre. It only grows, so aiming down sights and sprinting do not change the maps. */
  private wide = 0.9
  /** Metres covered by the last cascade. */
  distance = REACH[2]!
  private cams: THREE.OrthographicCamera[] = []
  readonly matrices: THREE.Matrix4[] = []
  private frusta: THREE.Frustum[] = []
  /** Read by three.js and the shader: depth per metre, map share per metre, softness, metres per texel. */
  readonly _cascadeData: THREE.Vector4[] = []

  private readonly centres: THREE.Vector3[] = []; private readonly sun = new THREE.Vector3(); private turn = 0; private size = 0
  /** Weak machines draw the wide cascades less often. */ slow = false
  private faces: readonly number[] = ALL; private planned = false

  /** The fitting of a cascade: middle, reach and size. */
  private fit(i: number, near: number) { const far = i === CASCADES - 1 ? this.distance : REACH[i]!, k = this.wide, mid = Math.min(far, ((near + far) / 2) * (1 + k * k)); return { far, mid, r: Math.max(Math.hypot(far - mid, far * k), Math.hypot(mid - near, near * k)) } }

  constructor() {
    super(new THREE.OrthographicCamera(-5, 5, 5, -5, 0.5, 500))
    const p = this as unknown as Parts
    p._frameExtents.set(CASCADES, 1); p._viewportCount = CASCADES; p._viewports.length = 0
    for (let i = 0; i < CASCADES; i++) {
      this.cams.push(new THREE.OrthographicCamera()); this.matrices.push(new THREE.Matrix4()); this.frusta.push(i === CASCADES - 1 ? new Wide() : new THREE.Frustum()); this._cascadeData.push(new THREE.Vector4())
      p._viewports.push(new THREE.Vector4(COLUMN[i]!, 0, 1, 1)); this.centres.push(new THREE.Vector3(1e9, 0, 0))
    }
    this.mapSize.set(1536, 1536)
  }

  // three.js asks for the number of maps once before it draws them, and again when it hands all of them to the materials.
  override getViewportCount() { return this.planned ? this.faces.length : CASCADES }
  override getViewport(face: number) { return (this as unknown as Parts)._viewports[this.faces[face]!]! }
  override getCamera(face = 0) { return this.cams[this.faces[face]!]! }
  override getFrustum(face = 0) { return this.frusta[this.faces[face]!]! }
  getMatrix(i = 0) { return this.matrices[i]! }
  /** Call it right before a frame that draws shadows: picks whose turn it is, and who cannot wait because the view has moved on. */
  plan(light: THREE.Light, view: THREE.Camera) {
    const e = view.projectionMatrix.elements, wide = Math.min(1.7, Math.hypot(1 / e[0]!, 1 / e[5]!)), grown = wide > this.wide * 1.001
    if (grown) this.wide = wide * 1.03
    this.planned = light.castShadow && light.visible; this.faces = (this.slow ? SLOW : TURNS)[(this.turn = (this.turn + 1) % 4)]!
    DIR.setFromMatrixPosition(light.matrixWorld).normalize(); F.set(0, 0, -1).transformDirection(view.matrixWorld)
    if (grown || !this.map || this.size !== this.mapSize.x || DIR.distanceToSquared(this.sun) > 1e-8) { this.faces = ALL; return }
    // Only one of the wide ones is drawn in a picture, or that picture takes much longer than the others. The one the view has left furthest goes first.
    let near = 0, worst = 0.1, next = 0
    for (let i = 0; i < CASCADES; i++) { const { far, mid, r } = this.fit(i, near), off = C.setFromMatrixPosition(view.matrixWorld).addScaledVector(F, mid).distanceTo(this.centres[i]!) / r; if (i && off > worst) { worst = off; next = i } near = far * 0.9 }
    // Somewhere else altogether, or turned round at once: nothing of the old maps is of use.
    if (worst > 0.55) this.faces = ALL; else if (next && !this.faces.includes(next)) this.faces = [0, next]
  }

  override updateMatrices(light: THREE.Light, view?: THREE.Camera) {
    if (!view) return
    this.planned = false
    DIR.setFromMatrixPosition(light.matrixWorld).normalize(); this.sun.copy(DIR); this.size = this.mapSize.x
    // Clearing keeps the maps that are not drawn this time.
    const map = this.map, w = this.mapSize.x, left = Math.min(...this.faces.map((i) => COLUMN[i]!))
    if (map) { map.scissorTest = this.faces.length < CASCADES; map.scissor.set(left * w, 0, this.faces.length * w, this.mapSize.y) }
    UP.set(0, 1, 0); if (Math.abs(DIR.y) > 0.99) UP.set(0, 0, 1)
    M.lookAt(DIR, ZERO, UP); Q.setFromRotationMatrix(M); M.extractBasis(RIGHT, UP, F)
    F.set(0, 0, -1).transformDirection(view.matrixWorld)
    let near = 0
    for (let i = 0; i < CASCADES; i++) {
      const { far, mid, r } = this.fit(i, near); near = far * 0.9
      if (!this.faces.includes(i)) continue
      const texel = (2 * r) / this.mapSize.x, cam = this.cams[i]!
      this.centres[i]!.copy(C.setFromMatrixPosition(view.matrixWorld).addScaledVector(F, mid))
      const x = Math.round(C.dot(RIGHT) / texel) * texel, y = Math.round(C.dot(UP) / texel) * texel, z = C.dot(DIR) + BACK + r
      cam.position.set(0, 0, 0).addScaledVector(RIGHT, x).addScaledVector(UP, y).addScaledVector(DIR, z)
      cam.quaternion.copy(Q)
      cam.left = cam.bottom = -r; cam.right = cam.top = r; cam.near = 0.5; cam.far = BACK + r * 2.6
      cam.coordinateSystem = this.camera.coordinateSystem
      cam.updateProjectionMatrix(); cam.updateMatrixWorld()
      const p = this as unknown as Parts
      p._updateMatrix(cam, this.matrices[i]!, this.frusta[i]!, p._viewports[i]!)
      this._cascadeData[i]!.set(1 / (cam.far - cam.near), 1 / (2 * r), this.softness, texel)
    }
  }
}

/** The sun or the moon. Its position is the direction it shines from. */
export function realSun() {
  const s = new SunLight('#ffffff', 1) as unknown as THREE.DirectionalLight, shadow = new CascadeShadow()
  s.castShadow = true
  s.shadow = shadow as unknown as THREE.DirectionalLightShadow
  return { light: s, shadow }
}

/**
 * Shared by every lit material. `j` is the cascade to read, `last` the widest one of
 * the same light, uRlTaps is (search, filter).
 */
export const SHADOW_FUNCTIONS = /* glsl */ `
${GLSL_COLUMN}
float rlNoise(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
vec2 rlDisc(int i, float n, float phi){ float a = float(i) * 2.399963 + phi; return vec2(cos(a), sin(a)) * sqrt((float(i) + .5) / n); }
// Place in the map, and how the depth of the surface changes per metre under a wide filter.
void rlPlace(mat4 m, vec4 k, vec3 p, vec3 n, out vec3 c, out vec2 slope){
  vec3 q = mat3(m) * n; c = (m * vec4(p + n * k.w * 1.6, 1.)).xyz;
  slope = clamp(vec2(q.x * ${CASCADES}., q.y) / k.y / max(-q.z / k.x, .12), -5., 5.) * k.x;
}
// Few samples cannot fill a wide soft edge, it would break into dots. A coarser map has texels that fill the space between them.
int rlMap(int j, int last, float r, float texels){ int w = j; for (int i = j + 1; i <= last; i++) if (r > sunShadowCascade[i].w * texels) w = i; return w; }
float rlCascade(sampler2DShadow map, int j, int last, vec3 p, vec3 n, float phi, vec2 taps){
  vec4 k = sunShadowCascade[j]; vec3 c; vec2 slope; rlPlace(sunShadowMatrix[j], k, p, n, c, slope);
  vec2 uv = vec2(k.y / ${CASCADES}., k.y);
  float far = .3, light = 1.; int count = int(taps.y);
  if (taps.x > 0.) {
    // Asks "is something at least this far above me?" at three distances.
    for (int h = 0; h < 3; h++) {
      float d = h == 0 ? .5 : h == 1 ? 2.4 : 9., r = max(d * k.z, k.w * 1.5), o = 0.;
      if (h > 0) { k = sunShadowCascade[rlMap(j, last, r, 2.)]; uv = vec2(k.y / ${CASCADES}., k.y); rlPlace(sunShadowMatrix[rlMap(j, last, r, 2.)], k, p, n, c, slope); }
      for (int i = 0; i < 4; i++) { vec2 t = rlDisc(i, 4., phi + float(h)) * r; o += texture(map, vec3(c.xy + t * uv, c.z + dot(slope, t) - d * k.x)); }
      light = o * .25; far = mix(h == 0 ? 1.2 : h == 1 ? 4.5 : 15., far, smoothstep(.25, 1., light));
    }
    // In plain light and deep in the shade a few samples do. The soft edges between get many, or leaves throw dots.
    count = far < .32 ? 5 : light == 0. ? 12 : 26;
  } else far = 2.5;
  float r = max(far * k.z, sunShadowCascade[j].w * 1.1), s = 0.;
  if (taps.x <= 0.) r = min(r, k.w * 2.2);
  else { int w = rlMap(j, last, r, 4.); k = sunShadowCascade[w]; uv = vec2(k.y / ${CASCADES}., k.y); rlPlace(sunShadowMatrix[w], k, p, n, c, slope); }
  for (int i = 0; i < count; i++) { vec2 t = rlDisc(i, float(count), phi) * r; s += texture(map, vec3(c.xy + t * uv, c.z + dot(slope, t) - k.w * k.x * .7)); }
  return s / float(count);
}
float rlEdge(vec3 c, int i){ float x = c.x * ${CASCADES}. - rlColumn(i); return min(min(x, 1. - x), min(c.y, 1. - c.y)); }
`

/** One quick sample for things in the air. Needs tSun, uSunM and uSunK. */
export const SHADOW_AIR = /* glsl */ `
uniform highp sampler2DShadow tSun; uniform mat4 uSunM[${CASCADES}]; uniform vec4 uSunK[${CASCADES}];
${GLSL_COLUMN}
float sunAt(vec3 p){
  for (int i = 0; i < ${CASCADES}; i++) {
    vec3 c = (uSunM[i] * vec4(p, 1.)).xyz; float x = c.x * ${CASCADES}. - rlColumn(i);
    if (min(min(x, 1. - x), min(c.y, 1. - c.y)) > .01) return texture(tSun, vec3(c.xy, c.z - .1 * uSunK[i].x));
  }
  return 1.;
}
`

/** Replaces the two-cascade sun shadow of three.js. */
export const SHADOW_SUN = /* glsl */ `
float getSunShadow(sampler2DShadow shadowMap, SunLightShadow sunLightShadow, int shadowIndex){
#ifdef GUN_VIEW
  // Hands and gun cover a few centimetres of the map. The noise of the soft edge would lie on them like cloth, so they ask in fixed places.
  int g = shadowIndex * SUN_LIGHT_CASCADES; vec3 at = (sunShadowMatrix[g] * vec4(vSunShadowWorldPosition.xyz, 1.)).xyz; vec4 gk = sunShadowCascade[g]; float lit = 0.;
  for (int i = 0; i < 16; i++) lit += texture(shadowMap, vec3(at.xy + rlDisc(i, 16., 0.) * max(.08, gk.w * 2.5) * vec2(gk.y / ${CASCADES}., gk.y), at.z - .06 * gk.x));
  return mix(1., lit / 16., sunLightShadow.shadowIntensity);
#else
  vec3 p = vSunShadowWorldPosition.xyz, n = normalize(vSunShadowWorldNormal);
  // Every pixel reads one cascade. Where two meet, noise mixes them. Reading both made the shader three times as big.
  float edge = .02 + .05 * rlNoise(gl_FragCoord.yx + 31.7); int j = -1;
  for (int i = SUN_LIGHT_CASCADES - 1; i >= 0; i--) { int k = shadowIndex * SUN_LIGHT_CASCADES + i; if (rlEdge((sunShadowMatrix[k] * vec4(p, 1.)).xyz, i) > edge) j = k; }
  if (j < 0) return 1.;
  return mix(1., rlCascade(shadowMap, j, shadowIndex * SUN_LIGHT_CASCADES + SUN_LIGHT_CASCADES - 1, p, n, rlNoise(gl_FragCoord.xy) * 6.2831853, uRlTaps), sunLightShadow.shadowIntensity);
#endif
}
`
