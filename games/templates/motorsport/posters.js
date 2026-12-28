import { THREE } from '@ploot/engine'

// The coin of this game beside the road, on the flat land where the cars are fast: behind the start and before the line.
// Looks only. ctx.signs is explained in the engine guide.

/** Metre of the lap, metres behind the rail on the right, how far it is turned to the road. */
const PLACES = [[105, 9, 0.3], [262, 10, 0.3], [6215, 9, 0.3]]

export function hangPosters({ signs }, { course, land }) {
  for (const [s, far, lean] of PLACES) {
    const right = course.faceR[Math.floor(s / course.step) % course.count] + far, yaw = course.heading(s), road = course.point(s, 0, new THREE.Vector3()), x = road.x - Math.cos(yaw) * right, z = road.z + Math.sin(yaw) * right, ground = land.height(x, z) - 0.3
    // The legs are as long as the slope asks for, so every board stands clear of the rail.
    signs.board({ at: [x, ground, z], turn: yaw + Math.PI - lean, width: 8, posts: Math.max(2.4, road.y + 1.7 - ground) })
  }
}
