import { clamp, disposeTree, flatDistance, THREE } from '@ploot/engine'
import { createHero, hitAt, MOVES } from './hero.js'

// The other wardens in a match: how they look, and what they are seen doing. The
// engine knows where everybody is. What he does with his axe he says himself, with
// one small word that is only a picture for the others: a blow counts where it was
// struck. Alone nothing here is ever called.

/** Pieces of the ring under somebody's feet. */
const RING = 40
const UP = new THREE.Vector3(0, 1, 0), A = new THREE.Vector3(), B = new THREE.Vector3()

export function createOthers(ctx, foes) {
  const { room, fx, audio, scene, time, theme } = ctx, n = ctx.num, all = new Map()
  /** Whose blow lands when, for whoever wants to turn it away: seat to { at, reach }. */
  const blows = new Map(), swings = (seat, name, speed = 1) => blows.set(seat.n, { at: time.now + hitAt(name).at / speed, reach: MOVES[name].reach || 4 })

  /** The figure of somebody else. A ring in his colour lies under his feet, so four wardens in fur stay apart in a fight. The bright part of it is the health he has left. */
  room.body((seat) => {
    const { body, axe } = createHero(ctx, seat), ring = new THREE.Group(), [whole, left] = [['#10131c', 0.35], [seat.color, 0.85]].map(([color, opacity], i) => { const m = new THREE.Mesh(new THREE.RingGeometry(0.54, 0.7, RING), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.y = 0.07 + i * 0.008; m.renderOrder = 2; ring.add(m); return m })
    body.object.add(ring)
    all.set(seat.n, { seat, body, axe, flight: null, trail: null, raging: 0, ring, left, whole })
    return body
  })
  ctx.run.own({ dispose() { for (const h of all.values()) if (h.flight) { h.flight.group.removeFromParent(); disposeTree(h.flight.group) } } })

  const ahead = (h, d, y = 0) => A.copy(h.seat.player.position).addScaledVector(B.set(Math.sin(h.yaw), 0, Math.cos(h.yaw)), d).setY(h.seat.player.position.y + y)
  const endTrail = (x) => { if (!x) return; const left = 0.1 - (time.now - x.born); if (left > 0) time.after(left, () => x.t.stop()); else x.t.stop() }

  const pictures = {
    /** name: of a blow in MOVES. */
    swing(h, name, speed) {
      const move = MOVES[name]
      if (!move) return
      const pace = clamp(Number(speed) || 1, 0.4, 3), seconds = h.body.play(move.clip, { speed: pace, onHit: () => land(h, move) }), foe = h.seat.player.foe
      swings(h.seat, name, pace)
      // Against each other the star says when to parry, like with the frozen.
      if (foe) { foe.data.threat = foe.age + hitAt(name).at / pace; if (move.big && flatDistance(h.seat.player.position, ctx.player.position) < 6) foes.glint(h.axe.tip.getWorldPosition(new THREE.Vector3())) }
      endTrail(h.trail); h.trail = null
      if (h.body.weapon === h.axe) { const t = (h.trail = { born: time.now, t: fx.trail(h.axe.root, { to: h.axe.tip, color: h.raging > 0 ? '#ff6a2a' : theme.accent, life: 0.15, glow: 1.3 }) }); time.after(seconds * 0.74, () => { if (h.trail === t) { endTrail(t); h.trail = null } }) }
      time.after(seconds * 0.24, () => audio.play(move.fist ? 'step' : 'swing', { at: h.seat.player.position, pitch: move.big ? 0.72 : 1, vary: 0.12, volume: 0.6 }))
    },
    roll(h) { h.body.play('roll', { seconds: 0.5 }); fx.dust(h.seat.player.position, 1); audio.play('dash', { at: h.seat.player.position, volume: 0.6 }) },
    guard(h) { h.body.play(h.body.weapon ? 'parry' : 'block'); time.after(0.4, () => { if (h.body.isPlaying('parry') || h.body.isPlaying('block')) h.body.stop() }) },
    /** He has turned a blow away. */
    parry(h) { ahead(h, 0.7, 1.2); fx.sparks(A, theme.accent, 20); fx.ring(A, { color: '#cfeaff', radius: 1.8, life: 0.3, normal: B, glow: 1.4 }); audio.play('clang', { at: A, pitch: 0.85 }) },
    throw(h) { h.body.play('throw', { seconds: 0.46 }) },
    /** The axe leaves his hand. */
    out(h, x, y, z) {
      if (h.flight) home(h)
      if (h.body.weapon !== h.axe || ![x, y, z].every((v) => Math.abs(v) < 99)) return
      const group = new THREE.Group(), spin = new THREE.Group(), o = h.axe.object
      h.body.jointPosition('handR', group.position); h.body.hold(null)
      o.position.set(0, -0.5, 0); o.rotation.set(0, 0, 0); o.scale.setScalar(1.15); spin.add(o); group.add(spin); group.rotation.y = Math.atan2(x, z); scene.add(group); ctx.smooth(group); ctx.smooth(spin)
      h.flight = { group, spin, vel: new THREE.Vector3(x, y, z), state: 'out', t: 0, trail: { born: time.now, t: fx.trail(group, { color: theme.accent, width: 0.2, life: 0.28, glow: 1.6 }) } }
      audio.play('dash', { at: group.position, pitch: 1.2, volume: 0.6 })
    },
    back(h) { if (h.flight) { h.flight.state = 'back'; h.flight.t = 0; if (!h.body.isPlaying()) h.body.play('call') } },
    rage(h) {
      h.raging = n('rageSeconds')
      h.body.play('roar', { onHit: () => { const p = h.seat.player.position; foes.blast(A.copy(p).setY(p.y + 0.6).clone(), 1.2, theme.accent); fx.ring(A.copy(p).setY(p.y + 0.08), { color: theme.accent, radius: 7, life: 0.5, glow: 2.6 }) } })
      audio.play('roar', { at: h.seat.player.position, pitch: 1.5 })
    },
    hurt(h) { h.body.play('stagger', { seconds: 0.6 }) },
    reel(h) { h.body.play('stagger', { seconds: 1 }); if (h.seat.player.foe) h.seat.player.foe.data.threat = 0 },
    help(h, on) { if (on) h.body.play('help'); else if (h.body.isPlaying('help')) h.body.stop() },
  }
  /** Where a heavy blow meets the ground. What it does to an enemy everybody hears from the one who struck. */
  const land = (h, move) => {
    if (!move.ground && !move.blast) return
    const p = h.seat.player; if (!p) return
    const at = A.set(p.position.x + Math.sin(p.yaw) * 1.7, p.position.y, p.position.z + Math.cos(p.yaw) * 1.7).clone(), near = flatDistance(at, ctx.player.position) < 9
    foes.snow(at, move.blast ? 1.8 : 0.9)
    if (move.blast) { fx.ring(A.copy(at).setY(at.y + 0.1), { color: theme.accent, radius: n('slamRadius') * 1.3, life: 0.35 }); fx.debris(at, { color: theme.secondary, count: 8, size: 0.16, speed: 7 }); audio.play('explosion', { at, pitch: 1.15, volume: 0.6 }); if (near) fx.shake(0.15) }
  }
  const home = (h) => { const f = h.flight; h.flight = null; endTrail(f.trail); f.group.removeFromParent(); h.body.hold(h.axe) }
  const fly = (h, dt) => {
    const f = h.flight, g = f.group.position; f.t += dt
    if (f.state === 'stuck') { if (f.t > 4) f.state = 'back'; return }
    f.spin.rotation.x += dt * (f.state === 'back' ? -26 : 26)
    if (f.state === 'back') {
      h.body.jointPosition('handR', A); const v = 16 + f.t * 60
      if (g.distanceTo(A) < Math.max(0.7, v * dt * 1.2)) { home(h); if (h.body.isPlaying('call')) h.body.play('caught'); fx.sparks(A, theme.accent, 8); audio.play('clang', { at: A, pitch: 1.35, volume: 0.4 }); return }
      f.vel.copy(A).sub(g).normalize().multiplyScalar(v)
    } else {
      const step = f.vel.length() * dt, wall = ctx.physics.raycast(g, A.copy(f.vel).normalize(), step + 0.35, { layers: ['world', 'prop'] })
      if (wall) { g.copy(wall.point).addScaledVector(wall.normal, 0.12); f.state = 'stuck'; f.t = 0; fx.impact(wall.point, wall.normal, { size: 2 }); return }
      // The word that it comes back is late or lost.
      if (f.t > n('axeThrowRange') / n('axeThrowSpeed') + 1.5) f.state = 'back'
    }
    g.addScaledVector(f.vel, dt)
  }

  room.on('hero', ([what, ...a], from) => {
    const h = all.get(from.n)
    if (from.me || (from.bot && room.host) || !h || !from.player || from.player.dead) return
    h.yaw = from.player.yaw
    if (Object.hasOwn(pictures, what)) pictures[what](h, ...a)
  })

  return {
    /** What the player here does, or a computer of this screen. */
    show(what, ...a) { if (what === 'swing') swings(room.me, ...a); room.send('hero', [what, ...a], { brief: true }) },
    as(seat, what, ...a) { const h = all.get(seat.n); if (h) { h.yaw = seat.player.yaw; pictures[what](h, ...a) } room.send('hero', [what, ...a], { brief: true, as: seat }) },
    get: (seat) => all.get(seat.n), blows,
    /** Against each other: whoever stands closest to where a blow came from. */
    nearest(at) { let best = null, d = 4; for (const m of ctx.mobs.list) if (m.seat && !m.dead && flatDistance(m.position, at) < d) { d = flatDistance(m.position, at); best = m } return best },
    /** How far to give way to everybody who stands closer than r. */
    near(q, r) {
      const list = []
      for (const s of room.seats) { const o = s.player; if (!o || o === q || o.dead || s.gone) continue; const x = q.position.x - o.position.x, z = q.position.z - o.position.z, d = Math.hypot(x, z); if (d < r) { const a = d < 0.05 ? s.n * 1.7 : Math.atan2(x, z); list.push({ x: Math.sin(a) * (r - d), z: Math.cos(a) * (r - d) }) } }
      return list
    },
    /** Somebody who lies on the ground within reach of a hand, or null. */
    friend() { const { player: p } = ctx; return room.seats.find((s) => !s.me && !s.out && s.player?.dead && (room.way === 'team' || s.side === room.me.side) && s.player.position.distanceTo(p.position) < 2.2)?.player ?? null },
    update(dt) {
      for (const h of all.values()) {
        const p = h.seat.player
        if (!p) continue
        // Whoever stands right before the camera would hide the whole fight.
        if (h.body.object.visible && ctx.camera.position.distanceTo(A.copy(p.position).setY(p.position.y + 1.2)) < 1.9) h.body.object.visible = false
        h.ring.visible = !p.dead; h.left.geometry.setDrawRange(0, Math.ceil(clamp(p.health / p.maxHealth, 0, 1) * RING) * 6)
        if (h.flight) { if (p.dead || h.seat.gone) home(h); else fly(h, dt) }
        if (h.raging > 0) { h.raging -= dt; if (!p.dead && Math.random() < 0.4) fx.burst({ at: A.set(p.position.x, p.position.y + 0.8, p.position.z), count: 1, color: '#ff6a2a', color2: '#ffd98a', speed: 2.2, dir: UP, spread: 0.5, size: 0.2, grow: 0.2, life: 0.6, gravity: -3, glow: 2.4, radius: 0.55 }) }
      }
    },
  }
}

/** Friends begin side by side: seat 0 where he always does, the others around him. */
export const beside = (at, n) => [at[0] + [0, 1.7, -1.7, 3.2, -3.2][n % 5], at[1], at[2] - [0, 0.5, 0.5, 1.2, 1.2][n % 5]]
