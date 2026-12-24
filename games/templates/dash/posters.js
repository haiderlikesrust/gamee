// The coin of this game over the roofs: lit boards on the houses beside the way, and running light on the
// gantries of the freight yard. The way has no end, so a few signs travel along with it. Looks only.
// ctx.signs is explained in the engine guide.

/** A few signs of one kind. take() puts a free one somewhere, free() of what it gives back lets it go again. */
function pool(signs) {
  const all = signs.map((s) => { s.object.visible = false; return { object: s.object, used: false, free() { this.used = false; this.object.visible = false } } })
  return (x, y, z, turn) => { const s = all.find((a) => !a.used); if (!s) return null; s.used = s.object.visible = true; s.object.position.set(x, y, z); s.object.rotation.y = turn; return s }
}

export function createPosters({ signs }) {
  const board = pool([0, 1, 2].map(() => signs.board({ at: [0, 0, 0], width: 8, posts: 1.6, lit: true }))), band = pool([0, 1].map(() => signs.band({ at: [0, 0, 0], width: 11, height: 0.86, speed: 1.2 })))
  // Painted on the first roof, long as writing on a road is, because it is read from low down. A narrow screen sees no more of the boards than their edge.
  const paint = signs.mark({ at: [0, 0.03, 13], flat: true, turn: Math.PI, size: 5, show: 'ticker', color: '#7f7766' }); paint.object.scale.y = 2.6
  let houses = 0
  return {
    begin() { houses = 0 },
    /** Every third house that is not too low and not too high. k: which side it stands on, x: its wall toward the way. */
    house(h, k, x, top, z) { if (top < -7 || top > 6.5 || houses++ % 3) return; const s = board(x + k * 4, top, z, Math.PI + k * 0.4); if (s) h.parts.push(s) },
    /** On the beam that faces the runner. */
    gantry(b, z) { const s = band(0, 8.9, z - 1.46, Math.PI); if (s) b.copies.push(s) },
  }
}
