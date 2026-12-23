import { Rng, THREE } from '@coinop/engine'
import { layerOf, paintUniforms, PHOTO_HEAD } from './paint.js'

// Houses all around: the ones under the runner, the ones beside the roofs and the
// skyline. All are boxes with one shader that draws brick, frames and lit rooms.

/** Kinds of front: wall photograph, colour, window size in metres (cell w, cell h, glass w, glass h), panes across. */
export const FRONTS = [
  { layer: 'brick', color: '#6d5548', cell: [2.6, 3.4], glass: [1.5, 2.1], panes: [3, 4], lit: 0.24 },
  { layer: 'panel', color: '#5d5f60', cell: [3.2, 3.1], glass: [2.5, 1.5], panes: [3, 1], lit: 0.3 },
  { layer: 'oldbrick', color: '#6b5a4e', cell: [4.2, 4.6], glass: [3.1, 3.1], panes: [5, 5], lit: 0.2 },
  { layer: 'concrete', color: '#6b6a66', cell: [1.7, 3.2], glass: [1.45, 2.2], panes: [1, 1], lit: 0.34 },
  // Plain concrete without windows: the piers under the freight yard and silos.
  { layer: 'panel', color: '#54575a', cell: [6, 5], glass: [0, 0], panes: [1, 1], lit: 0 },
]

const HEAD = /* glsl */ `
varying vec3 vWPos; varying vec3 vWNor; varying vec3 vLocal; flat varying vec3 vSize; flat varying vec4 vLook;
uniform vec4 uCell[${FRONTS.length}]; uniform vec4 uPane[${FRONTS.length}]; uniform vec3 uWall[${FRONTS.length}];
uniform float uRooms; float gGlass = 0.; vec3 gLight = vec3(0.); vec4 gMore = vec4(.5);
float box(vec2 p, vec2 half_, vec2 soft){ vec2 d = smoothstep(half_ + soft, half_ - soft, abs(p)); return d.x * d.y; }`
const COLOR = /* glsl */ `
{ int k = int(vLook.x + .5); vec4 cell = uCell[k], pane = uPane[k]; bool roof = vWNor.y > .5;
  vec2 at = abs(vWNor.x) > .5 ? vec2(vWPos.z, vLocal.y) : vec2(vWPos.x, vLocal.y); if (roof) at = vWPos.xz;
  int layer = roof ? ${layerOf('tar')} : int(pane.w + .5); vec4 t = photo(at / uTile[layer], layer, roof ? vec3(.055, .06, .066) : uWall[k] * (.62 + .7 * vLook.w), gMore);
  vec3 c = t.rgb * mix(.6, 1., gMore.b) * (.7 + .6 * noise2(at * .21 + vLook.y * 91.));
  float fromTop = -vLocal.y;
  if (!roof) {
    c *= .75 + .25 * smoothstep(0., .5, abs(fromTop - .75)); c *= 1. - .35 * smoothstep(.5, .8, noise2(vec2(at.x * 1.7, at.y * .1)));
    if (cell.z > 0. && fromTop > 1.1) {
      vec2 q = vec2(at.x + vLook.y * 7., fromTop - 1.1) / cell.xy, id = floor(q), f = (fract(q) - .5) * cell.xy, w = fwidth(q);
      float far = smoothstep(.25, .8, max(w.x, w.y)); vec2 soft = max(fwidth(at) * .7, vec2(.012));
      float hole = box(f, cell.zw * .5, soft), frame = box(f, cell.zw * .5 + .09, soft) - hole;
      vec2 g = (f / cell.zw + .5) * pane.xy, gl = abs(fract(g) - .5) * cell.zw / pane.xy; float bars = 1. - box(fract(g) - .5, .5 - .035 * pane.xy / cell.zw, soft * pane.xy / cell.zw);
      float r = hash2(id + vLook.y * 53.), r2 = hash2(id * 1.7 + vLook.y * 11. + 3.), on = step(r, vLook.z);
      vec2 room = f / cell.zw + .5; // 0 to 1 inside the window, y grows downward
      vec3 warm = mix(vec3(1., .56, .22), vec3(1., .78, .5), r2); warm = mix(warm, vec3(.55, .8, 1.), step(.88, r2));
      float blind = smoothstep(.02, .0, room.y - fract(r * 17.) * .9) * step(.5, fract(r * 29.)), lamp = exp(-length((room - vec2(.3 + .4 * r2, .22)) * vec2(1.3, 1.)) * 2.4);
      float things = smoothstep(.62, .7, room.y + .22 * noise2(vec2(room.x * 5. + r * 40., r2 * 9.)) - .06);
      vec3 inside = warm * (.22 + 1.9 * lamp) * mix(1., .4, blind) * mix(1., .18, things * (1. - blind));
      vec3 lit = inside * on * (.5 + 1.1 * fract(r * 7.3)) * (1. - bars);
      gLight = mix(lit * hole, warm * .22 * vLook.z * (cell.z * cell.w) / (cell.x * cell.y), far) * 1.5;
      gGlass = hole * (1. - bars) * (1. - far);
      c = mix(c, vec3(.035, .04, .045), hole * (1. - far)); c = mix(c, vec3(.05, .055, .06), clamp(hole * bars + frame * .8, 0., 1.) * (1. - far) * step(.5, pane.x));
      c *= 1. - .3 * far;
      // A sill that drips.
      c *= 1. - .45 * box(vec2(f.x, f.y - cell.w * .5 - .3), vec2(cell.z * .4, .3), vec2(.2, .3));
    }
    // Street light climbs the lower floors.
    gLight += vec3(1., .5, .18) * .035 * smoothstep(-8., -26., vWPos.y);
    gLight *= uRooms;
  }
  c *= 1. - .3 * uWet; if (roof) c = mix(c, vec3(.5, .55, .62), uSnow * .85); diffuseColor.rgb = c; }`

