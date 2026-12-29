// @ts-nocheck: see kit.ts
// Puts a hero car together: node --import tsx scripts/hero/make.ts [--rays 128] [--quick]
//
// Takes the parts of assets-source/hero/wild, bakes the darkness with everything in place, sorts
// the triangles by skin and writes public/game-assets/real/race/car-wild.bin for games/engine-real/race/hero.ts.
// Levels: 0 is the finest (level 2 of the workshop), then 1 and 2. Then the car from far away, and a closed copy
// of the outline that throws the shadow. Wheels are stored once per axle, the reader makes four of them.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { add, bake, box, check, cross, joinMeshes, lathe, len, mirrored, moved, part, reduce, shifted, sub, toMesh, tree, triangles, unit } from './kit'

// The workshop is not in git and not on the server, so its parts are only asked for when somebody runs this.
const wild = (name) => import(new URL(`../../assets-source/hero/wild/${name}.ts`, import.meta.url).href)
const [body, aero, cabin, wheels, { WHEEL }] = await Promise.all(['body', 'aero', 'cabin', 'wheels', 'lines'].map(wild))

const args = process.argv.slice(2), val = (n, d) => { const i = args.indexOf('--' + n); return i < 0 ? d : args[i + 1] }, RAYS = args.includes('--quick') ? 24 : Number(val('rays', 128))
const out = val('out', join(dirname(fileURLToPath(import.meta.url)), '../../public/game-assets/real/race/car-wild.bin')), t0 = Date.now(), say = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1).padStart(6), 's ', ...a)

/** Order of the draw calls. What can be seen through comes last. */
export const SKINS = ['paint', 'accent', 'carbon', 'trim', 'tyre', 'bronze', 'disc', 'lamp-head', 'lamp-tail', 'blur', 'glass']
/** Plain skins that share one draw call: a number per corner says which one. The table with their looks is TRIM in paint.ts. */
export const KINDS = ['dark', 'rubber', 'steel', 'caliper', 'leather', 'mesh', 'exhaust', 'edge', 'mirror', 'suit', 'screen', 'bronze', 'carbon', 'helmet']
/** What moves: 0 the body, 1 steering wheel, 2 head, 3 brake calipers, 4 what turns with the wheel, 5 spokes, which fade when they are fast, 6 tyre. 3 to 6 count from the wheel's own axle. */
const JOINT = { body: 0, hands: 1, head: 2, still: 3, turn: 4, spokes: 5, tyre: 6 }
const kindOf = (p) => /^cabin seat(s| pads)$/.test(p.name) ? 'suit' : p.name === 'cabin seat piping' ? 'exhaust' : p.name === 'cabin driver helmet' ? 'helmet' : p.name === 'cabin driver visor' ? 'screen' : p.name === 'cover' ? 'screen' : p.name === 'side intake fin edge' ? 'carbon' : / edge$/.test(p.name) ? 'edge' : p.name === 'mirror glass' ? 'mirror' : p.name === 'cabin screens' || p.name === 'cover louvre' ? 'screen' : p.name === 'cabin driver suit' ? 'suit' : p.material
const wheelPart = (p) => p.name.startsWith('wheel ')
function skinOf(p) {
  const k = kindOf(p)
  if (/ tyre$/.test(p.name)) return ['tyre', 0]
  if (/ blur$/.test(p.name)) return ['blur', 0]
  if (wheelPart(p) && k === 'bronze') return ['bronze', 0]
  if (['paint', 'accent', 'carbon', 'disc', 'lamp-head', 'lamp-tail', 'glass'].includes(k)) return [k, 0]
  const i = KINDS.indexOf(k); if (i < 0) throw new Error(`no skin for ${p.name} (${k})`); return ['trim', i]
}
const jointOf = (p) => wheelPart(p) ? (/ (spokes|nuts)$/.test(p.name) ? JOINT.spokes : / tyre$/.test(p.name) ? JOINT.tyre : wheels.turns(p.name) ? JOINT.turn : JOINT.still)
  : cabin.STEERING.parts.concat(cabin.STEERING.hands).some((n) => p.name.startsWith(n)) ? JOINT.hands : cabin.HEAD.parts.includes(p.name) ? JOINT.head : JOINT.body

