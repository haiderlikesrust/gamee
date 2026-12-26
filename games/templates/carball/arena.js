// The arena as numbers: a box with round corners, a curve between floor and wall and a pocket behind each goal line.
// Cars, ball, camera and picture all ask the same function, so what you see is what you drive on.

export const GOAL = { half: 14, high: 9, deep: 9 }

/** size: 1 is 180 by 120 metres. */
export function createArena(size = 1) {
  const HW = 60 * size, HL = 90 * size, H = 26, R = 24, C = 7, POST = 0.3
  const { half: GW, high: GH, deep: GD } = GOAL
  const put = (n, x, y, z) => { n.x = x; n.y = y; n.z = z }

  /** Metres from p to the nearest wall. n: the direction away from it. */
  function walls(p, n) {
    const ax = Math.abs(p.x), az = Math.abs(p.z), sx = p.x < 0 ? -1 : 1, sz = p.z < 0 ? -1 : 1, a = GW - ax, b = GH - p.y, dz = HL - az
    // In the goal.
    if (dz < 0 && a > -2 && b > -2) {
      let d = p.y; put(n, 0, 1, 0)
      if (a < d) { d = a; put(n, -sx, 0, 0) }
      if (b < d) { d = b; put(n, 0, -1, 0) }
      if (GD + dz < d) { d = GD + dz; put(n, 0, 0, -sz) }
      return d
    }
    // In front of it there is no wall, only the frame.
    if (dz < GH && a > 0 && b > 0) {
      const e = Math.min(a, b), l = Math.sqrt(e * e + dz * dz) || 1e-6, d = l - POST
      if (p.y <= d) { put(n, 0, 1, 0); return p.y }
      if (a < b) put(n, (-sx * a) / l, 0, (-sz * dz) / l); else put(n, 0, -b / l, (-sz * dz) / l)
      return d
    }
    const qx = ax - (HW - R), qz = az - (HL - R)
    let d, nx = 0, nz = 0, c = C
    if (qx > 0 && qz > 0) { const l = Math.sqrt(qx * qx + qz * qz); d = R - l; nx = (-sx * qx) / l; nz = (-sz * qz) / l }
    else if (HW - ax < dz) { d = HW - ax; nx = -sx }
    else { d = dz; nz = -sz; if (p.y < GH) c = curveAt(ax) }
    const low = p.y < H / 2, e = low ? p.y : H - p.y, ny = low ? 1 : -1
    if (d < c && e < c) { const u = c - d, v = c - e, l = Math.sqrt(u * u + v * v); put(n, (nx * u) / l, (ny * v) / l, (nz * u) / l); return c - l }
    if (d < e) { put(n, nx, 0, nz); return d }
    put(n, 0, ny, 0)
    return e
  }
  /** Radius of the curve at the foot of an end wall. It runs out beside the goal. */
  function curveAt(ax) { const k = Math.min(1, Math.max(0, (ax - GW) / 7)); return 0.05 + (C - 0.05) * k * k * (3 - 2 * k) }

  /** Once around at the foot of the wall: places with the direction into the arena, metres walked, and the curve there. mouth: a goal is open here. */
  const around = []
  {
    const line = (x0, z0, x1, z1, nx, nz, cuts) => { for (let i = 0; i < cuts.length - 1; i++) { const t = cuts[i]; around.push({ x: x0 + (x1 - x0) * t, z: z0 + (z1 - z0) * t, nx, nz }) } }
    const bend = (cx, cz, from) => { for (let i = 0; i < 16; i++) { const t = from + (i / 16) * (Math.PI / 2); around.push({ x: cx + Math.cos(t) * R, z: cz + Math.sin(t) * R, nx: -Math.cos(t), nz: -Math.sin(t) }) } }
    const w = HW - R, l = HL - R, end = [0, 0.12]; for (const m of [9, 7, 5.4, 4, 2.8, 1.7, 0.8, 0]) end.push((w - GW - m) / (2 * w))
    const cuts = [...end, ...end.map((t) => 1 - t).reverse()].filter((t) => t >= 0 && t <= 1).sort((a, b) => a - b), side = Array.from({ length: 15 }, (_, i) => i / 14)
    line(w, HL, -w, HL, 0, -1, cuts); bend(-w, l, Math.PI / 2); line(-HW, l, -HW, -l, 1, 0, side); bend(-w, -l, Math.PI)
    line(-w, -HL, w, -HL, 0, 1, cuts); bend(w, -l, Math.PI * 1.5); line(HW, -l, HW, l, -1, 0, side); bend(w, l, 0)
    let s = 0
    around.forEach((p, i) => { const q = around[(i + 1) % around.length]; p.s = s; s += Math.hypot(q.x - p.x, q.z - p.z); p.c = p.nz && Math.abs(p.nz) === 1 ? curveAt(Math.abs(p.x)) : C; p.mouth = Math.abs(p.nz) === 1 && Math.abs((p.x + q.x) / 2) < GW })
    around.length_ = s
  }
  return { HW, HL, H, R, C, GW, GH, GD, walls, curveAt, around, round: around.length_ }
}

/** Where the cars of a side stand at a kick-off: left and right, metres from the middle. The first two have the shortest way. */
const PLACES = [[-26, 38], [26, 38], [-5, 58], [5, 58]]
/** side 0 defends the goal at -z. turn: which of the places is the first one this time. */
export function kickoffPlace(arena, side, i, of, turn = 0) {
  const k = of < 3 ? (turn % 3 === 2 && of === 1 ? 2 : (i + turn) % 2) : i, [x, z] = PLACES[k], f = arena.HL / 90, s = side ? 1 : -1
  // Seen from their own goal both sides stand the same way round.
  const X = x * f * -s, Z = z * f * s
  return { x: X, z: Z, yaw: Math.atan2(-X, -Z) }
}
/** Where a wrecked car comes back. */
export const backPlace = (arena, side, i) => { const s = side ? 1 : -1; return { x: (i % 2 ? 1 : -1) * (30 + (i >> 1) * 8), z: s * (arena.HL - 22), yaw: side ? Math.PI : 0 } }
