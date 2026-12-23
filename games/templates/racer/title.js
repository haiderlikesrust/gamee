import { buildKart, CAST } from './racers.js'

// The title picture: the field on the start line, engines idling, sun in their faces.

/** Metres before the line and metres left of the middle, hero first. */
const SPOTS = [[6.6, 1.5], [10.4, 4.5], [11.4, -0.4], [14.6, 2.7], [16.2, -2.6], [18.6, 0.6], [20.4, 4.2], [23, -1.6]]

export function createTitle(ctx, track) {
  const cast = CAST.slice(0, SPOTS.length).map((racer, i) => {
    const m = buildKart(racer, ctx.theme, {}, false, i === 0), [s, side] = SPOTS[i], at = track.point(-s, side)
    m.object.position.copy(at); m.object.rotation.y = track.heading(-s) + (i === 0 ? 0.32 : side * 0.02); ctx.scene.add(m.object)
    return m
  })
  let t = 0
  return {
    show(on) { for (const m of cast) m.object.visible = on },
    update(dt, scenery, boxes) {
      t += dt; this.show(true)
      cast.forEach((m, i) => m.update(dt, { speed: 0.2, turn: Math.sin(t * 0.8 + i * 1.7) * 0.7, boost: Math.max(0, Math.sin(t * 1.3 + i * 2.1) - 0.75) }))
      scenery.update(t, dt); boxes.update(t, dt)
    },
  }
}
/** The menu covers the left third on a desktop and the lower half on a phone. */
createTitle.view = { from: [60.2, 5.35, 112.3], look: [67.5, 5.0, 112.9], drift: 0.09, fov: 44, phone: { from: [58.2, 5.9, 112.2], look: [67.2, 5.15, 113.5], drift: 0.07, fov: 58 } }
