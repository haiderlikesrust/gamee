import { loadTexture, THREE } from '@coinop/engine'

// Photographs for every model. All pictures live in one texture array, so a model
// may mix brick, steel and planks and still costs one draw call. In looks files
// write `surface: 'brick'` on a shape. The colour you give is the average colour
// the surface gets, NATURAL holds the colour of the real thing.
// A name that ends with * takes the colour of the copy: `surface: 'ribbed*'`.

const REAL = '/game-assets/real/'
/** name: picture, metres per repeat, depth of the relief in metres, change */
const PICTURES = {
  tar: ['surface/asphalt', 2.6, 0.006], concrete: ['surface/concrete', 3.2, 0.008], panel: ['surface-scan/concrete-panel', 4.8, 0.012], brick: ['surface-scan/brick-red', 1.5, 0.014], oldbrick: ['surface-scan/brick', 2.1, 0.016],
  painted: ['surface/metal-painted', 2.2, 0.004], peeled: ['surface-scan/metal-peeled', 2, 0.006], rust: ['surface-scan/steel-rusted', 1.5, 0.006], steel: ['surface/steel', 1.4, 0.003], tread: ['surface-scan/tread-plate', 0.8, 0.005],
  planks: ['surface/planks', 1.5, 0.01], gravel: ['surface/rubble', 1.05, 0.02], canvas: ['surface/canvas', 0.5, 0.004], cloth: ['surface/canvas', 0.13, 0.0006],
  // The next three get their waves here, not in the picture.
  ribbed: ['surface/metal-painted', 2.2, 0.034, 'ribs'], sheet: ['surface-scan/galvanised-rusted', 2.4, 0.02, 'waves'], shutter: ['surface-scan/metal-peeled', 1.6, 0.016, 'slats'],
}
export const NATURAL = { tar: '#4a4b4c', concrete: '#8d897f', panel: '#64615c', brick: '#745c51', oldbrick: '#8a6350', painted: '#9a9b9a', rust: '#8d7a6a', steel: '#8b8f93', tread: '#6d6d6f', planks: '#7d6f60', gravel: '#6f6c68', canvas: '#8f8a7c', cloth: '#8f8a7c', sheet: '#8f9392', shutter: '#7b8288' }
const NAMES = Object.keys(PICTURES)
export const layerOf = (name) => { const i = NAMES.indexOf(name); if (i < 0) throw new Error(`There is no surface "${name}". Known: ${NAMES.join(', ')}`); return i }

const lin = (v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }
/** Height of a pressed profile across one repeat, 0 to 1, and how dark its corners are. */
const PROFILE = {
  ribs: (u) => { const f = (u * 8) % 1, k = Math.min(1, Math.max(0, (Math.abs(f - 0.5) - 0.17) / 0.12)); return [1 - k, 1 - 0.45 * (1 - Math.abs(k * 2 - 1)) - 0.22 * k] },
  waves: (u) => { const s = Math.sin(u * Math.PI * 2 * 24) * 0.5 + 0.5; return [s, 0.68 + 0.32 * s] },
  slats: (u) => { const f = (u * 16) % 1; return [Math.min(1, f * 1.25) * (f > 0.9 ? (1 - f) * 10 : 1), f > 0.88 || f < 0.05 ? 0.5 : 1] },
}

const shared = { tPhoto: { value: null }, tDetail: { value: null }, uTile: { value: [] }, uRelief: { value: [] }, uMean: { value: [] }, uWet: { value: 1 }, uSnow: { value: 0 }, uRain: { value: 0 }, uNight: { value: 1 }, uRooms: { value: 1 }, uClock: { value: 0 }, uChest: { value: new THREE.Vector3(0, -99, 0) }, uCut: { value: 1.05 }, uLamp: { value: new THREE.Color('#d8e4f0').multiplyScalar(0.9) }, uRim: { value: new THREE.Color('#7ea6d8') } }
/** Uniforms every material of this file listens to. sky.js writes uWet, uSnow, uNight (street lamps) and uRooms (lit windows), rain.js uRain and uClock. */
export const paintUniforms = shared

