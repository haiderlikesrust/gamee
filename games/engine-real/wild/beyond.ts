import * as THREE from 'three'
import { plain } from '../../engine/plain'
import type { Wood } from './land'

// The wood does not end where the land ends. Behind the last trees that stand there runs one band around everything, and in it
// four rows of trunks and crowns are worked out, each further back and deeper in the mist than the one before. One call, no
// picture, and drawn last, so that it only costs where nothing stands before it.

const IN = 4, HIGH = 34, ROUND = 26
const LOOK = /* glsl */ `
varying vec3 vAt, vOut; varying vec2 vWay; float beyond = 1.;
float byH(float n){ return fract(sin(n * 12.9898) * 43758.5453); }
float byN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); vec4 h = fract(sin(vec4(dot(i, vec2(12.99, 78.23)), dot(i + vec2(1., 0.), vec2(12.99, 78.23)), dot(i + vec2(0., 1.), vec2(12.99, 78.23)), dot(i + 1., vec2(12.99, 78.23)))) * 43758.5453); return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y); }
/** One row of trees. x: along it, y: above its ground, dot: metres one dot covers. How much of the dot it hides, and in c its colour. */
float byRow(float x, float y, float row, float dot1, out vec3 c){
  const float W = 3.1; float cover = 0., cell = floor(x / W); c = vec3(.030, .036, .022); float rag = byN(vec2(x * 1.9 + row * 31., y * 3.1)) - .5, rag2 = byN(vec2(x * 6.5, y * 8. + row * 17.)) - .5;
  for (float k = -1.; k < 1.5; k += 1.) {
    float id = cell + k + row * 57., a = byH(id), b = byH(id + .37), fir = step(.45, byN(vec2(x * .02 + row * 9., row))), at = (cell + k + .5 + (a - .5) * .8) * W, high = mix(20., 28., b), d = abs(x - at - (a - .5) * .05 * y), r = mix(.17, .34, byH(id + .71)) * (1. - .55 * clamp(y / high, 0., 1.)) + .16 * exp(-y * 1.7);
    float trunk = smoothstep(r + dot1, r - dot1, d) * step(y, high), low = mix(6.5, 11., byH(id + .53)), up = (y - low) / (high - low), wide = fir > .5 ? 2.7 * (1. - up) * (.55 + .45 * fract(y * .9 + a)) + rag * 1.5 : 3. * sqrt(max(0., up * (1.02 - up) * 4.)) * (.8 + .5 * rag) ;
    float leaf = smoothstep(-dot1 - .12, dot1 + .12, wide - d + rag2 * .9) * smoothstep(-.02, .06, up) * step(up, 1.) * (fir > .5 ? 1. : smoothstep(-.32, .02, rag2 + rag * .5 + .12));
    vec3 bark = mix(vec3(.085, .068, .052), vec3(.13, .135, .115), step(.5, 1. - fir)) * (.6 + .6 * b) * (.7 + .5 * clamp((x - at) / r, -1., 1.) * .5 + .15), green = fir > .5 ? vec3(.020, .032, .020) * (.7 + .8 * rag + .5) : mix(vec3(.19, .13, .035), vec3(.11, .10, .04), b) * (.7 + rag);
    vec3 mine = mix(bark, green, leaf); float all = max(trunk, leaf); c = mix(c, mine, all / max(max(cover, all), 1e-3)); cover = cover + all * (1. - cover);
  }
  return cover;
}`
/** Colours are what the wood gives back; how bright it is there is asked from the mist. */
const PAINT = /* glsl */ `
{
  vec3 ray = vAt - cameraPosition; float l = length(ray); ray /= l; vec3 o = normalize(vOut), t = vec3(o.z, 0., -o.x); float into = max(dot(ray, o), .22), far = 0., left = 1.; vec2 go = vec2(dot(ray, t), ray.y) / into; vec3 sum = vec3(0.); float back = 0.;
  vec3 day = (uRlNear + uRlFar) * .5; float bright = dot(day, vec3(.3, .6, .1));
  for (int i = 0; i < ROWS; i++) {
    float D = float(i) * 9. + 2. + float(i * i) * 3.; vec2 q = vWay + go * D; float size = fwidth(vWay.x) * (1. + D / l) * .6 + .004; vec3 c; float a;
    if (q.y < 0.) { a = 1.; c = mix(vec3(.050, .045, .026), vec3(.045, .055, .024), byN(q * vec2(.3, 1.) + float(i))); D = max(2., D + q.y / min(go.y, -.001)); }
    else a = byRow(q.x, q.y, float(i), size, c);
    sum += c * a * left; back += (1. + D / into / l) * a * left; left *= 1. - a; if (left < .02) break;
  }
  // What shows between the last row is more wood, too far away to tell apart, up to the crowns.
  { float D = 95.; vec2 q = vWay + go * D; float top = 17. + 7. * byN(vec2(q.x * .22, 3.)) + 3. * byN(vec2(q.x * .9, 8.)), a = 1. - smoothstep(top - 1.5, top + 1.5, q.y); sum += vec3(.045, .05, .032) * (.75 + .5 * byN(vec2(q.x * 1.1, 1.))) * a * left; back += (1. + D / into / l * 1.5) * a * left; left *= 1. - a; }
  if (left > .5) discard;
  beyond = back / (1. - left); diffuseColor.rgb = sum / (1. - left) * bright * 2.2;
}`

