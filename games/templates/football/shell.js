import { surface, THREE } from '@ploot/engine'
import { BOARD } from './arena.js'

// What stands around the grass: boards with running light, a net above them that you hardly see, and the two goals.
// Every shape follows arena.around, the same line the ball bounces off.

const LOW = 0.14, TOP = 0.98, NET = 5.2

/** A strip around the pitch between heights. pick: which stretches. */
function strip(arena, ys, { pick = () => true, off = 0, lean = 0 } = {}) {
  const pos = [], nor = [], uv = [], idx = [], { around } = arena
  around.forEach((p, i) => {
    if (!pick(p)) return
    const q = around[(i + 1) % around.length], base = pos.length / 3, end = i === around.length - 1 ? arena.round : q.s
    ys.forEach((y, k) => {
      for (const [e, s] of [[p, p.s], [q, end]]) { const o = off - lean * y; pos.push(e.x + e.nx * o, y, e.z + e.nz * o); nor.push(e.nx, 0, e.nz); uv.push(s, y) }
      if (k) { const a = base + k * 2; idx.push(a - 2, a - 1, a, a - 1, a + 1, a) }
    })
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx)
  return g
}
/** The top edge of the boards, as wide as they are thick. */
function rail(arena, y, wide) {
  const pos = [], nor = [], idx = [], { around } = arena
  around.forEach((p, i) => { if (p.mouth) return; const q = around[(i + 1) % around.length], b = pos.length / 3; for (const e of [p, q]) for (const o of [0, -wide]) { pos.push(e.x + e.nx * o, y, e.z + e.nz * o); nor.push(0, 1, 0) } idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2) })
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2)); g.setIndex(idx); return g
}

/** Letters for the running light, as few dots high as a real board has. */
function letters(words, c) {
  const x = c.getContext('2d'), high = 24, font = `900 ${high}px "Arial Black", Arial, sans-serif`
  x.font = font
  const gap = 40; let wide = 0; const at = words.map((w) => { const s = wide; wide += Math.ceil(x.measureText(w).width) + gap; return s })
  c.width = wide; c.height = high; x.font = font; x.textBaseline = 'middle'; x.fillStyle = '#fff'
  words.forEach((w, i) => { x.fillText(w, at[i], high / 2 + 1.5); x.beginPath(); x.arc(at[i] - gap / 2, 12, 4.5, 0, 7); x.fill() })
  return (wide / high) * (TOP - LOW)
}
function screen(arena, look) {
  const c = document.createElement('canvas'), map = new THREE.CanvasTexture(c), uLong = { value: 1 }, m = new THREE.MeshBasicMaterial({ toneMapped: false })
  map.wrapS = THREE.RepeatWrapping; map.magFilter = map.minFilter = THREE.LinearFilter; map.generateMipmaps = false
  /** The page tells the name of the coin only after the ground stands. Stretched a little, the words close the circle without a cut. */
  look.write = (words) => { const free = letters(words, c); uLong.value = arena.round / Math.max(1, Math.round(arena.round / free)); map.dispose(); map.needsUpdate = true }
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, look.uniforms, { tWords: { value: map }, uLong })
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vB; varying vec3 vBW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvB = uv; vBW = position;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tWords; uniform float uLong, uClock; uniform vec3 uHome, uAway; uniform vec4 uBlink; varying vec2 vB; varying vec3 vBW;')
      .replace('#include <map_fragment>', `
        float h = (vB.y - ${LOW.toFixed(2)}) / ${(TOP - LOW).toFixed(2)}, pitch = ${((TOP - LOW) / 24).toFixed(5)}; vec2 cell = vec2(vB.x / pitch, h * 24.), px = fwidth(cell); float near = 1. - smoothstep(.3, .8, max(px.x, px.y));
        float x = vB.x - uClock * 1.1, word = textureGrad(tWords, vec2(x / uLong, h), dFdx(vB) / uLong, dFdy(vB) / uLong).a;
        vec3 side = mix(uHome, uAway, smoothstep(-8., 8., vBW.z)); float part = step(.5, fract(x / uLong * 2.)), sweep = .5 + .5 * sin(vB.x * .16 + uClock * .5);
        // White on the colour of the side, and here and there the other way round.
        vec3 ground = mix(side * (.30 + .16 * sweep), side * .10, part), c = mix(ground, vec3(.92), word);
        c = mix(c, uBlink.rgb * (.35 + .9 * step(.5, fract(vB.x / 4. - uClock * 1.6)) + word), uBlink.a);
        float dot_ = 1. - smoothstep(.28, .5, length(fract(cell) - .5)); c *= mix(.72, dot_ * 1.35 + .16, near);
        diffuseColor.rgb = c;`)
  }
  m.customProgramCacheKey = () => 'pitchboards'
  return m
}

