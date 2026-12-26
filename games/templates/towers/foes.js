import { THREE, humanoid } from '@ploot/engine'
import './foe-looks.js'

// Who marches down the road, and what armour, healing and bosses do.
// health and speed are for wave 1. armour is taken off every single hit.

export const FOES = {
  husk: { name: 'Husk', icon: 'person', health: 60, speed: 2.5, supplies: 8, points: 10, leak: 5, scale: 1.5 },
  dasher: { name: 'Runner', icon: 'boot', health: 40, speed: 4.4, supplies: 6, points: 12, leak: 4, scale: 1.42 },
  shield: { name: 'Shield', icon: 'shield', health: 112, speed: 2, armour: 9, supplies: 15, points: 22, leak: 9, scale: 1.5 },
  kite: { name: 'Kite', icon: 'wind', health: 60, speed: 3.2, air: true, supplies: 10, points: 18, leak: 6, scale: 1.4 },
  heap: { name: 'Heap', icon: 'stone', health: 250, speed: 1.75, armour: 2, splits: ['scrap', 3], supplies: 15, points: 30, leak: 12, scale: 1.35 },
  scrap: { name: 'Scrap', icon: 'blade', health: 48, speed: 3.3, supplies: 3, points: 6, leak: 3, scale: 1.4 },
  lantern: { name: 'Lantern', icon: 'heart', health: 145, speed: 2.15, heals: 0.05, supplies: 20, points: 34, leak: 9, scale: 1.5 },
  warden: { name: 'Warden of Rust', icon: 'skull', health: 1300, speed: 1.35, armour: 8, boss: true, tall: 4.1, supplies: 195, points: 500, leak: 50 },
  bell: { name: 'Bell Carrier', icon: 'skull', health: 1700, speed: 1.3, armour: 4, boss: true, tall: 4.3, calls: ['scrap', 4, 7], supplies: 270, points: 900, leak: 60 },
  king: { name: 'Empty King', icon: 'skull', health: 1450, speed: 1.25, armour: 8, boss: true, tall: 4.7, silences: 5, calls: ['kite', 3, 11], supplies: 390, points: 1600, leak: 75 },
}
/**
 * What more people bring upon themselves: so many times as many foes, each with so many times the health. By how many people hold the valley when
 * the wave starts. A boss stays alone and has the health of all of them. pay: so much more a foe leaves behind for all together, see share() in
 * main.js. Less than his health, because more people also have more rocks, horns, gifts and supplies to begin with. The first waves are mild, and
 * tough counts in full from wave 12 on. Measured with the computer player: two to four hold all 25 waves, often with a
 * scratched gate.
 */
export const CREW = { many: [1, 1.5, 1.9, 2.2], tough: [1, 1.8, 2.2, 2.6], pay: [1, 1.15, 1.3, 1.45] }
const toughOf = (crew, wave) => 1 + (CREW.tough[crew - 1] - 1) * Math.min(1, (wave + 2) / 14)
/** Nobody can be hit before he has crossed the bridge. */
const SAFE = 8.5
export const CROWDS = ['husk', 'dasher', 'shield', 'heap', 'scrap', 'lantern']

/** The armies of one run. roads: { upper, lower, sky } made with ctx.path. */
export class Army {
  constructor(ctx, roads, on) { Object.assign(this, { ctx, roads, on, wave: 1, crew: 1, by: null, bosses: [], said: [] }) }
  get all() { return [...this.roads.upper.walkers, ...this.roads.lower.walkers, ...this.roads.sky.walkers] }
  get count() { return this.roads.upper.walkers.length + this.roads.lower.walkers.length + this.roads.sky.walkers.length }

  /** Whose post hits right now has a boost by a rule of the creator. Alone the engine counts it by itself. */
  get power() { return this.by?.boost.damage ?? 1 }
  /** Sends one. lane is 'upper' or 'lower', flyers find their own way. crew: how many people it came for. */
  send(kind, lane, o = {}) {
    const { ctx } = this, p = ctx.params, f = FOES[kind], road = this.roads[f.air ? 'sky' : lane], crew = o.crew ?? this.crew
    const health = f.health * ctx.num('foeHealth') * (1 + p.healthGrowth) ** (this.wave - 1) * (o.weak ?? 1) * toughOf(crew, this.wave) * (f.boss ? CREW.many[crew - 1] : 1)
    const w = road.send(f.boss ? humanoid({ look: kind, height: f.tall }) : kind, {
      health, speed: f.speed * ctx.num('foeSpeed'), scale: f.scale ?? 1, start: o.start, side: f.boss ? 0 : o.side,
      data: { kind, foe: f, lane, crew, armour: f.armour ?? 0, melt: 0, burn: 0, burnFor: 0, brittle: 0, mute: 0, next: f.calls?.[2] ?? 0, quiet: f.silences ?? 0 },
      onEnd: (x) => this.on.leak(x), onDeath: (x) => this.fell(x),
    })
    if (f.boss) this.bosses.push(w)
    return w
  }
  fell(w) {
    const { foe, kind } = w.data
    if (foe.splits && this.count < 280) for (let i = 0; i < foe.splits[1]; i++) this.send(foe.splits[0], w.data.lane, { start: Math.max(0, w.distance - 0.5 + i * 0.6), side: (i - 1) * 0.6, crew: w.data.crew })
    if (foe.boss) this.bosses = this.bosses.filter((b) => b !== w)
    this.on.fell(w, kind)
  }

