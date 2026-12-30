import { clamp, smooth, THREE } from '@ploot/engine'

// The wheels of the own plane: two legs under the wings and a small one at the tail. They fold away when it has left the ground.

const LONG = 1.02, R = 0.24

export function createWheels(hero) {
  const g = new THREE.Group(), paint = new THREE.MeshStandardMaterial({ color: '#1b1d22', roughness: 0.45, metalness: 0.3 }), tyre = new THREE.MeshStandardMaterial({ color: '#15151a', roughness: 0.9 }), hub = new THREE.MeshStandardMaterial({ color: '#8d9095', roughness: 0.4, metalness: 0.8 })
  const wheel = (r, w) => { const o = new THREE.Group(), t = new THREE.Mesh(new THREE.TorusGeometry(r - w * 0.5, w * 0.5, 14, 28), tyre), h = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.58, r * 0.58, w * 0.8, 20).rotateX(Math.PI / 2), hub); o.add(t, h); o.rotation.y = Math.PI / 2; return o }
  const legs = [1, -1].map((s) => {
    const leg = new THREE.Group(); leg.position.set(s * 0.92, -0.1, 0.42); const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.04, LONG, 12), paint); strut.position.y = -LONG / 2; strut.scale.z = 2.2; const w = wheel(R, 0.13); w.position.y = -LONG
    const cap = new THREE.Mesh(new THREE.SphereGeometry(R * 1.02, 24, 12, 0, 6.283, 0, 1.45), paint); cap.scale.set(0.45, 0.9, 1.5); cap.position.y = -LONG + 0.03; leg.add(strut, w, cap); g.add(leg); return { leg, w, s }
  })
  const tail = new THREE.Group(); tail.position.set(0, -0.12, -3.15); const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.025, 0.42, 8), paint); bar.position.set(0, -0.2, -0.05); bar.rotation.x = 0.25; const small = wheel(0.1, 0.07); small.position.set(0, -0.42, -0.1); tail.add(bar, small); g.add(tail)
  g.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.userData.noBounce = true } }); hero.object.add(g); g.visible = false; let turn = 0
  return {
    /** out: 1 on its wheels, 0 folded away. v: metres a second along the ground. */
    frame(dt, out, v) { g.visible = out > 0.01; if (!g.visible) return; turn += (v / R) * dt; const k = 1 - smooth(clamp(out)); for (const l of legs) { l.leg.rotation.z = -l.s * k * 1.62; l.leg.scale.setScalar(1 - 0.12 * k); for (const c of [l.w]) c.rotation.set(0, Math.PI / 2, turn, 'YXZ') } tail.scale.setScalar(Math.max(0.01, 1 - k)) },
  }
}
