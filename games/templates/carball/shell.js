import { surface, THREE } from '@ploot/engine'

// What stands around the pitch: curved boards with running light, glass above them, steel, and the two goals.
// Every shape follows arena.around and the same curve the cars drive on.

const LOW = 1.9, BAND = 3.15, RAIL = 3.4
/** How far the wall stands back at a height, and which way it faces there. */
const bow = (c, y) => { const k = Math.min(1, y / c), cos = 1 - k, sin = Math.sqrt(1 - cos * cos); return { d: c * (1 - sin), n: sin, up: cos } }

/** A strip around the arena between heights. pick: which stretches. */
function strip(arena, ys, { top = false, pick = () => true, off = 0 } = {}) {
  const pos = [], nor = [], uv = [], side = [], idx = [], { around, H, C } = arena
  around.forEach((p, i) => {
    if (!pick(p)) return
    const q = around[(i + 1) % around.length], base = pos.length / 3, end = i === around.length - 1 ? arena.round : q.s
    ys.forEach((y, k) => {
      for (const [e, s] of [[p, p.s], [q, end]]) {
        const b = top ? bow(C, H - y) : bow(e.c, y)
        pos.push(e.x + e.nx * (b.d + off), y, e.z + e.nz * (b.d + off)); nor.push(e.nx * b.n, top ? -b.up : b.up, e.nz * b.n); uv.push(s, y)
      }
      if (k) { const a = base + k * 2; idx.push(a - 2, a - 1, a, a - 1, a + 1, a) }
    })
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx)
  return g
}

/** Letters for the running light, as few dots high as a real board has. */
function letters(words, c) {
  const x = c.getContext('2d'), high = 24
  x.font = `900 ${high}px "Arial Black", Arial, sans-serif`
  const gap = 34; let wide = 0; const at = words.map((w) => { const s = wide; wide += Math.ceil(x.measureText(w).width) + gap; return s })
  c.width = wide; c.height = high
  x.font = `900 ${high}px "Arial Black", Arial, sans-serif`; x.textBaseline = 'middle'; x.fillStyle = '#fff'
  words.forEach((w, i) => { x.fillText(w, at[i], high / 2 + 1.5); x.beginPath(); x.moveTo(at[i] - gap / 2, 7); x.lineTo(at[i] - gap / 2 + 5, 12); x.lineTo(at[i] - gap / 2, 17); x.lineTo(at[i] - gap / 2 - 5, 12); x.fill() })
  return (wide / high) * (BAND - LOW)
}

/** The boards as a screen: dots with words that run, in the colours of the two ends. */
function screen(arena, look) {
  const c = document.createElement('canvas'), map = new THREE.CanvasTexture(c), uLong = { value: 1 }, m = new THREE.MeshBasicMaterial({ toneMapped: false })
  map.wrapS = THREE.RepeatWrapping; map.magFilter = map.minFilter = THREE.LinearFilter; map.generateMipmaps = false
  /** The page tells the name of the coin only after the arena stands. Stretched a little, the words close the circle without a cut. */
  look.write = (words) => { const free = letters(words, c); uLong.value = arena.round / Math.max(1, Math.round(arena.round / free)); map.dispose(); map.needsUpdate = true }
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, look.uniforms, { tWords: { value: map }, uLong })
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vB; varying vec3 vBW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvB = uv; vBW = position;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tWords; uniform float uLong, uClock; uniform vec3 uHome, uAway; uniform vec4 uBlink; varying vec2 vB; varying vec3 vBW;')
      .replace('#include <map_fragment>', `
        float pitch = ${((BAND - LOW) / 24).toFixed(5)}, h = (vB.y - ${LOW.toFixed(2)}) / ${(BAND - LOW).toFixed(2)}; vec2 cell = vec2(vB.x / pitch, h * 24.), px = fwidth(cell); vec2 mid = (floor(cell) + .5);
        float run = mid.x * pitch - floor(uClock * 2.4 / pitch) * pitch, near = 1. - smoothstep(.35, .9, max(px.x, px.y));
        vec2 at = mix(vec2((vB.x - uClock * 2.4) / uLong, h), vec2(run / uLong, mid.y / 24.), near);
        float word = textureGrad(tWords, vec2(at.x, at.y), dFdx(vB) / uLong, dFdy(vB) / uLong).a;
        vec3 side = mix(uHome, uAway, smoothstep(-26., 26., vBW.z)); float sweep = .5 + .5 * sin(vB.x * .09 + uClock * .6);
        vec3 c = side * (.10 + .16 * sweep) + mix(side, vec3(1.), .82) * word * 1.35;
        c = mix(c, uBlink.rgb * (.35 + 1.5 * step(.5, fract(vB.x / 6. - uClock * 1.7)) + word), uBlink.a);
        float dot_ = 1. - smoothstep(.26, .5, length(fract(cell) - .5)); c *= mix(.62, dot_ * 1.5 + .08, near);
        diffuseColor.rgb = c * 1.5;`)
  }
  m.customProgramCacheKey = () => 'boards'
  return m
}

