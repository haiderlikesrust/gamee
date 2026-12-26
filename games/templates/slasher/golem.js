import { clamp, flatDistance, humanoid, sculpt, shade, THREE } from '@ploot/engine'

// The boss. Stone shrugs off most damage, the ice crystals do not. Break one and
// it falls to its knees, which is when to hit it. Each phase moves the crystals
// and adds attacks:
//   1 knees      slam, sweep (can be parried), stomp
//   2 shoulders  too high for a swing, so throw the axe. Adds boulders and ice spikes
//   3 heart      adds a leap, and slams twice
// With others it needs all of them: there is a crystal for everybody who stands, and a
// broken one grows back within golemBandSeconds unless all of them are broken by then.

const RED = '#ff3b4e', UP = new THREE.Vector3(0, 1, 0), A = new THREE.Vector3(), B = new THREE.Vector3()
/** weight: how often, near and far: metres to the player, rest: pause after it in phase 1. */
const ATTACKS = {
  slam: { phase: 1, weight: 3, near: 0, far: 8 }, sweep: { phase: 1, weight: 3, near: 0, far: 6 }, stomp: { phase: 1, weight: 2, near: 0, far: 11 },
  boulder: { phase: 2, weight: 4, near: 7, far: 60 }, spikes: { phase: 2, weight: 3, near: 3, far: 40 }, leap: { phase: 3, weight: 5, near: 5, far: 60 },
}
/** Where the crystals of each phase grow: bone, offset and tilt. Sizes are for a height of 5.4. */
const CRYSTALS = [
  [['shinL', [0.12, 0.1, 0.36], 0.5], ['shinR', [-0.12, 0.1, 0.36], 0.5]],
  [['armL', [0.3, 0.55, 0.05], 0.1], ['armR', [-0.3, 0.55, 0.05], 0.1]],
  [['chest', [0, 0.72, 0.95], 1.2]],
]
const HINTS = ['Break the crystals on its knees', 'Throw the axe at its shoulders', 'Its heart is open. Finish it']
/** With others the first crystals stand where they always do, and the third and fourth person get one of these. */
const MORE = [
  [['shinL', [0.12, 0.1, -0.34], -0.5], ['shinR', [-0.12, 0.1, -0.34], -0.5]],
  [['chest', [0, 1.25, -0.55], -0.5], ['head', [0, 1, 0.1], 0.1]],
  [['chest', [0, 0.62, -0.95], -1.2], ['armL', [0.3, 0.55, 0.05], 0.1], ['armR', [-0.3, 0.55, 0.05], 0.1]],
]
const HINTS_BAND = [['Break the crystals', 'One for each of you, on its legs'], ['Throw your axes', 'One crystal for each of you, high up'], ['Its heart is open', 'Break every piece of it at once']]
/** How long each attack takes, for the host to wait before it chooses the next one. */
const LONG = { slam: 1.8, sweep: 1.7, stomp: 1.5, boulder: 1.7, spikes: 1.6, leap: 2.7 }

