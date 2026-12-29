import { THREE } from '@ploot/engine'
import { coinOf, fitted } from './paint.js'

// The arch over the start line: steel, a board with the logo and the name of the coin, five red lamps for those who wait below it.
// Without a coin, or when its creator wants no signs, the name of the race stands there.

const RED = new THREE.Color(16, 0.55, 0.2), DARK = new THREE.Color(0.035, 0.008, 0.007)

export function createArch(ctx, scene) {
  const { course } = scene, g = new THREE.Group(), at = course.point(0, 0, new THREE.Vector3()), yaw = course.heading(0), left = course.faceL[0] + 0.55, right = course.faceR[0] + 0.55, high = 6.1
  g.name = 'arch'; g.position.copy(at); g.rotation.y = yaw; ctx.scene.add(g)
  // Local: x left, z forward. Everything of steel is one box many times.
  const bars = [], bar = (x, y, z, sx, sy, sz, tip = 0) => bars.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, tip)), new THREE.Vector3(sx, sy, sz)))
  const wide = left + right, mid = (left - right) / 2, T = 0.42
  for (const x of [left, -right]) {
    const foot = course.point(0, x, new THREE.Vector3()).y - at.y
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) bar(x + (a * T) / 2, (high + foot) / 2 - 0.15, (b * T) / 2, 0.06, high - foot + 0.3, 0.06)
    for (let y = foot + 0.4, k = 0; y < high; y += 0.62, k++) for (const b of [-1, 1]) { bar(x, y, (b * T) / 2, T, 0.035, 0.035); bar(x, y + 0.31, (b * T) / 2, 0.7, 0.03, 0.03, k % 2 ? 0.98 : -0.98) }
    bar(x, foot + 0.12, 0, 0.8, 0.26, 0.8)
  }
  for (const y of [high, high + T]) for (const b of [-1, 1]) bar(mid, y, (b * T) / 2, wide + T, 0.06, 0.06)
  const n = Math.round(wide / 0.62); for (let i = 0; i < n; i++) { const x = -right + ((i + 0.5) * wide) / n; for (const b of [-1, 1]) bar(x, high + T / 2, (b * T) / 2, 0.03, 0.62, 0.03, i % 2 ? 0.8 : -0.8) }
  const steel = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: '#77797a', roughness: 0.5, metalness: 0.7 }), bars.length); bars.forEach((m, i) => steel.setMatrixAt(i, m)); steel.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(bars.length * 3).fill(1), 3); steel.castShadow = steel.receiveShadow = true; steel.computeBoundingSphere(); g.add(steel)

  // The board, the same from both sides. It is painted again when the logo comes.
  const coin = coinOf(ctx), W = 2048, H = 256, c = document.createElement('canvas'); c.width = W; c.height = H; const p = c.getContext('2d'), map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; let seen = -1
  const draw = () => {
    seen = coin.version; p.fillStyle = '#15161a'; p.fillRect(0, 0, W, H); const q = H / 4
    for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2) { p.fillStyle = '#e9e6dd'; p.fillRect(i * q, j * q, q, q); p.fillRect(W - q - i * q, j * q, q, q) }
    const words = coin.here && seen ? coin.words('name', '#ffffff') : null, r = H * 0.43
    if (words) for (const x of [3 * q + H * 0.56, W - 3 * q - H * 0.56]) { p.save(); p.fillStyle = '#f7f5ef'; p.beginPath(); p.arc(x, H / 2, r, 0, 7); p.fill(); p.beginPath(); p.arc(x, H / 2, r * 0.94, 0, 7); p.clip(); p.drawImage(coin.pictures.logo.image, x - r * 0.94, H / 2 - r * 0.94, r * 1.88, r * 1.88); p.restore() }
    if (words) fitted(p, words, W / 2, H / 2, W - 6 * q - H * 2.5, H * 0.56)
    else { p.fillStyle = '#ffcf4a'; p.font = '800 170px "Segoe UI", system-ui, sans-serif'; p.textAlign = 'center'; p.textBaseline = 'middle'; p.fillText(String(ctx.manifest.title ?? '').toUpperCase().slice(0, 32), W / 2, H * 0.53, W - 7 * q) }
    map.needsUpdate = true
  }
  draw()
  // It stands in front of the evening sun for whoever waits below it, so a little light comes from the board itself.
  const board = new THREE.MeshStandardMaterial({ map, roughness: 0.55, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.16 }), long = Math.min(wide - 0.6, 12.8), tall = long / 8
  for (const s of [1, -1]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(long, tall), board); m.position.set(mid, high - 0.06 + tall / 2, s * (T / 2 + 0.05)); m.rotation.y = s > 0 ? 0 : Math.PI; m.castShadow = s > 0; m.receiveShadow = true; m.onBeforeRender = () => { if (coin.version !== seen) draw() }; g.add(m) }

  // Lamps hang below it and look back at the grid.
  const box = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.66, 0.24), new THREE.MeshStandardMaterial({ color: '#0d0e10', roughness: 0.6 })); box.position.set(mid, high - 0.42, -0.05); box.castShadow = true; g.add(box)
  const disc = new THREE.CircleGeometry(0.23, 28), rim = new THREE.CylinderGeometry(0.27, 0.27, 0.2, 24, 1, true), hood = new THREE.MeshStandardMaterial({ color: '#0a0a0b', roughness: 0.7, side: THREE.DoubleSide })
  const lamps = Array.from({ length: 5 }, (_, i) => { const m = new THREE.Mesh(disc, new THREE.MeshBasicMaterial({ color: DARK.clone() })), h = new THREE.Mesh(rim, hood); m.rotation.y = Math.PI; h.rotation.x = Math.PI / 2; m.position.set(mid + (2 - i) * 0.66, high - 0.42, -0.18); h.position.copy(m.position).setZ(-0.25); g.add(m, h); return m.material })
  g.traverse((o) => { o.userData.noBounce = true })
  let now = -1
  return { object: g, set(n) { if (n === now) return; now = n; lamps.forEach((m, i) => m.color.copy(i < n ? RED : DARK)) } }
}
