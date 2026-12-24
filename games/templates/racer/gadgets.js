import { angleDelta, clamp, sculpt, shade, THREE, toColor } from '@ploot/engine'

// Item boxes and the three gadgets. Tow hook: reel in the racer ahead and swing
// past. Buoy: leave a bobbing float that spins whoever hits it. Squall: a ring of
// wind that shoves everyone near you and clears buoys off the road.

export const GADGETS = {
  hook: { name: 'Tow hook', hint: 'Pulls you to the racer ahead' },
  buoy: { name: 'Buoy', hint: 'Drops behind you' },
  squall: { name: 'Squall', hint: 'Blows racers away from you' },
}
const KINDS = Object.keys(GADGETS), SIDES = [-4.6, -2.3, 0, 2.3, 4.6], M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), S = new THREE.Vector3(), A = new THREE.Vector3(), B = new THREE.Vector3()

const shared = (g) => { g.traverse((o) => { o.userData.sharedGeometry = true }); return g }
let art
function models(theme) {
  if (art) return art
  const glow = toColor(theme.accent), main = toColor(theme.primary), trim = toColor(theme.secondary), dark = toColor('#2d2b38')
  const star = (s, r) => { for (let i = 0; i < 4; i++) s.group({ rot: [0, 0, (i / 4) * Math.PI * 2] }, () => s.loft([{ at: [0, 0, 0], w: r * 0.24, d: r * 0.2, n: 1.4 }, { at: [0, r, 0], w: r * 0.02, d: r * 0.02, n: 1.4 }], { color: '#fff6d8', glow: 1.7, seg: 6 })) }
  const box = sculpt()
  star(box, 0.42); box.torus(0.5, 0.05, { color: trim, seg: 16 }).torus(0.5, 0.05, { rot: [Math.PI / 2, 0, 0], color: main, seg: 16 }).torus(0.5, 0.05, { rot: [0, 0, Math.PI / 2], color: glow, glow: 1.4, seg: 16 })
  const hook = sculpt(); hook.torus(0.2, 0.05, { at: [0, 0.02, 0.1], rot: [0, 0, Math.PI / 2], arc: 0.68, color: trim, metal: 0.5, rough: 0.3 }).cylinder(0.05, 0.05, 0.3, { at: [0, 0.02, -0.2], rot: [Math.PI / 2, 0, 0], color: glow, glow: 1.4 }).ball(0.09, { at: [0, 0.02, -0.38], color: main })
  const buoy = sculpt(); buoy.lathe([[0, -0.32], [0.34, -0.26], [0.5, -0.05], [0.44, 0.14], [0, 0.2]], { color: main, seg: 20 }).lathe([[0.505, -0.1], [0.49, 0.03]], { color: trim, seg: 20 }).lathe([[0.3, 0.16], [0.22, 0.5], [0.13, 0.74], [0, 0.75]], { color: trim, seg: 16 }).lathe([[0.252, 0.4], [0.19, 0.58]], { color: main, seg: 16 }).ball(0.13, { at: [0, 0.84, 0], color: '#ff5a3c', glow: 3 })
  const squall = sculpt(); for (let i = 0; i < 4; i++) squall.torus(0.12 + i * 0.075, 0.04, { at: [Math.sin(i * 1.4) * 0.04, -0.24 + i * 0.16, Math.cos(i * 1.4) * 0.04], rot: [0.16, 0, 0.1 * (i - 1.5)], color: i % 2 ? glow : '#ffffff', glow: i % 2 ? 1.5 : 0.4, seg: 18 })
  return (art = { box, hook: shared(hook.mesh()), buoy: shared(buoy.mesh()), squall: shared(squall.mesh()), dark: shade(dark, 0) })
}

