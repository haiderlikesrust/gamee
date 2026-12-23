import { easeOut, THREE } from '@coinop/engine'
import { INK, Sheet, star, wrap, write } from './ink.js'

// A sheet of paper laid over the tray when there is something to decide: the next tray, the shop,
// a spare tray. Buttons are pressed with mouse, finger, keys or gamepad, whichever is in use.

const Y = 1.35, IN = 0.38

export class Slip {
  constructor(ctx, layout) {
    this.ctx = ctx; this.layout = layout; this.root = new THREE.Group(); this.root.visible = false; ctx.scene.add(this.root); ctx.smooth(this.root)
    this.open = false; this.t = 0; this.i = 0; this.hover = -1; this.spots = []; this.at = new THREE.Vector3(); this.mesh = null
    this.build()
  }
  /** The sheet is made while the title is up, so the first one does not wait for it. */
  build() {
    const w = this.layout.side ? 7.4 : 8.2, h = this.layout.side ? 5.7 : 7
    if (this.mesh) { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.sheet.texture.dispose() }
    this.sheet = new Sheet(w, h, this.layout.low ? 130 : 150)
    const edge = new THREE.MeshStandardMaterial({ color: '#cfc4aa', roughness: 0.9 }), face = new THREE.MeshStandardMaterial({ map: this.sheet.texture, color: '#6f6d6a', roughness: 0.95, envMapIntensity: 0.2, emissiveMap: this.sheet.texture, emissive: '#ffffff', emissiveIntensity: 0.3 })
    this.mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.06, h), [edge, edge, face, edge, edge, edge]); this.mesh.castShadow = true; this.root.add(this.mesh)
    this.sheet.draw(() => {})
    if (this.open) this.paint()
  }
  /** o: { title, text, stars (0 to 3, or leave out), facts: [text], buttons: [{ label, small, act }] } */
  ask(o) { this.o = o; this.open = true; this.t = 0; this.i = 0; this.hover = -1; this.root.visible = true; this.shown = 0; this.paint(); this.move(); this.ctx.audio.play('card', { pitch: 0.7 }) }
  close() { this.open = false; this.t = 0 }
  press(i) { const b = this.o?.buttons[i]; if (!this.open || !b || this.t < IN) return false; this.ctx.audio.play('click'); b.act(); return true }
  /** Where button i is in the world, for the bot. */
  spot(i) { const s = this.spots[i]; return s && new THREE.Vector3(s.x + s.w / 2 - this.sheet.w / 2, Y, s.y + s.h / 2 - this.sheet.h / 2) }
  paint() {
    const { o } = this, { side } = this.layout, touch = this.ctx.input.device === 'touch', lit = this.hover >= 0 ? this.hover : touch ? -1 : this.i
    this.sheet.draw((g, w, h) => {
      g.strokeStyle = 'rgba(120,90,50,.5)'; g.lineWidth = 0.03; g.strokeRect(0.22, 0.22, w - 0.44, h - 0.44)
      let y = 0.98
      write(g, o.title, w / 2, y, 0.74, { max: w - 1 }); y += 0.62
      if (o.stars !== undefined) { y += 0.42; for (let k = 0; k < 3; k++) { const on = k < this.shown; star(g, w / 2 + (k - 1) * 1.25, y - (k === 1 ? 0.08 : 0), k === 1 ? 0.62 : 0.52, on ? '#d9a441' : 'rgba(120,90,50,.16)', on ? '#6b4d1c' : 'rgba(120,90,50,.4)') } y += 0.92 }
      const n = o.buttons.length, bh = side ? 1.12 : 1.24, stack = !side && n > 1, foot = h - 0.55 - (stack ? n * bh + (n - 1) * 0.22 : bh)
      if (o.text) wrap(g, o.text, w / 2, (y + foot) / 2 - 0.08, 0.42, w - 1.1, { color: '#4a3d2b' })
      this.spots = o.buttons.map((b, i) => { const wide = stack ? w - 1.2 : Math.min(3.9, (w - 0.9 - (n - 1) * 0.3) / n), all = stack ? 0 : wide * n + 0.3 * (n - 1); return { x: stack ? 0.6 : (w - all) / 2 + i * (wide + 0.3), y: stack ? foot + i * (bh + 0.22) : foot, w: wide, h: bh } })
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
    const { input } = this.ctx, lit = this.hover >= 0 ? this.hover : input.device === 'touch' ? -1 : this.i
    if (`${lit}|${this.shown}` !== this.drawn) this.paint()
  }
  listen() {
    const { input, pointer } = this.ctx, n = this.o.buttons.length
    if (this.t < IN) return
    const on = pointer.present && pointer.kind !== 'touch' && !pointer.down ? this.under() : -1
    if (on !== this.hover) this.hover = on
    if (input.pressed('left') || input.pressed('up')) { this.i = (this.i + n - 1) % n; this.ctx.audio.play('tick') }
    if (input.pressed('right') || input.pressed('down')) { this.i = (this.i + 1) % n; this.ctx.audio.play('tick') }
    if (input.pressed('take')) { this.press(this.i); return }
    if (pointer.released && this.under() >= 0 && !(pointer.start && this.at.distanceTo(pointer.start) > 6)) this.press(this.under())
  }
  under() { if (!this.ctx.pointer.onPlane(Y, this.at)) return -1; const x = this.at.x + this.sheet.w / 2, y = this.at.z + this.sheet.h / 2; return this.spots.findIndex((s) => x > s.x - 0.1 && y > s.y - 0.1 && x < s.x + s.w + 0.1 && y < s.y + s.h + 0.1) }
}

/** A brass plate with a word on it. */
function plate(g, { x, y, w, h }, { label, small }, lit) {
  const f = g.createLinearGradient(0, y, 0, y + h); f.addColorStop(0, lit ? '#f3cd83' : '#d3a75e'); f.addColorStop(0.5, lit ? '#dba950' : '#b88a42'); f.addColorStop(1, lit ? '#b98333' : '#8f682c')
  g.fillStyle = 'rgba(60,40,10,.35)'; g.beginPath(); g.roundRect(x + 0.03, y + 0.08, w, h, 0.14); g.fill()
  g.fillStyle = f; g.beginPath(); g.roundRect(x, y, w, h, 0.14); g.fill(); g.strokeStyle = lit ? '#4a2f08' : 'rgba(74,47,8,.6)'; g.lineWidth = lit ? 0.07 : 0.035; g.stroke()
  for (const k of [0.2, w - 0.2]) { g.fillStyle = 'rgba(70,45,10,.7)'; g.beginPath(); g.arc(x + k, y + h / 2, 0.055, 0, 7); g.fill() }
  write(g, label, x + w / 2, y + h * (small ? 0.36 : 0.5), 0.5, { max: w - 0.7, color: '#231503', weight: 700 })
  if (small) write(g, small, x + w / 2, y + h * 0.73, 0.33, { max: w - 0.7, color: '#3d2809' })
}
