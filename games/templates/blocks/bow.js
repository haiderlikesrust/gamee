import { relight, thingMaterial, THREE } from '@ploot/engine'
import { boxes, release } from './boxes.js'

export const bowItems = {
  bow: {
    uses: 120, damage: 26, text: 'Hold Dig to shoot. Aim high for long shots.',
    paint(p) {
      p.rect(4, 1, 1, 14, '#f4deba')
      for (let i = 0; i < 14; i++) {
        const x = 10 - Math.floor(Math.abs(i - 6.5) ** 2 / 7)
        p.rect(x, i + 1, 3, 1, '#713b23').rect(x, i + 1, 2, 1, '#df9548')
      }
      p.rect(10, 6, 3, 4, '#67d4c7').rect(3, 7, 12, 1, '#e0d7b5')
    },
  },
  arrow: { text: 'For the bow.', paint(p) {
    for (let i = 2; i < 14; i++) p.rect(i, 15 - i, 2, 2, '#be7b41')
    p.rect(10, 1, 5, 4, '#c9e4eb').rect(2, 11, 3, 4, '#54d2b1').rect(4, 12, 3, 2, '#9fecc4')
  } },
}
export const archery = [
  { make: 'bow', from: { stick: 4, wool: 1 }, at: 'workbench' },
  { make: 'arrow', count: 8, from: { stick: 2, cobble: 1 } },
]

const shape = [[0, 0, -0.32, 0.042, 0.042, 0.66, '#bd733a'], [0, 0, 0, 0.09, 0.09, 0.14, '#e2f6ff'],
  [0, 0, -0.62, 0.04, 0.14, 0.14, '#77ffdf'], [0, 0, -0.62, 0.14, 0.04, 0.14, '#77ffdf']]

export function quiver(ctx, world, bag, share) {
  const { room } = ctx, flying = [], ray = new THREE.Ray(), bounds = new THREE.Box3(), hit = new THREE.Vector3()
  let next = 0, showing = false
  ctx.run.own({ dispose() { for (const a of flying) { release(a.mesh); a.mesh.material.dispose() } } })
  function loose(from, yaw, pitch, own) {
    let a = flying.find((shot) => !shot.mesh.visible)
    if (!a) {
      if (flying.length >= (room.together ? 24 : 5)) return
      a = { mesh: boxes(shape, thingMaterial()), v: new THREE.Vector3() }
      ctx.scene.add(a.mesh); ctx.smooth(a.mesh); flying.push(a)
    }
    a.mesh.visible = true; a.mesh.position.copy(from); a.life = 2.6; a.mesh.scale.setScalar(0.05)
    relight(a.mesh.material, from, 0)
    a.power = own ? bowItems.bow.damage * ctx.num('hitDamage') * ctx.coin.effect('damage') : 0
    const speed = ctx.num('arrowSpeed')
    a.v.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(speed)
    ctx.audio.play('swing', { at: from, pitch: 1.65 })
  }
  if (room.together) room.on('arrow', (angles, s) => {
    if (!s.me && s.player && Array.isArray(angles) && angles.length === 2 && angles.every(Number.isFinite)) loose(s.player.eye, angles[0], angles[1], false)
  })

  function fly(a, dt) {
    const p = a.mesh.position
    a.v.y -= 15 * dt
    const step = a.v.length() * dt
    ray.origin.copy(p); ray.direction.copy(a.v).normalize()
    const wall = world.ray(p, ray.direction, step)
    let first = wall?.distance ?? step, foe = null
    // Sweep the entire step, stopping at the first solid cell.
    for (const m of ctx.mobs.list) {
      if (m.dead || m.seat || m.data.friendly || Math.abs(m.position.x - p.x) > m.radius + step) continue
      bounds.min.copy(m.position).addScalar(-m.radius).setY(m.position.y)
      bounds.max.copy(m.position).addScalar(m.radius).setY(m.position.y + m.height)
      if (ray.intersectBox(bounds, hit) && hit.distanceTo(p) < first) { foe = m; first = hit.distanceTo(p) }
    }
    p.addScaledVector(ray.direction, first); relight(a.mesh.material, p, dt)
    // It starts at the eye. Full size there would hide the whole view for a moment.
    a.mesh.scale.setScalar(Math.min(1, 0.05 + (2.6 - a.life) * 10))
    a.mesh.rotation.set(-Math.asin(ray.direction.y), Math.atan2(a.v.x, a.v.z), 0, 'YXZ')
    if (foe && a.power) foe.hurt(a.power * share(foe), { from: ctx.player.position, point: p, knock: 3 })
    if (wall || foe) ctx.fx.dust(p, 3, '#eedca7')
    if (wall || foe || (a.life -= dt) <= 0) a.mesh.visible = false
  }
  return {
    update(dt, hero, fire) {
      for (const a of flying) if (a.mesh.visible) fly(a, dt)
      const active = bag.held === 'bow'
      if (showing && !active) ctx.hud.ammo(null)
      showing = active
      if (!active) return false
      ctx.hud.ammo(bag.count('arrow'), null, 'Arrows')
      if (fire && ctx.time.now >= next) {
        next = ctx.time.now + 0.76
        if (!bag.take('arrow')) hero.tell('Make arrows with sticks and stone')
        else {
          const p = hero.p
          loose(p.eye, p.yaw, p.pitch, true)
          if (room.together) room.send('arrow', [p.yaw, p.pitch], { brief: true })
          hero.swing(0.22); bag.wear()
        }
      }
      return true
    },
  }
}
