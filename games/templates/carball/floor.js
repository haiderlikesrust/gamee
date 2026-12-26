import { THREE, wetFloor } from '@ploot/engine'
import { PAD } from './pads.js'

// The pitch: wet asphalt with worn paint that mirrors the lights, the fields with fuel on it, and the ring under the ball.

const PAINT = /* glsl */ `
  float grain = fNoise(at * 1.3) * .5 + fNoise(at * 5.1) * .3 + fNoise(at * 19.) * .2, worn = smoothstep(.16, .5, grain), aa = max(length(fwidth(at)), .01);
  vec2 q = abs(at), half_ = uField.xy; float round_ = 24.; vec2 k = max(q - (half_ - round_), 0.); float rim = min(half_.x - q.x, half_.y - q.y); if (k.x > 0. && k.y > 0.) rim = round_ - length(k);
  float e = at.y < 0. ? 0. : 1.; vec3 side = mix(uHome, uAway, e);
  #define LINE(d, w) (1. - smoothstep((w) - aa, (w) + aa, abs(d)))
  float white = LINE(at.y, .22), r = length(at);
  white = max(white, LINE(r - 15., .22)); white = max(white, 1. - smoothstep(.9, .9 + aa, r));
  white = max(white, LINE(rim - 7.6, .18));
  // The space in front of the goals.
  vec2 g = vec2(q.x, half_.y - q.y); float box = max(g.x - 24., g.y - 20.);
  white = max(white, LINE(box, .2) * step(0., g.y)); white = max(white, LINE(length(vec2(at.x, g.y - 20.)) - 9., .18) * step(20., g.y));
  float field = 1. - smoothstep(0., aa, box), stripes = step(.5, fract((at.x + (e - .5) * 2. * at.y) / 5.));
  c = mix(c, side * .16 + c * .35, field * (.62 + .2 * stripes) * worn);
  // Arrows on the way to the other goal, in the colour of the half.
  float lane = abs(q.x - 25.), arrow = abs(fract((g.y + lane * 1.0) / 9.) - .5) * 9.; float on = (1. - smoothstep(.55, .55 + aa, arrow)) * (1. - smoothstep(2.4, 2.4 + aa, lane)) * step(24., g.y) * step(6., q.y);
  c = mix(c, side * .3, on * worn * .75);
  c = mix(c, vec3(.66, .67, .66), white * worn * .9);
  // Rubber where everybody brakes and turns.
  float rubber = smoothstep(.55, .85, fNoise(at * vec2(.11, .05) + 3.)) * smoothstep(.35, .75, fNoise(at * vec2(2.6, .16))); c *= 1. - .4 * rubber; shiny = .9;
  if (rim < 7.) c *= .75;
  // The boards throw some of their light on the ground.
  glow = mix(uHome, uAway, smoothstep(-26., 26., at.y)) * .035 * exp(-max(rim - 5., 0.) * .22) * (.4 + .6 * grain);
  float mouth = exp(-length(vec2(max(q.x - 14., 0.), g.y)) * .16); glow += side * mouth * .05; if (g.y < 0.) c = mix(c, side * .2, .5);
  glow = mix(glow, uBlink.rgb * .12, uBlink.a * exp(-max(rim, 0.) * .07));
`
const SIMPLE = /* glsl */ `
  vec2 q = abs(at); vec3 side = at.y < 0. ? uHome : uAway; float y = uField.y - q.y, w = .13 + .5 * max(fwidth(at.x), fwidth(at.y)), box = max(q.x - 24., y - 20.);
  if (box < 0.) c = mix(c, side, .35); if (abs(length(at) - 15.) < w || q.y < w || (abs(box) < w && y > 0.) || abs(min(uField.x - q.x, y) - 7.6) < w) c = vec3(.62);
  glow = side * .02;
`
/** What the floor mirrors where nothing is drawn twice: boards, goals, crowd and lamps as plain shapes. */
const SEEN = /* glsl */ `
vec3 around(vec3 at, vec3 ray){
  float tx = abs((uField.x * sign(ray.x) - at.x) / (ray.x + 1e-5)), tz = abs((uField.y * sign(ray.z) - at.z) / (ray.z + 1e-5)), t = min(tx, tz); vec3 p = at + ray * t;
  float soft = .12 + t * .012; vec3 side = mix(uHome, uAway, smoothstep(-26., 26., p.z)), c = vec3(.012, .013, .016);
  c += side * .55 * smoothstep(1.9 - soft, 1.9 + soft, p.y) * smoothstep(3.2 + soft, 3.2 - soft, p.y); c += vec3(.26) * smoothstep(soft * 4., 0., abs(p.y - 3.45)) * min(1., .1 / soft);
  if (tz < tx) { float m = smoothstep(soft * 2., 0., abs(max(abs(p.x) - 14., p.y - 9.))); c += side * (m * min(1., .3 / soft) * 2. + .10 * step(abs(p.x), 14.) * step(p.y, 9.)); }
  c += vec3(.05, .046, .044) * smoothstep(3.4, 8., p.y) * smoothstep(34., 20., p.y);
  vec3 h = at + ray * ((29. - at.y) / max(ray.y, .001)); // The lamps hang along the edge of the roof, a round corner like that of the hall, and wet ground draws each of them out into a streak.
  vec2 o = abs(h.xz) - uField.xy - vec2(11.7, 18.7) + 36., k = max(o, 0.); float bank = length(k) + min(max(o.x, o.y), 0.) - 36., way = k.x > 0. && k.y > 0. ? atan(k.y, k.x) * 36. : o.x > o.y ? h.z : h.x;
  c += vec3(.62, .6, .57) * smoothstep(17., 0., abs(bank)) * smoothstep(.25, .85, .5 + .5 * cos(way * .98)) * (.65 + .35 * sin(way * .37));
  c += vec3(.05, .07, .11) * smoothstep(0., -3., bank);
  return c;
}`

