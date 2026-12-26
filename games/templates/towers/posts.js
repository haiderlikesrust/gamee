import { THREE, angleDelta, approach, clamp } from '@ploot/engine'
import { towerOf, valuesOf } from './towers.js'
import { TOWER_LOOKS, SKINS, cloth, pip, pole, trim } from './tower-looks.js'
import { FIRE } from './fight.js'

// Every post that stands in the valley: building, improving, selling, and its model.
// What a post does when it is ready to act is in fight.js.

/** What the town has given in this run. */
const freshGifts = () => ({ damage: 1, speed: 1, reach: 1, price: 1 })
/** Everything that belongs to one person: supplies, what his shop, his gifts, his horn and his rules do for his posts, and his colour. Alone there is only one. n: his seat. */
export const campOf = (n = 0) => ({ n, me: true, supplies: 0, got: 0, rests: false, perks: { damage: 1, speed: 1 }, gifts: freshGifts(), horn: 0, boost: { damage: 1, speed: 1 }, stopped: 0, tint: SKINS[0], trimColor: BRONZE, most: 0, grown: 0 })
const BRONZE = '#8d6a45', GOLD = '#ffc52e', A = new THREE.Vector3()

export class Posts {
  constructor(ctx, board) {
    Object.assign(this, { ctx, board, list: [], mine: campOf(), front: [0, 1] }); this.camps = [this.mine]
    this.models = {}
    for (const [id, looks] of Object.entries(TOWER_LOOKS)) for (const [key, look] of Object.entries(looks)) this.models[id + key] = { look, body: ctx.copies(look.body, { max: 12 }), top: look.top ? ctx.copies(look.top, { max: 12, shadow: id === 'bolt' }) : null }
    this.shared = { trim: ctx.copies(trim, { max: 48, shadow: false }), pole: ctx.copies(pole, { max: 48, shadow: false }), cloth: ctx.copies(cloth, { max: 48 }), pip: ctx.copies(pip, { max: 96, shadow: false }) }
  }
  reset() { for (const t of [...this.list]) this.clear(t); this.list = []; for (const c of this.camps) { c.horn = 0; c.gifts = freshGifts(); c.most = c.grown = 0 } }

  // What the player here has. With others everybody has his own, see crew.js.
  get perks() { return this.mine.perks }
  set perks(v) { this.mine.perks = v }
  get gifts() { return this.mine.gifts }
  get horn() { return this.mine.horn }
  set horn(v) { this.mine.horn = v }
  get tint() { return this.mine.tint }
  get trimColor() { return this.mine.trimColor }

  /** What the shop and the tier give. Called when a run starts and after every purchase. */
  dress(coin) {
    const { mine } = this
    mine.trimColor = coin.unlocked('gold') ? GOLD : BRONZE
    // With others the banners say whose post it is, and what the shop gives is said to everybody at the same moment.
    if (!this.ctx.room.together) { mine.perks = { damage: coin.effect('damage'), speed: coin.effect('speed') }; mine.tint = SKINS[Math.min(SKINS.length - 1, Math.max(0, Math.round(coin.bonus('skin'))))] }
    for (const t of this.list) { t.parts.cloth.color.set(t.owner.tint); t.parts.trim.color.set(t.owner.trimColor) }
  }

  price(type, by = this.mine) { return Math.round(type.cost * this.ctx.params.towerPrice * by.gifts.price) }
  /** Supplies for the next step of a branch. Null when it is finished or the other branch was taken. */
  stepPrice(t, branch, by = this.mine) { if (t.branch && t.branch !== branch) return null; const c = t.type[branch].cost[t.step]; return c === undefined ? null : Math.round(c * this.ctx.params.towerPrice * by.gifts.price) }

  build(id, cell, by = this.mine) {
    const type = towerOf(id), t = { type, cell, owner: by, id: (this.last = (this.last ?? 0) + 1), at: new THREE.Vector3(cell.x, cell.y, cell.z), branch: null, step: 0, spent: this.price(type, by), cool: 0.35, yaw: cell.x > 4 ? -1.2 : 1.2, kick: 0, grow: 0, heat: 0, last: null, off: 0, beat: 0, side: 1, count: 0 }
    cell.data = { ...cell.data, post: t }; cell.blocked = true
    this.list.push(t); this.model(t); this.refresh()
    return t
  }
  improve(t, branch, by = this.mine) {
    const price = this.stepPrice(t, branch, by); if (price === null) return false
    t.branch = branch; t.step++; t.spent += price; t.grow = 0
    this.model(t); this.refresh()
    return true
  }
  /** Takes a post away and returns the supplies it gives back. */
  sell(t, share) { this.clear(t); this.list.splice(this.list.indexOf(t), 1); t.cell.blocked = false; t.cell.data = { ...t.cell.data, post: null }; this.refresh(); return Math.round(t.spent * share) }