  /** Every hit goes through here. Armour comes off first, pierce (0 to 1) ignores a share of it. True when it fell. */
  strike(w, amount, o = {}) {
    if (w.dead || w.gone) return false
    const d = w.data, armour = Math.max(0, d.armour - d.melt) * (1 - (o.pierce ?? 0))
    const hit = Math.max(amount * 0.15, amount - armour) * (d.brittle > 0 ? 1.3 : 1)
    if (this.show) return this.fade(w, hit)
    if (o.quiet) return this.wear(w, hit)
    return w.hurt(hit * this.power, { crit: o.big && this.room(w.position) })
  }
  /** Big numbers on top of each other cannot be read, so one spot shows one at a time. */
  room(p) {
    const now = this.ctx.time.now
    this.said = this.said.filter((s) => now - s.at < 0.6 && s.at <= now)
    if (this.said.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < 3)) return false
    this.said.push({ x: p.x, z: p.z, at: now }); return true
  }
  /** Damage without a flash and a number, for fire and mist. What hurt() does by itself, a boost by a rule of the creator, has to be asked for here. */
  wear(w, amount) { if (this.show) return this.fade(w, amount); amount *= this.power; const hit = amount * this.ctx.run.boost('damage'); if (w.health > hit) { w.health -= hit; return false } return w.hurt(amount) }

  /** Behind the title nobody hears a fight and nothing is counted. */
  fade(w, amount) {
    w.data.life = (w.data.life ?? w.health) - amount; if (w.data.life > 0) return false
    const at = w.center(new THREE.Vector3()); this.ctx.fx.burst({ at, count: 12, color: '#c9e6ec', color2: '#6f7a80', speed: 2.6, size: 0.4, grow: 1.8, life: 0.7, shape: 'smoke', alpha: 0.5 }); w.remove(); return true
  }

  /** Foes near a point, nearest to the gate first. */
  near(at, reach, o = {}) {
    const out = []
    for (const road of [this.roads.upper, this.roads.lower, this.roads.sky]) {
      if (road === this.roads.sky && o.ground) continue
      for (const w of road.walkers) { const d = Math.hypot(w.position.x - at.x, w.position.z - at.z); if (d <= reach + w.radius * 0.5 && d >= (o.least ?? 0) && w.distance > SAFE) { w.data.left = road.length - w.distance; out.push(w) } }
    }
    return out.sort((a, b) => a.data.left - b.data.left)
  }

  step(dt) {
    for (const w of this.all) {
      const d = w.data, f = d.foe
      d.brittle -= dt; d.mute -= dt
      if (d.burnFor > 0) { d.burnFor -= dt; if (this.wear(w, d.burn * dt)) continue }
      if (f.heals && d.mute <= 0) this.heal(w, dt)
      if (f.calls && (d.next -= dt) <= 0) { d.next = f.calls[2]; this.call(w) }
      if (f.silences && (d.quiet -= dt) <= 0) { d.quiet = f.silences; this.on.silence(w) }
    }
  }
  /** A lantern gives those around it a share of their health every second. Fire stops it. */
  heal(w, dt) {
    const near = this.near(w.position, 4.2); let any = false
    for (const o of near) if (o !== w && !o.data.foe.boss && o.health < o.maxHealth && o.data.mute <= 0) { o.health = Math.min(o.maxHealth, o.health + o.maxHealth * w.data.foe.heals * dt); any = true }
    w.data.pulse = (w.data.pulse ?? 0) - dt
    if (any && w.data.pulse <= 0) { w.data.pulse = 1.6; this.ctx.fx.ring(w.position, { color: '#8a7434', radius: 3.4, life: 0.7, glow: 0.5 }); this.ctx.audio.play('soft', { at: w.position, volume: 0.35 }) }
  }
  call(w) {
    const { ctx } = this, [kind, n] = w.data.foe.calls, lane = w.data.lane
    ctx.fx.ring(w.position, { color: '#8dffcf', radius: 7, life: 0.9, glow: 2 }); ctx.audio.play('toll', { at: w.position }); ctx.fx.shake(0.12)
    if (this.count < 260) for (let i = 0; i < n; i++) this.send(kind, lane, { start: FOES[kind].air ? Math.max(2, w.progress * this.roads.sky.length - 3 + i) : Math.max(2, w.distance - 2.4 - i * 0.7), side: (i % 2 ? 1 : -1) * 0.6, weak: 0.7, crew: w.data.crew })
  }
  /** Pushes everybody back when a spare gate goes up. */
  drive(metres) { for (const w of this.all) { w.distance = Math.max(0, w.distance - metres); w.stun(0.8) } }
}
