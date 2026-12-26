// The coin of this game around the pitch: running light on the edge of the stands and two boards over the goals.
// Looks only. ctx.signs is explained in the engine guide.

export function hangPosters({ signs }, arena, out) {
  const w = arena.HW + out, l = arena.HL + out, k = 24, path = []
  // Along the stands with cut corners. The front is on the right of the way, so it runs with the clock seen from above.
  for (const [x, z] of [[-w + k, -l], [w - k, -l], [w, -l + k], [w, l - k], [w - k, l], [-w + k, l], [-w, l - k], [-w, -l + k]]) path.push([x, 0, z])
  signs.band({ path: path.map(([x, , z]) => [x, 4.1, z]), closed: true, height: 1.5, speed: 2.2 })
  for (const s of [-1, 1]) signs.board({ at: [0, 15.5, s * (arena.HL + 2.4)], turn: s > 0 ? Math.PI : 0, width: 14, posts: 0, show: 'ticker' })
}