export function buildFloor(ctx, arena, look) {
  const g = new THREE.PlaneGeometry(arena.HW * 2 + 14, arena.HL * 2 + 26).rotateX(-Math.PI / 2)
  return wetFloor(ctx, {
    geometry: g, surface: 'asphalt', look: { tint: '#3a3d42', dirt: 0.2, wear: 0.4 }, wet: 0.55, paint: PAINT, simple: SIMPLE, seen: SEEN,
    head: 'uniform vec3 uHome, uAway; uniform vec4 uBlink; uniform vec2 uField;', uniforms: { ...look.uniforms, uField: { value: new THREE.Vector2(arena.HW, arena.HL) } },
  })
}

/** The fields with fuel: a ring let into the ground that glows while there is something in it, and light standing over the big ones. */
export function buildPads(ctx, pads, look) {
  const list = pads.all, plate = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), null, list.length), big = list.filter((p) => p.kind === 'big'), full = new Float32Array(list.length).fill(1), high = new Float32Array(big.length).fill(1)
  const tint = { uTint: look.uniforms.uFuel, uClock: look.uniforms.uClock }
  const ring = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  ring.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, tint)
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aFull; varying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = vec3(position.xz, aFull);')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uTint; uniform float uClock; varying vec3 vP;').replace('#include <map_fragment>', `
      float r = length(vP.xy), aa = fwidth(r), a = atan(vP.x, vP.y) / 6.2831853 + .5, full = step(.999, vP.z);
      float rim = smoothstep(.80 - aa, .80, r) * (1. - smoothstep(.97, .97 + aa, r)), core = 1. - smoothstep(.62, .62 + aa, r), light = smoothstep(.70 - aa, .70, r) * (1. - smoothstep(.77, .77 + aa, r));
      float bars = step(.32, abs(fract(a * 12.) - .5)), pulse = .78 + .22 * sin(uClock * 3.), left = step(a, vP.z);
      vec3 c = vec3(.028, .03, .034) * (rim + core); float lit = light * mix(left * .3, 1., full) + core * full * (.13 + .55 * smoothstep(.22, .0, abs(r - .32)) * bars);
      c += uTint * lit * 2.6 * mix(1., pulse, full); float halo = full * smoothstep(1., .75, r) * .18; c += uTint * halo;
      diffuseColor.rgb = c; diffuseColor.a = clamp(max(max(rim, core) * .92, light) + halo, 0., 1.);`)
  }
  ring.customProgramCacheKey = () => 'fuelring'
  plate.material = ring; plate.geometry.setAttribute('aFull', new THREE.InstancedBufferAttribute(full, 1)); plate.renderOrder = 3; plate.userData.noBounce = true; plate.frustumCulled = false
  const o = new THREE.Object3D(); list.forEach((p, i) => { const s = p.kind === 'big' ? 3 : 1.55; o.position.set(p.x, 0.02, p.z); o.scale.setScalar(s); o.updateMatrix(); plate.setMatrixAt(i, o.matrix) })
  const beam = new THREE.InstancedMesh(new THREE.CylinderGeometry(1.35, 1.75, 5, 28, 1, true).translate(0, 2.5, 0), null, big.length)
  const haze = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false })
  haze.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, tint)
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aFull; varying vec3 vP; varying float vRim;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = vec3(uv, aFull); { vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.); vec3 n = normalize(mat3(instanceMatrix) * vec3(position.x, 0., position.z)); vRim = abs(dot(n, normalize(cameraPosition - w.xyz))); }')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uTint; uniform float uClock; varying vec3 vP; varying float vRim;').replace('#include <map_fragment>', `
      float up = vP.y, wisp = .55 + .45 * sin(vP.x * 37. + sin(up * 6. - uClock * 1.6) * 1.5) * sin(vP.x * 19. - uClock * .8);
      diffuseColor.rgb = uTint * (pow(1. - up, 2.2) * .34 + .55 * smoothstep(.03, 0., abs(fract(up - uClock * .22) - .5) * .5) * (1. - up) * .35) * (.5 + .5 * wisp) * vRim * vRim * step(.999, vP.z);`)
  }
  haze.customProgramCacheKey = () => 'fuelbeam'
  beam.material = haze; beam.geometry.setAttribute('aFull', new THREE.InstancedBufferAttribute(high, 1)); beam.renderOrder = 7; beam.userData.noBounce = true; beam.frustumCulled = false
  big.forEach((p, i) => { o.position.set(p.x, 0, p.z); o.scale.setScalar(1); o.updateMatrix(); beam.setMatrixAt(i, o.matrix) })
  ctx.scene.add(plate, beam)
  return (now) => {
    let moved = false
    list.forEach((p, i) => { const v = p.free > now ? 0.98 * (1 - (p.free - now) / PAD[p.kind].wait) : 1; if (v !== full[i]) { full[i] = v; moved = true; if (p.kind === 'big') high[big.indexOf(p)] = v } })
    if (moved) { plate.geometry.attributes.aFull.needsUpdate = true; beam.geometry.attributes.aFull.needsUpdate = true }
  }
}

