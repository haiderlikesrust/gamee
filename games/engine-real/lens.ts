import * as THREE from 'three'
import { Ahead } from '../engine/ahead'
import { setAnisotropy } from '../engine/materials'
import { clamp } from '../engine/math'
import { Pace } from '../engine/pace'
import { drawsAlone, plain, plainPrint, usePlain } from '../engine/plain'
import { paceOf, startPicture } from '../engine/start'
import type { Post, Renderer } from '../engine/render'
import { PROBE_READ, Probes, type BounceOptions } from './probes'
import { CASCADES, extras, LAND_SUN, MoverShadows, SHADOW_AIR } from './shadows'
import { shift, STEADY, TRAIL, views } from './steady'
import { work } from './later'
import { bakeNow, bakeShaders, useRenderer } from './surface'
import { evening, MOODS, type Grade, type RealSky } from './sky'

// The camera. Draws the level in HDR and develops it like a photograph: contact
// shading that only takes the soft light away, light shafts, an eye that adapts,
// a film curve that keeps highlights, a restrained grade, grain, clean edges.
//
// Every opaque material writes into alpha how much of its colour is direct light
// (see light.ts). That is what lets shading leave sunlit walls alone.

const TRI = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
const VERT = /* glsl */ `out vec2 vUv; void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }`
const COMMON = /* glsl */ `
precision highp float; in vec2 vUv; out vec4 o;
uniform vec2 uNF, uTan, uPx, uTick;
float linZ(float d){ return uNF.x * uNF.y / (uNF.y - d * (uNF.y - uNF.x)); }
float noise(vec2 p){ return fract(52.9829189 * fract(dot(p + uTick, vec2(.06711056, .00583715)))); }
`
type Uniforms = Record<string, THREE.IUniform>
const pass = (frag: string, uniforms: Uniforms, blending: THREE.Blending = THREE.NoBlending) =>
  new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: COMMON + frag, uniforms: { uNF: { value: new THREE.Vector2(0.05, 900) }, uTan: { value: new THREE.Vector2(1, 1) }, uPx: { value: new THREE.Vector2() }, uTick: { value: new THREE.Vector2() }, ...uniforms }, blending, depthTest: false, depthWrite: false, toneMapped: false })

// Horizon search in two directions per pixel: how much of the sky can this point see?
const AO = /* glsl */ `
uniform sampler2D tDepth; uniform float uRadius, uSteps;
// How much sky is left between two horizons.
float open(vec2 h, float g, float len){ float h0 = g + max(-acos(h.x) - g, -1.5707963), h1 = g + min(acos(h.y) - g, 1.5707963), cg = cos(g), sg = sin(g); return len * (cg + 2. * h0 * sg - cos(2. * h0 - g) + cg + 2. * h1 * sg - cos(2. * h1 - g)) * .25; }
vec3 at(vec2 uv){ float z = linZ(textureLod(tDepth, uv, 0.).r); return vec3((uv * 2. - 1.) * uTan * z, -z); }
void main(){
  float d = textureLod(tDepth, vUv, 0.).r;
  if (d < .03 || d > .99999) { o = vec4(1., 1., 0., 1.); return; }
  vec3 p = at(vUv), v = normalize(-p);
  vec3 r = at(vUv + vec2(uPx.x, 0.)) - p, l = p - at(vUv - vec2(uPx.x, 0.)), u = at(vUv + vec2(0., uPx.y)) - p, b = p - at(vUv - vec2(0., uPx.y));
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(b.z) ? u : b));
  float turn = noise(gl_FragCoord.xy), jit = noise(gl_FragCoord.yx + 17.3), rad = min(uRadius / (uTan.y * -p.z) * .5, .3), sum = 0., touch = 0.;
  p += n * (.003 - .0012 * p.z);
  for (int s = 0; s < 2; s++) {
    float a = (float(s) + turn) * 1.5707963; vec3 dir = vec3(cos(a), sin(a), 0.);
    vec3 side = normalize(cross(dir, v)), tang = cross(v, side), pn = n - side * dot(n, side); float len = length(pn) + 1e-5, g = sign(dot(pn, tang)) * acos(clamp(dot(pn, v) / len, -1., 1.));
    vec2 h = vec2(cos(g - 1.5707963), cos(g + 1.5707963)), low = h, near = h;
    for (float i = 0.; i < uSteps; i++) {
      float k = (i + jit) / uSteps; vec2 off = vec2(dir.x * uTan.y / uTan.x, dir.y) * rad * k * k;
      off += sign(off) * uPx * .6;
      vec3 w0 = at(vUv - off) - p, w1 = at(vUv + off) - p; float d0 = length(w0), d1 = length(w1); vec2 cut = vec2(dot(w0, v) / d0, dot(w1, v) / d1), dd = vec2(d0 * d0, d1 * d1);
      h = max(h, mix(low, cut, clamp(1. - dd / (uRadius * uRadius), 0., 1.)));
      // The same samples also tell what stands right beside the point: boots, tyres, stones.
      near = max(near, mix(low, cut, clamp(1.15 - dd * 7., 0., 1.)));
    }
    sum += open(h, g, len); touch += open(near, g, len);
  }
  o = vec4(mix(pow(clamp(sum * .5, 0., 1.), 1.45) * mix(1., clamp(touch * .5, 0., 1.), .8), 1., smoothstep(50., 110., -p.z)), clamp(-p.z / 120., 0., 1.), 0., 1.);
}`

const AO_STEPS = 6

// Light that hangs in the air: walks along the view ray and asks the shadow map at every step.
const AIR = /* glsl */ `
uniform sampler2D tDepth; uniform mat4 uCamM; uniform vec3 uSun, uSunC; uniform vec4 uAir; uniform float uSteps;
${SHADOW_AIR}
#ifdef RL_SUNMAP
#define RL_EYE uCamM[3].xyz
${LAND_SUN}
#endif
${PROBE_READ}
// Rooms are dusty: a beam through a window can be seen from the side, in the street it cannot.
float dust(vec3 p){
  if (uRlMin.w <= 0.) return 1.;
  vec3 q = (p - uRlMin.xyz) / uRlSize; if (any(lessThan(q, vec3(0.))) || any(greaterThan(q, vec3(1.)))) return 1.;
  vec4 a = textureLod(uRlProbes, vec3(q.xz, clamp(q.y * uRlRes.y, .5, uRlRes.y - .5) / (4. * uRlRes.y)), 0.);
  return a.a < .2 ? 1. : 1. + 13. * (1. - smoothstep(.06, .4, dot(a.rgb, vec3(.3, .6, .1)) / a.a / uRlFill.x));
}
void main(){
  float z = linZ(textureLod(tDepth, vUv, 0.).r); vec3 ray = vec3((vUv * 2. - 1.) * uTan, -1.); float len = length(ray); ray /= len;
  float far = min(z * len, 55.); vec3 d = mat3(uCamM) * ray, cam = uCamM[3].xyz;
  float g = dot(d, uSun), phase = .06 + .28 * pow(max(g, 0.), 4.) + .9 * pow(max(g, 0.), 24.), sum = 0., last = 0., j = noise(gl_FragCoord.xy);
  for (float i = 0.; i < uSteps; i++) {
    float t = far * pow((i + j) / uSteps, 1.6); vec3 p = cam + d * t;
    float lit = sunAt(p);
#ifdef RL_SUNMAP
    lit = min(lit, rlLandSun(p));
#endif
    if (lit > 0.) lit *= dust(p);
    sum += lit * exp(-max(p.y - uAir.y, 0.) / uAir.z) * (t - last) ; last = t;
  }
  o = vec4(uSunC * phase * min(sum * uAir.x, 3.), clamp(z / 120., 0., 1.));
}`
const BLUR = /* glsl */ `
uniform sampler2D t; uniform vec2 uDir; uniform float uAlpha;
void main(){
  vec4 c = texture(t, vUv), s = c * .2; float w = .2, cz = uAlpha > .5 ? c.a : c.g;
  for (int i = 1; i <= 4; i++) for (int k = -1; k <= 1; k += 2) {
    vec4 q = texture(t, vUv + uDir * float(i * k)); float z = uAlpha > .5 ? q.a : q.g, g = (.18 - float(i) * .032) * exp(-abs(z - cz) * 160. / (cz * 5. + .06));
    s += q * g; w += g;
  }
  o = s / w; if (uAlpha > .5) o.a = cz; else o.g = cz;
}`

