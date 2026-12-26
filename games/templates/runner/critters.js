import { clamp, creature, mix, Rng, Sculpt, shade, surface, THREE } from '@ploot/engine'
import { colors } from './looks.js'

// Little island dwellers. They stroll in circles. Land on one to bounce, dash
// through one to knock it away, touch its side and it hurts.

const C = new THREE.Vector3()

/** What makes a kind easy to tell apart. It sits on the body and squashes along with it. Drawn for a body of 1 m. */
const WEAR = {
  // A sprout with two leaves.
  puff(s, c) {
    s.tube([[0, 0.7, 0], [0.02, 0.86, -0.02], [0.05, 0.95, 0]], 0.028, { color: shade(c.grass, -0.2), seg: 6, steps: 3 })
    s.mirror((q) => s.ball([0.15, 0.03, 0.08], { at: [q * 0.14 + 0.04, 0.99, 0], rot: [0, 0, q * 0.45], color: c.grass, seg: 10 }))
  },
  // A banded shell on its back and two feelers.
  nipper(s, c) {
    for (let i = 0; i < 4; i++) s.ball([0.4 - i * 0.075, 0.4 - i * 0.075, 0.13], { at: [0, 0.5 + i * 0.075, -0.16 - i * 0.13], rot: [-0.5, 0, 0], color: i % 2 ? c.cream : c.primary, seg: 18, shade: 0.12 })
    s.mirror((q) => { s.tube([[q * 0.13, 0.66, 0.2], [q * 0.19, 0.85, 0.27], [q * 0.27, 0.93, 0.34]], 0.024, { color: '#24424c', seg: 6, steps: 3 }); s.ball(0.055, { at: [q * 0.28, 0.95, 0.35], color: c.gold, seg: 8 }) })
  },
}

