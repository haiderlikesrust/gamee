import { TAU, THREE } from '@coinop/engine'

// The six cuts. A cut is a list of flat facets: a direction and how far that facet lies from the
// middle. The shader in gems.js follows light through exactly these facets, and facetMesh() builds
// the solid from the same list, so a new cut needs no modelling. Units are cells: 0.42 is the radius of a stone.

const V = (x, y, z) => new THREE.Vector3(x, y, z)

/** Corner points of an outline, seen from above, at the widest part of the stone. */
const oval = (n, w, d, turn = 0) => Array.from({ length: n }, (_, i) => { const a = ((i + 0.5) / n) * TAU + turn; return [Math.cos(a) * w, Math.sin(a) * d] })

/**
 * Turns an outline into facets.
 * crown and below: steps from the edge to the middle, each [slope in degrees, how far in it starts, height there].
 * flat is the height of the big facet on top. tips cut the corners of the crown: [slope, height at the corner].
 * keel [half length, depth] is where the lower facets meet, a point when the length is 0.
 */
function facets({ outline, crown, flat, tips, keel, lower = [] }) {
  const out = [V(0, 1, 0)], far = [flat]
  const push = (n, p) => { n.normalize(); out.push(n); far.push(n.dot(p)) }
  const count = outline.length
  for (let i = 0; i < count; i++) {
    const [ax, az] = outline[i], [bx, bz] = outline[(i + 1) % count], mx = (ax + bx) / 2, mz = (az + bz) / 2
    let nx = bz - az, nz = ax - bx; const l = Math.hypot(nx, nz); nx /= l; nz /= l
    if (nx * mx + nz * mz < 0) { nx = -nx; nz = -nz }
    for (const [slope, inset, y] of crown) { const a = (slope * Math.PI) / 180; push(V(nx * Math.sin(a), Math.cos(a), nz * Math.sin(a)), V(mx - nx * inset, y, mz - nz * inset)) }
    for (const [slope, inset, y] of lower) { const a = (slope * Math.PI) / 180; push(V(nx * Math.sin(a), -Math.cos(a), nz * Math.sin(a)), V(mx - nx * inset, -y, mz - nz * inset)) }
    if (keel) {
      const [half, depth] = keel, a = V(ax, 0, az), b = V(bx, 0, bz), tip = V(0, -depth, Math.max(-half, Math.min(half, mz)))
      const n = b.clone().sub(a).cross(tip.sub(a)); if (n.y > 0) n.negate()
      push(n, a)
    }
    if (tips) { const [slope, y] = tips, a = (slope * Math.PI) / 180, k = Math.hypot(ax, az); push(V((ax / k) * Math.sin(a), Math.cos(a), (az / k) * Math.sin(a)), V(ax, y, az)) }
  }
  return out.map((n, i) => new THREE.Vector4(n.x, n.y, n.z, far[i]))
}

const round = { outline: oval(12, 0.42, 0.42), crown: [[36, 0, 0]], flat: 0.15, tips: [27, 0.028], keel: [0, 0.33] }
const step = { outline: [[0.2, 0.44], [0.34, 0.3], [0.34, -0.3], [0.2, -0.44], [-0.2, -0.44], [-0.34, -0.3], [-0.34, 0.3], [-0.2, 0.44]], crown: [[50, 0, 0], [30, 0.075, 0.09]], flat: 0.145, lower: [[60, 0, 0], [45, 0.09, 0.156]] }
const trillion = { outline: [[-0.45, -0.25], [-0.41, -0.33], [-0.16, -0.375], [0.16, -0.375], [0.41, -0.33], [0.45, -0.25], [0.31, 0.08], [0.09, 0.4], [-0.09, 0.4], [-0.31, 0.08]], crown: [[38, 0, 0]], flat: 0.14, tips: [27, 0.03], keel: [0, 0.34] }
const pear = { outline: [[0, -0.5], [0.13, -0.32], [0.27, -0.08], [0.35, 0.14], [0.3, 0.33], [0.13, 0.44], [-0.13, 0.44], [-0.3, 0.33], [-0.35, 0.14], [-0.27, -0.08], [-0.13, -0.32]], crown: [[38, 0, 0]], flat: 0.15, tips: [26, 0.03], keel: [0.05, 0.33] }
const lozenge = { outline: [[0.035, -0.49], [0.45, -0.035], [0.45, 0.035], [0.035, 0.49], [-0.035, 0.49], [-0.45, 0.035], [-0.45, -0.035], [-0.035, -0.49]], crown: [[42, 0, 0], [24, 0.09, 0.08]], flat: 0.135, keel: [0, 0.34] }
const lens = { outline: [[0.02, -0.5], [0.15, -0.36], [0.24, -0.19], [0.275, 0], [0.24, 0.19], [0.15, 0.36], [0.02, 0.5], [-0.02, 0.5], [-0.15, 0.36], [-0.24, 0.19], [-0.275, 0], [-0.24, -0.19], [-0.15, -0.36], [-0.02, -0.5]], crown: [[40, 0, 0]], flat: 0.14, tips: [28, 0.03], keel: [0.12, 0.28] }

/** In the order of the shapes: sapphire, emerald, citrine, ruby, diamond, amethyst. */
export const CUTS = [round, step, trillion, pear, lozenge, lens].map((c) => ({ outline: c.outline, facets: facets(c) }))
/** Longest list the shader has room for. */
export const MOST = 48

/** The solid between the facets: every facet is a big square, cut back by all the others. */
export function facetMesh(planes) {
  const pos = [], nor = []
  planes.forEach((p, i) => {
    const n = V(p.x, p.y, p.z), side = Math.abs(n.y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0), u = side.cross(n).normalize(), v = n.clone().cross(u), at = n.clone().multiplyScalar(p.w)
    let poly = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([a, b]) => at.clone().addScaledVector(u, a * 3).addScaledVector(v, b * 3))
    planes.forEach((q, k) => {
      if (k === i || !poly.length) return
      const next = [], far = (x) => q.x * x.x + q.y * x.y + q.z * x.z - q.w
      poly.forEach((a, j) => { const b = poly[(j + 1) % poly.length], da = far(a), db = far(b); if (da <= 1e-6) next.push(a); if ((da < -1e-6 && db > 1e-6) || (da > 1e-6 && db < -1e-6)) next.push(a.clone().lerp(b, da / (da - db))) })
      poly = next
    })
    for (let k = 1; k + 1 < poly.length; k++) for (const x of [poly[0], poly[k], poly[k + 1]]) { pos.push(x.x, x.y, x.z); nor.push(n.x, n.y, n.z) }
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  return g
}
