import { angleDelta, clamp, lerp, smooth, THREE } from '@coinop/engine'

// The course: a banked ribbon through a list of points, short cuts that leave
// and rejoin it, a bridge with a gap, boost pads and item rows. Everything here
// is data and maths. The pictures are made in roadwork.js and scenery.js.
//
// "s" is metres along the course from the start line. "side" is metres from the
// middle of the road, left is positive. "key" is a place written as a point
// number: 3.5 is half way between POINTS[3] and POINTS[4].

/** x, height, z, then how much soft ground lies left and right of the road before the wall. */
export const POINTS = [
  [60, 4, 112, 1, 1], [0, 4, 114, 1, 1], [-54, 4.4, 112, 1, 2], [-104, 7, 99, 1, 4], [-137, 11, 66, 1, 4], [-143, 15, 27, 1, 2], [-134, 18.5, -8, 1, 1.5], [-146, 22, -44, 1, 1.5],
  [-137, 25, -81, 1, 3], [-101, 27, -103, 1, 3], [-63, 27, -92, 1, 2], [-46, 26, -58, 1.5, 1], [-44, 24, -26, 4, 1], [-15, 22, 3, 4, 1], [14, 20.5, -24, 4, 1], [21, 19, -60, 1.5, 1],
  [40, 17.5, -92, 1, 2], [78, 16, -104, 0.5, 0.5], [121, 14, -99, 0.5, 1.5], [150, 12.5, -72, 1, 2.5], [153, 11, -34, 1, 1], [144, 10, 1, 1, 1], [114, 9, 20, 1.5, 1.5], [99, 8.2, 42, 1.5, 1.5],
  [118, 7.4, 62, 1.5, 1.5], [153, 6.6, 62, 1, 3], [183, 5.6, 78, 1, 5], [188, 4.8, 104, 1, 5], [166, 4.2, 122, 1, 5], [128, 4, 121, 1, 3], [96, 4, 114, 1, 1],
]

/** Short cuts. from and to: where they leave and rejoin, side: from which part of the road. pace: top speed on them without a boost. */
export const SHORTCUTS = [
  { name: 'Goat track', from: 10.95, to: 15.2, side: 3.2, width: 7.4, surface: 'dirt', pace: 0.6, points: [[-38.5, 25.2, -42], [-29, 24.4, -29], [-14, 23, -23], [1, 21.4, -30], [10, 20, -45]] },
  { name: 'Back alley', from: 20.6, to: 25.45, side: 3.2, width: 6.4, surface: 'paved', pace: 0.8, points: [[148.5, 9.9, 4], [147, 8.8, 20], [149, 7.7, 35], [156, 6.8, 49]] },
]
/** Ramps and the hole behind one. half: only that side of the road, 'left' or 'right'. */
export const RAMPS = [{ key: 17.05, length: 13, height: 2.5, gap: 17 }, { key: 7.7, length: 9, height: 1.5, half: 'right' }, { key: 28.55, length: 9, height: 1.4, half: 'left' }]
export const PADS = [{ key: 2.2, side: -3 }, { key: 4.9, side: -3 }, { key: 7.35, side: 3 }, { key: 10.7, side: -3 }, { key: 13, side: 5 }, { key: 16.68, side: 3.1 }, { key: 16.68, side: -3.1 }, { key: 20.2, side: 2.5 }, { key: 25.2, side: -4 }, { key: 27.4, side: -5 }, { key: 30.4, side: 3 }]
export const ITEM_ROWS = [1.25, 5.9, 9.4, 15.5, 18.7, 24.8]

