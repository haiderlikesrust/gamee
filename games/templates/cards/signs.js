import { clamp, sculpt, THREE } from '@ploot/engine'
import { badge, canvas, fit, flame, number, PAPER, round, SERIF, texture } from './faces.js'

// Things with writing on them: the two name plates with health and candles, the plate that ends
// your turn, and slips of paper that explain, announce and speak.

const WOOD = '#2a1a11', RIM = '#c09450'

/** A tilted board with a brass rim. Its face is a canvas that is drawn again when something changes. */
class Board {
  constructor(ctx, w, h, px) {
    this.k = canvas(px, Math.round((px * h) / w)); this.g = this.k.getContext('2d'); this.t = texture(this.k); this.h = h
    this.root = new THREE.Group(); ctx.scene.add(this.root); ctx.smooth(this.root)
    this.body = new THREE.Group(); this.root.add(this.body)
    this.body.add(sculpt().box([w + 0.12, h + 0.12, 0.12], { at: [0, 0, -0.07], color: RIM, metal: 0.8, rough: 0.35, round: 0.05 }).box([w * 0.6, 0.5, 0.08], { at: [0, -0.05, -0.2], rot: [0.5, 0, 0], color: '#3a2416' }).mesh())
    this.m = new THREE.MeshStandardMaterial({ map: this.t, emissiveMap: this.t, emissive: '#ffffff', emissiveIntensity: 0.42, roughness: 0.55 })
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), this.m); face.receiveShadow = true; this.body.add(face)
    this.pulse = 0; this.key = ''
  }
  /** Draws only when `key` is new. */
  paint(key, draw) { if (key === this.key) return; this.key = key; this.g.setTransform(1, 0, 0, 1, 0, 0); draw(this.g, this.k.width, this.k.height); this.t.needsUpdate = true }
  update(dt) { this.pulse = Math.max(0, this.pulse - dt * 3.2); this.body.scale.setScalar(this.base * (1 + Math.sin(this.pulse * Math.PI) * 0.09)) }
  wood(g, w, h, tone = WOOD) {
    g.fillStyle = tone; g.fillRect(0, 0, w, h)
    for (let i = 0; i < 26; i++) { g.strokeStyle = `rgba(${i % 2 ? '255,200,140' : '0,0,0'},${0.05 + (i % 5) * 0.012})`; g.lineWidth = 1 + (i % 3); g.beginPath(); const y = (i / 26) * h; g.moveTo(0, y); g.bezierCurveTo(w * 0.3, y + Math.sin(i * 3) * 9, w * 0.7, y - Math.sin(i * 5) * 9, w, y + 3); g.stroke() }
    g.strokeStyle = 'rgba(192,148,80,.55)'; g.lineWidth = 3; round(g, 9, 9, w - 18, h - 18, 14); g.stroke()
  }
}

/** Name, health and candles of one side. It is also what you strike to hurt that side. */
export class NamePlate extends Board {
  constructor(ctx, side) { super(ctx, 3, 0.86, 768); this.side = side; this.shown = { hp: 0 } }
  place(p) { this.root.position.copy(p.at); this.root.rotation.set(-0.72, 0, 0); this.base = p.wide / 3 }
  /** v: { name, sub, hp, max, lit, candles } */
  set(v) {
    this.shown = v
    this.paint(`${v.name}|${v.sub}|${v.hp}|${v.max}|${v.lit}|${v.candles}|${this.mark ?? ''}`, (g, w, h) => {
      this.wood(g, w, h, this.mark ? '#5a2115' : WOOD)
      const low = v.hp <= v.max * 0.3
      badge(g, 'health', 112, h / 2 - 2, 82, low ? '#b5281c' : '#7a221b', RIM); number(g, v.hp, 112, h / 2 - 10, v.hp > 99 ? 82 : 98, '#fff1d2')
      g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.fillStyle = '#f0dfb8'; fit(g, v.name, 222, 104, 318, 66)
      g.fillStyle = '#c4a878'; fit(g, v.sub, 224, 158, 318, 38, 500, 'italic')
      flame(g, w - 148, h / 2 - 8, 56, v.lit > 0 ? '#ff9d3c' : '#59442f'); if (v.lit > 0) flame(g, w - 148, h / 2 + 8, 29, '#ffe3a0')
      number(g, v.lit, w - 72, h / 2 - 22, 84, v.lit > 0 ? '#ffe2a6' : '#a08a68'); g.textAlign = 'center'; g.fillStyle = '#c4a878'; g.font = `500 34px ${SERIF}`; g.fillText(`of ${v.candles}`, w - 72, h - 36)
    })
  }
  /** Red wood while it can be struck. */
  target(on) { const m = on ? 'x' : ''; if (m === (this.mark ?? '')) return; this.mark = m; this.set(this.shown) }
  hit() { this.pulse = 1 }
}