const picture = (file) => new Promise((done, fail) => {
  const t = loadTexture(REAL + file), from = performance.now()
  const look = () => { const i = t.image; if (i && (i.naturalWidth || i.width) > 4 && i.complete !== false) done(i); else if (performance.now() - from > 15000) fail(new Error(`The picture ${file} did not arrive.`)); else requestAnimationFrame(look) }
  look()
})

/** Loads the pictures. Await it in setup before anything is drawn. */
export async function loadPaint(ctx) {
  const size = ctx.renderer.touch ? 256 : 512, n = NAMES.length, bytes = size * size * 4
  const colour = new Uint8Array(bytes * n), detail = new Uint8Array(bytes * n)
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = size
  const pen = canvas.getContext('2d', { willReadFrequently: true })
  const read = (img) => { pen.clearRect(0, 0, size, size); pen.drawImage(img, 0, 0, size, size); return pen.getImageData(0, 0, size, size).data }
  const files = [...new Set(NAMES.map((k) => PICTURES[k][0]))], got = new Map()
  await Promise.all(files.flatMap((f) => ['c', 'm'].map(async (k) => got.set(`${f}-${k}`, await picture(`${f}-${k}.webp`)))))
  const pixels = new Map()
  const data = (key) => { if (!pixels.has(key)) pixels.set(key, read(got.get(key))); return pixels.get(key) }
  NAMES.forEach((name, i) => {
    const [file, tile, relief, change] = PICTURES[name], c = data(`${file}-c`), m = data(`${file}-m`), at = i * bytes, sum = [0, 0, 0]
    let count = 0
    for (let p = 0; p < bytes; p += 4) {
      const x = (p / 4) % size, y = Math.floor(p / 4 / size)
      const [h, dark] = change ? PROFILE[change]((change === 'slats' ? y : x) / size) : [0, 1]
      const r = c[p] * dark, g = c[p + 1] * dark, b = c[p + 2] * dark, hi = Math.max(r, g, b), sat = hi > 0 ? (hi - Math.min(r, g, b)) / hi : 0
      // Rust keeps its own colour when the paint around it is tinted.
      const paint = /metal|galvanised|steel/.test(file) ? Math.max(0, Math.min(1, (0.42 - sat) / 0.2)) : 1
      colour[at + p] = r; colour[at + p + 1] = g; colour[at + p + 2] = b; colour[at + p + 3] = paint * 255
      detail[at + p] = m[p]; detail[at + p + 1] = change ? h * 225 + m[p + 1] * 0.1 : m[p + 1]; detail[at + p + 2] = m[p + 2] * dark; detail[at + p + 3] = 255
      if (paint > 0.5 && (p / 4) % 7 === 0) { sum[0] += lin(r); sum[1] += lin(g); sum[2] += lin(b); count++ }
    }
    shared.uTile.value[i] = tile; shared.uRelief.value[i] = relief
    shared.uMean.value[i] = new THREE.Vector3(...sum.map((v) => Math.max(0.02, v / Math.max(1, count))))
  })
  const array = (d, srgb) => {
    const t = new THREE.DataArrayTexture(d, size, size, n)
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter
    t.generateMipmaps = true; t.anisotropy = ctx.renderer.touch ? 4 : 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace
    t.needsUpdate = true
    return t
  }
  shared.tPhoto.value = array(colour, true); shared.tDetail.value = array(detail, false)
}

/** Turns the shapes of a sculpt into one geometry for the photo material. */
export function bake(sculpt) {
  const parts = sculpt.surfaces().map((name) => {
    const g = sculpt.build(name), n = g.getAttribute('position').count, own = name.endsWith('*'), layer = name.startsWith('plain') ? -1 : layerOf(name.replace('*', ''))
    if (!g.getAttribute('aUvw')) g.setAttribute('aUvw', new THREE.BufferAttribute(new Float32Array(n * 3), 3))
    g.setAttribute('aLayer', new THREE.BufferAttribute(new Float32Array(n * 2).map((_, i) => (i % 2 ? (own ? 1 : 0) : layer)), 2))
    return g
  })
  return parts.length === 1 ? parts[0] : join(parts)
}
const same = (like, n) => { for (const T of [Float32Array, Int16Array, Uint16Array, Uint8Array]) if (like instanceof T) return new T(n); throw new Error('A shape with numbers this file does not know') }
function join(parts) {
  const out = new THREE.BufferGeometry(), total = parts.reduce((s, g) => s + g.getAttribute('position').count, 0), index = []
  for (const key of Object.keys(parts[0].attributes)) {
    const a = parts[0].getAttribute(key), all = same(a.array, total * a.itemSize)
    let at = 0
    for (const g of parts) { const b = g.getAttribute(key); all.set(b.array, at); at += b.array.length }
    out.setAttribute(key, new THREE.BufferAttribute(all, a.itemSize, a.normalized))
  }
  let base = 0
  for (const g of parts) { for (const i of g.getIndex().array) index.push(i + base); base += g.getAttribute('position').count; g.dispose() }
  out.setIndex(index); out.computeBoundingSphere()
  return out
}