export function createGolem(ctx, k) {
  const { mobs, fx, audio, rng, time, hud, theme, room } = ctx, n = ctx.num, band = room.together, damage = n('golemDamage'), stone = shade(theme.secondary, -0.12)
  const body = humanoid({ look: 'golem', height: 5.4, colors: { main: stone, trim: shade(stone, 0.1), dark: shade(stone, -0.2), glow: k.cold } })
  dress(body, k.cold)
  for (const [name, clip] of Object.entries(CLIPS)) body.define(name, clip)

  const crystals = []
  const spikes = Array.from({ length: 8 }, () => { const o = spikeModel(k.cold); o.visible = false; ctx.scene.add(o); ctx.run.own(o); return { o, t: -1 } })
  const rocks = []

  const m = mobs.add({
    kind: 'golem', body, at: k.at, yaw: Math.PI, health: n('golemHealth') * k.tough * k.more, speed: 2.5, turn: 2.8, weight: 1, radius: 1.35, height: 5.2, color: k.cold, linger: 6,
    think, ...k.together, onHurt: (m) => hud.boss('Old Hoarfrost', m.health / m.maxHealth),
    onDeath(m, hit) {
      D.turn++; hud.boss(null)
      for (const c of crystals) if (c.alive) shatter(c)
      m.center(A); k.blast(A.clone(), 2.4, k.cold); fx.debris(A, { color: stone, count: 34, size: 0.5, speed: 11, life: 2.4 }); fx.debris(A, { color: k.cold, count: 16, size: 0.22, speed: 12 })
      audio.play('roar', { pitch: 0.6 }); time.slow(0.2, 1.4)
      time.after(0.75, () => { fx.shake(0.7); k.snow(m.position, 3); audio.play('land', { pitch: 0.6 }) })
      for (const x of mobs.list) if (x !== m && !x.dead) time.after(rng.range(0.2, 0.8), () => x.hurt(9999, { silent: true, knock: 6, from: m.position, by: null }))
      k.rules.onKill(m, hit)
    },
  })
  const D = m.data
  Object.assign(D, { asleep: true, phase: 0, turn: 0, busy: 0, rest: 0, heavy: true })
  body.play('sleep', { fade: 0.001 })

  // ---- Crystals -----------------------------------------------------------------

  /** many: with others, how many of them stand. */
  const grow = (phase, many) => {
    for (const c of crystals) if (c.alive) shatter(c); else c.o.removeFromParent()
    crystals.length = 0; D.mend = 0
    const places = many ? [...CRYSTALS[phase - 1], ...MORE[phase - 1]].slice(0, many) : CRYSTALS[phase - 1]
    for (const [bone, at, tilt] of places) {
      const o = crystalModel(k.cold, theme.accent); o.position.set(...at); o.rotation.x = tilt; o.scale.setScalar(0.01); body.bones[bone].add(o)
      crystals.push({ o, pos: new THREE.Vector3(), health: n('golemCrystalHealth') * k.tough, alive: true, size: 0 })
    }
  }
  const shatter = (c) => { c.alive = false; c.o.getWorldPosition(A); if (!band) c.o.removeFromParent(); fx.debris(A, { color: k.cold, count: 14, size: 0.24, speed: 8 }); fx.burst({ at: A, count: 30, color: k.cold, color2: '#ffffff', speed: 9, size: 0.11, life: 0.7, glow: 3, gravity: 6, shape: 'dot' }); fx.flashLight(A, k.cold, 90, 0.3); audio.play('explosion', { at: A, pitch: 1.7 }) }
  const kneel = (seconds) => { D.turn++; D.busy = 0; D.air = 0; D.kneeling = true; body.stop(); body.play('kneel', { seconds: 0.45 }); m.stunned = seconds; if (band) D.open = m.age + seconds; time.after(0.4, () => { if (!m.dead) { fx.shake(0.45); k.snow(m.position, 2.4); audio.play('land', { at: m.position, pitch: 0.7 }) } }) }

  const waves = []
  D.golem = {
    armor: () => (m.stunned > 0 ? 1 : n('golemArmor')),
    /** Number of the crystal a blow meets, -1 for none. With others they are a step harder to reach, so nobody breaks two from one place. */
    meets(o) {
      let best = -1, near = 1e9
      for (const [i, c] of crystals.entries()) {
        if (!c.alive || c.size < 0.8) continue
        c.o.getWorldPosition(c.pos)
        const d = o.axe && o.point ? c.pos.distanceTo(o.point) - 1.7 : c.pos.y < 3.1 ? Math.hypot(c.pos.x - o.from.x, c.pos.z - o.from.z) - (band ? 2.9 : 3.3) : 9
        if (d < 0 && d < near) { near = d; best = i }
      }
      return best
    },
    place: (i) => crystals[i].pos.clone(),
    /** On the host: what a blow leaves, and which crystal it was. */
    counts(amount, hit, how) {
      const c = crystals[how.gem]
      // Four axes at once would cut through all three parts in one go. Each part has to be played.
      if (!c?.alive) return Math.min(amount * (k.stunned(m) ? 1 : n('golemBandArmor')), Math.max(0, m.health - floor() + 1))
      c.health -= amount
      if (c.health <= 0 && !c.told) { c.told = true; k.keep(m, 'gem', how.gem, hit.by ?? -1) }
      return amount
    },
    /** Crystals somebody could go for: { i, at }. */
    get gems() { return crystals.flatMap((c, i) => (c.alive && c.size > 0.8 ? [{ i, at: c.o.getWorldPosition(c.pos).clone() }] : [])) },
    /** With others, once an update on every screen. */
    tick(dt) {
      props(dt)
      for (const c of crystals) if (!c.alive && D.mend) c.o.scale.setScalar(0.12 + 0.6 * clamp(1 - (D.mend - m.age) / patience()))
      if (D.kneeling && floor() && m.health <= floor()) D.open = Math.min(D.open, m.age + 0.25)
      if (D.kneeling && m.age > D.open) { D.kneeling = false; body.stop(); body.play('stand', { seconds: 0.8 }); D.busy = m.age + 0.7 }
      if (!room.host) return
      if (D.mend && m.age > D.mend) { D.mend = 0; k.keep(m, 'grow', D.phase, stands(), true) }
      if (D.regrow && m.age > D.regrow) { D.regrow = 0; k.keep(m, 'grow', D.phase, stands(), false) }
    },
    /** A blow against the golem. Returns a result when it met a crystal. */
    take(amount, o) {
      const best = crystals[this.meets(o)]
      if (!best) return null
      const hit = amount * (o.axe ? 1.8 : 1); best.health -= hit
      const dead = m.hurt(hit, { from: o.from, crit: true, point: best.pos.clone() })
      if (dead) return 'kill'
      if (best.health <= 0) { shatter(best); k.rules.onCrystal(best.pos); kneel(n('golemKneelSeconds')); if (crystals.every((c) => !c.alive)) D.regrow = m.age + n('golemKneelSeconds') + 8; return 'broken' }
      return 'weak'
    },
    waves,
    /** The sweep was parried. */
    parried() { kneel(2.2) },
    /** Whether a flying axe has met a crystal, or the body itself. */
    touch(at) { for (const c of crystals) if (c.alive && c.o.getWorldPosition(c.pos).distanceTo(at) < 1.1) return true; return flatDistance(m.position, at) < 0.95 && at.y < 5 },
    /** Point worth throwing at. */
    aim(from) { let best = null, d = 1e9; for (const c of crystals) if (c.alive) { c.o.getWorldPosition(c.pos); const q = c.pos.distanceTo(from); if (q < d) { d = q; best = c.pos } } return best },
    wake() { D.asleep = false; D.busy = m.age + 2.4; D.next = 1; body.stop(); body.play('wake', { seconds: 2.2 }); audio.play('roar', { pitch: 0.7 }); hud.boss('Old Hoarfrost', 1); time.after(1.1, () => { fx.shake(0.6); k.snow(m.position, 3); ring(1.5, 0) }) },
  }

  // ---- With others --------------------------------------------------------------

  /** Everybody who can still swing an axe, computers too. */
  const stands = () => clamp(room.seats.filter((s) => s.player && !s.player.dead && !s.gone).length, 1, 4)
  /** The health at which the next part begins, 0 in the last one. */
  const floor = () => m.maxHealth * ([0.66, 0.33][D.phase - 1] ?? 0)
  /** How long they have for all crystals. Every time they were too slow it gets a little longer, so nobody stands before it for ever. */
  const patience = () => n('golemBandSeconds') + Math.min(12, (D.late ?? 0) * 2)
  /** Somebody has broken a crystal. by: his seat. */
  const gem = (i, by) => {
    const c = crystals[i]
    if (!c?.alive) return
    shatter(c); c.o.getWorldPosition(c.pos); c.size = 0; k.rules.onCrystal(c.pos, by)
    if (crystals.some((x) => x.alive)) { D.mend ||= m.age + patience(); return }
    // All of them, in time.
    const seconds = n('golemKneelSeconds') * 1.35
    D.mend = 0; for (const x of crystals) x.o.removeFromParent()
    kneel(seconds); D.regrow = m.age + seconds + 2.5; k.rules.onKneel()
  }
  const again = (phase, many, late) => { grow(phase, many); body.flash(k.cold, 0.5, 0.4); if (late) { D.late = (D.late ?? 0) + 1; k.rules.onMend(crystals.length) } }

  // ---- Thinking -----------------------------------------------------------------

  function think(m, dt) {
    if (!band) props(dt)
    const p = m.target
    if (!p || D.asleep) return
    if (D.kneeling && !band) { D.kneeling = false; body.stop(); body.play('stand', { seconds: 0.8 }); D.busy = m.age + 0.7 }
    if (D.air) { if (!m.grounded || m.age < D.air) return; D.air = 0; k.tell(m, 'landed', m.position); return }
    const d = m.distance(), want = m.health / m.maxHealth > 0.66 ? 1 : m.health / m.maxHealth > 0.33 ? 2 : 3
    if (m.age < D.busy) { if (m.age < D.aim) m.face(D.spot ?? p.position); return }
    if (D.phase < want) { if (band) { k.keep(m, 'enter', D.phase + 1, stands()); D.busy = m.age + 0.6 } else enter(D.phase + 1); return }
    if (D.regrow && !band && m.age > D.regrow) { D.regrow = 0; grow(D.phase); body.flash(k.cold, 0.5, 0.4) }
    m.face(p.position)
    if (d > 4.4) m.seek(undefined, { stop: 3.6, speed: D.phase === 3 ? 1.35 : 1 })
    if (m.age > D.rest) choose(p, d)
  }
  const choose = (p, d) => {
    const pool = {}
    for (const [name, a] of Object.entries(ATTACKS)) if (a.phase <= D.phase && d >= a.near && d <= a.far) pool[name] = a.weight * (name === D.last ? 0.3 : 1)
    if (!Object.keys(pool).length) return
    const name = (D.last = rng.weighted(pool)); D.spot = null
    // With others not always the nearest, so nobody can hold it alone while the rest strikes.
    const q = band && D.last !== 'sweep' && rng.chance(0.5) ? rng.pick(room.seats.filter((s) => s.player && !s.player.dead && !s.gone).map((s) => s.player)) : p
    k.tell(m, name, ...(aims[name]?.(q, q === p ? d : m.distance(q.position)) ?? []))
    D.rest = (band ? m.age + LONG[name] : D.busy) + [1.3, 1, 0.65][D.phase - 1] * rng.range(0.8, 1.2)
  }
  /** What the host has to say about an attack before it begins. */
  const aims = {
    slam(p, d) { const far = clamp(d, 2.6, 5), a = Math.atan2(p.position.x - m.position.x, p.position.z - m.position.z); return [new THREE.Vector3(m.position.x + Math.sin(a) * far, 0, m.position.z + Math.cos(a) * far)] },
    boulder(p) { D.prey = p },
    leap: (p) => [p.position.clone().addScaledVector(p.velocity, 0.4).setY(0)],
  }
  /** Starts an attack: how long it lasts, how long it keeps turning, and the blow. */
  const act = (clip, seconds, aim, onHit) => { const turn = ++D.turn; D.busy = m.age + seconds; D.aim = m.age + aim; body.play(clip, { seconds, onHit: () => { if (!m.dead && D.turn === turn) onHit() } }) }
  const enter = (phase, many) => {
    D.phase = phase; D.busy = m.age + 1.7; D.aim = 0; D.regrow = 0; D.rest = m.age + 2.2
    body.play('bellow', { seconds: 1.6 }); audio.play('roar', { pitch: 0.8 - phase * 0.06 }); fx.shake(0.5); body.flash(k.cold, 0.9, 0.5); hud.banner(...(many > 1 ? HINTS_BAND[phase - 1] : [HINTS[phase - 1], '']), 2.6)
    time.after(0.6, () => { if (m.dead) return; grow(phase, many); ring(4, 0); if (phase > 1 && room.host) k.summon(phase) })
  }

  // ---- Attacks --------------------------------------------------------------------

  const hits = (at, radius, amount, knock) => { for (const p of k.marks(m)) if (flatDistance(p.position, at) < radius + p.radius * 0.5) k.strikePlayer(m, p, amount, { from: at, knock, danger: true }) }
  const thud = (at, size) => { k.snow(at, size); fx.debris(A.copy(at).setY(0.3), { color: stone, count: 10, size: 0.24, speed: 7 }); fx.ring(A.copy(at).setY(0.08), { color: '#ffffff', radius: size * 2.4, life: 0.4 }); fx.decal(A.copy(at).setY(0.07), UP, { color: '#55607c', size: size * 0.9, life: 9, alpha: 0.5 }); fx.shake(0.3 + size * 0.13); audio.play('explosion', { at, pitch: 0.8, volume: 0.9 }) }

  const acts = {
    slam(spot, again) {
      const seconds = again ? 1.35 : 1.8
      D.spot = spot; k.warn(spot, 3, seconds * 0.58); audio.play('roar', { at: m.position, pitch: 1.1, volume: 0.6 })
      act('smash', seconds, seconds * 0.4, () => { thud(spot, 2); hits(spot, 3, damage, 9); if (D.phase === 3 && !again && room.host && rng.chance(0.6)) time.after(0.35, () => { if (!m.dead && m.stunned <= 0 && m.target) k.tell(m, 'slam', ...aims.slam(m.target, m.distance()), true) }) })
    },
    sweep() {
      const seconds = 1.7; audio.play('dash', { at: m.position, pitch: 0.5 }); body.flash(k.cold, 0.8, 0.35); D.threat = m.age + seconds * 0.48
      const turn = D.turn + 1
      time.after(seconds * 0.48 - 0.3, () => { if (!m.dead && D.turn === turn) k.glint(body.jointPosition('handR', new THREE.Vector3())) })
      act('sweep', seconds, seconds * 0.35, () => { const all = k.marks(m); audio.play('swing', { at: m.position, pitch: 0.5 }); for (const p of all) if (m.distance(p.position) < 5.6 && m.offAngle(p.position) < 1.35) k.strikePlayer(m, p, damage * 0.85, { knock: 11 }) })
    },
    stomp() { act('stomp', 1.5, 0.4, () => { thud(m.position, 1.6); ring(1.2, damage * 0.6) }); audio.play('warn', { at: m.position, pitch: 0.6 }) },
    boulder() {
      act('hurl', 1.7, 0.9, () => { const p = D.prey; if (room.host && p) k.tell(m, 'rock', p.position.clone().addScaledVector(p.velocity, 0.45).setY(0)) })
      time.after(0.45, () => { if (!m.dead) { k.snow(body.jointPosition('handR', A), 1); audio.play('land', { at: m.position, pitch: 0.8 }) } })
    },
    rock(to) {
      const flight = 0.95, o = boulderModel(stone); body.jointPosition('handR', o.position); ctx.scene.add(o); ctx.smooth(o); ctx.run.own(o)
      rocks.push({ o, to, t: 0, flight, from: o.position.clone() }); k.warn(to, 2.5, flight); audio.play('swing', { at: m.position, pitch: 0.4 })
    },
    spikes() {
      act('smash', 1.6, 0.6, () => {
        thud(A.copy(m.position).addScaledVector(B.set(Math.sin(m.yaw), 0, Math.cos(m.yaw)), 2.4).clone(), 1.2)
        for (let i = 0; i < spikes.length; i++) {
          // With others there are no dice here: this runs on every screen for itself.
          const r = 3.4 + i * 1.9, off = (b) => (band ? Math.sin(i * 7.3 + b) * 0.3 : rng.range(-0.3, 0.3)), at = new THREE.Vector3(m.position.x + Math.sin(m.yaw) * r + off(0), 0, m.position.z + Math.cos(m.yaw) * r + off(2))
          time.after(i * 0.09, () => k.warn(at, 1.5, 0.5))
          time.after(0.5 + i * 0.09, () => { if (m.dead) return; const s = spikes[i]; s.o.position.copy(at); s.o.rotation.y = i * 1.7; s.t = 0; s.o.visible = true; k.snow(at, 0.8); fx.shake(0.1); audio.play('clang', { at, pitch: 1.6, volume: 0.6 }); hits(at, 1.5, damage * 0.6, 6) })
        }
      })
      audio.play('alarm', { at: m.position, pitch: 0.7, volume: 0.6 })
    },
    leap(spot) {
      const T = 1.05, wind = 0.75, turn = ++D.turn
      D.spot = spot; D.busy = m.age + wind + T + 0.9; D.aim = m.age + wind; body.play('crouch', { seconds: wind }); k.warn(spot, 4.2, wind + T); audio.play('roar', { at: m.position, pitch: 0.95 })
      time.after(wind, () => { if (m.dead || D.turn !== turn) return; if (room.host) m.jump(ctx.physics.gravity * T * 0.5, (spot.x - m.position.x) / T, (spot.z - m.position.z) / T); D.air = m.age + 0.3; D.busy = 0; body.play('fall', { seconds: 0.4 }); k.snow(m.position, 2); fx.shake(0.3); audio.play('dash', { at: m.position, pitch: 0.5 }) })
    },
  }
  const landed = (at) => { body.stop(); body.play('landing', { seconds: 0.9 }); D.busy = m.age + 0.9; D.aim = 0; D.air = 0; thud(at, 2.6); hits(at, 4.2, damage * 1.15, 11); ring(3, damage * 0.5) }
  D.does = { ...acts, landed, enter, gem, grow: again }
  /** A wall of snow that runs outward. Roll through it. */
  const ring = (r, amount) => { waves.push({ at: m.position.clone(), r, amount, done: [], t: 0 }); fx.ring(A.copy(m.position).setY(0.1), { color: amount ? RED : k.cold, radius: 14, life: 1.2, glow: 2.4 }) }

  function props(dt) {
    for (const c of crystals) if (c.alive) { c.size = Math.min(1, c.size + dt * 1.6); c.o.scale.setScalar(c.size * (1 + Math.sin(m.age * 6) * 0.05)) }
    for (let i = waves.length - 1; i >= 0; i--) {
      const w = waves[i]; w.r += dt * 11; w.t += dt
      if (w.t > 0.04) { w.t = 0; const c = Math.round(w.r * 1.6); for (let j = 0; j < c; j++) { const a = ((j + Math.random()) / c) * 6.283; fx.burst({ at: A.set(w.at.x + Math.sin(a) * w.r, 0.1, w.at.z + Math.cos(a) * w.r), count: 1, color: '#ffffff', color2: w.amount ? '#ffb9bf' : '#cfe0f2', speed: 2.4, dir: UP, spread: 0.3, size: 0.32, grow: 1, life: 0.4, gravity: 6 }) } }
      if (w.amount) for (const p of k.marks(m)) if (!w.done.includes(p) && Math.abs(flatDistance(p.position, w.at) - w.r) < 0.6) { w.done.push(p); k.strikePlayer(m, p, w.amount, { from: w.at, knock: 7, danger: true }) }
      if (w.r > 15) waves.splice(i, 1)
    }
    for (const s of spikes) if (s.t >= 0) { s.t += dt; s.o.scale.set(1, clamp(s.t / 0.08) * clamp((1.1 - s.t) / 0.3), 1); if (s.t > 1.1) { s.t = -1; s.o.visible = false } }
    for (let i = rocks.length - 1; i >= 0; i--) {
      const r = rocks[i]; r.t += dt; const u = Math.min(1, r.t / r.flight)
      r.o.position.lerpVectors(r.from, r.to, u); r.o.position.y += Math.sin(u * Math.PI) * 3.4; r.o.rotation.x += dt * 7; r.o.rotation.z += dt * 4
      if (u < 1) continue
      rocks.splice(i, 1); r.o.removeFromParent(); thud(r.to, 1.5); fx.debris(A.copy(r.to).setY(0.6), { color: stone, count: 16, size: 0.34, speed: 8 }); hits(r.to, 2.5, damage * 0.8, 8)
    }
  }
  // Stones and waves keep moving while it kneels, when think() does not run.
  const stop = time.every(1 / 60, () => { if (m.dead) { for (const r of rocks) r.o.removeFromParent(); for (const s of spikes) s.o.visible = false; stop(); return } if (m.stunned > 0 && !band) props(1 / 60) })
  return m
}

