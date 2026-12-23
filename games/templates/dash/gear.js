import { Sculpt, THREE } from '@coinop/engine'
import { LAMP } from './colors.js'
import { coneGeometry, coneMaterial, haloMaterial } from './lights.js'
import { DARK } from './looks-roof.js'
import { bake, photoMaterial } from './paint.js'

// Small things: what the runner collects, the power-ups, and the glow around lamps.

/** Colours of the four power-ups. The marks in the display use them too. */
export const POWERS = {
  magnet: { label: 'Magnet', color: '#7dffb8', icon: 'bolt', say: 'Fuses fly to you' },
  double: { label: 'Double points', color: '#ffc861', icon: 'star', say: 'Everything pays twice' },
  jet: { label: 'Jet pack', color: '#7fe3ff', icon: 'rocket', say: 'Up and over' },
  shield: { label: 'Shield', color: '#7da2ff', icon: 'shield', say: 'Takes one hit for you' },
}

export function gearLooks(stock) {
  const small = { shadow: false }
  stock.model('fuse', 170, (s) => s.group({ rot: [0, 0, 0.3] }, () => {
    s.cylinder(0.1, 0.1, 0.24, { color: LAMP, glow: 1.5, rough: 0.1, seg: 12 }); s.cylinder(0.03, 0.03, 0.26, { color: '#fff0cf', glow: 8, seg: 8 })
    for (const k of [-1, 1]) { s.cylinder(0.118, 0.118, 0.1, { at: [0, k * 0.16, 0], color: '#c9a25a', metal: 1, rough: 0.22, seg: 14 }); s.box([0.05, 0.12, 0.016], { at: [0, k * 0.26, 0], color: '#c9a25a', metal: 1, rough: 0.25 }) }
  }), small)
  stock.model('cell', 60, (s) => s.group({ rot: [0, 0, 0.2] }, () => {
    s.cylinder(0.17, 0.17, 0.4, { color: '#23292e', metal: 0.7, rough: 0.35, seg: 16 }); for (const y of [-0.1, 0, 0.1]) s.torus(0.172, 0.022, { at: [0, y, 0], color: '#8ce9ff', glow: 5, seg: 18 })
    for (const k of [-1, 1]) s.cylinder(0.19, 0.19, 0.06, { at: [0, k * 0.21, 0], color: '#aab3b9', metal: 1, rough: 0.25, seg: 16 }); s.cylinder(0.07, 0.06, 0.07, { at: [0, 0.27, 0], color: '#aab3b9', metal: 1, rough: 0.25 })
  }), small)
  stock.model('magnet', 3, (s) => {
    s.torus(0.27, 0.1, { rot: [Math.PI / 2, 0, 0], arc: 0.5, color: '#8e2a1c', rough: 0.35, metal: 0.4, seg: 22 }); for (const k of [-1, 1]) { s.cylinder(0.1, 0.1, 0.2, { at: [k * 0.27, -0.1, 0], color: '#8e2a1c', rough: 0.35, metal: 0.4 }); s.cylinder(0.105, 0.105, 0.13, { at: [k * 0.27, -0.26, 0], color: '#c9ced2', metal: 1, rough: 0.2 }); s.ball(0.05, { at: [k * 0.27, -0.36, 0], color: POWERS.magnet.color, glow: 7 }) }
  }, small)
  stock.model('double', 3, (s) => {
    const c = { color: POWERS.double.color, glow: 5, seg: 6 }
    s.box([0.86, 0.66, 0.08], { at: [0, 0, 0.07], color: DARK, metal: 0.6, rough: 0.4, round: 0.04 })
    s.tube([[-0.02, 0.15, 0], [-0.1, 0.23, 0], [-0.24, 0.23, 0], [-0.32, 0.13, 0], [-0.26, 0, 0], [-0.04, -0.21, 0]].map(([x, y, z]) => [-x, y, z]), 0.032, { ...c, steps: 18 }); s.tube([[0.03, -0.21, 0], [0.34, -0.21, 0]], 0.032, { ...c, steps: 1 })
    s.tube([[-0.08, 0.06, 0], [-0.32, -0.2, 0]], 0.032, { ...c, steps: 1 }); s.tube([[-0.32, 0.06, 0], [-0.08, -0.2, 0]], 0.032, { ...c, steps: 1 })
  }, small)
  stock.model('jet', 3, (s) => {
    s.mirror((k) => { s.capsule(0.13, 0.6, { at: [k * 0.15, 0.02, 0], color: '#6d7880', metal: 0.8, rough: 0.3 }); s.cylinder(0.11, 0.06, 0.13, { at: [k * 0.15, -0.34, 0], color: DARK, metal: 0.8, rough: 0.4 }); s.ball(0.06, { at: [k * 0.15, -0.4, 0], color: POWERS.jet.color, glow: 8 }); s.torus(0.135, 0.016, { at: [k * 0.15, 0.1, 0], color: POWERS.jet.color, glow: 3 }) }); s.box([0.2, 0.36, 0.12], { color: DARK, metal: 0.5 })
  }, small)
  stock.model('shield', 3, (s) => {
    s.loft([{ at: [0, -0.36, 0], w: 0.05, d: 0.03, n: 3 }, { at: [0, -0.18, 0], w: 0.24, d: 0.05, n: 3 }, { at: [0, 0.1, 0], w: 0.3, d: 0.06, n: 4 }, { at: [0, 0.34, 0], w: 0.28, d: 0.05, n: 4 }], { color: '#46536b', metal: 0.7, rough: 0.3 })
    s.box([0.42, 0.03, 0.02], { at: [0, 0.1, -0.075], color: POWERS.shield.color, glow: 5 }); s.box([0.03, 0.44, 0.02], { at: [0, 0.02, -0.075], color: POWERS.shield.color, glow: 5 })
  }, small)

  stock.model('cone', 60, null, { geometry: coneGeometry(5.6, 2.7), material: coneMaterial({ power: 0.15 }), mirror: false, order: 8 })
  stock.model('beam', 4, null, { geometry: upward(coneGeometry(6, 0.42, 0.6)), material: coneMaterial({ power: 0.26, always: true }), mirror: false, order: 8 })
  stock.model('halo', 260, null, { geometry: new THREE.PlaneGeometry(1, 1), material: haloMaterial(), order: 9 })
  stock.model('steam', 30, null, { geometry: new THREE.PlaneGeometry(1, 1), material: steamMaterial(), mirror: false, order: 7 })
}

