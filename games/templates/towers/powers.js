import { THREE, TAU } from '@ploot/engine'

// The two active powers. Both get stronger or longer with gifts (see gifts.js).
//  rockfall: loose stones come down on a stretch of road
//  horn:     every post works twice as fast for a while

export class Powers {
  /** camp: whose they are, see crew.js. Alone it is left out. */
  constructor(ctx, army, posts, camp, model) {
    Object.assign(this, { ctx, army, posts, camp, stones: [] })
    this.model = model ?? ctx.copies((s) => s.rock(0.74, { seed: 21, detail: 1, color: '#8b847a', surface: 'rock' }), { max: 24 })
    this.reset()
  }
  reset() { for (const s of this.stones) s.model.remove(); Object.assign(this, { stones: [], rock: 0, horn: 0, rockScale: 1, rockWait: 1, hornExtra: 0, power: 0, under: new Set() }) }
  /** The player here has done it himself. */
  get own() { return !this.camp || this.camp.me }
  /** Metres that a rockfall covers. */
  get radius() { return 2.6 }
  /** 1 right after use, 0 when ready. */
  get rockCool() { return Math.max(0, this.rock / (this.ctx.params.rockfallWait * this.rockWait)) }
  get hornCool() { return Math.max(0, this.horn / this.ctx.params.hornWait) }

  fall(at) {
    if (this.rock > 0) return false
    const { ctx } = this, p = ctx.params
    this.rock = p.rockfallWait * this.rockWait
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU * 2.4, r = i ? this.radius * (0.35 + 0.62 * ((i * 3) % 7) / 7) : 0, x = at.x + Math.sin(a) * r, z = at.z + Math.cos(a) * r
      this.stones.push({ x, z, y: ctx.physics.fieldAt(x, z) + 0.35, t: 0.55 + i * 0.1, model: null, spin: i * 1.7 })
    }
    // The army grows, so the stones hit harder too.
    this.power = (p.rockfallDamage / 3) * this.rockScale * (1 + p.healthGrowth * 0.8) ** Math.max(0, this.army.wave - 1)
    this.under = new Set(); if (this.own) ctx.moment('rocks-fall')
    // The road gives a place without a height, and nobody can say how far away a sound without one is.
    const spot = new THREE.Vector3(at.x, ctx.physics.fieldAt(at.x, at.z) + 0.1, at.z)
    ctx.fx.warn(spot, this.radius, 0.7, '#ffb35c'); ctx.audio.play('rumble', { at: spot, volume: 0.8 })
    return true
  }
  blow() {
    if (this.horn > 0) return false
    const { ctx, own } = this, camp = this.camp ?? this.posts.mine; this.horn = ctx.num('hornWait'); camp.horn = ctx.num('hornSeconds') + this.hornExtra
    if (own) this.ctx.moment('horn-blown'); this.ctx.audio.play('bighorn', { volume: own ? 0.8 : 0.4 }); if (own) this.ctx.fx.tint('#ffcf7a', 0.16, 0.7)
    for (const t of this.posts.list) if (t.owner === camp) this.ctx.fx.ring(t.at, { color: '#ffd68a', radius: 1.9, life: 0.7, glow: 2 })
    return true
  }
  step(dt) {
    this.rock = Math.max(0, this.rock - dt); this.horn = Math.max(0, this.horn - dt)
    const { fx, audio } = this.ctx; this.army.by = this.camp ?? this.posts.mine
    for (let i = this.stones.length - 1; i >= 0; i--) {
      const s = this.stones[i]; s.t -= dt
      if (s.t > 0.55) continue
      // Falls the last half second.
      const k = 1 - Math.max(0, s.t) / 0.55
      s.model ??= this.model.add({ at: [s.x - 2, s.y + 15, s.z - 3], scale: 0.9 + (s.spin % 0.5) })
      s.model.position.set(s.x - (1 - k) * 2, s.y + (1 - k * k) * 15, s.z - (1 - k) * 3); s.model.rotation.set(s.spin + k * 5, s.spin, k * 2)
      if (s.t > 0) continue
      const at = new THREE.Vector3(s.x, s.y - 0.2, s.z); s.model.remove(); this.stones.splice(i, 1)
      fx.dust(at, 5, '#b8a384'); fx.debris(at, { color: '#8b847a', count: 8, size: 0.16, speed: 5.5 }); fx.decal(at, UP, { color: '#6f5b43', size: 1.1, life: 7, alpha: 0.5 }); fx.shake(0.1); audio.play('thud', { at, volume: 0.6, pitch: 0.75 + Math.random() * 0.2 })
      for (const w of this.army.near(at, 1.8, { ground: true })) { if (!this.under.has(w) && this.under.add(w).size === 5 && this.own) this.ctx.moment('rocks-hit'); w.stun(w.data.foe.boss ? 0.15 : 0.5); this.army.strike(w, this.power, { pierce: 0.5, big: true }) }
    }
  }
}
const UP = new THREE.Vector3(0, 1, 0)
