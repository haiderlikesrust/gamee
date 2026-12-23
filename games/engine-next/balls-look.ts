import * as THREE from 'three'
import { shade, TAU, type ColorLike, type Vec3 } from './math'
import type { Sculpt } from './sculpt'

// How balls look and feel by default.

const E = new THREE.Euler(), UP = new THREE.Vector3(0, 1, 0)
const rotTo = (x: number, y: number, z: number): Vec3 => { E.setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(x, y, z).normalize())); return [E.x, E.y, E.z] }

export type BallLook = 'plain' | 'football' | 'golf' | 'bowling' | 'steel' | 'beach' | 'marble'
/** Default size and feel of each look. */
export const KINDS: Record<BallLook, { radius: number; mass: number; bounce: number; grip: number; roll: number; drag: number; weight: number; pitch: number }> = {
  plain: { radius: 0.3, mass: 1, bounce: 0.6, grip: 1, roll: 1, drag: 0.05, weight: 1, pitch: 1 }, football: { radius: 0.2, mass: 1, bounce: 0.72, grip: 1, roll: 1, drag: 0.16, weight: 0.8, pitch: 0.75 }, golf: { radius: 0.1, mass: 0.4, bounce: 0.6, grip: 1, roll: 1, drag: 0.02, weight: 1, pitch: 1.9 },
  bowling: { radius: 0.17, mass: 6, bounce: 0.15, grip: 0.7, roll: 0.6, drag: 0, weight: 1, pitch: 0.5 }, steel: { radius: 0.14, mass: 3, bounce: 0.5, grip: 0.5, roll: 0.3, drag: 0, weight: 1, pitch: 2.2 }, beach: { radius: 0.45, mass: 0.25, bounce: 0.8, grip: 1, roll: 1, drag: 0.7, weight: 0.4, pitch: 1.2 }, marble: { radius: 0.16, mass: 1.5, bounce: 0.45, grip: 0.8, roll: 0.45, drag: 0, weight: 1, pitch: 2 },
}

/** Twelve dark and twenty light panels with soft seams. */
function panels(r: number, dark: boolean) {
  const g0 = new THREE.IcosahedronGeometry(1, 0).getAttribute('position'), pts: THREE.Vector3[] = [], pos: number[] = [], nor: number[] = [], idx: number[] = []
  for (let i = 0; i < g0.count; i++) { const v = new THREE.Vector3().fromBufferAttribute(g0, i); if (!pts.some((q) => q.distanceTo(v) < 1e-3)) pts.push(v) }
  const near = (a: THREE.Vector3, b: THREE.Vector3) => a !== b && a.distanceTo(b) < 1.1, third = (a: THREE.Vector3, b: THREE.Vector3) => a.clone().lerp(b, 1 / 3)
  const panel = (corners: THREE.Vector3[]) => {
    const mid = new THREE.Vector3(); for (const c of corners) mid.add(c); mid.normalize()
    const x = corners[0]!.clone().addScaledVector(mid, -corners[0]!.dot(mid)).normalize(), y = new THREE.Vector3().crossVectors(mid, x), angle = (c: THREE.Vector3) => Math.atan2(c.dot(y), c.dot(x)), n = 5
    corners.sort((a, b) => angle(a) - angle(b))
    const base = pos.length / 3, m = corners.length * n
    for (let k = 0; k <= n; k++) for (let j = 0; j < m; j++) {
      const a = corners[Math.floor(j / n)]!, b = corners[(Math.floor(j / n) + 1) % corners.length]!, edge = a.clone().lerp(b, (j % n) / n).normalize(), t = k === n ? 0.975 : (k / (n - 1)) * 0.93, v = mid.clone().lerp(edge, t).normalize(), low = k === n ? 0.962 : 1
      pos.push(v.x * r * low, v.y * r * low, v.z * r * low); if (k === n) v.addScaledVector(edge.sub(mid), 1.1).normalize(); nor.push(v.x, v.y, v.z)
    }
    for (let k = 0; k < n; k++) for (let j = 0; j < m; j++) { const a = base + k * m + j, b = base + k * m + ((j + 1) % m); idx.push(a, a + m, b + m, a, b + m, b) }
  }
  if (dark) for (const p of pts) panel(pts.filter((q) => near(p, q)).map((q) => third(p, q)))
  else for (let a = 0; a < 12; a++) for (let b = a + 1; b < 12; b++) for (let c = b + 1; c < 12; c++) { const x = pts[a]!, y = pts[b]!, z = pts[c]!; if (near(x, y) && near(y, z) && near(x, z)) panel([third(x, y), third(y, x), third(y, z), third(z, y), third(z, x), third(x, z)]) }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx)
  return g
}
function wedge(s: Sculpt, r: number, from: number, size: number, color: ColorLike, rough: number) { const g = new THREE.SphereGeometry(r, Math.max(3, Math.round(size / 0.17)), 22, from, size); s.geometry(g, { color, rough, shade: 0 }); g.dispose() }

export function drawBall(s: Sculpt, look: BallLook, r: number, main: ColorLike, second: ColorLike) {
  if (look === 'football') { s.ball(r * 0.965, { at: [0, 0, 0], color: '#2a2c34', shade: 0, seg: 20 }); for (const dark of [true, false]) { const g = panels(r, dark); s.geometry(g, { color: dark ? second : main, rough: 0.5, shade: 0 }); g.dispose() } return }
  if (look === 'steel') { s.ball(r, { color: main, metal: 1, rough: 0.12, shade: 0, seg: 36 }); return }
  if (look === 'golf') { s.ball(r, { color: main, rough: 0.35, shade: 0, seg: 28 }); const d = shade(main, -0.22); for (let i = 0; i < 90; i++) { const y = 1 - ((i + 0.5) / 90) * 2, a = i * 2.39996, k = Math.sqrt(1 - y * y), x = Math.cos(a) * k, z = Math.sin(a) * k; s.cylinder(r * 0.075, r * 0.075, r * 0.012, { at: [x * r * 0.994, y * r * 0.994, z * r * 0.994], rot: rotTo(x, y, z), color: d, shade: 0, round: 0, seg: 7 }) } return }
  if (look === 'bowling') { s.ball(r, { color: main, rough: 0.14, shade: 0, seg: 40 }); for (const [x, z] of [[-0.16, 0.12], [0.16, 0.12], [0, -0.24]] as const) { const y = Math.sqrt(1 - x * x - z * z); s.cylinder(r * 0.105, r * 0.105, r * 0.02, { at: [x * r * 0.993, y * r * 0.993, z * r * 0.993], rot: rotTo(x, y, z), color: '#0c0b10', shade: 0, round: 0, seg: 16 }) } return }
  if (look === 'marble') { s.ball(r, { color: main, rough: 0.08, shade: 0, seg: 40 }); return }
  const n = 6, colors = look === 'beach' ? [main, '#ffffff', second, '#ffffff', shade(main, 0.35), '#ffffff'] : [main, main, second, main, main, second]
  for (let i = 0; i < n; i++) wedge(s, r, (i / n) * TAU, TAU / n, colors[i]!, look === 'beach' ? 0.3 : 0.6)
  if (look === 'beach') s.mirror((k) => s.ball([r * 0.2, r * 0.05, r * 0.2], { at: [0, k * r * 0.985, 0], color: '#ffffff', shade: 0, seg: 16 }))
}
