import { THREE } from '@ploot/engine'
import { card } from './cards.js'
import { Hand } from './hand.js'
import { Candles, cardMesh, Deck, Fan } from './pieces.js'
import { strength } from './rules.js'
import { NamePlate } from './signs.js'
import { TEMPERS, WORDS } from './words.js'
import { Unit } from './unit.js'

// Shows the duel. rules.js reports what happened as a list of events, the stage plays them one
// after the other. STEPS holds one function per kind of event. It returns how many seconds the
// next event has to wait.

const A = new THREE.Vector3(), B = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0)
const FLAT = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2)

export class Stage {
  /** hooks: turn(side, round), note(text), reach(), card(side, id), seated(side, count), kin(side), hurt(side, n), fall(side, id), end(winner). */
  constructor(ctx, layout, printer, hooks) {
    this.ctx = ctx; this.layout = layout; this.printer = printer; this.hooks = hooks
    this.hand = new Hand(ctx, layout, printer)
    this.plates = [new NamePlate(ctx, 0), new NamePlate(ctx, 1)]
    this.decks = [new Deck(ctx, printer.back), new Deck(ctx, printer.rivalBack)]
    this.fan = new Fan(ctx, printer.rivalBack)
    this.candles = new Candles(ctx, ctx.num('maxCandles'))
    this.units = new Map(); this.leaving = []; this.flying = []; this.queue = []; this.wait = 0; this.t = 0
    this.speed = 1
    /** With others: a move is on its way to the program and back. */
    this.pending = false
    this.arrange()
  }
  /** Puts everything where the layout wants it. Called when the window changes. */
  arrange() { const L = this.layout; this.plates.forEach((p, i) => p.place(L.plates[i])); this.decks.forEach((d, i) => d.place(L.decks[i])); this.candles.place(L.candles.at, L.candles.step); this.fan.place(L.fan) }

  /** Clears the table for a new duel. people: two of { name, sub, hp, deck }. */
  reset(people, gold) {
    for (const u of [...this.units.values(), ...this.leaving]) u.dispose()
    for (const f of this.flying) f.mesh.removeFromParent()
    this.units.clear(); this.leaving = []; this.flying = []; this.queue = []; this.wait = 0; this.gold = gold; this.order = [[], []]; this.held = 0
    this.hand.clear(); this.fan.set(0); this.candles.set(0, 0)
    this.info = people.map((p) => ({ name: p.name, sub: p.sub, hp: p.hp, max: p.max, lit: 0, candles: 0, deck: p.deck }))
    this.decks.forEach((d, i) => d.set(people[i].deck)); this.show()
  }
  /** Puts a duel down as it stands, for somebody who comes back to it. */
  lay(d) {
    d.sides.forEach((s, side) => {
      this.order[side] = s.board.map((u) => u.uid)
      s.board.forEach((u, i) => {
        const v = new Unit(this.ctx, this.printer, side, { uid: u.uid, id: u.id, attack: strength(d, side, u), health: u.health, words: [...u.words] }, this.layout.slot(side, i, s.board.length).clone(), this.gold)
        v.set({ full: u.full, asleep: u.asleep > 0 }); this.units.set(u.uid, v)
      })
      Object.assign(this.info[side], { hp: Math.max(0, s.hp), candles: s.candles, lit: s.lit, deck: s.deck.length }); this.decks[side].set(s.deck.length)
    })
    for (const h of d.sides[0].hand) this.hand.add(h.uid, h.id, this.decks[0].top(A))
    this.held = d.sides[1].hand.length; this.fan.set(this.held); this.candles.set(d.sides[0].lit, d.sides[0].candles); this.settle(); this.show()
  }
  show() { this.info.forEach((v, i) => this.plates[i].set(v)) }

  push(events) { this.queue.push(...events) }
  /** True while something still has to be seen before the next move. */
  get busy() { return this.queue.length > 0 || this.wait > 0 || this.pending }

  /** Order of the creatures on a side, as uids, left to right. */
  line(side) { return this.order[side] }
  settle() { for (const side of [0, 1]) this.order[side].forEach((uid, i) => { const u = this.units.get(uid); if (u) this.layout.slot(side, i, this.order[side].length, u.home) }) }

  /** World point of a creature or name plate. */
  point(uid, out) {
    if (uid < 0) { const p = this.plates[-1 - uid].root.position; return out.set(p.x, p.y + 0.25, p.z) }
    const u = this.units.get(uid)
    return u ? u.top(out) : out.set(0, 0.3, 0)
  }

