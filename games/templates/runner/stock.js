import { Sculpt, surface, THREE } from '@coinop/engine'

// Draws many copies of a few models. All copies of one model share a draw call
// per surface, so a long course stays cheap. Take a copy, move it, free it.

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), P = new THREE.Vector3(), S = new THREE.Vector3()
const ease = (t) => 1 - (1 - t) ** 3 * (1 - t * 1.6)

class Copy {
  constructor(model, x, y, z, turn, scale) {
    this.model = model
    this.x = this.px = x; this.y = this.py = y; this.z = this.pz = z
    this.turn = this.pturn = turn; this.tilt = this.ptilt = 0; this.roll = this.proll = 0
    this.scale = scale; this.sx = this.sy = this.sz = 1
    /** 0 to 1. New pieces grow in instead of popping up. */
    this.grown = 1; this.shown = true
  }
  /** Moves the copy. Call it from update: the picture blends between updates. */
  set(x, y, z, turn = this.turn, tilt = this.tilt, roll = this.roll) { this.x = x; this.y = y; this.z = z; this.turn = turn; this.tilt = tilt; this.roll = roll; this.model.moving.add(this) }
  show(on) { if (this.shown !== on) { this.shown = on; this.model.dirty = true } return this }
  touch() { this.model.dirty = true }
  grow() { this.grown = 0; this.model.growing.add(this); return this }
  free() { const m = this.model, i = m.copies.indexOf(this); if (i < 0) return; m.copies[i] = m.copies[m.copies.length - 1]; m.copies.pop(); m.moving.delete(this); m.growing.delete(this); m.dirty = true }
}

export function createStock(ctx) {
  const models = new Map()

  /** Adds a model. draw(sculpt) builds it once. max is the most copies alive at the same time. */
  function model(name, max, draw, o = {}) {
    const s = new Sculpt(o.fine ?? 1)
    draw(s)
    const meshes = s.surfaces().map((n) => {
      const m = new THREE.InstancedMesh(s.build(n), o.material ?? surface(n), max)
      m.castShadow = o.shadow !== false; m.receiveShadow = true; m.frustumCulled = false; m.count = 0
      ctx.scene.add(m)
      return m
    })
    models.set(name, { name, max, meshes, copies: [], moving: new Set(), growing: new Set(), dirty: false })
  }

  function take(name, x, y, z, turn = 0, scale = 1) {
    const m = models.get(name)
    if (!m) throw new Error(`There is no model called "${name}". Add it in looks.js.`)
    if (m.copies.length >= m.max) throw new Error(`More than ${m.max} copies of "${name}" at once. Raise its number in looks.js.`)
    const c = new Copy(m, x, y, z, turn, scale)
    m.copies.push(c); m.dirty = true
    return c
  }

  /** Remembers where everything was, before this update moves it. */
  function step(dt) {
    for (const m of models.values()) {
      for (const c of m.moving) { c.px = c.x; c.py = c.y; c.pz = c.z; c.pturn = c.turn; c.ptilt = c.tilt; c.proll = c.roll }
      for (const c of m.growing) { c.grown = Math.min(1, c.grown + dt * 1.7); if (c.grown >= 1) m.growing.delete(c) }
      if (m.moving.size || m.growing.size) m.dirty = true
    }
  }

  /** Writes the picture. alpha blends between the last two updates. */
  function frame(alpha) {
    for (const m of models.values()) {
      if (!m.dirty) continue
      let n = 0
      for (const c of m.copies) {
        if (!c.shown) continue
        const k = c.scale * (c.grown < 1 ? Math.max(0.001, ease(c.grown)) : 1), b = 1 - alpha
        E.set(c.tilt * alpha + c.ptilt * b, c.turn * alpha + c.pturn * b, c.roll * alpha + c.proll * b)
        M.compose(P.set(c.x * alpha + c.px * b, c.y * alpha + c.py * b, c.z * alpha + c.pz * b), Q.setFromEuler(E), S.set(c.sx * k, c.sy * k, c.sz * k))
        for (const mesh of m.meshes) mesh.setMatrixAt(n, M)
        n++
      }
      for (const mesh of m.meshes) { mesh.count = n; mesh.instanceMatrix.needsUpdate = true }
      m.dirty = m.moving.size > 0 || m.growing.size > 0
    }
  }

  const clear = () => { for (const m of models.values()) { m.copies.length = 0; m.moving.clear(); m.growing.clear(); m.dirty = true } }
  return { model, take, step, frame, clear }
}