// Puts shading, sharp contact shadows and lit air into the picture.
const LIT = /* glsl */ `
uniform sampler2D tScene, tDepth, tAO, tAir; uniform vec3 uSunV; uniform float uAO, uContact, uShafts, uOutline;
vec3 at(vec2 uv){ float z = linZ(textureLod(tDepth, uv, 0.).r); return vec3((uv * 2. - 1.) * uTan * z, -z); }
void main(){
  vec4 c = texture(tScene, vUv); float d = textureLod(tDepth, vUv, 0.).r, z = linZ(d), direct = clamp(c.a, 0., 1.);
  c.rgb = max(c.rgb, 0.);
  if (d > .03 && d < .99999) {
    if (uAO > 0.) {
      // Takes the neighbours of the half size picture that belong to the same surface.
      vec2 px = 1. / vec2(textureSize(tAO, 0)), f = vUv / px - .5, b = floor(f), k = f - b; float s = 0., w = 0., far = clamp(z / 120., 0., 1.);
      for (int i = 0; i < 4; i++) { vec2 q = vec2(i & 1, i >> 1), g = mix(1. - k, k, q); vec2 a = texture(tAO, (b + q + .5) * px).rg; float e = (g.x * g.y + .002) / (1e-3 + abs(a.g - far) * 24. / (far + .02)); s += a.r * e; w += e; }
      float ao = mix(1., s / w, uAO);
      // Deep corners keep a little of the light that bounces around in them.
      vec3 tint = c.rgb / max(max(c.r, max(c.g, c.b)), 1e-4);
      vec3 dark = vec3(ao) + (1. - ao) * ao * .35 * tint;
      c.rgb *= mix(dark, vec3(1.), direct);
      // A trace also dims light that comes in low, where bodies and walls meet the ground.
      c.rgb *= 1. - (1. - smoothstep(0., .55, ao)) * .35 * direct;
    }
    if (uContact > 0. && z < 26. && direct > .02 && direct < .985) {
      vec3 p = at(vUv);
      // Seen at a low angle, millimetres in height are centimetres in depth: the rim of a patch on the road is no obstacle.
      vec4 n = abs(vec4(at(vUv + vec2(uPx.x, 0.)).z, at(vUv - vec2(uPx.x, 0.)).z, at(vUv + vec2(0., uPx.y)).z, at(vUv - vec2(0., uPx.y)).z) + z); float least = z * .0012 + .002 + max(min(n.x, n.y), min(n.z, n.w));
      float len = mix(.16, .5, clamp(z / 12., 0., 1.)), hit = 0., j = noise(gl_FragCoord.xy);
      p += normalize(-p) * z * .0016;
      for (float i = 0.; i < 12.; i++) {
        vec3 q = p + uSunV * len * (i + j + .3) / 12.; vec2 uv = q.xy / -q.z / uTan * .5 + .5; float raw = textureLod(tDepth, uv, 0.).r, g = -q.z - linZ(raw);
        if (raw > .03 && g > least && g < len * .55) { hit = max(hit, 1. - i / 14.); }
      }
      // Leaves and blades of grass are cut out of a picture and stand at 1. On the thin edges between them the search only finds black specks.
      float cut = max(max(texture(tScene, vUv + vec2(uPx.x, 0.)).a, texture(tScene, vUv - vec2(uPx.x, 0.)).a), max(texture(tScene, vUv + vec2(0., uPx.y)).a, texture(tScene, vUv - vec2(0., uPx.y)).a));
      c.rgb *= 1. - hit * direct * uContact * (1. - smoothstep(14., 26., z)) * (1. - smoothstep(.95, .985, cut)) * (1. - smoothstep(.01 + z * .002, .03 + z * .005, max(abs(n.x - n.y), abs(n.z - n.w))));
    }
    if (uOutline > 0.) {
      vec2 e = uPx * 1.2; float s = linZ(texture(tDepth, vUv + vec2(e.x, 0.)).r) + linZ(texture(tDepth, vUv - vec2(e.x, 0.)).r) + linZ(texture(tDepth, vUv + vec2(0., e.y)).r) + linZ(texture(tDepth, vUv - vec2(0., e.y)).r);
      c.rgb *= 1. - .88 * uOutline * smoothstep(.04, .16, (s - 4. * z) / z) * (1. - smoothstep(25., 60., z));
    }
  }
  if (uShafts > 0. && d > .03) c.rgb += texture(tAir, vUv).rgb * uShafts;
  o = vec4(min(c.rgb, vec3(600.)), 1.);
}`

const METER = /* glsl */ `
uniform sampler2D t;
void main(){ vec3 c = vec3(0.); for (int i = 0; i < 4; i++) c += min(texture(t, vUv + (vec2(i & 1, i >> 1) - .5) * uPx).rgb, vec3(30.)); o = vec4(log2(max(dot(c * .25, vec3(.2126, .7152, .0722)), 1e-4)), 0., 0., 1.); }`
const ADAPT = /* glsl */ `
uniform sampler2D tMeter, tOld; uniform vec4 uRange; uniform float uSpeed;
void main(){
  float s = 0., w = 0.;
  // The middle of the picture counts most, the sky at the top least, as in a camera.
  for (int y = 0; y < 9; y++) for (int x = 0; x < 16; x++) { vec2 q = (vec2(x, y) + .5) / vec2(16., 9.) - vec2(.5, .44); float k = exp(-dot(q, q) * 7.) + .06, l = clamp(textureLod(tMeter, (vec2(x, y) + .5) / vec2(16., 9.), 3.).r, -10.4, 3.5); s += l * k; w += k; }
  // A dark room is allowed to look darker than the street: the eye makes up for only part of it.
  float seen = exp2(s / w), want = clamp(uRange.z * pow(clamp(seen / uRange.w, .01, 1.), .11) / seen, uRange.x, uRange.y), old = texelFetch(tOld, ivec2(0), 0).r;
  o = vec4(uSpeed >= 1. || !(old > 0.) ? want : exp2(mix(log2(old), log2(want), uSpeed)), 0., 0., 1.);
}`

const DOWN = /* glsl */ `
uniform sampler2D t; uniform float uFirst, uThreshold;
vec3 s(vec2 d){ vec3 c = min(texture(t, vUv + d * uPx).rgb, vec3(120.)); if (uFirst > .5) { float l = max(c.r, max(c.g, c.b)); c *= l / (l + uThreshold) / (1. + l * .02); } return c; }
void main(){
  vec3 e = s(vec2(0.)), r = e * .25 + (s(vec2(-1., -1.)) + s(vec2(1., -1.)) + s(vec2(-1., 1.)) + s(vec2(1., 1.))) * .09375 + (s(vec2(-2., 0.)) + s(vec2(2., 0.)) + s(vec2(0., -2.)) + s(vec2(0., 2.))) * .09375;
  o = vec4(r, 1.);
}`
const UP = /* glsl */ `
uniform sampler2D t; uniform float uGain;
void main(){
  vec3 r = texture(t, vUv).rgb * .25;
  r += (texture(t, vUv + vec2(uPx.x, 0.)).rgb + texture(t, vUv - vec2(uPx.x, 0.)).rgb + texture(t, vUv + vec2(0., uPx.y)).rgb + texture(t, vUv - vec2(0., uPx.y)).rgb) * .125;
  r += (texture(t, vUv + uPx).rgb + texture(t, vUv - uPx).rgb + texture(t, vUv + vec2(uPx.x, -uPx.y)).rgb + texture(t, vUv + vec2(-uPx.x, uPx.y)).rgb) * .0625;
  o = vec4(r * uGain, 1.);
}`

