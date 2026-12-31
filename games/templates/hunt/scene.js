import { deepWood, loadLand, THREE, wild, WOOD_LIGHTS } from '@ploot/engine'
import { camped, pitch } from './campsite.js'

// The wood: land, trees, undergrowth and light, all from the engine, and what a hunt adds to it: logs one steps on, and the
// prints of a struck stag in the leaves.

export const LAND_FILE = '/game-assets/real/wild/wood.land'
const LIGHTS = Object.keys(WOOD_LIGHTS), PRINTS = 160

/** Height of the ground with the trunks that lie on it, for feet. */
export function footing(land) {
  const cells = new Map(), key = (i, j) => i * 4096 + j
  for (const p of land.plants) if (p.kind === 'log') { const long = 4.6 * p.size, r = 0.135 * p.size, ex = Math.sin(p.turn), ez = Math.cos(p.turn), l = { x: p.x - (ex * long) / 2, z: p.z - (ez * long) / 2, ex, ez, long, r }; for (let k = 0; k <= long; k += 0.8) for (const [a, b] of [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) { const c = key(Math.floor(l.x + ex * k + a) + 2048, Math.floor(l.z + ez * k + b) + 2048), q = cells.get(c); if (!q) cells.set(c, [l]); else if (!q.includes(l)) q.push(l) } }
  return (x, z) => {
    let y = land.height(x, z); const list = cells.get(key(Math.floor(x) + 2048, Math.floor(z) + 2048)); if (!list) return y; const y0 = y
    for (const l of list) { const dx = x - l.x, dz = z - l.z, u = dx * l.ex + dz * l.ez; if (u < 0 || u > l.long) continue; const d = Math.abs(dx * l.ez - dz * l.ex); if (d < l.r) y = Math.max(y, y0 + l.r + Math.sqrt(l.r * l.r - d * d)) } return y
  }
}

export async function createScene(ctx, herds, say, { light = 0 } = {}) {
  await say('Walking into the wood', 0.06); const land = camped(await loadLand({ url: LAND_FILE })), name = LIGHTS[light] ?? 'gold'
  await say('Growing the trees', 0.14); const wood = await deepWood(ctx, land, { light: name, far: true }); ctx.renderer.setQuality(ctx.renderer.quality); ctx.renderer.begin?.(ctx.scene, ctx.camera)
  await say('Waking the deer', 0.5); const deer = wild(ctx, land, herds); deer.stir.cold = name === 'gold' ? 0.8 : 0.35; await deer.load(['red', 'hind', 'calf', 'boar', 'fox', 'wolf'])
  ctx.camera.far = 900; ctx.camera.near = 0.1; ctx.camera.updateProjectionMatrix()
  pitch(ctx, land); const prints = trail(ctx, land)
  return { land, wood, deer, prints, ground: footing(land) }
}

/** Two small halves of a hoof, pressed into the leaves. */
function trail(ctx, land) {
  const half = (side) => { const s = new THREE.Shape(); s.moveTo(side * 0.004, -0.045); s.bezierCurveTo(side * 0.05, -0.05, side * 0.05, 0.02, side * 0.012, 0.062); s.bezierCurveTo(side * 0.004, 0.03, side * 0.004, 0, side * 0.004, -0.045); return s }
  const g = new THREE.ShapeGeometry([half(1), half(-1)], 5).rotateX(Math.PI / 2), m = new THREE.MeshStandardMaterial({ color: '#17100b', roughness: 0.95, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }), mesh = new THREE.InstancedMesh(g, m, PRINTS), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), N = new THREE.Vector3(), T = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(1.35, 1, 1.35)
  mesh.frustumCulled = false; mesh.count = 0; mesh.castShadow = false; mesh.receiveShadow = true; mesh.userData.noBounce = true; ctx.scene.add(mesh); let n = 0
  return {
    clear() { n = 0; mesh.count = 0 },
    /** Four hoofs around one place of the way. */
    add(x, z, yaw) { for (const [a, b] of [[0.13, 0.1], [-0.13, 0.45], [0.1, 0.8], [-0.12, -0.35]]) { const px = x + Math.cos(yaw) * a + Math.sin(yaw) * b, pz = z - Math.sin(yaw) * a + Math.cos(yaw) * b; N.set(land.height(px - 0.1, pz) - land.height(px + 0.1, pz), 0.2, land.height(px, pz - 0.1) - land.height(px, pz + 0.1)).normalize(); T.setFromUnitVectors(Y, N); M.compose(P.set(px, land.height(px, pz) + 0.022, pz), T.multiply(Q.setFromAxisAngle(Y, yaw)), S); mesh.setMatrixAt(n % PRINTS, M); n++ } mesh.count = Math.min(n, PRINTS); mesh.instanceMatrix.needsUpdate = true },
  }
}