// ---- The material -----------------------------------------------------------------

const VERT_HEAD = /* glsl */ `
attribute vec3 aUvw; attribute vec3 aMat; attribute vec2 aLayer;
varying vec3 vUvw; varying vec3 vMat; varying vec3 vWPos; varying vec3 vWNor; flat varying float vLayer;`
const VERT_BODY = /* glsl */ `
vUvw = aUvw; vMat = aMat; vLayer = aLayer.x;
#ifdef USE_INSTANCING_COLOR
  vColor.rgb = color.rgb * mix(vec3(1.), instanceColor.rgb, aLayer.y);
#endif
{ vec4 w = vec4(transformed, 1.);
#ifdef USE_INSTANCING
  w = instanceMatrix * w;
#endif
  vWPos = (modelMatrix * w).xyz; vWNor = normalize((vec4(transformedNormal, 0.) * viewMatrix).xyz); }`
export const PHOTO_HEAD = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray tPhoto, tDetail; uniform float uTile[${NAMES.length}], uRelief[${NAMES.length}]; uniform vec3 uMean[${NAMES.length}]; uniform float uWet, uSnow, uRain, uClock;
float hash2(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash2(i), hash2(i + vec2(1., 0.)), f.x), mix(hash2(i + vec2(0., 1.)), hash2(i + vec2(1., 1.)), f.x), f.y); }
// Tilts the normal by the slope of a height, from the change between neighbouring pixels.
vec3 tilt(vec3 n, vec3 pos, float hx, float hy){
  vec3 sx = dFdx(pos), sy = dFdy(pos), r1 = cross(sy, n), r2 = cross(n, sx); float det = dot(sx, r1);
  vec3 t = abs(det) * n - sign(det) * (hx * r1 + hy * r2); float l = dot(t, t); return l > 1e-20 ? t / sqrt(l) : n;
}
vec4 photo(vec2 uv, int layer, vec3 tint, out vec4 more){
  vec4 t = texture(tPhoto, vec3(uv, float(layer))); more = texture(tDetail, vec3(uv, float(layer)));
  return vec4(mix(t.rgb, t.rgb / uMean[layer] * tint, t.a), 1.);
}`
const FRAG_HEAD = /* glsl */ `
varying vec3 vUvw; varying vec3 vMat; varying vec3 vWPos; varying vec3 vWNor; flat varying float vLayer;
uniform vec3 uChest, uRim, uLamp; uniform float uCut;
vec4 gMore = vec4(.5); vec2 gUv = vec2(0.); float gUp = 0., gSnow = 0.; int gLayer = 0; float gPhoto = 0.;`
const FRAG_COLOR = /* glsl */ `
#ifndef USE_SKINNING
// Whatever stands between the camera and the runner opens up in a fine dot pattern.
{ vec3 way = uChest - cameraPosition; float t = dot(vWPos - cameraPosition, way) / dot(way, way);
  if (t > 0. && t < .88) { float d = length(vWPos - cameraPosition - way * t), cut = uCut * (.12 + t); if (d < cut && fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(.06711056, .00583715)))) > smoothstep(cut * .6, cut, d) + .06) discard; } }