// ---------------------------------------------------------------- light of the lamps on what is around them
function glow(parts, blockers) {
  const hit = tree(blockers), src = []
  for (const p of parts) if (p.material === 'lamp-tail' || p.material === 'lamp-head') for (let i = 0; i < p.index.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((j) => p.positions[p.index[i + k] * 3 + j])), n = cross(sub(b, a), sub(c, a)), l = len(n); if (l < 4e-6) continue
    src.push({ at: [0, 1, 2].map((j) => (a[j] + b[j] + c[j]) / 3), n: unit(n), area: l / 2 })
  }
  for (const p of parts) {
    const n = p.positions.length / 3, g = new Float32Array(n); if (!/^lamp-/.test(p.material)) for (let i = 0; i < n; i++) {
      const at = [p.positions[i * 3], p.positions[i * 3 + 1], p.positions[i * 3 + 2]], nn = [p.normals[i * 3], p.normals[i * 3 + 1], p.normals[i * 3 + 2]]; let s = 0
      for (const q of src) { if (q.at[2] * at[2] < 0) continue; const d = sub(q.at, at), l = len(d); if (l > 0.9 || l < 1e-4) continue; const u = unit(d), c1 = u[0] * nn[0] + u[1] * nn[1] + u[2] * nn[2], c2 = -(u[0] * q.n[0] + u[1] * q.n[1] + u[2] * q.n[2]); if (c1 <= 0.01 || c2 <= 0.01) continue; if (hit(at[0] + nn[0] * 2e-3, at[1] + nn[1] * 2e-3, at[2] + nn[2] * 2e-3, u[0], u[1], u[2], l - 6e-3) >= 0) continue; s += c1 * c2 * q.area / (Math.PI * Math.max(l * l, 4e-4)) }
      g[i] = Math.min(1, Math.sqrt(s)) // stored as a root: the dark end needs the steps
    }
    p.glow = g
  }
}

// ---------------------------------------------------------------- levels
const faults = []
function level(lv) {
  const car = [...body.parts(lv), ...aero.parts(lv), ...cabin.parts(lv)], placed = wheels.placed(lv), w = wheels.baked(lv, RAYS)
  // Paint knows how far the next gap is, in millimetres down from 255: farther away than a few metres it is thinner than a dot of the screen, and the shader draws it.
  const gaps = body.GAPS.list.map(([a, b]) => ({ a, e: sub(b, a), r: len(sub(b, a)) })), toGap = (x, y, z) => { let d = 0.255; for (const { a, e, r } of gaps) { const u = x - a[0], v = y - a[1], w = z - a[2]; if (Math.abs(u) > d + r || Math.abs(v) > d + r || Math.abs(w) > d + r) continue; const t = Math.max(0, Math.min(1, (u * e[0] + v * e[1] + w * e[2]) / (r * r || 1))); d = Math.min(d, Math.hypot(u - e[0] * t, v - e[1] * t, w - e[2] * t)) } return d }
  for (const p of car) if (p.material === 'paint') p.kinds = Uint8Array.from({ length: p.positions.length / 3 }, (_, i) => Math.round(255 - 1000 * toGap(p.positions[i * 3], p.positions[i * 3 + 1], p.positions[i * 3 + 2])))
  // A tiny face of a fold that lies the wrong way round would be a hole.
  for (const p of car) for (let i = 0; i < p.index.length; i += 3) { const [a, b, c] = [0, 1, 2].map((k) => p.index[i + k] * 3), P = p.positions, N = p.normals, u = [0, 1, 2].map((k) => P[b + k] - P[a + k]), v = [0, 1, 2].map((k) => P[c + k] - P[a + k]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; if ([0, 1, 2].reduce((s, k) => s + n[k] * (N[a + k] + N[b + k] + N[c + k]), 0) < 0) { p.index[i + 1] = c / 3; p.index[i + 2] = b / 3 } }
  for (const p of w) if (/caliper$/.test(p.name)) p.shade = p.shade.map((v) => v * 0.5)
  // Seats and dashboard stand under glass: more light finds its way in than the rays of a closed car tell.
  const lit = (p) => {
    const X = (i) => Math.abs(p.positions[i * 3]), soft = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t) }
    if (/^cabin/.test(p.name)) p.shade = p.shade.map((v) => 0.5 + 0.5 * v)
    // A shaft: a hand's width inside it is black.
    if (/^side intake (wall|return|floor|fin)/.test(p.name)) p.shade = p.shade.map((v, i) => v * (0.04 + 0.7 * soft(0.76, 0.97, X(i))))
    if (p.name === 'side intake depth') p.shade = p.shade.map((v) => v * 0.12)
    if (/^side intake (flange|foot)$/.test(p.name)) p.shade = p.shade.map((v) => v * 0.05)
    if (p.name === 'body seals') p.shade = p.shade.map((v, i) => { const y = p.positions[i * 3 + 1], z = p.positions[i * 3 + 2]; return z < -0.02 && z > -0.26 && y > 0.2 && y < 0.6 ? v * 0.05 : v })
    // the front wall is black behind the blade, where a corner of it catches the low sun
    if (p.name === 'side intake wall') p.shade = p.shade.map((v, i) => p.positions[i * 3 + 1] < 0.5 && p.positions[i * 3 + 2] > -0.3 ? v * 0.1 : v)
    // tip of the bonnet beside the windscreen: it lies in the hollow of the wing
    if (p.name === 'body bonnet') p.shade = p.shade.map((v, i) => v * (1 - 0.8 * soft(0.6, 0.66, X(i)) * (p.positions[i * 3 + 2] < 1.25 ? 1 : 0)))
    if (p.name === 'side intake ramp') p.shade = p.shade.map((v, i) => 0.12 + 0.4 * soft(0.8, 0.96, X(i)))
    if (p.name === 'side accent blade') p.shade = p.shade.map((v, i) => v * (0.12 + 0.88 * soft(0.8, 0.87, X(i))) * (p.normals[i * 3 + 1] > 0.35 ? 1 : 0.4)) // light on its upper edge, the face below stays darker
    // The openings in the nose: light on the edges, dark a hand's width behind them.
    if (/^front (blade|tray|mid|duct side)$/.test(p.name)) p.shade = p.shade.map((v, i) => v * ((p.name === 'front blade' ? 0.05 : 0.08) + (p.name === 'front blade' ? 0.13 : 0.4) * soft(-0.16, 0.02, p.positions[i * 3 + 2] - (p.name === 'front mid' ? 2.52 : 2.56 - 0.55 * Math.max(0, X(i) - 0.2)))))
    if (/^cover (bay|frame|slit|engine)/.test(p.name)) p.shade = p.shade.map((v) => v * 0.45)
    if (/^cabin seat/.test(p.name)) p.shade = p.shade.map((v) => 0.35 + 0.65 * v)
    // Steps that look sideways between the lamps would shine like tape.
    if (p.name === 'lamp tail plate' || p.name === 'rear panel' || p.name === 'rear tail lip') p.shade = p.shade.map((v, i) => v * (Math.abs(p.normals[i * 3]) > 0.4 && p.positions[i * 3 + 1] > 0.62 ? 0.2 : p.name === 'lamp tail plate' ? 0.5 : 1))
  }
  for (const p of [...car, ...w]) { const c = check(p); if (c.badNumbers) throw new Error(`${p.name}: bad numbers`); if (c.flipped || c.slivers > 20) faults.push(`level ${2 - lv} ${p.name}: ${c.flipped} flipped, ${c.slivers} slivers`) }
  // Lids of the wheel houses and floors lie in the dark by themselves. Rays see the wheels, too.
  bake(car, { rays: RAYS, others: placed }); car.forEach(lit); glow(car, [...car.filter((p) => p.material !== 'glass'), ...placed]); for (const p of car) if (/^(rear panel|rear tail lip)$/.test(p.name)) p.glow = p.glow.map((v, i) => Math.abs(p.normals[i * 3]) > 0.4 && p.positions[i * 3 + 1] > 0.62 ? v * 0.15 : v); else if (/^lamp tail (plate|pocket|housing)$/.test(p.name)) p.glow = p.glow.map((v) => v * 0.35); w.forEach((p) => { p.glow = new Float32Array(p.positions.length / 3) })
  for (const a of ['front', 'rear']) { const b = wheels.blurDisc(a, lv), n = b.positions.length / 3; b.shade = new Float32Array(n).fill(0.9); b.glow = new Float32Array(n); for (let i = 0; i < n; i++) b.uvs[i * 2] = ((b.uvs[i * 2] * 63 + 0.5) / 64 + (a === 'rear' ? 1 : 0)) / 2; w.push(b) }
  say(`level ${2 - lv}: body ${tris(car)}, wheels ${tris(w)} for two, ${tris(car) + 2 * tris(w)} on the road`)
  return { car, wheels: w }
}
const tris = (l) => l.reduce((s, p) => s + p.index.length / 3, 0)

