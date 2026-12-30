import { THREE } from '@ploot/engine'

// The coin of this game out at sea: big boards that swim beside the course, where the boats run straight at them.
// Looks only. ctx.signs is explained in the engine guide.

/** Metre of the lap, metres beside its middle (plus is left), how far it is turned to the boats. The buoys stand at 20 metres, so these are clear of them. */
const PLACES = [[330, -38, 0.3], [800, -38, 0.3], [2130, 38, 0.3], [2890, -38, 0.3]], WIDE = 13, DECK = 0.92

export function hangPosters({ signs }, { course }) {
  const drum = new THREE.CapsuleGeometry(0.7, 7.4, 8, 18).rotateZ(Math.PI / 2), skin = new THREE.MeshStandardMaterial({ color: '#c9862a', roughness: 0.55 }), top = new THREE.BoxGeometry(9.8, 0.18, 4.6), deck = new THREE.MeshStandardMaterial({ color: '#4c4e50', roughness: 0.85 })
  for (const [s, side, lean] of PLACES) {
    const at = course.point(s, side, new THREE.Vector3()), sign = signs.board({ at: [at.x, DECK, at.z], turn: course.heading(s) + Math.PI + Math.sign(side) * lean, width: WIDE, posts: 2, lit: true }), float = new THREE.Group()
    for (const z of [-2.1, 0.9]) { const m = new THREE.Mesh(drum, skin); m.position.set(0, 0.1 - DECK, z); m.receiveShadow = true; float.add(m) }
    const m = new THREE.Mesh(top, deck); m.position.set(0, -0.09, -0.6); m.castShadow = m.receiveShadow = true; float.add(m)
    // Comes and goes with the board, for a creator who wants no signs.
    const board = sign.object.children[0] ?? sign.object, print = board.children[0]
    // Seen from hundreds of metres away, the picture and the black box a finger behind it are at the same depth, and the board flickers. So the picture stands off a little and always counts as the nearer one.
    if (print) { print.position.z = 0.05; print.castShadow = false; for (const m of [print.material].flat()) { m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -40 } }
    board.add(float); board.traverse((o) => { o.userData.noBounce = true })
  }
}
