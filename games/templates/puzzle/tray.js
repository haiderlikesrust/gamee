import { sculpt, THREE } from '@coinop/engine'
import { BRASS, CAST, EBONY, GOLD, PLATE, SCREW, SUNK } from './colors.js'
import { CELLS, colOf, rowOf } from './grid.js'

// The tray itself: black velvet in an ebony frame with brass fittings. Stones come out from under
// the rail at the back. Plates and ice are laid on it for each tray.

export const TYPE = 'Optima, Candara, "Gill Sans", "Segoe UI", sans-serif'
export const at = (i, y = 0) => new THREE.Vector3(colOf(i) - 3.5, y, rowOf(i) - 3.5)

const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c }

/** Velvet: the nap is brushed one way on every other cell, which makes the board without any lines. */
function velvet() {
  const n = 1024, c = canvas(n, n), g = c.getContext('2d'), u = n / 8
  for (let r = 0; r < 8; r++) for (let k = 0; k < 8; k++) {
    const light = (r + k) % 2 === 0, x = k * u, y = r * u, f = g.createLinearGradient(x, y, x + (light ? u : 0), y + u)
    f.addColorStop(0, light ? '#34353f' : '#1d1e25'); f.addColorStop(1, light ? '#2a2b34' : '#17181e')
    g.fillStyle = f; g.fillRect(x, y, u, u)
    // The seam is a soft groove.
    g.strokeStyle = 'rgba(4,4,7,.55)'; g.lineWidth = 3; g.strokeRect(x, y, u, u)
    // A dent where a stone lies.
    const d = g.createRadialGradient(x + u / 2, y + u / 2, u * 0.05, x + u / 2, y + u / 2, u * 0.46); d.addColorStop(0, 'rgba(0,0,0,.42)'); d.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = d; g.fillRect(x, y, u, u)
  }
  const im = g.getImageData(0, 0, n, n), d = im.data
  for (let i = 0; i < d.length; i += 4) { const k = 0.86 + Math.random() * 0.3; d[i] *= k; d[i + 1] *= k; d[i + 2] *= k }
  g.putImageData(im, 0, 0)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8
  const m = new THREE.MeshStandardMaterial({ map: t, roughness: 1, envMapIntensity: 0.3 })
  // Pile stands up, so velvet shines at its edges and where it turns away from the light.
  m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight += diffuseColor.rgb * vec3(.75, .8, 1.) * pow(1. - abs(dot(normal, normalize(vViewPosition))), 2.) * 3.;\n#include <opaque_fragment>') }
  return m
}

function frame(wood) {
  const s = sculpt(), h = 0.62, w = 0.52, o = 4 + w / 2
  s.box([9.1, 0.16, 10.1], { at: [0, -0.06, -0.26], ...wood })
  // Sides and the near rail.
  s.mirror((d) => s.box([w, h, 9.5], { at: [o * d, h / 2, -0.24], ...wood, round: 0.07 }))
  s.box([8 + w * 2, h, w], { at: [0, h / 2, o], ...wood, round: 0.07 })
  // The deep rail at the back, stones wait under it.
  s.box([8 + w * 2, h + 0.12, 1.2], { at: [0, h / 2 + 0.06, -4.62], ...wood, round: 0.09 })
  // A thin line of brass let into the wood.
  const line = { ...BRASS, round: 0.008 }
  s.mirror((d) => s.box([0.045, 0.03, 7.3], { at: [(o + 0.06) * d, h + 0.002, 0.05], ...line }))
  s.box([7.4, 0.03, 0.045], { at: [0, h + 0.002, o + 0.06], ...line })
  s.box([7.4, 0.03, 0.045], { at: [0, h + 0.122, -5.1], ...line })
  // Brass: a lip all around the velvet, corners with screws.
  s.mirror((d) => s.box([0.07, 0.07, 8.06], { at: [4.03 * d, h + 0.005, 0], ...BRASS, round: 0.02 }))
  s.box([8.1, 0.07, 0.07], { at: [0, h + 0.005, 4.03], ...BRASS, round: 0.02 }); s.box([8.1, 0.07, 0.07], { at: [0, h + 0.125, -4.03], ...BRASS, round: 0.02 })
  s.mirror((d) => {
    for (const z of [o - 0.08, -4.9]) { const y = z > 0 ? h : h + 0.12; s.box([0.86, 0.05, 0.36], { at: [d * (o - 0.16), y + 0.012, z + (z > 0 ? 0.06 : -0.1)], ...BRASS, round: 0.015 }); s.box([0.36, 0.05, 0.86], { at: [d * (o + 0.08), y + 0.012, z + (z > 0 ? -0.18 : 0.14)], ...BRASS, round: 0.015 }); s.cylinder(0.075, 0.075, 0.03, { at: [d * (o + 0.06), y + 0.05, z + (z > 0 ? 0.04 : -0.08)], ...SCREW, seg: 12 }) }
  })
  return s
}