  update(dt) {
    const d = dt * this.speed
    this.t += dt
    if (this.wait > 0) this.wait -= d
    while (this.wait <= 0 && this.queue.length) { const e = this.queue.shift(), s = STEPS[e.t]?.(this, e) ?? 0; this.wait = Math.max(0, this.wait) + s; if (s > 0) break }
    this.settle()
    for (const u of this.units.values()) u.update(d)
    this.leaving = this.leaving.filter((u) => { if (u.update(d)) return true; u.dispose(); return false })
    this.flying = this.flying.filter((f) => { f.t += d; if (f.tick(f, d) !== false) return true; f.mesh.removeFromParent(); return false })
    this.hand.update(dt); this.fan.update(dt, this.t); this.candles.update(dt, this.t); for (const p of this.plates) p.update(dt)
  }

  /** A creature's number rises from its own card, also while it is away striking. Higher up it would look like the health of the person behind it. */
  number(uid, text, color, big) {
    const u = uid > 0 ? this.units.get(uid) : null, at = u ? A.copy(u.home).add(B.set(0, 0.3, 0.12)) : this.point(uid, A).add(B.set(0, 0.25, 0))
    this.ctx.fx.number(at.clone(), text, { color, big })
  }
  sound(name, o) { this.ctx.audio.play(name, o) }

  /** A card that is not in a hand: it moves from its place to a large view and then away. */
  reveal(id, mine, mesh, seconds, end) {
    const { ctx, layout: L, printer } = this, depth = 5, from = mesh?.position.clone() ?? this.fan.tip(new THREE.Vector3()), size0 = mesh?.scale.x ?? 0.72
    const m = mesh ?? cardMesh(printer.face(id, mine), mine ? printer.back : printer.rivalBack, false)
    if (!mesh) { ctx.scene.add(m); ctx.smooth(m) }
    m.renderOrder = 6
    const wide = L.tall ? Math.min(L.W * 0.66, 290) : L.low ? L.H * 0.46 : Math.min(L.H * 0.36, 330), big = L.size(wide, depth), to = L.place(L.tall ? L.W / 2 : L.W * 0.2, L.tall ? L.H * 0.4 : L.H * 0.44, depth), q = L.eye.turn.clone()
    const f = { mesh: m, t: 0, tick: (s) => {
      if (s.t < seconds) { const k = 1 - (1 - Math.min(1, s.t / 0.26)) ** 3; m.position.lerpVectors(from, to, k); m.scale.setScalar(size0 + (big - size0) * k); m.quaternion.copy(q); if (k < 1) m.rotateY((1 - k) * (mine ? 0.4 : 2.6)); return true }
      return end(s, m, s.t - seconds)
    } }
    this.flying.push(f)
    return f
  }
}

/** Words that pop up when a card uses them, so they are learned in passing. */
const say = (s, uid, word) => s.number(uid, WORDS[word].name, '#ffd98a')

