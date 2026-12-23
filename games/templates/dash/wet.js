import { THREE } from '@coinop/engine'
import { GROUND, touched } from './colors.js'
import { EDGE } from './lanes.js'
import { layerOf, paintUniforms, PHOTO_HEAD } from './paint.js'

// The floor and its mirror. Everything the runner stands on lies at height 0, so
// one mirrored picture of the scene serves all of it. The shader mixes that
// picture with the photograph of the floor: sharp in puddles, smeared on wet
// tar, broken up by rain drops.

/** Looks of the floor: photograph, colour, how much water stands on it, painted lines. */
const FLOORS = {
  roof: { layer: 'tar', color: GROUND, water: 0.5, lines: 0 },
  yard: { layer: 'panel', color: touched('#7b7c7b'), water: 0.42, lines: 1 },
  hall: { layer: 'concrete', color: touched('#8a8377'), water: 0.3, lines: 2 },
  plank: { layer: 'tread', color: '#7c7f82', water: 0.1, lines: 3 },
}
const MAX = 24

export function createFloor(ctx) {
  const mirror = createMirror(ctx)
  const g = new THREE.BoxGeometry(1, 1, 1), look = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4), tint = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3)
  g.translate(0, -0.5, 0.5); g.setAttribute('aLook', look); g.setAttribute('aTint', tint)
  const mesh = new THREE.InstancedMesh(g, floorMaterial(mirror), MAX)
  mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.layers.set(2); mesh.count = 0
  ctx.scene.add(mesh)
  const list = [], m = new THREE.Matrix4(), c = new THREE.Color()

  const write = () => {
    mesh.count = list.length
    list.forEach((f, i) => {
      const k = FLOORS[f.kind]
      m.makeScale(f.wide, 0.35, f.z1 - f.z0).setPosition(f.x, f.y, f.z0); mesh.setMatrixAt(i, m)
      look.setXYZW(i, layerOf(k.layer), k.water, k.lines, f.seed); c.set(k.color); tint.setXYZ(i, c.r, c.g, c.b)
    })
    mesh.instanceMatrix.needsUpdate = look.needsUpdate = tint.needsUpdate = true
  }
  return {
    mirror,
    /** Adds a stretch of floor. Give it back to drop(). */
    add(kind, z0, z1, x = 0, wide = EDGE * 2) { const f = { kind, z0, z1, x, y: 0, wide, seed: (z0 * 0.137) % 1 }; if (list.length < MAX) list.push(f); write(); return f },
    drop(f) { const i = list.indexOf(f); if (i >= 0) { list.splice(i, 1); write() } },
    clear() { list.length = 0; write() },
  }
}

function floorMaterial(mirror) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.6 })
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, paintUniforms, mirror.uniforms)
    s.vertexShader = s.vertexShader.replace('#include <common>', /* glsl */ `#include <common>
      attribute vec4 aLook; attribute vec3 aTint; uniform mat4 uMirrorMatrix; varying vec3 vWPos; varying vec3 vWNor; flat varying vec4 vLook; varying vec3 vTint; varying vec4 vMirror;`)
      .replace('#include <project_vertex>', /* glsl */ `#include <project_vertex>
      vWPos = (instanceMatrix * vec4(transformed, 1.)).xyz; vWNor = normal; vLook = aLook; vTint = aTint; vMirror = uMirrorMatrix * vec4(vWPos, 1.);`)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${PHOTO_HEAD}\n${HEAD}`)
      .replace('#include <color_fragment>', COLOR)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(.86, .42, uWet), .05, gPool);')
      .replace('#include <normal_fragment_maps>', NORMAL)
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\nradiance *= 1. - .92 * uMirrorOn * gTop;')
      // Beside the way the wet floor shines less, so the eye stays on the lanes.
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular *= 1. - .8 * smoothstep(5.6, 6.4, abs(vWPos.x)); reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(1.4)); reflectedLight.directDiffuse *= 1. - .45 * smoothstep(5.6, 6.4, abs(vWPos.x));')
      .replace('#include <opaque_fragment>', `${REFLECT}\n#include <opaque_fragment>`)
  }
  m.customProgramCacheKey = () => 'dash-floor'
  return m
}