// Out of focus parts and the smear of a turning head. Only runs when one of them is on.
const FOCUS = /* glsl */ `
uniform sampler2D t, tDepth; uniform vec4 uFocus; uniform mat4 uBack; uniform float uSmear;
float dist(float raw){ return raw < .03 ? linZ(raw / .03) : linZ(raw); }
// Shares of the screen height. The weapon blurs close to the eye and is sharp again at its front end.
float blur(float raw){ float z = dist(raw); if (raw < .03) return uFocus.y * .011 * max(1. - smoothstep(.16, .42, z), .15 * smoothstep(.5, .9, z)); return uFocus.z * clamp(abs(z - uFocus.x) / max(z, .1) - .12, 0., 1.); }
void main(){
  float raw = textureLod(tDepth, vUv, 0.).r, n = noise(gl_FragCoord.xy);
  vec3 c = textureLod(t, vUv, 0.).rgb;
  if (uSmear > 0. && raw > .03) {
    float z = linZ(raw); vec4 q = uBack * vec4((vUv * 2. - 1.) * uTan * z, -z, 1.); vec2 v = (vUv - (q.xy / q.w * .5 + .5)) * uSmear; float l = length(v); v *= min(1., .03 / max(l, 1e-5));
    if (l > .0008) { float w = 1.; for (float i = 0.; i < 8.; i++) { vec2 uv = vUv - v * ((i + n) / 8. - .35); if (textureLod(tDepth, uv, 0.).r < .03) continue; c += textureLod(t, uv, 0.).rgb; w++; } c /= w; }
  }
  if (uFocus.y + uFocus.z > .0005) {
    float r = blur(raw), big = max(uFocus.y * .011, uFocus.z); vec3 s = c; float w = 1.; float aspect = uTan.y / uTan.x;
    for (float i = 0.; i < 28.; i++) {
      float a = i * 2.39996 + n * 6.283, k = sqrt((i + .5) / 28.); vec2 uv = vUv + vec2(cos(a) * aspect, sin(a)) * k * big; float q = textureLod(tDepth, uv, 0.).r, b = blur(q);
      // A sharp thing behind never bleeds into its surroundings, a blurred thing in front does.
      float g = smoothstep(k * big * .75, k * big, dist(q) < dist(raw) ? b : min(b, r));
      s += min(textureLod(t, uv, 0.).rgb, vec3(24.)) * g; w += g;
    }
    c = s / w;
  }
  o = vec4(c, 1.);
}`

/** How many things may have a movement of their own. */
const BOXES = 9
// How far every dot has moved while the shutter was open: with the camera, or with the vehicle whose box it is in. Then how far away it is, and 1 for what stays sharp.
const MOVE = /* glsl */ `
uniform sampler2D tDepth; uniform mat4 uBack, uIn[${BOXES}], uWas[${BOXES}]; uniform float uOwn[${BOXES}], uSmear, uMost; uniform int uCount;
void main(){
  float raw = textureLod(tDepth, vUv, 0.).r; if (raw < .03) { o = vec4(0., 0., linZ(raw / .03), 1.); return; }
  float z = linZ(raw); vec4 p = vec4((vUv * 2. - 1.) * uTan * z, -z, 1.), q = uBack * p;
  for (int i = 0; i < uCount; i++) {
    vec3 l = (uIn[i] * p).xyz; if (max(abs(l.x), max(abs(l.y), abs(l.z))) > 1.) continue;
    if (uOwn[i] > .5) { if (l.y < uOwn[i] - 2.) break; o = vec4(0., 0., z, 1.); return; } // The ground in the box moves like all ground.
    q = uWas[i] * vec4(l, 1.); break;
  }
  vec2 v = q.w > .01 ? (vUv - (q.xy / q.w * .5 + .5)) * uSmear : vec2(0.); float far = length(v * vec2(uTan.x / uTan.y, 1.));
  o = vec4(v * min(1., uMost / max(far, 1e-6)), z, 0.);
}`
// Two kinds of streaks: my own over what lies behind me, and that of a vehicle passing in front of me, which reaches past its outline.
const SMEAR = /* glsl */ `
uniform sampler2D t, tMove; uniform vec4 uRect[${BOXES}]; uniform vec2 uGo[${BOXES}]; uniform int uCount; uniform float uN;
void main(){
  vec4 m = textureLod(tMove, vUv, 0.); vec3 c = textureLod(t, vUv, 0.).rgb; o = vec4(c, 1.); if (m.w > .5) return;
  vec2 as = vec2(uTan.x / uTan.y, 1.), v = m.xy, d = v; float lv = length(v * as), ld = lv;
  for (int i = 0; i < uCount; i++) { vec4 r = uRect[i]; if (vUv.x > r.x && vUv.y > r.y && vUv.x < r.z && vUv.y < r.w) { float l = length(uGo[i] * as); if (l > ld) { d = uGo[i]; ld = l; } } }
  if (ld < .0007) return;
  float n = noise(gl_FragCoord.xy), w = 1.;
  for (float k = 0.; k < uN; k++) {
    vec2 off = (mod(k, 2.) < .5 ? v : d) * ((k + n) / uN - .5), uv = vUv + off; vec4 q = textureLod(tMove, uv, 0.); if (q.w > .5) continue;
    float far = length(off * as), soft = m.z * .02 + .03, front = clamp((m.z - q.z) / soft + 1., 0., 1.), back = clamp((q.z - m.z) / soft + 1., 0., 1.);
    float g = min(1., front * step(far, length(q.xy * as) * .5 + .0004) + back * step(far, lv * .5 + .0004));
    c += textureLod(t, uv, 0.).rgb * g; w += g;
  }
  o = vec4(c / w, 1.);
}`

const FILM = /* glsl */ `
uniform sampler2D tLit, tBloom, tEye; uniform float uBloom, uExposure, uVignette, uSat, uContrast; uniform vec3 uShade, uLight; uniform vec4 uTint; uniform vec3 uLift; uniform float uWound;
// AgX by Troy Sobotka, in the fit by Benjamin Wrensch: bright colours lose colour the way film does.
vec3 film(vec3 c){
  const mat3 I = mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104);
  const mat3 O = mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116);
  vec3 x = clamp((log2(max(I * c, 1e-10)) + 12.47393) / 16.5, 0., 1.), y = x * x, q = y * y;
  x = 15.5 * q * y - 40.14 * q * x + 31.96 * q - 6.868 * y * x + .4298 * y + .1191 * x - .00232;
  float l = dot(x, vec3(.2126, .7152, .0722));
  // Darks lean to the shade colour, brights to the light colour, then contrast around the middle.
  x *= mix(uShade, uLight, smoothstep(.12, .75, l));
  x = pow(max(x, 0.), vec3(1. + uContrast)) * (1. + uContrast * .42);
  l = dot(x, vec3(.2126, .7152, .0722));
  return O * (l + (x - l) * uSat);
}
void main(){
  vec3 c = texture(tLit, vUv).rgb;
  c = c * (1. - uBloom * .35) + texture(tBloom, vUv).rgb * uBloom;
  c = film(c * texelFetch(tEye, ivec2(0), 0).r * uExposure);
  float l = dot(clamp(c, 0., 1.), vec3(.2126, .7152, .0722));
  c += uLift * pow(1. - l, 6.);
  vec2 q = vUv - .5; float v = dot(q, q);
  c *= 1. - uVignette * smoothstep(.1, .62, v);
  // Close to the end the world loses its colour and closes in.
  if (uWound > .004) {
    vec2 e = q * vec2(1., .86); float r = dot(e, e), rim = smoothstep(.03, .42, r);
    c = mix(c, vec3(l) * vec3(1.02, .97, .95), uWound * (.45 + .4 * rim)); c = mix(c, c * vec3(.5, .13, .1) + vec3(.04, .003, .0), uWound * rim * .82);
  }
  // Black shuts the eyes, every other colour is a hit: it takes light and colour from the rim of the picture, the middle stays clear to fight on.
  if (uTint.a > .004 && max(uTint.r, max(uTint.g, uTint.b)) < .004) c *= 1. - min(1., uTint.a * 1.6);
  else if (uTint.a > .004) {
    vec2 e = q * vec2(1., .82); float rim = smoothstep(.1, .4, dot(e, e)) * min(uTint.a * 1.25, 1.); vec3 t = pow(max(uTint.rgb, 0.), vec3(1. / 2.2)); t /= max(max(t.r, t.g), max(t.b, .01));
    c = mix(c, mix(vec3(l), c, .55) * mix(vec3(1.), t, .82) * .62 + t * .035, rim);
  }
  o = vec4(clamp(c, 0., 1.), 1.);
}`