/** Cords. u: how a ball bulges them. far: only seen from the pitch, so that the net on the side of the camera is not in the way. */
function cords(size, strong, u, far = false) {
  const m = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide })
  m.onBeforeCompile = (s) => {
    if (u) s.uniforms.uNet = u
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec2 vB; varying float vFar; ${u ? 'uniform vec4 uNet;' : ''}`).replace('#include <begin_vertex>', `#include <begin_vertex>
      vB = uv; vFar = ${far ? 'step(0., dot(normal, cameraPosition - position))' : '1.'}; ${u ? '{ float r = distance(position, uNet.xyz); transformed -= normal * exp(-r * r * .9) * uNet.w; }' : ''}`)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vB; varying float vFar;').replace('#include <map_fragment>', `
      vec2 k = abs(fract(vB / ${size.toFixed(3)} + .5) - .5) * ${size.toFixed(3)}, w = fwidth(vB); vec2 j = (1. - smoothstep(vec2(.004), vec2(.010) + w * .8, k)) * min(vec2(1.), .022 / (w + .008));
      diffuseColor.rgb = vec3(.62, .64, .66); diffuseColor.a = max(j.x, j.y) * ${strong.toFixed(2)} * step(.5, vFar);`)
  }
  m.customProgramCacheKey = () => `cords${size}${strong}${u ? 1 : 0}${far}`
  return m
}

export function buildShell(ctx, arena, look) {
  const { GW, GH, GD, HL, POST } = arena, all = new THREE.Group(), open = (p) => !p.mouth, dark = surface('metal-painted', { tint: '#22262c', wear: 0.25, dirt: 0.2 }), white = surface('metal-painted', { tint: '#e9ebec', wear: 0.05, dirt: 0.06 })
  const add = (g, m, o = {}) => { const x = new THREE.Mesh(g, m); x.receiveShadow = !o.lit; x.castShadow = !!o.casts; if (o.lit) x.userData.noBounce = true; if (o.order) x.renderOrder = o.order; all.add(x); return x }
  add(strip(arena, [0, LOW], { pick: open }), dark); add(strip(arena, [LOW, TOP], { pick: open }), screen(arena, look), { lit: true }); add(strip(arena, [TOP, BOARD], { pick: open }), white)
  add(rail(arena, BOARD, 0.14), white)
  // The same boards from behind, for whoever looks from the stands, and as something that throws a shadow.
  const back = add(strip(arena, [0, BOARD], { pick: open, off: -0.14 }), dark, { casts: true }); back.material = dark.clone ? dark : dark; back.material.side = THREE.DoubleSide
  add(strip(arena, [BOARD, NET], { pick: open, off: -0.07 }), cords(0.24, 0.2, null, true), { lit: true, order: 5 }); add(strip(arena, [GH + 0.25, NET], { pick: (p) => p.mouth, off: -0.07 }), cords(0.24, 0.2), { lit: true, order: 5 })
  const n = 40, masts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.035, NET - 0.6, 8), dark, n), o = new THREE.Object3D()
  for (let i = 0, k = 0; i < n; i++) { const s = ((i + 0.5) / n) * arena.round; while (k < arena.around.length - 1 && arena.around[k + 1].s <= s) k++; const p = arena.around[k], e = arena.around[(k + 1) % arena.around.length], l = (k === arena.around.length - 1 ? arena.round : e.s) - p.s, t = (s - p.s) / l; o.position.set(p.x + (e.x - p.x) * t - p.nx * 0.16, NET / 2 + 0.3, p.z + (e.z - p.z) * t - p.nz * 0.16); o.scale.setScalar(Math.abs(p.nx) > 0.8 ? 0 : 1); o.updateMatrix(); masts.setMatrixAt(i, o.matrix) }
  masts.userData.noBounce = true; all.add(masts)

  look.goals = [0, 1].map((side) => {
    const s = side ? 1 : -1, z = s * HL, box = new THREE.Group(), tube = (l, r = POST) => new THREE.CylinderGeometry(r, r, l, 14); all.add(box)
    const pole = (g, x, y, zz, rx = 0, rz = 0, m = white) => { const b = new THREE.Mesh(g, m); b.position.set(x, y, zz); b.rotation.set(rx, 0, rz); b.castShadow = true; b.receiveShadow = true; box.add(b) }
    for (const e of [-1, 1]) { pole(tube(GH + POST), e * (GW + POST), (GH + POST) / 2, z); pole(tube(GD, 0.03), e * (GW + POST), GH, z + s * GD / 2, Math.PI / 2, 0, dark); pole(tube(GH, 0.03), e * (GW + POST), GH / 2, z + s * GD, 0, 0, dark) }
    pole(tube(GW * 2 + POST * 4), 0, GH + POST, z, 0, Math.PI / 2); pole(tube(GW * 2 + POST * 2, 0.03), 0, GH, z + s * GD, 0, Math.PI / 2, dark); pole(tube(GW * 2, 0.03), 0, 0.03, z + s * GD, 0, Math.PI / 2, dark)
    const g = new THREE.BufferGeometry(), pos = [], nor = [], uv = [], idx = [], end = z + s * GD
    const face = (a, u, v, nn, w, h, nu, nv) => { const b = pos.length / 3; for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { pos.push(a[0] + u[0] * w * i / nu + v[0] * h * j / nv, a[1] + u[1] * w * i / nu + v[1] * h * j / nv, a[2] + u[2] * w * i / nu + v[2] * h * j / nv); nor.push(...nn); uv.push(w * i / nu, h * j / nv); if (i && j) { const k = b + j * (nu + 1) + i; idx.push(k - nu - 2, k - nu - 1, k, k - nu - 2, k, k - 1) } } }
    face([-GW, 0, end], [1, 0, 0], [0, 1, 0], [0, 0, -s], GW * 2, GH, 26, 10); face([-GW, GH, z], [1, 0, 0], [0, 0, s], [0, -1, 0], GW * 2, GD, 26, 6)
    for (const e of [-1, 1]) face([e * GW, 0, z], [0, 0, s], [0, 1, 0], [-e, 0, 0], GD, GH, 6, 8)
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx)
    const net = new THREE.Mesh(g, cords(0.12, 0.62, look.nets[side])); net.userData.noBounce = true; net.renderOrder = 6; net.frustumCulled = false; box.add(net)
    return { side, z, s, at: new THREE.Vector3(0, GH / 2, z) }
  })
  ctx.scene.add(all)
  return all
}