/** The plate you press to end your turn. */
export class EndPlate extends Board {
  constructor(ctx) { super(ctx, 2, 0.8, 512); this.set('theirs') }
  place(p) { this.root.position.copy(p.at); this.root.rotation.set(-0.72, 0, 0); this.base = p.wide / 2 }
  /** state: 'mine', 'done' (nothing left to do), 'theirs'. hint is the key or button to press. left: seconds of the turn, null without a clock. */
  set(state, hint = '', left = null) {
    const late = left !== null && left <= 10
    this.state = state; this.m.emissiveIntensity = state === 'done' || (late && state === 'mine') ? 0.75 : state === 'mine' ? 0.42 : 0.24
    if (left !== null) hint = `${left} s${state !== 'theirs' && hint ? `, ${hint}` : ''}`
    this.paint(`${state}|${hint}`, (g, w, h) => {
      const done = state === 'done', mine = state !== 'theirs'
      this.wood(g, w, h, late && mine ? '#7d2114' : done ? '#a4662a' : mine ? '#46301c' : '#1f1611')
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = done ? '#fff3d4' : mine ? '#ecd6a6' : '#8a7658'; g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 6
      const foot = hint && (mine || left !== null), size = left === null ? 32 : 48
      fit(g, mine ? 'End turn' : 'Their turn', w / 2, h / 2 + 4 - (foot ? size / 2 : 0), w - 70, 84); g.shadowBlur = 0
      if (foot) { g.fillStyle = late ? '#ffd9b0' : done ? '#5a2c0c' : '#b89a68'; g.font = `600 ${size}px ${SERIF}`; g.fillText(hint, w / 2, h - 44) }
    })
  }
}

/** The sign of the innkeeper's shop, where the coin is spent. It hangs in front of the camera. */
export class ShopPlate extends Board {
  constructor(ctx, layout) { super(ctx, 2, 1, 512); this.layout = layout; this.coin = ctx.coin; ctx.camera.add(this.root); this.root.visible = false }
  /** x, y and wide in pixels. on while it is pointed at. */
  show(x, y, wide, on) {
    const { layout: L } = this, { symbol } = this.coin, depth = 4.4
    this.root.visible = true; this.at = { x, y, wide }; L.front(x, y, depth, this.root.position); this.base = (wide * L.unit(depth)) / 2.12
    this.m.emissiveIntensity = on ? 0.95 : 0.5
    this.paint(symbol, (g, w, h) => {
      this.wood(g, w, h, '#4a2f1a'); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#ffe6b4'; g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 6
      fit(g, 'Shop', w / 2, h * 0.4, w - 90, 112); g.fillStyle = '#e0b86a'; fit(g, symbol, w / 2, h * 0.74, w - 90, 58); g.shadowBlur = 0
    })
  }
  hide() { this.root.visible = false }
  has(x, y) { const a = this.at; return this.root.visible && Math.abs(x - a.x) < a.wide * 0.55 && Math.abs(y - a.y) < a.wide * 0.32 }
}

