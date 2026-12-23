import { easeOut, THREE } from '@coinop/engine'
import { EMPTY, INK, NOTE, PAPER, PLATE, RULE } from './colors.js'
import { Sheet, star, wrap, write } from './ink.js'

// A sheet of paper laid over the tray when there is something to decide: the next tray, the shop,
// a spare tray. Buttons are pressed with mouse, finger, keys or gamepad, whichever is in use.

/** Seconds until the sheet lies there, and until it can be pressed. Who was still clicking away should not end the run with it. */
const Y = 1.35, IN = 0.38, SAFE = 0.6

export class Slip {
  constructor(ctx, layout) {
    this.ctx = ctx; this.layout = layout; this.root = new THREE.Group(); this.root.visible = false; ctx.scene.add(this.root); ctx.smooth(this.root)
    this.open = false; this.t = 0; this.i = 0; this.hover = -1; this.spots = []; this.at = new THREE.Vector3(); this.mesh = null
    this.build()
  }
  /** The button that is lit. A finger lights none, so there it is the first, which is what most players want. */
  get lit() { return this.hover >= 0 ? this.hover : this.ctx.input.device === 'touch' ? 0 : this.i }
  /** The sheet is made while the title is up, so the first one does not wait for it. */
  build() {
    const w = this.layout.side ? 7.4 : 8.2, h = this.layout.side ? 6.8 : 7.3
    if (this.mesh) { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.sheet.texture.dispose() }
    this.sheet = new Sheet(w, h, this.layout.low ? 130 : 150)
    const edge = new THREE.MeshStandardMaterial({ color: PAPER, roughness: 0.9 }), face = new THREE.MeshStandardMaterial({ map: this.sheet.texture, color: '#6f6d6a', roughness: 0.95, envMapIntensity: 0.2, emissiveMap: this.sheet.texture, emissive: '#ffffff', emissiveIntensity: 0.3 })
    this.mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.06, h), [edge, edge, face, edge, edge, edge]); this.mesh.castShadow = true; this.root.add(this.mesh)
    this.sheet.draw(() => {})
    if (this.open) this.paint()
  }
  /** o: { title, text, stars (0 to 3, or leave out), buttons: [{ label, small, act }] }. Up to three buttons, the first one is the largest. */
  ask(o) { this.o = o; this.open = true; this.armed = false; this.t = 0; this.i = 0; this.hover = -1; this.root.visible = true; this.shown = 0; this.paint(); this.move(); this.ctx.audio.play('card', { pitch: 0.7 }) }
  close() { this.open = false; this.t = 0 }
  press(i) { const b = this.o?.buttons[i]; if (!this.open || !b || this.t < SAFE) return false; this.ctx.audio.play('click'); b.act(); return true }
  /** Where button i is in the world, for the bot. */
  spot(i) { const s = this.spots[i]; return s && new THREE.Vector3(s.x + s.w / 2 - this.sheet.w / 2, Y, s.y + s.h / 2 - this.sheet.h / 2) }
  paint() {
    const { o } = this, { side } = this.layout, lit = this.lit
    this.sheet.draw((g, w, h) => {
      g.strokeStyle = RULE; g.lineWidth = 0.03; g.strokeRect(0.22, 0.22, w - 0.44, h - 0.44)
      let y = 0.98
      write(g, o.title, w / 2, y, 0.74, { max: w - 1 }); y += 0.62
      if (o.stars !== undefined) { y += 0.42; for (let k = 0; k < 3; k++) { const on = k < this.shown; star(g, w / 2 + (k - 1) * 1.25, y - (k === 1 ? 0.08 : 0), k === 1 ? 0.62 : 0.52, on ? '#d9a441' : EMPTY[0], on ? EMPTY[1] : RULE) } y += 0.72 }
      // Two stand side by side, or one above the other on an upright screen. Of three the first gets a row of its own.
      const n = o.buttons.length, bh = side ? 1.12 : 1.24, gap = 0.24, rows = n > 2 ? [1, n - 1] : side ? [n] : new Array(n).fill(1), foot = h - 0.55 - rows.length * bh - (rows.length - 1) * gap
      if (o.text) wrap(g, o.text, w / 2, (y + foot) / 2 - 0.08, 0.44, w - 1.1, { color: NOTE })
      const all = w - 1.1; this.spots = []
      rows.forEach((k, r) => { const wide = Math.min(n === 1 ? 3.9 : all, (all - (k - 1) * 0.3) / k), left = (w - wide * k - 0.3 * (k - 1)) / 2; for (let i = 0; i < k; i++) this.spots.push({ x: left + i * (wide + 0.3), y: foot + r * (bh + gap), w: wide, h: bh }) })
      this.spots.forEach((s, i) => plate(g, s, o.buttons[i], i === lit))
    })
    this.drawn = `${lit}|${this.shown}`
  }
  move() { const k = this.open ? easeOut(this.t / IN) : 1 - (this.t / IN) ** 2; this.root.position.set((1 - k) * 15, Y, 0); this.root.rotation.y = (1 - k) * -0.35 }
  update(dt) {
    if (!this.root.visible) return
    this.t = this.t + dt; this.move()
    if (!this.open) { if (this.t > IN) this.root.visible = false; return }
    if (this.o.stars !== undefined && this.shown < this.o.stars && this.t > IN + 0.12 + this.shown * 0.3) { this.shown++; this.ctx.audio.play('star', { pitch: 1 + this.shown * 0.12 }) }
    this.listen()
    if (`${this.lit}|${this.shown}` !== this.drawn) this.paint()
  }
  listen() {
    const { input, pointer } = this.ctx, n = this.o.buttons.length
    if (this.t < SAFE) return
    if (pointer.pressed) this.armed = true
    const on = pointer.present && pointer.kind !== 'touch' && !pointer.down ? this.under() : -1
    if (on !== this.hover) this.hover = on
    if (input.pressed('left') || input.pressed('up')) { this.i = (this.i + n - 1) % n; this.ctx.audio.play('tick') }
    if (input.pressed('right') || input.pressed('down')) { this.i = (this.i + 1) % n; this.ctx.audio.play('tick') }
    if (input.pressed('take')) { this.press(this.i); return }
    // The press has to start on the sheet as well.
    if (pointer.released && this.armed && this.under() >= 0 && !(pointer.start && this.at.distanceTo(pointer.start) > 6)) this.press(this.under())
  }
  under() { if (!this.ctx.pointer.onPlane(Y, this.at)) return -1; const x = this.at.x + this.sheet.w / 2, y = this.at.z + this.sheet.h / 2; return this.spots.findIndex((s) => x > s.x - 0.1 && y > s.y - 0.1 && x < s.x + s.w + 0.1 && y < s.y + s.h + 0.1) }
}

/** A metal plate with a word on it. */
function plate(g, { x, y, w, h }, { label, small }, lit) {
  const f = g.createLinearGradient(0, y, 0, y + h); PLATE[lit ? 'lit' : 'calm'].forEach((c, i) => f.addColorStop(i / 2, c))
  g.fillStyle = 'rgba(40,26,6,.35)'; g.beginPath(); g.roundRect(x + 0.03, y + 0.08, w, h, 0.14); g.fill()
  g.fillStyle = f; g.beginPath(); g.roundRect(x, y, w, h, 0.14); g.fill(); g.strokeStyle = PLATE.letters; g.lineWidth = lit ? 0.07 : 0.03; g.stroke()
  for (const k of [0.2, w - 0.2]) { g.fillStyle = PLATE.letters; g.globalAlpha = 0.7; g.beginPath(); g.arc(x + k, y + h / 2, 0.055, 0, 7); g.fill(); g.globalAlpha = 1 }
  write(g, label, x + w / 2, y + h * (small ? 0.36 : 0.5), 0.5, { max: w - 0.7, color: PLATE.letters, weight: 700 })
  if (small) write(g, small, x + w / 2, y + h * 0.73, 0.34, { max: w - 0.6, color: PLATE.small })
}