class Path {
  constructor(points, width, closed) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])), closed, 'centripetal')
    curve.arcLengthDivisions = 1500
    const length = (this.length = curve.getLength()), n = (this.n = Math.max(8, Math.round(length))), last = closed ? points.length : points.length - 1
    this.closed = closed; this.step = length / n; this.half = width / 2
    for (const k of ['x', 'y', 'z', 'yaw', 'turn', 'bank', 'slope', 'left', 'right', 'key']) this[k] = new Float32Array(n + 1)
    const p = new THREE.Vector3(), t = new THREE.Vector3()
    for (let i = 0; i <= n; i++) {
      const u = curve.getUtoTmapping(i / n), key = u * last, a = points[Math.floor(key) % points.length], b = points[Math.min(last, Math.floor(key) + 1) % points.length], m = smooth(key % 1)
      curve.getPoint(u, p); curve.getTangent(u, t)
      this.x[i] = p.x; this.y[i] = p.y; this.z[i] = p.z; this.yaw[i] = Math.atan2(t.x, t.z); this.key[i] = key
      this.left[i] = lerp(a[3] ?? 0, b[3] ?? 0, m); this.right[i] = lerp(a[4] ?? 0, b[4] ?? 0, m)
    }
    if (closed) this.round(9)
    this.finish()
  }
  /** Opens up the tightest corners: averages the loop with itself, then spaces the samples evenly again. */
  round(w) {
    const { n } = this, avg = (list) => { const out = new Float64Array(n + 1); for (let i = 0; i <= n; i++) { let sum = 0; for (let j = -w; j <= w; j++) sum += list[this.at(i + j)]; out[i] = sum / (w * 2 + 1) } return out }
    const x = avg(avg(this.x)), y = avg(this.y), z = avg(avg(this.z)), far = new Float64Array(n + 1)
    for (let i = 1; i <= n; i++) far[i] = far[i - 1] + Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1], z[i] - z[i - 1])
    const { key, left, right } = this, old = { key: key.slice(), left: left.slice(), right: right.slice() }
    old.key[n] = POINTS.length; this.length = far[n]; this.step = this.length / n
    for (let i = 0, a = 0; i <= n; i++) {
      const want = i * this.step
      while (a < n - 1 && far[a + 1] < want) a++
      const f = clamp((want - far[a]) / (far[a + 1] - far[a])), mixed = (l) => lerp(l[a], l[a + 1], f)
      this.x[i] = mixed(x); this.y[i] = mixed(y); this.z[i] = mixed(z); for (const k of ['key', 'left', 'right']) this[k][i] = mixed(old[k])
    }
    for (let i = 0; i <= n; i++) { const b = this.at(i - 1), c = this.at(i + 1); this.yaw[i] = Math.atan2(this.x[c] - this.x[b], this.z[c] - this.z[b]) }
  }
  finish() {
    const { n } = this, raw = new Float32Array(n + 1), w = 7
    for (let i = 0; i <= n; i++) { raw[i] = angleDelta(this.yaw[this.at(i - 1)], this.yaw[this.at(i + 1)]) / (2 * this.step); this.slope[i] = (this.y[this.at(i + 1)] - this.y[this.at(i - 1)]) / (2 * this.step) }
    for (let i = 0; i <= n; i++) { let sum = 0; for (let j = -w; j <= w; j++) sum += raw[this.at(i + j)]; this.turn[i] = sum / (w * 2 + 1) }
    // Bends lean inward, more when they are tighter.
    if (this.closed) for (let i = 0; i <= n; i++) this.bank[i] = clamp(this.turn[i] * -9, -0.3, 0.3)
  }
  /** Sample number inside the array. Goes round on a loop. */
  at(i) { return this.closed ? ((i % this.n) + this.n) % this.n : clamp(i, 0, this.n) }
  wrap(s) { return this.closed ? ((s % this.length) + this.length) % this.length : clamp(s, 0, this.length) }
  /** Reads a per-metre list at s, blended. */
  read(list, s) { const f = this.wrap(s) / this.step, i = Math.floor(f), a = list[this.at(i)]; return a + (list[this.at(i + 1)] - a) * (f - i) }
  heading(s) { const f = this.wrap(s) / this.step, i = Math.floor(f), a = this.yaw[this.at(i)]; return a + angleDelta(a, this.yaw[this.at(i + 1)]) * (f - i) }
  sOf(key) { let lo = 0, hi = this.n; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.key[m] <= key) lo = m; else hi = m } return lo * this.step }

  /** Nearest place to a point. hint: a sample to start from, so two roads side by side never get mixed up. */
  locate(x, z, hint, out) {
    const { n } = this, d2 = (i) => (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2
    let i = hint ?? -1
    if (i < 0) { let best = Infinity; for (let j = 0; j < n; j += 6) { const d = d2(j); if (d < best) { best = d; i = j } } }
    i = this.at(i)
    let here = d2(i)
    for (let guard = 0; guard < 90; guard++) {
      const f = this.at(i + 1), b = this.at(i - 1), df = d2(f), db = d2(b)
      if (df < here && df <= db) { i = f; here = df } else if (db < here) { i = b; here = db } else break
    }
    let a = i, dx = Math.sin(this.yaw[i]), dz = Math.cos(this.yaw[i])
    if ((x - this.x[i]) * dx + (z - this.z[i]) * dz < 0) a = this.at(i - 1)
    if (a === n) a = n - 1
    const c = this.closed ? (a + 1) % n : Math.min(n, a + 1), ex = this.x[c] - this.x[a], ez = this.z[c] - this.z[a], t = clamp(((x - this.x[a]) * ex + (z - this.z[a]) * ez) / (ex * ex + ez * ez || 1))
    const yaw = this.yaw[a] + angleDelta(this.yaw[a], this.yaw[c]) * t
    dx = Math.sin(yaw); dz = Math.cos(yaw)
    const ox = x - this.x[a] - ex * t, oz = z - this.z[a] - ez * t
    out.i = i; out.s = (a + t) * this.step; out.yaw = yaw; out.side = ox * dz - oz * dx; out.along = ox * dx + oz * dz
    out.bank = lerp(this.bank[a], this.bank[c], t); out.slope = lerp(this.slope[a], this.slope[c], t); out.turn = lerp(this.turn[a], this.turn[c], t)
    out.left = this.half + lerp(this.left[a], this.left[c], t); out.right = this.half + lerp(this.right[a], this.right[c], t)
    out.y = lerp(this.y[a], this.y[c], t) + out.side * out.bank
    return out
  }
  /** Point on the road surface. */
  point(s, side = 0, out = new THREE.Vector3()) { const yaw = this.heading(s); return out.set(this.read(this.x, s) + Math.cos(yaw) * side, this.read(this.y, s) + side * this.read(this.bank, s), this.read(this.z, s) - Math.sin(yaw) * side) }
}

