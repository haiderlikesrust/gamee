import * as THREE from 'three'
import type { V3 } from './types'
import { strands } from './coat'

// Antlers: swept tubes that grow out of each other, thick and pearled at the base, grooved along the beam, dark
// below and worn pale at the tips. Everything comes from the trophy number q and a seed, so all screens see the same.
//
//   const g = antlers('red', 0.6, seed, 0, raw.extra.antler)     12 points; g.userData = { points, length }
//   coat.head.add(new THREE.Mesh(g, hornMaterial()))             in the places of the stand, follows the skull

const mix = (a: number, b: number, t: number) => a + (b - a) * t, clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x)), smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t) }
const dice = (seed: number) => { let s = (seed * 7919 + 13) % 2147483647 || 1; return () => (s = (s * 16807) % 2147483647) / 2147483647 }
/** Middle of the stub on the left side of the red deer, when the file does not say it. */
const STUB: V3 = [0.0535, 1.612, 0.9165], WAY = new THREE.Vector3(0.34, 0.9, -0.28).normalize()
type Path = { line: THREE.CatmullRomCurve3; radius: (u: number) => number; rings: number; sides: number; from: number; tip: boolean; flat?: number; root?: { line: THREE.CatmullRomCurve3; u: number; r: number } }

/** Places from the stub: x outwards, y up, z forward. */
const BEAM: readonly V3[] = [[0, 0, 0], [0.030, 0.062, -0.030], [0.092, 0.165, -0.088], [0.180, 0.295, -0.128], [0.262, 0.440, -0.122], [0.306, 0.580, -0.070], [0.302, 0.700, -0.010], [0.268, 0.805, 0.040]]
const TINES: Record<string, { u: number; way: readonly V3[]; r: number }> = {
  brow: { u: 0.045, r: 0.0135, way: [[0.022, 0.020, 0.075], [0.040, 0.050, 0.165], [0.046, 0.115, 0.240], [0.036, 0.200, 0.278]] },
  bez: { u: 0.115, r: 0.0115, way: [[0.034, 0.022, 0.060], [0.066, 0.058, 0.130], [0.082, 0.120, 0.185], [0.080, 0.192, 0.206]] },
  trez: { u: 0.40, r: 0.0128, way: [[0.040, 0.016, 0.055], [0.078, 0.052, 0.122], [0.094, 0.112, 0.172], [0.086, 0.186, 0.196]] },
  crownA: { u: 0.735, r: 0.0125, way: [[0.034, 0.045, -0.020], [0.072, 0.108, -0.046], [0.092, 0.182, -0.050], [0.088, 0.250, -0.030]] },
  crownB: { u: 0.80, r: 0.0115, way: [[-0.030, 0.046, -0.030], [-0.062, 0.104, -0.066], [-0.074, 0.172, -0.076], [-0.062, 0.234, -0.058]] },
  crownC: { u: 0.86, r: 0.0095, way: [[0.012, 0.030, 0.040], [0.030, 0.076, 0.078], [0.036, 0.128, 0.092], [0.030, 0.174, 0.086]] },
  crownD: { u: 0.77, r: 0.0085, way: [[0.050, 0.020, 0.012], [0.094, 0.056, 0.024], [0.116, 0.108, 0.036]] },
}
/** Which points a side has, in the order in which a stag gets them. The end of the beam is one of them. */
const ORDER = ['brow', 'crownA', 'trez', 'bez', 'crownB', 'crownC', 'crownD'] as const

/**
 * Both antlers of an animal, in the places of the stand. q: trophy 0 .. 1 (0.6 = twelve points), level 0 / 1 / 2: about 3,000 / 700 / 120 triangles.
 * userData: points on both sides, length of the longer beam in metres.
 */