/** Light that starts at the bottom and fades toward the sky. */
function upward(g) { const uv = g.getAttribute('uv'); for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i)); return g }

/** The jet pack on the runner's back. show(0) hides it, show(1) is full thrust. */
export function createJet(chest) {
  const s = new Sculpt(1)
  s.mirror((k) => s.capsule(0.052, 0.3, { at: [k * 0.2, 0.02, -0.2], color: '#8b959c', metal: 0.8, rough: 0.3 }).cylinder(0.036, 0.055, 0.09, { at: [k * 0.2, -0.19, -0.2], color: DARK, metal: 0.8, rough: 0.4, seg: 14 }).torus(0.054, 0.01, { at: [k * 0.2, 0.08, -0.2], color: POWERS.jet.color, glow: 4, seg: 16 }).box([0.07, 0.05, 0.05], { at: [k * 0.155, 0.05, -0.2], color: DARK }))
  const pack = new THREE.Mesh(bake(s), photoMaterial()), flame = new THREE.InstancedMesh(coneGeometry(1, 0.012, 0.045), coneMaterial({ power: 5, always: true }), 4), M = new THREE.Matrix4()
  pack.castShadow = true; flame.frustumCulled = false; flame.renderOrder = 11; flame.layers.set(2)
  for (let i = 0; i < 4; i++) flame.setColorAt(i, new THREE.Color(i < 2 ? POWERS.jet.color : '#ffffff'))
  chest.add(pack, flame); pack.visible = flame.visible = false
  return {
    show(k) {
      pack.visible = flame.visible = k > 0
      if (k) { for (let i = 0; i < 4; i++) { const thin = i < 2 ? 1 : 0.5, long = (i < 2 ? 1.05 : 0.6) * (0.8 + Math.random() * 0.35) * k; M.makeScale(thin, long, thin).setPosition(i % 2 ? 0.2 : -0.2, -0.22, -0.2); flame.setMatrixAt(i, M) } flame.instanceMatrix.needsUpdate = true }
    },
  }
}

/** Slow steam over a vent, lit warm from below. */
function steamMaterial() {
  const u = { uClock: { value: 0 } }
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: u,
    vertexShader: /* glsl */ `varying vec2 vP; varying float vS;
      void main(){ vP = position.xy * 2.; vS = fract(instanceMatrix[3].z * .37); vec4 mv = viewMatrix * instanceMatrix * vec4(0., 0., 0., 1.); mv.xy += position.xy * vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz)); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `varying vec2 vP; varying float vS; uniform float uClock;
      float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1., 0.)), f.x), mix(h(i + vec2(0., 1.)), h(i + vec2(1., 1.)), f.x), f.y); }
      void main(){ float y = vP.y * .5 + .5; vec2 q = vec2(vP.x * (1.4 - y * .7) + y * .5 * sin(uClock * .3 + vS * 9.), y); float w = n(vec2(q.x * 2.6 + vS * 20., y * 3. - uClock * .55)) * .65 + n(vec2(q.x * 6., y * 6. - uClock * .95)) * .35;
        float a = smoothstep(.34, .8, w) * smoothstep(1., .1, abs(q.x) * 1.5) * smoothstep(0., .14, y) * smoothstep(1., .35, y) * .34; gl_FragColor = vec4(mix(vec3(.5, .34, .2), vec3(.2, .27, .35), y), a); }`,
  })
  m.onBeforeRender = () => { u.uClock.value = performance.now() / 1000 }
  return m
}
