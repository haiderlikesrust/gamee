import { relight, thingMaterial, THREE } from '@ploot/engine'
import { boxes, release } from './boxes.js'

export const skiff = {
  stack: 1, text: 'Use in water. Move to row. Use again to pack.',
  paint(p) {
    p.rect(1, 7, 14, 3, '#633e35').rect(2, 9, 12, 2, '#9f5535').rect(4, 11, 8, 1, '#633e35')
    p.rect(2, 7, 12, 1, '#ffce73').rect(6, 9, 4, 2, '#54bfbc')
    for (let i = 0; i < 8; i++) p.rect(i + 5, 3 + i, 2, 1, '#edab54')
    p.rect(3, 2, 3, 3, '#9f5535').rect(3, 13, 10, 1, '#68dbec')
  },
}
const wood = '#bd653d', rim = '#f2bb6a', keel = '#65394a', paint = '#22a599'

function hull(ctx) {
  // The floor is above the waves, or the lake would stand in the boat.
  const planks = [[0, 0.06, 0, 1.04, 0.34, 2.1, keel], [0, 0.22, -0.24, 1.12, 0.09, 0.43, rim]]
  for (const s of [-1, 1]) planks.push(
    [s * 0.55, 0.16, 0, 0.16, 0.39, 2.13, wood], [s * 0.56, 0.37, 0, 0.18, 0.08, 2.2, rim],
    [s * 0.63, 0.2, 0.26, 0.02, 0.22, 0.54, paint],
    [0, 0.2, s * 1.06, 0.97, 0.44, 0.25, wood], [0, 0.32, s * 1.27, 0.67, 0.4, 0.24, paint],
    [0, 0.54, s * 1.27, 0.72, 0.07, 0.28, rim],
  )
  const material = thingMaterial(), mesh = boxes(planks, material), oars = []
  for (const s of [-1, 1]) {
    const oar = boxes([[s * 0.5, 0, 0, 1.35, 0.06, 0.07, rim], [s * 1.12, 0, 0, 0.47, 0.08, 0.21, keel]], material)
    oar.position.set(s * 0.48, 0.36, 0); mesh.add(oar); oars.push(oar)
  }
  for (const m of [mesh, ...oars]) m.receiveShadow = true
  ctx.scene.add(mesh); ctx.smooth(mesh)
  return { mesh, oars, material, stroke: 0 }
}

// The ordinary controller still steers and collides. Add buoyancy at the
// waterline, and tell teammates which player is seated via one pose bit.
export function boating(ctx, land, bag) {
  const { world } = land, { room, hud } = ctx, fleet = new Map(), above = new THREE.Vector3()
  let afloat = false, rower = null, pace = 1
  function surface(p) {
    const [x, y, z] = world.cellAt(p.position)
    for (let v = y + 1; v >= y - 1; v--) {
      if (world.get(x, v, z) === 'water' && !world.get(x, v + 1, z) && !world.solid(x, v + 2, z)) return v + 1
    }
    return 0
  }
  function show(n, p, on, dt) {
    let boat = fleet.get(n)
    if (!on || !p || p.dead) {
      if (boat) boat.mesh.visible = false
      if (p?.body?.isPlaying('sit')) p.body.stop()
      return
    }
    if (p.body && !p.body.isPlaying('sit')) p.body.play('sit')
    const fresh = !boat?.mesh.visible
    if (!boat) fleet.set(n, boat = hull(ctx))
    const { mesh, oars, material } = boat, t = ctx.time.now, speed = Math.min(1, Math.hypot(p.velocity.x, p.velocity.z) / 5)
    boat.stroke += dt * speed * 5
    mesh.visible = true; mesh.position.copy(p.position)
    mesh.position.y = (surface(p) || p.position.y) - 0.23 + 0.035 * Math.sin(t * 3.2)
    // The light over the water, not the dark one in it.
    relight(material, above.copy(mesh.position).setY(mesh.position.y + 0.8), fresh ? 0 : dt)
    mesh.rotation.set(0.026 * Math.sin(t * 2.3) - 0.035 * speed, p.yaw, 0.032 * Math.sin(t * 3.2), 'YXZ')
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1
      oars[i].rotation.set(0, s * Math.sin(boat.stroke) * 0.66, -s * (0.23 + 0.22 * Math.cos(boat.stroke)), 'YXZ')
    }
    if (speed > 0.3 && (boat.wake = (boat.wake ?? 0) - dt) <= 0) {
      boat.wake = 0.15
      ctx.fx.burst({ at: mesh.position, count: 4, speed: 1.5, size: 0.09, gravity: 2, radius: 0.5, life: 0.55, color: '#cff7ff' })
    }
  }
  ctx.run.own({ dispose() { for (const b of fleet.values()) { b.oars.forEach(release); release(b.mesh); b.material.dispose() } } })
  return {
    get riding() { return afloat },
    get prompt() { return afloat ? 'Pack boat' : bag.held === 'boat' && surface(ctx.player) ? 'Launch boat' : null },
    /** key: it was Use and not Place. Only Use packs the boat, or a bite on board would sink it. */
    use(key) {
      if (afloat ? !key : bag.held !== 'boat' || !surface(ctx.player)) return false
      afloat = !afloat
      if (afloat) hud.toast('Move to row. Use to pack.')
      return true
    },
    /** The boat is in the hand and nothing else took the key. */
    idle() {
      if (bag.held !== 'boat') return false
      hud.toast(afloat ? 'Press Use to pack the boat' : 'Step into water first')
      return true
    },
    update(dt) {
      const p = ctx.player, y = afloat && surface(p)
      if (afloat && (!y || p.dead || !bag.count('boat') || ctx.input.pressed('jump'))) afloat = false
      // Changed only while he rows, because a role of the match may have given him a speed of his own.
      const sits = afloat ? p : null
      if (sits !== rower) {
        if (rower === p) p.speedScale = pace
        if (sits) { pace = p.speedScale / ctx.run.boost('speed'); p.speedScale = pace * ctx.num('rowSpeed') / ctx.num('walkSpeed') }
        rower = sits
      }
      if (afloat) {
        const lift = Math.min(5, Math.max(-3, (y - 0.14 - p.position.y) * 12))
        p.push(0, lift + ctx.physics.gravity * dt - p.velocity.y, 0)
      }
      show(-1, p, afloat, dt)
      if (!room.together) return
      room.hands.slide = afloat
      for (const s of room.seats) if (!s.me) show(s.n, s.player, !s.gone && s.player?.pose?.slide, dt)
    },
  }
}