const HEAD = /* glsl */ `
uniform sampler2D tMirror; uniform float uMirrorOn, uNight; varying vec3 vWPos; varying vec3 vWNor; flat varying vec4 vLook; varying vec3 vTint; varying vec4 vMirror;
float gPool = 0., gTop = 0., gFilm = 0., gRain = 0.; vec4 gMore = vec4(.5); vec2 gUv = vec2(0.); vec3 gRipple = vec3(0.);
float line(float x, float at, float w){ float f = fwidth(x) * .7; return 1. - smoothstep(w - f, w + f, abs(x - at)); }
// One ring per cell and moment, where a drop has just landed.
vec2 drops(vec2 p, float cell, float t){
  vec2 q = p / cell, i = floor(q), f = fract(q) - .5; float r = hash2(i), k = fract(t + r); vec2 c = f - (vec2(hash2(i + 7.), hash2(i + 19.)) - .5) * .5;
  float d = length(c), w = d - k * .42; return c / max(d, .001) * sin(w * 46.) * exp(-abs(w) * 26.) * (1. - k) * step(.25, hash2(i + floor(t + r)));
}`
const COLOR = /* glsl */ `
{ int layer = int(vLook.x + .5); gTop = step(.5, vWNor.y); float walk = step(2.5, vLook.z), roof = 1. - step(.5, vLook.z), yard = step(.5, vLook.z) * (1. - step(1.5, vLook.z));
  vec2 at = gTop > .5 ? vWPos.xz : abs(vWNor.x) > .5 ? vWPos.zy : vWPos.xy; gUv = at / uTile[layer];
  vec4 t = photo(gUv, layer, vTint, gMore); vec3 c = t.rgb * mix(.7, 1., gMore.b);
  float big = noise2(at * .16 + vLook.w * 37.) * .6 + noise2(at * .47 + 9.) * .4, fine = noise2(at * 1.9);
  c *= .74 + .52 * big;
  float x = vWPos.x, z = vWPos.z, groove = 0.;
  // Roofs: sheets of tar with sealed joints. Yard: slabs and worn lines. Both tell where the lanes are.
  float joint = max(line(abs(x), 1.2, .045), line(fract(z / 6. + step(1.2, abs(x)) * .5) * 6., .06, .05)) * roof; c *= 1. - joint * .5; groove = joint;
  float slab = max(line(fract(z / 4.8) * 4.8, .05, .03), 0.) * step(.5, vLook.z) * (1. - walk); c *= 1. - slab * .6; groove = max(groove, slab);
  float worn = smoothstep(.34, .62, fine * .5 + gMore.g * .5);
  float paint = (line(abs(x), 1.2, .05) * step(fract(z / 3.), .62) * step(.5, vLook.z) + line(abs(x), 4.05, .075) * step(.5, vLook.z)) * (1. - walk) * gTop * worn;
  c = mix(c, mix(vec3(.62, .6, .54), vec3(.62, .4, .1), step(3., abs(x))) * .8, paint * .72);
  // Yellow edge where the floor ends.
  gFilm = gTop * uWet * (1. - walk * .5);
  float out_ = 1. - step(1.5, vLook.z) * (1. - walk), snow = gTop * uSnow * out_ * (.55 + .45 * smoothstep(.25, .6, big + (fine - .5) * .3)) * (1. - max(paint * .7, joint * .55));
  float low = (.5 - gMore.g) * .22 + (big - .5) * 1.1 + .5 + (fine - .5) * .1 + joint * .1; gPool = smoothstep(1. - vLook.y * .92, 1.06 - vLook.y * .92, low) * gFilm * (1. - snow);
  gFilm *= 1. - .75 * snow;
  c *= mix(1., .55, gFilm); c *= mix(1., .55, gPool); gRain = uRain * out_;
  c = mix(c, vec3(.5, .55, .62) * (.86 + .28 * fine) * mix(1., .55, uNight), snow * .85);
  diffuseColor.rgb = c; }`
const NORMAL = /* glsl */ `
{ float far = 1. - smoothstep(14., 40., vViewPosition.z); int layer = int(vLook.x + .5);
  if (far > 0.) {
    float k = uRelief[layer] * far * (1. - gPool) * 1.1; vec4 a = texture(tDetail, vec3(gUv + dFdx(gUv), float(layer))), b = texture(tDetail, vec3(gUv + dFdy(gUv), float(layer)));
    normal = tilt(normal, -vViewPosition, (a.g - gMore.g) * k, (b.g - gMore.g) * k);
    vec2 r = (drops(vWPos.xz, .42, uClock * 1.5) + drops(vWPos.xz + 3.7, .67, uClock * 1.1) * .8) * far * gFilm * gRain * mix(.25, 1., gPool);
    gRipple = vec3(r.x, 0., r.y); normal = normalize(normal + (viewMatrix * vec4(gRipple * .32, 0.)).xyz);
  } }`
