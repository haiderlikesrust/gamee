import { THREE } from '@coinop/engine'
import { CUTS, facetMesh, MOST } from './cuts.js'

// The stones. Light is followed through each cut from facet to facet, so a stone sparkles because
// of its shape and not because of a picture. One material per cut, hundreds of stones per draw call.
//
// A copy says what it looks like with its three colour numbers, see look():
//   red    how much it glows, 0 is a plain stone
//   green  what lies in it: 0 nothing, 1 a band across, 2 a band along, 3 a star
//   blue   brightness, 1 is normal

/** Colour of the light left after one cell of stone. The skin a player owns picks the row: value 1 to 9, all of them different. */
export const SETS = [
  [[0.012, 0.11, 0.86], [0.003, 0.42, 0.11], [0.98, 0.46, 0.012], [0.86, 0.006, 0.03], [0.9, 0.95, 1], [0.36, 0.05, 0.78]],
  // Rose garden: morganite, peridot, topaz, garnet, moonstone, tanzanite.
  [[0.05, 0.42, 0.7], [0.36, 0.62, 0.03], [0.95, 0.27, 0.03], [0.42, 0.004, 0.03], [0.96, 0.82, 0.86], [0.12, 0.05, 0.62]],
  // Deep water: aquamarine, jade, amber, coral, ice, iolite.
  [[0.05, 0.62, 0.72], [0.01, 0.34, 0.2], [0.86, 0.32, 0.01], [0.96, 0.13, 0.07], [0.72, 0.88, 1], [0.08, 0.06, 0.5]],
  // Late harvest: slate blue, olive, honey, rust, champagne, plum.
  [[0.08, 0.2, 0.42], [0.2, 0.3, 0.015], [0.98, 0.6, 0.08], [0.6, 0.09, 0.012], [1, 0.84, 0.6], [0.3, 0.015, 0.2]],
  // First frost: glacier, mint, lemon, rose, snow, lilac.
  [[0.3, 0.66, 0.98], [0.32, 0.86, 0.6], [0.98, 0.9, 0.3], [0.98, 0.34, 0.46], [0.97, 0.98, 1], [0.62, 0.44, 0.98]],
  // Opera night: midnight blue, bottle green, old gold, burgundy, silver, aubergine.
  [[0.006, 0.03, 0.4], [0.004, 0.17, 0.09], [0.6, 0.34, 0.03], [0.32, 0.004, 0.05], [0.62, 0.66, 0.72], [0.17, 0.012, 0.3]],
  // Spice market: turquoise, lime, saffron, chilli, sand, magenta.
  [[0.01, 0.6, 0.56], [0.52, 0.78, 0.02], [1, 0.52, 0.004], [0.98, 0.05, 0.008], [0.98, 0.86, 0.66], [0.82, 0.02, 0.42]],
  // Desert evening: dusk blue, sage, apricot, terracotta, bone, mauve.
  [[0.16, 0.3, 0.62], [0.3, 0.46, 0.26], [0.99, 0.5, 0.2], [0.74, 0.17, 0.08], [0.95, 0.9, 0.78], [0.52, 0.2, 0.44]],
  // Northern light: teal, bright green, pale gold, pink, ice, ultraviolet.
  [[0.01, 0.4, 0.5], [0.05, 0.9, 0.3], [0.9, 0.84, 0.36], [0.96, 0.12, 0.5], [0.78, 0.94, 1], [0.2, 0.04, 0.95]],
  // Smoke and flame: ink, moss, flame, ember, smoke, violet ash.
  [[0.03, 0.1, 0.26], [0.09, 0.2, 0.05], [1, 0.38, 0.01], [0.86, 0.015, 0.01], [0.5, 0.48, 0.46], [0.26, 0.16, 0.36]],
]
/** The same colours for sparks, light and the card, bright enough to be seen on black. */
export const sparkColor = (set, shape) => { const [r, g, b] = SETS[set][shape]; return new THREE.Color(r, g, b).lerp(new THREE.Color(1, 1, 1), 0.12) }