/** What a place on the course is like. Reuse one object per kart. */
export const spot = () => ({ i: -1, s: 0, side: 0, y: 0, yaw: 0, bank: 0, slope: 0, turn: 0, left: 0, right: 0, along: 0, cut: null, ground: 'road', gap: false, hit: 0, nx: 0, nz: 0, hints: [], b: { i: -1 } })

export function createTrack(width) {
  const main = new Path(POINTS, width, true), half = width / 2, probe = {}, tmp = {}
  const s = (key) => main.sOf(key), L = main.length
  const between = (x, from, to) => { const d = main.wrap(x - from); return d < main.wrap(to - from) }

  const cuts = SHORTCUTS.map((c, id) => {
    const from = s(c.from), to = s(c.to), a = main.point(from, c.side), b = main.point(to, c.side)
    const path = new Path([[a.x, a.y, a.z], ...c.points, [b.x, b.y, b.z]], c.width, false)
    // Both ends melt into the road, so there is no step to trip over.
    for (let i = 0; i <= path.n; i++) {
      const q = main.locate(path.x[i], path.z[i], i < path.n / 2 ? Math.round(from / main.step) : Math.round(to / main.step), probe), out = Math.max(q.side - q.left, -q.side - q.right), k = smooth((out + 1) / 9), y = path.yaw[i]
      const ahead = main.locate(path.x[i] + Math.cos(y), path.z[i] - Math.sin(y), q.i, tmp).y - q.y
      path.y[i] = lerp(q.y, path.y[i], k); path.bank[i] = lerp(clamp(ahead, -0.4, 0.4), 0, k)
    }
    for (let pass = 0; pass < 6; pass++) for (let i = 1; i < path.n; i++) path.y[i] = (path.y[i - 1] + path.y[i] * 2 + path.y[i + 1]) / 4
    path.finish()
    return { ...c, id, path, start: from, end: to, span: main.wrap(to - from) }
  })
  const ramps = RAMPS.map((r) => ({ ...r, s: s(r.key) }))
  const pads = PADS.map((p) => ({ ...p, s: s(p.key), length: 6, width: 3.4 }))

  /** Height added by ramps, or -Infinity over the hole. */
  const lift = (at, side) => {
    for (const r of ramps) {
      const d = main.wrap(at - r.s)
      const in1 = r.half ? clamp((r.half === 'left' ? side : -side) / 1.4) : 1
      if (!in1) continue
      if (d < r.length) return r.height * in1 * (d / r.length) ** 1.35
      if (r.gap && d < r.length + r.gap) return -Infinity
    }
    return 0
  }
  const inside = (p, r = 0) => p.side <= p.left - r && -p.side <= p.right - r

  /**
   * Finds a kart on the course and keeps it between the walls. Changes p.x and
   * p.z when it touched one and sets st.hit (metres) and the wall direction.
   */
  function settle(p, r, st) {
    st.hit = 0; st.gap = false
    main.locate(p.x, p.z, st.i, st)
    const over = Math.max(st.side - (st.left - r), -st.side - (st.right - r))
    let cut = null
    for (const c of cuts) {
      if (!between(st.s, c.start - 12, c.end + 12) && st.cut !== c) { st.hints[c.id] = -1; continue }
      const b = c.path.locate(p.x, p.z, st.hints[c.id] ?? -1, st.b)
      st.hints[c.id] = b.i
      const o = Math.max(b.side, -b.side) - (c.path.half - r)
      if (b.s < 0.6 || b.s > c.path.length - 0.6) continue
      if (o <= 0 && over > -r) { cut = c; break }
      if (over > 0 && o < over && Math.abs(b.along) < 0.5) {
        const sign = Math.sign(b.side)
        st.hit = o; st.nx = -Math.cos(b.yaw) * sign; st.nz = Math.sin(b.yaw) * sign
        p.x += st.nx * o; p.z += st.nz * o; cut = c
        c.path.locate(p.x, p.z, b.i, st.b)
        break
      }
    }
    st.cut = cut
    if (cut) {
      const b = st.b
      st.s = main.wrap(cut.start + (b.s / cut.path.length) * cut.span); st.i = main.at(Math.round(st.s / main.step))
      st.y = b.y; st.yaw = b.yaw; st.bank = b.bank; st.slope = b.slope; st.turn = b.turn; st.side = b.side; st.left = st.right = cut.path.half; st.ground = cut.surface
      return st
    }
    if (over > 0) {
      const sign = Math.sign(st.side)
      st.hit = over; st.nx = -Math.cos(st.yaw) * sign; st.nz = Math.sin(st.yaw) * sign
      p.x += st.nx * over; p.z += st.nz * over
      main.locate(p.x, p.z, st.i, st)
    }
    st.ground = Math.abs(st.side) > half + 0.6 ? 'soft' : 'road'
    const up = lift(st.s, st.side)
    if (up === -Infinity) { st.gap = true; st.y = -Infinity } else if (up) { st.y += up; st.slope += (lift(st.s + 0.5, st.side) - lift(st.s - 0.5, st.side) || 0) / 1; if (!Number.isFinite(st.slope)) st.slope = 0.25 }
    return st
  }

  /** Metres from the nearest wall, negative on the course. Sets near.y to the height of the road there. */
  const near = { y: 0, main: null }
  function outside(x, z) {
    const q = main.locate(x, z, -1, probe), a = Math.max(q.side - q.left, -q.side - q.right)
    near.y = q.y + (clamp(q.side, -q.right, q.left) - q.side) * q.bank; near.s = q.s; near.side = q.side
    let best = Math.max(a, Math.abs(q.along) - 1)
    for (const c of cuts) { const b = c.path.locate(x, z, -1, tmp), o = Math.max(Math.abs(b.side), Math.abs(b.along)) - c.path.half; if (o < best) { best = o; near.y = b.y - b.side * b.bank } }
    return best
  }
  /** Height of the road surface for the physics world. */
  function height(x, z) {
    const q = main.locate(x, z, -1, probe)
    if (inside(q) && Math.abs(q.along) < 1) return q.y + lift(q.s, q.side)
    for (const c of cuts) { const b = c.path.locate(x, z, -1, tmp); if (Math.abs(b.side) <= c.path.half && Math.abs(b.along) < 0.5) return b.y }
    return -Infinity
  }

  return {
    main, cuts, ramps, pads, width, half, length: L, s, settle, outside, near, height, lift, between,
    wrap: (x) => main.wrap(x), delta: (a, b) => { const d = main.wrap(b - a); return d > L / 2 ? d - L : d },
    point: (at, side, out) => { const p = main.point(at, side, out), up = lift(main.wrap(at), side); if (up > 0) p.y += up; return p },
    heading: (at) => main.heading(at), turn: (at) => main.read(main.turn, at),
    rows: ITEM_ROWS.map((k) => s(k)),
  }
}