/** A slip of paper held up to the camera. Positions are pixels on the screen. */
export class Slip {
  constructor(ctx, layout) {
    this.ctx = ctx; this.layout = layout; this.k = canvas(1024, 900); this.g = this.k.getContext('2d'); this.t = texture(this.k)
    this.m = new THREE.MeshBasicMaterial({ map: this.t, transparent: true, opacity: 0, depthTest: false, depthWrite: false })
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 900 / 1024), this.m); this.mesh.renderOrder = 30; this.mesh.visible = false; ctx.camera.add(this.mesh)
    this.key = ''; this.on = false; this.high = 0
  }
  /**
   * o: { title, lines: [{ word, text }] or text, foot, wide (pixels), x, y (pixels of its middle, or
   * its top with from: 'top', bottom with from: 'bottom'), dark, snug (paper only as wide as the words) }
   */
  show(o) {
    const lines = typeof o.lines === 'string' ? [{ text: o.lines }] : o.lines ?? [], key = JSON.stringify([o.title, lines, o.foot, o.dark])
    if (key !== this.key) { this.key = key; this.draw(o, lines); this.t.needsUpdate = true; if (!this.on) this.m.opacity = 0 }
    this.on = true; this.o = o
  }
  hide() { this.on = false }
  /** Gone at once, for when nothing is animated any more. */
  off() { this.on = false; this.m.opacity = 0; this.mesh.visible = false }
  draw(o, lines) {
    const { g, k } = this, W = k.width, pad = 46, ink = o.dark ? '#eadcb8' : '#2a1b11', soft = o.dark ? '#d8a95c' : '#8a4a1c', dim = o.dark ? '#a89470' : '#6e5434'
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, k.height); g.textBaseline = 'alphabetic'
    const plan = []; let y = pad
    const put = (text, size, color, weight = 500, style = '', gap = 1.22, lead = '') => {
      g.font = `${style} ${weight} ${size}px ${SERIF}`
      const room = W - pad * 2 - 20; let line = [], x = 0
      const flush = () => { if (line.length) { y += size; plan.push({ y, size, line, wide: x, style }); y += size * (gap - 1); line = []; x = 0 } }
      const words = [...(lead ? lead.split(' ').map((t) => ({ t, b: true })) : []), ...text.split(' ').map((t) => ({ t, b: false }))]
      for (const { t, b } of words) { if (!t) continue; g.font = `${style} ${b ? 700 : weight} ${size}px ${SERIF}`; const w = g.measureText(`${t} `).width; if (x + w > room && line.length) flush(); line.push({ t, w, font: g.font, color: b ? soft : color }); x += w }
      flush()
    }
    if (o.title) { put(o.title, 74, soft, 700, '', 1.12); y += lines.length ? 12 : 0 }
    lines.forEach((l, i) => { if (i) y += 14; put(l.text, o.title ? 52 : 56, ink, 500, l.style ?? '', 1.22, l.word ? `${l.word}.` : '') })
    if (o.foot) { y += 14; put(o.foot, 42, dim, 500, 'italic') }
    const H = Math.min(k.height, y + pad), B = o.snug ? Math.min(W, Math.max(...plan.map((p) => p.wide)) + pad * 2 + 40) : W, X = (W - B) / 2
    g.save(); g.shadowColor = 'rgba(0,0,0,.65)'; g.shadowBlur = 16; g.shadowOffsetY = 5
    round(g, X + 16, 14, B - 32, H - 30, 16); g.fillStyle = o.dark ? 'rgba(20,13,9,.93)' : PAPER; g.fill(); g.restore()
    g.save(); round(g, X + 16, 14, B - 32, H - 30, 16); g.clip()
    if (!o.dark) { const f = g.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, W * 0.62); f.addColorStop(0, 'rgba(120,75,30,0)'); f.addColorStop(1, 'rgba(120,75,30,.38)'); g.fillStyle = f; g.fillRect(0, 0, W, H) }
    g.restore(); g.strokeStyle = o.dark ? 'rgba(192,148,80,.6)' : 'rgba(110,66,28,.55)'; g.lineWidth = 3; round(g, X + 26, 24, B - 52, H - 50, 10); g.stroke()
    g.textAlign = 'left'
    for (const p of plan) { let x = W / 2 - (p.wide - p.size * 0.25) / 2; for (const w of p.line) { g.font = w.font; g.fillStyle = w.color; g.fillText(w.t, x, p.y - p.size * 0.12); x += w.w } }
    this.high = H
  }
  update(dt) {
    this.m.opacity = clamp(this.m.opacity + (this.on ? dt * 7 : -dt * 9)); this.mesh.visible = this.m.opacity > 0.01
    if (!this.mesh.visible || !this.o) return
    const { layout: L } = this, o = this.o, depth = 3.1, tall = (o.wide * this.high) / 1024, all = (o.wide * 900) / 1024
    const mid = o.from === 'top' ? o.y + tall / 2 : o.from === 'bottom' ? o.y - tall / 2 : o.y
    // It hangs in front of the camera, wherever that looks.
    const x = clamp(o.x, o.wide / 2 + 4, L.W - o.wide / 2 - 4), y = clamp(mid, tall / 2 + 4, L.H - tall / 2 - 4) + (all - tall) / 2
    L.front(x, y, depth, this.mesh.position); this.mesh.scale.setScalar(o.wide * L.unit(depth))
  }
}
