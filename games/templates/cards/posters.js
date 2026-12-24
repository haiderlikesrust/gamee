// The coin of this game in the inn: a poster on the wall, over the shoulder of whoever sits there, and its ticker burnt
// into the table between the two rows, on the side where cards come last. Looks only. ctx.signs is explained in the engine guide.

export function hangPosters({ signs }) {
  signs.poster({ at: [-5.55, 5, -15.95], width: 2.7 })
  signs.mark({ at: [-2.35, 0.006, 0.05], flat: true, size: 1.15, show: 'ticker', color: '#160a05' })
}
