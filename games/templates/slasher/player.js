import { angleDelta, clamp, damp, disposeTree, flatDistance, glowMaterial, sculpt, THREE } from '@ploot/engine'
import { createHero, MOVES } from './hero.js'

// The player: chains of attacks, soft aim, roll, parry, axe throw and rage.
// What an attack does is in MOVES in hero.js. How foes take it is in foes.js.
// With others, others.show() tells them what is done here, and friend() is
// somebody who lies on the ground close by. duel: { start } when people fight each
// other. Then heavy beats guard, guard and parry beat light, and light beats heavy.

/** Hints already given. Kept between runs, so nobody reads one twice. */
const told = new Set()

const A = new THREE.Vector3(), B = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0)

export function createPlayer(ctx, foes, rules, at, others = null, duel = null) {
  const show = (...a) => others?.show(...a)
  const { input, fx, audio, time, theme, coin, hud, mobs, scene } = ctx, n = ctx.num
  const { body, axe } = createHero(ctx, others ? ctx.room.me : null)
  const p = ctx.thirdPerson({ body, at, yaw: duel?.start.turn ?? 0, health: n('playerHealth') * (duel ? n('duelHealth') : 1) + coin.bonus('health'), regen: n('playerRegen'), grace: duel ? 0.08 : 0.35, walk: n('walkSpeed'), run: n('sprintSpeed'), jump: 0, distance: 6, fov: 60, pitch: -0.24, radius: 0.42 })
  const power = coin.effect('damage') * n('axePower')
  let pace = coin.effect('speed') * n('playerSpeed'), paced = false
  p.speedScale = pace
  input.bind('attack', { touch: 'Hit', big: true }).bind('heavy', { touch: 'Heavy' }).bind('dodge', { touch: 'Roll' })
  input.bind('block', { keys: ['KeyE', 'KeyL'], pad: [6], touch: 'Parry' }).bind('throw', { keys: ['KeyR', 'KeyV'], pad: [7], touch: 'Axe' }).bind('ability', { touch: 'Rage', pad: [4] }).bind('lock', { keys: ['KeyT', 'Mouse1'], pad: [11] })

  // ---- State ------------------------------------------------------------------

  let attack = null, chain = '', chainLeft = 0, want = '', wantLeft = 0, guard = null, inner = false, swing = null
  let rage = 0, raging = 0, lock = null, mark = null, looked = 0, lastYaw = p.yaw, closeAt = -9, dodged = false
  const raged = () => raging > 0

  // Ring under the feet: how full the rage is. A small gem hangs over the enemy the next blow goes to.
  const ring = new THREE.Group(), segs = 60
  const back = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.78, segs, 1), new THREE.MeshBasicMaterial({ color: '#2c3450', transparent: true, opacity: 0.55, depthWrite: false }))
  const fill = new THREE.Mesh(new THREE.RingGeometry(0.625, 0.755, segs, 1), glowMaterial(theme.accent, 1.5))
  for (const [i, m] of [back, fill].entries()) { m.rotation.x = -Math.PI / 2; m.position.y = i * 0.008; m.renderOrder = 2; ring.add(m) }
  fill.geometry.setDrawRange(0, 0)
  const gem = sculpt({ color: theme.accent, glow: 2.2 }).loft([{ at: [0, -0.16, 0], w: 0.01 }, { at: [0, 0.03, 0], w: 0.085, n: 1.2 }, { at: [0, 0.12, 0], w: 0.01 }], { seg: 4 }).mesh()
  gem.visible = false
  const lamp = new THREE.PointLight(theme.accent, 4, 7, 1.6)
  scene.add(ring, gem, lamp); ctx.smooth(ring); ctx.smooth(gem); ctx.smooth(lamp)
  ctx.run.own({ dispose() { for (const o of [ring, gem]) { o.removeFromParent(); disposeTree(o) } back.material.dispose(); fill.material.dispose(); lamp.removeFromParent(); lamp.dispose(); if (flight) { flight.group.removeFromParent(); disposeTree(flight.group) } } })

  const addRage = (v) => { if (raged()) return; const was = rage; rage = clamp(rage + v * n('rageGain'), 0, 100); if (was < 100 && rage >= 100) { audio.play('powerup'); fx.ring(p.position, { color: theme.accent, radius: 3, life: 0.5 }); fx.burst({ at: A.copy(p.position).setY(p.position.y + 0.4), count: 18, color: theme.accent, color2: '#ffe7a8', speed: 3.5, dir: UP, spread: 0.6, size: 0.1, life: 0.8, gravity: -2, glow: 2.6 }) } }

  /** One short hint, once. The key names follow the device in use. */
  const hint = (id, text) => { if (told.has(id)) return; told.add(id); hud.toast(text[input.device] ?? text.keys) }

  // ---- Aim ----------------------------------------------------------------------

  /** Direction the player means: the stick when it is held, else the locked enemy, else where the body faces. */
  const intent = () => { const v = input.move; if (v.length() > 0.35) return Math.atan2(Math.sin(p.yaw) * v.y - Math.cos(p.yaw) * v.x, Math.cos(p.yaw) * v.y + Math.sin(p.yaw) * v.x); return p.facing }
  const target = (range = n('lockRange')) => {
    if (lock && !lock.dead && input.move.length() < 0.35 && flatDistance(lock.position, p.position) < range + lock.radius) return lock
    return foes.pick(p.position, intent(), range, input.move.length() > 0.35 ? 1.6 : Math.PI)
  }

  // ---- Attacks --------------------------------------------------------------------

  const start = (kind) => {
    const prev = chainLeft > 0 ? MOVES[chain] : null, armed = body.weapon === axe
    let name = kind === 'heavy' ? prev?.heavy ?? 'hew' : prev?.light ?? 'cut'
    if (!armed) { if (kind === 'heavy') return recall(); name = prev?.fist ? prev.light : 'jab' }
    else if (MOVES[name].fist) name = 'cut'
    const move = MOVES[name], foe = target(), speed = n('attackSpeed') * (raged() ? 1.18 : 1)
    let yaw = foe ? Math.atan2(foe.position.x - p.position.x, foe.position.z - p.position.z) : intent(), step = move.lunge * 0.55
    // Step just far enough to reach the target, never through it.
    if (foe) step = clamp((flatDistance(foe.position, p.position) - foe.radius - 1.25) / 0.17, 0, 21)
    dropGuard()
    const seconds = body.play(move.clip, { speed, onHit: () => strike(move) })
    p.lunge(step, 0.17, yaw); p.rooted = seconds * 0.94
    attack = { move, name, left: seconds, seconds, open: seconds * (move.big ? 0.72 : 0.64), t: 0 }
    chain = name; chainLeft = seconds + 0.4
    if (armed) trail(seconds)
    show('swing', name, speed)
    time.after(seconds * 0.24, () => { if (attack?.move === move) audio.play(move.fist ? 'step' : 'swing', { pitch: move.big ? 0.72 : 1, vary: 0.12, volume: move.big ? 1 : 0.8 }) })
  }
  /** A trail must be drawn once before it may stop, else the engine draws garbage. */
  const endTrail = (x) => { const left = 0.1 - (time.now - x.born); if (left > 0) time.after(left, () => x.t.stop()); else x.t.stop() }
  const endSwing = () => { if (swing) endTrail(swing); swing = null }
  const trail = (seconds) => { endSwing(); swing = { born: time.now, t: fx.trail(axe.root, { to: axe.tip, color: raged() ? '#ff6a2a' : theme.accent, life: 0.15, glow: 1.3 }), left: seconds * 0.74 } }

  const strike = (move) => {
    struck = time.now
    const base = move.heavyHit ? n('heavyDamage') : n('lightDamage'), amount = base * move.damage * power * (raged() ? n('rageDamage') : 1)
    const f = B.set(Math.sin(p.facing), 0, Math.cos(p.facing)).clone(), spot = p.position.clone().addScaledVector(f, 1.7), radius = n('slamRadius') * (raged() ? 1.25 : 1)
    if (move.ground || move.blast) {
      foes.snow(spot, move.blast ? 2.2 : 1.1); fx.decal(A.copy(spot).setY(spot.y + 0.07), UP, { color: '#4d5670', size: move.blast ? 1.5 : 0.7, life: 7, alpha: 0.5 })
      if (move.blast) { fx.ring(A.copy(spot).setY(spot.y + 0.1), { color: theme.accent, radius: radius * 1.3, life: 0.35 }); fx.debris(spot, { color: theme.secondary, count: 10, size: 0.16, speed: 7 }); audio.play('explosion', { pitch: 1.15, volume: 0.8 }) }
    }
    const list = move.blast ? mobs.list.filter((m) => !m.dead && flatDistance(m.position, spot) < radius + m.radius) : mobs.inArc(p.position, p.facing, move.reach, move.half)
    let best = 0
    for (const m of list) {
      // A slam is weaker toward its edge.
      const edge = move.blast ? 1 - 0.4 * clamp(flatDistance(m.position, spot) / radius) : 1, got = foes.land(m, amount * edge * ctx.rng.range(0.92, 1.08), { name: move.clip, raged: raged(), from: p.position, knock: move.knock, stagger: raged() ? Math.max(0.5, move.stagger ?? 0) : move.stagger, breaks: move.breaks, lift: move.lift })
      if (!got) continue
      if (got === 'block') hint('shield', { keys: 'Shields stop light blows. Heavy ones break them' })
      best = Math.max(best, got === 'block' ? 1 : got === 'kill' ? 3 : 2)
      if (got !== 'block') { gore(m, f, move); addRage(got === 'weak' ? 7 : move.big ? 6 : 4); rules.onHit(m, got); if (raged()) p.health = Math.min(p.maxHealth, p.health + 3) }
    }
    if (!best) { if (move.big) fx.shake(move.shake * 0.4); return }
    const k = n('hitStop')
    time.hitStop((move.stop + (best === 3 ? 0.035 : 0)) * k); fx.shake(move.shake + (best === 3 ? 0.12 : 0)); p.punch(move.big ? 0.45 : 0.18)
    if (best === 1) { attack && (attack.open = attack.seconds * 0.8); return }
    audio.play(move.fist ? 'impact' : 'slash', { pitch: move.big ? 0.75 : 1, vary: 0.12 })
    if (best === 3 && mobs.count() === 0) time.slow(0.25, 0.55)
  }
  /** Sparks and chips fly the way the axe went. */
  const gore = (m, dir, move) => {
    m.center(A); A.addScaledVector(dir, -m.radius * 0.5)
    fx.burst({ at: A, dir: B.copy(dir).setY(0.35), spread: 0.7, count: move.big ? 20 : 10, color: '#fff3d6', color2: theme.accent, speed: 12, size: 0.035, shape: 'spark', glow: 3.4, life: 0.34, gravity: 12 })
    fx.burst({ at: A, dir: B, spread: 0.6, count: move.big ? 9 : 4, color: ctx.params.foeGlow, color2: '#ffffff', speed: 6, size: 0.09, life: 0.5, gravity: 14, shape: 'dot', glow: 1.4 })
    fx.flashLight(A, theme.accent, move.big ? 44 : 20, 0.1)
    if (move.big) fx.debris(A, { color: '#7d8db3', count: 4, size: 0.12, speed: 6, dir: B })
  }

  // ---- Parry ------------------------------------------------------------------------

  const raise = () => {
    const foe = foes.threat(p.position) ?? foes.pick(p.position, p.facing, 6)
    if (foe) p.face(foe.position)
    show('guard')
    guard = { t: 0 }; attack = null; endSwing(); body.play(body.weapon ? 'parry' : 'block'); p.rooted = 0.12; audio.play('empty', { pitch: 0.7, volume: 0.7 })
  }
  const dropGuard = () => { if (!guard) return; guard = null; if (body.isPlaying('parry') || body.isPlaying('block')) body.stop() }
  const parried = (m) => {
    guard = { t: 9 }; p.safe = 0.7; chain = 'back'; chainLeft = 1.2
    A.copy(p.position).addScaledVector(B.set(Math.sin(p.facing), 0, Math.cos(p.facing)), 0.7).setY(p.position.y + 1.2)
    fx.burst({ at: A, count: 1, color: '#ffffff', speed: 0.01, size: 1.1, grow: 0.3, life: 0.2, glow: 2.4, shape: 'star' }); fx.sparks(A, theme.accent, 26); fx.ring(A, { color: '#cfeaff', radius: 2.2, life: 0.3, normal: B, glow: 1.4 }); fx.flashLight(A, '#ffe7c0', 22, 0.16)
    audio.play('clang', { pitch: 0.85, volume: 1.2 }); audio.play('headshot', { pitch: 0.7 }); time.hitStop(0.11 * n('hitStop')); time.slow(0.35, 0.4); fx.shake(0.3); p.punch(0.6); addRage(22)
    if (m && !m.dead) foes.parried(m)
    show('parry'); rules.onParry(m)
  }
  /** Against others: when somebody turned my blow away, how long I still stand open, and when I last lost my feet. */
  let reel = 0, felled = -9, struck = -9
  p.onHurt = (amount, o) => {
    if (inner) return
    const src = o.from, front = src ? Math.abs(angleDelta(p.facing, Math.atan2(src.x - p.position.x, src.z - p.position.z))) < 1.7 : false, big = !!duel && (o.knock ?? 0) >= 5
    if (guard && !o.danger && front) {
      if (guard.t < n('parryWindow')) { parried(duel ? others.nearest(src) : o.by); return false }
      // Against others a heavy blow goes through a guard that came too early.
      if (guard.t < 9 && big) hint('heavy', { keys: 'A heavy blow breaks your guard. Roll, or parry at the white star' })
      if (guard.t < 9 && !big) {
        // Late, but the axe is still in the way.
        inner = true; p.hurt(amount * n('guardTakes'), { ...o, knock: (o.knock ?? 4) * 0.7 }); inner = false
        fx.sparks(A.copy(p.position).setY(p.position.y + 1.1), '#cfeaff', 10); audio.play('clang', { pitch: 1.1, volume: 0.8 }); return false
      }
    }
    // Light blows do not push him away from a friend he is helping up, or he would have to begin again each time.
    if (helping && !big && !o.danger && (o.knock ?? 4) < 8) { inner = true; p.hurt(amount, { ...o, knock: 0.5 }); inner = false; addRage(amount * 0.45); rules.onHurt(); return false }
    if (o.danger) hint('roll', { keys: 'Red circle: roll away with Space', pad: 'Red circle: roll away with B', touch: 'Red circle: tap Roll' })
    else hint('parry', { keys: 'White star: press E to parry', pad: 'White star: press LT to parry', touch: 'White star: tap Parry' })
    addRage(amount * 0.45); rules.onHurt()
    if (raged()) return
    if (duel) {
      // Light blows hurt, but nobody is held in place by them, and nobody falls twice in a row.
      if (!big || time.now - felled < 1.6) return
      felled = time.now; dropGuard(); attack = null; endSwing(); body.play('stagger', { seconds: 0.55 }); p.rooted = 0.36; show('hurt'); return
    }
    attack = null; endSwing()
    if (amount > 15) { body.play('stagger', { seconds: 0.6 }); p.rooted = 0.38; show('hurt') }
  }

  /** Somebody has turned my blow away. For a moment I stand open. Nobody can claim that who was not struck at. */
  const reeled = () => {
    if (!duel || p.dead || reel > 0 || time.now - struck > 0.9) return
    reel = 0.95; struck = -9; dropGuard(); attack = null; want = ''; endSwing(); body.play('stagger', { seconds: 1 }); p.rooted = 0.95; p.enabled = false
    audio.play('clang', { pitch: 0.8 }); fx.shake(0.25); show('reel')
  }

  // ---- Axe throw ------------------------------------------------------------------------

  /** null in the hand, else { group, spin, vel, state: 'out' | 'stuck' | 'back', hit, gone, trail } */
  let flight = null
  const throwAxe = () => {
    const range = n('axeThrowRange'), foe = lock && !lock.dead ? lock : foes.pick(p.position, input.move.length() > 0.35 ? intent() : p.yaw, range, 0.9) ?? foes.pick(p.position, p.facing, range, 0.7)
    if (foe) p.face(foe.position); else p.facing = p.yaw
    dropGuard(); attack = null; p.rooted = 0.36; show('throw')
    body.play('throw', { seconds: 0.46, onHit() {
      if (flight || body.weapon !== axe) return
      const from = body.jointPosition('handR', new THREE.Vector3()), group = new THREE.Group(), spin = new THREE.Group()
      const to = foe && !foe.dead ? (foe.data.golem?.aim(p.position) ?? foe.center(new THREE.Vector3())).clone() : from.clone().addScaledVector(B.set(Math.sin(p.facing), 0.02, Math.cos(p.facing)), range)
      body.hold(null)
      axe.object.position.set(0, -0.5, 0); axe.object.rotation.set(0, 0, 0); axe.object.scale.setScalar(1.15); spin.add(axe.object); group.add(spin); group.position.copy(from); scene.add(group); ctx.smooth(group); ctx.smooth(spin)
      const vel = to.sub(from).normalize().multiplyScalar(n('axeThrowSpeed'))
      group.rotation.y = Math.atan2(vel.x, vel.z); show('out', vel.x, vel.y, vel.z)
      flight = { group, spin, vel, state: 'out', hit: new Set(), gone: 0, t: 0, trail: null }
      flight.trail = { born: time.now, t: fx.trail(group, { color: theme.accent, width: 0.2, life: 0.28, glow: 1.6 }) }
      audio.play('dash', { pitch: 1.2 }); fx.shake(0.08)
    } })
  }
  const recall = () => { if (!flight || flight.state === 'back') return; flight.state = 'back'; flight.t = 0; flight.hit.clear(); show('back'); audio.play('boost', { pitch: 1.3, volume: 0.7 }); if (!attack && p.dodging <= 0) body.play('call') }
  const caught = () => {
    const f = flight; flight = null; endTrail(f.trail); f.group.removeFromParent()
    body.hold(axe); if (!attack && p.dodging <= 0 && !guard) body.play('caught'); else if (body.isPlaying('call')) body.stop()
    body.jointPosition('handR', A); fx.sparks(A, theme.accent, 12); fx.flashLight(A, theme.accent, 30, 0.12); fx.shake(0.12); p.punch(0.2); audio.play('clang', { pitch: 1.35, volume: 0.7 }); ctx.moment('axe-caught')
  }
  const fly = (dt) => {
    const f = flight, g = f.group.position; f.t += dt
    if (f.state === 'stuck') { if (f.t > 2.2) recall(); return }
    f.spin.rotation.x += dt * (f.state === 'back' ? -26 : 26)
    if (f.state === 'back') { body.jointPosition('handR', A); const v = 16 + f.t * 60, d = g.distanceTo(A); if (d < Math.max(0.7, v * dt * 1.2)) return caught(); f.vel.copy(A).sub(g).normalize().multiplyScalar(v); f.group.rotation.y = Math.atan2(-f.vel.x, -f.vel.z) }
    const step = f.vel.length() * dt
    if (f.state === 'out') {
      const wall = ctx.physics.raycast(g, A.copy(f.vel).normalize(), step + 0.35, { layers: ['world', 'prop'] })
      if (wall) { g.copy(wall.point).addScaledVector(wall.normal, 0.12); f.state = 'stuck'; f.t = 0; endTrail(f.trail); fx.impact(wall.point, wall.normal, { size: 2 }); foes.snow(wall.point, 0.6); audio.play('impact', { at: g, pitch: 0.7 }); fx.shake(0.1); return }
      f.gone += step; if (f.gone > n('axeThrowRange')) return recall()
    }
    g.addScaledVector(f.vel, dt)
    for (const m of mobs.list) {
      if (m.dead || f.hit.has(m)) continue
      if (m.data.golem ? !m.data.golem.touch(g) : flatDistance(m.position, g) > m.radius + 0.75 || g.y < m.position.y - 0.3 || g.y > m.position.y + m.height + 0.6) continue
      f.hit.add(m)
      const got = foes.land(m, n('axeThrowDamage') * power * (raged() ? n('rageDamage') : 1), { name: 'axe', from: f.state === 'back' ? A.copy(g).sub(f.vel) : p.position, knock: 4, stagger: 0.9, axe: true, point: g.clone() })
      if (!got) continue
      time.hitStop(0.05 * n('hitStop')); fx.shake(0.16); if (got !== 'block') { gore(m, A.copy(f.vel).normalize().clone(), { big: true }); addRage(5); rules.onHit(m, got); audio.play('slash', { at: g }) }
      // Bodies this heavy stop it.
      if (f.state === 'out' && (got === 'block' || m.data.heavy)) return recall()
    }
    if (Math.random() < 0.6) fx.burst({ at: g, count: 1, color: theme.accent, color2: '#ffe7a8', speed: 1, size: 0.07, life: 0.5, glow: 2.4, shape: 'dot' })
  }

  // ---- Rage --------------------------------------------------------------------------------

  const unleash = () => {
    raging = n('rageSeconds'); told.add('rage'); show('rage'); rules.onRage(); attack = null; dropGuard(); p.rooted = 0.62; p.safe = Math.max(p.safe, 0.9)
    audio.play('roar', { pitch: 1.5 }); ctx.audio.intensity(1)
    body.play('roar', { onHit() {
      foes.blast(A.copy(p.position).setY(p.position.y + 0.6), 1.5, theme.accent); fx.ring(A.copy(p.position).setY(p.position.y + 0.08), { color: theme.accent, radius: 7, life: 0.5, glow: 2.6 }); p.punch(0.7); fx.tint(theme.accent, 0.4, 0.7)
      for (const m of mobs.list) if (!m.dead && flatDistance(m.position, p.position) < 5.5 + m.radius) foes.land(m, n('heavyDamage') * power, { name: 'rage', from: p.position, knock: 11, stagger: 1.4, breaks: true })
    } })
  }

  // ---- Helping up -----------------------------------------------------------------------------

  /** The engine counts the seconds. Here it is only seen: he kneels down and holds out his hand. */
  let helping = false
  const help = () => {
    const lies = others.friend(), on = !!lies && !attack && !guard && p.dodging <= 0 && (input.down('interact') || (input.touch && !input.down('attack') && p.speed < 1))
    if (on === helping) return
    helping = on; show('help', on)
    if (on) { p.face(lies.position); body.play('help') } else if (body.isPlaying('help')) body.stop()
  }

  // ---- Every update --------------------------------------------------------------------------

  const ask = (what) => { want = what; wantLeft = 0.34 }
  const update = (dt) => {
    // A role that a creator has given somebody can make him faster or slower. The engine has just said so.
    if (others && !paced) { paced = true; pace = p.speedScale }
    if (p.dead) { helping = false; if (reel > 0) { reel = 0; p.enabled = true } gem.visible = false; ring.visible = false; lamp.intensity = 0; endSwing(); if (flight) fly(dt); return }
    // The engine pushes nobody apart from the player, so do it here.
    for (const m of mobs.list) { if (m.dead || !m.grounded || p.dodging > 0) continue; const dx = p.position.x - m.position.x, dz = p.position.z - m.position.z, d = Math.hypot(dx, dz) || 0.01, r = m.radius + p.radius * 0.8; if (d < r) p.push((dx / d) * (r - d) * 14, 0, (dz / d) * (r - d) * 14) }

    // Friends give way a little, so four of them in front of one enemy do not melt into one.
    if (others && p.dodging <= 0) for (const q of others.near(p, 0.95)) p.push(q.x * 12, 0, q.z * 12)

    if (p.dodging > 0) { if (!dodged) { dodged = true; attack = null; guard = null; endSwing(); show('roll') } } else dodged = false
    if (attack) { attack.t += dt; if (attack.t >= attack.seconds) attack = null }
    if (swing) { swing.left -= dt; if (swing.left <= 0) endSwing() }
    chainLeft -= dt; wantLeft -= dt
    if (guard) guard.t += dt

    if (input.pressed('attack')) ask('light')
    if (input.pressed('heavy') && !(input.device === 'pad' && others?.friend())) ask('heavy')
    if (input.pressed('throw')) ask('throw')
    // The key that parries also helps a friend up. Next to one the axe stays down, unless a blow is coming.
    if (input.pressed('block') && !(others?.friend() && !foes.threat(p.position, 5))) ask('guard')
    if (input.pressed('ability') && rage >= 100 && !raged()) ask('rage')
    if (input.pressed('lock')) { lock = lock ? null : target(22); if (!lock) p.target = null }
    const free = reel <= 0 && (!attack || attack.t > attack.open) && p.dodging < 0.1 && !body.isPlaying('roar')
    // A parry may cut the start of a swing short, so reacting is never too late.
    const early = attack && attack.t < attack.seconds * 0.3
    if (wantLeft > 0 && want && (free || (want === 'guard' && early))) {
      const w = want; want = ''
      if (w === 'light' || w === 'heavy') start(w); else if (w === 'throw') { if (flight) recall(); else throwAxe() } else if (w === 'guard') raise(); else if (w === 'rage') unleash()
    }
    if (guard && guard.t < 9 && guard.t > 0.34 && !input.down('block')) dropGuard()
    if (guard && guard.t >= 9.4) dropGuard()
    if (others) help()
    if (reel > 0 && (reel -= dt) <= 0) p.enabled = true
    if (flight) fly(dt)

    if (raged()) {
      raging -= dt; rage = (raging / n('rageSeconds')) * 100
      if (Math.random() < 0.55) fx.burst({ at: A.set(p.position.x, p.position.y + 0.8, p.position.z), count: 1, color: '#ff6a2a', color2: '#ffd98a', speed: 2.2, dir: UP, spread: 0.5, size: 0.2, grow: 0.2, life: 0.6, gravity: -3, glow: 2.4, radius: 0.55 })
      if (ctx.time.now % 0.5 < dt) body.flash(theme.accent, 0.5, 0.3)
      if (raging <= 0) { rage = 0; raging = 0; rules.onCalm() }
    } else if (rage >= 100) hint('rage', duel ? { keys: 'Your rage is full. Press F', pad: 'Your rage is full. Press LB', touch: 'Your rage is full. Tap Rage' } : { keys: 'The ring is full. Press F for rage', pad: 'The ring is full. Press LB for rage', touch: 'The ring is full. Tap Rage' })
    fill.scale.setScalar(rage >= 100 && !raged() ? 1.04 + Math.sin(time.now * 9) * 0.05 : 1)
    p.speedScale = pace * (guard && guard.t < 9 ? 0.4 : 1) * (raged() ? 1.12 : 1)

    camera(dt)
    // Feedback in the world.
    ring.visible = true; ring.position.set(p.position.x, p.position.y + 0.075, p.position.z); ring.rotation.y = p.yaw; fill.geometry.setDrawRange(0, Math.round((rage / 100) * segs) * 6)
    lamp.position.copy(flight ? flight.group.position : A.copy(p.position).addScaledVector(B.set(Math.sin(p.facing), 0, Math.cos(p.facing)), 0.7)); lamp.position.y += flight ? 0.3 : 1.2; lamp.intensity = (raged() ? 9 : 4) + Math.sin(ctx.time.now * 13) * 0.6
    mark = target()
    gem.visible = !!mark && !mark.data.asleep
    if (mark) { const w = mark.data.golem?.aim(p.position); if (w) gem.position.copy(w).setY(w.y + 1); else gem.position.set(mark.position.x, mark.position.y + mark.height + 0.42 + Math.sin(ctx.time.now * 5) * 0.05, mark.position.z); gem.rotation.y += dt * 3 }
  }

  /** The camera helps: it backs away from giants and turns toward a fight the player has lost sight of. */
  const camera = (dt) => {
    const moved = Math.abs(angleDelta(lastYaw, p.yaw)); looked = moved > 0.0015 ? 0 : looked + dt
    const giant = mobs.list.find((m) => !m.dead && m.data.heavy && !m.data.asleep), d = giant ? flatDistance(giant.position, p.position) : 0
    p.distance = damp(p.distance, giant?.data.golem ? 10 : giant ? 7.2 : ctx.camera.aspect < 1 ? 7.2 : 6, 2, dt)
    if (lock && (lock.dead || flatDistance(lock.position, p.position) > 30)) { lock = foes.pick(p.position, p.yaw, 14); if (!lock) p.target = null }
    if (lock) p.target = lock.center(p.target instanceof THREE.Vector3 ? p.target : new THREE.Vector3())
    else {
      const foe = giant && d < 26 ? giant : foes.pick(p.position, p.yaw, 9)
      if (foe && looked > (input.device === 'keys' ? 0.7 : 0.35)) {
        const off = angleDelta(p.yaw, Math.atan2(foe.position.x - p.position.x, foe.position.z - p.position.z)), free = giant ? 0.2 : 0.5
        // Look up at something this tall.
        if (foe.data.golem) p.pitch = damp(p.pitch, -0.12, 0.8, dt)
        if (Math.abs(off) > free) p.yaw += (off - Math.sign(off) * free) * (1 - Math.exp(-(input.device === 'keys' ? 1.3 : 2.4) * dt))
      }
    }
    lastYaw = p.yaw
  }

  return {
    p, body, update, addRage, reeled,
    get rage() { return rage }, get raging() { return raging > 0 }, get flight() { return flight }, get attack() { return attack }, get guarding() { return !!guard }, get lock() { return lock },
    /** A roll through a blow that would have landed. */
    closeCall() { if (time.now - closeAt < 0.5) return false; closeAt = time.now; time.slow(0.35, 0.4); audio.play('boost', { pitch: 1.6, volume: 0.6 }); addRage(12); fx.number(A.copy(p.position).setY(p.position.y + 2), 'Close', { color: '#bfe9ff' }); return true },
    /** Back to the start of a court, axe in hand. */
    place(at) { if (flight) { const f = flight; flight = null; endTrail(f.trail); f.group.removeFromParent(); body.hold(axe) } attack = guard = null; lock = null; p.target = null; body.stop(); p.teleport(at, 0) },
  }
}
