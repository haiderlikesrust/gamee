import { gun, smokeColumn, soldier, THREE } from '@ploot/engine'
import manifest from './manifest.json'

// The end of a match for whoever is left: he sees himself on the shore he has won,
// signal smoke in the colours of the game goes up around him, the aircraft comes back.

/** So long he still sees through his own eyes who has fallen. Then the picture changes. */
const CUT = 0.5, AT = new THREE.Vector3(), LOOK = new THREE.Vector3(), WAY = new THREE.Vector3()
export function createFinale(ctx) {
  let t = -1, body = null, plane = null, turn = 0, base = 0, side = 0, cut = false
  /** The camera at an angle around him, as far away as nothing stands between them. Returns that distance. */
  function place(a, r) {
    // On a phone held upright the words stand lower, so he does as well.
    LOOK.set(body.object.position.x, base + (ctx.camera.aspect < 1 ? 2.05 : 1.5), body.object.position.z); WAY.set(Math.sin(a), 0.05, Math.cos(a)).normalize()
    const h = ctx.physics.raycast(LOOK, WAY, r + 0.4, { layers: ['world', 'prop'] }), far = h ? Math.max(1.1, h.distance - 0.4) : r
    AT.copy(LOOK).addScaledVector(WAY, far); AT.y = Math.max(AT.y, ctx.physics.fieldAt(AT.x, AT.z) + 1.55)
    return far
  }
  return {
    get on() { return t >= 0 },
    /** hands: puts away what he holds before his eyes. */
    begin(p, flight, hands) {
      t = 0; cut = false; plane = flight; turn = p.yaw; base = Math.max(0, ctx.physics.groundAt(p.position.x, p.position.z, p.position.y + 0.6))
      body = soldier({ side: 'urban', role: 'rifleman', seed: 11 + ctx.room.me.n * 7 }).hold(gun('rifle')); body.object.position.set(p.position.x, base, p.position.z); body.object.rotation.y = p.yaw; body.raise = 0; body.object.visible = false; ctx.scene.add(body.object)
      // Dull like smoke. In the bright colour of the game it looks like a fire.
      const dull = new THREE.Color('#b4b8b8'), smokes = [[-7, 5, manifest.theme.accent], [8, 3, manifest.theme.primary], [-2, -10, manifest.theme.accent]].map(([x, z, color]) => smokeColumn(ctx, { at: [p.position.x + x, Math.max(0, ctx.physics.fieldAt(p.position.x + x, p.position.z + z)), p.position.z + z], height: 26, width: 5, color: new THREE.Color(color).lerp(dull, 0.88), density: 0.7 }))
      const own = body; ctx.run.own({ dispose: () => { own.object.removeFromParent(); own.dispose(); for (const s of smokes) s.stop(); body = null; t = -1; delete p.frame } })
      const eyes = p.frame.bind(p)
      p.frame = (dt, alpha) => {
        eyes(dt, alpha); if (!body || t < CUT) return
        const s = t - CUT
        if (!cut) {
          // From the front, on the side where there is room.
          cut = true; hands(); body.object.visible = true; let best = 0
          for (const a of [0.5, -0.5, 1.1, -1.1, 1.8, -1.8, 2.6, -2.6]) { const far = place(turn + a, 5); if (far > best + 0.3) { best = far; side = a } }
        }
        place(turn + side + s * 0.12, 3.1 + 1.7 * (1 - (1 - Math.min(1, s / 4)) ** 2))
        ctx.camera.position.copy(AT); ctx.camera.lookAt(LOOK)
        if (Math.abs(ctx.camera.fov - 46) > 0.1) { ctx.camera.fov = 46; ctx.camera.updateProjectionMatrix() }
      }
    },
    update(dt) {
      if (t < 0 || !body) return
      t += dt; body.grounded = true; body.move(0, 0); body.update(dt)
      if (t > 0.25 && ctx.player?.enabled) { ctx.player.enabled = false }
      // Low over the land behind him, from one side of the picture to the other.
      if (plane) { const o = plane.object, a = turn + side + 0.2, x = Math.sin(a), z = Math.cos(a), q = (t - 2.2) * 34; o.visible = cut; o.position.set(body.object.position.x - x * 112 + z * q, base + 33, body.object.position.z - z * 112 - x * q); o.rotation.set(0, Math.atan2(z, -x), -0.12) }
    },
  }
}
