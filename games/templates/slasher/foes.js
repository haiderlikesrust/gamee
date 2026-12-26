import { angleDelta, creature, flatDistance, humanoid, sculpt, shade, THREE, weapon } from '@ploot/engine'
import { createGolem } from './golem.js'
import { read, say } from './blows.js'

// Who the player fights and how blows land on them. main.js calls spawn(kind),
// player.js calls land(). Two signals never change their meaning:
//   a cold star on the attacker      parry now
//   a red circle on the ground       get out, it cannot be parried
// With others the host only decides what an enemy does. Every screen then plays the
// whole attack and tests it against its own player, so rolls and parries are right
// at the moment they are seen, however long the way between the people is.

export const DANGER = '#ff3b4e'
const A = new THREE.Vector3(), B = new THREE.Vector3()

export function createFoes(ctx, rules) {
  const { mobs, fx, audio, rng, time, hud, theme, room } = ctx, n = ctx.num, cold = ctx.params.foeGlow, band = room.together || room.fights
  let winter = 1
  const tough = () => n('enemyHealth') * (1 + (winter - 1) * n('winterHealth')), hard = () => n('enemyDamage') * (1 + (winter - 1) * n('winterDamage')), quick = n('enemySpeed')

  // ---- Shared -----------------------------------------------------------------

  /** Red circles that have not struck yet: { at, radius, when }. Only the test player and the computers need them. */
  const zones = []
  const warn = (at, radius, seconds) => { fx.warn(A.copy(at).setY(0.08), radius, seconds, DANGER); if (ctx.bot.active || band) zones.push({ at: at.clone(), radius, when: time.now + seconds }) }

  /** Whom a blow can meet on this screen: the player here and, where the host is, the computers. All others find out for themselves. */
  const marks = (m) => {
    const p = band ? ctx.player : m.target
    return [...(p && !p.dead ? [p] : []), ...(band && room.host ? room.seats.filter((s) => s.bot && s.player && !s.player.dead).map((s) => s.player) : [])]
  }
  /** What the computers have to take. Their brains see to it in the next update. */
  const dues = []
  /** Everything that hurts a player goes through here, so rolls and parries work against all of it. */
  const strikePlayer = (m, p, damage, o = {}) => {
    if (!p || p.dead) return false
    if (p !== ctx.player) { dues.push({ p, m, amount: damage * hard(), from: o.from ?? m.position, knock: o.knock ?? 4, danger: !!o.danger }); return false }
    if (p.dodging > 0 && p.safe > 0) { rules.onCloseCall(m); return false }
    return p.hurt(damage * hard(), { from: o.from ?? m.position, knock: o.knock ?? 4, by: m, danger: !!o.danger })
  }
  /** The star that says: parry now. */
  const glint = (at) => { fx.burst({ at, count: 1, color: '#ffffff', color2: cold, speed: 0.01, size: 0.62, grow: 0.2, life: 0.3, glow: 4, shape: 'star' }); fx.burst({ at, count: 5, color: cold, speed: 3, size: 0.04, life: 0.25, glow: 4, shape: 'spark' }); audio.play('warn', { at, volume: 0.7, pitch: 1.6 }) }

  /**
   * What an enemy does: tell(m, 'blow', 'slash') runs m.data.does.blow('slash'). Alone at once, with others on every screen in the same order.
   * keep() is for what stays, like a broken shield. Somebody who comes late hears of that too.
   */
  const doing = (m, what, ...a) => {
    if (!m || m.dead) return
    // Somebody has stopped it while the word was on its way.
    if (band && WINDS.has(what) && stunned(m)) return
    m.data.does[what](...a)
  }
  const share = (name, fn, o) => (band ? room.shared(name, fn, o) : fn), brief = share('foe', doing, { brief: true }), keep = share('foe-stays', doing)
  const tell = (m, what, ...a) => {
    brief(m, what, ...a)
    // Until the word is back here, it waits.
    if (band) m.data.busy = Math.max(m.data.busy ?? 0, m.age + 0.6)
  }
  const stunned = (m) => (band ? m.age < (m.data.open ?? 0) : m.stunned > 0.15)
  /** Two attack at once, and with others two for each of them. */
  const claim = (m, seconds) => mobs.claim(m, band ? `melee${room.seats.find((s) => s.player === m.target)?.n}` : 'melee', n('attackersAtOnce'), seconds)

  /**
   * One attack of a humanoid: wind up, glint, blow, rest. It stands in BLOWS: { clip, seconds, at (0 to 1,
   * when the blow lands in the clip), rest, step (metres moved into the blow), reach, half, damage, knock }.
   */
  const attack = (m, name) => {
    const o = BLOWS[name], { clip } = o
    const d = m.data, blow = o.seconds * o.at
    if (o.opens) d.guardUp = false
    Object.assign(d, { busy: m.age + o.seconds + (o.rest ?? 0.35), aim: m.age + blow * 0.72, stepFrom: m.age + blow - 0.2, stepTo: m.age + blow + 0.04, step: (o.step ?? 1.2) / 0.2, threat: m.age + blow })
    m.body.flash(cold, blow, 0.32)
    const turn = (d.turn = (d.turn ?? 0) + 1)
    time.after(Math.max(0.05, blow - 0.26), () => { if (m.dead || d.turn !== turn) return; if (m.body.weapon) m.body.weapon.tip.getWorldPosition(A); else m.center(A).setY(m.position.y + m.height); glint(A.clone()) })
    m.body.play(clip, { seconds: o.seconds, onHit() {
      if (m.dead || d.turn !== turn) return
      const all = marks(m)
      audio.play('swing', { at: m.position, pitch: o.pitch ?? 1.1 })
      for (const p of all) if (m.distance(p.position) < o.reach + p.radius && m.offAngle(p.position) < (o.half ?? 0.9) && Math.abs(p.position.y - m.position.y) < 2) strikePlayer(m, p, n(o.damage) * (o.part ?? 1), { knock: o.knock })
      if (o.digs) { m.body.weapon.tip.getWorldPosition(A); A.y = m.position.y + 0.05; snow(A, 1); fx.shake(0.12) }
    } })
  }
  /** Runs the walking part of an attack. Returns true while the mob is busy. */
  const attacking = (m) => {
    const d = m.data
    if (m.age >= (d.busy ?? 0)) return false
    if (m.age < d.aim && m.target) m.face(m.target.position)
    if (m.age > d.stepFrom && m.age < d.stepTo && m.distance() > 1.1) m.steer(Math.sin(m.yaw) * d.step * 1.5, Math.cos(m.yaw) * d.step * 1.5)
    return true
  }
  /** Breaks whatever a mob is doing. */
  const interrupt = (m, seconds) => {
    const d = m.data
    d.turn = (d.turn ?? 0) + 1; d.busy = d.threat = 0
    // Seen here already, when the own blow has landed.
    if (band && stunned(m) && time.now < (d.felt ?? 0)) { d.open = Math.max(d.open, m.age + seconds); return }
    if (m.body.stop) m.body.stop()
    if (seconds > 0.45) m.stun(seconds); else m.stunned = Math.max(m.stunned, seconds)
    if (band) d.open = Math.max(d.open ?? 0, m.age + seconds)
  }
  const rising = (m) => m.age < (m.data.rise ?? 0)
  const snow = (at, k = 1) => { fx.burst({ at, count: Math.round(14 * k), color: '#ffffff', color2: '#cfe0f2', speed: 4.4 * k, dir: UP, spread: 0.7, size: 0.16 * k, grow: 1.4, life: 0.7, gravity: 9, drag: 1.5, alpha: 0.9 }); fx.dust(at, Math.min(2.4, 1.4 * k), '#eef3fa') }
  /** A burst of light and snow. The engine's explosion leaves brown smoke, which looks wrong out here. */
  const blast = (at, size, color) => {
    fx.burst({ at, count: 26, color: '#ffffff', color2: color, speed: 13 * size, size: 0.05 * size, shape: 'spark', glow: 3, life: 0.6, gravity: 10, drag: 2 }); fx.burst({ at, count: 12, color, color2: '#ffffff', speed: 5 * size, size: 0.3 * size, grow: 0.3, glow: 2, life: 0.4, drag: 4 })
    snow(at, 1.5 * size); fx.ring(at, { color, radius: 3.4 * size, life: 0.45 }); fx.flashLight(at, color, 34 * size, 0.24); fx.shake(0.32 * size); audio.play('explosion', { at })
  }
  /** Comes up out of the snow. */
  const climb = (m, seconds = 0.85) => {
    m.data.rise = seconds
    m.body.define('climb', CLIMB).play('climb', { seconds, fade: 0.001 }); snow(m.position, 1.2)
    audio.play('land', { at: m.position, volume: 0.6, pitch: 1.3 })
    time.after(seconds * 0.45, () => { if (!m.dead) snow(m.position, 0.8) })
  }
  const wall = (m) => { const c = rules.court(); if (!c) return; const dx = m.position.x - c.at[0], dz = m.position.z - c.at[1], d = Math.hypot(dx, dz); if (d > c.radius - 1.6) m.steer((-dx / d) * 3, (-dz / d) * 3) }

  // ---- Kinds --------------------------------------------------------------------

  const paint = { main: '#454f6c', trim: '#8ea2c4', dark: '#262c40', cloth: '#343d58', glow: cold, metal: '#5b6785' }

  /** Small, quick, falls apart. Attacks in turns with the others. */
  const husk = (at, k = 1) => {
    const blade = rng.chance(0.6), body = humanoid({ look: 'skeleton', height: 1.46 * rng.range(0.95, 1.08), heads: 3.7, bulk: 1.05, colors: { ...paint, main: '#6d7ba0', cloth: '#2f3854' } })
    body.hold(blade ? weapon('sword', { metal: '#b9e8f7', trim: '#39425c', glow: cold }) : null)
    body.bones.chest.add(shards(cold, 0.16))
    const m = mobs.add({
      kind: 'husk', body, at, yaw: facePlayer(at), health: n('huskHealth') * tough() * k, speed: n('huskSpeed') * quick * rng.range(0.92, 1.1), turn: 9, color: cold, linger: 1.3, onDeath: died, ...together,
      think(m) {
        const p = m.target
        if (!p || rising(m)) return
        if (attacking(m)) return
        const d = m.distance(), D = m.data
        if (d > 3.6) { m.seek(); if (d < 6) m.face(p.position); return }
        m.face(p.position); wall(m)
        if (m.every('side', 1.7, 0.4)) D.side = rng.sign()
        m.strafe(p.position, D.side ?? 1, D.far ??= rng.range(2.4, 3.3), 0.5)
        if (m.age > D.rise + 0.5 && m.every('think', 0.8, 0.5) && claim(m, 1.7)) tell(m, 'blow', blade ? (rng.chance(0.5) ? 'overhead' : 'slash') : 'lunge')
      },
    })
    body.define('lunge', LUNGE)
    m.data.does = { blow: (name) => attack(m, name) }
    climb(m)
    return m
  }

  /** Walks behind a shield. Light hits bounce off, one heavy hit breaks it. */
  const bearer = (at, k = 1) => {
    const body = humanoid({ look: 'knight', height: 2.02, heads: 4.6, bulk: 1.42, head: 'horned', cape: '#2c3654', colors: { ...paint, main: '#4c5778' } })
    body.hold(weapon('hammer', { metal: '#4b5672', trim: '#8ea2c4', glow: cold })).holdLeft(weapon('shield', { main: '#46527a', trim: '#9fb2d4', glow: cold }))
    body.offhand.object.scale.multiplyScalar(1.42)
    body.define('bash', BASH)
    const m = mobs.add({
      kind: 'bearer', body, at, yaw: facePlayer(at), health: n('bearerHealth') * tough() * k, speed: n('bearerSpeed') * quick, turn: 4.4, weight: 0.35, color: cold, linger: 2, onDeath: died, ...together,
      think(m) {
        const p = m.target
        if (!p || rising(m)) return
        if (attacking(m)) return
        const d = m.distance(), D = m.data
        D.guardUp = D.guard > 0
        if (d > 3.3) { m.seek(undefined, { speed: d > 8 ? 1.3 : 1 }); if (d < 7) m.face(p.position); return }
        m.face(p.position); wall(m)
        m.strafe(p.position, D.side ??= rng.sign(), 2.5, 0.45)
        if (m.age > D.rise + 0.6 && m.every('think', 1.1, 0.4) && claim(m, 2)) tell(m, 'blow', D.guard > 0 && d < 2.9 && rng.chance(0.4) ? 'bash' : 'hammer')
      },
    })
    m.data.guard = n('bearerGuard')
    m.data.does = { blow: (name) => attack(m, name), bare: (by) => bare(m, by) }
    climb(m, 1.1)
    return m
  }

  /** Circles, crouches, leaps on the red circle, then has to catch its breath. */
  const beast = (at, k = 1) => {
    const size = 2, body = creature({ kind: 'hound', size, colors: { main: '#4a5474', trim: '#93a6c9', dark: '#232a3d', glow: cold } })
    dressBeast(body, cold)
    const m = mobs.add({
      kind: 'beast', body, at: [at[0], 7, at[2]], yaw: facePlayer(at), health: n('beastHealth') * tough() * k, speed: n('beastSpeed') * quick, turn: 5, weight: 0.75, radius: 1, height: 1.9, color: cold, linger: 3, ...together, onHurt: (m, amount, hit) => { hud.boss('Rimefang', m.health / m.maxHealth); together.onHurt?.(m, amount, hit) }, onDeath: died,
      think(m, dt) {
        const p = m.target, D = m.data
        if (!p) return
        if (D.air) {
          if (!m.grounded || m.age < D.air) return
          D.air = 0; tell(m, 'land', m.position); D.tired = m.age + 1.5; return
        }
        const d = m.distance()
        if (m.age < (D.tired ?? 0)) { m.face(p.position); return }
        if (D.leap && m.age >= D.leap) {
          // 0.62 s in the air, whatever the distance.
          const T = 0.62, g = ctx.physics.gravity, s = D.spot
          D.leap = 0; D.air = m.age + 0.25; m.jump(g * T * 0.5, (s.x - m.position.x) / T, (s.z - m.position.z) / T); body.attack(T * 1.4); audio.play('dash', { at: m.position, pitch: 0.7 }); snow(m.position, 1.2)
          return
        }
        if (D.leap) { m.face(D.spot); return }
        if (m.age < (D.busy ?? 0)) { if (m.age < D.aim) m.face(p.position); if (m.age > D.stepFrom && m.age < D.stepTo && d > 1.8) m.steer(Math.sin(m.yaw) * 11, Math.cos(m.yaw) * 11); return }
        m.face(p.position); wall(m)
        if (m.every('side', 2.6, 0.3)) D.side = rng.sign()
        m.strafe(p.position, D.side ?? 1, 6.4, d > 9 ? 1.1 : 0.62)
        if (!m.every('think', D.next ?? 1.5)) return
        D.next = m.health / m.maxHealth < 0.5 ? rng.range(0.7, 1.2) : rng.range(1.2, 2)
        if (d < 4 && rng.chance(0.65)) tell(m, 'bite')
        else tell(m, 'leap', p.position.clone().addScaledVector(p.velocity, 0.42).setY(0))
      },
    })
    const leap = (spot) => {
      const D = m.data
      D.spot = spot; D.leap = m.age + 0.68; D.air = 0
      warn(D.spot, 2.7, 1.3); body.attack(1.9); body.flash(cold, 0.6, 0.4); audio.play('roar', { at: m.position, pitch: 1.35 })
    }
    const land = (at) => {
      const D = m.data
      fx.ring(A.copy(at).setY(0.08), { color: cold, radius: 5, life: 0.4 }); snow(at, 2); fx.shake(0.4); audio.play('explosion', { at, pitch: 0.9, volume: 0.7 })
      if (D.spot) for (const p of marks(m)) if (flatDistance(p.position, at) < 2.7) strikePlayer(m, p, n('beastDamage'), { from: at, knock: 9, danger: true })
      D.spot = null; D.leap = D.air = 0; D.tired = m.age + 1.5
    }
    const bite = () => {
      const D = m.data, turn = (D.turn = (D.turn ?? 0) + 1)
      Object.assign(D, { busy: m.age + 1.05, aim: m.age + 0.4, stepFrom: m.age + 0.38, stepTo: m.age + 0.62, threat: m.age + 0.55 })
      body.flash(cold, 0.5, 0.35); audio.play('roar', { at: m.position, pitch: 1.9, volume: 0.5 })
      time.after(0.28, () => { if (!m.dead && D.turn === turn) { body.bones.head.getWorldPosition(A); glint(A.clone()) } })
      body.attack(1.1, () => { const all = marks(m); if (m.dead || D.turn !== turn || !all.length) return; audio.play('slash', { at: m.position, pitch: 0.8 }); for (const p of all) if (m.distance(p.position) < 3 && m.offAngle(p.position) < 0.9) strikePlayer(m, p, n('beastDamage') * 0.7, { knock: 7 }) })
    }
    m.data.air = 0.2; m.data.heavy = true; m.data.does = { bite, leap, land }
    hud.boss('Rimefang', 1); audio.play('roar', { pitch: 1.1 })
    return m
  }

  // ---- How a blow lands ---------------------------------------------------------

  /**
   * The player hits m. o: { name, from, knock, stagger, breaks, axe, point }.
   * Returns 'block', 'broken', 'weak', 'hit', 'kill' or null when nothing could be hit.
   */
  const land = (m, amount, o) => {
    const D = m.data
    if (m.dead || D.asleep) return null
    if (band) return reach(m, amount, o)
    if (D.guard > 0 && D.guardUp !== false && m.stunned <= 0 && Math.abs(angleDelta(m.yaw, Math.atan2(o.from.x - m.position.x, o.from.z - m.position.z))) < 1.15) return onShield(m, o)
    if (D.golem) { const r = D.golem.take(amount * ctx.run.boost('damage'), o); if (r) return r; amount *= D.golem.armor() }
    // A stunned or tired enemy takes more.
    const open = m.stunned > 0.15 || m.age < (D.tired ?? 0)
    shaken(m, o)
    if (o.lift && !D.heavy && !D.golem) m.jump(o.lift, 0, 0)
    const dead = m.hurt(amount * (open ? 1.35 : 1), { from: o.from, knock: o.knock, crit: open || !!o.crit, point: o.point, axe: o.axe })
    return dead ? 'kill' : 'hit'
  }
  /** What a blow does to whatever an enemy was about to do. */
  const shaken = (m, o) => {
    const D = m.data
    if (o.stagger && m.o.weight !== 1 && !(D.heavy && !o.axe && o.stagger < 1)) interrupt(m, D.heavy ? 0.5 : o.stagger)
    else if (m.kind === 'husk') interrupt(m, 0.34)
  }

  // ---- With others ----------------------------------------------------------------

  const faces = (m, from) => Math.abs(angleDelta(m.yaw, Math.atan2(from.x - m.position.x, from.z - m.position.z))) < 1.15
  const covered = (m, from) => { const D = m.data; return D.guard > 0 && !stunned(m) && !(D.guardUp === false && m.age < (D.busy ?? 0)) && faces(m, from) }
  /**
   * A blow with others. Whoever strikes sees at once what it does. The host counts it, and what is left of the enemy, of a shield and of a
   * crystal comes from there. How it was struck travels along as one word, see blows.js. o.by: the seat of a computer.
   */
  const reach = (m, amount, o) => {
    if (m.seat) return smite(m, amount, o)
    const D = m.data, own = o.by === undefined, more = { from: o.from, knock: o.knock, by: o.by }
    if (covered(m, o.from)) {
      const s = m.body.offhand; s.tip.getWorldPosition(A)
      fx.sparks(A, '#cfeaff', 14, B.subVectors(o.from, m.position).setY(1).normalize()); audio.play('clang', { at: A, vary: 0.15 }); m.body.flash('#ffffff', 0.08, 0.35)
      m.hurt(amount, { ...more, silent: true, cause: say({ ...o, shield: true }) })
      return o.breaks ? 'broken' : 'block'
    }
    const gem = D.golem ? D.golem.meets(o) : -1, open = stunned(m) || m.age < (D.tired ?? 0)
    if (gem >= 0) { m.hurt(amount * (o.axe ? 1.8 : 1), { ...more, crit: true, point: D.golem.place(gem), cause: say({ ...o, gem }) }); return 'weak' }
    m.hurt(amount * (open ? 1.35 : 1), { ...more, crit: open, point: o.point, cause: say(o) })
    if (own) { D.felt = 0; shaken(m, o); D.felt = time.now + 0.7 }
    return m.dead ? 'kill' : 'hit'
  }
  /** A blow against somebody else who plays. His own screen decides whether he has rolled away or turned it, see player.js. */
  const smite = (m, amount, o) => {
    if (m.dead) return null
    m.hurt(amount, { from: o.from, knock: o.knock, by: o.by, point: o.point, crit: !!o.breaks })
    return 'hit'
  }
  /** The most one axe can do in one blow, raging and with everything a shop can sell. Nobody is believed more, however hard he says he has struck. */
  const hardest = band ? 2 * 1.45 * 1.08 * 1.8 * Math.max(n('heavyDamage'), n('axeThrowDamage')) * n('axePower') * n('rageDamage') * ctx.coin.items.reduce((k, i) => (i.effect?.key === 'damage' && i.kind !== 'consumable' ? k * Math.max(1, i.effect.value) : k), 1) : 0
  /** What is left of that for one person and one enemy. It fills up again within a second. */
  const believed = (m, by, amount) => {
    const all = (m.data.told ??= {}), a = (all[by] ??= { left: hardest, at: m.age })
    a.left = Math.min(hardest, a.left + (m.age - a.at) * hardest * n('attackSpeed')); a.at = m.age
    const got = Math.min(amount, a.left); a.left -= got
    return got
  }
  /** On the host, before a blow counts. */
  const absorb = (m, amount, hit) => {
    const D = m.data, how = read(hit.cause)
    if (D.asleep) return 0
    // The end of everything that stood with the golem has no name on it.
    if (typeof hit.by === 'number') amount = believed(m, hit.by, amount)
    if (how.shield && D.guard > 0) { D.guard -= how.breaks ? 999 : how.axe ? 25 : 8; if (D.guard <= 0) keep(m, 'bare', hit.by ?? -1); return 0 }
    return D.golem ? D.golem.counts(amount, hit, how) : amount
  }
  /** On every screen, when a blow has counted. */
  const felt = (m, amount, hit) => {
    const how = read(hit.cause)
    if (m.dead || how.gem >= 0) return
    shaken(m, how)
    if (how.lift && !m.data.heavy && room.host) m.jump(how.lift, 0, 0)
  }
  const together = band ? { absorb, onHurt: felt } : {}
  /** A blow was turned away. Whoever did it sees it at once. */
  const turned = (m) => {
    if (!m || m.dead) return
    const D = m.data
    // With others the word may have been on its way for a while, but there has to have been a blow, and each can be turned once.
    if (band) { if (D.threat !== undefined && Math.abs(D.threat - m.age) > 1.3) return; if (D.golem) D.threat = 0 }
    if (D.golem) D.golem.parried(); else interrupt(m, n('parryStun'))
  }
  if (band) room.on('parry', turned)

  const onShield = (m, o) => {
    const D = m.data, s = m.body.offhand
    D.guard -= o.breaks ? 999 : o.axe ? 25 : 8
    s.tip.getWorldPosition(A)
    fx.sparks(A, '#cfeaff', 14, B.subVectors(o.from, m.position).setY(1).normalize()); audio.play('clang', { at: A, vary: 0.15 })
    if (D.guard > 0) { m.body.flash('#ffffff', 0.08, 0.35); m.velocity.addScaledVector(B.subVectors(m.position, o.from).setY(0).normalize(), 2.4); return 'block' }
    splinter(m); ctx.moment('shield-broken')
    return 'broken'
  }
  /** The shield is gone. A holds where it was, B from where the blow came. */
  const splinter = (m) => {
    m.data.guardUp = false; m.body.holdLeft(null)
    fx.debris(A, { color: '#6d7fa8', count: 14, size: 0.26, speed: 7 }); fx.debris(A, { color: cold, count: 6, size: 0.12, speed: 8 }); fx.ring(A, { color: cold, radius: 3, life: 0.35, normal: B.clone() }); audio.play('explosion', { at: A, pitch: 1.5, volume: 0.7 })
    interrupt(m, 1.9)
  }
  /** The same with others. by: the seat of whoever has done it. */
  const bare = (m, by) => {
    m.data.guard = 0
    m.body.offhand?.tip.getWorldPosition(A); B.set(Math.sin(m.yaw), 0.4, Math.cos(m.yaw)).normalize()
    splinter(m); if (by === room.me.n) ctx.moment('shield-broken')
  }

  function died(m, hit) {
    const at = m.center(new THREE.Vector3()), big = m.kind !== 'husk'
    fx.burst({ at, count: big ? 26 : 14, color: cold, color2: '#ffffff', speed: 6, size: 0.09, life: 0.8, gravity: 6, glow: 2.6, shape: 'dot' }); snow(m.position, big ? 1.6 : 1)
    // Hit hard enough, they burst into ice.
    if (m.kind !== 'beast' && (hit.crit || (hit.knock ?? 0) >= 5 || rng.chance(0.4))) { m.body.object.visible = false; for (const [color, count] of [['#6d7ba0', 8], ['#b9e8f7', 6], ['#343d58', 4]]) fx.debris(at, { color, count: big ? count * 1.6 : count, size: big ? 0.22 : 0.15, speed: 6.5, life: 1.8 }); audio.play('explosion', { at, pitch: 2, volume: 0.35 }) }
    if (m.kind === 'beast') { hud.boss(null); time.slow(0.3, 0.7); blast(at, 1.6, cold) }
    rules.onKill(m, hit)
  }

  const facePlayer = (at) => { const p = ctx.player?.position; return p ? Math.atan2(p.x - at[0], p.z - at[2]) : Math.PI }
  const golem = (at, k = 1) => createGolem(ctx, { at, cold, tough: tough(), more: k, strikePlayer, marks, tell, keep, stunned, together, warn, glint, snow, blast, interrupt, rules, summon: (k) => { const c = rules.court(); for (let i = 0; i < k; i++) { const a = rng.range(0, 6.28); spawn('husk', [c.at[0] + Math.sin(a) * c.radius * 0.7, 0, c.at[1] + Math.cos(a) * c.radius * 0.7]) } } })
  const kinds = { husk, bearer, beast, golem }
  /** k: so many times as tough. */
  const spawn = share('spawn', (kind, at, k = 1) => kinds[kind](at, k))

  return {
    spawn, land, interrupt, snow, blast, glint, dues,
    /** The player here, or a computer of this screen, has turned a blow away. */
    parried(m, seat) { if (m?.seat) room.send('reel', m.seat.n, { brief: true, as: seat }); else if (band) room.send('parry', m ?? null, { now: true, brief: true, as: seat }); else turned(m) },
    /** With others, once an update. */
    update(dt) {
      while (zones.length && zones[0].when < time.now - 1) zones.shift()
      for (const m of mobs.list) {
        if (m.dead || m.seat) continue
        // Who runs an enemy can change at any moment, so it is the host who stops it, from what everybody knows.
        m.stunned = room.host ? Math.max(0, (m.data.open ?? 0) - m.age) : 0
        m.data.golem?.tick(dt)
      }
    },
    setWinter(w) { winter = w },
    /** Best target in a direction: near counts, and in front counts more. */
    pick(from, yaw, range, half = Math.PI) {
      let best = null, score = Infinity
      for (const m of mobs.list) {
        if (m.dead || m.data.asleep) continue
        const d = flatDistance(m.position, from) - m.radius, off = Math.abs(angleDelta(yaw, Math.atan2(m.position.x - from.x, m.position.z - from.z)))
        if (d > range || off > half) continue
        const s = d + off * 2.4
        if (s < score) { score = s; best = m }
      }
      return best
    },
    zones,
    /** Whoever is about to hit the player, for turning into a parry. */
    threat(from, range = 7) { let best = null, at = Infinity; for (const m of mobs.list) { const t = m.data.threat ?? 0; if (!m.dead && t > m.age - 0.1 && t - m.age < at && flatDistance(m.position, from) < range + m.radius) { at = t - m.age; best = m } } return best },
  }
}
const UP = new THREE.Vector3(0, 1, 0)

