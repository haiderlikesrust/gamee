// The coin of this game around the pitch: a band on the edge of the stands and a board over each goal.
// Looks only. ctx.signs is explained in the engine guide.

export function hangPosters({ signs }, arena, out) {
  const w = arena.HW + out, l = arena.HL + out + 1.6, k = 7, path = []
  // Along the stands with cut corners. The front is on the right of the way, so it runs with the clock seen from above.
  for (const [x, z] of [[-w + k, -l], [w - k, -l], [w, -l + k], [w, l - k], [w - k, l], [-w + k, l], [-w, l - k], [-w, -l + k]]) path.push([x, 1.62, z])
  signs.band({ path, closed: true, height: 0.95, speed: 1.1 })
  for (const s of [-1, 1]) signs.board({ at: [0, 6.2, s * (arena.HL + out + 3.4)], turn: s > 0 ? Math.PI : 0, width: 8, posts: 0, show: 'ticker' })
}