// ---- Models -------------------------------------------------------------------

const SNOW = '#f3f7fc'
/** Snow on the head and shoulders, ice down the back. */
function dress(body, cold) {
  const put = (bone, draw, look) => { const s = sculpt(look); draw(s); body.bones[bone].add(s.mesh()) }
  put('head', (s) => { s.puff([1.02, 0.42, 1], { at: [0, 0.82, 0.22], seed: 3, color: SNOW, detail: 2, shade: 0.05 }) }, { rough: 0.95 })
  for (const [b, k] of [['armL', 1], ['armR', -1]]) put(b, (s) => { s.puff([1.12, 0.46, 1.1], { at: [k * 0.12, 0.46, 0], seed: 5 + k, color: SNOW, detail: 2, shade: 0.05 }) }, { rough: 0.95 })
  put('chest', (s) => { for (const [x, y, k, a] of [[0, 1.1, 1.3, 0], [0.42, 0.95, 1, 0.4], [-0.42, 0.98, 1.05, -0.42], [0.2, 0.5, 0.8, 0.25], [-0.24, 0.46, 0.75, -0.3]]) s.loft([{ at: [0, 0, 0], w: 0.2 * k, n: 1.3 }, { at: [0, 0.6 * k, 0], w: 0.17 * k, n: 1.3 }, { at: [0, 1.35 * k, 0], w: 0.01, n: 1.3 }], { at: [x, y, -0.62], rot: [-0.85, 0, -a], seg: 6 }) }, { rough: 0.2, glow: 0.3, color: shade(cold, -0.1), shade: 0.3 })
}
function crystalModel(cold) {
  const s = sculpt({ rough: 0.15, color: cold, glow: 1.7, shade: 0.25 })
  for (const [x, z, k, a, b] of [[0, 0, 1, 0.15, 0], [0.16, 0.06, 0.7, 0.2, -0.6], [-0.16, 0.02, 0.76, 0.1, 0.62], [0.03, 0.16, 0.6, 0.75, 0.1], [0, -0.14, 0.55, -0.6, 0]]) s.loft([{ at: [0, 0, 0], w: 0.14 * k, n: 1.2 }, { at: [0, 0.42 * k, 0], w: 0.16 * k, n: 1.2 }, { at: [0, 0.85 * k, 0], w: 0.01, n: 1.2 }], { at: [x, 0, z], rot: [a, 0, b], seg: 6 })
  s.ball(0.17, { at: [0, 0.18, 0], color: '#ffffff', glow: 2.6 })
  return s.mesh()
}
function spikeModel(cold) {
  const s = sculpt({ rough: 0.2, color: shade(cold, -0.06), glow: 0.5, shade: 0.35 })
  for (const [x, z, k, a, b] of [[0, 0, 1, 0.1, 0.08], [0.5, 0.1, 0.62, 0.1, -0.5], [-0.45, 0.2, 0.7, -0.1, 0.45], [0.05, -0.5, 0.55, -0.5, 0]]) s.loft([{ at: [0, -0.2, 0], w: 0.3 * k, n: 1.3 }, { at: [0, 0.9 * k, 0], w: 0.24 * k, n: 1.3 }, { at: [0, 2.5 * k, 0], w: 0.01, n: 1.3 }], { at: [x, 0, z], rot: [a, 0, b], seg: 6 })
  return s.mesh()
}
const boulderModel = (stone) => sculpt().rock([1.5, 1.4, 1.5], { seed: 4, color: shade(stone, 0.05), detail: 2 }).puff([1.1, 0.4, 1.1], { at: [0, 0.6, 0], color: SNOW, detail: 2 }).mesh()