/** Attacks of husks and bearers. damage is the name of a number in manifest.json, part how much of it. opens: the shield is down until it is over. */
const BLOWS = {
  overhead: { clip: 'overhead', seconds: 1.15, at: 0.42, step: 1.5, reach: 1.7, damage: 'huskDamage' }, slash: { clip: 'slash', seconds: 1.15, at: 0.42, step: 1.5, reach: 1.7, damage: 'huskDamage' },
  lunge: { clip: 'lunge', seconds: 1.05, at: 0.5, step: 2, reach: 1.5, damage: 'huskDamage', pitch: 1.4 },
  bash: { clip: 'bash', seconds: 0.95, at: 0.5, step: 1.8, reach: 1.7, damage: 'bearerDamage', part: 0.55, knock: 11, pitch: 0.8 },
  // The shield drops for the big swing. That is the opening.
  hammer: { clip: 'overhead', seconds: 1.6, at: 0.48, step: 1.7, reach: 2.2, damage: 'bearerDamage', knock: 8, rest: 0.8, pitch: 0.7, opens: true, digs: true },
}

/** Whatever begins with a wind up. A stagger stops it. */
const WINDS = new Set(['blow', 'bite', 'leap', 'slam', 'sweep', 'stomp', 'boulder', 'spikes'])

