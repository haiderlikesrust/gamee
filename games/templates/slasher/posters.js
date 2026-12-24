import { COURTS, GATES } from './level.js'

// The coin of this game in the ruin: flags of the clan that came here before you, and its sign cut into the floor.
// Looks only. ctx.signs is explained in the engine guide.

export function hangPosters({ signs }) {
  // Two flags beside each gate. They stand behind the wall, so no fight ends at a pole.
  for (const [i, [x, z]] of GATES.entries()) for (const k of [-1, 1]) signs.flag({ at: [x + k * 6.6, 0, z - 1.6], turn: Math.PI + k * 0.2, height: 6.8 })
  signs.mark({ at: [COURTS[1].at[0], 0.05, COURTS[1].at[1]], flat: true, turn: Math.PI, size: 5 })
}
