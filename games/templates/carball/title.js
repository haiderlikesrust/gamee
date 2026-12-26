import { car as carModel, effects, THREE } from '@ploot/engine'
import { dressCar, dressFrame } from './dress.js'
import { HIGH } from './car.js'

// The title picture: your car on the wet floor, engine idling, the other side already on its way, and the ball between them in the light.

const HERO = { x: 0, z: -34, yaw: 0.5 }, OTHERS = [{ x: -9.8, z: -42, yaw: 2.1, home: 1 }, { x: 4.6, z: -57, yaw: -0.45, home: 0 }, { x: -17, z: -52, yaw: 1.7, home: 1 }]
const BALL = { x: -0.9, y: 6.1, z: -46 }

export function createTitle(ctx, look, ball) {
  const all = new THREE.Group(), cast = [{ ...HERO, home: 0 }, ...OTHERS].map((p, i) => {
    const model = carModel('sports', { color: p.home ? ctx.theme.secondary : ctx.theme.primary, dirt: 0.12, seed: 3 + i }), forward = new THREE.Vector3(Math.sin(p.yaw), 0, Math.cos(p.yaw))
    // As much of a car as the dress needs.
    const c = { model, home: p.home, position: new THREE.Vector3(p.x, HIGH, p.z), velocity: new THREE.Vector3(), forward, normal: new THREE.Vector3(0, 1, 0), speed: 0, fast: 99, grounded: true, burning: false, wrecked: 0 }
    model.object.position.set(p.x, 0, p.z); model.object.rotation.y = p.yaw; model.lights = true; dressCar(ctx, c, look); all.add(model.object)
    return c
  })
  ctx.scene.add(all)
  let t = 0
  return {
    show(on) { all.visible = on; if (!on) ball.mesh.rotation.set(0, 0, 0) },
    update(dt) {
      t += dt; all.visible = true; ball.mesh.visible = true
      ball.mesh.position.set(BALL.x, BALL.y + Math.sin(t * 0.7) * 0.35, BALL.z); ball.mesh.rotation.set(t * 0.22, t * 0.31, 0); ball.frame()
      cast.forEach((c, i) => {
        // Every now and then somebody clears his nozzles.
        c.burning = i > 0 ? Math.sin(t * 0.9 + i * 2.1) > 0.55 : Math.sin(t * 0.6) > 0.86
        c.model.update(dt, { speed: 0, steer: i ? 0 : Math.sin(t * 0.5) * 0.7 - 0.25 }); dressFrame(ctx, c, 0, dt)
      })
      if (ctx.renderer.quality > 0 && Math.random() < dt * 2.2) {
        // Steam from the warm floor.
        const s = effects(ctx).sprites.next('smoke'), a = Math.random() * 6.283, r = 5 + Math.random() * 22; s.x = Math.cos(a) * r + 3; s.y = 0.2; s.z = Math.sin(a) * r - 18; s.vy = 0.25; s.size = 1.6; s.grow = 3; s.life = 5; s.alpha = 0.05; s.fadeIn = 0.4; s.fadeOut = 0.6; s.drag = 0.2; s.color('#b9bec6', 0.05); effects(ctx).sprites.put()
      }
    },
  }
}
/** The menu covers the left third on a desktop and the lower half on a phone. */
createTitle.view = { from: [2.9, 0.95, -25.4], look: [-1.2, 2.7, -34], drift: 0.05, fov: 46, phone: { from: [3.4, 1.3, -22.6], look: [0.3, 2.7, -34], drift: 0.04, fov: 62 } }