export const STEPS = {
  turn(s, e) {
    const v = s.info[e.side]
    v.candles = e.candles; v.lit = e.candles
    if (e.side === 0) { s.candles.set(e.candles, e.candles); s.sound('light', { volume: 0.5 }) }
    s.show(); s.hooks.turn(e.side, e.round)
    return e.side === 0 ? 0.55 : 0.5
  },
  draw(s, e) {
    const v = s.info[e.side]
    v.deck--; s.decks[e.side].set(Math.max(0, v.deck))
    s.sound('card', { pitch: e.side ? 0.85 : 1, volume: 0.7 })
    if (e.side === 0) { s.hand.add(e.uid, e.id, s.decks[0].top(A)); return 0.13 }
    s.held++; s.fan.set(s.held)
    return 0.07
  },
  full(s, e) { if (e.side === 0) s.hooks.note('Your hand is full, so you draw nothing.'); return 0.2 },
  tired(s, e) { s.hooks.note(e.side ? `The night wears ${s.info[1].name} down.` : e.late ? 'It is late and your hand is full. The night wears you down.' : 'Your deck is empty. The night wears you down.'); s.sound('gong', { volume: 0.5, pitch: 0.7 }); return 0.5 },
  light(s, e) { s.info[e.side].lit = e.lit; if (e.side === 0) s.candles.set(e.lit, s.info[0].candles); s.show(); return 0.2 },

  play(s, e) {
    const c = card(e.id), mine = e.side === 0, v = s.info[e.side], T = TEMPERS[c.temper]
    v.lit = e.lit; s.hooks.card(e.side, e.id)
    if (mine) s.candles.set(e.lit, v.candles); else { s.held = Math.max(0, s.held - 1); s.fan.set(s.held); s.hooks.reach() }
    s.show()
    const held = mine ? s.hand.take(e.uid)?.mesh ?? null : null, hold = mine ? (c.spell ? 0.34 : 0) : s.ctx.num('showRivalCardSeconds')
    s.sound('slide', { volume: 0.6 })
    if (!c.spell) {
      // The card lands where the creature will stand. 'seat' comes next and takes over.
      const slot = s.layout.slot(e.side, s.order[e.side].length, s.order[e.side].length + 1).clone().setY(0.06)
      let a = null, q = null, k0 = 1
      s.reveal(e.id, mine, held, hold, (f, m, t) => { if (!a) { a = m.position.clone(); q = m.quaternion.clone(); k0 = m.scale.x } const k = Math.min(1, t / 0.24), z = k * k * (3 - 2 * k); m.position.lerpVectors(a, slot, z); m.position.y += Math.sin(z * Math.PI) * 0.25; m.quaternion.slerpQuaternions(q, FLAT, z); m.scale.setScalar(k0 + (1 - k0) * z); return k < 1 })
      return hold + 0.22
    }
    // Spells are held up and burn.
    let burning = false
    s.reveal(e.id, mine, held, hold + 0.22, (f, m, t) => {
      if (!burning) { burning = true; m.material = [s.printer.burn(e.id, mine), m.material[1]]; s.sound('burn', { volume: 0.7 }) }
      s.printer.burning.burn.value = Math.min(1, t / 0.55)
      if (t < 0.5) s.ctx.fx.burst({ at: B.copy(m.position).addScaledVector(s.layout.eye.up, (t * 2 - 0.55) * m.scale.x), count: 2, color: '#ffce8a', color2: T.glow, speed: 0.8, dir: UP, spread: 0.7, size: 0.035, glow: 3, life: 0.6, gravity: -1, radius: 0.3 * m.scale.x })
      return t < 0.58
    })
    return hold + 0.5
  },
  seat(s, e) {
    const at = s.layout.slot(e.side, s.order[e.side].length, s.order[e.side].length + 1).clone()
    s.order[e.side].push(e.uid)
    const u = new Unit(s.ctx, s.printer, e.side, e, at, s.gold), c = u.card, big = Math.min(1, (e.attack + e.health) / 80)
    s.units.set(e.uid, u); s.settle(); u.root.position.x = u.home.x; s.hooks.seated(e.side, s.order[e.side].length)
    s.sound('stone', { pitch: 1.25 - big * 0.5, volume: 0.5 + big * 0.4 }); s.sound('rise', { pitch: 1.3 - big * 0.6, volume: 0.55 })
    s.ctx.fx.burst({ at: A.copy(at).setY(0.1), count: 14 + Math.round(big * 16), color: TEMPERS[c.temper].glow, color2: '#fff0cc', speed: 1.5, dir: UP, spread: 1, size: 0.045, glow: 2.2, life: 0.8, gravity: -0.6, radius: 0.42, drag: 2 })
    if (big > 0.5) { s.ctx.fx.dust(A, 0.4, '#5a4632'); s.ctx.fx.shake(big * 0.22) }
    return 0.26
  },
  kin(s, e) { s.hooks.kin(e.side); say(s, e.uid, 'kin'); s.sound('magic', { volume: 0.35, pitch: 1.2 }); return 0.24 },

  strike(s, e) {
    const u = s.units.get(e.uid)
    if (!u) return 0
    const to = s.point(e.target, new THREE.Vector3())
    if (e.target > 0) to.y = Math.max(0.05, to.y - 0.5)
    u.mark(''); u.strike(to, 0.36)
    s.sound('swing', { volume: 0.45, pitch: 0.9 })
    return 0.36
  },
  hurt(s, e) {
    const hero = e.uid < 0, p = s.point(e.uid, A).clone(), next = s.queue[0], heavy = Math.min(1, e.n / 40)
    if (hero) { s.info[e.side].hp = Math.max(0, e.left); s.plates[e.side].hit(); s.show(); s.hooks.hurt(e.side, e.n) }
    else { const u = s.units.get(e.uid); if (u) { u.set({ health: e.left }); u.hurt() } }
    s.number(e.uid, `-${e.n}`, hero && e.side === 0 ? '#ff7a5a' : '#ffe0b0', e.n >= 20)
    s.ctx.fx.sparks(p, '#ffb060', 7 + Math.round(heavy * 12)); s.sound(hero ? 'blow' : 'hit', { volume: 0.5 + heavy * 0.4, pitch: 1.15 - heavy * 0.4 }); s.ctx.fx.shake(0.07 + heavy * (hero ? 0.34 : 0.16))
    // Both sides of a blow land together.
    return next?.t === 'hurt' || next?.t === 'heal' || next?.t === 'doom' ? 0.02 : 0.26
  },
  heal(s, e) {
    if (e.uid < 0) { s.info[e.side].hp = e.left; s.plates[e.side].hit(); s.show() } else s.units.get(e.uid)?.set({ health: e.left })
    s.number(e.uid, `+${e.n}`, '#b9d98a'); s.sound('heal', { volume: 0.4 })
    s.ctx.fx.burst({ at: s.point(e.uid, A), count: 10, color: '#c9dd8a', color2: '#fff3cc', speed: 0.9, dir: UP, spread: 0.6, size: 0.045, glow: 1.8, life: 0.8, gravity: -1.4, radius: 0.5 })
    return 0.2
  },
  grow(s, e) {
    const u = s.units.get(e.uid)
    if (!u) return 0
    u.set({ attack: e.attack, health: e.health, full: Math.max(u.v.full, e.health) }); u.hurt('#ffe2a0'); s.number(e.uid, 'grows', '#e8d28a'); s.sound('powerup', { volume: 0.3, pitch: 0.8 })
    return s.queue[0]?.t === 'grow' ? 0.08 : 0.24
  },
  /** All creatures of a side hit harder for a while, or no longer. */
  edge(s, e) {
    for (const { uid, attack } of e.units) { const u = s.units.get(uid); if (!u) continue; u.set({ attack }); if (e.up) { u.hurt('#ffb050'); s.number(uid, `${attack}`, '#ffc46a') } }
    if (e.up) s.sound('stone', { volume: 0.4, pitch: 1.5 })
    return e.up ? 0.3 : 0.02
  },
  give(s, e) { s.units.get(e.uid)?.set({ words: e.words }); say(s, e.uid, e.word); return 0.24 },
  sleep(s, e) { s.units.get(e.uid)?.set({ asleep: true }); s.number(e.uid, 'asleep', '#bcd6ff'); s.sound('freeze', { volume: 0.35, pitch: 0.7 }); return 0.26 },
  wake(s, e) { s.units.get(e.uid)?.set({ asleep: false }); return 0.02 },
  doom(s, e) { s.units.get(e.uid)?.hurt('#7a3aa0'); s.sound('growl', { volume: 0.3, pitch: 0.7 }); return 0.14 },
  back(s, e) {
    const u = s.units.get(e.uid)
    if (!u) return 0
    s.units.delete(e.uid); s.order[e.side].splice(s.order[e.side].indexOf(e.uid), 1)
    u.leave(e.side ? s.fan.tip(A) : A.set(0, 1, 3.4)); s.leaving.push(u); s.sound('slide', { pitch: 1.2 })
    s.ctx.fx.smoke(s.point(e.uid, B).copy(u.root.position), { count: 8, size: 0.4, life: 1, speed: 0.7, color: '#8b97a8' })
    if (e.room) { if (e.side) { s.held++; s.fan.set(s.held) } else s.hand.add(e.uid, e.id, u.root.position) }
    return 0.34
  },
  fall(s, e) {
    const u = s.units.get(e.uid)
    if (!u) return 0
    s.units.delete(e.uid); s.order[e.side].splice(s.order[e.side].indexOf(e.uid), 1)
    u.fall(); s.leaving.push(u); s.hooks.fall(e.side, e.id)
    s.sound('death', { volume: 0.32, pitch: 0.8 })
    s.ctx.fx.burst({ at: A.copy(u.root.position).setY(0.25), count: 22, color: TEMPERS[u.card.temper].glow, color2: '#3a2a20', speed: 1.7, dir: UP, spread: 1, size: 0.05, glow: 1.6, life: 1, gravity: -0.8, radius: 0.4, drag: 1.6 })
    return s.queue[0]?.t === 'fall' ? 0.05 : 0.34
  },
  end(s, e) { s.hooks.end(e.winner); return 0.2 },
}
