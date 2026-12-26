import { clamp, TAU, THREE } from '@ploot/engine'
import { campBoards } from './posters.js'

// What the platforms do. Each function builds one piece and returns it:
//   { kind, x, y, z, r }  middle of the top and how far it reaches
//   step(t, dt)           runs every update while it exists
//   land(player)          runs when the explorer touches down on it
//   predict(seconds)      where it will be. Only there for the test player
// The course adds order and removes pieces that are far behind.

export function createPieces(ctx, stock, theme) {
  const { physics, fx, audio } = ctx, n = ctx.num

  const base = (kind, x, y, z, r, o = {}) => ({ kind, x, y, z, r, turn: 0, copies: [], shapes: [], extra: [], ...o })
  const add = (p, model, x, y, z, turn, scale) => { const c = stock.take(model, x, y, z, turn, scale); p.copies.push(c); return c }
  const solid = (p, o) => { const c = physics.add({ layer: 'world', owner: p, ...o }); p.shapes.push(c); return c }
  const disc = (p, r, h, y = p.y) => solid(p, { kind: 'cylinder', at: [p.x, y - h, p.z], radius: r, height: h })
  /** Moves a shape and lets the physics carry whoever stands on it. */
  const carry = (c, x, y, z, dt) => { c.velocity.set((x - c.pos.x) / dt, 0, (z - c.pos.z) / dt); c.move(x, y, z) }

  // ---- Safe ground ------------------------------------------------------------
  const ISLES = { isle3a: 3, isle3b: 3.4, isle5a: 4.6, isle5b: 5.4, isle7: 7 }
  /** Grass island. deco adds trees and bushes on the sides: 0 none, 1 some. */
  function isle(rng, x, y, z, r, heading, deco = 1) {
    const model = r < 3.2 ? 'isle3a' : r < 4 ? 'isle3b' : r < 5 ? 'isle5a' : r < 6.2 ? 'isle5b' : 'isle7', k = r / ISLES[model], p = base('isle', x, y, z, r)
    add(p, model, x, y, z, rng.range(0, TAU), k)
    disc(p, r * 0.98, 0.85); disc(p, r * 0.74, r * 0.8, y - 0.8)
    const spots = r < 3.2 ? 1 : r < 5 ? 2 : 4
    for (let i = 0; i < spots * deco; i++) {
      // Left or right of the running line, never on it.
      const a = heading + (i % 2 ? 1 : -1) * rng.range(1.05, 1.95) + (i > 1 ? Math.PI * 0.12 : 0), d = r * rng.range(0.78, 0.9), px = x + Math.sin(a) * d, pz = z + Math.cos(a) * d
      const what = rng.pick(r < 3.2 ? ['bush', 'stone'] : ['tree', 'blossom', 'tree', 'bush', 'stone']), size = rng.range(0.7, 1)
      add(p, what, px, y - 0.02, pz, rng.range(0, TAU), size)
      if (what === 'tree' || what === 'blossom') solid(p, { kind: 'cylinder', at: [px, y, pz], radius: 0.24, height: 2, layer: 'prop' })
    }
    return p
  }
  function pad(x, y, z, r) { const p = base('pad', x, y, z, r); add(p, 'pad', x, y, z, x * 3 + z, r); disc(p, r, 0.4); return p }

  // ---- Moving -----------------------------------------------------------------
  /** Slides between two points and back. to is the offset of the far end. */
  function raft(x, y, z, r, to, seconds, phase = 0) {
    const p = base('raft', x, y, z, r), hx = to[0] / 2, hy = to[1] / 2, hz = to[2] / 2, mx = x + hx, my = y + hy, mz = z + hz
    const body = add(p, 'raft', x, y, z, Math.atan2(to[0], to[2]), r), rotor = add(p, 'rotor', x, y - 0.75 * r, z, 0, r), c = disc(p, r, 0.4)
    const at = (t) => -Math.cos(((t / seconds) + phase) * TAU)
    p.step = (t, dt) => {
      const k = at(t); p.x = mx + hx * k; p.y = my + hy * k; p.z = mz + hz * k
      body.set(p.x, p.y, p.z); rotor.set(p.x, p.y - 0.72 * r, p.z, rotor.turn + dt * 9); carry(c, p.x, p.y - 0.4, p.z, dt)
    }
    if (ctx.bot.active || ctx.room.together) p.predict = (s, out) => { const k = at(ctx.time.now + s); return out.set(mx + hx * k, my + hy * k, mz + hz * k) }
    p.step(ctx.time.now, 1 / 60)
    return p
  }

  /** Holds for a moment after the first step, then drops. It comes back later. */
  function crumble(x, y, z, turn, hold) {
    const p = base('crumble', x, y, z, 1), body = add(p, 'crumble', x, y, z, turn, 1.08), c = solid(p, { at: [x, y - 0.35, z], size: [2.1, 0.35, 2.1], turn }), at = new THREE.Vector3()
    let left = -1, gone = 0, v = 0, dy = 0
    p.turn = turn
    p.land = () => { if (left < 0 && gone <= 0) { left = hold; audio.play('impact', { at: at.set(p.x, p.y, p.z), volume: 0.7, pitch: 0.8 }); fx.dust(at, 0.8, theme.fog) } }
    p.step = (t, dt) => {
      if (left >= 0) {
        left -= dt; const k = 1 - left / hold
        body.set(x + Math.sin(t * 61) * 0.03 * k, y + Math.sin(t * 47) * 0.02 * k, z, turn, Math.sin(t * 53) * 0.025 * k, Math.cos(t * 59) * 0.025 * k)
        if (left < 0) { gone = 3.2; v = 0; dy = 0; c.enabled = false; fx.debris(at.set(x, y, z), { color: '#efb765', count: 7, size: 0.16, speed: 2.5 }); audio.play('land', { at, pitch: 0.7 }) }
      } else if (gone > 0) {
        gone -= dt; v += 20 * dt; dy -= v * dt
        if (dy > -16) body.set(x, y + dy, z, turn, dy * 0.05, dy * 0.03); else body.show(false)
        if (gone <= 0) { body.show(true); body.set(x, y, z, turn, 0, 0); body.px = x; body.py = y; body.pz = z; body.ptilt = body.proll = 0; body.grow(); c.enabled = true }
      }
    }
    Object.defineProperty(p, 'open', { get: () => gone > 0 })
    return p
  }

  /** Throws the explorer up. power is the launch speed. */
  function bloom(x, y, z, turn, power) {
    const p = base('bloom', x, y, z, 1.35, { power }), body = add(p, 'bloom', x, y, z, turn, 1), at = new THREE.Vector3(x, y, z)
    disc(p, 1.32, 0.5)
    let squash = 0, v = 0
    p.land = (player) => { player.bounce(power); ctx.moment('flower-bounce'); squash = 0.42; v = 0; audio.play('boost', { at, volume: 0.8, pitch: 1.35 }); fx.ring(at, { color: theme.secondary, radius: 2.6, life: 0.4 }) }
    p.step = (t, dt) => {
      if (Math.abs(squash) + Math.abs(v) < 0.002) return
      v += (-squash * 260 - v * 11) * dt; squash += v * dt
      body.sy = 1 - squash; body.sx = body.sz = 1 + squash * 0.45; body.touch()
    }
    return p
  }

  /** Turning wheel. The hub is the safe spot, the arms carry you round. */
  function wheel(x, y, z, speed) {
    const p = base('wheel', x, y, z, 1.4), body = add(p, 'wheel', x, y, z, 0, 1), hub = disc(p, 1.42, 0.5), arms = [0, Math.PI / 2].map((turn) => solid(p, { at: [x, y - 0.45, z], size: [1.5, 0.42, 9.2], turn }))
    let turn = 0
    p.reachOut = 4.6
    p.step = (t, dt) => {
      // With others the clock of the match says where it is, because not every screen laid it at the same moment.
      turn = ctx.room.together ? speed * t : turn + speed * dt; body.set(x, y, z, turn)
      const q = ctx.player, dx = q ? q.position.x - x : 0, dz = q ? q.position.z - z : 0
      // Carry the rider around the hub, not just along a line.
      for (const [i, a] of arms.entries()) { a.move(x, y - 0.45, z, turn + i * Math.PI / 2); a.velocity.set(dz * speed, 0, -dx * speed) }
      hub.velocity.set(dz * speed, 0, -dx * speed)
    }
    return p
  }

  // ---- Bridges and saws -------------------------------------------------------
  /** Flat bridge from a point along a heading, with saws that cross it. */
  function bridge(x, y, z, heading, length, saws) {
    const sn = Math.sin(heading), cs = Math.cos(heading), k = Math.max(2, Math.round(length / 2)), len = k * 2, p = base('bridge', x + sn * len / 2, y, z + cs * len / 2, 1.5, { turn: heading, length: len, saws: [] })
    for (let i = 0; i < k; i++) add(p, 'plank', x + sn * (i * 2 + 1), y, z + cs * (i * 2 + 1), heading, 1)
    solid(p, { at: [p.x, y - 0.25, p.z], size: [3.2, 0.25, len], turn: heading })
    for (let i = 0; i < saws; i++) {
      const d = len * ((i + 1) / (saws + 1)), cx = x + sn * d, cz = z + cs * d
      add(p, 'slot', cx, y, cz, heading, 1)
      p.saws.push(saw(p, cx, y + 0.42, cz, heading, 1.75, n('sawPeriod'), i * 0.31))
    }
    p.step = (t, dt) => { for (const s of p.saws) s.step(t, dt) }
    return p
  }
  /** Saw that slides from side to side across a heading. */
  function saw(p, x, y, z, heading, swing, seconds, phase) {
    const body = add(p, 'saw', x, y, z, heading, 1), sx = Math.cos(heading), sz = -Math.sin(heading), s = { x, y, z, r: 0.92 }
    const at = (t) => Math.sin((t / seconds + phase) * TAU) * swing
    s.step = (t, dt) => { const k = at(t); s.x = x + sx * k; s.z = z + sz * k; body.set(s.x, y, s.z, heading, 0, body.roll - Math.cos((t / seconds + phase) * TAU) * dt * 16) }
    /** How far it is from the middle of the bridge in some seconds. */
    s.offset = (later) => at(ctx.time.now + later)
    s.step(ctx.time.now, 1 / 60)
    return s
  }

  // ---- Climbing ---------------------------------------------------------------
  function kickWall(owner, x, y, z, heading) { add(owner, 'kick', x, y, z, heading, 1); solid(owner, { at: [x, y, z], size: [1.1, 6.7, 4.5], turn: heading }) }
  function ledge(x, y, z, heading) { const p = base('ledge', x, y, z, 0.7, { turn: heading }); add(p, 'ledge', x, y, z, heading, 1); solid(p, { at: [x, y - 0.3, z], size: [1.9, 0.3, 1.2], turn: heading }); return p }
  function cliff(x, y, z, heading) { const p = base('cliff', x, y, z, 1.75, { turn: heading }); add(p, 'cliff', x, y, z, heading, 1); solid(p, { at: [x, y - 5.4, z], size: [4.95, 5.4, 3.55], turn: heading }); return p }

  // ---- Updrafts ---------------------------------------------------------------
  const wind = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.BackSide, uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color('#ffffff') } },
    vertexShader: 'varying vec2 vUv; varying float vD; varying float vEdge; void main(){ vUv = uv; vec4 p = viewMatrix * modelMatrix * vec4(position, 1.); vD = -p.z; vEdge = abs(dot(normalize(normalMatrix * vec3(normal.x, 0., normal.z)).xz, normalize(p.xz))); gl_Position = projectionMatrix * p; }',
    fragmentShader: 'varying vec2 vUv; varying float vD; varying float vEdge; uniform float uTime; uniform vec3 uColor; void main(){ float a = 0.; for (int i = 0; i < 3; i++) { float k = float(i); vec2 q = vec2(vUv.x * (3. + k) + vUv.y * (1.3 + k * .5), vUv.y * (1.4 + k * .4) - uTime * (.55 + k * .17)); vec2 c = fract(q) - .5; float id = fract(sin(dot(floor(q), vec2(12.9, 78.2)) + k) * 43758.5); a += smoothstep(.2, .0, abs(c.x)) * smoothstep(.5, .05, abs(c.y)) * step(.4, id) * .8; } a += .12; a *= smoothstep(0., .16, vUv.y) * smoothstep(1., .72, vUv.y) * smoothstep(2., 6., vD) * smoothstep(.1, .65, vEdge); gl_FragColor = vec4(uColor, min(a, 1.) * .5); }',
  })
  const tubes = [new THREE.CylinderGeometry(1, 0.86, 1, 28, 1, true), new THREE.CylinderGeometry(0.55, 0.5, 1, 20, 1, true)]
  /** Column of rising air. height is where it stops, measured from y. */
  function draft(x, y, z, r, height) {
    const p = base('draft', x, y, z, r, { height }), low = y - 6
    add(p, 'fan', x, low, z, 0, 1); const petals = add(p, 'petals', x, low + 0.15, z, 0, 1.35)
    disc(p, 1.6, 0.6, low)
    for (const g of tubes) { const m = new THREE.Mesh(g, wind); m.scale.set(r, height + 6.5, r); m.position.set(x, low + (height + 6.5) / 2, z); m.renderOrder = 3; ctx.scene.add(m); p.extra.push(m) }
    p.step = (t, dt) => {
      petals.set(x, low + 0.15, z, petals.turn + dt * 11); wind.uniforms.uTime.value = t
      const q = ctx.player
      if (!q || q.dead) return
      const d = Math.hypot(q.position.x - x, q.position.z - z), up = q.position.y - y
      if (d > r || up < -6.2 || up > height + 0.8) return
      // Slows down near the top, so the explorer hovers there until it steers away.
      q.lift = Math.max(0.05, n('updraftSpeed') * clamp((height - up) / 2.2, -0.2, 1))
      p.used = true
    }
    return p
  }

  // ---- Camps ------------------------------------------------------------------
  const board = campBoards(ctx)
  /** Raises the flag of a camp when it is reached. */
  function camp(owner, x, y, z, turn) {
    add(owner, 'pole', x, y, z, turn, 1); board(x - Math.cos(turn) * 1.6, y, z + Math.sin(turn) * 1.6, turn + Math.PI)
    const flag = add(owner, 'flag', x, y + 0.9, z, turn, 1), at = new THREE.Vector3(x, y, z)
    let up = 0
    solid(owner, { kind: 'cylinder', at: [x, y, z], radius: 0.3, height: 3, layer: 'prop' })
    owner.camp = { x, y, z, done: false, raise() { this.done = true; fx.burst({ at: at.clone().setY(y + 2), count: 40, color: theme.primary, color2: theme.secondary, speed: 7, size: 0.09, shape: 'dot', life: 1.4, gravity: 7, drag: 2, dir: new THREE.Vector3(0, 1, 0), spread: 0.8 }) } }
    const was = owner.step
    owner.step = (t, dt) => { was?.(t, dt); if (owner.camp.done && up < 1) up = Math.min(1, up + dt * 1.6); flag.set(x, y + 0.9 + up * 3.1, z, turn + Math.sin(t * 1.3) * 0.12, 0, Math.sin(t * 2.1) * 0.03) }
  }

  // ---- The goal of a race -------------------------------------------------------
  /** A gate that stands on the island where a race ends, a little behind its middle. */
  function gate(p, turn) {
    const x = p.x + Math.sin(turn) * p.r * 0.2, z = p.z + Math.cos(turn) * p.r * 0.2, sx = Math.cos(turn), sz = -Math.sin(turn)
    add(p, 'gate', x, p.y, z, turn, 1)
    for (const q of [1, -1]) solid(p, { kind: 'cylinder', at: [x + sx * 2.6 * q, p.y, z + sz * 2.6 * q], radius: 0.26, height: 4, layer: 'prop' })
    p.gate = { x, z, turn }
  }

  function remove(p) { for (const c of p.copies) c.free(); for (const c of p.shapes) c.remove(); for (const m of p.extra) m.removeFromParent(); p.copies.length = p.shapes.length = p.extra.length = 0 }
  return { isle, pad, raft, crumble, bloom, wheel, bridge, kickWall, ledge, cliff, draft, camp, gate, remove }
}
