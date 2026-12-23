import { THREE, loadTexture, surface } from '@coinop/engine'

// Swaps the painted pictures behind the engine's surface names for photographs.
// After photos() everything drawn with surface 'rock', 'planks', 'roof' and so on
// looks like the real thing. The colour you ask for stays the average colour.

const PICTURES = {
  // name: picture, metres per repeat, strength of the picture, depth of the relief
  rock: ['surface/rock-c', 5, 1, 0.07],
  dungeon: ['surface-scan/stone-wall-c', 3.2, 1, 0.07],
  cobble: ['surface-scan/cobble-c', 3, 1, 0.05],
  planks: ['surface/planks-c', 2.2, 1, 0.05],
  wood: ['surface-scan/wood-floor-c', 2.4, 1, 0.04],
  bark: ['surface/bark-c', 1.6, 1, 0.07],
  roof: ['surface/roof-tile-c', 2.6, 1, 0.07],
  plaster: ['surface-scan/plaster-stone-c', 3.4, 0.8, 0.03],
  fabric: ['surface/canvas-c', 1.6, 0.9, 0.02],
  metal: ['surface/steel-c', 2, 0.7, 0.02],
  rust: ['surface/metal-rusted-c', 2, 0.9, 0.03],
  dirt: ['surface/dirt-c', 3.5, 1, 0.05],
}
export const picture = (name) => loadTexture(`/game-assets/real/${name}.webp`)
const DULL = { value: new THREE.Color(0.02, 0.02, 0.025) }

// The engine takes the relief from the sharp picture. In a photograph every grain then
// throws light its own way, which looks like static from above. A blurred copy keeps
// the stones and drops the grain. Where the shader has changed, nothing is replaced.
const RELIEF = [
  ['float gDetail = 1.;', 'float gDetail = 1.; float gRelief = 1.;'],
  ['gDetail = dot(d, vec3(.333));', 'gDetail = dot(d, vec3(.333)); gRelief = dot(texture2D(tDetail, q.zy, 2.6).rgb * w.x + texture2D(tDetail, q.xz, 2.6).rgb * w.y + texture2D(tDetail, q.xy, 2.6).rgb * w.z, vec3(.333)) / max(dot(mean, vec3(.333)), .02);'],
  ['dFdx(gDetail) * r1 + dFdy(gDetail) * r2', 'dFdx(gRelief) * r1 + dFdy(gRelief) * r2'],
]

/** Call once in setup, before anything is drawn. */
export function photos() {
  for (const [name, [file, metres, strength, relief]] of Object.entries(PICTURES)) {
    const m = surface(name), before = m.onBeforeCompile, key = m.customProgramCacheKey, photo = picture(file)
    m.onBeforeCompile = (s, r) => {
      before.call(m, s, r)
      const shown = { value: s.uniforms.tDetail.value }, use = () => { if (photo.image) shown.value = photo; else setTimeout(use, 60) }
      use()
      Object.assign(s.uniforms, { tDetail: shown, uTile: { value: 1 / metres }, uDetail: { value: strength }, uBump: { value: relief }, uRim: DULL })
      if (RELIEF.every(([a]) => s.fragmentShader.includes(a))) for (const [a, b] of RELIEF) s.fragmentShader = s.fragmentShader.replace(a, b)
    }
    // Surfaces that keep their painted picture must not share this shader.
    m.customProgramCacheKey = () => `${key.call(m)}photo`
  }
  // Without the bright edge of the clay look.
  for (const name of ['plain', 'leaf']) { const m = surface(name), before = m.onBeforeCompile; m.onBeforeCompile = (s, r) => { before.call(m, s, r); s.uniforms.uRim = DULL } }
}