/** The ball: hard panels with deep joints, as big as a small car, and a ring on the ground that says where it will come down. */
export function buildBall(ctx, radius, look) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0.02 })
  const five = [], G = (1 + Math.sqrt(5)) / 2
  for (const a of [1, -1]) for (const b of [G, -G]) five.push([0, a, b], [a, b, 0], [b, 0, a])
  const list = five.map((v) => { const l = Math.hypot(...v); return `vec3(${v.map((x) => (x / l).toFixed(6)).join(',')})` }).join(',')
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uBallGlow: look.uniforms.uBallGlow })
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBall;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBall = position;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vBall; uniform vec4 uBallGlow; float bSeam, bFive, bWear, bAway = 0.;
      const vec3 FIVE[12] = vec3[12](${list});
      float bh(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float bn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f); return mix(mix(mix(bh(i), bh(i + vec3(1,0,0)), f.x), mix(bh(i + vec3(0,1,0)), bh(i + vec3(1,1,0)), f.x), f.y), mix(mix(bh(i + vec3(0,0,1)), bh(i + vec3(1,0,1)), f.x), mix(bh(i + vec3(0,1,1)), bh(i + vec3(1,1,1)), f.x), f.y), f.z); }
      /** Distance to the nearest joint of a ball made of twelve fives and twenty sixes. */
      void panels(vec3 p){
        vec3 a = vec3(-9.), A = vec3(0.), B = vec3(0.), C = vec3(0.);
        for (int i = 0; i < 12; i++) { float d = dot(p, FIVE[i]); if (d > a.x) { a = vec3(d, a.xy); C = B; B = A; A = FIVE[i]; } else if (d > a.y) { a = vec3(a.x, d, a.y); C = B; B = FIVE[i]; } else if (d > a.z) { a.z = d; C = FIVE[i]; } }
        vec3 ab = normalize(A - B), ac = normalize(A - C); float cut = dot(p, normalize(A * 2. + B)) , e1 = dot(p, ab);
        // The edge between a five and the six beside it lies a third of the way to the next five.
        vec3 mid = normalize(A + B + C); float five_ = 9.; { vec3 n1 = normalize(cross(cross(A, B), A)); vec3 cAB = normalize(A * 2. + B), cAC = normalize(A * 2. + C); vec3 n = normalize(cross(cAC, cAB)); if (dot(n, A) < 0.) n = -n; five_ = dot(p, n); }
        bFive = step(0., five_); bSeam = min(abs(five_), bFive > .5 ? 9. : abs(e1));
      }`).replace('#include <map_fragment>', `
      vec3 bp = normalize(vBall); panels(bp); bWear = bn(bp * 5.) * .6 + bn(bp * 17.) * .4; float px = length(fwidth(bp)), groove = 1. - smoothstep(.006, .016 + px, bSeam), rim = 1. - smoothstep(.02, .06, bSeam);
      vec3 c = mix(vec3(.60, .60, .585), vec3(.035, .038, .045), bFive); c *= .82 + .3 * bWear; c = mix(c, c * .55 + vec3(.02, .017, .012), smoothstep(.55, .85, bn(bp * 3.1 + 4.)) * .5); c = mix(c, vec3(.012), groove * .92); c *= 1. - rim * .16;
      // From the other end of the hall it is a white dot that has to be found at once, whatever is behind it.
      float away = smoothstep(.035, .13, px); c = mix(c, vec3(.80, .80, .78), away * .45); bAway = away;
      diffuseColor.rgb = c;