/** The band. It stands on the edge of the land, a little inside, round at the corners. */
export function beyond(wood: Wood, rows = 4) {
  if (plain.on) return null
  const half = wood.side / 2 - IN, pos: number[] = [], out: number[] = [], way: number[] = [], idx: number[] = [], P: { x: number; z: number; nx: number; nz: number }[] = [], flat = half - ROUND
  for (let s = 0; s < 4; s++) { const a = (s * Math.PI) / 2, c = Math.cos(a), n = Math.sin(a), put = (x: number, z: number, nx: number, nz: number) => P.push({ x: x * c + z * n, z: z * c - x * n, nx: nx * c + nz * n, nz: nz * c - nx * n }); for (let i = 0; i < 40; i++) put(-flat + (i / 40) * 2 * flat, half, 0, 1); for (let i = 0; i < 10; i++) { const b = (i / 10) * (Math.PI / 2); put(flat + Math.sin(b) * ROUND, flat + Math.cos(b) * ROUND, Math.sin(b), Math.cos(b)) } }
  let long = 0; for (let i = 0; i <= P.length; i++) { const p = P[i % P.length]!, q = P[(i + P.length - 1) % P.length]!; if (i) long += Math.hypot(p.x - q.x, p.z - q.z); const y = wood.height(p.x, p.z); for (const h of [-1.5, HIGH]) { pos.push(p.x, y + h, p.z); out.push(p.nx, 0, p.nz); way.push(long, h) } if (i) { const k = i * 2; idx.push(k - 2, k, k + 1, k - 2, k + 1, k - 1) } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aOut', new THREE.Float32BufferAttribute(out, 3)); g.setAttribute('aWay', new THREE.Float32BufferAttribute(way, 2)); g.setIndex(idx)
  const m = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }); m.defines = { ROWS: rows }
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aOut; attribute vec2 aWay; varying vec3 vAt, vOut; varying vec2 vWay;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position; vOut = aOut; vWay = aWay;')
    // The mist counts the way to the row, not only to the band.
    s.fragmentShader = s.fragmentShader.replace('#include <fog_pars_fragment>', `#include <fog_pars_fragment>\n${LOOK}`).replace('#include <map_fragment>', PAINT).replace('#include <fog_fragment>', '#define vRlRay (vRlRay * beyond)\n#include <fog_fragment>\n#undef vRlRay')
  }
  m.customProgramCacheKey = () => `wildbeyond${rows}`
  const x = new THREE.Mesh(g, m); x.name = 'beyond'; x.renderOrder = 5; x.castShadow = x.receiveShadow = false; x.userData.noBounce = true; return x
}
