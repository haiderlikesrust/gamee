import { clamp, damp, lerp, Sculpt, smooth, THREE } from '@coinop/engine'
import { coneGeometry, coneMaterial } from './lights.js'
import { DARK, RED } from './looks-roof.js'
import { bake, photoMaterial } from './paint.js'

// The watch drone. It hangs back while the runner is clean, closes in after a
// mistake and puts its search light on him. How close it is comes from runner.lead.

export function createChaser(ctx, lights) {
  const s = new Sculpt(1)
  s.loft([{ at: [0, -0.02, -0.5], w: 0.1, d: 0.06, n: 3 }, { at: [0, 0, -0.38], w: 0.2, d: 0.12, n: 3 }, { at: [0, 0.02, 0], w: 0.26, d: 0.16, n: 3.4 }, { at: [0, 0, 0.36], w: 0.2, d: 0.13, n: 3 }, { at: [0, -0.03, 0.5], w: 0.12, d: 0.07, n: 3 }], { color: '#3a4146', metal: 0.4, rough: 0.4, seg: 20 })
  s.mirror((k) => {
    for (const z of [-0.42, 0.42]) { s.tube([[k * 0.16, 0.04, z * 0.4], [k * 0.42, 0.1, z * 0.86], [k * 0.62, 0.1, z]], 0.035, { color: DARK, metal: 0.6, rough: 0.4, steps: 6 }); s.cylinder(0.055, 0.055, 0.13, { at: [k * 0.62, 0.13, z], color: '#6b7278', metal: 0.8, rough: 0.3, seg: 14 }); s.torus(0.35, 0.02, { at: [k * 0.62, 0.17, z], color: '#23282c', rough: 0.6, seg: 30 }) }
    s.ball(0.022, { at: [k * 0.62, 0.05, 0.42], color: k > 0 ? RED : '#e9f3ff', glow: 8 }); s.tube([[k * 0.14, -0.14, -0.2], [k * 0.24, -0.34, -0.2], [k * 0.24, -0.34, 0.2], [k * 0.14, -0.14, 0.2]], 0.014, { color: DARK })
  })
  s.box([0.3, 0.05, 0.34], { at: [0, 0.17, -0.1], surface: 'painted', color: '#c9962a', rough: 0.5, round: 0.02 }); s.box([0.025, 0.025, 0.3], { at: [0, 0.2, -0.1], color: RED, glow: 5 })
  const object = new THREE.Group(), hull = new THREE.Mesh(bake(s), photoMaterial()); hull.castShadow = true; object.add(hull)
  // The lamp turns on its own under the hull.
  const l = new Sculpt(1); l.cylinder(0.12, 0.15, 0.22, { at: [0, 0, 0.05], rot: [Math.PI / 2, 0, 0], color: DARK, metal: 0.6, rough: 0.35, seg: 20 }); l.cylinder(0.115, 0.115, 0.02, { at: [0, 0, 0.165], rot: [Math.PI / 2, 0, 0], color: '#f2f7ff', glow: 10, seg: 20 }); l.box([0.34, 0.05, 0.05], { at: [0, 0.02, 0], color: '#4a4f54', metal: 0.7 })
  const lamp = new THREE.Mesh(bake(l), photoMaterial()); lamp.position.set(0, -0.22, 0.2); object.add(lamp)
  const blur = new THREE.MeshBasicMaterial({ color: '#20262b', transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide }), rotors = []
  for (const k of [-1, 1]) for (const z of [-0.42, 0.42]) { const r = new THREE.Mesh(new THREE.CircleGeometry(0.32, 20, 0.2, 5.2), blur); r.rotation.x = -Math.PI / 2; r.position.set(k * 0.62, 0.2, z); object.add(r); rotors.push(r) }
  const cone = new THREE.InstancedMesh(coneGeometry(1, 0.19, 0.012), coneMaterial({ power: 0.34, always: true }), 1); cone.setColorAt(0, new THREE.Color('#dbe9ff')); cone.setMatrixAt(0, new THREE.Matrix4()); cone.layers.set(2); cone.frustumCulled = false; cone.renderOrder = 10
  object.scale.setScalar(1.25); ctx.scene.add(object, cone); ctx.smooth(object)

  const { spot } = lights, at = new THREE.Vector3(0, 9, -20), goal = new THREE.Vector3(), aim = new THREE.Vector3(), from = new THREE.Vector3(), dir = new THREE.Vector3(), Q = new THREE.Quaternion(), M = new THREE.Matrix4(), DOWN = new THREE.Vector3(0, -1, 0), size = new THREE.Vector3(), local = new THREE.Vector3()
  let t = 0, near = 0, power = 0, side = 1, loop = null, beam = 1
  const lookAt = new THREE.Object3D()

  const place = (dt) => { object.position.copy(at); for (const r of rotors) r.rotation.z += dt * 47 }
  return {
    object,
    /** 0 far behind, 1 right on top of the runner. */
    get near() { return near },
    begin() { near = 0; power = 0; at.set(3, 11, -24); loop = ctx.run.own(ctx.audio.loop('rotor', 0)) },
    /** For the title: hangs somewhere over the roofs and looks at a place. */
    hover(dt, x, y, z, tx, ty, tz) { t += dt; at.set(x + Math.sin(t * 0.5) * 1.2, y + Math.sin(t * 0.8) * 0.3, z + Math.cos(t * 0.37)); aim.set(tx + Math.sin(t * 0.31) * 5, ty, tz + Math.cos(t * 0.23) * 4); power = 1; beam = 0.55; object.rotation.set(Math.sin(t) * 0.04, Math.atan2(tx - x, tz - z), Math.sin(t * 0.7) * 0.05); place(dt) },
    update(dt, runner) {
      const p = runner.position, fell = runner.lost, over = runner.dead || fell, k = clamp(runner.lead / runner.leadFull)
      t += dt; beam = 1
      near = damp(near, over ? 1 : 1 - smooth(clamp((k - 0.28) / 0.6)), over ? 8 : near < 1 - k ? 4 : 1.2, dt)
      // After a fall it sinks a little way below the edge and shines after him.
      if (fell) goal.set(p.x + 1.3, Math.max(p.y + 4, -3), p.z + 0.2)
      // Caught: it comes down before him, higher than anything that may stand there, on the side the view keeps free.
      else if (over) goal.set(p.x + 0.8 + Math.sin(t * 1.3) * 0.15, p.y + 3.3 + Math.sin(t * 2) * 0.1, p.z + 1.4)
      else {
        side = damp(side, p.x > 0.8 ? -1 : p.x < -0.8 ? 1 : side > 0 ? 1 : -1, 1.6, dt)
        goal.set(p.x * 0.5 + side * lerp(3.4, 1.9, near) + Math.sin(t * 1.7) * 0.25, p.y * 0.85 + lerp(9.5, 4.3, near) + Math.sin(t * 2.3) * 0.16, p.z + lerp(-17, 1.4, near))
      }
      const rate = over ? 12 : 9
      at.x = damp(at.x, goal.x, rate * 0.5, dt); at.y = damp(at.y, goal.y, rate * 0.5, dt)
      // Along the way it must not lag behind its own speed.
      at.z = damp(at.z + runner.velocity.z * dt * (runner.dead ? 0 : 1), goal.z, rate * 0.6, dt)
      power = damp(power, over ? 1 : smooth(near * 1.6), 5, dt)
      aim.set(p.x + Math.sin(t * 1.9) * (1 - near) * 0.8, p.y + (over ? 1 : 0.55), p.z + (over ? 0 : 0.5) + (1 - near) * 2)
      object.rotation.set(over ? -0.08 : 0.2, damp(object.rotation.y, over ? Math.atan2(p.x - at.x, p.z - at.z) : 0, 5, dt), damp(object.rotation.z, clamp((at.x - goal.x) * 0.3, -0.4, 0.4), 5, dt))
      loop?.volume(0.05 + near * 0.5); loop?.pitch(0.9 + near * 0.25); place(dt)
    },
    /** Beam and light follow the drawn place of the drone, not the simulated one. */
    frame() {
      object.updateMatrixWorld(true); lamp.getWorldPosition(from); dir.subVectors(aim, from); const long = dir.length(); dir.divideScalar(long)
      local.copy(aim); object.worldToLocal(local); lookAt.position.copy(lamp.position); lookAt.up.set(0, 1, 0); lookAt.lookAt(local); lamp.quaternion.copy(lookAt.quaternion)
      size.set(long * 1.12, long * 1.12, long * 1.12); cone.setMatrixAt(0, M.compose(from, Q.setFromUnitVectors(DOWN, dir), size)); cone.instanceMatrix.needsUpdate = true; cone.visible = power > 0.03; cone.material.uniforms.uPower.value = 0.2 * power * beam
      spot.position.copy(from); spot.target.position.copy(aim); spot.angle = 0.19; spot.intensity = 120 * power * beam; spot.shadow.autoUpdate = power > 0.05
    },
  }
}
