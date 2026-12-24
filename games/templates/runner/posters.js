// The coin of this game on the islands: its flag at the first camp, and a small board at every camp on the way.
// Looks only. ctx.signs is explained in the engine guide.

export function hangPosters({ signs }) {
  signs.flag({ at: [-1.7, 0, 6.1], turn: Math.PI - 0.2, height: 4.3 })
}

/** Boards for the camps. There are never more than three in sight, so three are enough: the oldest one moves on. */
export function campBoards({ signs }) {
  const boards = [0, 1, 2].map(() => signs.board({ at: [0, -500, 0], width: 1.9, posts: 1.15 }))
  let next = 0
  return (x, y, z, turn) => { const { object } = boards[next++ % 3]; object.position.set(x, y, z); object.rotation.y = turn }
}
