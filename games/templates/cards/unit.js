import { clamp, damp, easeOut, THREE } from '@coinop/engine'
import { card } from './cards.js'
import { canvas, drawTile, texture, TILE } from './faces.js'
import { figure } from './figures.js'
import { cardMesh, Glow, paperMaterial } from './pieces.js'

// One creature on the table: its card, the figure standing on it and the numbers in front.
// It shows what stage.js tells it. The rules live in rules.js.

const FLAT = -Math.PI / 2
/** The figure stands behind the numbers. */
const BACK = 0.26
const POOL = []

function tile() {
  const t = POOL.pop()
  if (t) return t
  const k = canvas(TILE.w, TILE.h), tex = texture(k), m = paperMaterial(tex, 0.2); m.color.set('#cdbb98')
  return { k, tex, m }
}

export class Unit {
  constructor(ctx, printer, side, v, from, gold) {
    this.ctx = ctx; this.side = side; this.uid = v.uid; this.id = v.id; this.card = card(v.id); this.v = { attack: v.attack, health: v.health, full: v.health, words: v.words, asleep: false }
    this.home = new THREE.Vector3(); this.age = 0; this.gone = 0; this.state = ''; this.lunge = null; this.shake = 0
    this.root = new THREE.Group(); this.root.position.copy(from); ctx.scene.add(this.root); ctx.smooth(this.root)
    this.paper = tile()
    this.body = cardMesh(this.paper.m, side === 0 ? printer.back : printer.rivalBack); this.body.rotation.x = FLAT; this.root.add(this.body)
    this.glow = new Glow(this.body, -0.013)
    this.redraw()
    // The figure is its own object, so it can leave its card to strike.
    this.fig = ctx.add(figure(this.card, { gold: gold && side === 0 }), { at: from })
    this.fig.object.visible = false
    this.turn = side === 0 ? Math.PI - 1.2 : -0.68
    this.fig.object.rotation.y = this.turn
    this.rise = 0
  }

  redraw() { drawTile(this.paper.k, this.card, this.v); this.paper.tex.needsUpdate = true }
  set(o) { Object.assign(this.v, o); this.redraw() }

  /** 'ready' can strike, 'aimed' can be struck, 'picked' is the one you chose, '' is none of these. */
  mark(state) {
    if (state === this.state) return
    this.state = state
    const [c, p] = { ready: ['#ffb24a', 0.8], aimed: ['#ff4a2a', 1.25], friend: ['#ffd76a', 1.2], picked: ['#fff0c0', 1.7], '': [null, 0] }[state]
    this.glow.set(c, p)
  }

  /** Runs at another creature or a name plate. hit() is called when it arrives. */
  strike(to, seconds, hit) {
    this.lunge = { to: to.clone(), t: 0, for: seconds, hit, back: 0 }
    this.fig.attack(seconds * 1.7)
  }
  hurt(color = '#ff6a4a') { this.fig.flash(color, 0.2, 0.7); this.shake = 1 }
  /** Falls and burns away. */
  fall() { this.gone = 0.0001; this.fig.die(); this.mark('') }
  /** Slides off the table to a point, back to a hand. */
  leave(to) { this.home.copy(to); this.gone = 0.0001; this.quick = true; this.mark('') }

  /** Where numbers and sparks appear. */
  top(out) { const p = this.fig.object.position; return out.set(p.x, Math.max(0.35, this.high() + 0.2), p.z) }
  high() { return (this.fig.high || this.fig.height * 0.6) }

  /** Returns false when it is gone for good. */
  update(dt) {
    this.age += dt
    const r = this.root.position, f = this.fig.object
    r.x = damp(r.x, this.home.x, 13, dt); r.z = damp(r.z, this.home.z, 13, dt); r.y = this.home.y + Math.max(0, 0.5 - this.age * 2.4) * (this.quick ? 0 : 1)
    this.shake = Math.max(0, this.shake - dt * 4)
    this.body.rotation.z = Math.sin(this.shake * 26) * this.shake * 0.07
    this.glow.update(dt)
    // It climbs out of the paper once the card lies still.
    this.rise = clamp(this.rise + (this.age > 0.12 ? dt * 2.3 : 0))
    f.visible = this.age > 0.12
    const k = easeOut(this.rise), sunk = -(this.fig.height + this.fig.high) * (1 - k) * 1.05, x = r.x, z = r.z - BACK
    let px = x, pz = z, py = this.fig.high * k + sunk
    if (this.lunge) {
      const l = this.lunge
      if (l.back === 0) {
        l.t += dt
        const u = clamp(l.t / l.for), w = u < 0.35 ? -0.16 * Math.sin((u / 0.35) * Math.PI * 0.5) : -0.16 + 1.16 * ((u - 0.35) / 0.65) ** 2
        px = x + (l.to.x - x) * w * 0.86; pz = z + (l.to.z - z) * w * 0.86; py += Math.max(0, w) * 0.22 + (l.to.y - 0.1) * Math.max(0, w)
        const yaw = Math.atan2(l.to.x - x, l.to.z - z), d = Math.atan2(Math.sin(yaw - this.turn), Math.cos(yaw - this.turn)); f.rotation.y = this.turn + d * clamp(u * 3)
        if (u >= 1) { l.hit?.(); l.back = 0.0001; l.px = px; l.py = py; l.pz = pz; l.yaw = f.rotation.y }
      } else {
        l.back = Math.min(1, l.back + dt / 0.42)
        const e = easeOut(l.back)
        px = l.px + (x - l.px) * e; pz = l.pz + (z - l.pz) * e; py = l.py + (py - l.py) * e + Math.sin(e * Math.PI) * 0.12; f.rotation.y = l.yaw + (this.turn - l.yaw) * e
        if (l.back >= 1) this.lunge = null
      }
    }
    f.position.set(px, py, pz)
    // A sleeping creature sinks a little and stops moving.
    if (this.v.asleep) f.position.y -= this.fig.high * 0.55
    if (!this.gone) return true
    this.gone += dt
    if (this.quick) { this.body.scale.setScalar(Math.max(0.01, 1 - this.gone * 3)); f.scale.multiplyScalar(0.86); return this.gone < 0.34 }
    this.body.scale.setScalar(Math.max(0.01, 1 - clamp(this.gone - 0.5) * 3.2)); f.position.y -= clamp(this.gone - 0.25) * 1.6
    return this.gone < 0.85
  }

  dispose() { this.fig.dispose(); this.root.removeFromParent(); this.glow.m.dispose(); POOL.push(this.paper) }
}