export function createCritters(ctx, theme) {
  const { mobs, fx, audio, coin } = ctx, n = ctx.num, live = [], power = () => clamp(coin.effect('damage') * ctx.run.boost('damage'), 0.5, 3)
  const KINDS = {
    puff: { kind: 'blob', size: 1.05, speed: 1, bounce: 11.5, colors: { main: mix('#9f86f5', theme.primary, 0.18), trim: '#ffe28a', dark: '#33254f', glow: '#fff3d6' } },
    nipper: { kind: 'blob', size: 0.9, speed: 1.7, bounce: 13, colors: { main: shade(theme.accent, 0.12), trim: theme.secondary, dark: '#183a40', glow: '#ffe28a' } },
  }
  // One geometry per kind, shared by every critter of the page.
  for (const [name, k] of Object.entries(KINDS)) { const s = new Sculpt(0.8); WEAR[name]?.(s, colors(theme)); k.wear = s.build() }
  function body(k) { const b = creature({ kind: k.kind, size: k.size, colors: k.colors }), m = new THREE.Mesh(k.wear, surface('plain')); m.scale.setScalar(k.size); m.position.copy(b.bones.top.position).negate(); m.castShadow = true; b.bones.top.add(m); return b }
  const list = { onBop: null }, dice = new Rng(1), gone = []

  /**
   * With others everybody lays the course when he gets there, so nobody can count these as enemies of all. Each player has his own:
   * they stroll by the clock of the match, on every screen in the same place, and only the one who lands on one takes it away.
   */
  function stroller(name, k, piece, angle, walk, way, speed) {
    const b = body(k), m = {
      kind: name, body: b, position: new THREE.Vector3(), radius: b.radius, height: b.height, dead: false, data: {},
      center: (out) => out.copy(m.position).setY(m.position.y + b.height * 0.55),
      stroll(dt) {
        const a = angle + way * (speed / walk) * ctx.time.now, p = m.position
        p.set(piece.x + Math.sin(a) * walk, piece.y + 0.02, piece.z + Math.cos(a) * walk)
        b.object.position.copy(p); b.object.rotation.y = a + way * Math.PI / 2; b.move(Math.cos(a) * way * speed, -Math.sin(a) * way * speed); b.update(dt)
      },
      hurt() { m.dead = true; b.die(); gone.push({ m, left: 0.7 }) },
      remove() { b.object.removeFromParent(); b.dispose() },
    }
    ctx.scene.add(b.object); ctx.smooth(b.object); m.stroll(0)
    return m
  }

  function add(piece, angle, d) {
    const { together } = ctx.room, rng = together ? dice : ctx.rng, name = d > 0.25 && rng.chance(0.4) ? 'nipper' : 'puff', k = KINDS[name], walk = piece.r * 0.52, way = rng.sign()
    const m = together ? stroller(name, k, piece, angle, walk, way, n('critterSpeed') * k.speed * (1 + d * 0.5)) : mobs.add({
      kind: name, body: body(k), at: [piece.x + Math.sin(angle) * walk, piece.y + 0.02, piece.z + Math.cos(angle) * walk],
      health: 1, speed: n('critterSpeed') * k.speed * (1 + d * 0.5), turn: 5, linger: 0.7, color: theme.primary,
      think(m) {
        // Around the island, nipping at the player's heels now and then.
        const a = Math.atan2(m.position.x - piece.x, m.position.z - piece.z) + way * 0.5, p = m.target
        if (name === 'nipper' && p?.grounded && p.ground?.owner === piece && m.distance() < 3.6) { m.seek(p.position, { direct: true, speed: 1.35 }); if (Math.hypot(m.position.x - piece.x, m.position.z - piece.z) > piece.r * 0.8) m.steer((piece.x - m.position.x) * 2, (piece.z - m.position.z) * 2) } else m.seek(C.set(piece.x + Math.sin(a) * walk, piece.y, piece.z + Math.cos(a) * walk), { direct: true })
      },
    })
    m.data.piece = piece; m.data.bounce = k.bounce
    live.push(m)
    return m
  }

  function bop(m, player, dashed) {
    m.hurt(99, { from: player.position, silent: true, knock: dashed ? 9 : 1 })
    m.center(C)
    fx.burst({ at: C, count: 18, color: theme.secondary, color2: theme.primary, speed: 6, size: 0.1, shape: 'soft', life: 0.5, gravity: 9, drag: 2 }); fx.dust(C, 1.6, '#ffffff'); audio.play('splash', { at: C, pitch: 1.5, volume: 0.6 })
    if (!dashed) player.bounce(m.data.bounce)
    list.onBop?.(m, C, power())
  }

  function step(player, dt = 0) {
    for (const m of live) m.stroll?.(dt)
    for (let i = gone.length - 1; i >= 0; i--) { const g = gone[i]; g.m.body.update(dt); if ((g.left -= dt) < 0) { g.m.remove(); gone.splice(i, 1) } }
    if (player.dead) return
    // Damage items make bops reach further and pay more.
    const p = player.position, wide = 1 + (power() - 1) * 0.8
    for (let i = live.length - 1; i >= 0; i--) {
      const m = live[i]
      if (m.dead) { live.splice(i, 1); continue }
      const d = Math.hypot(p.x - m.position.x, p.z - m.position.z), up = p.y - m.position.y, near = m.radius + player.radius
      if (d > near + 1.4 || up > m.height + 0.6 || up < -1.6) continue
      if (player.dashT > 0 && d < near + 0.35 * wide) bop(m, player, true)
      else if (d < near * 1.05 * wide && player.velocity.y < 1 && up > m.height * 0.35 && up < m.height + 0.18) bop(m, player, false)
      else if (d < near * 0.86 && Math.abs(up) < m.height * 0.5) { if (player.hurt(n('critterDamage') * n('dangerDamage'), { from: m.position, knock: 8 })) player.locked = 0.18 }
    }
  }
  /** Removes the ones that live on a piece. */
  function leave(piece) { for (let i = live.length - 1; i >= 0; i--) if (live[i].data.piece === piece) { live[i].remove(); live.splice(i, 1) } }
  function clear() { for (const m of live) if (m.stroll || mobs.list.includes(m)) m.remove(); for (const g of gone) g.m.remove(); live.length = gone.length = 0 }
  /** Keeps them breathing on the title screen. */
  function idle(dt) { for (const m of live) m.body.update(dt) }
  return Object.assign(list, { live, seed: (s) => dice.seed(s), add, step, idle, leave, clear })
}
