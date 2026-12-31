// The coin of this game in the wood: a flag at the camp where the hunt begins and boards along the way, as a hunting ground has them.
// Looks only. Nothing here is cover and nothing stops a bullet. ctx.signs is explained in the engine guide.

export function hangPosters({ signs }, { land }) {
  const on = (x, z) => [x, land.height(x, z) - 0.06, z], boards = []
  const board = (x, z, turn, width, posts) => boards.push({ x, z, s: Math.sin(turn), c: Math.cos(turn), half: width / 2 + 0.7, sign: signs.board({ at: on(x, z), turn, width, posts }) })
  signs.flag({ at: on(3.4, -47.2), turn: Math.PI + 0.25, height: 4.2 })
  board(9.9, -44.6, Math.PI + 0.35, 1.7, 0.95)
  // Beside the big clearing: it is in the picture behind the menu.
  board(-6.4, 10.4, Math.PI - 0.25, 1.5, 0.9)
  return {
    /** Whoever walks past a board has it between himself and the camera for a moment, and it would fill the picture. It is not drawn as long as it stands there. */
    clear(eye, man) { for (const b of boards) b.sign.object.visible = !between(b, eye, man) },
  }
}

/** b: x, z, s and c are the way it faces, half is half its width and a little more. */
export function between(b, eye, man) {
  const p = (eye.x - b.x) * b.s + (eye.z - b.z) * b.c, q = (man.x - b.x) * b.s + (man.z - b.z) * b.c
  if (p * q > 0 || p === q) return false
  const k = p / (p - q), x = eye.x + (man.x - eye.x) * k - b.x, z = eye.z + (man.z - eye.z) * k - b.z
  return Math.abs(x * b.c - z * b.s) < b.half
}
