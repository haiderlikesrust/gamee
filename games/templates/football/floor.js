import { THREE, wetFloor } from '@ploot/engine'

// The grass: mown in stripes, with white lines, worn in front of the goals. And the ball, and the marks on the ground.

const PAINT = /* glsl */ `
  vec2 q = abs(at), half_ = uField.xy; float round_ = 6., aa = max(length(fwidth(at)), .004); vec2 k = max(q - (half_ - round_), 0.); float rim = min(half_.x - q.x, half_.y - q.y); if (k.x > 0. && k.y > 0.) rim = round_ - length(k);
  #define LINE(d, w) (1. - smoothstep((w) - aa, (w) + aa, abs(d)))
  float fine = fNoise(at * 34.) * .55 + fNoise(at * 71.) * .45, patchy = fNoise(at * .55) * .6 + fNoise(at * 1.9) * .4;
  // Every stripe lies the other way, so it takes the light in another way.
  float bands = half_.y / 6.5, stripe = smoothstep(-.03, .03, sin(at.y * 3.14159265 / (half_.y / 6.))), across = smoothstep(-.02, .02, sin(at.x * 3.14159265 / (half_.x / 4.)));
  c *= .72 + .34 * stripe + .09 * across; c *= .80 + .40 * mix(.5, fine, 1. / (1. + aa * 14.)); c = mix(c, c * vec3(1.18, 1.06, .72), patchy * .32);
  // Where everybody turns and the keepers stand, earth looks through.
  vec2 g = vec2(q.x, half_.y - q.y); float worn = exp(-dot(vec2(g.x * .42, (g.y - 1.1) * .8), vec2(g.x * .42, (g.y - 1.1) * .8))) * .75 + exp(-dot(at, at) * .5) * .3 + exp(-dot(vec2(g.x, g.y - 6.5), vec2(g.x, g.y - 6.5)) * 1.6) * .35;
  worn *= smoothstep(.25, .75, fNoise(at * 2.7) * .6 + fNoise(at * 9.) * .4); c = mix(c, vec3(.105, .085, .05) * (.7 + .6 * fine), clamp(worn, 0., .62));
  float r = length(at), box = max(g.x - 7.4, g.y - 6.5), w = .055;
  float white = LINE(at.y, w); white = max(white, LINE(r - 4.5, w)); white = max(white, 1. - smoothstep(.13, .13 + aa, r)); white = max(white, LINE(rim - .16, w) * step(.02, rim));
  white = max(white, LINE(box, w) * step(0., g.y)); white = max(white, 1. - smoothstep(.1, .1 + aa, length(g - vec2(0., 6.5) + vec2(0., 0.)) ) * step(0., 1.));
  white = max(white, LINE(length(vec2(at.x, g.y - 6.5)) - 2.6, w) * step(6.5, g.y));
  white *= .72 + .28 * smoothstep(.2, .55, fine * .6 + patchy * .4) ; // On snow the lines are red, as they are on real pitches in winter.
  c = mix(c, mix(vec3(.62, .64, .60), vec3(.5, .035, .025), smoothstep(.2, .7, uReal.z)), white * .88 * smoothstep(-.1, -.02, -(-rim)));
  if (rim < 0. && (g.y > -.02 || q.x > 3.05)) { c = vec3(.028, .030, .033) * (.8 + .4 * patchy); }
  // The boards throw a little of their light on the grass.
  glow = mix(uHome, uAway, smoothstep(-9., 9., at.y)) * .012 * exp(-max(rim, 0.) * .7) * step(0., rim); glow = mix(glow, uBlink.rgb * .06, uBlink.a * exp(-max(rim, 0.) * .2));
  shiny = 0.;
`
const SIMPLE = /* glsl */ `
  vec2 q = abs(at), g = vec2(q.x, uField.y - q.y); float w = .06 + .5 * max(fwidth(at.x), fwidth(at.y)), rim = min(uField.x - q.x, g.y), box = max(g.x - 7.4, g.y - 6.5);
  c *= sin(at.y * 3.14159 / (uField.y / 6.)) > 0. ? 1.05 : .82; if (abs(at.y) < w || abs(length(at) - 4.5) < w || abs(box) < w || abs(rim - .16) < w) c = vec3(.6); if (rim < 0.) c = vec3(.03);
`

export function buildFloor(ctx, arena, look) {
  const g = new THREE.PlaneGeometry(arena.HW * 2 + 30, arena.HL * 2 + 30).rotateX(-Math.PI / 2)
  return wetFloor(ctx, {
    geometry: g, surface: 'grass', look: { tint: '#3d5f2c', dirt: 0, wear: 0, scale: 0.8 }, wet: 0, paint: PAINT, simple: SIMPLE,
    head: 'uniform vec3 uHome, uAway; uniform vec4 uBlink; uniform vec2 uField;', uniforms: { ...look.uniforms, uField: { value: new THREE.Vector2(arena.HW, arena.HL) } },
  })
}

