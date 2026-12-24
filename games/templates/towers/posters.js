import { GATE, height } from './map.js'

// The coin of this game in the valley: a board beside the gate, one at the stream, the banners of the gate, and a flag at the watch post.
// Looks only, and on ground where no tower can stand. ctx.signs is explained in the engine guide.

export function hangPosters({ signs }, wall, foot) {
  // They lean back, because the view comes from high above. An upright phone looks from the gate and sees the one at the stream.
  for (const [x, z, turn] of [[20.6, -3.6, 0], [-19.2, -1.4, 1]]) { const { object } = signs.board({ at: [x, height(x, z), z], width: 4.2, posts: 0.7 }); object.rotation.set(-0.6, turn, 0, 'YXZ') }
  for (const q of [-2.75, 2.75]) signs.mark({ at: [wall - 1.57, foot + 3.75, GATE.z + q], turn: -Math.PI / 2, size: 0.84 })
  signs.flag({ at: [-11.6, height(-11.6, -12.8), -12.8], turn: 0.75, height: 7 })
}