const RING = 220

export function createCity(ctx) {
  const MAX = 150, g = new THREE.BoxGeometry(1, 1, 1); g.translate(0, -0.5, 0)
  const look = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4)
  g.setAttribute('aLook', look)
  const m = new THREE.MeshStandardMaterial({ roughness: 0.8 })
  const uniforms = { uCell: { value: FRONTS.map((f) => new THREE.Vector4(...f.cell, ...f.glass)) }, uPane: { value: FRONTS.map((f) => new THREE.Vector4(...f.panes, 0, layerOf(f.layer))) }, uWall: { value: FRONTS.map((f) => { const c = new THREE.Color(f.color); return new THREE.Vector3(c.r, c.g, c.b) }) } }
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, paintUniforms, uniforms)
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec4 aLook; varying vec3 vWPos; varying vec3 vWNor; varying vec3 vLocal; flat varying vec3 vSize; flat varying vec4 vLook;`)
      .replace('#include <project_vertex>', /* glsl */ `#include <project_vertex>
      vSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); vLocal = transformed * vSize; vWPos = (instanceMatrix * vec4(transformed, 1.)).xyz; vWNor = normal; vLook = aLook;`)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${PHOTO_HEAD}\n${HEAD}`).replace('#include <color_fragment>', COLOR)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(.62 + .3 * gMore.r, .08, gGlass);').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gLight;')
  }
  m.customProgramCacheKey = () => 'dash-front'
  const mesh = new THREE.InstancedMesh(g, m, MAX); mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.count = 0
  ctx.scene.add(mesh)

  const list = [], M = new THREE.Matrix4()
  let dirty = false
  /** A house. top is the height of its roof, the walls go down to the street. */
  function house(x, z, wide, deep, top, o = {}) {
    if (list.length >= MAX) return null
    const h = { x, z, wide, deep, top, down: o.down ?? 34, look: [o.front ?? 0, o.seed ?? 0.5, o.lit ?? FRONTS[o.front ?? 0].lit, o.shade ?? 0.5], follow: o.follow ?? 0, parts: [] }
    list.push(h); dirty = true
    return h
  }
  function drop(h) { if (!h) return; const i = list.indexOf(h); if (i >= 0) { list.splice(i, 1); dirty = true } for (const p of h.parts) p.free() }

  // The skyline stands far away and travels along, a little slower than the runner.
  const far = []
  {
    const rng = new Rng(4201)
    for (let i = 0; i < 46; i++) {
      const a = (i / 46) * Math.PI * 2 + rng.range(-0.05, 0.05), r = rng.range(130, 215), tall = rng.chance(0.16)
      const x = Math.sin(a) * r, z = Math.cos(a) * r
      far.push(house(x, z, tall ? rng.range(11, 18) : rng.range(16, 40), tall ? rng.range(11, 18) : rng.range(14, 30), tall ? rng.range(34, 62) : rng.range(-4, 20), { front: rng.pick([0, 1, 1, 2, 3]), seed: rng.next(), lit: rng.range(0.16, 0.36), shade: rng.range(0.1, 0.5), follow: Math.abs(x) < 44 ? 1 : 0.93 }))
    }
  }

  const street = createStreet(ctx)
  function frame(z) {
    street.position.z = Math.round(z / 40) * 40
    list.forEach((h, i) => { const q = h.follow ? z + around(h.z - z * (1 - h.follow)) : h.z; M.makeScale(h.wide, h.top + h.down, h.deep).setPosition(h.x, h.top, q); mesh.setMatrixAt(i, M); if (dirty) look.setXYZW(i, ...h.look) })
    mesh.count = list.length; mesh.instanceMatrix.needsUpdate = true; if (dirty) { look.needsUpdate = true; dirty = false }
  }
  // A house that falls behind comes back at the far end, where the haze hides it.
  const around = (v) => ((((v + RING) % (RING * 2)) + RING * 2) % (RING * 2)) - RING
  return { house, drop, frame, far, clear() { for (let i = list.length - 1; i >= 0; i--) if (!list[i].follow) drop(list[i]) } }
}