// ---------------------------------------------------------------- outline: far version and shadow copy
/** A closed sack around the car: rings along it, each corner found by a ray from outside to a line through the car. small: metres that it stays inside. */
function sack(hit, zs, angles, mid, o) {
  const fine = o.fine ?? 1, reach = 3, ray = (z, a) => { const c = mid(z), dx = Math.cos(a), dy = Math.sin(a), d = hit(dx * reach, c + dy * reach, z, -dx, -dy, 0, reach, false); return d < 0 ? 0.01 : reach - d }
  const n = angles.length, ring = (i) => angles.map((a, k) => {
    let r = ray(zs[i], a)
    if (fine > 1) { const z0 = zs[Math.max(0, i - 1)], z1 = zs[Math.min(zs.length - 1, i + 1)], a0 = angles[Math.max(0, k - 1)], a1 = angles[Math.min(n - 1, k + 1)]; for (let u = 0; u <= fine; u++) for (let v = 0; v <= fine; v++) { const s = u / fine - 0.5, t = v / fine - 0.5, z = zs[i] + (s < 0 ? (zs[i] - z0) * s : (z1 - zs[i]) * s), b = a + (t < 0 ? (a - a0) * t : (a1 - a) * t); r = Math.min(r, ray(z, b)) } }
    r = Math.max(0.01, r - (o.small ?? 0)); const c = mid(zs[i]); return [Math.cos(angles[k]) * r, Math.max(o.low ?? 0.05, c + Math.sin(angles[k]) * r), zs[i]]
  })
  const p = [], t = [], all = zs.map((_, i) => { const h = ring(i), full = [...h, ...h.slice(1, -1).reverse().map(([x, y, z]) => [-x, y, z])]; full[0][0] = 0; full[n - 1][0] = 0; return full }), m = all[0].length
  all.forEach((r) => r.forEach((q) => p.push(...q))); const quad = (a, b, c, d) => t.push(a, b, c, a, c, d)
  for (let i = 0; i < zs.length - 1; i++) for (let k = 0; k < m; k++) { const a = i * m + k, b = i * m + (k + 1) % m; quad(a, b, b + m, a + m) }
  for (const [i, s] of [[0, 1], [zs.length - 1, -1]]) { const c = p.length / 3, r = all[i]; p.push(0, r.reduce((u, q) => u + q[1], 0) / m, zs[i]); for (let k = 0; k < m; k++) { const a = i * m + k, b = i * m + (k + 1) % m; if (s > 0) t.push(c, b, a); else t.push(c, a, b) } }
  return { p, t, n: normalsOf(p, t) }
}
/** Smooth normals, enough for a car of a few dots. */
function normalsOf(p, t) { const n = new Array(p.length).fill(0); for (let i = 0; i < t.length; i += 3) { const [a, b, c] = [0, 1, 2].map((k) => p.slice(t[i + k] * 3, t[i + k] * 3 + 3)), f = cross(sub(b, a), sub(c, a)); for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) n[t[i + k] * 3 + j] += f[j] } for (let i = 0; i < n.length; i += 3) { const u = unit([n[i], n[i + 1], n[i + 2]]); n[i] = u[0]; n[i + 1] = u[1]; n[i + 2] = u[2] } return n }
const volume = (m) => { let v = 0; for (let i = 0; i < m.t.length; i += 3) { const [a, b, c] = [0, 1, 2].map((k) => m.p.slice(m.t[i + k] * 3, m.t[i + k] * 3 + 3)); const f = cross(b, c); v += a[0] * f[0] + a[1] * f[1] + a[2] * f[2] } return v / 6 }
const outward = (m) => volume(m) > 0 ? m : { ...m, t: m.t.map((_, i) => m.t[i - i % 3 + [0, 2, 1][i % 3]]), n: m.n }
const steps = (a, b, n) => Array.from({ length: n }, (_, i) => a + (b - a) * i / (n - 1)), DEG = Math.PI / 180
const spine = (z) => 0.40 + 0.06 * Math.max(0, 1 - Math.abs(z + 0.3) / 1.2) - 0.09 * Math.max(0, (z - 1.7) / 0.9)
// The outer side is a dish: spokes and rim must not lie in the shade of their own copy.
const cylinder = (which, sides, side, r = 0) => { const w = WHEEL[which], R = w.radius - r, h = w.width / 2 - r; const p = [[0, -h], [R - 0.03, -h], [R, -h + 0.03], [R, h - 0.03], [R - 0.03, h], [0.262, h], [0.235, h - 0.115], [0, h - 0.115]]; return shifted(lathe(side > 0 ? p : p.map(([r, x]) => [r, -x]).reverse(), { sides, axis: 'x', hard: 40 }), [side * w.x, w.y, w.z]) }

