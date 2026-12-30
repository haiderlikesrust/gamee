import { clamp, THREE } from '@ploot/engine'

// The gates: 18 pairs of tall cones of cloth, full of air, with the logo of the coin on them. The first pair is the start and is chequered. Over the
// next pair stands a light. Looks only: what counts is in race.js and plane.js.

const V3 = () => new THREE.Vector3(), UP = V3().set(0, 1, 0), N = V3(), P = V3(), K = V3(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), QY = new THREE.Quaternion()
/** Metres across at the foot and at the top. */
const FOOT = 2.5, TOP = 0.9
/** Seconds that a pylon lies there after a hit, and until it stands again. */
const DOWN = 4, RISE = 2.5

export function createPylons(ctx, scene, coin) {
  const { course } = scene, all = [], body = new THREE.CylinderGeometry(TOP / 2, FOOT / 2, 1, 32, 12, false).translate(0, 0.5, 0)
  const paint = (kind) => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 2048; const g = c.getContext('2d'), map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.wrapS = THREE.RepeatWrapping; map.anisotropy = 8; let seen = -2
    const draw = () => {
      seen = coin.version; const main = ['#d8402a', '#f3b81f', '#14161b'][kind], W = 512, H = 2048
      if (kind === 2) { g.fillStyle = '#efece3'; g.fillRect(0, 0, W, H); g.fillStyle = main; const n = 16; for (let y = 0; y < 26; y++) for (let x = 0; x < 8; x++) if ((x + y) % 2) g.fillRect((x * W) / 8, (y * H) / 26, W / 8, H / 26); void n }
      else { g.fillStyle = '#f1eee6'; g.fillRect(0, 0, W, H); g.fillStyle = main; for (const [a, b] of [[0, 0.16], [0.3, 0.44], [0.6, 0.72], [0.84, 1]]) g.fillRect(0, a * H, W, (b - a) * H) }
      // Seams of the cloth, and dust toward the ground.
      g.fillStyle = 'rgba(0,0,0,.16)'; for (let y = 0; y < 12; y++) g.fillRect(0, (y * H) / 12, W, 3); const s = g.createLinearGradient(0, H * 0.8, 0, H); s.addColorStop(0, 'rgba(60,50,40,0)'); s.addColorStop(1, 'rgba(60,50,40,.5)'); g.fillStyle = s; g.fillRect(0, H * 0.8, W, H * 0.2)
      const logo = coin.here && seen ? coin.pictures.logo.image : null; if (logo && kind !== 2) for (const x of [128, 384]) for (const y of [0.23, 0.52]) { g.save(); g.beginPath(); g.ellipse(x, y * H, 74, 118, 0, 0, 7); g.clip(); g.drawImage(logo, x - 74, y * H - 118, 148, 236); g.restore() }
      map.needsUpdate = true
    }
    draw(); return { map, draw, get seen() { return seen } }
  }
  const G = course.gates.length, sides = [0, 1, 2].map((kind) => { const t = paint(kind), mesh = new THREE.InstancedMesh(body, new THREE.MeshStandardMaterial({ map: t.map, roughness: 0.62, metalness: 0, emissive: '#ffffff', emissiveMap: t.map, emissiveIntensity: 0.07 }), kind === 2 ? 2 : G - 1); mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.name = 'pylons'; mesh.userData.noBounce = true; mesh.onBeforeRender = () => { if (coin.version !== t.seen) t.draw() }; ctx.scene.add(mesh); return mesh })
  const count = [0, 0, 0]
  course.gates.forEach((g, k) => [1, -1].forEach((s, side) => { const x = g.at.x + s * Math.cos(g.yaw) * g.half, z = g.at.z - s * Math.sin(g.yaw) * g.half, low = course.floor(x, z), kind = k === G - 1 ? 2 : side; all.push({ k, side, kind, slot: count[kind]++, x, z, low: low - 0.6, tall: g.high - low + 0.6, turn: g.yaw, hit: -99, dx: 0, dz: 0 }) }))
  // A light stands on both of the next pair, and a thin line between them says how high one may fly.
  const glow = (a) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, uniforms: { uOn: { value: 1 } }, vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: `varying vec2 vU; uniform float uOn; void main(){ gl_FragColor = vec4(vec3(2.8, 1.9, .55), uOn * ${a}); }` })
  const beam = new THREE.CylinderGeometry(0.06, 0.34, 15, 12, 1, true).translate(0, 7.5, 0), up = glow('.45 * pow(1. - vU.y, 1.5)'), bar = new THREE.CylinderGeometry(0.08, 0.08, 1, 8, 1, true).rotateZ(Math.PI / 2), flat = glow('.6')
  const add = (g, m) => { const o = new THREE.Mesh(g, m); o.userData.noBounce = true; o.renderOrder = 9; o.visible = false; ctx.scene.add(o); return o }, lights = [add(beam, up), add(beam, up)], line = add(bar, flat); let t = 0
  return {
    all,
    /** Flown through: it folds to the side that he went. */
    hit(n, v) { const p = all[n]; if (!p) return; p.hit = t; const l = Math.max(1, Math.hypot(v.x, v.z)); p.dx = v.x / l; p.dz = v.z / l },
    /** Once a picture. gate: number of the gate that comes next, or -1. shown: false in free flight, where nobody needs them. */
    frame(dt, gate, shown = true) {
      t += dt; for (const m of sides) m.visible = shown; if (!shown) { for (const l of lights) l.visible = false; line.visible = false; return }
      up.uniforms.uOn.value = flat.uniforms.uOn.value = 0.75 + 0.25 * Math.sin(t * 4)
      for (const p of all) {
        const u = t - p.hit, flop = u < DOWN + RISE ? (u < 0.5 ? clamp(u / 0.25) : 1 - clamp((u - DOWN) / RISE)) : 0, sway = 0.012 * Math.sin(t * 1.3 + p.x) + 0.05 * flop * Math.sin(t * 9)
        N.set(sway + p.dx * flop * 1.1, 1, 0.01 * Math.sin(t * 1.1 + p.z) + p.dz * flop * 1.1).normalize(); Q.setFromUnitVectors(UP, N).multiply(QY.setFromAxisAngle(UP, p.turn)); sides[p.kind].setMatrixAt(p.slot, M.compose(P.set(p.x, p.low, p.z), Q, K.set(1 + 0.25 * flop, p.tall * (1 - 0.62 * flop), 1 + 0.25 * flop)))
      }
      for (const m of sides) m.instanceMatrix.needsUpdate = true
      const on = gate >= 0, g = course.gates[Math.max(0, gate)]; lights.forEach((m, i) => { m.visible = on; if (on) { const p = all[gate * 2 + i]; m.position.set(p.x, p.low + p.tall, p.z) } }); line.visible = on; if (on) { line.position.set(g.at.x, g.high, g.at.z); line.scale.set(g.half * 2, 1, 1); line.rotation.y = g.yaw }
    },
  }
}
