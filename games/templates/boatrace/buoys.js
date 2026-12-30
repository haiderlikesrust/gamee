import { clamp, THREE } from '@ploot/engine'

// The buoys: 14 pairs, red ones on the left and yellow ones on the right, with the logo of the coin. They ride on the same waves as the boats,
// give way to a hull that brushes them, and over the next pair stands a light. Looks only: what counts is in race.js.

const WIDE = 1.45, HIGH = 3.9
const V3 = () => new THREE.Vector3(), UP = V3().set(0, 1, 0), N = V3(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), ONE = V3().set(1, 1, 1), P = V3()

export function createBuoys(ctx, scene, coin) {
  const { course, sea } = scene, all = []
  // An air filled mark: round at the foot, a waist band, a blunt top.
  const profile = [[0.001, -0.9], [0.9, -0.85], [1.3, -0.5], [1.45, 0], [1.42, 0.7], [1.36, 1.6], [1.22, 2.5], [1.0, 3.2], [0.66, 3.68], [0.3, 3.86], [0.001, 3.9]].map(([x, y]) => new THREE.Vector2((x / 1.45) * WIDE, (y / 3.9) * HIGH)), body = new THREE.LatheGeometry(profile, 36)
  { const p = body.attributes.position, uv = body.attributes.uv; for (let i = 0; i < p.count; i++) uv.setY(i, clamp((p.getY(i) + 0.9) / (HIGH + 0.9))) }
  const sides = ['#d8402a', '#f3b81f'].map((color, side) => {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const g = c.getContext('2d'), map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.wrapS = THREE.RepeatWrapping; map.anisotropy = 8; let seen = -2
    const draw = () => {
      seen = coin.version; g.fillStyle = color; g.fillRect(0, 0, 1024, 512); g.fillStyle = '#f4f1e8'; g.fillRect(0, 150, 1024, 190); g.fillStyle = '#17191f'; g.fillRect(0, 142, 1024, 8); g.fillRect(0, 340, 1024, 8)
      // Weather and salt: darker toward the water.
      const shade = g.createLinearGradient(0, 330, 0, 512); shade.addColorStop(0, 'rgba(40,45,40,0)'); shade.addColorStop(1, 'rgba(32,40,36,.55)'); g.fillStyle = shade; g.fillRect(0, 330, 1024, 182)
      const logo = coin.here && seen ? coin.pictures.logo.image : null
      for (let k = 0; k < 4; k++) { const x = 128 + k * 256; if (logo && k % 2 === 0) { g.save(); g.beginPath(); g.ellipse(x, 245, 72, 84, 0, 0, 7); g.clip(); g.drawImage(logo, x - 72, 161, 144, 168); g.restore() } else { g.fillStyle = '#17191f'; for (const d of [-46, 0, 46]) { g.beginPath(); g.moveTo(x + d - 22, 190); g.lineTo(x + d + 4, 190); g.lineTo(x + d + 26, 245); g.lineTo(x + d + 4, 300); g.lineTo(x + d - 22, 300); g.lineTo(x + d, 245); g.fill() } } }
      map.needsUpdate = true
    }
    draw(); const mesh = new THREE.InstancedMesh(body, new THREE.MeshStandardMaterial({ map, roughness: 0.42, metalness: 0, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.05 }), course.gates.length)
    mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.name = 'buoys'; mesh.userData.noBounce = true; mesh.onBeforeRender = () => { if (coin.version !== seen) draw() }; ctx.scene.add(mesh); void side; return mesh
  })
  course.gates.forEach((g, k) => [1, -1].forEach((s, side) => { const far = s * (g.half + WIDE + 0.4); all.push({ k, side, x: g.at.x + Math.cos(g.yaw) * far, z: g.at.z - Math.sin(g.yaw) * far, dx: 0, dz: 0, vx: 0, vz: 0, y: 0, lean: V3().set(0, 1, 0), turn: g.yaw + Math.PI }) }))
  // A slim light over the next pair, that is seen from far away against the evening.
  const beam = new THREE.CylinderGeometry(0.16, 0.42, 15, 10, 1, true), glow = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, uniforms: { uOn: { value: 1 } }, vertexShader: 'varying float vY; void main(){ vY = position.y / 15. + .5; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'varying float vY; uniform float uOn; void main(){ gl_FragColor = vec4(vec3(2.6, 1.75, .5), uOn * .55 * pow(1. - vY, 1.6)); }' })
  const lights = [0, 1].map(() => { const m = new THREE.Mesh(beam, glow); m.userData.noBounce = true; m.renderOrder = 8; m.visible = false; ctx.scene.add(m); return m })
  let next = 0
  return {
    all,
    /** Once a picture. gate: number of the pair that comes next, or -1. */
    frame(dt, eye, gate, boats) {
      next += dt; glow.uniforms.uOn.value = 0.75 + 0.25 * Math.sin(next * 3.4)
      for (const b of all) {
        const mesh = sides[b.side], away = Math.hypot(b.x - eye.x, b.z - eye.z)
        // On a line to the ground: pushed off by a hull and pulled back.
        if (dt > 0 && away < 260) { const h = Math.min(dt, 0.033); for (const c of boats.on) { const o = c.craft?.position; if (!o) continue; const f = boats.nose(c), ex = b.x + b.dx - o.x, ez = b.z + b.dz - o.z, a = clamp(ex * f.x + ez * f.z, -6.4, 6), px = ex - f.x * a, pz = ez - f.z * a, d = Math.hypot(px, pz), want = 1.7 + WIDE; if (d < want && d > 1e-3) { b.vx += (px / d) * (want - d) * 60 * h; b.vz += (pz / d) * (want - d) * 60 * h; b.dx += (px / d) * (want - d) * 0.5; b.dz += (pz / d) * (want - d) * 0.5 } } b.vx += (-b.dx * 3 - b.vx * 1.6) * h; b.vz += (-b.dz * 3 - b.vz * 1.6) * h; b.dx += b.vx * h; b.dz += b.vz * h }
        const x = b.x + b.dx, z = b.z + b.dz
        if (away < 900) { const y = sea.height(x, z, scene.time), sx = sea.height(x + 1.5, z, scene.time) - sea.height(x - 1.5, z, scene.time), sz = sea.height(x, z + 1.5, scene.time) - sea.height(x, z - 1.5, scene.time); b.y = y; N.set(-sx / 3 + b.vx * 0.05 + 0.03, 1, -sz / 3 + b.vz * 0.05 + 0.02).normalize(); b.lean.lerp(N, Math.min(1, dt * 5)).normalize() }
        Q.setFromUnitVectors(UP, b.lean).multiply(QY.setFromAxisAngle(UP, b.turn)); mesh.setMatrixAt(b.k, M.compose(P.set(x, b.y - 0.15, z), Q, ONE))
      }
      for (const m of sides) m.instanceMatrix.needsUpdate = true
      lights.forEach((m, i) => { m.visible = gate >= 0; if (gate < 0) return; const b = all[gate * 2 + i]; m.position.set(b.x + b.dx, b.y + HIGH + 7.2, b.z + b.dz) })
    },
  }
}
const QY = new THREE.Quaternion()