function outlines(fine) {
  const skip = /^wing|^mirror|^wheel|^front (splitter|canard)|^wiper/, shell = fine.filter((p) => !skip.test(p.name)), hit = tree(shell)
  // Shadow: a little smaller than the car, so that no lit panel falls into the shade of its own copy.
  const hull = outward(sack(hit, [...steps(-2.0, -1.0, 8), ...steps(-0.86, 1.0, 13), ...steps(1.12, 2.52, 10)], [-90, -50, -30, -15, -3, 9, 20, 31, 42, 54, 70, 90].map((a) => a * DEG), spine, { fine: 4, small: 0.012 }))
  const thin = [...aero.parts(0).filter((p) => /^wing( plate| strut)?$/.test(p.name)), ...cabin.parts(0).filter((p) => p.name === 'mirror housing')].map((p) => { const m = toMesh(p); return triangles(m) > 110 ? reduce(m, 100) : m })
  const shadow = joinMeshes(...[hull, ...thin, ...['front', 'rear'].flatMap((w) => [1, -1].map((s) => cylinder(w, 15, s, 0.004)))].map((m) => ({ p: m.p, n: m.n, t: m.t })))
  say('shadow copy', triangles(shadow), 'triangles, sack', triangles(hull), ', wing and mirrors', thin.map(triangles).join(' + '), ', closed:', check(hull).openEdges === 0)
  // Far away: the same way, coarse. Every face takes the skin of what a ray hits there.
  const cab = outward(sack(hit, [-2.0, -1.72, -1.4, -1.0, -0.55, -0.2, 0.3, 0.75, 1.1, 1.45, 1.9, 2.3, 2.56], [-90, -30, -8, 14, 32, 52, 90].map((a) => a * DEG), spine, { small: 0 }))
  const trees = [['paint', tree(shell.filter((p) => p.material === 'paint'))], ['glass', tree(shell.filter((p) => p.material === 'glass' || /glass .*border|cowl|seals/.test(p.name)))], ['dark', tree(shell.filter((p) => p.material !== 'paint' && p.material !== 'glass'))]]
  const lists = { paint: { p: [], n: [], t: [], uv: [] }, trim: [] }, dark = { p: [], n: [], t: [], kind: [] }
  const put = (m, kind) => { const o = dark.p.length / 3; dark.p.push(...m.p); dark.n.push(...m.n); dark.t.push(...m.t.map((i) => i + o)); for (let i = 0; i < m.p.length / 3; i++) dark.kind.push(KINDS.indexOf(kind)) }
  const seen = new Map()
  for (let i = 0; i < cab.t.length; i += 3) {
    const ix = [0, 1, 2].map((k) => cab.t[i + k]), v = ix.map((j) => cab.p.slice(j * 3, j * 3 + 3)), c = [0, 1, 2].map((j) => (v[0][j] + v[1][j] + v[2][j]) / 3), n = unit(cross(sub(v[1], v[0]), sub(v[2], v[0]))); if (len(cross(sub(v[1], v[0]), sub(v[2], v[0]))) < 1e-7) continue
    let who = 'dark', near = 1e9; for (const [k, h] of trees) { const d = h(c[0] + n[0] * 0.4, c[1] + n[1] * 0.4, c[2] + n[2] * 0.4, -n[0], -n[1], -n[2], 0.8, false); if (d >= 0 && d < near - 0.004) { near = d; who = k } }
    if (who === 'paint') { const area = body.paintUv(c).area, uv = v.map((q) => { for (let k = 0.02; k < 1; k += 0.14) { const u = body.paintUv([0, 1, 2].map((j) => q[j] + (c[j] - q[j]) * k)); if (u.area === area) return u.uv } return body.paintUv(c).uv }); if (uv.every((u) => u.every(Number.isFinite))) { const l = lists.paint, o = l.p.length / 3; ix.forEach((j, k) => { l.p.push(...v[k]); l.n.push(...cab.n.slice(j * 3, j * 3 + 3)); l.uv.push(...uv[k]); l.t.push(o + k) }); continue } }
    const o = dark.p.length / 3; ix.forEach((j, k) => { dark.p.push(...v[k]); dark.n.push(...cab.n.slice(j * 3, j * 3 + 3)); dark.t.push(o + k); dark.kind.push(KINDS.indexOf(who === 'glass' ? 'screen' : 'carbon')) })
  }
  void seen
  const plate = (a, b, c, d) => { const n = unit(cross(sub(b, a), sub(c, a))); return { p: [...a, ...b, ...c, ...d], n: [...n, ...n, ...n, ...n], t: [0, 1, 2, 0, 2, 3] } }
  const bx = (x0, x1, y0, y1, z0, z1, lean = 0) => { const q = (x, y, z) => [x, y, z + (y === y1 ? lean : 0)]; return joinMeshes(plate(q(x1, y0, z0), q(x1, y1, z0), q(x1, y1, z1), q(x1, y0, z1)), plate(q(x0, y0, z1), q(x0, y1, z1), q(x0, y1, z0), q(x0, y0, z0)), plate(q(x0, y1, z1), q(x1, y1, z1), q(x1, y1, z0), q(x0, y1, z0)), plate(q(x0, y0, z0), q(x1, y0, z0), q(x1, y0, z1), q(x0, y0, z1)), plate(q(x0, y0, z0), q(x0, y1, z0), q(x1, y1, z0), q(x1, y0, z0)), plate(q(x1, y0, z1), q(x1, y1, z1), q(x0, y1, z1), q(x0, y0, z1))) }
  put(bx(-0.955, 0.955, 1.06, 1.085, -2.13, -1.83), 'carbon'); put(bx(-0.95, 0.95, 0.058, 0.076, 1.9, 2.56), 'carbon')
  for (const s of [1, -1]) { const m = (x0, x1, ...r) => s > 0 ? bx(x0, x1, ...r) : bx(-x1, -x0, ...r); put(m(0.955, 0.967, 0.95, 1.12, -2.13, -1.83), 'carbon'); put(m(0.33, 0.352, 0.8, 1.07, -1.86, -1.7, -0.14), 'carbon'); put(m(0.9, 1.02, 0.82, 0.895, 0.64, 0.74), 'carbon') }
  for (const w of ['front', 'rear']) for (const s of [1, -1]) {
    const q = WHEEL[w], N = 12, h = q.width / 2, ringOf = (r, x) => Array.from({ length: N }, (_, i) => [s * (q.x + x), q.y + Math.cos(i / N * Math.PI * 2) * r, q.z + Math.sin(i / N * Math.PI * 2) * r])
    const band = (a, b) => { const l = []; for (let i = 0; i < N; i++) { const j = (i + 1) % N; l.push(s > 0 ? plate(a[i], a[j], b[j], b[i]) : plate(a[i], b[i], b[j], a[j])) } return joinMeshes(...l) }, face = ringOf(0.29, h - 0.02), fan = (r) => { const m = { p: [s * (q.x + h - 0.05), q.y, q.z], n: [s, 0, 0], t: [] }; r.forEach((v, i) => { m.p.push(...v); m.n.push(s, 0, 0); const a = 1 + i, b = 1 + (i + 1) % N; m.t.push(...(s > 0 ? [0, a, b] : [0, b, a])) }); return m }
    put(band(ringOf(0.36, -h), ringOf(0.36, h)), 'rubber'); put(band(ringOf(0.36, h), face), 'rubber'); put(fan(face), 'bronze')
  }
  const lamp = (which) => { const l = aero.parts(0).find((p) => p.material === which), m = toMesh(l), pieces = { p: [], n: [], t: [] }; const b = {}; for (let i = 0; i < m.p.length; i += 3) { const k = m.p[i] > 0 ? 1 : -1, q = (b[k] ??= [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]); for (let j = 0; j < 3; j++) { q[j] = Math.min(q[j], m.p[i + j]); q[j + 3] = Math.max(q[j + 3], m.p[i + j]) } } const z = which === 'lamp-tail' ? -1 : 1
    return joinMeshes(pieces, ...Object.entries(b).map(([k, [x0, y0, z0, x1, y1, z1]]) => { const e = (x) => { const t = (Math.abs(x) - Math.min(Math.abs(x0), Math.abs(x1))) / Math.abs(x1 - x0); return z > 0 ? z1 + 0.03 - (z1 - z0) * t : z0 - 0.035 + (z1 - z0) * t }; return z > 0 ? plate([x0, y0 + 0.03, e(x0)], [x1, y0 + 0.03, e(x1)], [x1, y1 - 0.03, e(x1)], [x0, y1 - 0.03, e(x0)]) : plate([x1, y0 + 0.02, e(x1)], [x0, y0 + 0.02, e(x0)], [x0, y1 - 0.02, e(x0)], [x1, y1 - 0.02, e(x1)]) })) }
  const as = (skin, m, kind) => { const n = m.p.length / 3; return { skin, positions: new Float32Array(m.p), normals: new Float32Array(m.n), uvs: m.uv && new Float32Array(m.uv), index: new Uint32Array(m.t), shade: new Float32Array(n).fill(0.8), glow: new Float32Array(n), kinds: kind } }
  // The darkness of the fine car, read at the corners: the underside is black, the arches are deep.
  const far = [as('paint', lists.paint), as('trim', dark, dark.kind), as('lamp-head', lamp('lamp-head')), as('lamp-tail', lamp('lamp-tail'))]
  bake(far.map((f) => ({ ...f, material: 'paint' })).map((f, i) => (far[i].baked = f)), { rays: 32 }); far.forEach((f) => { f.shade = f.baked.shade.map((v, i) => Math.min(1, v * 1.1) * (f.kinds?.[i] === KINDS.indexOf('bronze') ? 0.4 : 1)) }) // half of a wheel is the dark behind the spokes
  say('far version', far.reduce((s, f) => s + f.index.length / 3, 0), 'triangles:', far.map((f) => `${f.skin} ${f.index.length / 3}`).join(', '))
  return { shadow, far }
}

