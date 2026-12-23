import { clamp, mix, noise, Sculpt, shade, smooth, surface, THREE, toColor } from '@coinop/engine'

// Everything you drive on or bump into, drawn along the course: tarmac, painted
// lines, curbs, soft edges, guard rails, ramps, boost pads and corner boards.

const T = new THREE.Vector3(), S = new THREE.Vector3(), N = new THREE.Vector3(), P = new THREE.Vector3(), STEP = 2, CHUNK = 172

/** Colours of the road, made from the theme so a recoloured game still fits together. */
export function roadColors(theme) {
  const ground = toColor(theme.ground)
  return {
    tar: mix(mix(theme.ground, theme.primary, 0.4), '#47444a', 0.84), line: mix(theme.secondary, '#ffffff', 0.35), curbA: toColor(theme.primary), curbB: mix(theme.secondary, '#ffffff', 0.4),
    soft: mix(mix(ground, theme.fog, 0.45), '#d9b27c', 0.35), dirt: mix(ground, '#a86f45', 0.6), rock: mix(mix(theme.fog, ground, 0.3), '#a99c93', 0.72),
    rail: mix(theme.secondary, '#ffffff', 0.3), stripe: shade(mix(theme.primary, theme.secondary, 0.12), -0.12), post: mix(theme.primary, '#4b4552', 0.86), glow: toColor(theme.accent), wood: toColor('#9a6a45'),
  }
}

/** Like onRoad, for something lying on the slope of a ramp. t is 0 at its foot and 1 at the lip. */
function rampMatrix(track, r, t, side) {
  const s = r.s + t * r.length, up = (x) => track.lift(track.wrap(x), side), m = onRoad(track, s, side, up(s) + 0.03), a = Math.atan2(up(s + 0.5) - up(s - 0.5), 1)
  return m.multiply(new THREE.Matrix4().makeRotationX(-a))
}

/** Collects coloured quads for one surface and turns them into a mesh. */
class Skin {
  constructor(name) { this.name = name; this.pos = []; this.nor = []; this.col = []; this.idx = []; this.glow = [] }
  vertex(p, n, c) { this.pos.push(p.x, p.y, p.z); this.nor.push(n.x, n.y, n.z); this.col.push(c.r, c.g, c.b); return this.pos.length / 3 - 1 }
  mesh(cast, rough = 0.9) {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3)); g.setIndex(this.idx)
    const built = new Sculpt().geometry(g, { surface: this.name, shade: 0, rough }).build(this.name), col = built.getAttribute('color')
    for (let i = 0; i < col.count; i++) col.setXYZ(i, clamp(this.col[i * 3]), clamp(this.col[i * 3 + 1]), clamp(this.col[i * 3 + 2]))
    g.dispose()
    const m = new THREE.Mesh(built, surface(this.name))
    m.receiveShadow = true; m.castShadow = cast; m.matrixAutoUpdate = false
    return m
  }
}

/** Sets P, S, T and N for a sample of a path: point, left, forward and up of the tilted road. */
function frame(path, i, side, dy) {
  const yaw = path.yaw[i], c = Math.cos(yaw), s = Math.sin(yaw), b = path.bank[i]
  T.set(s, path.slope[i], c); S.set(c, b, -s); N.crossVectors(T, S).normalize()
  P.set(path.x[i] + c * side, path.y[i] + side * b + dy, path.z[i] - s * side)
}
/** Matrix that puts something built at the origin (forward +Z) on the road. */
export function onRoad(track, s, side = 0, lift = 0) {
  const { main } = track, i = main.at(Math.round(main.wrap(s) / main.step))
  frame(main, i, side, lift)
  const t = T.clone().normalize(), x = new THREE.Vector3().crossVectors(N, t).normalize()
  return new THREE.Matrix4().makeBasis(x, N.clone(), t).setPosition(P)
}