/** The boxes stay for good, so this runs once in setup. */
export function createBoxes(ctx, track) {
  const m = models(ctx.theme).box, src = m.mesh().children[0], list = []
  for (const s of track.rows) for (const side of SIDES) { const p = track.point(s, side); list.push({ s, side, x: p.x, y: p.y + 0.85, z: p.z, off: 0, grow: 1 }) }
  const mesh = new THREE.InstancedMesh(src.geometry, src.material, list.length)
  mesh.frustumCulled = false; ctx.scene.add(mesh)
  return {
    list,
    reset() { for (const b of list) { b.off = 0; b.grow = 1 } },
    update(t, dt) {
      list.forEach((b, i) => {
        if (b.off > 0) { b.off -= dt; if (b.off <= 0) b.grow = 0 } else b.grow = Math.min(1, b.grow + dt * 3)
        const k = b.off > 0 ? 0 : b.grow
        mesh.setMatrixAt(i, M.compose(P.set(b.x, b.y + Math.sin(t * 2.2 + i) * 0.08, b.z), Q.setFromAxisAngle(Y, t * 1.5 + i * 0.7), S.setScalar(k * 1.12)))
      })
      mesh.instanceMatrix.needsUpdate = true
    },
  }
}

/** One per run. order() returns the karts from first to last. */
export function createGadgets(ctx, track, karts, player, boxes, order, tell) {
  const { fx, audio, scene, theme, room } = ctx, art = models(theme), buoys = [], ropes = [], waves = [], force = ctx.num('gadgetPower'), refill = ctx.num('boxRefill')
  /** On one side. In a race of everybody for himself each has his own. */
  const mates = (a, b) => a !== b && a.seat.side === b.seat.side && !room.format?.friendlyFire
  boxes.reset()
  for (const k of karts) {
    k.gadget = null; k.reel = 0; k.dropped = 0; k.carry = {}
    for (const kind of KINDS) { const g = art[kind].clone(); g.visible = false; g.position.set(0, kind === 'buoy' ? 1.0 : 1.05, -1.25); if (kind === 'buoy') g.scale.setScalar(0.42); k.model.lean.add(g); k.carry[kind] = g }
  }
  const strength = (k) => (k === player ? force * ctx.coin.effect('damage') * ctx.run.boost('damage') : force * 0.85)
  /** Racers in front get buoys, racers at the back get hooks. */
  const roll = (k) => { const back = order().indexOf(k) / Math.max(1, karts.length - 1); return ctx.rng.weighted({ hook: back === 0 ? 0 : 1 + back * 3, buoy: 2.6 - back * 1.8, squall: 1.5 }) }
  const drop = (i) => { const [b] = buoys.splice(i, 1); fx.debris(b.mesh.position, { count: 7, color: theme.primary, size: 0.16, speed: 5 }); b.mesh.removeFromParent() }
  ctx.run.own({ dispose: () => { for (const b of buoys) b.mesh.removeFromParent(); buoys.length = 0 } })

  // What a gadget needs to know is chosen where it is used. The rest happens on every screen, and each looks after its own karts.
  const aims = {
    hook(k) { const list = order(), me = list.indexOf(k), target = list.slice(0, me).reverse().find((o) => !o.finished && !mates(k, o) && track.delta(k.on.s, o.on.s) > 1 && track.delta(k.on.s, o.on.s) < 85); return target ? [target.seat.n] : [] },
    buoy: (k) => [k.position.x - Math.sin(k.dir) * 2.6, k.position.y + 0.42, k.position.z - Math.cos(k.dir) * 2.6, track.wrap(k.on.s - 2.6), k.on.cut ? 99 : k.on.side],
    squall: () => [],
  }
  const actions = {
    hook(k, [n]) {
      const target = karts.find((o) => o.seat.n === n)
      if (target) { ropes.push({ from: k, to: target, left: 1.05 }); k.boost(1.15 * strength(k), 1.1); if (room.mine(target)) target.pace *= clamp(1 - 0.16 * strength(k), 0.6, 1); tell('hook', k, target) } else k.boost(1.2 * strength(k), 1.05)
      audio.play('swing', { at: k === player ? undefined : k.position, pitch: 1.2 })
    },
    buoy(k, [x, y, z, s, side]) {
      const mesh = art.buoy.clone()
      mesh.position.set(x, y, z); scene.add(mesh); ctx.smooth(mesh)
      buoys.push({ mesh, owner: k, id: k.seat.n * 1000 + k.dropped++, age: 0, s, side, size: 1.35 + strength(k) * 0.25, y: mesh.position.y, force: strength(k) })
      if (buoys.length > 14) drop(0)
      audio.play('splash', { at: k === player ? undefined : k.position, volume: 0.6 })
    },
    squall(k) {
      waves.push({ from: k, t: 0, hit: new Set([k]), reach: 10 + 2.5 * strength(k), force: strength(k) }); k.boost(0.55, 1)
      for (let i = 0; i < 3; i++) ctx.time.after(i * 0.07, () => fx.ring(A.copy(k.position).setY(k.position.y + 0.35 + i * 0.3), { color: i ? '#ffffff' : theme.accent, radius: 11 - i * 2, life: 0.5 }))
      fx.burst({ at: A.copy(k.position).setY(k.position.y + 0.6), count: 18, color: '#ffffff', color2: theme.accent, speed: 18, size: 0.3, grow: 1.6, shape: 'smoke', life: 0.42, alpha: 0.26, drag: 2 }); audio.play('dash', { at: k === player ? undefined : k.position, pitch: 0.7, volume: 1.2 })
    },
  }
  const use = (k) => { if (!k.gadget || k.reel > 0 || k.spin > 0 || k.falling) return false; const kind = k.gadget; k.gadget = null; room.send('gadget', [kind, ...(aims[kind]?.(k) ?? [])], { as: k.seat, now: true }); return true }
  const of = (seat) => karts.find((k) => k.seat === seat)
  room.on('gadget', ([kind, ...how], seat) => { const k = of(seat); if (k && actions[kind]) actions[kind](k, how) })
  // The driver who was hit says so.
  room.on('hit', ([what, n, id], seat) => {
    const hit = of(seat), from = karts.find((k) => k.seat.n === n)
    if (!hit || !from) return
    if (what === 'squall') return tell('squall', from, hit)
    const i = buoys.findIndex((b) => b.id === id), at = i < 0 ? hit.position : buoys[i].mesh.position
    audio.play('splash', { at: hit === player ? undefined : hit.position }); fx.burst({ at, count: 22, color: '#ffffff', color2: theme.accent, speed: 7, size: 0.22, dir: Y, spread: 0.8, gravity: 13, life: 0.7 }); tell('buoy', from, hit)
    if (i >= 0) drop(i)
  })

  /** Rivals wait for a good moment. */
  const think = (k, dt) => {
    const b = k.brain
    if (!k.gadget || !b || k.finished) return
    b.item += dt
    if (b.item < 1.2 + (1 - b.nerve) * 1.5) return
    let front = 999, back = 999, close = 0
    for (const o of karts) { if (o === k) continue; const d = track.delta(k.on.s, o.on.s); if (d > 0) front = Math.min(front, d); else back = Math.min(back, -d); if (Math.abs(d) < 8) close++ }
    if ((k.gadget === 'hook' && front > 9 && front < 70) || (k.gadget === 'buoy' && back > 4 && back < 26) || (k.gadget === 'squall' && close > 0) || b.item > 9) { b.item = 0; use(k) }
  }

  return {
    hazards: buoys, use,
    update(dt) {
      const t = ctx.time.now
      for (const k of karts) {
        const mine = room.mine(k)
        for (const b of boxes.list) {
          if (b.off > 0 || b.grow < 0.6 || Math.abs(b.x - k.position.x) > 1.7 || Math.abs(b.z - k.position.z) > 1.7 || (b.x - k.position.x) ** 2 + (b.z - k.position.z) ** 2 > 2.7 || Math.abs(k.position.y + 0.85 - b.y) > 1.6) continue
          b.off = refill; fx.pickup(A.set(b.x, b.y, b.z), theme.accent)
          if (k === player) audio.play('pickup')
          if (mine && !k.gadget && !k.finished) { k.gadget = roll(k); k.reel = k === player ? 0.7 : 0.4; if (k.brain) k.brain.item = 0; if (k === player) tell('got', k) }
        }
        if (k.reel > 0) { k.reel -= dt; if (k.reel <= 0 && k === player) { audio.play('powerup', { volume: 0.7 }); tell('ready', k) } }
        if (mine) k.holds = k.reel > 0 ? 4 : KINDS.indexOf(k.gadget) + 1
        const show = k.holds === 4 ? KINDS[Math.floor(t * 14) % 3] : KINDS[k.holds - 1]
        for (const kind of KINDS) { const g = k.carry[kind]; g.visible = show === kind; if (g.visible) { g.rotation.y = kind === 'hook' ? 0 : t * 3; g.position.x = Math.sin(t * 2.4) * 0.05 } }
        if (mine && (!room.together || k !== player)) think(k, dt)
      }
      for (let i = buoys.length - 1; i >= 0; i--) {
        const b = buoys[i]; b.age += dt; b.mesh.position.y = b.y + Math.sin(b.age * 4) * 0.09; b.mesh.rotation.y += dt * 2.2; b.mesh.rotation.z = Math.sin(b.age * 3) * 0.14
        const hit = karts.find((k) => room.mine(k) && (k !== b.owner || b.age > 1.2) && !mates(k, b.owner) && k.guard <= 0 && (k.position.x - b.mesh.position.x) ** 2 + (k.position.z - b.mesh.position.z) ** 2 < b.size ** 2 && Math.abs(k.position.y + 0.4 - b.y) < 1.5)
        if (hit && hit.spinOut(1.05 * Math.sqrt(b.force))) room.send('hit', ['buoy', b.owner.seat.n, b.id], { as: hit.seat, now: true }); else if (b.age > 40) drop(i)
      }
      for (let i = ropes.length - 1; i >= 0; i--) {
        const r = ropes[i]; r.left -= dt
        if (r.left <= 0 || track.delta(r.from.on.s, r.to.on.s) < 2 || r.from.spin > 0) { ropes.splice(i, 1); continue }
        A.copy(r.from.position).setY(r.from.position.y + 0.7); B.copy(r.to.position).setY(r.to.position.y + 0.7)
        fx.beam(A, B, { color: theme.accent, width: 0.09, life: 0.05, glow: 2.6 })
        if (room.mine(r.from)) r.from.dir += clamp(angleDelta(r.from.dir, Math.atan2(B.x - A.x, B.z - A.z)), -0.5, 0.5) * dt * 0.5
      }
      for (let i = waves.length - 1; i >= 0; i--) {
        const w = waves[i]; w.t += dt; const reach = w.reach * clamp(w.t / 0.35), p = w.from.position
        for (const k of karts) {
          const dx = k.position.x - p.x, dz = k.position.z - p.z, d = Math.hypot(dx, dz)
          if (w.hit.has(k) || d > reach || Math.abs(k.position.y - p.y) > 4) continue
          w.hit.add(k)
          if (k.guard > 0 || !room.mine(k) || mates(k, w.from)) continue
          k.shove.x += (dx / (d || 1)) * 11 * w.force; k.shove.z += (dz / (d || 1)) * 11 * w.force; k.spinOut(0.7); room.send('hit', ['squall', w.from.seat.n], { as: k.seat, now: true })
        }
        for (let q = buoys.length - 1; q >= 0; q--) { const m = buoys[q].mesh.position; if ((m.x - p.x) ** 2 + (m.z - p.z) ** 2 < reach * reach) drop(q) }
        if (w.t > 0.4) waves.splice(i, 1)
      }
    },
  }
}