// Smooths what the hardware leaves jagged, sharpens slightly and adds grain. The last step to the screen.
const PRINT = /* glsl */ `
uniform sampler2D t; uniform float uTime, uGrain, uSmooth, uSharp;
float lum(vec3 c){ return dot(c, vec3(.299, .587, .114)); }
float h(uvec2 p, uint s){ uvec3 v = uvec3(p, s) * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; v.y += v.z * v.x; return float(v.x ^ v.y) / 4294967295.; }
void main(){
  vec3 m = texture(t, vUv).rgb, c = m;
  if (uSmooth > 0.) {
    vec3 A = texture(t, vUv + vec2(-.5, -.5) * uPx).rgb, B = texture(t, vUv + vec2(.5, -.5) * uPx).rgb, C = texture(t, vUv + vec2(-.5, .5) * uPx).rgb, D = texture(t, vUv + vec2(.5, .5) * uPx).rgb;
    float a = lum(A), b = lum(B), e = lum(C), d = lum(D), x = lum(m), lo = min(x, min(min(a, b), min(e, d))), hi = max(x, max(max(a, b), max(e, d)));
    if (hi - lo > max(.03, hi * .09)) {
      vec2 v = vec2(-((a + b) - (e + d)), (a + e) - (b + d)); float k = 1. / (min(abs(v.x), abs(v.y)) + max((a + b + e + d) * .03125, .0078)); v = clamp(v * k, -6., 6.) * uPx;
      vec3 p = .5 * (texture(t, vUv + v * (1. / 3. - .5)).rgb + texture(t, vUv + v * (2. / 3. - .5)).rgb), q = p * .5 + .25 * (texture(t, vUv - v * .5).rgb + texture(t, vUv + v * .5).rgb); float y = lum(q);
      c = y < lo || y > hi ? p : q;
    } else c += (m - (A + B + C + D) * .25) * uSharp;
  }
  float l = lum(c), g = h(uvec2(gl_FragCoord.xy), uint(uTime * 1000.)) + h(uvec2(gl_FragCoord.xy), uint(uTime * 1000.) + 1000u) - 1.;
  // Film is quiet in black and white and busy in between.
  c += g * (uGrain * (.35 + 2.6 * l * (1. - l)) + .5 / 255.);
  o = vec4(c, 1.);
}`

/** A moving thing in the motion blur. half and middle are its box, in its own axes. */
export interface BlurBox { object: THREE.Object3D; half: THREE.Vector3; middle: THREE.Vector3; /** The one the player looks at: it stays sharp. */ own: boolean }

export interface RealPost extends Post {
  /** Things with a movement of their own, at most 9. Without any, only the movement of the camera counts. */ boxes: BlurBox[]
  /** Brightest highlight a lamp or the sun may leave on a material, before exposure. 0 is no limit. A car in evening sun looks right at 24. */ glint: number
  /** Smooth edges in the weakest step of quality too. Set it, then call resize() once. */ edges: boolean
  /** Film grain, 0 to 0.1. */ grain: number
  /** Light shafts and lit haze, 1 is the mood's own. */ shafts: number
  /** Thin dark shadows where things touch, 0 to 1. */ contact: number
  /** Smear while turning fast, 0 (off) to 1. */ motionBlur: number
  /** Softness of everything that is not in focus, 0 (off) to 1. Aiming adds its own. */ blur: number
  /** Metres to what is sharp. */ focus: number
  /** How clear the air is, 0 (off) to 1. For a glass: only three tenths of the haze and the shafts stay, and more contrast. Raise it together with the glass. */ glass?: number
  /** Lays the last pictures over the new one, 0 (off) or 1: dots of soft shadows, fades and fine leaves become even tones. For woods and wide land. */ steady?: number
  /** How badly the player is hurt, 0 to 1: colour goes and the rim closes in. The health of a first-person player adds to it by itself. */ wound: number
  /** How far the eye may adapt: 0 is a fixed exposure, 1 the full range of the mood. */ adapt: number
  /** Clean air over open water: 0 leaves the shafts and the dust of the mood, 1 takes them away. A sea with the option clearAir sets it by itself. Default 0. */ clear: number
  /** An exposure that is set by hand, at once and for as long as it stands here (1 to 5 on an evening). 0 leaves it to the eye. For films. Default 0. */ eye: number
}

const LEVELS = 6
const AT = new THREE.Vector3(), TO = new THREE.Vector3(), BOX = new THREE.Matrix4(), NOW = new THREE.Matrix4(), CORNER = new THREE.Vector4()

/** Same outside as Renderer in engine/render.ts. Pass a Renderer instead of an element to take over its canvas. */
export class RealRenderer {
  readonly three: THREE.WebGLRenderer
  readonly canvas: HTMLCanvasElement
  readonly post: RealPost
  quality = 2; scale = 1
  readonly touch: boolean
  readonly software: boolean = false
  get plain() { return this.short !== null }
  width = 1; height = 1; drawCalls = 0; triangles = 0
  onQuality: ((q: number) => void) | null = null
  onLost: (() => void) | null = null
  onRestored: (() => void) | null = null
  readonly probes: Probes
  /** How far the player is aiming down sights, 0 to 1. Read every frame. */
  aiming: () => number = () => 0
  /** How badly the player is hurt, 0 to 1. Read every frame. */
  hurting: () => number = () => 0
  private ache = 0
  /** Exposure limits and colours of the mood. */
  grade: Grade = MOODS.noon.grade
  private sky: RealSky | null = null; private lit = false
  /** The shadow of the sun: reach of its maps, and the shade of the land. */ get shadow() { return this.sky!.shadow }
  private main!: THREE.WebGLRenderTarget; private half: THREE.WebGLRenderTarget[] = []; private air: THREE.WebGLRenderTarget[] = []; private hdr: THREE.WebGLRenderTarget[] = []; private past: THREE.WebGLRenderTarget[] = []; private nth = 0; private kept = false; private shifted = new THREE.Vector2(); private stood = new THREE.Vector3(); private ldr!: THREE.WebGLRenderTarget; private chain: THREE.WebGLRenderTarget[] = []
  /** Brightness of an ordinary street in this mood. */ private normal = 0.1
  private meter: THREE.WebGLRenderTarget; private eyes: THREE.WebGLRenderTarget[]; private cut = 3; private clock = 0
  private quad = new THREE.Mesh(TRI); private stage = new THREE.Scene(); private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  /** Meshes on the layer TRAIL that say where bodies went since the last picture, see steady.ts. */ readonly trails: THREE.Object3D[] = []; private trail: THREE.WebGLRenderTarget | null = null; private ticked = false; private readonly bag = new THREE.Scene()
  private movers: MoverShadows | null = null; private asked = 0
  /** Made when the first vehicle asks for blur of its own. */ private streaks: { move: THREE.ShaderMaterial; smear: THREE.ShaderMaterial; map: THREE.WebGLRenderTarget | null; count: number; was: WeakMap<THREE.Object3D, { m: THREE.Matrix4; n: number }>; eye: THREE.Vector3 } | null = null
  private m; private shadowIn = 0; private pace: Pace
  /** The one step to the screen without a graphics card. */ private short: THREE.ShaderMaterial | null = null
  private was = new THREE.Matrix4(); private tmp = new THREE.Matrix4(); private eye = new THREE.Vector3(); private quit = new AbortController()

