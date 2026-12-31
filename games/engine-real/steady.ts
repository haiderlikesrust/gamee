import * as THREE from 'three'

// A steady picture: every picture is taken from a slightly other place inside its pixels, and the last ones are
// laid over the new one where they still fit. Dots of soft shadows, fades and fine leaves become even tones.
//
// Shaders that throw dice for a pixel add TICK to its place, so the dice fall differently in every picture. It is
// read out of the shift of the camera, needs no uniform of its own and is nothing while the picture is not steady.

/** For the fragment shader, with DICE before main. */
export const TICK = 'floor(projectionMatrix[2].xy * 93000.)'
export const DICE = /* glsl */ `
#if !defined( RL_DICE ) && !defined( USE_TRANSMISSION )
#define RL_DICE
uniform mat4 projectionMatrix;
#endif
`
const halton = (i: number, b: number) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b) } return r }
/** Places inside a pixel, -0.5 to 0.5. */
export const PLACES = Array.from({ length: 16 }, (_, i) => [halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5] as const)
/** Shifts what the camera sees by a part of a pixel. Put back what it returns. */
export function shift(camera: THREE.PerspectiveCamera, n: number, w: number, h: number, into: THREE.Vector2) {
  const [x, y] = PLACES[n % PLACES.length]!, e = camera.projectionMatrix.elements, a = e[8]!, b = e[9]!; into.set((x * 2) / w, (y * 2) / h); e[8] = a + into.x; e[9] = b + into.y; camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
  return () => { e[8] = a; e[9] = b; camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert() }
}

/** The view of this picture and of the one before it, without the shift. For the shaders of things that move by themselves. */
export const views = { uNow: { value: new THREE.Matrix4() }, uWas: { value: new THREE.Matrix4() } }
/** Things that move by themselves sit on this layer. They draw how far each dot went: rg = share of the picture, b = metres to the eye, a = 1. */
export const TRAIL = 30
export const TRAIL_FRAG = 'varying vec4 vNow, vWas; void main(){ gl_FragColor = vec4((vNow.xy / vNow.w - vWas.xy / max(vWas.w, .05)) * .5, vNow.w, 1.); }'

/** tNow: this picture, tOld: the steady one before it, alpha is how many pictures are in it. uBack: from this view into the one before. */
export const STEADY = /* glsl */ `
uniform sampler2D tNow, tOld, tDepth, tMove; uniform mat4 uBack; uniform vec2 uShift; uniform vec3 uKeep; uniform float uMove;
vec3 pack(vec3 c){ c = min(c, vec3(400.)); c /= 1. + max(c.r, max(c.g, c.b)) * uKeep.z; return vec3(dot(c, vec3(.25, .5, .25)), dot(c, vec3(.5, 0., -.5)), dot(c, vec3(-.25, .5, -.25))); }
vec3 unpack(vec3 y){ vec3 c = vec3(y.x + y.y - y.z, y.x + y.z, y.x - y.y - y.z); c = max(c, 0.); return c / max(1. - max(c.r, max(c.g, c.b)) * uKeep.z, 1e-3); }
/** Catmull-Rom in five reads: the old picture stays sharp however often it is moved. */
vec4 old(vec2 uv){
  vec2 s = 1. / uPx, p = uv * s, c = floor(p - .5) + .5, f = p - c, w0 = f * (-.5 + f * (1. - .5 * f)), w1 = 1. + f * f * (-2.5 + 1.5 * f), w2 = f * (.5 + f * (2. - 1.5 * f)), w3 = f * f * (-.5 + .5 * f), w = w1 + w2, a = (c - 1.) * uPx, b = (c + w2 / w) * uPx, d = (c + 2.) * uPx;
  vec4 r = texture(tOld, vec2(b.x, a.y)) * w.x * w0.y + texture(tOld, vec2(a.x, b.y)) * w0.x * w.y + texture(tOld, b) * w.x * w.y + texture(tOld, vec2(d.x, b.y)) * w3.x * w.y + texture(tOld, vec2(b.x, d.y)) * w.x * w3.y;
  return max(r / (w.x * w0.y + w0.x * w.y + w.x * w.y + w3.x * w.y + w.x * w3.y), 0.);
}
void main(){
  vec3 m = vec3(0.), q = vec3(0.), now = vec3(0.), lo = vec3(1e9), hi = vec3(-1e9); float ws = 0., near = 1.; vec2 at = vUv;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 o2 = vec2(x, y), uv = vUv + o2 * uPx; vec3 c = pack(textureLod(tNow, uv, 0.).rgb); vec2 e = o2 + uShift * .5 / uPx; float w = exp(-2.2 * dot(e, e)); now += c * w; ws += w; m += c; q += c * c; lo = min(lo, c); hi = max(hi, c);
    float d = textureLod(tDepth, uv, 0.).r; if (d < near) { near = d; at = uv; }
  }
  now /= ws; m /= 9.; vec3 dev = sqrt(max(q / 9. - m * m, 0.));
  float z = linZ(near), bare = 0.; vec2 ndc = at * 2. - 1.; vec4 b = uBack * vec4((ndc + uShift) * uTan * z, -z, 1.); vec2 v = (ndc + uShift - b.xy / b.w) * .5;
  if (uMove > .5) {
    // The way of a mover counts only for dots that belong to it: on it, or hair that stands a little out of it at the same distance.
    vec4 k = textureLod(tMove, at, 0.); vec2 still = v; bool mine = k.a > .5 && k.b < z + .16 + z * .006;
    for (int i = 0; i < 8; i++) {
      vec2 o2 = i < 4 ? (vec2(i & 1, i >> 1) * 2. - 1.) * 4. : (i < 6 ? vec2(float(i) * 2. - 9., 0.) : vec2(0., float(i) * 2. - 13.)) * 20.; vec4 g = textureLod(tMove, vUv + o2 * uPx, 0.); if (g.a < .5) continue;
      if (!mine && i < 4 && abs(g.b - z) < .09 + z * .004) { k = g; mine = true; }
      // Was it in front of this dot a moment ago? Then nothing old belongs here.
      vec4 q2 = textureLod(tMove, vUv - still + g.xy, 0.); if (q2.a > .5 && q2.b < z - .06) bare = 1.;
    }
    if (mine) { v = k.xy; bare = 0.; }
  }
  vec2 uv = vUv - v; float count = 0.; vec3 r = now;
  if (bare < .5 && near > .03 && uKeep.x > 0. && b.w > 0. && uv.x > 0. && uv.y > 0. && uv.x < 1. && uv.y < 1.) {
    vec4 h = old(uv); vec3 p = pack(h.rgb); float speed = length(v / uPx);
    // What does not fit the neighbours of the new picture any more is pulled into their range.
    vec3 wide = dev * mix(1.35, 1., clamp(speed / 4., 0., 1.)) + 1e-4, a = min(m - wide, now), c2 = max(m + wide, now); vec3 half2 = (c2 - a) * .5, mid = (c2 + a) * .5, d = p - mid, u = abs(d / max(half2, 1e-5)); float k = max(u.x, max(u.y, u.z)); if (k > 1.) p = mid + d / k;
    count = min(textureLod(tOld, uv, 0.).a, uKeep.x) * clamp(1.6 - k * .22, .25, 1.); float w = max(1. / (count + 1.), mix(uKeep.y, .12, clamp(speed / 12., 0., 1.)));
    r = mix(p, now, w);
  }
  o = vec4(unpack(r), count + 1.);
}`
