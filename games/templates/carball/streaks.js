import { THREE } from '@ploot/engine'

// The air behind something fast: a thin line that glows in the middle, gets wider and is gone after a moment. All lines of
// a match are one mesh. Close to the eye they are nearly gone, or they would lie over the picture like paper.

const STEPS = 22, P = new THREE.Vector3(), Q = new THREE.Vector3(), D = new THREE.Vector3(), S = new THREE.Vector3(), E = new THREE.Vector3()

/** lines: [{ color, wide, grows, life, bright, on(): boolean, at(v): puts the place into v }] */
export function createStreaks(ctx, lines) {
  const n = lines.length * STEPS, pos = new Float32Array(n * 6), info = new Float32Array(n * 8), tint = new Float32Array(n * 6), idx = []
  for (let l = 0; l < lines.length; l++) for (let i = 0; i < STEPS - 1; i++) { const a = (l * STEPS + i) * 2; idx.push(a, a + 1, a + 3, a, a + 3, a + 2) }
  const g = new THREE.BufferGeometry(), put = (name, a, size) => g.setAttribute(name, new THREE.BufferAttribute(a, size).setUsage(THREE.DynamicDrawUsage))
  put('position', pos, 3); put('aInfo', info, 4); put('aTint', tint, 3); g.setIndex(idx)
  const m = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false })
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aInfo; attribute vec3 aTint; varying vec4 vInfo; varying vec3 vTint, vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvInfo = aInfo; vTint = aTint; vAt = position;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vInfo; varying vec3 vTint, vAt;').replace('#include <map_fragment>', `
      // x: across, -1 to 1. y: age, 0 to 1. z: metres along. w: how bright.
      float across = vInfo.x * vInfo.x, soft = exp(-across * 5.) * (1. - across), core = exp(-across * 60.) * (1. - vInfo.y) * (1. - vInfo.y);
      float torn = .62 + .38 * sin(vInfo.z * 1.9 + sin(vInfo.z * .7) * 2.), far = smoothstep(3., 13., distance(cameraPosition, vAt));
      diffuseColor.rgb = (vTint * soft * .5 * torn + mix(vTint, vec3(1.), .6) * core * .9) * pow(1. - vInfo.y, 1.6) * smoothstep(0., .06, vInfo.y) * vInfo.w * far;`)
  }
  m.customProgramCacheKey = () => 'streaks'
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 9; mesh.userData.noBounce = true; mesh.visible = false; ctx.scene.add(mesh)
  // Drawn once while the cars still wait: the first full speed should not be the moment in which the picture stands still.
  let warm = 8
  const all = lines.map((o) => ({ o, at: new Float32Array(STEPS * 3), when: new Float32Array(STEPS).fill(-9), way: new Float32Array(STEPS), have: 0, was: false }))
  return {
    /** Once a picture. */
    frame() {
      const now = ctx.time.real, eye = ctx.camera.position; let any = false
      all.forEach((k, l) => {
        const { o } = k, on = o.on()
        if (on) {
          o.at(P); if (!k.was) k.have = 0
          const gone = k.have ? Math.hypot(P.x - k.at[0], P.y - k.at[1], P.z - k.at[2]) : 0; if (gone > 9) k.have = 0
          // A new corner every third of a metre, the first one always is where the car is now.
          if (!k.have || Math.hypot(P.x - k.at[3], P.y - k.at[4], P.z - k.at[5]) > 0.9 || k.have < 2) { k.at.copyWithin(3, 0, (STEPS - 1) * 3); k.when.copyWithin(1, 0, STEPS - 1); k.way.copyWithin(1, 0, STEPS - 1); k.have = Math.min(STEPS, k.have + 1) }
          k.at[0] = P.x; k.at[1] = P.y; k.at[2] = P.z; k.when[0] = now; k.way[0] = (k.have > 1 ? k.way[1] : 0) + Math.hypot(P.x - k.at[3], P.y - k.at[4], P.z - k.at[5])
        }
        k.was = on
        if (!k.have || now - k.when[0] > o.life) { for (let i = 0; i < STEPS * 2; i++) info[(l * STEPS * 2 + i) * 4 + 3] = 0; k.have = on ? k.have : 0; if (!on) return }
        any = true; const c = o.color()
        for (let i = 0; i < STEPS; i++) {
          const j = Math.min(i, k.have - 1), a = Math.max(0, j - 1), b = Math.min(k.have - 1, j + 1), age = Math.min(1, (now - k.when[j]) / o.life), v = (l * STEPS + i) * 2
          Q.fromArray(k.at, j * 3); D.set(k.at[b * 3] - k.at[a * 3], k.at[b * 3 + 1] - k.at[a * 3 + 1], k.at[b * 3 + 2] - k.at[a * 3 + 2]); S.crossVectors(D, E.copy(eye).sub(Q)); const w = (o.wide + o.grows * age) / (S.length() || 1)
          for (const e of [0, 1]) { const s = e ? 1 : -1, q = v + e; pos[q * 3] = Q.x + S.x * w * s; pos[q * 3 + 1] = Q.y + S.y * w * s; pos[q * 3 + 2] = Q.z + S.z * w * s; info[q * 4] = s; info[q * 4 + 1] = i < k.have ? age : 1; info[q * 4 + 2] = k.way[j]; info[q * 4 + 3] = o.bright; tint[q * 3] = c.r; tint[q * 3 + 1] = c.g; tint[q * 3 + 2] = c.b }
        }
      })
      mesh.visible = any || --warm > 0; if (any) for (const x of ['position', 'aInfo', 'aTint']) g.attributes[x].needsUpdate = true
    },
    dispose() { mesh.removeFromParent(); g.dispose(); m.dispose() },
  }
}