export function antlers(kind: 'red' | 'roe' | 'moose', q: number, seed: number, level: 0 | 1 | 2 = 0, stub?: readonly V3[]): THREE.BufferGeometry {
  if (kind !== 'red') throw new Error(`Antlers of ${kind} are not built yet`)
  const at = stub?.length ? ([0, 1, 2].map((k) => stub.reduce((s, c) => s + c[k]!, 0) / stub.length) as unknown as V3) : STUB, P: number[] = [], N: number[] = [], H: number[] = [], C: number[] = [], T: number[] = []; let points = 0, longest = 0
  const all = dice(seed), count = Math.round(mix(2, 7, clamp(q))), size = mix(0.62, 1.06, Math.sqrt(clamp(q))) * mix(0.96, 1.04, all()), spread = mix(0.88, 1.12, all()), thick = mix(0.72, 1.08, clamp(q))
  for (const side of [1, -1]) {
    const rnd = dice(seed * 2 + (side > 0 ? 1 : 0)), wob = (a: number) => (rnd() - 0.5) * 2 * a, paths: Path[] = []
    const pts = BEAM.map(([x, y, z], i) => new THREE.Vector3(x * spread * size + wob(0.006) * (i ? 1 : 0), y * size + wob(0.006) * (i ? 1 : 0), z * size + wob(0.008) * (i ? 1 : 0))); pts[1]!.copy(WAY).multiplyScalar(0.07 * size); const beam = new THREE.CatmullRomCurve3(pts), L = beam.getLength(); longest = Math.max(longest, L)
    const beamR = (u: number) => thick * (mix(0.0232, 0.0150, smooth(0.02, 0.62, u)) + 0.0022 * Math.exp(-(((u - 0.74) / 0.1) ** 2))) * (1 - 0.70 * smooth(0.80, 1, u)) * Math.sqrt(clamp((1 - u) / 0.035)) * mix(0.62, 1, smooth(0, 0.010, u * L)) + 0.0112 * Math.exp(-(((u * L - 0.015) / 0.0072) ** 2))
    paths.push({ line: beam, radius: beamR, rings: [30, 13, 6][level]!, sides: [26, 6, 3][level]!, from: 0, tip: true })
    for (const name of ORDER.slice(0, count - (rnd() < 0.12 && count > 3 ? 1 : 0))) {
      const t = TINES[name]!, u = t.u + wob(0.012), root = beam.getPointAt(u), dir = beam.getTangentAt(u), k = size * mix(0.88, 1.10, rnd()), turn = new THREE.Quaternion().setFromAxisAngle(dir, wob(0.16)), way = t.way.map(([x, y, z]) => new THREE.Vector3(x + wob(0.004), y + wob(0.006), z + wob(0.006)).multiplyScalar(k).applyQuaternion(turn).add(root)), line = new THREE.CatmullRomCurve3([root, ...way]), r0 = Math.min(beamR(u), beamR(0.09)), len = line.getLength()
      // A tine widens into the beam like a branch: its foot starts inside and takes over the beam's skin.
      paths.push({ line, radius: (x) => { const r = t.r * thick * 1.16 * (1 - 0.6 * x ** 1.35) * Math.sqrt(clamp((1 - x) / 0.10)); return r + (r0 * 0.80 - r) * Math.exp(-((x * len / (r0 * 1.15)) ** 2)) }, rings: [17, 6, 3][level]!, sides: [9, 5, 3][level]!, from: u * L, tip: true, root: { line: beam, u, r: r0 } })
    }
    points += paths.length
    const low = WAY.clone().multiplyScalar(-0.013) // sits on the bone, not over it
    for (const p of paths) {
      const o = P.length / 3, frames = p.line.computeFrenetFrames(p.rings, false), c = new THREE.Vector3(), n = new THREE.Vector3(), w = new THREE.Vector3(), len = p.line.getLength()
      let run = 0, last = 0, wide = 0; for (let i = 0; i <= p.rings; i++) {
        const u = p === paths[0] ? (i < 5 && level === 0 ? [0, 0.010, 0.0165, 0.025, 0.05][i]! : mix(level ? 0 : 0.05, 1, level ? i / p.rings : (i - 4) / (p.rings - 4))) : (i / p.rings) ** 1.25, r = p.radius(u); p.line.getPointAt(u, c); const f = Math.min(p.rings, Math.round(u * p.rings)), A = frames.normals[f]!, B = frames.binormals[f]!, slope = (p.radius(Math.min(1, u + 0.01)) - p.radius(Math.max(0, u - 0.01))) / (0.02 * len), tan = frames.tangents[f]!
        for (let j = 0; j <= p.sides; j++) {
          const a = j / p.sides * Math.PI * 2, lump = 1 + (level ? 0 : 0.045 * Math.sin(a * 3 + u * 9 + seed) * (1 - u) + 0.03 * Math.sin(a * 5 - u * 23) + (p === paths[0] ? Math.exp(-(((u * len - 0.015) / 0.007) ** 2)) * (0.10 * Math.sin(a * 9 + seed) + 0.07 * Math.sin(a * 5 + seed * 2.3)) : 0)); n.copy(A).multiplyScalar(Math.cos(a)).addScaledVector(B, Math.sin(a)); w.copy(c).addScaledVector(n, r * lump); n.addScaledVector(tan, -clamp(slope, -1.5, 1.5)).normalize()
          if (p.root) { const s = smooth(1.7, 0.6, u * len / p.root.r); if (s > 0) { const b = p.root.line.getPointAt(p.root.u), d = p.root.line.getTangentAt(p.root.u), k = w.clone().sub(b); k.addScaledVector(d, -k.dot(d)).normalize(); n.lerp(k, s * 0.75).normalize() } }
          P.push((w.x + at[0] + low.x) * side, w.y + at[1] + low.y, w.z + at[2] + low.z); N.push(n.x * side, n.y, n.z)
          // Around and along in metres; worn share of the tip; pearls.
          if (!j) { run += i ? Math.hypot(u * len - last, r - wide) : 0; last = u * len; wide = r } const down = p.from + run; H.push(a / (Math.PI * 2) * Math.max(3, Math.round(r * 2 * Math.PI / 0.016)), down + (p.root ? p.from * 7.7 : 0), p === paths[0] ? smooth(0.86, 1, u) : smooth(0.45, 1, u), (1 - smooth(0.01, 0.30 * L, down)) * (p.root ? (1 - u) ** 2 : 1))
          C.push(p === paths[0] && u < 0.02 ? 1 : 0)
        }
      }
      for (let i = 0; i < p.rings; i++) for (let j = 0; j < p.sides; j++) { const a = o + i * (p.sides + 1) + j, b = a + p.sides + 1, f = side > 0 ? [a, a + 1, b, a + 1, b + 1, b] : [a, b, a + 1, a + 1, b, b + 1]; T.push(...f) }
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('aHorn', new THREE.Float32BufferAttribute(H, 4)); g.setAttribute('aRose', new THREE.Float32BufferAttribute(C, 1)); g.setIndex(T)
  g.userData = { points, length: longest }; g.computeBoundingSphere(); return g
}

/** Horn: grooves along the beam, pearls near the base, dark in the hollows and pale where he rubs it on trees. */
export function hornMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.55 }), map = { value: strands().map }
  m.onBeforeCompile = (s) => {
    s.uniforms.tStrand = map
    s.vertexShader = 'attribute vec4 aHorn; attribute float aRose; varying vec4 vHorn; varying float vRose; varying vec3 vRest;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvHorn = aHorn; vRose = aRose; vRest = position;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', () => /* glsl */ `#include <common>
varying vec4 vHorn; varying float vRose; varying vec3 vRest; uniform sampler2D tStrand; float hornH = 0.;
float hornAt(vec2 p){
  vec4 a = texture2D(tStrand, vec2(p.x * .052, p.y * .16)), b = texture2D(tStrand, vec2(p.x * .125 + .3, p.y * .42 + .1)), c = texture2D(tStrand, vec2(p.x * .085, p.y * 4.2));
  float groove = mix(a.r, b.r, .58), pearl = smoothstep(.05, .85, c.r); return mix(groove, groove * .5 + pearl * .6, clamp(vHorn.w * 1.3 - .08 + vRose, 0., 1.)) * (1. - vHorn.z);
}`).replace('#include <color_fragment>', () => /* glsl */ `#include <color_fragment>
{ hornH = hornAt(vHorn.xy); float worn = vHorn.z, spot = texture2D(tStrand, vHorn.xy * vec2(.021, .11)).g - .5;
  vec3 deep = vec3(.046, .028, .017), high = mix(vec3(.120, .074, .044), vec3(.190, .125, .077), clamp(1. - vHorn.w, 0., 1.)), tip = vec3(.62, .50, .36);
  diffuseColor.rgb = mix(mix(deep, high, smoothstep(.02, .75, hornH)) * (1. + spot * .35), tip, worn * worn * (.9 + spot * .2)); }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(.72, .46, hornH), .30, vHorn.z);')
      .replace('#include <normal_fragment_maps>', () => /* glsl */ `#include <normal_fragment_maps>
{ vec3 p = -vViewPosition, dx = dFdx(p), dy = dFdy(p); float hx = hornAt(vHorn.xy + dFdx(vHorn.xy)) - hornH, hy = hornAt(vHorn.xy + dFdy(vHorn.xy)) - hornH; vec3 r1 = cross(dy, normal), r2 = cross(normal, dx); float det = dot(dx, r1);
  vec3 g = sign(det) * (clamp(hx, -.6, .6) * r1 + clamp(hy, -.6, .6) * r2) * .0015; normal = normalize(max(abs(det), 1e-9) * normal - g); }`)
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= mix(.55, 1., max(hornH, vHorn.z)); reflectedLight.indirectSpecular *= mix(.35, .9, max(hornH, vHorn.z));')
  }
  m.customProgramCacheKey = () => 'beast HORN'; return m
}
