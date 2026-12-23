import { THREE } from '@coinop/engine'

// Fits the tray and its card into a screen of any shape. The card lies beside the tray on wide
// screens and above it on tall ones. The camera then steps back just far enough.

export const TRAY = { half: 4.62, back: -5.25, front: 4.74 }

const DEG = Math.PI / 180, dir = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(), rel = new THREE.Vector3()

export class Layout {
  constructor(ctx) {
    this.ctx = ctx; this.pos = new THREE.Vector3(); this.look = new THREE.Vector3(); this.fov = 30; this.width = this.height = 0
    this.refresh()
  }
  /** True when the shape of the screen has changed. Places are worked out again then. */
  refresh() {
    const { width: w, height: h } = this.ctx.renderer
    if (w === this.width && h === this.height) return false
    this.width = w; this.height = h; this.aspect = w / h
    this.side = this.aspect > 1.42
    this.low = h < 520
    /** Where the card lies, how big it is and how much it is turned. */
    this.card = this.side
      ? this.low ? { at: new THREE.Vector3(-7.5, 0.06, 0.1), size: [4.7, 6.9], turn: 0.025 } : { at: new THREE.Vector3(-6.95, 0.06, -0.7), size: [3.8, 5.6], turn: 0.025 }
      : { at: new THREE.Vector3(0, 0.06, -7.25), size: [9.1, 3.1], turn: 0 }
    this.solve()
    return true
  }
  /** Finds the nearest camera that still shows everything. */
  solve() {
    const { side, low, card, width: w, height: h } = this
    const pitch = (side ? (low ? 74 : 64) : 68) * DEG, tan = Math.tan((this.fov / 2) * DEG)
    dir.set(0, -Math.sin(pitch), -Math.cos(pitch)); right.set(1, 0, 0); up.set(0, Math.cos(pitch), -Math.sin(pitch))
    const points = [], put = (x, z, y = 0) => points.push(new THREE.Vector3(x, y, z))
    const { half, back, front } = TRAY
    put(-half, front); put(half, front); put(-half, back, 0.7); put(half, back, 0.7)
    if (side) { put(card.at.x - card.size[0] / 2 - 0.15, card.at.z + card.size[1] / 2); put(-(card.at.x - card.size[0] / 2) - (this.aspect < 1.7 ? 2.2 : 0.4), card.at.z) }
    else { put(-card.size[0] / 2, card.at.z - card.size[1] / 2 - 0.1); put(card.size[0] / 2, card.at.z - card.size[1] / 2 - 0.1) }
    // Room for the score at the top and the buttons at the bottom, in pixels.
    const edge = Math.min(14, w * 0.012), box = side ? { l: edge, r: edge, t: low ? 5 : h * 0.02, b: low ? 5 : h * 0.025 } : { l: edge * 0.6, r: edge * 0.6, t: Math.min(96, h * 0.14), b: Math.min(76, h * 0.1) }
    const L = -1 + (2 * box.l) / w, R = 1 - (2 * box.r) / w, B = -1 + (2 * box.b) / h, T = 1 - (2 * box.t) / h
    const target = this.look.set(0, 0, 0)
    let lo = 6, hi = 160
    for (let i = 0; i < 34; i++) {
      const d = (lo + hi) / 2
      let fits = false
      for (let k = 0; k < 6; k++) {
        let x0 = 9, x1 = -9, y0 = 9, y1 = -9
        for (const p of points) {
          rel.copy(p).sub(target); const depth = d + rel.dot(dir), x = rel.dot(right) / (depth * tan * this.aspect), y = rel.dot(up) / (depth * tan)
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y)
        }
        fits = x1 - x0 <= R - L && y1 - y0 <= T - B
        const dy = ((y0 + y1) / 2 - (B + T) / 2) * d * tan
        if (!side) target.x = 0
        target.addScaledVector(up, dy); target.addScaledVector(dir, target.y / -dir.y)
      }
      if (fits) hi = d; else lo = d
    }
    this.pos.copy(target).addScaledVector(dir, -hi)
    this.pitch = pitch; this.distance = hi
  }
  /** Puts the camera there. lean moves it a little, for the start of a tray. */
  apply(camera, lean = 0) {
    camera.position.copy(this.pos).addScaledVector(dir.copy(this.look).sub(this.pos).normalize(), -lean * 3)
    camera.lookAt(this.look)
    // During a run the engine leaves the shape of the picture alone, so a turned phone needs this.
    if (Math.abs(camera.fov - this.fov) > 0.001 || Math.abs(camera.aspect - this.aspect) > 0.001) { camera.fov = this.fov; camera.aspect = this.aspect; camera.updateProjectionMatrix() }
  }
}
