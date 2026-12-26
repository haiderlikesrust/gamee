// Where the coin of this game hangs on the island: on the wings of the aircraft, on the supply crates, on a flag on
// Signal Hill, on walls and containers. Looks only: nothing here is cover and nothing stops a bullet. ctx.signs is
// explained in the engine guide.

const E = Math.PI / 2, NONE = { aircraft() {}, crate() {} }

/** In setup, after the houses stand. What comes back dresses the things that are made anew for every match. */
export function hangPosters({ signs }, height) {
  if (!signs) return NONE
  const on = (x, z, up = 0) => [x, height(x, z) + up, z]
  // Beside the road into Saltmere, in the picture behind the menu.
  signs.board({ at: on(-57.4, 72.4, -0.1), turn: 0.62, width: 4.6, posts: 1.9 })
  // Paper on the walls around the square, and a long board on the wall of the quay.
  signs.poster({ at: on(-59.92, 31.54, 1.35), width: 0.86 }); signs.poster({ at: on(-67.9, 20.3, 1.2), turn: E, width: 1.1, design: 2 })
  signs.board({ at: on(160, 5.06, 3.5), width: 4.4, posts: 0, show: 'ticker' })
  signs.flag({ at: on(18.6, -24.4), height: 7 })
  // One pair of marks for the aircraft, two for each crate. They are hung on whatever flies in this match.
  const loose = (o) => { const s = signs.mark({ at: [0, -500, 0], ...o }); return s.object }
  const wings = [loose({ size: 3.1, flat: true, turn: Math.PI }), loose({ size: 5, flat: true, turn: Math.PI, show: 'ticker', color: '#20262a' })], sides = [0, 1].map(() => [loose({ size: 0.72 }), loose({ size: 0.72, turn: Math.PI })])
  return {
    aircraft(object) { wings.forEach((w, i) => { w.position.set(i ? -7.9 : 7.9, 2.42, 1.5); object.add(w) }) },
    crate(object, i) { sides[i]?.forEach((s, k) => { s.position.set(0, 0.7, k ? -0.65 : 0.65); object.add(s) }) },
  }
}
