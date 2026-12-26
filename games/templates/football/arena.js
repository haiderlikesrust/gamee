// The pitch as numbers: a box with round corners, boards that never let the ball out, and a goal let into each end.
// Ball, figures, computers and picture all ask here, so what you see is what the ball hits.

export const GOAL = { half: 2.9, high: 2.3, deep: 1.7, post: 0.07 }
/** How high the boards are. Above them hangs a net you hardly see: the ball always comes back. */
export const BOARD = 1.05

/** size: 1 is 46 by 29 metres. */
export function createArena(size = 1) {
  const HL = 23 * size, HW = 14.5 * size, H = 13, R = 5.5, { half: GW, high: GH, deep: GD, post: POST } = GOAL
  const put = (n, x, y, z) => { n.x = x; n.y = y; n.z = z }

  /** Metres from p to the nearest wall. n: the direction away from it. It knows nothing but the place: the ball is played again from the past. */
  function walls(p, n) {
    const ax = Math.abs(p.x), az = Math.abs(p.z), sx = p.x < 0 ? -1 : 1, sz = p.z < 0 ? -1 : 1, a = GW - ax, b = GH - p.y, dz = HL - az
    // Over the line between the posts: cords all around. Whoever comes through the boards beside them is not in the goal.
    if (dz < 0 && Math.min(a, b) > Math.max(-0.25, dz)) {
      let d = p.y; put(n, 0, 1, 0)
      if (a < d) { d = a; put(n, -sx, 0, 0) }
      if (b < d) { d = b; put(n, 0, -1, 0) }
      if (GD + dz < d) { d = GD + dz; put(n, 0, 0, -sz) }
      return d
    }
    // In front of it there is no wall, only posts and bar.
    if (dz < GH && a > 0 && b > 0) {
      const e = Math.min(a, b), l = Math.sqrt(e * e + dz * dz) || 1e-6, d = l - POST
      if (p.y <= d) { put(n, 0, 1, 0); return p.y }
      if (a < b) put(n, (-sx * a) / l, 0, (-sz * dz) / l); else put(n, 0, -b / l, (-sz * dz) / l)
      return d
    }
    const qx = ax - (HW - R), qz = az - (HL - R)
    let d, nx = 0, nz = 0
    if (qx > 0 && qz > 0) { const l = Math.sqrt(qx * qx + qz * qz); d = R - l; nx = (-sx * qx) / l; nz = (-sz * qz) / l }
    else if (HW - ax < dz) { d = HW - ax; nx = -sx } else { d = dz; nz = -sz }
    if (p.y < d && p.y < H - p.y) { put(n, 0, 1, 0); return p.y }
    if (H - p.y < d) { put(n, 0, -1, 0); return H - p.y }
    put(n, nx, 0, nz)
    return d
  }
  /** Keeps somebody on the pitch, r metres away from the boards. o has x and z. Gives back whether he had to give way. */
  function inside(o, r = 0.35) {
    const ax = Math.abs(o.x), az = Math.abs(o.z), sx = o.x < 0 ? -1 : 1, sz = o.z < 0 ? -1 : 1, qx = ax - (HW - R), qz = az - (HL - R)
    if (qx > 0 && qz > 0) { const l = Math.hypot(qx, qz); if (l <= R - r) return false; o.x = sx * (HW - R + (qx / l) * (R - r)); o.z = sz * (HL - R + (qz / l) * (R - r)); return true }
    let hit = false
    if (ax > HW - r) { o.x = sx * (HW - r); hit = true }
    if (az > HL - r) { o.z = sz * (HL - r); hit = true }
    return hit
  }

  /** Once around at the foot of the boards: places with the direction onto the pitch and metres walked. mouth: a goal is open here. */
  const around = []
  {
    const line = (x0, z0, x1, z1, nx, nz, cuts) => { for (let i = 0; i < cuts.length - 1; i++) { const t = cuts[i]; around.push({ x: x0 + (x1 - x0) * t, z: z0 + (z1 - z0) * t, nx, nz }) } }
    const bend = (cx, cz, from) => { for (let i = 0; i < 12; i++) { const t = from + (i / 12) * (Math.PI / 2); around.push({ x: cx + Math.cos(t) * R, z: cz + Math.sin(t) * R, nx: -Math.cos(t), nz: -Math.sin(t) }) } }
    const w = HW - R, l = HL - R, m = (w - GW) / (2 * w), end = [0, m / 2, m, 1 - m, 1 - m / 2, 1], side = Array.from({ length: 9 }, (_, i) => i / 8)
    line(w, HL, -w, HL, 0, -1, end); bend(-w, l, Math.PI / 2); line(-HW, l, -HW, -l, 1, 0, side); bend(-w, -l, Math.PI)
    line(-w, -HL, w, -HL, 0, 1, end); bend(w, -l, Math.PI * 1.5); line(HW, -l, HW, l, -1, 0, side); bend(w, l, 0)
    let s = 0
    around.forEach((p, i) => { const q = around[(i + 1) % around.length]; p.s = s; s += Math.hypot(q.x - p.x, q.z - p.z); p.mouth = Math.abs(p.nz) === 1 && Math.abs((p.x + q.x) / 2) < GW })
    around.long = s
  }
  return { HW, HL, H, R, GW, GH, GD, POST, walls, inside, around, round: around.long }
}

/** Which way a side plays: 1 towards +z. Side 0 keeps the goal at -z. */
export const way = (side) => (side ? -1 : 1)

/** Where everybody stands when it begins. first: this side has the ball. Seen from their own goal both sides stand the same way round. */
export function kickoffPlace(arena, side, i, first) {
  const f = arena.HL / 26, s = way(side)
  const [x, z] = [[0, -24.6], [0, -13], [-6.5, first ? -4.2 : -7.4], [6.5, first ? -4.2 : -7.4], first ? [0, -0.62] : [0, -6.6]][i]
  const X = x * f * s, Z = (i === 4 && first ? z : z * f) * s
  return { x: X, z: Z, yaw: Math.atan2(-X * 0.4, -Z || s) }
}
