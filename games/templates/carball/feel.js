import { clamp, damp, effects, sparks, THREE } from '@ploot/engine'
import { burst, dressFrame } from './dress.js'
import { createStreaks } from './streaks.js'

// What hits, jumps and goals feel like: sound, sparks, spray, light and the crowd. Nothing in here decides anything.

const V3 = () => new THREE.Vector3(), A = V3(), B = V3(), N = V3(), UP = V3().set(0, 1, 0), WHITE = new THREE.Color('#ffffff'), MIST = new THREE.Color()

export function createFeel(ctx, g) {
  const { audio, run, fx } = ctx, { player, cars, look, crowd, arena, ball } = g
  const motor = run.own(audio.loop('motor', 0)), jet = run.own(audio.loop('jet', 0)), spray = run.own(audio.loop('spray', 0)), scrape = run.own(audio.loop('scrape', 0)), hall = run.own(audio.loop('crowd', 0.5)), other = run.own(audio.loop('jet', 0))
  const eye = ctx.camera.position, near = (p, far = 60) => clamp(1 - eye.distanceTo(p) / far), quiet = new Map()
  /** Not more than one of a kind within so many seconds. */
  const again = (key, s) => { const now = ctx.time.real; if ((quiet.get(key) ?? 0) > now) return false; quiet.set(key, now + s); return true }
  let rub = 0, tense = 0, rev = 0.9, last = null

  for (const c of cars) {
    const me = c === player, at = () => (me ? undefined : c.position)
    c.onJump = (n, flip) => { audio.play(flip ? 'swing' : 'hop', { at: at(), volume: me ? 0.7 : 0.3, pitch: flip ? 0.7 : 1 }); if (flip) audio.play('hop', { at: at(), volume: me ? 0.45 : 0.2, pitch: 1.3 }); if (me) c.camera.jolt = -0.35 }
    c.onLanded = (into, air) => { if (air < 0.18 || !again(`land${c.seat.n}`, 0.2)) return; const k = clamp(into / 16, 0.15, 1); audio.play('chassis', { at: at(), volume: k * (me ? 0.9 : 0.4) }); if (me) { c.camera.jolt = k; fx.shake(k * 0.16) } if (near(c.position) > 0) splash(c.position, c.normal, 4 + k * 10, 1 + k * 2) }
    c.onWall = (hard, n) => { if (!again(`wall${c.seat.n}`, 0.18)) return; const k = clamp(hard / 24, 0.1, 1); if (near(c.position) > 0) { audio.play('crunch', { at: at(), volume: k * (me ? 0.8 : 0.35), pitch: 1.1 }); sparks(ctx, A.copy(c.position).addScaledVector(n, -0.8), n, 6 + k * 24, 0.7 + k * 0.5) } if (me) fx.shake(k * 0.3) }
  }
  // At full speed the air behind a car glows in the colour of its side, and behind a hard shot too.
  const paint = (home) => () => look.uniforms[home ? 'uAway' : 'uHome'].value, streaks = ctx.renderer.quality === 0 ? null : run.own(createStreaks(ctx, [
    ...cars.flatMap((c) => c.gear.ends.map((e) => ({ color: paint(c.home), wide: 0.05, grows: 0.2, life: 0.42, bright: 0.85, on: () => c.velocity.lengthSq() > (c.fast * 0.9) ** 2 && !(c.wrecked > 0), at: (v) => { e.updateWorldMatrix(true, false); v.setFromMatrixPosition(e.matrixWorld) } }))),
    { color: () => (last ? paint(last.home)() : WHITE), wide: ball.radius * 0.34, grows: ball.radius * 0.5, life: 0.5, bright: 0.5, on: () => ball.score.phase === 'play' && ball.speed > 30, at: (v) => v.copy(ball.mesh.position) },
  ]))

  /** Water thrown up from a wet floor. */
  function splash(at, n, count, speed) {
    if (ctx.renderer.quality === 0 || n.y < 0.7) return
    const S = effects(ctx).sprites
    for (let i = 0; i < count; i++) { const s = S.next('smoke'), a = Math.random() * 6.283; s.x = at.x + Math.cos(a) * 0.9; s.z = at.z + Math.sin(a) * 1.3; s.y = 0.15; s.vx = Math.cos(a) * speed * 1.6; s.vz = Math.sin(a) * speed * 1.6; s.vy = 0.8 + Math.random() * speed; s.size = 0.3; s.grow = 4; s.life = 0.4 + Math.random() * 0.25; s.alpha = 0.16; s.lift = -1.5; s.drag = 2.6; s.floor = 0; s.color('#c9ced4', 0.1); S.put() }
  }
  /** One puff. o: what is different from standing smoke. */
  const puff = (x, y, z, o, color, bright) => { const e = effects(ctx).sprites.next('smoke'); Object.assign(e, { x, y, z, vx: 0, vy: 0, vz: 0, size: 0.4, grow: 4, life: 1, alpha: 0.15, drag: 2, floor: 0, fadeIn: 0.03, age: 0 }, o); e.color(color, bright); effects(ctx).sprites.put() }
  /** The ball is gone: a flash, white heat, mist in the colour of whoever has scored, and sparks out of the goal. */
  function bang(at, goal, color) {
    const few = ctx.renderer.quality < 2 ? 0.5 : 1, out = -goal.s, mist = MIST.copy(color).lerp(WHITE, 0.45), { x, y, z } = at
    effects(ctx).flash(at, color, 2600, 0.55)
    for (let i = 0; i < 10 * few; i++) { const v = () => (Math.random() - 0.5) * 11; puff(x, y, z, { vx: v(), vy: v() + 1.5, vz: v() + out * 4, size: 0.8, grow: 3.6, life: 0.55 + Math.random() * 0.3, alpha: 0.5, heat: 1, cool: 0.16, drag: 3.2, rush: 3 }, '#3a3632', 0.1) }
    for (let i = 0; i < 26 * few; i++) { const v = () => (Math.random() - 0.5) * 20; puff(x, y, z, { vx: v() * 1.3, vy: v() * 0.7 + 3, vz: v() * 0.6 + out * (4 + Math.random() * 15), size: 0.7 + Math.random() * 0.8, grow: 4.2, life: 0.9 + Math.random() * 1.1, alpha: 0.13, drag: 2.6, rush: 2, lift: 0.6 }, mist, 0.12) }
    for (let i = 0; i < 22 * few; i++) { const t = (i / 22 / few) * 6.283, v = 15 + Math.random() * 9; puff(x + Math.cos(t), 0.35, z + Math.sin(t), { vx: Math.cos(t) * v, vz: Math.sin(t) * v, vy: 0.4, size: 0.5, grow: 4.4, life: 0.7 + Math.random() * 0.4, alpha: 0.12, drag: 2.8 }, '#cfd4da', 0.1) }
    sparks(ctx, A.copy(at), N.set(0, 0.45, out), 70, 2.4); sparks(ctx, A, N.set(0.7, 0.5, out * 0.6), 34, 1.8); sparks(ctx, A, N.set(-0.7, 0.5, out * 0.6), 34, 1.8)
  }
  /** Steam that shoots up beside the goal for half a second, lit by the lamps and a little by the colour of the side. */
  function jets(goal, color) {
    const mist = new THREE.Color().copy(color).lerp(WHITE, 0.6), n = ctx.renderer.quality < 2 ? 2 : 4
    for (let k = 0; k < 9; k++) ctx.time.after(k * 0.06, () => { for (const e of [-1, 1]) for (let i = 0; i < n; i++) puff(e * (arena.GW + 1.1) + (Math.random() - 0.5) * 0.3, 0.3, goal.z - goal.s * 1.1, { vx: (Math.random() - 0.5) * 2.2, vz: (Math.random() - 0.5) * 2.2 - goal.s, vy: (17 + Math.random() * 11) * (1 - k * 0.05), size: 0.28, grow: 7 + Math.random() * 3, life: 0.8 + Math.random() * 0.7, alpha: 0.15, drag: 2.1, rush: 2, fadeIn: 0.02 }, mist, 0.11) })
  }

  const feel = {
    /** Everybody's hits, once each, also those that are only a guess: they are right nearly always, and a sound cannot wait. */
    hit({ by, at, normal, force }) {
      const c = cars.find((q) => q.seat === by), me = c === player
      last = c ?? last
      if (!again(`hit${by?.n}`, 0.12) || force < 1) return
      const k = clamp(force / 34, 0.12, 1)
      audio.play('ball-hit', { at: me ? undefined : at, volume: 0.35 + k * 0.65, pitch: 1.12 - k * 0.24 })
      if (near(at) > 0 && force > 9) { sparks(ctx, at, normal, 4 + k * 22, 0.6 + k * 0.7) }
      if (me) { fx.shake(0.05 + k * 0.32); c.camera.jolt = k * 0.8 }
      if (force > 22) { crowd.cheer(0.25 + k * 0.2); if (again('gasp', 3)) audio.play('gasp', { volume: 0.5 * k }) }
    },
    wall(at, n, force) { if (force < 4 || !again('ballwall', 0.1)) return; const k = clamp(force / 40, 0.12, 1); audio.play('ball-wall', { at, volume: 0.3 + k * 0.7, pitch: 1.1 - k * 0.25 }); if (n.y > 0.9 && force > 9) splash(at, n, 6 + k * 12, 1 + k * 3) },
    crash(a, b, hard) { A.lerpVectors(a.position, b.position, 0.5); const me = a === player || b === player, k = clamp(hard / 34, 0.12, 1); if (!me && near(A) <= 0) return; audio.play('crunch', { at: me ? undefined : A, volume: k * (me ? 0.9 : 0.5) }); if (hard > 8) sparks(ctx, A, UP, 6 + k * 26, 0.7 + k * 0.5); if (me) fx.shake(k * 0.4) },
    wreck(c) { burst(ctx, c.position, look.uniforms[c.home ? 'uAway' : 'uHome'].value); audio.play('crunch', { at: c === player ? undefined : c.position, volume: 1, pitch: 0.7 }); audio.play('explosion', { at: c === player ? undefined : c.position, volume: 0.6 }); if (c === player) fx.shake(0.8); crowd.cheer(0.5) },
    kickoff() { look.flash = 0; tense = 0 },
    /** The ball is over the line. */
    net(side, at, v) {
      const goal = look.goals[side], s = goal.s
      look.nets[side].value.set(clamp(at.x, -arena.GW + 1, arena.GW - 1), clamp(at.y, 1, arena.GH - 1), goal.z + s * arena.GD, clamp(v.length() / 16, 0.8, 2.6))
      audio.play('net', { volume: 0.8, pitch: 0.7 }); sparks(ctx, A.copy(at), N.set(0, 0.3, -s), 60, 2.2)
    },
    goal({ side, at, speed }) {
      const ours = side === player.home, goal = look.goals[1 - side]
      look.blink(side, 1); crowd.cheer(1, side ? 1 : -1)
      audio.play('horn', { volume: ours ? 1 : 0.7, pitch: ours ? 1 : 0.84 }); audio.play('roar', { volume: ours ? 1 : 0.6 }); audio.play('ball-wall', { volume: 1, pitch: 0.6 })
      const color = look.uniforms[side ? 'uAway' : 'uHome'].value
      bang(B.set(clamp(at.x, -arena.GW + 2, arena.GW - 2), clamp(at.y, 1.5, arena.GH - 1.5), goal.z + goal.s * 2.5), goal, color); jets(goal, color); fx.shake(clamp(0.15 + near(at, 90) * 0.7 + speed / 200))
      for (let i = 0; i < 4; i++) ctx.time.after(0.12 + i * 0.16, () => sparks(ctx, A.set((i % 2 ? 1 : -1) * (arena.GW + 0.5), arena.GH + 0.8, goal.z - goal.s), N.set((i % 2 ? -1 : 1) * 0.35, 0.8, -goal.s * 0.7), 34, 2))
      for (const l of [goal.lamp]) if (l) l.intensity = 1100
    },
    save() { crowd.cheer(0.6, player.home ? 1 : -1); audio.play('roar', { volume: 0.4, pitch: 1.1 }) },
    whistle() { audio.play('whistle', { volume: 0.8 }); crowd.cheer(0.5) },
    won() { crowd.cheer(1, player.home ? 1 : -1); audio.play('roar', { volume: 1 }); look.blink(player.home, 1) },
    lost() { audio.play('groan', { volume: 0.9 }) },
    update(dt) {
      for (const c of cars) dressFrame(ctx, c, c === player ? 1 : near(c.position, 45), dt)
      streaks?.frame()
      const v = player.velocity.length(), live = !(player.wrecked > 0), gas = Math.max(0, player.in.gas)
      rev = damp(rev, live ? 0.9 + (player.grounded ? clamp(Math.abs(player.speed) / player.fast) * 1.7 : 1.1) + gas * (player.frozen ? 0.55 : 0.22) + (player.burning ? 0.25 : 0) : 0.6, 8, dt)
      motor.pitch(rev); motor.volume(live ? 0.34 + gas * 0.24 : 0); jet.volume(player.burning && live ? 0.85 : 0); jet.pitch(0.9 + clamp(v / player.fast) * 0.3)
      const wet = player.grounded && player.normal.y > 0.7 ? clamp(v / 50) : 0; spray.volume(wet * 0.5 + (player.in.slide && wet ? 0.35 : 0)); spray.pitch(0.8 + wet * 0.5)
      rub = Math.max(0, rub - dt * 5); scrape.volume(rub)
      // The loudest of the others.
      let loud = 0; for (const c of cars) if (c !== player && c.burning) loud = Math.max(loud, near(c.position, 55)); other.volume(loud * 0.5)
      // Lying against a wall it scrapes along it.
      for (const c of cars) if (!c.grounded && c.velocity.lengthSq() > 90 && near(c.position) > 0.2) { const d = arena.walls(c.position, N); if (d < 0.75) { if (c === player) rub = 0.7; if (Math.random() < dt * 30) sparks(ctx, B.copy(c.position).addScaledVector(N, -d), A.copy(c.velocity).multiplyScalar(-1 / c.velocity.length()).add(N).normalize(), 3, 0.7) } }
      // The hall gets louder when the ball comes near a goal.
      const s = ball.score, play = s.phase === 'play', p = ball.position, close = play ? clamp(1 - (arena.HL - Math.abs(p.z)) / 55) * clamp(1.2 - Math.abs(p.x) / 50) : 0
      tense = damp(tense, close, close > tense ? 3 : 0.8, dt); hall.volume(0.45 + tense * 0.75 + (s.phase === 'goal' ? 0.5 : 0)); hall.pitch(0.94 + tense * 0.12)
      if (tense > 0.72 && again('up', 2.5)) crowd.cheer(0.35, p.z > 0 ? -1 : 1)
      for (const goal of look.goals) if (goal.lamp) goal.lamp.intensity = damp(goal.lamp.intensity, 170, 1.6, dt)
      // Whose ball it is shows in its joints.
      look.uniforms.uBallGlow.value.w = damp(look.uniforms.uBallGlow.value.w, play && ball.speed > 20 ? clamp((ball.speed - 20) / 40) : 0, 5, dt)
      if (last) { const c = look.uniforms[last.home ? 'uAway' : 'uHome'].value, u = look.uniforms.uBallGlow.value; u.x = damp(u.x, c.r, 9, dt); u.y = damp(u.y, c.g, 9, dt); u.z = damp(u.z, c.b, 9, dt) }
    },
  }
  return feel
}