/** The street far below, with traffic as streaks of light. */
function createStreet(ctx) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(420, 520).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: { uClock: paintUniforms.uClock, uNight: paintUniforms.uNight, uFogColor: { value: ctx.sky.fog.color } },
    vertexShader: 'varying vec3 vP; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: /* glsl */ `
      varying vec3 vP; uniform float uClock, uNight; uniform vec3 uFogColor;
      float h(float n){ return fract(sin(n * 91.345) * 47453.5453); }
      vec3 cars(float along, float across, float speed, vec3 tint, float seed){
        float cell = 19., p = along - uClock * speed, i = floor(p / cell), f = (fract(p / cell) - h(i + seed) * .6 - .2) * cell;
        float on = step(.35, h(i * 1.7 + seed)), two = min(abs(across - .62), abs(across + .62));
        float dir = sign(speed), glow = exp(-two * 3.4) * exp(-abs(f) * .9), beam = exp(-abs(across) * .9) * smoothstep(0., 2., f * dir) * exp(-max(f * dir, 0.) * .22);
        return tint * on * (glow * 7. + beam * .55);
      }
      void main(){
        vec3 c = mix(vec3(.13, .135, .14), vec3(.012, .015, .02), uNight); float x = abs(vP.x);
        // Two avenues along the way, one on each side.
        float s = sign(vP.x), a = x - 12.;
        c += cars(vP.z, a + 1.8, 13. * s, vec3(1., .86, .66), 3. + s) + cars(vP.z, a - 1.8, -11. * s, vec3(1., .06, .02), 9. + s);
        float lamp = length(vec2(a - 5.2, (fract(vP.z / 24.) - .5) * 24.)); c += vec3(1., .5, .17) * (exp(-lamp * .34) * .5 * uNight);
        float d = length(vP - cameraPosition); gl_FragColor = vec4(mix(c, uFogColor, 1. - exp(-d * d * .00006)), 1.);
      }` }))
  mesh.position.y = -30; mesh.frustumCulled = false
  ctx.scene.add(mesh)
  return mesh
}