const LIGHT = /* glsl */ `
uniform vec3 uLamp; uniform float uPower, uTime;
/* The room as a stone sees it: a warm lamp, a cold window, a few small lights and a lot of dark. */
vec3 room(vec3 d) {
  float up = clamp(d.y, 0., 1.);
  vec3 c = mix(vec3(.006, .008, .012), vec3(.1, .095, .09), up * up);
  float l = dot(d, uLamp);
  c += vec3(1., .86, .66) * (smoothstep(.9, .94, l) * 4.6 + smoothstep(.45, .95, l) * .3) * uPower;
  float w = dot(d, normalize(vec3(.78, .42, .46)));
  c += vec3(.62, .78, 1.) * smoothstep(.87, .9, w) * 1.9;
  float s = dot(d, normalize(vec3(-.55, .5, .67)));
  c += vec3(1., .9, .75) * smoothstep(.93, .95, s) * 2.2;
  float b = dot(d, normalize(vec3(.2, .62, -.76)));
  c += vec3(.95, .95, 1.) * smoothstep(.95, .965, b) * 2.6;
  /* The dark head of the person looking down. */
  return c * mix(1., .35, smoothstep(.93, .99, dot(d, normalize(cameraPosition))));
}`

const VERT = /* glsl */ `
varying vec3 vP, vN, vEye, vLook, vWorld; varying mat3 vTurn;
void main() {
  mat4 m = modelMatrix * instanceMatrix;
  mat3 t = mat3(normalize(m[0].xyz), normalize(m[1].xyz), normalize(m[2].xyz));
  float size = length(m[0].xyz);
  vec4 w = m * vec4(position, 1.);
  vP = position; vN = normal; vTurn = t; vLook = instanceColor; vWorld = m[3].xyz;
  vEye = (cameraPosition - m[3].xyz) * t / size;
  gl_Position = projectionMatrix * viewMatrix * w;
}`

const FRAG = /* glsl */ `
#define MOST ${MOST}
varying vec3 vP, vN, vEye, vLook, vWorld; varying mat3 vTurn;
uniform vec4 uFacets[MOST]; uniform int uCount, uBounces; uniform vec3 uBody; uniform float uBend, uFire, uGain;
${LIGHT}
float skin(float c, float f0) { float k = 1. - clamp(c, 0., 1.), q = k * k; return f0 + (1. - f0) * q * q * k; }
void main() {
  vec3 d = normalize(vP - vEye), n = normalize(vN), p = vP;
  float f0 = pow((uBend - 1.) / (uBend + 1.), 2.), top = skin(-dot(d, n), f0), left = 1. - top, way = 0.;
  vec3 dull = -log(max(uBody, vec3(.004))) * 1.15, inner = vec3(0.);
  vec3 shine = room(vTurn * reflect(d, n)) * top;
  vec3 r = refract(d, n, 1. / uBend);
  for (int b = 0; b < 5; b++) {
    if (b >= uBounces) break;
    float best = 9.; vec3 bn = vec3(0., 1., 0.);
    for (int i = 0; i < MOST; i++) {
      if (i >= uCount) break;
      vec4 f = uFacets[i]; float k = dot(f.xyz, r);
      if (k > 1e-4) { float t = (f.w - dot(f.xyz, p)) / k; if (t < best) { best = t; bn = f.xyz; } }
    }
    best = max(best, 0.); p += r * best; way += best;
    vec3 o = refract(r, -bn, uBend); float back = 1.;
    if (dot(o, o) > 0.) {
      back = skin(dot(o, bn), f0);
      vec3 od = vTurn * o, seen = room(od);
      /* Red and blue leave at slightly different angles: the fire of the stone. */
      if (uFire > 0.) seen = vec3(room(od + vTurn * bn * uFire).r, seen.g, room(od - vTurn * bn * uFire).b);
      inner += left * (1. - back) * exp(-dull * way) * seen;
    }
    left *= back; r = reflect(r, -bn);
  }
  vec3 glowColor = mix(uBody, vec3(1.), .14);
  inner += left * exp(-dull * way) * vec3(.1, .095, .09);
  /* Some light always spreads inside, so a stone keeps its colour in the dark. */
  vec3 c = inner * uGain + shine + uBody * uGain * (.035 + .05 * smoothstep(.1, .9, n.y));
  float edge = pow(1. - clamp(-dot(d, n), 0., 1.), 2.);
  if (vLook.g > .5) {
    /* A silky band of light on the polished top, the way it lies in a cat's eye or a star sapphire. */
    vec2 q = vP.xz - vEye.xz / vEye.y * (vP.y - .05);
    float slide = sin(uTime * 1.3 + vWorld.x * 1.7 + vWorld.z * 1.1) * .03, band = 0.;
    if (vLook.g < 1.5) band = exp(-pow((q.y + slide) / .042, 2.));
    else if (vLook.g < 2.5) band = exp(-pow((q.x + slide) / .042, 2.));
    else { q += slide * .6; for (int i = 0; i < 3; i++) { float a = float(i) * 1.0472 + .5236; band += exp(-pow((q.x * sin(a) - q.y * cos(a)) / .032, 2.)) * (1. - .4 * length(q)); } band += exp(-dot(q, q) / .012); }
    float pulse = .85 + .15 * sin(uTime * 3.1 + vWorld.x);
    c = c * .5 + mix(glowColor, vec3(1., .97, .9), .5) * band * 1.9 * pulse * step(.2, n.y);
  }
  c = c * vLook.b + (glowColor * .55 + inner * 1.6 + edge * glowColor * 1.4) * vLook.r;
  gl_FragColor = vec4(c, 1.);
}`

