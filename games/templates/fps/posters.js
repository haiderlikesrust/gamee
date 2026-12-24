// Where the coin of this game hangs in the quarter: paper on the walls, a board over the pavement, paint on a container.
// Looks only. Nothing here is cover and nothing stops a bullet. ctx.signs is explained in the engine guide.

const E = Math.PI / 2

export function hangPosters({ signs }) {
  // The board over the pavement on the right, where no traffic light stands before it. It is in the picture behind the menu and in the first seconds of a run.
  signs.board({ at: [4.72, 0.12, 24.6], turn: -0.2, width: 3.4, posts: 2.75 })
  // The empty panels over two shops, one in the street and one in the yard.
  signs.board({ at: [-6.5, 2.98, 39.3], turn: E, width: 2.2, posts: 0, show: 'ticker' }); signs.board({ at: [-22.46, 2.76, 11.36], turn: Math.PI, width: 1.75, posts: 0, show: 'ticker' })
  signs.poster({ at: [-6.6, 1.05, 18.7], turn: E, width: 0.9 }); signs.poster({ at: [-6.6, 1.05, 17.66], turn: E, width: 0.9, design: 2 })
  // Stencilled on the road block.
  signs.mark({ at: [-3, 1.55, -16.12], normal: [0.05, 0, 1], size: 3.4, show: 'ticker', color: '#f1ecdc' })
}
