import { THREE, TAU, clamp } from '@ploot/engine'

// What each kind of post does when it is ready. posts: see posts.js, army: see foes.js.
// A shot that flies is a small object in Shots, everything else hits at once.

const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3()
/** The chest of a foe. Kites fly above their own origin. */
export const chest = (w, out = B) => { w.center(out); if (w.data.foe.air) out.y += 1; return out }
/** Where it will be after some seconds. */
const ahead = (w, seconds, out) => { chest(w, out); if (!w.dead && !w.gone) { out.x += w.velocity.x * seconds; out.z += w.velocity.z * seconds } return out }

/** Bolts, stones and pots in the air. */
export class Shots {
  constructor(ctx, army) {
    Object.assign(this, { ctx, army, list: [], fires: [] })
    this.kinds = {
      bolt: ctx.copies((s) => { s.cylinder(0.026, 0.026, 0.95, { rot: [Math.PI / 2, 0, 0], color: '#7d6248', seg: 5 }); s.spike([0, 0, 0.45], [0, 0, 0.72], 0.055, { color: '#cfd5da', metal: 0.7, rough: 0.3, seg: 5 }); s.box([0.14, 0.012, 0.2], { at: [0, 0, -0.42], color: '#b84a32' }) }, { max: 64 }),
      lance: ctx.copies((s) => { s.cylinder(0.05, 0.05, 1.9, { rot: [Math.PI / 2, 0, 0], color: '#4e5257', metal: 0.7, rough: 0.35, seg: 6 }); s.spike([0, 0, 0.9], [0, 0, 1.5], 0.13, { color: '#dfe6ea', metal: 0.8, rough: 0.2, seg: 6 }) }, { max: 24 }),
      stone: ctx.copies((s) => s.rock(0.42, { seed: 3, detail: 1, color: '#8d867b', surface: 'rock' }), { max: 32 }),
      boulder: ctx.copies((s) => s.rock(0.78, { seed: 8, detail: 1, color: '#8d867b', surface: 'rock' }), { max: 24 }),
      pot: ctx.copies((s) => { s.ball(0.21, { color: '#a4633f', seg: 10 }); s.ball(0.15, { at: [0, 0.14, 0], color: '#ff9a3c', glow: 5, seg: 8 }) }, { max: 32 }),
    }
  }
  reset() { for (const s of this.list) s.model.remove(); this.list = []; this.fires = [] }
  /** high: how far the shot rises on its way. land(at) runs where it comes down. */
  /** by: whose post it was. */
  throw(kind, from, w, seconds, high, land) {
    const to = ahead(w, seconds, new THREE.Vector3()); if (high) to.y = w.position.y + 0.1
    this.list.push({ model: this.kinds[kind].add({ at: [from.x, from.y, from.z] }), from: from.clone(), to, w: high ? null : w, t: 0, seconds, high, land, kind, by: this.army.by })
  }
  step(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const s = this.list[i]; s.t = Math.min(1, s.t + dt / s.seconds)
      if (s.w && !s.w.dead && !s.w.gone) chest(s.w, s.to)
      const m = s.model, x = m.position.x, y = m.position.y, z = m.position.z
      m.position.lerpVectors(s.from, s.to, s.t); m.position.y += Math.sin(s.t * Math.PI) * s.high
      if (s.high) { m.rotation.x += dt * 5; m.rotation.y += dt * 2 } else { const dx = m.position.x - x, dy = m.position.y - y, dz = m.position.z - z; m.rotation.set(-Math.atan2(dy, Math.hypot(dx, dz)), Math.atan2(dx, dz), 0) }
      if (s.t < 1) continue
      m.remove(); this.list.splice(i, 1); this.army.by = s.by; s.land(s.to)
    }
    this.burn(dt)
  }
  /** Everything in the air comes down now. Somebody comes late, and a shot under way cannot be sent to him. */
  settle() { for (const s of this.list.splice(0)) { if (s.w && !s.w.dead && !s.w.gone) chest(s.w, s.to); s.model.remove(); this.army.by = s.by; s.land(s.to) } }
  /** Ground that burns for a while. */
  fire(at, radius, damage, seconds, mute) { this.fires.push({ at: at.clone(), radius, damage, left: seconds, puff: 0, mute, by: this.army.by }); if (this.fires.length > 24) this.fires.shift() }
  burn(dt) {
    const { fx } = this.ctx
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i]; f.left -= dt; f.puff -= dt; this.army.by = f.by
      for (const w of this.army.near(f.at, f.radius, { ground: true })) { w.data.mute = Math.max(w.data.mute, f.mute); this.army.wear(w, f.damage * dt) }
      if (f.puff <= 0) { f.puff = 0.07; const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * f.radius; A.set(f.at.x + Math.sin(a) * r, f.at.y + 0.12, f.at.z + Math.cos(a) * r); fx.burst({ at: A, dir: UP, spread: 0.25, count: 2, color: '#ffb04a', color2: '#e2501e', speed: 1.7, size: 0.26, grow: 0.2, life: 0.5, gravity: -2, shape: 'dot', glow: 2.4 }) }
      if (f.left <= 0) this.fires.splice(i, 1)
    }
  }
}
const UP = new THREE.Vector3(0, 1, 0)

