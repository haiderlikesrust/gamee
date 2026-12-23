import { Sculpt, THREE } from '@coinop/engine'
import { bake, photoMaterial } from './paint.js'

// Draws many copies of a few models, one draw call per model. All models are
// built once in setup, so nothing is made while the player runs.

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), P = new THREE.Vector3(), S = new THREE.Vector3()

/** Boxes thinner than this get plain edges: nobody sees the bevel of a thin bar. */
function plain(s, thin) {
  const box = s.box.bind(s)
  s.box = (size, o) => box(size, Math.min(...size) < thin ? { ...o, round: 0 } : o)
}

class Copy {
  constructor(model, x, y, z, turn, color) {
    this.model = model
    this.x = this.px = x; this.y = this.py = y; this.z = this.pz = z
    this.turn = this.pturn = turn; this.tilt = this.ptilt = 0; this.roll = this.proll = 0
    this.sx = this.sy = this.sz = 1; this.color = color; this.shown = true
  }
  /** Moves the copy. Call it from update: the picture blends between updates. */
  set(x, y, z, turn = this.turn, tilt = this.tilt, roll = this.roll) { this.x = x; this.y = y; this.z = z; this.turn = turn; this.tilt = tilt; this.roll = roll; this.model.moving.add(this); return this }
  size(x, y = x, z = x) { this.sx = x; this.sy = y; this.sz = z; this.model.dirty = true; return this }
  show(on) { if (this.shown !== on) { this.shown = on; this.model.dirty = true } return this }
  free() { const m = this.model, i = m.copies.indexOf(this); if (i < 0) return; m.copies[i] = m.copies[m.copies.length - 1]; m.copies.pop(); m.moving.delete(this); m.dirty = true }
}

export function createStock(ctx) {
  const models = new Map(), white = new THREE.Color('#ffffff')

  /**
   * Adds a model. draw(sculpt) builds it once. max is the most copies at the same time.
   * shadow: throws a shadow. mirror: shows in the wet floor. material: for lights and glass.
   * sharp: all boxes get plain edges, 12 triangles instead of 108. For everything the runner never comes close to.
   */
  function model(name, max, draw, o = {}) {
    let g = o.geometry
    if (!g) { const s = new Sculpt(o.fine ?? 0.7); plain(s, o.sharp ? Infinity : 0.07); draw(s); g = bake(s) }
    const m = { name, max, mesh: null, copies: [], moving: new Set(), dirty: false, geometry: g, look: o }
    room(m); models.set(name, m)
  }

  /** Makes the mesh of a model, with room for m.max copies. */
  function room(m) {
    const { look } = m, mesh = new THREE.InstancedMesh(m.geometry, look.material ?? photoMaterial(), m.max)
    mesh.castShadow = look.shadow !== false && !look.material; mesh.receiveShadow = !look.material; mesh.frustumCulled = false; mesh.count = 0
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(m.max * 3).fill(1), 3)
    if (look.order) mesh.renderOrder = look.order
    if (look.mirror === false) mesh.layers.set(2)
    if (m.mesh) { m.mesh.removeFromParent(); m.mesh.dispose() }
    m.mesh = mesh; ctx.scene.add(mesh)
  }

  function take(name, x, y, z, turn = 0, color = null) {
    const m = models.get(name)
    if (!m) throw new Error(`There is no model called "${name}". Add it in a looks file.`)
    // A long section may need more than planned. A bigger mesh costs a moment, so set max high enough in the looks file.
    if (m.copies.length >= m.max) { m.max = Math.ceil(m.max * 1.6); room(m); m.dirty = true }
    const c = new Copy(m, x, y, z, turn, color ? new THREE.Color(color) : white)
    m.copies.push(c); m.dirty = true
    return c
  }

  /** Remembers where everything was, before this update moves it. */
  function step() {
    for (const m of models.values()) {
      if (!m.moving.size) continue
      for (const c of m.moving) { c.px = c.x; c.py = c.y; c.pz = c.z; c.pturn = c.turn; c.ptilt = c.tilt; c.proll = c.roll }
      m.dirty = true
    }
  }

  /** Writes the picture. alpha blends between the last two updates. */
  function frame(alpha) {
    const b = 1 - alpha
    for (const m of models.values()) {
      if (!m.dirty) continue
      let n = 0
      const paint = m.mesh.instanceColor
      for (const c of m.copies) {
        if (!c.shown) continue
        E.set(c.tilt * alpha + c.ptilt * b, c.turn * alpha + c.pturn * b, c.roll * alpha + c.proll * b)
        M.compose(P.set(c.x * alpha + c.px * b, c.y * alpha + c.py * b, c.z * alpha + c.pz * b), Q.setFromEuler(E), S.set(c.sx, c.sy, c.sz))
        m.mesh.setMatrixAt(n, M); paint.setXYZ(n, c.color.r, c.color.g, c.color.b)
        n++
      }
      m.mesh.count = n; m.mesh.instanceMatrix.needsUpdate = true; paint.needsUpdate = true
      m.dirty = m.moving.size > 0
    }
  }

  const clear = () => { for (const m of models.values()) { m.copies.length = 0; m.moving.clear(); m.dirty = true } }
  return { model, take, step, frame, clear, has: (name) => models.has(name) }
}