// ---- Looks and clips ----------------------------------------------------------

/** Ice growing out of a back. */
function shards(color, size) {
  const s = sculpt({ rough: 0.2 })
  for (const [x, y, z, k, a] of [[0, 0.16, -0.12, 1.3, 0], [-0.1, 0.12, -0.1, 1, -0.5], [0.11, 0.1, -0.1, 0.9, 0.55]]) s.loft([{ at: [0, 0, 0], w: size * 0.36 * k, n: 1.3 }, { at: [0, size * k, 0], w: size * 0.3 * k, n: 1.3 }, { at: [0, size * 2 * k, 0], w: 0.004, n: 1.3 }], { at: [x, y, z], rot: [-0.7, 0, -a], color: shade(color, -0.04), glow: 0.35, seg: 6, shade: 0.3 })
  return s.mesh()
}

/** Mane, brow horns and a ridge of ice. Bone positions are for a body of size 1. */
function dressBeast(body, color) {
  const fur = sculpt({ rough: 1, shade: 0.3 }), ice = sculpt({ rough: 0.2, glow: 0.3, color: shade(color, -0.06) }), horn = sculpt({ rough: 0.4, color: '#dbe6f5' })
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; fur.puff([0.24, 0.24, 0.3], { at: [Math.sin(a) * 0.185, 0.1 + Math.cos(a) * 0.2, 0.17 - Math.abs(Math.cos(a)) * 0.05], seed: i + 1, color: i % 2 ? '#a9b9d6' : '#8b9dc0', detail: 2 }) }
  for (let i = 0; i < 6; i++) { const t = i / 5, k = 1 - Math.abs(t - 0.35) * 0.9; ice.loft([{ at: [0, 0, 0], w: 0.05 * k, d: 0.07 * k, n: 1.3 }, { at: [0, 0.34 * k, -0.12 * k], w: 0.004, n: 1.3 }], { at: [(i % 2 ? 0.045 : -0.045), 0.16, 0.12 - t * 0.55], rot: [-0.25, 0, i % 2 ? -0.25 : 0.25], seg: 6 }) }
  horn.mirror((k) => horn.tube([[k * 0.075, 0.1, 0.02], [k * 0.19, 0.17, -0.02], [k * 0.25, 0.3, 0.08], [k * 0.2, 0.4, 0.2]], (t) => 0.036 * (1 - t) + 0.004, { seg: 8 }))
  body.bones.chest.add(fur.mesh(), ice.mesh()); body.bones.head.add(horn.mesh())
}