// ---- Clips --------------------------------------------------------------------

const DOWN = { hips: [0.15], spine: [0.35], chest: [0.4], head: [0.35], armR: [0.7, 0.25], foreR: [0.5], armL: [0.7, 0.25], foreL: [0.5], legL: [1.35, 0.15], shinL: [1.9], legR: [0.1, 0.15], shinR: [1.7], root: [0, -0.42, 0] }
const REST = { hips: [0], spine: [0], chest: [0], head: [0], armR: [0.2, 0.2], foreR: [0.4], armL: [0.2, 0.2], foreL: [0.4], legL: [0.05, 0.1], shinL: [0.1], legR: [0, 0.1], shinR: [0.1], root: [0, 0, 0] }
const CURL = { hips: [0.1], spine: [0.5], chest: [0.55], head: [0.6], armR: [1.05, 0.15], foreR: [0.9], armL: [1.05, 0.15], foreL: [0.9], legL: [1.7, 0.2], shinL: [2.1], legR: [1.7, 0.2], shinR: [2.1], root: [0, -0.62, 0] }
const OPEN = { hips: [0], spine: [-0.25], chest: [-0.4], head: [-0.35], armR: [0.7, 1.3], foreR: [0.5], armL: [0.7, 1.3], foreL: [0.5], legL: [0.3, 0.2], shinL: [0.35], legR: [-0.1, 0.2], shinR: [0.35], root: [0, -0.02, 0] }
const CLIPS = {
  sleep: { seconds: 0.2, hold: true, keys: [{ t: 0, pose: CURL }, { t: 1, pose: CURL }] },
  wake: { seconds: 2.2, keys: [{ t: 0, pose: CURL }, { t: 0.35, pose: DOWN }, { t: 0.55, pose: OPEN }, { t: 0.82, pose: { ...OPEN, chest: [-0.45] } }, { t: 1, pose: REST }] },
  kneel: { seconds: 0.45, hold: true, keys: [{ t: 0, pose: { ...REST, chest: [-0.4], head: [-0.4], armR: [0.4, 0.9], armL: [0.4, 0.9] } }, { t: 1, pose: DOWN }] },
  stand: { seconds: 0.8, keys: [{ t: 0, pose: DOWN }, { t: 1, pose: REST }] },
  bellow: { seconds: 1.6, keys: [{ t: 0, pose: REST }, { t: 0.25, pose: { ...DOWN, root: [0, -0.2, 0], legL: [0.7, 0.2], shinL: [1.1], legR: [0.4, 0.2], shinR: [1.1] } }, { t: 0.42, pose: OPEN }, { t: 0.8, pose: { ...OPEN, chest: [-0.46] } }, { t: 1, pose: REST }] },
  stomp: { seconds: 1.5, hit: [0.52, 0.62], keys: [{ t: 0, pose: REST }, { t: 0.4, pose: { hips: [-0.05, 0, 0.12], spine: [-0.1], chest: [-0.15], armR: [0.5, 1.1], foreR: [0.6], armL: [0.5, 1.1], foreL: [0.6], legR: [1.6, 0.2], shinR: [1.6], legL: [0, 0.05], shinL: [0.12], root: [0, 0, 0] } }, { t: 0.54, pose: { hips: [0.1], spine: [0.25], chest: [0.25], armR: [0.2, 0.8], foreR: [0.5], armL: [0.2, 0.8], foreL: [0.5], legR: [0.6, 0.15], shinR: [0.7], legL: [-0.2, 0.1], shinL: [0.6], root: [0, -0.12, 0.04] } }, { t: 0.72, pose: { hips: [0.1], spine: [0.25], chest: [0.22], armR: [0.2, 0.8], foreR: [0.5], armL: [0.2, 0.8], foreL: [0.5], legR: [0.6, 0.15], shinR: [0.7], legL: [-0.2, 0.1], shinL: [0.6], root: [0, -0.12, 0.04] } }, { t: 1, pose: REST }] },
  hurl: { seconds: 1.7, hit: [0.62, 0.72], keys: [{ t: 0, pose: REST }, { t: 0.26, pose: { ...DOWN, armR: [1.2, 0.2], foreR: [0.1], root: [0, -0.3, 0], legL: [1, 0.2], shinL: [1.5], legR: [0.2, 0.2], shinR: [1.3] } }, { t: 0.52, pose: { hips: [0, -0.4], spine: [-0.2, -0.2], chest: [-0.35, -0.6], head: [-0.1], armR: [2.9, 0.5], foreR: [0.7], armL: [1.4, 0.2], foreL: [0.3], legL: [0.4, 0.1], shinL: [0.4], legR: [-0.3, 0.1], shinR: [0.4], root: [0, 0, -0.03] } }, { t: 0.66, pose: { hips: [0.1, 0.3], spine: [0.35, 0.2], chest: [0.45, 0.5], head: [-0.3], armR: [1.4, 0], foreR: [0.1], armL: [-0.3, 0.6], foreL: [0.5], legL: [0.6, 0.1], shinL: [0.7], legR: [-0.4, 0.1], shinR: [0.4], root: [0, -0.1, 0.06] } }, { t: 1, pose: REST }] },
  crouch: { seconds: 0.75, hold: true, keys: [{ t: 0, pose: REST }, { t: 0.7, pose: { ...DOWN, legR: [1.3, 0.2], shinR: [1.9], legL: [1.3, 0.2], armR: [-0.5, 0.5], armL: [-0.5, 0.5], root: [0, -0.4, 0] } }, { t: 1, pose: { ...DOWN, legR: [1.35, 0.2], shinR: [1.95], legL: [1.35, 0.2], armR: [-0.6, 0.5], armL: [-0.6, 0.5], root: [0, -0.43, 0] } }] },
  fall: { seconds: 0.4, hold: true, keys: [{ t: 0, pose: { ...OPEN, armR: [2.9, 0.4], armL: [2.9, 0.4] } }, { t: 1, pose: { hips: [0.1], spine: [-0.3], chest: [-0.4], head: [0.2], armR: [3, 0.3], foreR: [0.6], armL: [3, 0.3], foreL: [0.6], legL: [1.1, 0.2], shinL: [1.6], legR: [0.8, 0.2], shinR: [1.6], root: [0, 0, 0] } }] },
  landing: { seconds: 0.9, keys: [{ t: 0, pose: { ...DOWN, armR: [1.2, 0.1], foreR: [0.1], armL: [1.2, 0.1], foreL: [0.1] } }, { t: 0.55, pose: { ...DOWN, armR: [1.1, 0.1], foreR: [0.2], armL: [1.1, 0.1], foreL: [0.2] } }, { t: 1, pose: REST }] },
}