export function buildRoad(ctx, track) {
  const { scene, theme } = ctx, c = roadColors(theme), { main, half } = track, out = []
  const add = (m) => { scene.add(m); out.push(m); return m }
  const holes = track.ramps.filter((r) => r.gap).map((r) => [r.s + r.length, r.gap])
  const hole = (i) => holes.some(([from, len]) => main.wrap(i * main.step - from) < len)
  const patch = (i, side, scale = 0.09) => noise(i * scale, side * 0.35, 5)
  const inCut = (x, z, extra) => track.cuts.some((k) => { const b = k.path.locate(x, z, -1, {}); return Math.abs(b.side) < k.path.half + extra && Math.abs(b.along) < 0.5 })

  /** One strip along the path from side a to side b. a and b can be numbers or functions of the sample. */
  const strip = (skin, path, from, to, a, b, ya, yb, color, hard, skip, normal) => {
    const at = (f, i) => (typeof f === 'function' ? f(i) : f)
    let last = null
    for (let i = from; ; i = Math.min(to, i + STEP)) {
      const j = path.at(i), stop = skip?.(j)
      const pair = (col) => { const n = normal?.(j) ?? N; frame(path, j, at(a, j), ya); const v = skin.vertex(P, n, col(at(a, j), j)); frame(path, j, at(b, j), yb); return [v, skin.vertex(P, n, col(at(b, j), j))] }
      const here = stop ? null : pair(hard ? (_, k) => color(0, k - STEP) : color)
      if (last && here) skin.idx.push(last[0], last[1], here[1], last[0], here[1], here[0])
      last = here && hard ? pair(color) : here
      if (i >= to) break
    }
  }

  for (let from = 0; from < main.n; from += CHUNK) {
    const to = Math.min(main.n, from + CHUNK), tar = new Skin('concrete'), soft = tar, rail = new Skin('plain')
    const tone = (side, i) => { const lane = Math.exp(-(((Math.abs(side + main.turn[i] * 55) - 1.5) / 1.1) ** 2)); return shade(c.tar, patch(i, side) * 0.13 - lane * 0.12 + 0.03) }
    const line = () => c.line, stripes = (_, i) => (Math.floor(main.at(i) / 4) % 2 ? c.curbA : c.curbB), dash = (_, i) => (main.at(i) % 12 < 6 ? c.line : c.tar)
    for (const k of [1, -1]) {
      const run = (skin, a, b, ya, yb, col, hard, normal) => (k > 0 ? strip(skin, main, from, to, a, b, ya, yb, col, hard, hole, normal) : strip(skin, main, from, to, neg(b), neg(a), yb, ya, col, hard, hole, normal))
      const edge = k > 0 ? (i) => half + main.left[i] + 0.5 : (i) => half + main.right[i] + 0.5
      run(tar, half - 0.45, 3.3, 0, 0, tone); run(tar, 3.3, 0.12, 0, 0, tone)
      run(tar, half - 0.2, half - 0.45, 0, 0, line)
      run(tar, half + 0.65, half - 0.2, 0.11, 0, stripes, true)
      run(soft, edge, half + 0.65, 0.02, 0.09, (side, i) => shade(c.soft, patch(i, side, 0.2) * 0.12))
      run(soft, (i) => edge(i) + 1, edge, -3.4, 0.02, (_, i) => shade(c.rock, patch(i, 0, 0.3) * 0.12 - 0.05), false, (i) => (frame(main, i, 0, 0), S.multiplyScalar(k).clone()))
      const open = (i) => { if (hole(i)) return true; const e = (k > 0 ? edge(i) : -edge(i)); return inCut(main.x[i] + Math.cos(main.yaw[i]) * e, main.z[i] - Math.sin(main.yaw[i]) * e, 0.3) }
      guard(rail, main, from, to, k, edge, open, c.rail, c.stripe, c.post)
    }
    strip(tar, main, from, to, 0.12, -0.12, 0, 0, dash, true, hole)
    for (const [skin, cast] of [[tar, false], [rail, true]]) if (skin.idx.length) add(skin.mesh(cast, skin === rail ? 0.7 : 0.92))
  }

  for (const cut of track.cuts) {
    const { path } = cut, tar = new Skin('concrete'), rail = new Skin('plain'), h = path.half, base = cut.surface === 'dirt' ? c.dirt : mix(c.rail, c.soft, 0.55)
    const covered = (i) => track.main.locate(path.x[i], path.z[i], -1, {}) && Math.abs(track.main.locate(path.x[i], path.z[i], -1, {}).side) < half - 0.4
    // The colour of the verge flows into the short cut, so the join has no edge.
    const q = {}, col = (side, i) => { track.main.locate(path.x[i] + Math.cos(path.yaw[i]) * side, path.z[i] - Math.sin(path.yaw[i]) * side, -1, q); return shade(mix(c.soft, base, smooth((Math.max(q.side - q.left, -q.side - q.right) + 0.4) / 5)), patch(i, side, 0.25) * 0.14 - (Math.abs(Math.abs(side) - 1.1) < 1 ? 0.08 : 0)) }
    for (const [a, b] of [[h + 0.5, 1.2], [1.2, -1.2], [-1.2, -h - 0.5]]) strip(tar, path, 0, path.n, a, b, -0.02, -0.02, col, false, covered)
    for (const k of [1, -1]) {
      const edge = h + 0.35, buried = (i) => { const q = track.main.locate(path.x[i] + Math.cos(path.yaw[i]) * edge * k, path.z[i] - Math.sin(path.yaw[i]) * edge * k, -1, {}); return Math.max(q.side - q.left, -q.side - q.right) < 0.45 }
      strip(tar, path, 0, path.n, k > 0 ? edge + 1 : -edge, k > 0 ? edge : -edge - 1, k > 0 ? -2.6 : 0, k > 0 ? 0 : -2.6, () => c.rock, false, buried, (i) => (frame(path, i, 0, 0), S.multiplyScalar(k).clone()))
      guard(rail, path, 0, path.n, k, () => edge, buried, cut.surface === 'dirt' ? c.wood : c.rail, cut.surface === 'dirt' ? shade(c.wood, -0.2) : c.stripe, c.post)
    }
    add(tar.mesh(false)); add(rail.mesh(true, 0.5))
  }

  // ---- Loose parts: one mesh for all of them -------------------------------
  const parts = new Sculpt(), at = (draw, m) => { const s = new Sculpt(); draw(s); parts.append(s, m) }
  const slab = (s, size, o) => s.geometry(new THREE.BoxGeometry(...size), { shade: 0, ...o })
  const chevron = (s, w, d, y, color, glow) => s.mirror((m) => slab(s, [w * 0.62, 0.05, d], { at: [m * w * 0.24, y, 0], rot: [0, m * 0.62, 0], color, glow }))
  for (const p of track.pads) at((s) => {
    slab(s, [p.width, 0.07, p.length], { at: [0, 0.02, 0], color: shade(c.tar, -0.35) })
    for (let i = 0; i < 4; i++) s.group({ at: [0, 0.07, (i - 1.5) * 1.45] }, () => chevron(s, p.width * 0.9, 0.42, 0, c.glow, 1.4 + i * 0.55))
    s.mirror((k) => slab(s, [0.14, 0.16, p.length + 0.1], { at: [k * p.width / 2, 0.06, 0], color: c.rail }))
  }, onRoad(track, p.s, p.side, 0.02))
  for (const r of track.ramps) {
    const a = r.half === 'right' ? 0 : half + 0.4, b = r.half === 'left' ? 0 : -half - 0.4, n = Math.round(r.length), top = new Skin('plain'), X = [a, r.half === 'left' ? 1.4 : a, r.half === 'right' ? -1.4 : b, b]
    const point = (d, side) => { frame(main, main.at(Math.round((r.s + d) / main.step)), side, d >= r.length ? r.height * (r.half ? clamp(Math.abs(side) / 1.4) : 1) : Math.max(0.01, track.lift(main.wrap(r.s + d), side) || 0)); return P }
    for (let d = 0; d < n; d++) for (let q = 0; q < 3; q++) {
      if (Math.abs(X[q] - X[q + 1]) < 0.01) continue
      const col = d === n - 1 ? c.curbB : shade(c.tar, d % 2 ? -0.1 : 0.02), v = [[d, X[q]], [d, X[q + 1]], [d + 1, X[q + 1]], [d + 1, X[q]]].map(([m, side]) => top.vertex(point((m / n) * r.length, side), N, col))
      top.idx.push(v[0], v[1], v[2], v[0], v[2], v[3])
    }
    // The back and the sides close the wedge.
    for (const [m0, s0, m1, s1] of [[1, a, 1, b], [0, a, 1, a], [1, b, 0, b]]) {
      const lo0 = point(m0 * r.length, s0).clone(), lo1 = point(m1 * r.length, s1).clone(), n0 = new THREE.Vector3().subVectors(lo1, lo0).cross(new THREE.Vector3(0, 1, 0)).normalize(), dark = shade(c.post, 0.05)
      const v = [lo0, lo1, lo1.clone().setY(lo1.y - r.height - 1.5), lo0.clone().setY(lo0.y - r.height - 1.5)].map((p) => top.vertex(p, n0, dark))
      top.idx.push(v[0], v[1], v[2], v[0], v[2], v[3], v[0], v[2], v[1], v[0], v[3], v[2])
    }
    add(top.mesh(true, 0.6))
    for (let i = 0; i < 3; i++) for (const side of r.half ? [(a + b) / 2] : [3.4, -3.4]) at((s) => chevron(s, 4.6, 0.75, 0, c.glow, 1.3 + i * 0.5), rampMatrix(track, r, (i + 0.8) / 3.4, side))
  }
  // Chequered start line.
  at((s) => { const n = 14, w = (half * 2 - 1) / n; for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) slab(s, [w, 0.03, w], { at: [(i - (n - 1) / 2) * w, 0.004, (j - 0.5) * w], color: (i + j) % 2 ? c.line : shade(c.tar, -0.4) }) }, onRoad(track, 0))
  for (let i = 0; i < 8; i++) at((s) => { slab(s, [2.6, 0.02, 0.16], { at: [0, 0.004, 1.5], color: c.line }); s.mirror((k) => slab(s, [0.16, 0.02, 1.6], { at: [k * 1.25, 0.004, 0.7], color: c.line })) }, onRoad(track, gridSlot(i).s, gridSlot(i).side))

  // Arrow boards stand on the outside of every tight bend.
  let lastBoard = -99
  for (let i = 0; i < main.n; i += 1) {
    const turn = main.turn[main.at(i + 6)]
    if (Math.abs(turn) < 1 / 46 || i - lastBoard < 9 || hole(i)) continue
    const k = turn < 0 ? 1 : -1, e = k * (half + (k > 0 ? main.left[i] : main.right[i]) + 1.15)
    if (inCut(main.x[i] + Math.cos(main.yaw[i]) * e, main.z[i] - Math.sin(main.yaw[i]) * e, 1.6)) continue
    lastBoard = i
    at((s) => {
      s.mirror((m) => slab(s, [0.12, 1.9, 0.12], { at: [m * 0.8, 0.9, 0.05], color: c.post }))
      s.box([2.5, 1.15, 0.12], { at: [0, 1.75, 0], color: c.post, round: 0.05, seg: 1 })
      for (const x of [-0.62, 0.18]) s.group({ at: [k * x + k * 0.22, 1.75, -0.08], rot: [-Math.PI / 2, -k * Math.PI / 2, 0] }, () => chevron(s, 0.92, 0.2, 0, c.glow, 2.1))
    }, onRoad(track, i * main.step, e).multiply(new THREE.Matrix4().makeRotationY(k * 0.35)))
  }
  add(parts.mesh())
  return { colors: c, meshes: out }
}