const first = (posts, t, army, o = {}) => army.near(t.at, t.v.reach, { ground: !t.v.air, ...o })[0] ?? null
/** Everybody around a point, the middle takes all of it. */
function splash(army, at, v, o = {}) { for (const w of army.near(at, v.splash, { ground: !v.air })) { const d = Math.hypot(w.position.x - at.x, w.position.z - at.z); o.each?.(w); army.strike(w, v.damage * (1 - 0.45 * clamp(d / v.splash)), { pierce: v.pierce, big: o.big }) } }

export const FIRE = {
  bolt(posts, t, army, dt) {
    const w = first(posts, t, army); if (!w) return
    const ready = posts.aim(t, w, dt, 9); t.pitch = Math.atan2(chest(w).y - (t.at.y + t.look.pivot), Math.hypot(w.position.x - t.at.x, w.position.z - t.at.z)) * 0.8
    if (t.cool > 0 || !ready) return
    t.cool = t.v.every; t.kick = 1; if (t.branch === 'a') t.side = -t.side
    const long = t.branch === 'b', v = t.v, from = posts.mouth(t), d = from.distanceTo(chest(w))
    posts.shots.throw(long ? 'lance' : 'bolt', from, w, d / (long ? 46 : 30), 0, (at) => {
      posts.ctx.fx.sparks(at, long ? '#ffe2b0' : '#e8c890', long ? 14 : 5)
      if (long) posts.ctx.fx.ring(at, { color: '#ffe2b0', radius: 1.1, life: 0.25, glow: 1.4 })
      if (!w.dead && !w.gone) army.strike(w, v.damage, { pierce: v.pierce, big: long })
    })
    posts.ctx.audio.play(long ? 'lance' : 'twang', { at: t.at, volume: long ? 0.7 : 0.42, pitch: t.branch === 'a' ? 1.25 : 1 })
  },

  stone(posts, t, army, dt) {
    const w = first(posts, t, army, { least: 1.4 }); if (!w) return
    if (!posts.aim(t, w, dt, 3.2) || t.cool > 0) return
    t.cool = t.v.every; t.kick = 1
    const { fx, audio } = posts.ctx, v = t.v, k = t.branch, from = posts.mouth(t), far = Math.hypot(w.position.x - from.x, w.position.z - from.z)
    audio.play('creak', { at: t.at, volume: 0.4, pitch: k === 'b' ? 0.75 : 1 })
    posts.shots.throw(k === 'a' ? 'pot' : k === 'b' ? 'boulder' : 'stone', from, w, 0.55 + far * 0.05, 2.4 + far * 0.22, (at) => {
      splash(army, at, v, { big: k === 'b', each: (f) => { if (v.stun) f.stun(f.data.foe.boss ? v.stun * 0.35 : v.stun) } })
      if (k === 'a') { posts.shots.fire(at, v.splash, v.burn, 3, 3); fx.explosion(at, { size: 0.9, color: '#ff8a34', shake: 0.04 }) } else { fx.dust(at, k === 'b' ? 5 : 2.4, '#b8a384'); fx.debris(at, { color: '#8d867b', count: k === 'b' ? 10 : 5, size: 0.12, speed: 4 }); fx.ring(at, { color: '#e6d3ae', radius: v.splash, life: 0.35, glow: 0.8 }); if (k === 'b') fx.shake(0.07) }
      audio.play(k === 'a' ? 'fire' : 'thud', { at, volume: k === 'b' ? 0.8 : 0.5, pitch: k === 'b' ? 0.8 : 1.1 })
    })
  },

  spring(posts, t, army, dt) {
    const v = t.v, { fx, audio } = posts.ctx
    if (v.aura) {
      const near = army.near(t.at, v.reach); t.heat -= dt
      for (const w of near) { w.slow(slowed(w, v.slow), 0.4); army.wear(w, v.damage * dt) }
      if (near.length && t.heat <= 0) { t.heat = 0.16; const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * v.reach; fx.burst({ at: A.set(t.at.x + Math.sin(a) * r, t.at.y + 0.4, t.at.z + Math.cos(a) * r), count: 2, color: '#d4ecf2', color2: '#a9cfdd', speed: 0.5, size: 0.9, grow: 1.8, life: 1.3, gravity: -0.2, shape: 'smoke', glow: 0, alpha: 0.28 }) }
      if (near.length && t.cool <= 0) { t.cool = 2.4; fx.ring(t.at, { color: '#bfe8f4', radius: v.reach, life: 1.1, glow: 0.9 }); audio.play('pour', { at: t.at, volume: 0.35, pitch: 0.7 }) }
      return
    }
    if (t.cool > 0) return
    const w = first(posts, t, army); if (!w) return
    t.cool = v.every
    const from = posts.mouth(t, C), to = chest(w).clone(), deep = !!v.freeze
    fx.beam(from, to, { color: deep ? '#d8f6ff' : '#9fdcec', width: deep ? 0.12 : 0.06, life: deep ? 0.3 : 0.18, glow: deep ? 3 : 2 })
    fx.burst({ at: to, count: deep ? 18 : 8, color: '#e6fbff', color2: '#8fd0e6', speed: 2.6, size: 0.12, life: 0.5, gravity: 5, shape: 'spark', glow: 1.6 })
    if (deep) fx.ring(w.position, { color: '#c8f2ff', radius: v.splash, life: 0.5, glow: 2 })
    splash(army, w.position, v, { each: (f) => { if (deep) { f.stun(f.data.foe.boss ? v.freeze * 0.4 : v.freeze); f.slow(0.6, v.freeze + 1); f.data.brittle = v.brittle } else f.slow(slowed(f, v.slow), v.hold) } })
    audio.play(deep ? 'freeze' : 'pour', { at: t.at, volume: deep ? 0.5 : 0.35, pitch: deep ? 0.9 : 1.1 })
  },

  ember(posts, t, army, dt) {
    const v = t.v, { fx, audio } = posts.ctx, near = army.near(t.at, v.reach)
    t.puff = (t.puff ?? 0) - dt
    if (t.puff <= 0) { t.puff = 0.09; const y = t.look.pivot && t.look.spin ? 0 : 0.05; if (!t.look.spin) fx.burst({ at: A.set(t.at.x, t.at.y + t.look.muzzle[1] * t.size + y, t.at.z), dir: UP, spread: 0.18, count: 2, color: t.look.pale ? '#fff0c8' : '#ffb04a', color2: t.look.pale ? '#ffb24a' : '#dd4a1c', speed: 1.5, size: 0.34, grow: 0.15, life: 0.5, gravity: -2, shape: 'dot', glow: 2.6, radius: 0.18 }) }
    if (!near.length) { t.heat = Math.max(0, t.heat - dt * 1.5); return }
    if (v.wheel) {
      t.fan = (t.fan ?? 0) + dt * 7
      if ((t.jet = (t.jet ?? 0) - dt) <= 0) { t.jet = 0.045; for (let i = 0; i < 3; i++) { const a = t.fan + (i / 3) * TAU; fx.burst({ at: A.set(t.at.x + Math.sin(a) * 0.8, t.at.y + t.look.pivot * t.size, t.at.z + Math.cos(a) * 0.8), dir: B.set(Math.sin(a), -0.28, Math.cos(a)), spread: 0.12, count: 1, color: '#ffb850', color2: '#e04a18', speed: v.reach * 2, size: 0.4, grow: 1.5, life: 0.42, drag: 0.6, shape: 'dot', glow: 2.2 }) } }
      if (t.cool > 0) return
      t.cool = v.every; for (const w of near) { w.data.mute = v.mute; army.strike(w, v.damage, { pierce: v.pierce, quiet: true }) }
      if ((t.count = (t.count + 1) % 6) === 0) audio.play('crackle', { at: t.at, volume: 0.45, pitch: 0.8 })
      return
    }
    const w = near[0], from = posts.mouth(t, C), to = chest(w).clone(), dir = to.clone().sub(from), far = dir.length(); dir.normalize()
    if (w !== t.last) { t.last = w; t.heat = 0 }
    t.heat = Math.min(1, t.heat + dt / 2.2)
    if ((t.jet = (t.jet ?? 0) - dt) <= 0) { t.jet = 0.03; if (v.ramp) fx.beam(from, to, { color: '#fff1c4', width: 0.05 + t.heat * 0.11, life: 0.07, glow: 2 + t.heat * 3 }); else fx.burst({ at: from, dir, spread: 0.1, count: 2, color: '#ffc45e', color2: '#e24a18', speed: far * 2.6, size: 0.3, grow: 1.9, life: 0.38, drag: 0.4, shape: 'dot', glow: 2.4 }) }
    if (t.cool > 0) return
    t.cool = v.every; w.data.mute = v.mute
    if (v.melt) w.data.melt = Math.min(w.data.armour, w.data.melt + v.melt * v.every)
    if (v.ramp) fx.sparks(to, '#fff0c0', 3)
    army.strike(w, v.damage * (v.ramp ? 1 + (v.ramp - 1) * t.heat : 1), { pierce: v.pierce, quiet: true })
    if ((t.count = (t.count + 1) % 5) === 0) audio.play('crackle', { at: t.at, volume: 0.45, pitch: v.ramp ? 1.4 : 1 })
  },

  storm(posts, t, army) {
    if (t.cool > 0) return
    const v = t.v, w = first(posts, t, army); if (!w) return
    const { fx, audio } = posts.ctx, from = posts.mouth(t, C).clone(), great = v.chain === 1
    t.cool = v.every
    if (great) {
      const at = chest(w).clone(), sky = at.clone().setY(at.y + 14)
      bolt(fx, sky, at, 0.26, '#e4dbff'); bolt(fx, from, at, 0.1, '#b9a4ff'); fx.flashLight(at, '#cfc2ff', 60, 0.16); fx.explosion(at, { size: 0.9, color: '#b9a4ff', shake: 0.08, smoke: false }); fx.decal(w.position, UP, { size: 0.8, life: 4, alpha: 0.45 })
      w.stun(w.data.foe.boss ? v.stun * 0.4 : v.stun); army.strike(w, v.damage, { pierce: 1, big: true }); audio.play('thunder', { at: t.at, volume: 0.6, pitch: 1.2 })
      return
    }
    const hit = new Set(); let at = from, next = w, power = v.damage
    for (let i = 0; i < v.chain && next; i++) {
      const to = chest(next).clone(); bolt(fx, at, to, 0.075, '#c9bbff'); fx.sparks(to, '#d8ceff', 4); hit.add(next); const here = next.position
      // Only the first two flash: a whole wave turning white at once hides who is there.
      army.strike(next, power, { pierce: 1, quiet: i > 1 }); power *= 0.82; at = to
      next = army.near(here, 3.6).find((x) => !hit.has(x)) ?? null
    }
    fx.flashLight(from, '#c9bbff', 22, 0.1); audio.play('spark', { at: t.at, volume: 0.5, pitch: 0.9 + Math.random() * 0.2 })
  },

  drum(posts, t, army) {
    // Drums work through posts.refresh(). Here they only play while there is something to do.
    if (t.cool > 0 || !army.count) return
    t.cool = t.branch === 'b' ? 2.4 : 1.2; t.beat = 1
    const { fx, audio } = posts.ctx; fx.ring(t.at, { color: '#ffd08a', radius: t.v.reach, life: 0.6, glow: 0.35 }); audio.play(t.branch === 'b' ? 'soft' : 'warbeat', { at: t.at, volume: 0.4, pitch: t.branch === 'a' ? 0.85 : 1 })
  },
}
/** Bosses are hard to slow down. */
const slowed = (w, share) => (w.data.foe.boss ? 1 - (1 - share) * 0.5 : share)
/** A crooked line of light. */
function bolt(fx, a, b, width, color) {
  const n = Math.max(3, Math.round(a.distanceTo(b) / 1.1)); let from = a
  for (let i = 1; i <= n; i++) { const to = new THREE.Vector3().lerpVectors(a, b, i / n); if (i < n) { to.x += (Math.random() - 0.5) * 0.7; to.y += (Math.random() - 0.5) * 0.7; to.z += (Math.random() - 0.5) * 0.7 } fx.beam(from, to, { color, width, life: 0.16, glow: 4 }); from = to }
}
