import { THREE } from '@ploot/engine'

// The coin of this game along the way: big boards that swim on the sea and stand on the hills, where the planes fly straight at them.
// Looks only. ctx.signs is explained in the engine guide.

/** Metre of the lap, metres beside its middle (plus is left), how far it is turned to the planes. */
const PLACES = [[250, 52, 0.25], [900, -52, 0.25], [1330, 52, 0.25], [2360, -46, 0.3], [3440, 48, 0.3], [4180, -46, 0.3], [5260, 46, 0.3], [5990, -52, 0.25]], WIDE = 22, DECK = 0.92

export function hangPosters({ signs }, { course }) {
  const drum = new THREE.CapsuleGeometry(1.1, 16, 8, 18).rotateZ(Math.PI / 2), skin = new THREE.MeshStandardMaterial({ color: '#c9862a', roughness: 0.55 }), top = new THREE.BoxGeometry(19, 0.2, 7), deck = new THREE.MeshStandardMaterial({ color: '#4c4e50', roughness: 0.85 })
  for (const [s, side, lean] of PLACES) {
    const at = course.point(s, side, new THREE.Vector3()), low = course.floor(at.x, at.z), sea = low <= 0, sign = signs.board({ at: [at.x, sea ? DECK : low - 0.4, at.z], turn: course.heading(s) + Math.PI + Math.sign(side) * lean, width: WIDE, posts: 3, lit: true }), board = sign.object.children[0] ?? sign.object, print = board.children[0]
    // Seen from hundreds of metres away, the picture and the black box a finger behind it are at the same depth, and the board flickers. So the picture stands off a little and always counts as the nearer one.
    if (print) { print.position.z = 0.05; print.castShadow = false; for (const m of [print.material].flat()) { m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -40 } }
    // Comes and goes with the board, for a creator who wants no signs.
    if (sea) { const float = new THREE.Group(); for (const z of [-3.2, 1.4]) { const m = new THREE.Mesh(drum, skin); m.position.set(0, -0.1 - DECK, z); m.receiveShadow = true; float.add(m) } const m = new THREE.Mesh(top, deck); m.position.set(0, -0.1, -0.9); m.castShadow = m.receiveShadow = true; float.add(m); board.add(float) }
    board.traverse((o) => { o.userData.noBounce = true })
  }
}