const neg = (f) => (typeof f === 'function' ? (i) => -f(i) : -f)
/** Places on the starting grid, 0 is the front. */
export const gridSlot = (i) => ({ s: -7 - i * 4.6, side: (i % 2 ? -1 : 1) * 2.7 })

/** Ribbed guard rail on posts, on side k of a path. */
function guard(skin, path, from, to, k, edge, open, color, stripe, dark) {
  const shape = [[0.02, 0.46, -0.6], [-0.09, 0.58, -0.9], [0, 0.69, 0], [-0.09, 0.8, 0], [0.02, 0.93, 0.8], [0.16, 0.95, 0.9], [0.17, 0.46, -0.6]], n = new THREE.Vector3()
  let last = null
  for (let i = from; ; i = Math.min(to, i + STEP)) {
    const j = path.at(i)
    let here = null
    if (!open(j)) {
      here = shape.map(([o, h, up], q) => {
        frame(path, j, k * (edge(j) + o), h)
        n.copy(S).multiplyScalar(q > 4 ? k : -k).addScaledVector(N, up).normalize()
        return skin.vertex(P, n, q === 2 || q === 3 ? stripe : color)
      })
      if (Math.floor(i / STEP) % 2 === 0) post(skin, path, j, k, edge(j), dark)
    }
    if (last && here) for (let q = 0; q < shape.length - 1; q++) { const [a, b, d, e] = [last[q], last[q + 1], here[q + 1], here[q]]; if (k > 0) skin.idx.push(a, d, b, a, e, d); else skin.idx.push(a, b, d, a, d, e) }
    last = here
    if (i >= to) break
  }
}
function post(skin, path, j, k, edge, color) {
  const c = [], w = 0.09
  for (const h of [-0.5, 0.98]) for (const [a, b] of [[-w, -w], [w, -w], [w, w], [-w, w]]) { frame(path, j, k * (edge + 0.16) + a, h); P.addScaledVector(T, b); N.set(0, 0, 0).addScaledVector(S, a).addScaledVector(T, b).normalize(); c.push(skin.vertex(P, N, color)) }
  for (let q = 0; q < 4; q++) { const r = (q + 1) % 4; skin.idx.push(c[q], c[q + 4], c[r + 4], c[q], c[r + 4], c[r]) }
}
