import * as THREE from 'three'

// While a level is made, the loading screen asks after every step for the shaders of
// what is there so far, and the graphics card builds them on the side. three.js then
// goes through everything again each time, also what it has long asked for. On a slow
// computer that alone took two seconds, so only what is new is handed on.

/** What decides, besides the material, which shader an object gets. */
const kind = (o: THREE.Object3D) => {
  const m = o as THREE.InstancedMesh & THREE.SkinnedMesh & THREE.BatchedMesh, a = m.geometry?.attributes ?? {}
  return `${m.isInstancedMesh ? (m.instanceColor ? 2 : 1) : 0}${m.isSkinnedMesh ? 1 : 0}${m.isBatchedMesh ? 1 : 0}${'tangent' in a ? 1 : 0}${(a.color as THREE.BufferAttribute | undefined)?.itemSize ?? 0}${m.geometry && Object.keys(m.geometry.morphAttributes).length}${m.receiveShadow ? 1 : 0}`
}

export class Ahead {
  private asked = new WeakMap<THREE.Material, Map<string, number>>(); private light = ''

  /** Asks for the shaders of everything that is new since the last time. Leaves nothing behind but shaders: compile() before the first picture still looks at all of it. */
  go(r: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    // Another light, sky or fog changes every shader.
    let light = `${scene.environment?.uuid} ${scene.fog?.constructor.name}`; scene.traverseVisible((o) => { const l = o as THREE.Light; if (l.isLight) light += ` ${l.type}${l.castShadow ? 1 : 0}` })
    if (light !== this.light) { this.light = light; this.asked = new WeakMap() }
    const list: THREE.Object3D[] = [], told: [Map<string, number>, string, THREE.Material][] = []
    scene.traverse((o) => {
      const of = (o as THREE.Mesh).material; if (!of) return
      let fresh = false; const k = kind(o)
      for (const m of Array.isArray(of) ? of : [of]) { let was = this.asked.get(m); if (!was) this.asked.set(m, (was = new Map())); if (was.get(k) !== m.version) { fresh = true; was.set(k, m.version); told.push([was, k, m]) } }
      if (fresh) list.push(o)
    })
    if (!list.length) return
    r.compile({ traverse: (f: (o: THREE.Object3D) => void) => list.forEach(f), traverseVisible() {} } as unknown as THREE.Object3D, camera, scene)
    // Glass is asked for from both sides, and that counts its version up.
    for (const [was, k, m] of told) was.set(k, m.version)
  }
}