const REFLECT = /* glsl */ `
if (gTop > .5 && uMirrorOn > 0. && gFilm > 0.) {
  vec3 toEye = normalize(cameraPosition - vWPos), wn = normalize((vec4(normal, 0.) * viewMatrix).xyz);
  float face = max(toEye.y, .02), fres = .035 + .965 * pow(1. - face, 5.);
  vec2 uv = vMirror.xy / vMirror.w + wn.xz * vec2(.05, .11) * mix(.75, 1., gPool);
  // Rough water draws every light out into a long streak.
  float rough = mix(.5 + .3 * gMore.r, .04, gPool), lod = rough * 6.5, len = mix(.12, .012, gPool);
  vec3 r = textureLod(tMirror, uv, lod).rgb * .34 + textureLod(tMirror, uv + vec2(0., len * .5), lod + .4).rgb * .22 + textureLod(tMirror, uv - vec2(0., len * .5), lod + .4).rgb * .22
    + textureLod(tMirror, uv + vec2(0., len * 1.2), lod + 1.).rgb * .11 + textureLod(tMirror, uv - vec2(0., len * 1.2), lod + 1.).rgb * .11;
  outgoingLight += clamp(r, 0., 4.) * fres * mix(.62, 1.25, gPool) * gFilm;
}`

// ---- The mirrored picture -----------------------------------------------------------

/** Draws the scene upside down below the floor, small, right before the real picture. */
function createMirror(ctx) {
  const { scene, camera, renderer } = ctx, gl = renderer.three
  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter })
  const uniforms = { tMirror: { value: target.texture }, uMirrorMatrix: { value: new THREE.Matrix4() }, uMirrorOn: { value: 1 } }
  const eye = new THREE.PerspectiveCamera(), pos = new THREE.Vector3(), dir = new THREE.Vector3(), up = new THREE.Vector3(), plane = new THREE.Plane(), clip = new THREE.Vector4(), q = new THREE.Vector4(), size = new THREE.Vector2()
  // Layer 2 holds what must not be in the mirror: the floor itself, rain, sparks.
  camera.layers.enable(2)
  let busy = false, frame = 0

  function draw() {
    const on = renderer.quality > 0 && pos.setFromMatrixPosition(camera.matrixWorld).y > 0.05
    uniforms.uMirrorOn.value = on ? 1 : 0
    if (!on) return
    const share = renderer.quality === 2 ? 0.5 : 0.36
    gl.getDrawingBufferSize(size)
    const w = Math.max(64, Math.round(size.x * renderer.scale * share)), h = Math.max(64, Math.round(size.y * renderer.scale * share))
    if (target.width !== w || target.height !== h) target.setSize(w, h)
    dir.set(0, 0, -1).transformDirection(camera.matrixWorld); up.set(0, 1, 0).transformDirection(camera.matrixWorld)
    eye.position.set(pos.x, -pos.y, pos.z); eye.up.set(up.x, -up.y, up.z)
    dir.y *= -1; eye.lookAt(pos.x + dir.x, -pos.y + dir.y, pos.z + dir.z)
    eye.near = camera.near; eye.far = camera.far; eye.updateMatrixWorld(); eye.projectionMatrix.copy(camera.projectionMatrix)
    uniforms.uMirrorMatrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse)
    // Cuts away everything below the floor: the near plane of the mirror eye becomes the floor itself.
    plane.set(up.set(0, 1, 0), 0.02).applyMatrix4(eye.matrixWorldInverse); clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant)
    const p = eye.projectionMatrix.elements
    q.x = (Math.sign(clip.x) + p[8]) / p[0]; q.y = (Math.sign(clip.y) + p[9]) / p[5]; q.z = -1; q.w = (1 + p[10]) / p[14]
    clip.multiplyScalar(2 / clip.dot(q)); p[2] = clip.x; p[6] = clip.y; p[10] = clip.z + 1; p[14] = clip.w
    eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert()
    const was = gl.getRenderTarget(), auto = gl.shadowMap.autoUpdate, need = gl.shadowMap.needsUpdate, wipe = gl.autoClear
    gl.shadowMap.autoUpdate = gl.shadowMap.needsUpdate = false; gl.autoClear = true
    gl.setRenderTarget(target); gl.render(scene, eye); gl.setRenderTarget(was)
    gl.shadowMap.autoUpdate = auto; gl.shadowMap.needsUpdate = need; gl.autoClear = wipe
  }
  scene.onBeforeRender = (r, s, cam) => { if (busy || cam !== camera) return; busy = true; try { draw() } finally { busy = false; frame++ } }
  return { uniforms, target, get frames() { return frame } }
}
