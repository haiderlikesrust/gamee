import { gun, soldier } from '@ploot/engine'

// Who stands in the picture behind the menu. at is [x, z], turn 0 looks to +Z.
const CAST = [
  { at: [1.5, 41.4], turn: 2.72, role: 'rifleman', gun: 'rifle', raise: 0, seed: 3 },
  { at: [2.7, 38.0], turn: 3.2, role: 'scout', gun: 'marksman', raise: 2, crouch: 1, seed: 11 },
  { at: [-1.7, 34.6], turn: 3.3, role: 'heavy', gun: 'lmg', raise: 1, seed: 23 },
]
export const VIEW = { from: [-0.5, 1.55, 44.6], look: [1.15, 1.62, 36], drift: 0.09, fov: 44, phone: { from: [0.7, 1.6, 45], look: [1.35, 1.35, 38], drift: 0.06, fov: 52 } }

export function titleCast(ctx) {
  const men = CAST.map((c) => { const b = soldier({ side: 'urban', role: c.role, seed: c.seed }).hold(gun(c.gun)); b.object.position.set(c.at[0], 0, c.at[1]); b.object.rotation.y = c.turn; b.raise = c.raise; b.crouch = c.crouch ?? 0; ctx.scene.add(b.object); return b })
  let t = 0
  return {
    show(on) { for (const m of men) m.object.visible = on },
    update(dt) { t += dt; men.forEach((m, i) => { m.object.rotation.y = CAST[i].turn + Math.sin(t * 0.35 + i * 2) * 0.12; m.move(0, 0); m.update(dt) }) },
  }
}