// ---------------------------------------------------------------- the ground under the car
/** How much of the sky the road sees, in the exact shape of the car. Row by row, z then x. */
function contact(solid) {
  const w = 104, h = 184, X = 2.05, Z = 3.55, hit = tree(solid), N = RAYS * 2, dirs = Array.from({ length: N }, (_, i) => { const r = Math.sqrt((i + 0.5) / N), a = i * 2.399963; return [r * Math.cos(a), Math.sqrt(1 - r * r), r * Math.sin(a)] }), m = new Uint8Array(w * h)
  for (let j = 0; j < h; j++) for (let i = 0; i <= (w - 1) / 2; i++) { const x = -X + (i + 0.5) / w * 2 * X, z = -Z + (j + 0.5) / h * 2 * Z, turn = ((i * 7 + j * 13) % 16) * 0.39, c = Math.cos(turn), s = Math.sin(turn); let open = 0; for (const [a, y, b] of dirs) if (hit(x, 0.002, z, a * c - b * s, y, a * s + b * c, 6) < 0) open++
    const edge = Math.min(1, (X - Math.abs(x)) / 0.45) * Math.min(1, (Z - Math.abs(z)) / 0.5), v = 1 - (1 - open / N) * edge * edge * (3 - 2 * edge); m[j * w + i] = m[j * w + w - 1 - i] = Math.round(v * 255) }
  return { w, h, x: X, z: Z, data: m }
}