//@plain panels(normalize(vBall)); diffuseColor.rgb = mix(vec3(.6), vec3(.05), bFive);
`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(.30 + .34 * bWear + groove * .4 - bFive * .06, .05, 1.);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { float h = -(1. - smoothstep(.0, .035, bSeam)) * .06 + bn(bp * 46.) * .0025 / (1. + px * 60.); vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1); normal = normalize(abs(det) * normal - sign(det) * (dFdx(h) * r1 + dFdy(h) * r2) * ${radius.toFixed(2)}); }`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * bAway * .4; totalEmissiveRadiance += uBallGlow.rgb * (uBallGlow.a * (.02 + 1.1 * (1. - smoothstep(.004, .022, bSeam))));')
  }
  m.customProgramCacheKey = () => 'matchball'
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 56, 36), m); mesh.castShadow = true; mesh.receiveShadow = true; ctx.scene.add(mesh)
  const spot = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })), far = { value: 0 }
  spot.material.onBeforeCompile = (s) => {
    s.uniforms.uFar = far
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position.xz;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uFar; varying vec2 vP;').replace('#include <map_fragment>', `float r = length(vP), aa = fwidth(r), line = smoothstep(.90 - aa, .90, r) * (1. - smoothstep(.97, .97 + aa, r)), a = atan(vP.x, vP.y) / 6.2831853; line *= step(.12, abs(fract(a * 4.) - .5)); float dot_ = 1. - smoothstep(.05, .05 + aa, r); diffuseColor = vec4(vec3(1.), max(line, dot_) * uFar);`)
  }
  spot.material.customProgramCacheKey = () => 'ballspot'
  spot.renderOrder = 4; spot.userData.noBounce = true; ctx.scene.add(spot)
  return { mesh, frame() { const y = mesh.position.y - radius; spot.visible = mesh.visible && y > 0.5; far.value = Math.min(0.75, (y - 0.5) * 0.22); spot.position.set(mesh.position.x, 0.05, mesh.position.z); spot.scale.setScalar(radius * (1 + y * 0.035)) } }
}
