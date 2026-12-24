// The coin of this game around the course: on the gate over the start, as running light on the stands,
// and on boards where the road bends. Looks only. ctx.signs is explained in the engine guide.

const BACK = Math.PI

export function hangPosters({ signs }, track, land) {
  const { main } = track
  /** A place beside the road, side in metres to the left. The front looks at who comes. */
  const by = (key, side, up = 0) => { const s = track.s(key), p = main.point(s, 0), yaw = main.heading(s); return { at: [p.x + Math.cos(yaw) * side, p.y + up, p.z - Math.sin(yaw) * side], yaw } }
  // In front of the wave on the gate, which stands out by 0.46.
  { const { at, yaw } = by(0, 0, 5.62); signs.board({ at: [at[0] - Math.sin(yaw) * 0.48, at[1], at[2] - Math.cos(yaw) * 0.48], turn: yaw + BACK, width: 7.4, posts: 0, show: 'ticker' }) }
  // Along the front edge of the three roofs. One picture for all of them.
  for (const key of [0.35, 0.85, 1.35]) { const { at, yaw } = by(key, -15.5 + 3.75, 4.35); signs.band({ at, turn: yaw + BACK / 2, width: 17.6, height: 0.85, speed: 1.6 }) }
  // The posts are as long as the slope asks for, so every board stands clear of the rail.
  for (const [key, side, lean, up] of [[2.75, 13.5, 0.35, 1.9], [15.3, 14, 0.3, 1.9], [23.2, -13, -0.3, 3.6]]) {
    const { at, yaw } = by(key, side), ground = land.height(at[0], at[2]) - 0.4
    signs.board({ at: [at[0], ground, at[2]], turn: yaw + BACK + lean, width: 8, posts: Math.max(2.6, at[1] + up - ground) })
  }
}
