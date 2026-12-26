import { gun, sail, soldier, THREE } from '@ploot/engine'
import manifest from './manifest.json'

// Who stands in the picture behind the menu: three men on the meadow above the
// village, and those who are still coming down behind them.

const CAST = [
  { at: [-50.4, 84.6], turn: 2.5, role: 'rifleman', gun: 'rifle', raise: 0, seed: 11 }, { at: [-52.6, 80.4], turn: 3.4, role: 'scout', gun: 'marksman', raise: 2, crouch: 1, seed: 25 }, { at: [-48.6, 78.2], turn: 2.2, role: 'heavy', gun: 'lmg', raise: 1, seed: 39 },
]
const COLORS = [manifest.theme.accent, '#4a7f92', '#c9c2ae', '#7d8a4e', '#a5533c', manifest.theme.accent, '#59646b']
export const VIEW = { from: [-47.2, 0, 90.4], look: [-52.4, 1.9, 78], drift: 0.08, fov: 46, phone: { from: [-48.2, 0, 91.4], look: [-51.6, 1.7, 80], drift: 0.05, fov: 56 } }

const AIM = (([x, , z], [a, , b]) => { const d = Math.hypot(x - a, z - b); return [(a - x) / d, (b - z) / d] })(VIEW.from, VIEW.look)

export function titleCast(ctx, island) {
  const y = (x, z) => Math.max(0, ctx.physics.groundAt(x, z, 60)), side = 'urban'
  const men = CAST.map((c) => { const b = soldier({ side, role: c.role, seed: c.seed }).hold(gun(c.gun)); b.object.position.set(c.at[0], y(...c.at), c.at[1]); b.object.rotation.y = c.turn; b.raise = c.raise; b.crouch = c.crouch ?? 0; ctx.scene.add(b.object); return b })
  const cloth = new THREE.InstancedMesh(sail(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }), COLORS.length), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), P = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1)
  cloth.frustumCulled = false; COLORS.forEach((c, i) => cloth.setColorAt(i, new THREE.Color(c).multiplyScalar(0.8))); ctx.scene.add(cloth)
  const flyers = COLORS.map((_, i) => { const b = i < 4 ? soldier({ side, seed: 40 + i }) : null; if (b) ctx.scene.add(b.object); return b })
  let t = 0
  return {
    show(on) { for (const m of [...men, ...flyers]) if (m) m.object.visible = on; cloth.visible = on },
    update(dt) {
      t += dt; men.forEach((m, i) => { m.object.rotation.y = CAST[i].turn + Math.sin(t * 0.35 + i * 2) * 0.12; m.move(0, 0); m.update(dt) })
      COLORS.forEach((_, i) => {
        // In the sky between the trees, from above the picture down behind the roofs.
        const k = (t * 0.045 + i * 0.29) % 1, far = 62 + ((i * 37) % 52), side = far * (0.02 + ((i * 0.193) % 0.5)) + k * 6, h = far * (0.5 - k * 0.42), yaw = 2.2 + i * 0.9 + t * 0.05; P.set(VIEW.from[0] + AIM[0] * far - AIM[1] * side, h, VIEW.from[2] + AIM[1] * far + AIM[0] * side); Q.setFromEuler(E.set(-0.08, yaw, Math.sin(t + i) * 0.05)); M.compose(P, Q, S); cloth.setMatrixAt(i, M)
        const b = flyers[i]; if (b) { b.object.position.copy(P); b.object.rotation.set(0.05, yaw, 0); b.grounded = false; b.rise = -4; b.move(0, 0); b.update(dt) }
      })
      cloth.instanceMatrix.needsUpdate = true
    },
  }
}