const CLIMB = { seconds: 0.85, keys: [
  { t: 0, pose: { root: [0, -2.6, 0], armR: [2.9, 0.3], foreR: [0.2], armL: [2.7, 0.3], foreL: [0.3], spine: [0], chest: [0] } }, { t: 0.4, pose: { root: [0, -1.1, 0], armR: [1.9, 0.7], foreR: [1.2], armL: [1.8, 0.7], foreL: [1.2], spine: [0.4], chest: [0.4] } },
  { t: 0.75, pose: { root: [0, -0.25, 0], armR: [0.7, 0.5], foreR: [0.8], armL: [0.7, 0.5], foreL: [0.8], spine: [0.35], chest: [0.35] } }, { t: 1, pose: { root: [0, 0, 0], armR: [0.4, 0.2], foreR: [0.9], armL: [0.3, 0.2], foreL: [0.7], spine: [0], chest: [0] } }] }
/** Both hands up, then a dive with claws. */
const LUNGE = { seconds: 1.05, hit: [0.5, 0.64], keys: [
  { t: 0, pose: { spine: [0.1], chest: [0.1], armR: [0.6, 0.4], foreR: [1], armL: [0.6, 0.4], foreL: [1], root: [0, 0, 0] } }, { t: 0.36, pose: { spine: [-0.25], chest: [-0.4], head: [-0.2], armR: [2.6, 0.7], foreR: [1], armL: [2.6, 0.7], foreL: [1], legL: [0.4, 0.1], shinL: [0.8], legR: [0.1, 0.1], shinR: [0.7], root: [0, -0.14, -0.06] } },
  { t: 0.54, pose: { spine: [0.45], chest: [0.55], head: [-0.5], armR: [1.2, 0], foreR: [0.2], armL: [1.2, 0], foreL: [0.2], legL: [0.9, 0.1], shinL: [0.8], legR: [-0.5, 0.1], shinR: [0.4], root: [0, -0.2, 0.12] } }, { t: 0.75, pose: { spine: [0.5], chest: [0.5], head: [-0.4], armR: [0.7, 0], foreR: [0.4], armL: [0.7, 0], foreL: [0.4], legL: [0.9, 0.1], shinL: [0.9], legR: [-0.4, 0.1], shinR: [0.5], root: [0, -0.22, 0.12] } },
  { t: 1, pose: { spine: [0], chest: [0], head: [0], armR: [0.3, 0.2], foreR: [0.7], armL: [0.3, 0.2], foreL: [0.7], legL: [0.1, 0.1], shinL: [0.2], legR: [-0.1, 0.1], shinR: [0.2], root: [0, 0, 0] } }] }