// ---------------------------------------------------------------- file
const oct = (x, y, z) => { const s = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1; let u = x / s, v = y / s; if (z < 0) [u, v] = [(1 - Math.abs(v)) * (u < 0 ? -1 : 1), (1 - Math.abs(u)) * (v < 0 ? -1 : 1)]; return [Math.round(u * 32767), Math.round(v * 32767)] }
const chunks = []; let size = 0
/** Lays numbers into the file, returns their place in bytes from the end of the head. */
const lay = (a) => { const at = size, b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); chunks.push([at, b]); size += (b.length + 3) & ~3; return at }
/** Triangles in an order that the graphics card likes: corners are used again while they are still warm. */
function warm(index, n) {
  const T = index.length / 3, of = Array.from({ length: n }, () => []); for (let i = 0; i < index.length; i++) of[index[i]].push(Math.floor(i / 3))
  const done = new Uint8Array(T), res = [], recent = []; let next = 0
  const take = (t) => { done[t] = 1; for (let k = 0; k < 3; k++) { const v = index[t * 3 + k]; res.push(v); const i = recent.indexOf(v); if (i >= 0) recent.splice(i, 1); recent.unshift(v) } recent.length = Math.min(recent.length, 24) }
  while (res.length < index.length) { let best = -1, bs = -1; for (let r = 0; r < recent.length; r++) for (const t of of[recent[r]]) if (!done[t]) { let s = 0; for (let k = 0; k < 3; k++) { const i = recent.indexOf(index[t * 3 + k]); if (i >= 0) s += 26 - i } if (s > bs) { bs = s; best = t } } if (best < 0) { while (done[next]) next++; best = next } take(best) }
  return res
}
/** One shape: groups by skin, each with runs of [joint, axle, kind, corners, indices]. */
function shape(items) {
  const groups = []; let min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9]
  for (const q of items) for (let i = 0; i < q.positions.length; i++) { min[i % 3] = Math.min(min[i % 3], q.positions[i]); max[i % 3] = Math.max(max[i % 3], q.positions[i]) }
  const span = max.map((v, i) => Math.max(1e-6, v - min[i]))
  for (const skin of SKINS) {
    const l = items.filter((q) => q.skin === skin); if (!l.length) continue
    // Body first, then the axles, so that a run of a wheel can be copied to the other side as a whole. Equal neighbours become one run.
    l.sort((a, b) => a.axle - b.axle || a.joint - b.joint || a.kind - b.kind); const V = l.reduce((s, q) => s + q.positions.length / 3, 0); if (V > 65535) throw new Error(`${skin}: ${V} corners are too many for one group`)
    const pos = new Uint16Array(V * 3), nor = new Int16Array(V * 2), more = new Uint8Array(V * 2), idx = [], runs = [], uv = l.some((q) => q.uvs && ['paint', 'carbon', 'tyre', 'blur', 'lamp-head', 'lamp-tail'].includes(skin)); const U = uv ? new Float32Array(V * 2) : null, kinds = l.some((q) => q.kinds) ? new Uint8Array(V) : null; let o = 0
    for (const q of l) {
      const n = q.positions.length / 3; for (let i = 0; i < n * 3; i++) pos[o * 3 + i] = Math.round((q.positions[i] - min[i % 3]) / span[i % 3] * 65535)
      for (let i = 0; i < n; i++) { const [a, b] = oct(q.normals[i * 3], q.normals[i * 3 + 1], q.normals[i * 3 + 2]); nor[(o + i) * 2] = a; nor[(o + i) * 2 + 1] = b; more[(o + i) * 2] = Math.round(Math.min(1, q.shade[i]) * 255); more[(o + i) * 2 + 1] = Math.round(q.glow[i] * 255); if (kinds) kinds[o + i] = q.kinds ? q.kinds[i] : q.kind }
      if (U && q.uvs) U.set(q.uvs, o * 2); for (const i of warm(q.index, n)) idx.push(i + o)
      const r = runs[runs.length - 1]; if (r && r[0] === q.joint && r[1] === q.axle && r[2] === q.kind) { r[3] += n; r[4] += q.index.length } else runs.push([q.joint, q.axle, q.kind, n, q.index.length]); o += n
    }
    const g = { skin, corners: V, indices: idx.length, runs, pos: lay(pos), nor: lay(nor), more: lay(more), index: lay(new Uint16Array(idx)) }; if (kinds) g.kinds = lay(kinds)
    if (U) { const lo = [1e9, 1e9], hi = [-1e9, -1e9]; U.forEach((v, i) => { lo[i % 2] = Math.min(lo[i % 2], v); hi[i % 2] = Math.max(hi[i % 2], v) }); g.uvMin = lo; g.uvSize = hi.map((v, i) => Math.max(1e-9, v - lo[i])); g.uv = lay(Uint16Array.from(U, (v, i) => Math.round((v - lo[i % 2]) / g.uvSize[i % 2] * 65535))) }
    groups.push(g)
  }
  return { min, span, groups }
}
const item = (p) => { const [skin, kind] = skinOf(p); return { ...p, kinds: skin === 'paint' ? p.kinds : undefined, skin, kind, joint: jointOf(p), axle: !wheelPart(p) ? 0 : p.name.includes(' front ') ? 1 : 2 } }