/** How bright each cut comes out. Step cuts and clear stones throw back more light than dark ones. */
const GAIN = [1.6, 0.8, 0.95, 1.25, 0.62, 1.7]

/** One material per cut. set is the row of colours, bounces how often light turns back inside. */
export class Gems {
  constructor(ctx, max = 90) {
    this.ctx = ctx
    this.shared = { uLamp: { value: new THREE.Vector3(-0.66, 0.74, -0.12).normalize() }, uPower: { value: ctx.manifest.params.lampPower }, uTime: { value: 0 }, uBounces: { value: ctx.renderer.quality > 1 ? 4 : 3 } }
    this.mats = CUTS.map(({ facets }, i) => new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG,
      uniforms: {
        ...this.shared, uCount: { value: facets.length }, uBody: { value: new THREE.Vector3() }, uBend: { value: i === 4 ? 2.2 : 1.85 }, uFire: { value: i === 4 ? 0.1 : 0.035 }, uGain: { value: GAIN[i] },
        uFacets: { value: Array.from({ length: MOST }, (_, k) => facets[k] ?? new THREE.Vector4()) },
      },
    }))
    this.kinds = CUTS.map(({ facets }, i) => {
      const copies = ctx.copies((s) => s.geometry(facetMesh(facets)), { max, shadow: false })
      for (const m of copies.meshes) m.material = this.mats[i]
      return copies
    })
    this.dress(0)
  }
  /** Picks a row of SETS. 0 is the plain one, every skin gets one of the others. */
  dress(skin) { this.set = skin > 0 ? 1 + ((skin - 1) % (SETS.length - 1)) : 0; this.mats.forEach((m, i) => m.uniforms.uBody.value.fromArray(SETS[this.set][i])) }
  add(shape, at) { const c = this.kinds[shape].add({ at }); look(c); return c }
  update(dt) {
    const t = (this.shared.uTime.value += dt)
    // The lamp hangs on a chain. Its slow swing is what makes every stone on the tray twinkle.
    this.shared.uLamp.value.set(-0.66 + Math.sin(t * 0.43) * 0.075, 0.74, -0.12 + Math.cos(t * 0.31) * 0.06).normalize()
  }
}

const BANDS = { row: 1, col: 2, star: 3 }
/** Sets how one stone looks. */
export function look(copy, { glow = 0, cut = null, bright = 1 } = {}) { copy.color.setRGB(glow, BANDS[cut] ?? 0, bright) }
