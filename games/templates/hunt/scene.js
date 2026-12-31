import { deepWood, loadLand, Rng, THREE, wild, WOOD_LIGHTS } from '@ploot/engine'
import { camped, pitch } from './campsite.js'
import { createBlood } from './blood.js'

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
  await say('Waking the deer', 0.5); const deer = wild(ctx, land, herds); deer.stir.cold = name === 'gold' ? 0.8 : 0.35; await deer.load(['red', 'hind', 'calf', 'boar', 'fox', 'wolf', 'bear'])
  ctx.camera.far = 900; ctx.camera.near = 0.1; ctx.camera.updateProjectionMatrix()
  pitch(ctx, land); const prints = trail(ctx, land), blood = stains(ctx, land)
  return (deer.object.userData.scene = { land, wood, deer, prints, stains: blood, blood: createBlood({ land, blood, deer }), bones: old(land, deer), ground: footing(land) })
}

/** Old bones: a hunt of the pack from years ago, at the edge of six open places on its side of the wood. Always the same ones, and nobody runs into them. */
function old(land, deer) {
  const dice = new Rng(44), all = []; for (const [x, z] of [[-12, 54], [-66, 64], [48, 60], [80, 54], [22, 86], [-84, 6]]) for (let i = 0; i < 30; i++) { const a = dice.range(0, 6.3), r = dice.range(5, 11), bx = x + Math.sin(a) * r, bz = z + Math.cos(a) * r; if (land.near(bx, bz, 1.3).length || land.floor(bx, bz) === 'grass') continue; all.push(deer.rests('red', bx, bz, dice.range(0, 6.3), dice.int(1, 90), dice.chance(0.6) ? dice.range(0.35, 0.8) : 0)); break }
  return { all, /** Off with the blood. */ show(on) { for (const g of all) g.visible = on } }
}
/** Two small halves of a hoof, pressed into the leaves. */
/** Blood on leaves and grass: drops, smears and pools, at most so many, the oldest go first. A pool spreads for a while. Its own dice: the run does not know about it. */
function stains(ctx, land) {
  const MOST = [60, 110, 160][ctx.renderer.quality] ?? 110, S = 128, dice = new Rng(41), px = new Uint8Array(S * 4 * S * 4), blob = (c, x, y, r, sx = 1) => { for (let v = Math.max(0, Math.floor(y - r)); v < Math.min(S, y + r + 1); v++) for (let u = Math.max(0, Math.floor(x - r * sx)); u < Math.min(S, x + r * sx + 1); u++) { const d = Math.hypot((u - x) / sx, v - y) / r, o = (v * S * 4 + c * S + u) * 4; px[o + 3] = Math.max(px[o + 3], Math.round(255 * Math.max(0, Math.min(1, (1 - d) * Math.min(r, 9) * 0.35)))) } }
  // Four pictures side by side: few drops, many drops, a smear, a pool.
  for (const [c, n, wide] of [[0, 11, 30], [1, 46, 50]]) for (let i = 0; i < n; i++) { const a = dice.range(0, 6.3), d = dice.next() ** 1.4 * wide, r = i < 3 ? dice.range(4, 6.5) : 1 + 2.4 * dice.next() ** 2, x = 64 + Math.cos(a) * d, y = 64 + Math.sin(a) * d; blob(c, x, y, r, dice.range(0.7, 1.3)); if (i < 5) for (let k = 0; k < 3; k++) blob(c, x + dice.range(-1, 1) * r, y + dice.range(-1, 1) * r, r * 0.6) }
  for (let i = 0; i < 60; i++) { const u = dice.next(); blob(2, 64 + dice.range(-1, 1) * (5 + 13 * u * (1 - u) * 4), 10 + u * 106, dice.range(2, 9 - 5 * u), 0.8) } for (let i = 0; i < 40; i++) { const a = (i / 40) * 6.283, r = 30 + 10 * Math.sin(a * 3 + 1) + 7 * Math.sin(a * 5) + dice.range(-3, 3); blob(3, 64 + Math.cos(a) * r * 0.55, 64 + Math.sin(a) * r * 0.55, r * 0.55) } for (let i = 0; i < 14; i++) { const a = dice.range(0, 6.3); blob(3, 64 + Math.cos(a) * dice.range(44, 56), 64 + Math.sin(a) * dice.range(44, 56), dice.range(1.5, 4)) }
  const map = new THREE.DataTexture(px, S * 4, S); map.magFilter = THREE.LinearFilter; map.minFilter = THREE.LinearMipmapLinearFilter; map.generateMipmaps = true; map.needsUpdate = true
  const g = new THREE.PlaneGeometry(1, 1, 4, 4).rotateX(-Math.PI / 2), cell = new THREE.InstancedBufferAttribute(new Float32Array(MOST), 1), m = new THREE.MeshStandardMaterial({ color: '#260503', roughness: 0.55, map, alphaTest: 0.42, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -10 }); g.setAttribute('aCell', cell)
  m.onBeforeCompile = (s) => { s.vertexShader = `attribute float aCell; varying vec3 vInk;\n${s.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = vec2((uv.x + aCell) * .25, uv.y); vInk = vec3((modelMatrix * instanceMatrix * vec4(position, 1.)).xz, aCell);')}`
    // Leaves and blades lie over it here and there, and its edge soaks in.
    s.fragmentShader = `varying vec3 vInk; float inkDot(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); } float inkAt(vec2 p){ vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); return mix(mix(inkDot(i), inkDot(i + vec2(1., 0.)), f.x), mix(inkDot(i + vec2(0., 1.)), inkDot(i + 1.), f.x), f.y); }\n${s.fragmentShader.replace('#include <map_fragment>', 'float big = step(1.5, vInk.z) * (vInk.z < 2.5 ? .5 : 1.), leaf = inkAt(vInk.xy * vec2(17., 31.)) * .55 + inkAt(vInk.yx * 63.) * .45, inkA = texture2D(map, vMapUv).a - big * smoothstep(.40, .72, leaf) * .75 - big * (inkAt(vInk.xy * 9.) - .3) * .5; diffuseColor.a = inkA; diffuseColor.rgb *= mix(1.7, .7, smoothstep(.40, .95, inkA)) * (.7 + .6 * inkAt(vInk.xy * 120.));')}` }; m.customProgramCacheKey = () => 'stains'
  const mesh = new THREE.InstancedMesh(g, m, MOST), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), N = new THREE.Vector3(), T = new THREE.Quaternion(), P = new THREE.Vector3(), Z = new THREE.Vector3(), slow = []; mesh.frustumCulled = false; mesh.count = 0; mesh.receiveShadow = true; mesh.userData.noBounce = true; ctx.scene.add(mesh); let n = 0
  const lay = (i, x, z, size, yaw) => { const e = Math.max(0.1, size * 0.3); N.set(land.height(x - e, z) - land.height(x + e, z), 2 * e, land.height(x, z - e) - land.height(x, z + e)).normalize(); T.setFromUnitVectors(Y, N); M.compose(P.set(x, land.height(x, z) + 0.016 + (i % 5) * 0.0012, z), T.multiply(Q.setFromAxisAngle(Y, yaw)), Z.setScalar(size)); mesh.setMatrixAt(i, M); mesh.instanceMatrix.needsUpdate = true }
  return {
    /** The dial: 0 none, 1, 2 more. */ much: 1, clear() { n = 0; mesh.count = 0; slow.length = 0 },
    /** kind: 0 few drops, 1 many, 2 a smear along yaw, 3 a pool. grows: seconds until it has its size. */
    add(x, z, size, kind = 0, yaw = dice.range(0, 6.3), grows = 0) { if (!this.much) return; size *= this.much > 1 ? 1.35 : 1; const i = n++ % MOST; cell.setX(i, kind); cell.needsUpdate = true; for (let k = slow.length - 1; k >= 0; k--) if (slow[k].i === i) slow.splice(k, 1); if (grows) slow.push({ i, x, z, size, yaw, grows, t: 0 }); lay(i, x, z, grows ? size * 0.2 : size, yaw); mesh.count = Math.min(n, MOST) },
    frame(dt) { for (let k = slow.length - 1; k >= 0; k--) { const s = slow[k]; s.t += dt; const u = Math.min(1, s.t / s.grows); lay(s.i, s.x, s.z, s.size * (0.2 + 0.8 * Math.sqrt(u)), s.yaw); if (u >= 1) slow.splice(k, 1) } },
  }
}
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