/** Notches in the near rail that light up when a key is wanted. */
function gates() {
  const s = sculpt()
  s.cylinder(0.13, 0.13, 0.05, { at: [0, 0.63, 0], ...BRASS, seg: 18 }); s.cylinder(0.065, 0.065, 0.06, { at: [0, 0.635, -0.03], color: '#050505', rough: 1, seg: 12 }); s.box([0.05, 0.06, 0.12], { at: [0, 0.635, 0.05], color: '#050505', rough: 1, round: 0.005 })
  return s
}

/** The name engraved on the back rail. */
class NamePlate {
  constructor() {
    this.c = canvas(1024, 150); this.g = this.c.getContext('2d'); this.t = new THREE.CanvasTexture(this.c); this.t.colorSpace = THREE.SRGBColorSpace; this.t.anisotropy = 8
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 0.79), new THREE.MeshStandardMaterial({ map: this.t, metalness: 0.55, roughness: 0.38, color: PLATE.face }))
    this.mesh.rotation.x = -Math.PI / 2; this.mesh.position.set(0, 0.748, -4.62); this.mesh.receiveShadow = true
  }
  write(text) {
    const { g } = this, w = 1024, h = 150
    g.fillStyle = PLATE.face; g.fillRect(0, 0, w, h)
    for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${i % 2 ? '255,240,205' : '70,42,10'},.05)`; g.fillRect(0, Math.random() * h, w, 1) }
    g.strokeStyle = 'rgba(64,38,8,.75)'; g.lineWidth = 3; g.strokeRect(12, 12, w - 24, h - 24)
    for (const x of [36, w - 36]) { g.beginPath(); g.arc(x, h / 2, 9, 0, 7); g.fillStyle = PLATE.calm[2]; g.fill() }
    g.textAlign = 'center'; g.textBaseline = 'middle'
    let px = 68; do g.font = `600 ${px--}px ${TYPE}`; while (g.measureText(text).width > w - 130)
    g.fillStyle = PLATE.shine; g.fillText(text, w / 2, h / 2 + 6); g.fillStyle = PLATE.letters; g.fillText(text, w / 2, h / 2 + 3)
    this.t.needsUpdate = true
  }
}

const ICE = /* glsl */ `
varying vec2 vUv; varying vec3 vW, vLook;
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y); }
void main() {
  vec2 q = abs(vUv - .5) * 2.; float edge = max(q.x, q.y), body = 1. - smoothstep(.93, .97, edge);
  /* Frost feathers: noise stretched along lines that fork. */
  vec2 w = vW.xz * 3.1; float feather = abs(noise(w * vec2(1., 2.6) + noise(w * 2.) * 2.) - .5) * 2.; feather = pow(1. - feather, 5.);
  float veins = pow(1. - abs(noise(w * vec2(3.2, 1.1) + 7. + noise(w * 1.7) * 1.6) - .5) * 2., 9.);
  float thick = vLook.r, rim = smoothstep(.72, .95, edge) * body;
  vec3 c = mix(vec3(.2, .33, .42), vec3(.78, .9, .98), clamp(feather * .7 + veins * .8 + rim * .7 + (thick - 1.) * .4, 0., 1.));
  /* A bright bevel on the lamp side and a dark one opposite: a slab, not a stain. */
  float bevel = smoothstep(.8, .93, edge) * body, lit = step(abs(vUv.x - .5), abs(vUv.y - .5)) > .5 ? sign(vUv.y - .5) : sign(.5 - vUv.x);
  c += bevel * lit * .3;
  float a = body * clamp((.42 + feather * .35 + veins * .4 + rim * .5) * (.72 + .5 * (thick - 1.)), 0., .97);
  gl_FragColor = vec4(c * (.5 + vLook.b), a * vLook.g);
}`

export class Tray {
  constructor(ctx) {
    this.ctx = ctx
    const { scene } = ctx, put = (m, cast = true) => { m.traverse?.((o) => { if (o.isMesh) { o.castShadow = cast; o.receiveShadow = true } }); scene.add(m); return m }
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), velvet()); cloth.rotation.x = -Math.PI / 2; cloth.position.y = 0.03; put(cloth, false)
    this.frames = [put(frame(EBONY).mesh()), put(frame(GOLD).mesh())]; this.gild(false)
    this.name = new NamePlate(); scene.add(this.name.mesh)
    const g = sculpt(); for (let c = 0; c < 8; c++) g.append(gates(), new THREE.Matrix4().makeTranslation(c - 3.5, 0, 4.3))
    this.locks = put(g.mesh(), false); this.locks.visible = false
    this.plates = ctx.copies((s) => {
      s.box([0.98, 0.56, 0.98], { at: [0, 0.28, 0], ...CAST, round: 0.09 }); s.box([0.7, 0.02, 0.7], { at: [0, 0.566, 0], ...SUNK, round: 0.008 })
      for (const x of [-0.38, 0.38]) for (const z of [-0.38, 0.38]) s.cylinder(0.05, 0.05, 0.03, { at: [x, 0.57, z], ...SCREW, seg: 10 })
      s.torus(0.2, 0.014, { at: [0, 0.578, 0], ...BRASS, seg: 24 }); s.torus(0.1, 0.012, { at: [0, 0.578, 0], ...BRASS, seg: 20 })
    }, { max: CELLS })
    this.ice = ctx.copies((s) => s.geometry(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), { max: CELLS, shadow: false })
    for (const m of this.ice.meshes) {
      m.geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2)); m.renderOrder = 1
      m.material = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fragmentShader: ICE, vertexShader: 'varying vec2 vUv; varying vec3 vW, vLook; void main() { vUv = uv; vLook = instanceColor; vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }' })
    }
    this.frost = new Map()
  }
  /** Sets the tray for a grid. text goes on the plate. */
  lay(grid, text, keys) {
    this.name.write(text); this.locks.visible = keys
    this.plates.clear(); this.ice.clear(); this.frost.clear()
    for (let i = 0; i < CELLS; i++) {
      if (grid.plate[i]) this.plates.add({ at: at(i, 0) })
      else if (grid.ice[i]) { const c = this.ice.add({ at: at(i, 0.05) }); c.color.setRGB(grid.ice[i], 1, 0.35); this.frost.set(i, { copy: c, flash: 0 }) }
    }
  }
  /** A layer of ice breaks. */
  thaw(cell, left) { const f = this.frost.get(cell); if (!f) return; f.flash = 1; f.left = left }
  update(dt) {
    for (const [i, f] of this.frost) {
      if (f.left === undefined) continue
      f.flash = Math.max(0, f.flash - dt * 3.4)
      f.copy.color.setRGB(Math.max(1, f.left), f.left ? 1 : f.flash, 0.35 + f.flash * 2.2)
      if (f.flash > 0) continue
      if (f.left) f.left = undefined; else { f.copy.remove(); this.frost.delete(i) }
    }
  }
  /** Gold fittings for those who hold enough of the coin. */
  gild(on) { this.frames[0].visible = !on; this.frames[1].visible = on }
}
