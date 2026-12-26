import { angleDelta, damp, dampAngle, flatDistance, THREE } from '@ploot/engine'
import { hitAt, MOVES } from './hero.js'

// The computers that take empty places in a match. Only the host runs them, everybody
// else sees them like people. They fight with the same axe and the same rules: they roll out
// of red circles, sometimes parry, take a crystal of the golem that nobody else is at, and
// come when somebody lies in the snow. They make mistakes, and they do not hit as hard,
// so the people stay the ones who win it. In a duel they fight for themselves.

const A = new THREE.Vector3(), D = new THREE.Vector3(), chance = (k) => Math.random() < k, between = (a, b) => a + Math.random() * (b - a)

export function createMates(ctx, { foes, quest, others, duel = null }) {
  const { room, time, physics, mobs } = ctx, n = ctx.num, all = new Map(), power = n('axePower') * n('mateDamage')
  const friends = (a, b) => room.way === 'team' || a.side === b.side
  room.brain((seat, me) => { const mate = createMate(seat, me); all.set(me, mate); return mate })

  /** People and computers who could need a hand, nearest first. */
  const fallen = (seat, p) => room.seats.filter((s) => s !== seat && !s.gone && !s.out && s.player?.dead && friends(s, seat) && flatDistance(s.player.position, p) < 40).sort((a, b) => flatDistance(a.player.position, p) - flatDistance(b.player.position, p))[0]
  const people = () => room.seats.filter((s) => !s.bot && !s.gone && s.player && !s.player.dead).map((s) => s.player)
  /** Somebody of another side, in the same shape as an enemy. */
  const rival = (s) => ({ seat: s, data: {}, stunned: 0, radius: s.player.radius, get position() { return s.player.position }, get dead() { return s.player.dead || s.out || s.gone }, distance: (q) => flatDistance(s.player.position, q), center: (v) => v.copy(s.player.position).setY(s.player.position.y + 1) })

  function createMate(seat, me) {
    const p = me.position, show = (...a) => others.as(seat, ...a), by = seat.n
    let swing = null, chain = '', chainLeft = 0, roll = 0, guard = 0, stagger = 0, wait = between(0.4, 1.2), side = seat.n % 2 ? 1 : -1, turn = 0, stuck = 0, helping = false, away = 0, gem = null, look = 0, yawTo = me.yaw
    const seen = new Map(), dir = new THREE.Vector3()

    /** Straight to a place, along the grid when it is a person, and a step aside where it does not go on. */
    const go = (to) => {
      const dx = to.x - p.x, dz = to.z - p.z, d = Math.hypot(dx, dz)
      D.set(dx / (d || 1), 0, dz / (d || 1))
      if (!room.leadsTo(p, to.x, to.z, D) && stuck > 0.35) { D.set(D.x * 0.35 - D.z * side, 0, D.z * 0.35 + D.x * side).normalize(); stuck -= 0.008 }
      return d
    }
    const face = (at) => { yawTo = Math.atan2(at.x - p.x, at.z - p.z) }
    const hands = (on) => { if (helping === on) return; helping = on; show('help', on) }

    /** On a rival the engine carries the blow to his own screen, with the name of this seat on it. */
    const deal = (s, amount, knock) => room.blow(s, amount, { from: { x: p.x, z: p.z }, knock, by })
    const strike = (name) => {
      const move = MOVES[name], amount = n(move.heavyHit ? 'heavyDamage' : 'lightDamage') * move.damage * power, at = A.set(p.x + Math.sin(me.yaw) * 1.7, p.y, p.z + Math.cos(me.yaw) * 1.7).clone(), r = n('slamRadius')
      if (duel) { for (const s of rivals()) { const q = s.player.position, d = flatDistance(q, move.blast ? at : p); if (d < (move.blast ? r : move.reach) + s.player.radius && (move.blast || Math.abs(angleDelta(me.yaw, Math.atan2(q.x - p.x, q.z - p.z))) < move.half)) deal(s, amount * between(0.92, 1.08), move.knock) } return }
      const list = move.blast ? mobs.list.filter((m) => !m.dead && flatDistance(m.position, at) < r + m.radius) : mobs.inArc(p, me.yaw, move.reach, move.half)
      for (const m of list) foes.land(m, amount * between(0.92, 1.08), { name, from: p.clone(), knock: move.knock, stagger: move.stagger, breaks: move.breaks, lift: move.lift, by })
    }
    const start = (heavy) => {
      const prev = chainLeft > 0 ? MOVES[chain] : null, name = heavy ? prev?.heavy ?? 'hew' : prev?.light ?? 'cut', { at, seconds } = hitAt(name), speed = n('attackSpeed') * 0.94
      swing = { name, t: 0, at: at / speed, seconds: seconds / speed, done: false }; chain = name; chainLeft = swing.seconds + 0.5; show('swing', name, speed)
    }
    const fling = (m) => {
      const from = new THREE.Vector3(p.x + Math.sin(me.yaw) * 0.5, p.y + 1.3, p.z + Math.cos(me.yaw) * 0.5), to = (gem ?? m.center(new THREE.Vector3())).clone(), to_ = to.clone(), far = from.distanceTo(to), v = to.sub(from).normalize().multiplyScalar(n('axeThrowSpeed')), point = gem?.clone()
      show('throw'); away = 0.24 + (far / v.length()) * 2 + 0.7; swing = { name: '', t: 0, at: 9, seconds: 0.46, done: true }
      time.after(0.24, () => {
        if (me.dead) return
        show('out', v.x, v.y, v.z)
        time.after(far / v.length(), () => { show('back'); if (duel) { if (!me.dead && !m.dead && physics.sees(from, m.center(new THREE.Vector3())) && m.center(new THREE.Vector3()).distanceTo(to_) < 1.2) deal(m.seat, n('axeThrowDamage') * power, 4); return } if (!me.dead && !m.dead) foes.land(m, n('axeThrowDamage') * power, { name: 'axe', from: p.clone(), knock: 4, stagger: 0.9, axe: true, point: point ?? m.center(new THREE.Vector3()), by }) })
      })
    }
    /** Something is about to land here. Now and then it is not seen in time. */
    const alarm = () => {
      if (duel) for (const s of rivals()) {
        const b = others.blows.get(s.n), left = b ? b.at - time.now : 9, key = b
        if (left <= 0 || left > 0.4 || flatDistance(s.player.position, p) > b.reach + 0.6) continue
        if (!seen.has(key)) { const k = Math.random(), skill = n('rivalSkill'); seen.set(key, k < skill * 0.45 ? 'parry' : k < skill ? 'roll' : '') }
        const what = seen.get(key)
        if (what === 'parry' && left < 0.16) { face(s.player.position); turning = { s, b }; return 'parry' }
        if (what === 'roll' && left < 0.22) { D.set((p.z - s.player.position.z) * side, 0, -(p.x - s.player.position.x) * side).add(A.set(p.x - s.player.position.x, 0, p.z - s.player.position.z)); return 'roll' }
      }
      for (const z of foes.zones) {
        const left = z.when - time.now
        if (left < 0 || left > 0.75 || flatDistance(z.at, p) > z.radius + 0.6) continue
        if (!seen.has(z)) seen.set(z, chance(0.82) ? between(0.18, 0.6) : -1)
        if (left < seen.get(z)) { D.set(p.x - z.at.x, 0, p.z - z.at.z); if (D.lengthSq() < 0.05) D.set(side, 0, 0); return 'roll' }
      }
      for (const m of mobs.list) {
        // In a duel everybody has a body in this list, this one too. Their blows are read above.
        if (m.dead || m.seat) continue
        for (const w of m.data.golem?.waves ?? []) { const d = flatDistance(w.at, p); if (w.amount && !w.done.includes(me) && w.r < d && d - w.r < 1.8) { if (!seen.has(w)) seen.set(w, chance(0.8) ? 1 : -1); if (seen.get(w) > 0) { D.set(w.at.x - p.x, 0, w.at.z - p.z); return 'roll' } } }
        const left = (m.data.threat ?? 0) - m.age, key = `${m.net}/${m.data.turn}`
        if (left <= 0 || left > 0.3 || m.distance(p) > (m.data.golem ? 6 : 3.2) || m.offAngle(p) > 1.4) continue
        if (!seen.has(key)) seen.set(key, chance(0.3) ? 'parry' : chance(0.5) ? 'roll' : '')
        if (seen.get(key) === 'parry' && left < 0.2) { face(m.position); return 'parry' }
        if (seen.get(key) === 'roll') { D.set(p.x - m.position.x, 0, p.z - m.position.z); return 'roll' }
      }
      return ''
    }
    /** Whom to go for. A golem with crystals: one that no person is at. */
    const prey = () => {
      gem = null
      if (duel) { const l = rivals().sort((a, b) => want(a) - want(b)); return l[0] && flatDistance(l[0].player.position, p) < 14 ? rival(l[0]) : null }
      let best = null, score = Infinity
      for (const m of mobs.list) { if (m.dead || m.data.asleep) continue; const d = flatDistance(m.position, p) - m.radius + (m.data.golem ? 4 : 0); if (d < score) { score = d; best = m } }
      const gems = best?.data.golem?.gems ?? []
      if (gems.length) { const who = people(), near = (at) => Math.min(9, ...who.map((q) => flatDistance(q.position, at))), mine = gems.map((g, i) => ({ at: g.at, d: flatDistance(g.at, p) * 0.6 - near(g.at) + (g.at.y > 3.1 ? ((i + by) % gems.length) * 5 : 0) })).sort((a, b) => a.d - b.d)[0]; gem = mine.at }
      return best
    }
    let foe = null, turning = null
    const rivals = () => room.seats.filter((s) => s !== seat && s.side !== seat.side && !s.out && !s.gone && s.player && !s.player.dead), want = (s) => flatDistance(s.player.position, p) + (s.player.health / s.player.maxHealth) * 3

    /** Outside the ring, or about to be. */
    const astray = () => { const z = room.zone; return !!z && Math.hypot(p.x - z.x, p.z - z.z) > z.r * 0.88 }
    return {
      /** Somebody has turned its blow away. */
      reel() { if (time.now - (others.blows.get(by)?.at ?? -9) > 0.9) return; stagger = 0.95; swing = null; guard = 0; show('reel') },
      /** What it has to take. Everybody else feels it at home. */
      hit(due) {
        if (me.dead || roll > 0.12) return
        const front = Math.abs(angleDelta(me.yaw, Math.atan2(due.from.x - p.x, due.from.z - p.z))) < 1.7
        if (guard > 0 && !due.danger && front) { guard = 0; show('parry'); foes.parried(due.m, seat); return }
        me.hurt(due.amount * n('mateHurt'), { from: due.from, knock: due.knock })
        D.set(p.x - due.from.x, 0, p.z - due.from.z).normalize(); me.velocity.addScaledVector(D, due.knock)
        if (due.amount > 15) { stagger = 0.5; swing = null; show('hurt') }
      },
      step(dt) {
        if (turning && time.now >= turning.b.at) { const { s } = turning; turning = null; if (guard > 0 && flatDistance(s.player.position, p) < 4) { guard = 0; wait = 0; me.safe = 0.35; show('parry'); room.send('reel', s.n, { brief: true, as: seat }) } }
        chainLeft -= dt; wait -= dt; turn -= dt; stagger -= dt; away -= dt; guard -= dt; look -= dt
        if (seen.size > 60) seen.clear()
        if (turn <= 0) { turn = between(1.4, 3.2); side = -side }
        const v = me.velocity, busy = swing || stagger > 0 || guard > 0
        let speed = 0
        D.set(0, 0, 0)
        if (roll > 0) { roll -= dt; D.copy(dir); speed = 9.5 } else {
          if (look <= 0 || foe?.dead) { look = 0.35; foe = prey() } else if (gem && foe?.data.golem) { const g = foe.data.golem.gems.find((x) => x.at.distanceTo(gem) < 1.6); if (g) gem = g.at; else look = 0 }
          const danger = stagger > 0 ? '' : alarm(), friend = fallen(seat, p)
          if (danger === 'roll' && D.lengthSq() > 0) { dir.copy(D).setY(0).normalize(); roll = 0.42; if (duel) me.safe = Math.max(me.safe, 0.34); swing = null; hands(false); yawTo = Math.atan2(dir.x, dir.z); me.yaw = yawTo; show('roll') }
          else if (danger === 'parry' && guard <= 0) { guard = 0.36; if (duel) me.safe = Math.max(me.safe, 0.3); swing = null; show('guard') }
          else if (astray()) { hands(false); D.set(0, 0, 0); const to = duel.goal(p, seat.side); go(to); face(to); speed = 6.6 }
          else if (friend && !(foe && !foe.data.golem && foe.distance(p) < 2.4) && !busy) {
            D.set(0, 0, 0)
            const d = go(friend.player.position); speed = 6.6; face(friend.player.position)
            if (d < 1.7) { speed = 0; hands(true); room.helps(seat, friend, dt) } else hands(false)
          } else if (foe) {
            hands(false); D.set(0, 0, 0)
            const at = gem && gem.y < 3.1 ? gem : foe.position, reach = gem && gem.y < 3.1 ? 1.7 : foe.radius + 1.5, d = flatDistance(at, p), high = gem && gem.y > 3.1, down = foe.data.golem && foe.stunned > 0
            face(at)
            if (high && !down) {
              // Up there only a thrown axe gets.
              if (d > 11) { go(at); speed = 6 } else if (d < 6) { go(at); D.negate(); speed = 4.5 } else { D.set(-(at.z - p.z) / d * side, 0, (at.x - p.x) / d * side); speed = 1.8 }
              if (away <= 0 && !busy && wait <= 0 && d < 15) { fling(foe); wait = between(0.5, 1.4) }
            } else {
              if (d > reach + 0.5) { go(at); speed = d > 6 ? 6.8 : 5 } else if (wait > 0 && !swing && !foe.data.golem) { D.set(-(at.z - p.z) / (d || 1) * side, 0, (at.x - p.x) / (d || 1) * side); speed = 1.6 }
              if (away <= 0 && !busy && d < reach + 0.7 && (wait <= 0 || chainLeft > 0.1)) { start(foe.data.guard > 0 || chance(0.24)); if (chance(0.3)) { chainLeft = 0; wait = between(0.4, 1.1) } }
            }
          } else {
            // Nothing to fight: stay with the people, and lead the way where they are already gone.
            hands(false); D.set(0, 0, 0)
            if (duel) { const to = duel.goal(p, seat.side), d = go(to); if (d > 1.5) { speed = 5.6; face(to) } }
            else { const friends = people().sort((a, b) => flatDistance(a.position, p) - flatDistance(b.position, p)), q = friends[0], goal = q && flatDistance(q.position, p) > 4 + by ? q.position : quest.phase === 'fight' ? null : q && q.position.z > p.z + 1.5 ? q.position : null
            if (goal) { go(goal); speed = flatDistance(goal, p) > 9 ? 7.4 : 5.4; face(goal) } }
          }
          if (swing) { const m = swing; m.t += dt; speed = m.t < 0.18 && foe && flatDistance(foe.position, p) > foe.radius + 1 ? 5 : 0; D.set(Math.sin(me.yaw), 0, Math.cos(me.yaw)); if (!m.done && m.t >= m.at) { m.done = true; strike(m.name) } if (m.t >= m.seconds * 0.92) swing = null } else if (stagger > 0 || guard > 0) speed = 0
        }
        // Nobody stands inside an enemy.
        for (const m of mobs.list) { if (m.dead || m.seat === seat || roll > 0) continue; const dx = p.x - m.position.x, dz = p.z - m.position.z, d = Math.hypot(dx, dz) || 0.01, r = m.radius + me.radius; if (d < r) { v.x += (dx / d) * (r - d) * 60 * dt; v.z += (dz / d) * (r - d) * 60 * dt } }
        if (roll <= 0) for (const q of others.near(me, 1.25)) { v.x += q.x * 46 * dt; v.z += q.z * 46 * dt }
        const x = p.x, z = p.z, k = roll > 0 ? 30 : 9
        speed *= n('playerSpeed')
        v.x = damp(v.x, D.x * speed, k, dt); v.z = damp(v.z, D.z * speed, k, dt); v.y -= physics.gravity * dt
        me.grounded = physics.moveCharacter(p, v, dt, { radius: me.radius, height: me.height, step: 0.5, grounded: me.grounded }).grounded
        if (speed > 1 && Math.hypot(p.x - x, p.z - z) < speed * dt * 0.25) stuck = Math.min(1.4, stuck + dt)
        if (p.y < -20) me.teleport(room.farPlace(seat))
        if (!swing || swing.t < swing.at * 0.8) me.yaw = dampAngle(me.yaw, yawTo, 11, dt)
      },
    }
  }
  return {
    reel(seat) { all.get(seat.player)?.reel() },
    update() { for (const due of foes.dues.splice(0)) all.get(due.p)?.hit(due) },
  }
}