/** Shield first. */
const BASH = { seconds: 0.95, hit: [0.5, 0.66], keys: [
  { t: 0, pose: { chest: [0, 0.1], armL: [0.5, 0.2], foreL: [1.4], root: [0, 0, 0] } }, { t: 0.34, pose: { hips: [0, 0.3], chest: [0.1, 0.7], armL: [0.2, 0.5], foreL: [1.9], armR: [-0.3, 0.4], foreR: [0.8], legL: [0.3, 0.1], shinL: [0.8], legR: [0.1, 0.1], shinR: [0.7], root: [0, -0.12, -0.05] } },
  { t: 0.54, pose: { hips: [0.1, -0.35], chest: [0.25, -0.6], armL: [1.5, 0], foreL: [0.7], armR: [-0.5, 0.5], foreR: [0.6], legL: [0.9, 0.1], shinL: [0.8], legR: [-0.5, 0.1], shinR: [0.4], root: [0, -0.16, 0.14] } }, { t: 0.72, pose: { hips: [0.1, -0.35], chest: [0.22, -0.55], armL: [1.4, 0], foreL: [0.8], armR: [-0.4, 0.5], foreR: [0.6], legL: [0.8, 0.1], shinL: [0.8], legR: [-0.4, 0.1], shinR: [0.4], root: [0, -0.15, 0.12] } },
  { t: 1, pose: { hips: [0, 0], chest: [0, 0], armL: [0.45, 0.25], foreL: [1.35], armR: [0.3, 0.2], foreR: [0.8], legL: [0.1, 0.1], shinL: [0.2], legR: [-0.1, 0.1], shinR: [0.2], root: [0, 0, 0] } }] }