#endif
{ vec3 a = abs(cross(dFdx(vUvw), dFdy(vUvw)));
  gUv = a.x > a.y && a.x > a.z ? vUvw.zy : a.y > a.z ? vUvw.xz : vUvw.xy;
  gPhoto = step(-.5, vLayer); gLayer = int(max(vLayer, 0.) + .5); gUv /= uTile[gLayer];
  vec4 more; vec4 t = photo(gUv, gLayer, vColor.rgb, more); gMore = mix(gMore, more, gPhoto);
  diffuseColor.rgb = mix(vColor.rgb, t.rgb * mix(.6, 1., more.b), gPhoto);
  gUp = smoothstep(.35, .9, vWNor.y);
  // Rain darkens what can soak it up, and dirt runs down the sides.
  float soak = uWet * mix(.34, .2, vMat.y);
  diffuseColor.rgb *= 1. - soak * (.55 + .45 * gUp);
  float run = noise2(vec2((vUvw.x + vUvw.z) * 3.1, vUvw.y * .22)); diffuseColor.rgb *= 1. - .3 * gPhoto * (1. - gUp) * smoothstep(.45, .85, run);
#ifndef USE_SKINNING
  // Snow lies on whatever faces the sky.
  gSnow = uSnow * smoothstep(.55, .85, vWNor.y) * smoothstep(.1, .5, noise2(vUvw.xz * 2.3) + .25) * (1. - step(.001, vMat.z)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.56, .61, .68), gSnow * .9);
#endif
}`
const FRAG_ROUGH = /* glsl */ `
float roughnessFactor = clamp(vMat.x * mix(1., .62 + .7 * gMore.r, gPhoto), .05, 1.);
roughnessFactor = mix(roughnessFactor, .2, uWet * gUp * .8); roughnessFactor = mix(roughnessFactor, roughnessFactor * .72, uWet); roughnessFactor = mix(roughnessFactor, .9, gSnow);`
const FRAG_NORMAL = /* glsl */ `
{ float far = 1. - smoothstep(16., 46., vViewPosition.z);
  if (gPhoto > .5 && far > 0.) { float k = uRelief[gLayer] * far; vec4 a = texture(tDetail, vec3(gUv + dFdx(gUv), float(gLayer))), b = texture(tDetail, vec3(gUv + dFdy(gUv), float(gLayer))); normal = tilt(normal, -vViewPosition, (a.g - gMore.g) * k, (b.g - gMore.g) * k); } }`

let made = null
/** The material of everything with photographs on it. One for the whole game. */
export function photoMaterial() {
  if (made) return made
  const m = made = new THREE.MeshStandardMaterial({ vertexColors: true })
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared)
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERT_HEAD}`).replace('#include <project_vertex>', `#include <project_vertex>\n${VERT_BODY}`)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${PHOTO_HEAD}\n${FRAG_HEAD}`)
      .replace('#include <color_fragment>', FRAG_COLOR)
      .replace('#include <roughnessmap_fragment>', FRAG_ROUGH)
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vMat.y;')
      .replace('#include <normal_fragment_maps>', FRAG_NORMAL)
      // Lamps close to wet steel would burn a white hole into the picture.
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(.9));')
      .replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += vColor.rgb * vMat.z * 10. * mix(.1, 1., smoothstep(2.5, 6.2, vViewPosition.z));
#ifndef USE_SKINNING
  // The runner carries a lamp: what he runs toward is easier to read than what stands beside him.
  { vec3 way = uChest - vWPos; float d = length(way); totalEmissiveRadiance += diffuseColor.rgb * uLamp * saturate(dot(vWNor, way / d)) * (1. - smoothstep(5., 34., d)) * (1. - smoothstep(3.6, 5.2, abs(vWPos.x))) * smoothstep(0., 9., -way.z); }
#endif
#ifdef USE_SKINNING
  // Light of the evening sky along the edges of the runner, so he stands out on every ground.
  totalEmissiveRadiance += uRim * pow(1. - saturate(dot(normal, normalize(vViewPosition))), 2.6) * (.35 + .65 * saturate(vWNor.y + .4)) * .8;
  totalEmissiveRadiance += diffuseColor.rgb * (.1 + .3 * saturate(dot(normal, normalize(vViewPosition))));
#endif`)
  }
  m.customProgramCacheKey = () => 'dash-photo'
  return m
}
