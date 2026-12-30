import { THREE } from '@ploot/engine'

// The coin of this game beside the road, on the flat land where the bikes are fast: behind the start and before the line.
// Looks only. ctx.signs is explained in the engine guide.

/** Metre of the lap, metres behind the rail on the right, how far it is turned to the road. Between the rail and the line of poles, or a pole stands in front of the words. These three are seen without a pole in front of them from 110 metres on. */
const PLACES = [[153, 4.9, 0.26], [300, 4.9, 0.26], [6258, 4.9, 0.26]], WIDE = 7.4

export function hangPosters({ signs }, { course, land }) {
  for (const [s, far, lean] of PLACES) {
    const right = course.faceR[Math.floor(s / course.step) % course.count] + far, yaw = course.heading(s), road = course.point(s, 0, new THREE.Vector3()), x = road.x - Math.cos(yaw) * right, z = road.z + Math.sin(yaw) * right, ground = land.height(x, z) - 0.3
    // The legs are as long as the slope asks for, so every board stands clear of the rail.
    const sign = signs.board({ at: [x, ground, z], turn: yaw + Math.PI - lean, width: WIDE, posts: Math.max(2.4, road.y + 1.7 - ground) })
    // Seen from hundreds of metres away, the picture and the black box a finger behind it are at the same depth, and the board flickers. So the picture stands off a little and always counts as the nearer one.
    const print = (sign.object.children[0] ?? sign.object).children[0]
    if (print) { print.position.z = 0.05; print.castShadow = false; for (const m of [print.material].flat()) { m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -40 } }
  }
}