/** Clean glass: hardly there, brighter where you look along it, with joints between the panes. */
function glass(arena) {
  const m = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide })
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vB; varying vec3 vBW, vBN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvB = uv; vBW = position; vBN = normal;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vB; varying vec3 vBW, vBN;').replace('#include <map_fragment>', `
      vec3 see = normalize(cameraPosition - vBW); float f = pow(1. - abs(dot(see, normalize(vBN))), 4.);
      vec2 pane = vec2(${(arena.round / Math.round(arena.round / 6)).toFixed(4)}, 7.55), k = abs(fract(vec2(vB.x, vB.y - 3.4) / pane + .5) - .5) * pane, w = fwidth(vB);
      vec2 j = 1. - smoothstep(vec2(.02), vec2(.05) + w, k); j *= min(vec2(1.), .1 / (w + .02)); float joint = max(j.x, j.y);
      float smear = .5 + .5 * sin(vB.x * .7 + sin(vB.y * .4) * 2.);
      diffuseColor.rgb = mix(vec3(.20, .25, .31) * (.6 + .4 * smear), vec3(.05, .055, .06), joint); diffuseColor.a = max(.012 + f * .22, joint * .62);`)
  }
  m.customProgramCacheKey = () => 'panes'
  return m
}

/** Cord, thin enough to see the crowd through it. */
function net(look, side) {
  const m = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide })
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uSide: look.uniforms[side ? 'uAway' : 'uHome'], uNet: look.nets[side] })
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vB; varying vec3 vBW; uniform vec4 uNet;').replace('#include <begin_vertex>', `#include <begin_vertex>
      vB = uv; vBW = position; { float r = distance(position, uNet.xyz) ; transformed += normal * -exp(-r * r * .045) * uNet.w; }`)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vB; varying vec3 vBW; uniform vec3 uSide;').replace('#include <map_fragment>', `
      vec2 k = abs(fract(vB / .42 + .5) - .5) * .42, w = fwidth(vB); vec2 j = (1. - smoothstep(vec2(.012), vec2(.03) + w * .8, k)) * min(vec2(1.), .06 / (w + .02));
      diffuseColor.rgb = mix(vec3(.42), uSide, .35) * .8; 
      // The camera may stand right behind it: then the cords in front of the eye are out of focus and nearly gone.
      diffuseColor.a = max(j.x, j.y) * .75 * mix(.1, 1., smoothstep(1., 7.5, distance(cameraPosition, vBW)));`)
  }
  m.customProgramCacheKey = () => 'cords'
  return m
}

/** Builds it all. look: colours of the two ends that everything lit takes, and what flashes at a goal. */
export function buildShell(ctx, arena, look) {
  const { HW, HL, H, C, GW, GH, GD, around } = arena, all = new THREE.Group(), q = ctx.renderer.quality
  const add = (g, m, o = {}) => { const x = new THREE.Mesh(g, m); x.receiveShadow = !o.lit; if (o.lit) x.userData.noBounce = true; if (o.order) x.renderOrder = o.order; all.add(x); return x }
  const open = (p) => !p.mouth, dark = surface('metal-painted', { tint: '#1d2025', wear: 0.35, dirt: 0.25 }), steel = surface('steel', { wear: 0.3, dirt: 0.3 })
  add(strip(arena, [0, 0.03, 0.12, 0.3, 0.6, 1, 1.45, LOW], { pick: open }), dark)
  add(strip(arena, [LOW, 2.3, 2.75, BAND], { pick: open }), screen(arena, look), { lit: true })
  add(strip(arena, [BAND, RAIL], { pick: open }), steel)
  // The thin light on top of the boards.
  add(strip(arena, [RAIL, RAIL + 0.09], { pick: open, off: 0.02 }), look.tube, { lit: true })
  const pane = glass(arena), ys = [RAIL, 4.4, 5.6, C, H - C]
  add(strip(arena, ys, { pick: open }), pane, { lit: true, order: 5 }); add(strip(arena, [GH + 0.4, H - C], { pick: (p) => p.mouth }), pane, { lit: true, order: 5 })
  add(strip(arena, [H - C, H - 4.4, H - 2.4, H - 1, H - 0.25, H - 0.01], { top: true }), pane, { lit: true, order: 5 })
  // Steel behind the glass, and girders across the open roof.
  const n = Math.round(arena.round / 12), posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.28, H + 1.2, 0.5), dark, n), o = new THREE.Object3D()
  for (let i = 0, k = 0; i < n; i++) {
    const s = ((i + 0.5) / n) * arena.round; while (k < around.length - 1 && around[k + 1].s <= s) k++
    const p = around[k], e = around[(k + 1) % around.length], l = (k === around.length - 1 ? arena.round : e.s) - p.s, t = (s - p.s) / l, x = p.x + (e.x - p.x) * t, z = p.z + (e.z - p.z) * t, free = Math.abs(p.nz) < 1 || Math.abs(x) > GW + 1
    o.position.set(x - p.nx * 0.45, free ? (H + 1.2) / 2 : GH + 1 + (H + 1.2) / 2, z - p.nz * 0.45); o.rotation.set(0, Math.atan2(p.nx, p.nz), 0); o.updateMatrix(); posts.setMatrixAt(i, o.matrix)
  }
  posts.userData.noBounce = true; all.add(posts)
  const beams = Math.round((HL * 2 - 24) / 26), bars = []
  for (let i = 0; i <= beams; i++) { const z = -HL + 12 + (i / beams) * (HL * 2 - 24); for (const [y, h] of [[H + 0.5, 0.35], [H + 2.5, 0.3]]) bars.push([0, y, z, HW * 2 + 1, h, 0.3]); const m = 14; for (let k = 0; k < m; k++) bars.push([-HW + ((k + 0.5) / m) * HW * 2, H + 1.5, z, 0.16, 2.3, 0.16, k % 2 ? 1 : -1]) }
  const girder = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), dark, bars.length)
  bars.forEach(([x, y, z, a, b, c, lean = 0], i) => { o.position.set(x, y, z); o.rotation.set(0, 0, lean * 1.1); o.scale.set(a, lean ? 4.2 : b, c); o.updateMatrix(); girder.setMatrixAt(i, o.matrix) }); girder.userData.noBounce = true; girder.frustumCulled = false; all.add(girder)

  look.goals = [0, 1].map((side) => {
    const s = side ? 1 : -1, z = s * HL, glow = look.sides[side], box = new THREE.Group(); all.add(box)
    const bar = (x, y, zz, w, h, d, m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, zz); if (m === glow) b.userData.noBounce = true; else { b.castShadow = true; b.receiveShadow = true } box.add(b); return b }
    // The frame: heavy steel with a line of light let into its edge.
    for (const e of [-1, 1]) { bar(e * (GW + 0.32), GH / 2, z + s * 0.35, 0.64, GH, 0.9, steel); bar(e * (GW + 0.02), GH / 2, z - s * 0.12, 0.1, GH, 0.1, glow) }
    bar(0, GH + 0.32, z + s * 0.35, GW * 2 + 1.28, 0.64, 0.9, steel); bar(0, GH + 0.02, z - s * 0.12, GW * 2, 0.1, 0.1, glow)
    bar(0, 0.012, z, GW * 2, 0.02, 0.5, glow)
    // The pocket: cords inside, ribs of steel outside, dark behind them. Between cords and ribs the camera has room, see BEHIND in camera.js.
    const cord = net(look, side), g = new THREE.BufferGeometry(), pos = [], nor = [], uv = [], idx = [], back = z + s * GD
    const face = (a, u, v, nn, w, h, nu, nv) => { const b = pos.length / 3; for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { pos.push(a[0] + u[0] * w * i / nu + v[0] * h * j / nv, a[1] + u[1] * w * i / nu + v[1] * h * j / nv, a[2] + u[2] * w * i / nu + v[2] * h * j / nv); nor.push(...nn); uv.push(w * i / nu, h * j / nv); if (i && j) { const k = b + j * (nu + 1) + i; idx.push(k - nu - 2, k - nu - 1, k, k - nu - 2, k, k - 1) } } }
    face([-GW, 0, back], [1, 0, 0], [0, 1, 0], [0, 0, -s], GW * 2, GH, 28, 10); face([-GW, GH, z], [1, 0, 0], [0, 0, s], [0, -1, 0], GW * 2, GD, 28, 9)
    for (const e of [-1, 1]) face([e * GW, 0, z], [0, 0, s], [0, 1, 0], [-e, 0, 0], GD, GH, 9, 10)
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx)
    const cords = new THREE.Mesh(g, cord); cords.userData.noBounce = true; cords.renderOrder = 6; cords.frustumCulled = false; box.add(cords)
    for (let i = 0; i <= 4; i++) { const x = -GW + (i / 4) * GW * 2; bar(x, GH / 2, back + s * 1.95, 0.22, GH, 0.22, dark); bar(x, GH + 0.45, z + s * GD / 2, 0.22, 0.22, GD + 0.8, dark) }
    for (const e of [-1, 1]) for (const k of [0.33, 0.66, 1]) bar(e * (GW + 2.2), GH / 2, z + s * GD * k, 0.22, GH, 0.22, dark)
    bar(0, GH / 2, back + s * 2.2, GW * 2 + 6, GH + 3, 0.2, look.black); for (const e of [-1, 1]) bar(e * (GW + 2.6), GH / 2 + 0.6, z + s * (GD / 2 + 1.6), 0.2, GH + 1.6, GD + 1, look.black); bar(0, 0.4, back + s * 1.95, GW * 2 + 1, 0.8, 0.3, dark)
    const lamp = q > 0 ? new THREE.PointLight('#ffffff', 170, 32, 1.7) : null; if (lamp) { lamp.position.set(0, GH - 2.4, z + s * 4.5); lamp.color.copy(glow.color); box.add(lamp) }
    return { side, at: new THREE.Vector3(0, GH / 2, z), lamp, z, s }
  })
  ctx.scene.add(all)
  return all
}
