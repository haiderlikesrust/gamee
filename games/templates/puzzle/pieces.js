import { THREE } from '@coinop/engine'
import { BRASS, BRIGHT } from './colors.js'
import { look } from './gems.js'

// Everything on the tray that is not a cut gem: opals, brass keys, rough stones, and the settings
// that carry a cat's eye or a star stone. show() gives any piece of the grid its model.

const OPAL = {
  vertexShader: /* glsl */ `varying vec3 vN, vW, vP, vLook; void main() { mat4 m = modelMatrix * instanceMatrix; vec4 w = m * vec4(position, 1.); vW = w.xyz; vP = position; vLook = instanceColor; vN = normalize(mat3(m) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: /* glsl */ `
varying vec3 vN, vW, vP, vLook; uniform float uTime; uniform vec3 uLamp;
vec3 hash(vec3 p) { p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6))); return fract(sin(p) * 43758.5453); }
vec3 hue(float h) { return clamp(abs(fract(h + vec3(0., .667, .333)) * 6. - 3.) - 1., 0., 1.); }
void main() {
  vec3 n = normalize(vN), v = normalize(cameraPosition - vW), l = normalize(uLamp), h = normalize(l + v);
  /* Flakes that each throw back one colour, and only when the light is right for them. */
  vec3 sum = vec3(0.);
  for (int s = 0; s < 2; s++) {
    vec3 p = (vP - v * (.05 + float(s) * .07)) * (6.5 + float(s) * 4.), c = floor(p), f = p - c; float best = 9.; vec3 id = c;
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) { vec3 o = vec3(x, y, z), r = hash(c + o); float d = length(o + r - f); if (d < best) { best = d; id = c + o; } }
    vec3 r = hash(id + 3.); float turn = dot(normalize(r - .5), h) * 2.4 + uTime * (.16 + r.y * .2) + vW.x * .2;
    sum += mix(vec3(1.), hue(r.x * .9 + turn * .35), .86) * pow(.5 + .5 * sin(turn * 6.283), 3.) * (1. - smoothstep(.3, .8, best)) * (s == 0 ? 1.2 : .8);
  }
  float rim = pow(1. - max(dot(n, v), 0.), 2.5), hot = pow(max(dot(n, h), 0.), 180.) * 7. + pow(max(dot(n, h), 0.), 18.) * .22;
  vec3 c = vec3(.3, .34, .42) * (.22 + .5 * max(dot(n, l), 0.)) + sum * .85 + rim * vec3(.35, .5, .75) + hot;
  gl_FragColor = vec4(c * vLook.b + (sum + .5) * vLook.r, 1.);
}` }

const keyModel = (s) => s.group({ scale: 1.2 }, () => {
  const b = { ...BRIGHT, rough: 0.22 }
  s.torus(0.155, 0.045, { at: [0, 0, -0.26], ...b, seg: 26 }); s.torus(0.06, 0.03, { at: [0, 0, -0.045], ...b, seg: 16 })
  s.cylinder(0.042, 0.042, 0.5, { at: [0, 0, 0.17], rot: [Math.PI / 2, 0, 0], ...b, seg: 12 }); s.ball(0.052, { at: [0, 0, 0.42], ...b, seg: 10 })
  s.box([0.17, 0.05, 0.06], { at: [0.1, 0, 0.27], ...b, round: 0.012 }); s.box([0.13, 0.05, 0.06], { at: [0.085, 0, 0.37], ...b, round: 0.012 })
})

/** A lump of grey rock with colour showing through the cracks. */
const roughModel = (hard) => (s) => {
  const g = new THREE.IcosahedronGeometry(0.4, 2), p = g.attributes.position, v = new THREE.Vector3()
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); const n = v.clone().normalize()
    const k = 0.95 + 0.09 * Math.sin(n.x * 3.3 + 1) * Math.cos(n.z * 4.1) + 0.06 * Math.sin(n.y * 5 + n.x * 3)
    p.setXYZ(i, n.x * 0.41 * k, n.y * 0.27 * k, n.z * 0.4 * k)
  }
  g.computeVertexNormals()
  s.geometry(g, { color: '#7a7069', rough: 0.95, shade: 0.6 })
  for (const [x, z, r, t] of [[0.1, 0.06, 0.16, 0.3], [-0.14, 0.02, 0.12, 1.2], [0.04, -0.17, 0.11, 2.1], [-0.05, 0.19, 0.1, 0.8]]) s.geometry(new THREE.OctahedronGeometry(r, 0), { at: [x, 0.2, z], rot: [0.4, t, 0.3], color: '#9b7be0', rough: 0.42, glow: 0.25 })
  if (hard > 1) { for (const r of [0.6, -0.75]) s.torus(0.385, 0.036, { at: [0, 0.03, 0], rot: [Math.PI / 2, r, 0], color: '#8e979f', metal: 0.85, rough: 0.35, seg: 30 }) }
}

/** Brass setting. The points show which way the stone will strike. */
const setting = (points) => (s) => {
  s.torus(0.475, 0.026, { at: [0, 0, 0], ...BRIGHT, seg: 40 })
  for (let i = 0; i < points; i++) {
    const a = (i / points) * Math.PI * 2 + (points === 2 ? 0 : Math.PI / 6), x = Math.cos(a), z = Math.sin(a)
    s.cylinder(0.075, 0.004, 0.13, { at: [x * 0.52, 0.01, z * 0.52], rot: [0, -a, -Math.PI / 2], ...BRIGHT, seg: 8, round: 0.002 })
  }
}

export class Pieces {
  constructor(ctx, gems) {
    this.gems = gems
    this.opals = ctx.copies((s) => s.lathe([[0, -0.2], [0.3, -0.18], [0.42, -0.05], [0.42, 0.02], [0.37, 0.12], [0.27, 0.2], [0.14, 0.245], [0, 0.26]], { seg: 36 }), { max: 64, shadow: false })
    const m = new THREE.ShaderMaterial({ ...OPAL, uniforms: { uTime: gems.shared.uTime, uLamp: gems.shared.uLamp } })
    for (const x of this.opals.meshes) x.material = m
    this.keys = ctx.copies(keyModel, { max: 8 }); this.roughs = [ctx.copies(roughModel(1), { max: 64 }), ctx.copies(roughModel(2), { max: 64 })]
    this.lines = ctx.copies(setting(2), { max: 64 }); this.stars = ctx.copies(setting(6), { max: 64 })
  }
  /** Makes the model of a piece. Returns { copy, ring }, ring is its setting if it has one. */
  show(p, at) {
    if (p.kind === 'gem') { const copy = this.gems.add(p.shape, at); look(copy, { cut: p.cut }); copy.rotation.y = 0; return { copy, ring: this.ring(p, at) } }
    const set = p.kind === 'opal' ? this.opals : p.kind === 'key' ? this.keys : this.roughs[p.hard - 1], copy = set.add({ at })
    if (p.kind === 'opal') look(copy)
    if (p.kind === 'rough') copy.rotation.y = (p.id * 1.7) % 6.28
    return { copy, ring: null }
  }
  /** How bright a piece is: 0 as it lies there, 1 lit up. */
  light(copy, p, glow) {
    if (p.kind === 'gem') look(copy, { glow, cut: p.cut }); else if (p.kind === 'opal') look(copy, { glow: glow * 0.5 }); else copy.color.setScalar(1 + glow * 0.8)
  }
  ring(p, at) {
    if (!p.cut) return null
    const r = (p.cut === 'star' ? this.stars : this.lines).add({ at }); r.rotation.y = p.cut === 'col' ? Math.PI / 2 : 0
    return r
  }
}