  /** Values of all posts, with shop items and drums in reach. */
  refresh() {
    for (const t of this.list) t.v = this.preview(t.type, t.branch, t.step, t.owner)
    const drums = this.list.filter((t) => t.v.haste)
    for (const t of this.list) {
      let haste = 0, power = 0
      for (const d of drums) if (d !== t && d.at.distanceTo(t.at) <= d.v.reach + 0.6) { haste = Math.max(haste, d.v.haste); power = Math.max(power, d.v.power ?? 0) }
      t.helped = haste > 0; t.v.damage *= 1 + power; if (t.v.burn) t.v.burn *= 1 + power; if (!t.v.haste) t.v.every /= 1 + haste
    }
  }
  /** Values of one post on its own, the way the player is told before paying. */
  preview(type, branch, step, by = this.mine) {
    const { ctx } = this, v = valuesOf(type, branch, step), k = ctx.num('towerDamage') * by.perks.damage * by.gifts.damage
    v.damage *= k; if (v.burn) v.burn *= k; v.every /= by.perks.speed * by.gifts.speed; v.reach *= ctx.num('towerReach') * by.gifts.reach
    return v
  }

  model(t) {
    this.clear(t, true)
    const m = this.models[t.type.id + (t.branch ?? 'base')], at = [t.at.x, t.at.y, t.at.z], s = 1.12 + Math.max(0, t.step - 1) * 0.06
    t.look = m.look; t.size = s
    t.parts = { body: m.body.add({ at, scale: s }), trim: this.shared.trim.add({ at, scale: s, color: t.owner.trimColor }), pole: this.shared.pole.add({ at, scale: s }), cloth: this.shared.cloth.add({ at: [at[0] - 0.92 * s, at[1] + 2.42 * s, at[2] - 0.92 * s], scale: s, color: t.owner.tint }), pips: [] }
    if (m.top) t.parts.top = m.top.add({ at: [at[0], at[1] + t.look.pivot * s, at[2]], turn: t.yaw, scale: s })
    const [fx, fz] = this.front
    for (let i = 0; i < t.step; i++) { const q = (i - (t.step - 1) / 2) * 0.36; t.parts.pips.push(this.shared.pip.add({ at: [at[0] + fx * 1.06 * s + fz * q, at[1] + 0.16, at[2] + fz * 1.06 * s + fx * q], turn: Math.atan2(fx, fz) })) }
    t.muzzle = t.look.muzzle
  }
  clear(t, keep) { if (t.parts) { for (const p of [t.parts.body, t.parts.top, t.parts.trim, t.parts.pole, t.parts.cloth, ...t.parts.pips]) p?.remove(); t.parts = null } if (!keep) { t.cell.blocked = false; t.cell.data = { ...t.cell.data, post: null } } }

  /** Where a shot leaves the post. */
  mouth(t, out = A) {
    const m = t.muzzle, s = t.size, c = Math.cos(t.yaw), n = Math.sin(t.yaw), x = m[0] * t.side
    return out.set(t.at.x + (x * c + m[2] * n) * s, t.at.y + ((t.look.top && !t.look.spin ? t.look.pivot : 0) + m[1]) * s, t.at.z + (-x * n + m[2] * c) * s)
  }

  /** seconds: the clock, for flags. army: see foes.js. */
  step(dt, army, seconds) {
    for (const c of this.camps) c.horn = Math.max(0, c.horn - dt)
    // boost: a rule of the creator can make them faster for some seconds.
    const rule = this.ctx.run.boost('speed')
    for (const t of this.list) {
      const fast = (t.owner.horn > 0 ? 2 : 1) * rule * t.owner.boost.speed
      t.off = Math.max(0, t.off - dt); t.cool -= t.off > 0 ? 0 : dt * fast; t.kick = approach(t.kick, 0, dt * (t.look.swing ? 1.1 : 5)); t.beat = Math.max(0, t.beat - dt * 3)
      if (army) army.by = t.owner
      if (t.off <= 0 && army) FIRE[t.type.id](this, t, army, dt * fast)
      this.pose(t, dt, seconds)
    }
  }
  pose(t, dt, seconds) {
    const { body, top, cloth: flag } = t.parts, s = t.size
    t.grow = Math.min(1, t.grow + dt * 3.2)
    // A new post rises out of the ground and settles.
    const g = t.grow, rise = g < 1 ? 1 - (1 - g) ** 3 : 1, y = t.at.y - (1 - rise) * 1.6
    body.position.y = y
    flag.rotation.y = 0.5 + Math.sin(seconds * 1.7 + t.at.x) * 0.22 + Math.sin(seconds * 3.9 + t.at.z) * 0.08
    if (!top) return
    const l = t.look; top.position.set(t.at.x, y + l.pivot * s, t.at.z)
    if (l.spin) top.rotation.y += dt * l.spin * (t.owner.horn > 0 ? 2.2 : 1)
    else if (l.swing) { const k = t.kick; top.rotation.set(k > 0.75 ? -0.35 + ((1 - k) / 0.25) * 1.9 : 1.55 * (k / 0.75) ** 1.4 - 0.35, t.yaw, 0) }
    else if (l.beat) { top.scale.setScalar(s * (1 + t.beat * 0.09)); top.rotation.set(l.pivot > 2 ? Math.sin(seconds * 9) * t.beat * 0.5 : 0, 0.5, 0) }
    else { const k = t.kick * 0.22; top.rotation.set(-(t.pitch ?? 0), t.yaw, 0); top.position.x -= Math.sin(t.yaw) * k; top.position.z -= Math.cos(t.yaw) * k }
  }
  /** Turns a post toward a foe. True when it points there. */
  aim(t, w, dt, rate = 7) {
    const want = Math.atan2(w.position.x - t.at.x, w.position.z - t.at.z), off = angleDelta(t.yaw, want)
    t.yaw += clamp(off, -rate * dt, rate * dt)
    return Math.abs(off) < 0.25
  }
}