  constructor(from: HTMLElement | Renderer) {
    const old = from instanceof Element ? null : from
    this.post = { bloom: 0.55, bloomThreshold: 1.6, ao: 0.95, outline: 0, vignette: 0.22, exposure: 1, saturation: 1, contrast: 0, tint: old?.post.tint ?? new THREE.Vector4(), lift: new THREE.Color(0.004, 0.005, 0.007), grain: 0.016, shafts: 1, contact: 0.8, motionBlur: 0, blur: 0, focus: 12, adapt: 1, wound: 0, boxes: [], glint: 0, edges: false, clear: 0, eye: 0 }
    if (old) { this.canvas = old.canvas; this.three = old.three; this.touch = old.touch; this.software = old.software; this.quality = old.quality; this.scale = old.scale }
    else {
      this.canvas = document.createElement('canvas'); this.canvas.className = 'cg-canvas'; this.canvas.tabIndex = -1; (from as HTMLElement).appendChild(this.canvas)
      try { this.three = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false }) } catch { throw new Error('This browser could not start 3D graphics (WebGL 2). Turn on hardware acceleration or try another browser.') }
      this.touch = matchMedia('(pointer: coarse)').matches
      if (drawsAlone(this.three.getContext())) { this.software = true; this.quality = 0; this.scale = usePlain(this.three) ? 1 : 0.5 } else { const p = startPicture(this.three.getContext(), this.touch); this.quality = p.quality; this.scale = p.scale }
    }
    if (plain.on) this.short = plainPrint(this.post.tint)
    const r = this.three, v = <T>(value: T) => ({ value })
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.toneMapping = THREE.NoToneMapping; r.info.autoReset = false
    setAnisotropy(Math.min(this.quality === 2 ? 8 : 4, r.capabilities.getMaxAnisotropy()))
    this.probes = new Probes(r, () => this.quality)
    const none = v(null)
    this.m = {
      ao: pass(AO, { tDepth: v(null), uRadius: v(1.7), uSteps: v(AO_STEPS) }), air: pass(AIR, { tDepth: v(null), uCamM: v(new THREE.Matrix4()), uSun: v(new THREE.Vector3()), uSunC: v(new THREE.Color()), uAir: v(new THREE.Vector4()), uSteps: v(20), tSun: v(null), uSunM: v([]), uSunK: v([]) }),
      blur: pass(BLUR, { t: v(null), uDir: v(new THREE.Vector2()), uAlpha: v(0) }), lit: pass(LIT, { tScene: v(null), tDepth: v(null), tAO: v(null), tAir: v(null), uSunV: v(new THREE.Vector3()), uAO: v(0), uContact: v(0), uShafts: v(0), uOutline: v(0) }),
      meter: pass(METER, { t: v(null) }), adapt: pass(ADAPT, { tMeter: v(null), tOld: v(null), uRange: v(new THREE.Vector4()), uSpeed: v(1) }), down: pass(DOWN, { t: v(null), uFirst: v(0), uThreshold: v(1) }), up: pass(UP, { t: v(null), uGain: v(1) }, THREE.AdditiveBlending),
      focus: pass(FOCUS, { t: v(null), tDepth: v(null), uFocus: v(new THREE.Vector4()), uBack: v(new THREE.Matrix4()), uSmear: v(0) }),
      steady: pass(STEADY, { tNow: v(null), tOld: v(null), tDepth: v(null), tMove: v(null), uBack: v(new THREE.Matrix4()), uShift: v(new THREE.Vector2()), uKeep: v(new THREE.Vector3(16, 0.055, 4)), uMove: v(0) }),
      film: pass(FILM, { tLit: none, tBloom: v(null), tEye: v(null), uBloom: v(0), uExposure: v(1), uVignette: v(0), uWound: v(0), uSat: v(1), uContrast: v(0), uShade: v(new THREE.Vector3(1, 1, 1)), uLight: v(new THREE.Vector3(1, 1, 1)), uTint: v(this.post.tint), uLift: v(this.post.lift) }),
      print: pass(PRINT, { t: v(null), uTime: v(0), uGrain: v(0), uSmooth: v(1), uSharp: v(0.06) }),
    }
    this.meter = new THREE.WebGLRenderTarget(128, 72, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapNearestFilter, magFilter: THREE.LinearFilter })
    this.eyes = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }))
    this.quad.frustumCulled = false; this.stage.add(this.quad); this.stage.matrixAutoUpdate = false
    const signal = this.quit.signal
    if (!old) {
      this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.onLost?.() }, { signal })
      addEventListener('resize', () => this.resize(), { signal })
    }
    this.canvas.addEventListener('webglcontextrestored', () => { this.probes.dispose(); this.lit = false; this.allocate(); if (!old) this.onRestored?.() }, { signal })
    // Below seven tenths this look falls apart faster than it does without contact shading, so quality goes first.
    this.pace = paceOf(this, 0.7)
    this.resize()
  }

  /** Hands the shaders of the lens to the graphics card at once. It builds them on the side while the level is put together. */
  private warm() {
    const r = this.three, set = (list: THREE.Material[], target: THREE.WebGLRenderTarget | null) => { const s = new THREE.Scene(); for (const m of list) s.add(new THREE.Mesh(TRI, m)); r.setRenderTarget(target); r.compile(s, this.flat) }
    // The air pass waits for the sun's shadow map, which does not exist yet.
    const bakes = new THREE.Scene(); for (const m of bakeShaders()) bakes.add(new THREE.Mesh(TRI, m))
    r.setRenderTarget(this.ldr); useRenderer(r, r.compileAsync(bakes, this.flat))
    set([...Object.values(this.m).filter((m) => m !== this.m.print && m !== this.m.air), ...this.probes.shaders], this.ldr); set([this.m.print], null)
  }

  /** The sky tells the camera about its light. */
  use(sky: RealSky) {
    // Only now: the light of the sky has to be there first, and these would stand in its way.
    if (!this.sky && !this.short) this.warm()
    this.sky = sky; sky.onLight = () => { this.probes.relight(); const k = MOODS[sky.mood]; this.grade = k.grade; this.normal = (k.sky + k.power * 0.35) * 0.16; this.probes.uniforms.uRlFill.value.set(k.sky * 0.6, 0.6, 0.08 + 0.075 * (1 - evening.day), 0); this.cut = 3 }; sky.onLight()
  }
  /** Area and height of the bounce light. */
  bounce(o: BounceOptions) { Object.assign(this.probes.options, o); this.lit = false }

  resize() {
    this.width = Math.max(1, innerWidth); this.height = Math.max(1, innerHeight)
    this.three.setSize(this.width, this.height)
    this.allocate()
  }

  /** Dots of the screen for every dot of the page. A sharp laptop screen has four times the pixels, and the lowest quality cannot pay for them. Phones keep theirs: their screens are small. */
  private get dots() { return this.short ? 0.5 : Math.min(devicePixelRatio || 1, this.touch ? 1.5 : [1, 1.5, 2][this.quality] ?? 2) }

  private allocate() {
    if (this.three.getPixelRatio() !== this.dots) this.three.setPixelRatio(this.dots)
    if (this.streaks) { this.streaks.map?.dispose(); this.streaks.map = null }
    for (const t of [this.main, this.ldr, ...this.half, ...this.air, ...this.hdr, ...this.past, ...this.chain, this.trail]) t?.dispose()
    this.past = []; this.trail = null; this.kept = false
    // Most of the cost is in the pixels, so the lower levels also draw fewer of them. The text on top stays sharp.
    const q = this.quality, pr = Math.min(this.three.getPixelRatio(), q === 2 ? 2 : q === 1 ? 1.5 : 1) * Math.min(this.scale, q || this.short ? 1 : 0.8), w = Math.max(2, Math.round(this.width * pr)), h = Math.max(2, Math.round(this.height * pr))
    if (this.short) { this.main = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, stencilBuffer: false }); this.half = []; this.air = []; this.hdr = []; this.chain = []; this.ldr = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false }); return }
    const depth = new THREE.DepthTexture(w, h, THREE.UnsignedIntType)
    this.main = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: q === 2 ? 4 : q === 1 || this.post.edges ? 2 : 0, depthTexture: depth, stencilBuffer: false })
    const make = (sw: number, sh: number, type: THREE.TextureDataType = THREE.HalfFloatType, format: THREE.PixelFormat = THREE.RGBAFormat) => new THREE.WebGLRenderTarget(Math.max(1, sw | 0), Math.max(1, sh | 0), { type, format, depthBuffer: false, stencilBuffer: false })
    this.half = q > 0 ? [make(w / 2, h / 2, THREE.HalfFloatType, THREE.RGFormat), make(w / 2, h / 2, THREE.HalfFloatType, THREE.RGFormat)] : []
    this.air = q > 0 ? [make(w / 4, h / 4), make(w / 4, h / 4)] : []
    this.hdr = q > 0 ? [make(w, h), make(w, h)] : []
    this.ldr = make(w, h, THREE.UnsignedByteType)
    this.chain = []
    for (let i = 1; i <= LEVELS; i++) this.chain.push(make(w / 2 ** i, h / 2 ** i))
  }

  private draw(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    const t = target ?? null, w = t ? t.width : this.width, h = t ? t.height : this.height, u = material.uniforms
    if (u.uPx && !(material.userData.ownPx)) (u.uPx.value as THREE.Vector2).set(1 / w, 1 / h)
    this.quad.material = material; this.three.setRenderTarget(t); this.three.render(this.stage, this.flat)
  }

  /** Shaders are built again when a game asks for the shade of the land or a limit for highlights, or gives it up. */
  private ask(scene: THREE.Scene) {
    extras.uniforms.uRlGlint.value = this.post.glint || 1e9; extras.ask('RL_GLINT', this.post.glint > 0 || extras.head.includes('RL_SUNMAP'))
    if (extras.change === this.asked) return
    this.asked = extras.change
    const done = new Set<THREE.Material>(), again = (m?: THREE.Material | THREE.Material[]) => { for (const x of Array.isArray(m) ? m : m ? [m] : []) if (!done.has(x)) { done.add(x); x.needsUpdate = true } }
    scene.traverse((o) => { const x = o as THREE.Mesh; again(x.material); again(x.customDepthMaterial) })
    again(this.m.air)
  }

  /** Builds the shaders and lights the level before the first picture. */
  compile(scene: THREE.Scene, camera: THREE.Camera) {
    const r = this.three
    if (this.short) return this.begin(scene, camera)
    bakeNow(); this.ask(scene)
    // The graphics card builds the shaders on the side while the bounce light is worked out.
    r.setRenderTarget(this.main); r.compile(scene, camera)
    this.ensureLight(scene, camera); r.setRenderTarget(this.main); this.rehearse(scene, camera)
    // The one pass that otherwise builds its shader when the player aims for the first time.
    this.draw(this.m.focus, this.hdr[1]!); if (this.post.boxes.length && this.quality > 0) this.streak(this.hdr[0]!, camera as THREE.PerspectiveCamera, 0); r.setRenderTarget(null)
  }
  /** The same ahead of time, for what is in the level so far. */
  begin(scene: THREE.Scene, camera: THREE.Camera) { const r = this.three; if (!this.short) this.ask(scene); r.setRenderTarget(this.main); this.ahead.go(r, scene, camera); r.setRenderTarget(null) }
  private ahead = new Ahead()
  /** One picture of everything, however hidden or far away. Pictures and shapes reach the graphics card while the game loads, not in the first second of a run. */
  private rehearse(scene: THREE.Scene, camera: THREE.Camera) {
    const r = this.three, back: (() => void)[] = [], lit = new Set<THREE.Object3D>()
    scene.traverseVisible((o) => { if ((o as THREE.Light).isLight) lit.add(o) })
    scene.traverse((o) => {
      const lod = o as THREE.LOD
      // One more light would change every shader, so those that are off stay off.
      if ((o as THREE.Light).isLight) { if (!lit.has(o) && o.visible) { o.visible = false; back.push(() => { o.visible = true }) } return }
      if (!o.visible) { o.visible = true; back.push(() => { o.visible = false }) }
      if (o.frustumCulled) { o.frustumCulled = false; back.push(() => { o.frustumCulled = true }) }
      if (lod.isLOD && lod.autoUpdate) { lod.autoUpdate = false; back.push(() => { lod.autoUpdate = true }) }
    })
    r.shadowMap.autoUpdate = true; r.shadowMap.needsUpdate = true
    // A stamp is enough for that. In full size this one picture takes a weak graphics card seconds.
    const t = this.main, w = t.width, h = t.height; t.viewport.set(0, 0, 64, 36); r.setRenderTarget(t)
    try { r.render(scene, camera) } finally { t.viewport.set(0, 0, w, h); r.setRenderTarget(t); for (const f of back) f() }
  }
  private ensureLight(scene: THREE.Scene, camera: THREE.Camera) {
    if (this.lit || !this.sky) return
    this.lit = true; scene.updateMatrixWorld(); this.probes.bake(scene, this.sky, this.eye.setFromMatrixPosition(camera.matrixWorld))
  }
  /** Works out the bounce light again after the level changed. */
  relight(scene: THREE.Scene) { if (this.lit) this.probes.refresh(scene) }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, time: number) {
    const r = this.three, p = this.post, q = this.quality, sky = this.sky, m = this.m, now = performance.now(), dt = Math.min(0.1, (now - this.clock) / 1000)
    this.clock = now; work()
    r.info.reset()
    if (this.short) {
      r.setRenderTarget(this.main); r.autoClear = true; r.render(scene, camera); r.autoClear = false
      this.drawCalls = r.info.render.calls; this.triangles = r.info.render.triangles
      // An eye that does not adapt: the brightness an ordinary street of this mood gets.
      const s = this.short.uniforms, g = this.grade; this.ache += (clamp(this.hurting()) - this.ache) * Math.min(1, dt * 5)
      s.t!.value = this.main.texture; s.uExposure!.value = p.exposure * clamp(g.key / this.normal, g.exposure[0], g.exposure[1]) * 0.9; s.uVignette!.value = p.vignette; s.uSat!.value = p.saturation * g.saturation; s.uWound!.value = Math.max(p.wound, this.ache)
      return this.draw(this.short, null)
    }
    if (sky) { this.ensureLight(scene, camera); this.probes.frame(scene, sky, this.eye.setFromMatrixPosition(camera.matrixWorld)) }
    r.info.reset()
    // Slow machines redraw shadows every second or third frame.
    const every = q > 0 ? 1 : this.software ? 3 : 2, shadows = --this.shadowIn <= 0
    if (shadows) this.shadowIn = every
    r.shadowMap.autoUpdate = every === 1; r.shadowMap.needsUpdate = shadows
    if (shadows) sky?.shadow.plan(sky.sun, camera)
    this.ask(scene); if (sky?.shadow.movers.length) this.movers ??= new MoverShadows(r, () => this.sky)
    if (this.movers) this.movers.eye = camera
    const glass = clamp(p.glass ?? 0), haze = sky?.haze.uRlAir.value, thick = haze?.x ?? 1; if (haze && glass) haze.x = thick * (1 - 0.7 * glass)
    const calm = q > 0 && (p.steady ?? 0) > 0, back = calm ? shift(camera, this.nth++, this.main.width, this.main.height, this.shifted) : null; if (!calm && this.ticked) { this.shifted.set(0, 0); this.kept = false }
    if (calm || this.ticked) for (const x of Object.values(m)) x.uniforms.uTick!.value.set(Math.floor(this.shifted.x * 93000), Math.floor(this.shifted.y * 93000)); this.ticked = calm
    r.setRenderTarget(this.main); r.autoClear = true
    try { r.render(scene, camera) } finally { back?.(); if (haze) haze.x = thick; if (this.movers) this.movers.eye = null }
    if (shadows) { this.drawCalls = r.info.render.calls; this.triangles = r.info.render.triangles }
    r.autoClear = false; r.shadowMap.autoUpdate = false; r.shadowMap.needsUpdate = false

    const tan = Math.tan((camera.fov * Math.PI) / 360) / camera.zoom, depth = this.main.depthTexture
    // While the title is open the picture is shifted sideways, so take the shape from the projection itself.
    const wide = 1 / camera.projectionMatrix.elements[0]!, high = 1 / camera.projectionMatrix.elements[5]!
    for (const x of Object.values(m)) { x.uniforms.uNF!.value.set(camera.near, camera.far); x.uniforms.uTan!.value.set(wide || tan * camera.aspect, high || tan) }
    let lit: THREE.WebGLRenderTarget = this.main
    if (q > 0) {
      const ao = p.ao > 0, map = sky?.shadow.map?.depthTexture, shafts = sky && map ? MOODS[sky.mood].shafts * p.shafts * (1 - 0.92 * p.clear) * (1 - 0.7 * glass) : 0
      if (ao) {
        const [a, b] = this.half as [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget]
        m.ao.uniforms.tDepth!.value = depth; m.ao.uniforms.uSteps!.value = q === 2 ? AO_STEPS : 3; this.draw(m.ao, a); this.blur(a, b, 0)
      }
      if (shafts > 0 && sky) {
        const [a, b] = this.air as [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget], u = m.air.uniforms, air = sky.haze.uRlAir.value
        u.tDepth!.value = depth; u.uCamM!.value.copy(camera.matrixWorld); u.uSun!.value.copy(sky.sunDirection); u.uSunC!.value.copy(sky.sunLight); u.uAir!.value.set(sky.fog.density + 0.006, air.y, air.z, 0); u.uSteps!.value = q === 2 ? 20 : 10; u.tSun!.value = map; u.uSunM!.value = sky.shadow.matrices; u.uSunK!.value = sky.shadow._cascadeData
        this.draw(m.air, a); this.blur(a, b, 1)
      }
      const u = m.lit.uniforms
      u.tScene!.value = this.main.texture; u.tDepth!.value = depth; u.tAO!.value = ao ? this.half[0]!.texture : null; u.tAir!.value = this.air[0]!.texture; u.uAO!.value = ao ? p.ao : 0; u.uShafts!.value = shafts; u.uOutline!.value = p.outline
      u.uContact!.value = sky && q === 2 ? p.contact : 0; if (sky) u.uSunV!.value.copy(sky.sunDirection).transformDirection(camera.matrixWorldInverse)
      lit = this.hdr[0]!; this.draw(m.lit, lit)
      const aim = clamp(this.aiming()), shutter = p.motionBlur * Math.min(1.5, 0.0167 / Math.max(dt, 0.004)), smear = p.boxes.length ? 0 : shutter * 0.6
      this.tmp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      if (calm) {
        if (!this.past.length) this.past = [0, 1].map(() => new THREE.WebGLRenderTarget(this.main.width, this.main.height, { type: THREE.HalfFloatType, depthBuffer: false, stencilBuffer: false }))
        const s = m.steady.uniforms, here = this.eye.setFromMatrixPosition(camera.matrixWorld), jump = this.cut > 2 || here.distanceToSquared(this.stood) > 9; this.stood.copy(here)
        s.tNow!.value = lit.texture; s.tOld!.value = this.past[0]!.texture; s.tDepth!.value = depth; s.uShift!.value.copy(this.shifted); s.uBack!.value.multiplyMatrices(this.was, camera.matrixWorld); s.uKeep!.value.x = this.kept && !jump ? 24 : 0
        const go = this.trails.filter((x) => { for (let o: THREE.Object3D | null = x; o; o = o.parent) if (!o.visible) return false; return true }); s.uMove!.value = go.length ? 1 : 0
        if (go.length) {
          const t = this.trail ??= new THREE.WebGLRenderTarget(Math.ceil(this.main.width / 2), Math.ceil(this.main.height / 2), { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, stencilBuffer: false }), mask = camera.layers.mask, col = r.getClearColor(new THREE.Color()), al = r.getClearAlpha()
          views.uNow.value.copy(this.tmp); views.uWas.value.copy(this.was); this.bag.matrixWorldAutoUpdate = false; this.bag.children = go; camera.layers.set(TRAIL); r.setRenderTarget(t); r.setClearColor(0, 0); r.clear(); try { r.render(this.bag, camera) } finally { this.bag.children = []; camera.layers.mask = mask; r.setClearColor(col, al) }
          s.tMove!.value = t.texture
        }
        this.draw(m.steady, this.past[1]!); this.past.reverse(); this.kept = true; lit = this.past[0]!
      }
      if (p.boxes.length && shutter > 0.01) lit = this.streak(lit, camera, shutter)
      if (aim > 0.01 || p.blur > 0.01 || smear > 0.01) {
        const f = m.focus.uniforms
        f.t!.value = lit.texture; f.tDepth!.value = depth; f.uFocus!.value.set(p.focus, aim, 0.012 * p.blur, 0); f.uSmear!.value = smear; f.uBack!.value.multiplyMatrices(this.was, camera.matrixWorld)
        lit = lit === this.hdr[1] ? this.hdr[0]! : this.hdr[1]!; this.draw(m.focus, lit)
      }
      this.was.copy(this.tmp)
    }
    this.expose(lit, dt)
    const bloom = q > 0 && p.bloom > 0
    if (bloom) this.glow(lit)
    const f = m.film.uniforms, g = this.grade
    f.tLit!.value = lit.texture; f.tBloom!.value = this.chain[0]!.texture; f.tEye!.value = this.eyes[0]!.texture
    f.uBloom!.value = bloom ? p.bloom * 0.11 : 0; f.uExposure!.value = p.exposure; f.uVignette!.value = p.vignette; this.ache += (clamp(this.hurting()) - this.ache) * Math.min(1, dt * 5); f.uWound!.value = Math.max(p.wound, this.ache * (0.92 + 0.08 * Math.sin(time * 7))); f.uSat!.value = p.saturation * g.saturation * 1.16; f.uContrast!.value = p.contrast + g.contrast + 0.12 * glass; f.uShade!.value.set(...g.shade); f.uLight!.value.set(...g.light)
    this.draw(m.film, this.ldr)
    const e = m.print.uniforms
    e.t!.value = this.ldr.texture; e.uTime!.value = (time * 7.3) % 1; e.uGrain!.value = p.grain; e.uSmooth!.value = q > 0 ? 1 : 0; e.uSharp!.value = calm ? 0.34 : 0.06; e.uPx!.value.set(1 / this.ldr.width, 1 / this.ldr.height)
    m.print.userData.ownPx = true
    this.draw(m.print, null)
  }

  /** Blur of a picture in which vehicles have a movement of their own. shutter: share of a sixtieth of a second that it is open. */
  private streak(lit: THREE.WebGLRenderTarget, camera: THREE.PerspectiveCamera, shutter: number) {
    const v = <T>(value: T) => ({ value }), many = <T>(f: () => T) => v(Array.from({ length: BOXES }, f)), to = this.hdr[1]!
    const s = (this.streaks ??= {
      move: pass(MOVE, { tDepth: v(null), uBack: v(new THREE.Matrix4()), uIn: many(() => new THREE.Matrix4()), uWas: many(() => new THREE.Matrix4()), uOwn: v(new Array(BOXES).fill(0)), uSmear: v(0), uMost: v(0.025), uCount: v(0) }),
      smear: pass(SMEAR, { t: v(null), tMove: v(null), uRect: many(() => new THREE.Vector4()), uGo: many(() => new THREE.Vector2()), uCount: v(0), uN: v(8) }), map: null, count: 0, was: new WeakMap(), eye: new THREE.Vector3(1e9, 0, 0),
    })
    s.map ??= new THREE.WebGLRenderTarget(to.width, to.height, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, stencilBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })
    const a = s.move.uniforms, b = s.smear.uniforms, wide = 1 / camera.projectionMatrix.elements[0]!, high = 1 / camera.projectionMatrix.elements[5]!
    for (const u of [a, b]) { u.uNF!.value.set(camera.near, camera.far); u.uTan!.value.set(wide, high) }
    // After a cut there is nothing to blur.
    s.count++; if (s.eye.distanceToSquared(AT.setFromMatrixPosition(camera.matrixWorld)) > 144) shutter = 0
    s.eye.copy(AT); let n = 0
    // The own one first: where boxes overlap it counts.
    for (const pass of [true, false]) for (const x of this.post.boxes) {
      if (x.own !== pass || n >= BOXES) continue
      const now = x.object.matrixWorld, old = s.was.get(x.object), jump = !old || old.n !== s.count - 1 || AT.setFromMatrixPosition(old.m).distanceToSquared(TO.setFromMatrixPosition(now)) > 144
      BOX.makeScale(x.half.x, x.half.y, x.half.z).setPosition(x.middle); const was = (a.uWas!.value as THREE.Matrix4[])[n]!.multiplyMatrices(this.was, jump ? now : old.m).multiply(BOX)
      const here = NOW.multiplyMatrices(now, BOX); (a.uIn!.value as THREE.Matrix4[])[n]!.copy(here).invert().multiply(camera.matrixWorld); (a.uOwn!.value as number[])[n] = x.own ? 1 + 0.035 / x.half.y : 0
      here.premultiply(this.tmp)
      // Its place on the screen, and how far its middle has moved there.
      const rect = (b.uRect!.value as THREE.Vector4[])[n]!.set(2, 2, -1, -1), go = (b.uGo!.value as THREE.Vector2[])[n]!.set(0, 0)
      if (!x.own) {
        const we = here.elements, le = was.elements
        if (we[15]! > 0.5 && le[15]! > 0.5) { go.set((we[12]! / we[15]! - le[12]! / le[15]!) / 2, (we[13]! / we[15]! - le[13]! / le[15]!) / 2).multiplyScalar(shutter); const far = Math.hypot((go.x * wide) / high, go.y); go.multiplyScalar(Math.min(1, 0.025 / Math.max(far, 1e-6))) }
        for (let i = 0; i < 8; i++) { const c = CORNER.set(i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1, 1).applyMatrix4(here); if (c.w < 0.05) { rect.set(0, 0, 1, 1); break } const X = c.x / c.w / 2 + 0.5, Y = c.y / c.w / 2 + 0.5; rect.set(Math.min(rect.x, X), Math.min(rect.y, Y), Math.max(rect.z, X), Math.max(rect.w, Y)) }
        const ex = Math.abs(go.x) / 2 + 0.001, ey = Math.abs(go.y) / 2 + 0.001; rect.x -= ex; rect.z += ex; rect.y -= ey; rect.w += ey
      }
      if (old) { old.m.copy(now); old.n = s.count } else s.was.set(x.object, { m: now.clone(), n: s.count })
      n++
    }
    a.tDepth!.value = this.main.depthTexture; a.uBack!.value.multiplyMatrices(this.was, camera.matrixWorld); a.uSmear!.value = shutter; a.uCount!.value = b.uCount!.value = n
    b.t!.value = lit.texture; b.tMove!.value = s.map.texture; b.uN!.value = this.quality === 2 ? 18 : 9
    this.draw(s.move, s.map); this.draw(s.smear, to)
    return to
  }

  private blur(a: THREE.WebGLRenderTarget, b: THREE.WebGLRenderTarget, alpha: number) {
    const u = this.m.blur.uniforms; u.uAlpha!.value = alpha
    u.t!.value = a.texture; u.uDir!.value.set(1.3 / a.width, 0); this.draw(this.m.blur, b)
    u.t!.value = b.texture; u.uDir!.value.set(0, 1.3 / a.height); this.draw(this.m.blur, a)
  }

  /** Measures the picture and lets the eye follow slowly: quick into the light, slower into the dark. */
  private expose(lit: THREE.WebGLRenderTarget, dt: number) {
    const m = this.m, g = this.grade, u = m.adapt.uniforms, mid = Math.sqrt(g.exposure[0] * g.exposure[1]), k = this.post.adapt
    m.meter.uniforms.t!.value = lit.texture; this.draw(m.meter, this.meter)
    u.tMeter!.value = this.meter.texture; u.tOld!.value = this.eyes[0]!.texture
    u.uRange!.value.set(mid * (g.exposure[0] / mid) ** k, mid * (g.exposure[1] / mid) ** k, g.key, this.normal); u.uSpeed!.value = this.cut > 0 ? 1 : 1 - Math.exp(-dt * 1.7)
    if (this.cut > 0) this.cut--
    if (this.post.eye > 0) { u.uRange!.value.set(this.post.eye, this.post.eye, g.key, this.normal); u.uSpeed!.value = 1 }
    this.draw(m.adapt, this.eyes[1]!); this.eyes.reverse()
  }

  /** A cut in a film: the eye has the exposure of the next picture at once and does not swim there. Call it before that picture is drawn. */
  cutTo() { this.cut = Math.max(this.cut, 2) }

  private glow(lit: THREE.WebGLRenderTarget) {
    const d = this.m.down, up = this.m.up
    d.userData.ownPx = up.userData.ownPx = true
    let src = lit
    for (let i = 0; i < this.chain.length; i++) { const dst = this.chain[i]!, u = d.uniforms; u.t!.value = src.texture; u.uPx!.value.set(1 / src.width, 1 / src.height); u.uFirst!.value = i ? 0 : 1; u.uThreshold!.value = Math.max(0.05, this.post.bloomThreshold); this.draw(d, dst); src = dst }
    for (let i = this.chain.length - 1; i > 0; i--) { const s = this.chain[i]!, u = up.uniforms; u.t!.value = s.texture; u.uPx!.value.set(1 / s.width, 1 / s.height); u.uGain!.value = 0.75; this.draw(up, this.chain[i - 1]!) }
  }

  /** Called once per frame with the real frame time and the time spent in scripts, in milliseconds. */
  adapt(frame: number, script: number, calm = true) {
    const p = this.pace, what = p.step(frame, script, calm)
    if (!what) return
    this.scale = p.scale
    if (what === 'quality') this.setQuality(p.quality); else this.allocate()
  }

  /** The player picks the quality. Null leaves it to the computer again. */
  choose(q: number | null) { this.pace.hold(q); if (q !== null) { this.scale = this.pace.scale = 1; this.setQuality(q) } }
  /** What to start with next time. */
  get picture() { const p = this.pace; return { quality: this.quality, scale: this.scale, ...(p.most < 2 && { most: p.most }), ...(p.held && { chosen: true }) } }

  setQuality(q: number) { this.quality = this.pace.quality = clamp(Math.round(q), 0, 2); this.shadowIn = 0; this.onQuality?.(this.quality); this.allocate() }

  /** Low-resolution copy of the current frame, for tests: mean and spread of brightness. */
  sample(): { mean: number; spread: number } {
    const w = 32, h = 18, t = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false }), px = new Uint8Array(w * h * 4)
    this.draw(this.short ?? this.m.film, t); this.three.readRenderTargetPixels(t, 0, 0, w, h, px); this.three.setRenderTarget(null); t.dispose()
    let sum = 0, sq = 0
    for (let i = 0; i < px.length; i += 4) { const l = (px[i]! + px[i + 1]! + px[i + 2]!) / 3; sum += l; sq += l * l }
    const n = w * h, mean = sum / n
    return { mean, spread: Math.sqrt(Math.max(0, sq / n - mean * mean)) }
  }
}

export { CASCADES }
