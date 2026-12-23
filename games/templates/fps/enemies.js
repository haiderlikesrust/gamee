import { angleDelta, clamp, creature, humanoid, THREE, weapon } from '@coinop/engine'
import { GATES } from './level.js'

// What each enemy is and how it thinks. main.js calls spawn(kind, wave).
// The engine moves them, finds paths, keeps them apart and shows damage.

const A = new THREE.Vector3(), B = new THREE.Vector3()

export function createEnemies(ctx, onKill) {
  const { mobs, fx, audio, theme, rng, time, hud } = ctx, n = ctx.num
  const paint = { trim: theme.primary, glow: theme.accent }
  const tougher = (wave) => n('enemyHealth') * (1 + (wave - 1) * n('healthGrowth')), hard = n('enemyDamage'), quick = n('enemySpeed')

  /** A slow glowing shot the player can dodge. */
  const bolt = (m, from, damage, o = {}) => {
    const p = m.target
    if (!p) return
    B.copy(p.eye).setY(p.eye.y - 0.35)
    // Aim a little ahead of a running player.
    B.addScaledVector(p.velocity, clamp(from.distanceTo(B) / (o.speed ?? 20)) * (o.lead ?? 0.45))
    A.subVectors(B, from).normalize(); A.x += rng.range(-1, 1) * (o.spread ?? 0.03); A.y += rng.range(-1, 1) * (o.spread ?? 0.03) * 0.6; A.z += rng.range(-1, 1) * (o.spread ?? 0.03)
    fx.shoot({ from, dir: A, speed: o.speed ?? 20, radius: o.radius ?? 0.12, color: theme.accent, hits: 'player', owner: m, life: 3, trail: o.trail, onHit: (h) => { if (h.owner === p) p.hurt(damage, { from: m.position }); else fx.impact(h.point, h.normal, { color: theme.ground }) } })
    fx.muzzle(from, A, theme.accent, o.radius ? 1.2 : 0.7); audio.play('laser', { at: from, pitch: o.pitch ?? 1 })
  }

  const drone = (wave) => mobs.add({
    kind: 'drone', body: creature({ kind: 'drone', size: 1, colors: paint }), at: airGate(), fly: rng.range(2.1, 3.4), health: n('droneHealth') * tougher(wave), speed: n('droneSpeed') * quick, turn: 6, headshot: 1, color: theme.accent, linger: 1.6, onDeath: died,
    think(m, dt) {
      const p = m.target
      if (!p) return
      m.face(p.position)
      if (m.every('side', 2.6, 0.4)) m.data.side = rng.sign()
      m.strafe(p.position, m.data.side, m.data.far ??= rng.range(8, 13), 0.85)
      if (m.data.charge > 0) { m.data.charge -= dt; if (m.data.charge <= 0) { m.center(A); bolt(m, A.clone().addScaledVector(B.set(Math.sin(m.yaw), 0, Math.cos(m.yaw)), 0.7), n('droneDamage') * hard, { speed: 19, radius: 0.15, trail: true }); m.body.attack(0.3) } } else if (m.age > 1.2 && m.distance() < 28 && m.every('shot', 2.1, 0.35) && m.sees() && m.claim('air', 3, 1.2)) { m.data.charge = 0.42; m.body.flash(theme.accent, 0.42, 0.7); audio.play('warn', { at: m.position, volume: 0.6, pitch: 1.5 }) }
    },
  })

  const trooper = (wave) => {
    const body = humanoid({ look: 'trooper', colors: paint }), m = mobs.add({
      kind: 'trooper', body, at: gate(), health: n('trooperHealth') * tougher(wave), speed: n('trooperSpeed') * quick * rng.range(0.9, 1.1), headshot: 1, color: theme.accent, onDeath: died,
      think(m, dt) {
        const p = m.target
        if (!p) return
        const d = m.distance(), sees = m.every('look', 0.2) ? (m.data.sees = m.sees()) : m.data.sees
        body.aimPitch = Math.atan2(p.eye.y - 0.3 - (m.position.y + 1.4), d)
        if (!sees || d > 21) { m.seek(); body.crouch = Math.max(0, body.crouch - dt * 4); return }
        m.face(p.position)
        // Work round to the side the player is not looking at.
        const off = angleDelta(p.yaw, Math.atan2(m.position.x - p.position.x, m.position.z - p.position.z))
        if (m.every('plan', 2.4, 0.4)) { m.data.side = Math.abs(off) < 2.3 ? Math.sign(off) || 1 : rng.sign(); m.data.hold = rng.chance(0.35) }
        if (m.data.hold) body.crouch = Math.min(1, body.crouch + dt * 5); else { body.crouch = Math.max(0, body.crouch - dt * 5); m.strafe(p.position, m.data.side, 12, 0.8) }
        if (m.data.shots > 0) { if (m.every('burst', 0.13)) { m.data.shots--; body.weapon.tip.getWorldPosition(A); bolt(m, A.clone(), n('trooperDamage') * hard, { speed: 34, spread: 0.035, pitch: 1.35, lead: 0.3 }); body.play('shoot') } } else if (m.age > 0.8 && m.every('fire', 1.9, 0.3) && m.offAngle(p.position) < 0.35 && m.claim('ground', 2, 0.9)) m.data.shots = 3 + (wave > 5 ? 1 : 0)
      },
    })
    body.hold(weapon('rifle', paint))
    return m
  }

  const crawler = (wave) => mobs.add({
    kind: 'crawler', body: creature({ kind: 'crawler', size: 0.95, colors: { ...paint, main: '#4a3a44', trim: theme.secondary } }), at: gate(), health: n('crawlerHealth') * tougher(wave), speed: n('crawlerSpeed') * quick * rng.range(0.9, 1.1), turn: 10, color: theme.accent, linger: 1.4, onDeath: died,
    think(m) {
      const p = m.target
      if (!p) return
      const d = m.distance()
      if (!m.grounded) { if (d < 1.5 && Math.abs(p.position.y - m.position.y) < 1.8 && m.every('bite', 1.2)) p.hurt(n('crawlerDamage') * hard, { from: m.position, knock: 4 }); return }
      if (d < 6 && d > 2.2 && m.offAngle(p.position) < 0.4 && m.every('leap', 2.4, 0.3)) { const k = 1.35 / 0.62; m.jump(6.4, (p.position.x - m.position.x) * k * 0.8, (p.position.z - m.position.z) * k * 0.8); m.body.attack(0.6); audio.play('swing', { at: m.position, pitch: 0.8 }); return }
      m.seek(undefined, { stop: 1.1 })
      if (d < 1.7 && m.every('claw', 0.95)) m.body.attack(0.4, () => { if (!m.dead && m.distance() < 2.1) p.hurt(n('crawlerDamage') * hard, { from: m.position, knock: 3 }) })
    },
  })

  const boss = (wave) => {
    const body = humanoid({ look: 'mech', colors: { trim: '#9a3b30', glow: theme.accent } }), damage = n('bossDamage') * hard
    const m = mobs.add({
      kind: 'boss', body, at: [GATES[0][0], 0, GATES[0][1]], yaw: Math.PI, health: n('bossHealth') * n('enemyHealth') * (1 + (wave / n('bossEvery') - 1) * 0.6), speed: 2.5 * quick, turn: 2.6, weight: 1, headshot: 1, radius: 1.15, color: theme.accent, linger: 4,
      onHurt(m) { hud.boss('Foreman', m.health / m.maxHealth); for (const [i, at] of [0.66, 0.33].entries()) if (m.health / m.maxHealth < at && !m.data[`help${i}`]) { m.data[`help${i}`] = true; drone(wave); drone(wave); audio.play('alarm') } },
      onDeath(m, hit) { hud.boss(null); fx.explosion(m.center(), { size: 3, color: theme.accent }); fx.debris(m.center(), { count: 40, size: 0.4, speed: 12, color: theme.secondary }); audio.play('explosion'); time.slow(0.25, 0.9); for (const x of mobs.list) if (x !== m && !x.dead) time.after(rng.range(0.2, 0.9), () => x.hurt(9999, { silent: true })); died(m, hit) },
      think(m) {
        const p = m.target
        if (!p) return
        const d = m.distance()
        body.aimPitch = 0
        if (!m.data.busy) { m.seek(undefined, { stop: 6 }); if (d < 14) m.face(p.position) } else m.face(p.position)
        if (m.data.busy || m.age < 2.4 || !m.every('attack', 2.7, 0.15)) return
        m.data.busy = true
        if (d < 8.5) {
          audio.play('roar', { at: m.position, pitch: 0.9 }); fx.warn(A.copy(m.position).setY(m.position.y + 0.06), 8.5, 0.85, theme.accent)
          body.play('smash', { seconds: 1.5, onHit: () => shockwave(m, damage) }); time.after(1.7, () => { m.data.busy = false })
        } else if (rng.chance(0.55)) {
          audio.play('alarm', { at: m.position }); body.play('cast', { seconds: 1.2 })
          for (let i = 0; i < 6; i++) time.after(0.35 + i * 0.14, () => { if (!m.dead) mortar(m, p, damage, i) })
          time.after(1.9, () => { m.data.busy = false })
        } else {
          for (let i = 0; i < 9; i++) time.after(0.5 + i * 0.1, () => { if (m.dead) return; body.jointPosition(i % 2 ? 'handL' : 'handR', A); bolt(m, A.clone(), damage * 0.35, { speed: 27, spread: 0.06, radius: 0.17, pitch: 0.7, lead: 0.7 }) })
          body.flash(theme.accent, 0.5, 0.5); audio.play('warn', { at: m.position }); time.after(1.8, () => { m.data.busy = false })
        }
      },
    })
    hud.boss('Foreman', 1); audio.play('roar'); ctx.audio.intensity(1); ctx.moment('boss-comes', wave)
    return m
  }

  /** A ring on the ground. Jump over it. */
  const shockwave = (m, damage) => {
    if (m.dead) return
    const at = m.position.clone(), p = m.target; let r = 1, done = false
    fx.ring(at.clone().setY(at.y + 0.1), { color: theme.accent, radius: 11, life: 0.75, glow: 2.6 }); fx.dust(at, 6, theme.ground); fx.shake(0.55); audio.play('explosion', { at, pitch: 0.75 })
    const stop = time.every(1 / 60, () => { r += 0.23; if (r > 11.5) return stop(); if (!p || done) return; const d = Math.hypot(p.position.x - at.x, p.position.z - at.z); if (Math.abs(d - r) < 0.9 && p.position.y - at.y < 0.7) { done = true; p.hurt(damage, { from: at, knock: 9 }) } })
  }
  /** Shells that fall where the player is about to be. */
  const mortar = (m, p, damage, i) => {
    const flight = 1.25, to = p.position.clone().addScaledVector(p.velocity, i % 2 ? 0.7 : 0.1); to.x += rng.range(-2.6, 2.6); to.z += rng.range(-2.6, 2.6); to.y = Math.max(0, ctx.physics.groundAt(to.x, to.z, p.position.y + 2))
    const from = m.center(new THREE.Vector3()); from.y += 1.6
    const v = to.clone().sub(from).divideScalar(flight); v.y += 0.5 * 18 * flight
    fx.warn(to.clone().setY(to.y + 0.05), 2.3, flight, theme.accent)
    fx.shoot({ from, dir: v, speed: v.length(), gravity: 18, radius: 0.24, life: flight, color: theme.accent, trail: true, owner: m, onHit: () => true }); audio.play('cannon', { at: from, pitch: 1.3, volume: 0.6 })
    time.after(flight, () => { fx.explosion(to, { size: 0.95, color: theme.accent, shake: 0.35 }); audio.play('explosion', { at: to, pitch: 1.25, volume: 0.7 }); const d = p.position.distanceTo(to); if (d < 2.6) p.hurt(damage * (1 - d / 4.4), { from: to, knock: 5 }) })
  }

  function died(m, hit) {
    const at = m.center(new THREE.Vector3())
    if (m.kind !== 'boss') { fx.explosion(at, { size: m.kind === 'drone' ? 0.8 : 0.5, color: theme.accent, shake: 0.12 }); fx.debris(at, { count: 9, size: 0.17, speed: 7, color: rng.chance(0.5) ? theme.secondary : theme.primary }); if (m.kind === 'drone') audio.play('explosion', { at, volume: 0.45, pitch: 1.6 }) }
    onKill(m, !!hit.crit)
  }
  /** Gate the player is not standing in front of. */
  const gate = () => { const p = ctx.player?.position, far = GATES.filter(([x, z]) => !p || Math.hypot(p.x - x, p.z - z) > 11), [x, z] = rng.pick(far.length ? far : GATES); return [x + rng.range(-1.4, 1.4), 0, z + rng.range(-0.6, 0.6)] }
  const airGate = () => { const [x, , z] = gate(); return [x * 0.96, 4, z * 0.96] }

  const kinds = { drone, trooper, crawler, boss }
  return { spawn: (kind, wave) => kinds[kind](wave) }
}

/** What each wave contains. */
export function planWave(ctx, wave) {
  const n = ctx.num, every = Math.max(2, Math.round(n('bossEvery'))), size = n('firstWave') + (wave - 1) * n('waveGrowth')
  if (wave % every === 0) return { spawn: { boss: 1, crawler: Math.floor(wave / 2) }, note: 'Something big is coming' }
  const spawn = { drone: Math.ceil(size * (wave < 2 ? 1 : 0.45)) }
  if (wave > 1) spawn.trooper = Math.floor(size * 0.4)
  if (wave > 2) spawn.crawler = Math.floor(size * 0.35)
  return { spawn, note: wave === 1 ? 'Drones first' : wave === 2 ? 'Troopers flank. Keep moving' : wave === 3 ? 'Crawlers jump. Shoot them early' : '' }
}
