import { clamp, mix, THREE } from '@coinop/engine'
import { STAGE_COLORS } from './kart.js'

// Sound and particles that follow the karts: engine, wind, drift sparks, dust,
// wind lines. Nothing here changes the race.

const A = new THREE.Vector3(), B = new THREE.Vector3(), F = new THREE.Vector3(), R = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), DOWN = new THREE.Vector3(0, -1, 0)

export function createFeel(ctx, karts, player) {
  const { fx, audio, run, theme } = ctx, motor = run.own(audio.loop('engine', 0)), skid = run.own(audio.loop('skid', 0)), wind = run.own(audio.loop('wind', 0)), dust = mix(theme.ground, theme.fog, 0.6)
  const trails = player.model.exhausts.map((e) => { const t = fx.trail(e, { color: theme.accent, width: 0.16, life: 0.34, glow: 2.2 }); run.own(t); return t })
  let beat = 0, streak = 0, scrape = 0, clang = 0, loops = 0

  player.onStage = (s) => { audio.tone({ note: 62 + s * 5, seconds: 0.14, volume: 0.5, type: 'triangle' }); audio.play('coin', { volume: 0.35, pitch: 0.8 + s * 0.2 }); for (const e of player.model.exhausts) fx.burst({ at: e.getWorldPosition(A), count: 12, color: STAGE_COLORS[s], speed: 5, size: 0.05, shape: 'spark', glow: 3.4, life: 0.35, gravity: 9 }) }
  player.onBoost = () => { fx.tint(theme.accent, 0.18, 0.4); fx.burst({ at: A.copy(player.position).setY(player.position.y + 0.5), count: 16, color: '#ffffff', color2: theme.accent, dir: F.set(-Math.sin(player.dir), 0.12, -Math.cos(player.dir)), spread: 0.35, speed: 13, size: 0.16, glow: 2.4, life: 0.4 }) }
  for (const k of karts) {
    k.onLanded = (air) => { if (k === player || near(k) < 45) { fx.dust(k.position, 2 + air * 2, dust); fx.ring(A.copy(k.position).setY(k.position.y + 0.1), { color: '#ffffff', radius: 2.2, life: 0.25 }); audio.play('land', { at: k === player ? undefined : k.position, volume: 0.7 }) } if (k === player) fx.shake(0.18) }
    k.onBump = (strength) => { if (near(k) > 40 || (k.knocked ?? 0) > ctx.time.now) return; k.knocked = ctx.time.now + 0.2; fx.sparks(A.copy(k.position).setY(k.position.y + 0.5), '#ffd9a0', 6 + strength * 14); if (k === player) { fx.shake(0.1 + strength * 0.3); audio.play('impact', { volume: 0.4 + strength }) } }
  }
  const near = (k) => Math.hypot(k.position.x - player.position.x, k.position.z - player.position.z)

  return {
    wall(into, st) {
      A.set(player.position.x - st.nx * player.radius, player.position.y + 0.5, player.position.z - st.nz * player.radius)
      if (into > 5 && clang <= 0) { clang = 0.22; fx.shake(clamp(into / 40, 0.08, 0.4)); audio.play('clang', { volume: clamp(into / 24, 0.2, 0.8), pitch: 0.8 }); fx.sparks(A, '#ffd08a', 10 + into) } else if ((scrape += 1) % 4 === 0) fx.sparks(A, '#ffd08a', 3)
    },
    update(dt) {
      const p = player, k = clamp(p.pace / p.topSpeed, 0, 1.4), hot = p.boosting > 0
      clang -= dt
      if ((loops -= dt) <= 0) { loops = 0.05; motor.volume(0.16 + k * 0.2 + (hot ? 0.1 : 0)); motor.pitch(0.62 + k * 0.95 + (p.drifting ? 0.12 : 0) + (p.grounded ? 0 : 0.2))
      skid.volume(p.drifting && p.grounded ? 0.16 + k * 0.1 : 0); skid.pitch(0.85 + p.stage * 0.12)
      wind.volume(clamp((k - 0.45) * 0.55) + (hot ? 0.15 : 0)); wind.pitch(0.8 + k * 0.5) }
      for (const t of trails) t.on = (hot && p.grounded) || ctx.time.now < 0.4 // a trail needs one point before it can rest
      if ((beat -= dt) <= 0) {
        beat = 0.034
        for (const q of karts) {
          const mine = q === p
          if (!mine && near(q) > 42) continue
          const back = F.set(-Math.sin(q.dir), 0.35, -Math.cos(q.dir))
          if (q.drifting && q.grounded) q.model.exhausts.forEach((e, i) => { if (!mine && i) return; e.getWorldPosition(A).setY(q.position.y + 0.12); fx.burst({ at: A, count: q.stage ? 3 : 1, color: STAGE_COLORS[q.stage], color2: q.stage ? '#ffffff' : dust, dir: back, spread: 0.55, speed: q.stage ? 6.5 : 3, size: q.stage ? 0.05 + q.stage * 0.012 : 0.16, shape: q.stage ? 'spark' : 'smoke', glow: q.stage ? 3.2 : 0, life: 0.32, gravity: q.stage ? 9 : 0, alpha: q.stage ? 1 : 0.35 }) })
          if (q.grounded && q.on.ground !== 'road' && q.on.ground !== 'paved' && q.pace > 8) fx.burst({ at: A.copy(q.position).setY(q.position.y + 0.15), count: 2, color: dust, dir: back, spread: 0.6, speed: 4, size: 0.4, grow: 3, shape: 'smoke', life: 0.7, alpha: 0.35, drag: 2 })
        }
      }
      // Wind lines rush past the lens once the kart is quick.
      if (k > 0.78 && (streak -= dt) <= 0) {
        streak = hot ? 0.016 : 0.05
        F.set(Math.sin(p.dir), 0, Math.cos(p.dir)); R.crossVectors(UP, F)
        const a = ctx.rng.range(0, Math.PI * 2), r = ctx.rng.range(3.4, 8.5)
        A.copy(p.position).addScaledVector(F, ctx.rng.range(14, 34)).addScaledVector(R, Math.cos(a) * r).addScaledVector(DOWN, -1.9 - Math.abs(Math.sin(a)) * r * 0.75)
        B.copy(A).addScaledVector(F, -(hot ? 7 : 4.5))
        fx.beam(A, B, { color: hot ? mix('#ffffff', theme.accent, 0.35) : '#ffffff', width: hot ? 0.035 : 0.02, life: 0.16, glow: hot ? 1.5 : 0.8 })
      }
      p.drafting = p.draft > 0.25
      if (p.drafting && ctx.time.now % 0.06 < dt) { R.set(Math.cos(p.dir), 0, -Math.sin(p.dir)); for (const m of [1, -1]) { A.copy(p.position).addScaledVector(R, m * 1.1).setY(p.position.y + 0.8); B.copy(A).addScaledVector(F.set(Math.sin(p.dir), 0, Math.cos(p.dir)), 5); fx.beam(B, A, { color: '#ffffff', width: 0.03, life: 0.12, glow: 1.2 }) } }
    },
  }
}