/** The ball: twelve dark fives and twenty pale sixes with joints between them. */
export function buildBall(ctx, radius) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.38, metalness: 0 }), five = [], G = (1 + Math.sqrt(5)) / 2
  for (const a of [1, -1]) for (const b of [G, -G]) five.push([0, a, b], [a, b, 0], [b, 0, a])
  const list = five.map((v) => { const l = Math.hypot(...v); return `vec3(${v.map((x) => (x / l).toFixed(6)).join(',')})` }).join(',')
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBall;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBall = position;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vBall; const vec3 FIVE[12] = vec3[12](${list}); float bSeam, bFive;
      void panels(vec3 p){
        vec3 a = vec3(-9.), A = vec3(0.), B = vec3(0.), C = vec3(0.);
        for (int i = 0; i < 12; i++) { float d = dot(p, FIVE[i]); if (d > a.x) { a = vec3(d, a.xy); C = B; B = A; A = FIVE[i]; } else if (d > a.y) { a = vec3(a.x, d, a.y); C = B; B = FIVE[i]; } else if (d > a.z) { a.z = d; C = FIVE[i]; } }
        vec3 n = normalize(cross(normalize(A * 2. + C), normalize(A * 2. + B))); if (dot(n, A) < 0.) n = -n; float f = dot(p, n); bFive = step(0., f); bSeam = min(abs(f), bFive > .5 ? 9. : abs(dot(p, normalize(A - B))));
      }`).replace('#include <map_fragment>', `
      vec3 bp = normalize(vBall); panels(bp); float px = length(fwidth(bp)), groove = (1. - smoothstep(.008, .022 + px, bSeam)) / (1. + px * 6.);
      diffuseColor.rgb = mix(mix(vec3(.86, .86, .84), vec3(.045, .05, .06), bFive), vec3(.10), groove * .8);`)
  }
  m.customProgramCacheKey = () => 'football'
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 28, 20), m); mesh.castShadow = true; mesh.receiveShadow = true; mesh.name = 'ball'; ctx.scene.add(mesh)
  return mesh
}

/** Light on the grass: a ring under the figure you steer that fills while you draw back for a shot, a thin one under whoever gets the pass, one where a high ball comes down. */
export function buildMarks(ctx, accent) {
  const make = () => {
    const u = { uTint: { value: new THREE.Color(accent) }, uFill: { value: -1 }, uShow: { value: 0 }, uKind: { value: 0 } }, m = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, toneMapped: false })
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, u)
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position.xz;')
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uTint; uniform float uFill, uShow, uKind; varying vec2 vP;').replace('#include <map_fragment>', `
        float r = length(vP), aa = fwidth(r) + .001, a = atan(vP.x, -vP.y) / 6.2831853 + .5;
        float ring = smoothstep(.70 - aa, .70, r) * (1. - smoothstep(.80, .80 + aa, r)), thin = smoothstep(.74 - aa, .74, r) * (1. - smoothstep(.79, .79 + aa, r)), outer = smoothstep(.86 - aa, .86, r) * (1. - smoothstep(.99, .99 + aa, r));
        float full = step(a, uFill) * step(0., uFill); vec3 hot = mix(vec3(1.), vec3(1., .25, .1), smoothstep(.65, 1., uFill));
        float dash = step(.16, abs(fract(a * 6.) - .5)); float body = uKind < .5 ? ring + (1. - smoothstep(0., .8, r)) * .16 : uKind < 1.5 ? thin * dash * .8 : thin + (1. - smoothstep(.07, .07 + aa, r));
        diffuseColor.rgb = mix(uTint, hot, outer * full) * 1.25; diffuseColor.a = clamp(max(body, outer * (uFill >= 0. ? mix(.18, 1., full) : 0.)), 0., 1.) * uShow;`)
    }
    m.customProgramCacheKey = () => 'grassmark'
    const x = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), m); x.renderOrder = 3; x.userData.noBounce = true; x.frustumCulled = false; x.visible = false; ctx.scene.add(x)
    return { mesh: x, u, at(px, pz, size, show) { x.visible = show > 0.01; x.position.set(px, 0.025, pz); x.scale.setScalar(size); u.uShow.value = show } }
  }
  const me = make(), to = make(), land = make(); to.u.uKind.value = 1; land.u.uKind.value = 2; land.u.uTint.value.set('#ffffff')
  return { me, to, land, hide() { for (const m of [me, to, land]) m.mesh.visible = false } }
}