const L = [2, 1, 0].map(level), solid = [...L[0].car.filter((p) => p.material !== 'glass'), ...wheels.placed(2)], { shadow, far } = outlines([...L[0].car, ...wheels.placed(2)])
const under = contact([...L[1].car.filter((p) => p.material !== 'glass'), ...wheels.placed(1)]); say('ground', Math.min(...under.data), 'to', Math.max(...under.data)); void solid
const veil = ['front', 'rear'].flatMap((a, i) => { const s = L[0].wheels.find((p) => p.name === `wheel ${a} spokes`), maps = [26, 100].map((sweep) => wheels.blurMap(s, { sweep, dense: 1.5 })); return [{ a, ...maps[0], deep: maps[1].data, i }] })
const vw = veil[0].width, vh = veil[0].height, veilData = new Uint8Array(vw * vh * 2 * 4); veil.forEach((v) => { for (let i = 0; i < vw * vh; i++) { const o = (Math.floor(i / vw) * 2 * vw + v.i * vw + i % vw) * 4; veilData[o] = v.data[i * 4]; veilData[o + 1] = v.data[i * 4 + 3]; veilData[o + 2] = v.deep[i * 4]; veilData[o + 3] = v.deep[i * 4 + 3] } })

const pipes = aero.parts(1).find((p) => p.name === 'rear pipe'), px = Array.from(pipes.positions).filter((_, i) => i % 3 === 0).filter((v) => v > 0), pipe = (Math.min(...px) + Math.max(...px)) / 2, F = WHEEL.front, R = WHEEL.rear
const sockets = {
  'wheel front left': [F.x, F.y, F.z], 'wheel front right': [-F.x, F.y, F.z], 'wheel rear left': [R.x, R.y, R.z], 'wheel rear right': [-R.x, R.y, R.z],
  'tyre front left': [F.x, 0, F.z], 'tyre front right': [-F.x, 0, F.z], 'tyre rear left': [R.x, 0, R.z], 'tyre rear right': [-R.x, 0, R.z],
  steering: [...cabin.STEERING.at], 'steering axis': [...cabin.STEERING.axis], head: [...cabin.HEAD.at], eye: [0.315, 0.98, 0.26], bonnet: [0, 0.95, 0.95],
  'exhaust left': [pipe, 0.503, -2.03], 'exhaust right': [-pipe, 0.503, -2.03], 'lamp head left': [0.72, 0.41, 2.1], 'lamp head right': [-0.72, 0.41, 2.1], 'lamp tail left': [0.69, 0.68, -1.9], 'lamp tail right': [-0.69, 0.68, -1.9],
  'wing tip left': [0.96, 1.09, -2.1], 'wing tip right': [-0.96, 1.09, -2.1],
}
const head = { v: 1, kinds: KINDS, levels: L.map((l) => shape([...l.car, ...l.wheels].map(item))), far: shape(far.map((f) => ({ ...f, joint: 0, kind: 0, axle: 0 }))) }
{ const n = shadow.p.length / 3, p = new Uint16Array(n * 3), min = [0, 1, 2].map((k) => Math.min(...shadow.p.filter((_, i) => i % 3 === k))), span = [0, 1, 2].map((k) => Math.max(...shadow.p.filter((_, i) => i % 3 === k)) - min[k]); shadow.p.forEach((v, i) => { p[i] = Math.round((v - min[i % 3]) / span[i % 3] * 65535) }); head.shadow = { min, span, corners: n, indices: shadow.t.length, pos: lay(p), index: lay(new Uint16Array(shadow.t)) } }
head.under = { w: under.w, h: under.h, x: under.x, z: under.z, at: lay(under.data) }; head.veil = { w: vw * 2, h: vh, at: lay(veilData) }; head.wheel = { front: { radius: F.radius, width: F.width, x: F.x }, rear: { radius: R.radius, width: R.width, x: R.x } }; head.sockets = sockets
const text = new TextEncoder().encode(JSON.stringify(head, (_, v) => typeof v === 'number' && !Number.isInteger(v) ? +v.toFixed(6) : v)), start = 8 + ((text.length + 3) & ~3), file = new Uint8Array(start + size).fill(32, 8, start); file.set([82, 65, 67, 69]); new DataView(file.buffer).setUint32(4, start - 8, true); file.set(text, 8); for (const [at, b] of chunks) file.set(b, start + at)
mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, file)
const MB = file.length / 1048576; say(`${out}: ${MB.toFixed(2)} MB${MB > 2.5 ? ', TOO BIG (2.5)' : ''}`)
if (triangles(shadow) > 2500) say('TOO MANY triangles in the shadow copy')
head.levels.forEach((l, i) => say(`level ${i}: ${l.groups.map((g) => `${g.skin} ${g.indices / 3}`).join(', ')}`))
say(faults.length ? `faults in small faces:\n         ${faults.join('\n         ')}` : 'no faults')
