import { Rng, shade, TAU, THREE } from '@coinop/engine'

// Drawings of the landmarks. Each function adds shapes to a sculpt standing at the
// origin. p holds the colours: main, trim, glow, roof, dark, pane, leaf, rock.

/** Flat box, for the hundreds of small panes and planks. */
const slab = (s, size, o) => s.geometry(new THREE.BoxGeometry(...size), { shade: 0, ...o })

export function gantry(s, p, w) {
  s.mirror((k) => {
    s.lathe([[1.15, -1.5], [1.15, 0.5], [0.8, 0.7], [0.62, 3], [0.55, 7.4]], { at: [k * w / 2, 0, 0], color: p.trim, seg: 18, shade: 0.2 })
    s.torus(0.85, 0.13, { at: [k * w / 2, 0.75, 0], color: p.main }); s.torus(0.62, 0.1, { at: [k * w / 2, 5.4, 0], color: p.main })
    s.lathe([[0.75, 7.3], [0.95, 7.6], [0.75, 8.2], [0.2, 9.2], [0, 9.3]], { at: [k * w / 2, 0, 0], color: p.roof, seg: 18 })
    s.ball(0.24, { at: [k * w / 2, 9.45, 0], color: p.glow, glow: 2.6 })
  })
  s.box([w + 0.6, 2.3, 0.7], { at: [0, 6.6, 0], color: p.main, round: 0.28 })
  s.box([w - 1.6, 0.16, 0.85], { at: [0, 5.55, 0], color: p.glow, glow: 1.9, round: 0.06 })
  s.box([w - 1.2, 0.2, 0.95], { at: [0, 7.72, 0], color: p.trim, round: 0.08 })
  // Both faces carry a wave and a row of start lights.
  for (const f of [1, -1]) s.group({ rot: [0, f > 0 ? 0 : Math.PI, 0] }, () => {
    for (let i = 0; i < 9; i++) s.torus(0.72, 0.1, { at: [(i - 4) * 1.44, 6.42, 0.36], rot: [Math.PI / 2, 0, 0], arc: 0.5, color: i % 2 ? p.trim : shade(p.main, 0.35), seg: 12 })
    for (let i = 0; i < 3; i++) s.ball([0.3, 0.3, 0.14], { at: [(i - 1) * 1.05, 5.05, 0.1], color: i === 1 ? p.glow : p.pane, glow: 2.6 })
    s.box([3.6, 0.95, 0.24], { at: [0, 5.05, 0], color: p.dark, round: 0.16 })
  })
}

/** Stepped seats with a crowd under an awning. Faces +Z. */
export function stand(s, p, seed) {
  const r = new Rng(seed * 17 + 3), W = 18, looks = [p.main, p.trim, p.glow, '#f2b14c', '#7f6bb0', '#5c8fd6', '#ef8fa0']
  for (let i = 0; i < 4; i++) { s.box([W, 0.9 + i * 0.85, 1.5], { at: [0, (0.9 + i * 0.85) / 2, 2.2 - i * 1.5], color: i % 2 ? p.trim : shade(p.trim, -0.08), round: 0.1, seg: 1 }); slab(s, [W + 0.1, 0.14, 0.2], { at: [0, 0.9 + i * 0.85, 2.9 - i * 1.5], color: p.main }) }
  for (let row = 0; row < 4; row++) for (let i = 0; i < 15; i++) {
    if (r.chance(0.16)) continue
    const x = (i - 7) * 1.14 + r.range(-0.16, 0.16), y = 0.9 + row * 0.85, z = 2.05 - row * 1.5, c = r.pick(looks), h = r.range(0.92, 1.1)
    s.lathe([[0.27, 0], [0.25, 0.4 * h], [0.17, 0.76 * h], [0, 0.82 * h]], { at: [x, y, z], color: c, seg: 7 }); s.ball(0.2, { at: [x, y + 1.0 * h, z + 0.03], color: r.pick(['#e8b48e', '#b97c54', '#8a5638', '#f3cdaa']), seg: 6 })
    if (r.chance(0.4)) s.ball([0.215, 0.13, 0.225], { at: [x, y + 1.0 * h + 0.09, z], color: r.pick(looks), seg: 6 })
    if (r.chance(0.3)) s.mirror((k) => slab(s, [0.12, 0.5, 0.12], { at: [x + k * 0.3, y + 1.0, z], rot: [0, 0, -k * 0.5], color: c }))
  }
  s.mirror((k) => { s.cylinder(0.12, 0.1, 6.6, { at: [k * W * 0.46, 3.3, -2.9], color: p.dark, seg: 8 }); s.cylinder(0.1, 0.08, 5.4, { at: [k * W * 0.46, 2.7, 3.1], color: p.dark, seg: 8 }) })
  const n = 12
  for (let i = 0; i < n; i++) s.loft([{ at: [(i - (n - 1) / 2) * (W / n), 6.7, -3.6], w: W / n / 2, d: 0.07, n: 6 }, { at: [(i - (n - 1) / 2) * (W / n), 6.45, 0], w: W / n / 2, d: 0.07, n: 6 }, { at: [(i - (n - 1) / 2) * (W / n), 5.35, 3.6], w: W / n / 2, d: 0.07, n: 6 }], { color: i % 2 ? p.main : p.trim, seg: 8 })
}

export function lighthouse(s, p) {
  const R = (y) => 3.3 - y * 0.062, bands = 6, H = 21
  s.lathe([[0, -3], [6, -3], [6.2, 0.4], [5.6, 0.9], [0, 0.9]], { color: p.trim, seg: 28 })
  for (let i = 0; i < bands; i++) { const a = 0.8 + (i / bands) * H, b = 0.8 + ((i + 1) / bands) * H; s.lathe([[R(a), a], [R(b), b]], { color: i % 2 ? p.trim : p.main, seg: 30, shade: 0.06 }) }
  s.lathe([[R(H), 21.6], [3.1, 22], [3.2, 22.5], [2.9, 22.6], [0, 22.6]], { color: p.trim, seg: 30 })
  s.torus(3, 0.07, { at: [0, 23.7, 0], color: p.dark }); for (let i = 0; i < 14; i++) s.cylinder(0.05, 0.05, 1.2, { at: [Math.sin((i / 14) * TAU) * 3, 23.1, Math.cos((i / 14) * TAU) * 3], color: p.dark, seg: 6 })
  s.cylinder(1.5, 1.5, 3, { at: [0, 24.2, 0], color: p.pane, glow: 2.2, seg: 20 })
  for (let i = 0; i < 8; i++) s.cylinder(0.09, 0.09, 3.1, { at: [Math.sin((i / 8) * TAU) * 1.62, 24.2, Math.cos((i / 8) * TAU) * 1.62], color: p.dark, seg: 6 })
  s.lathe([[2.3, 25.7], [2.2, 26], [1.4, 27.2], [0.3, 28], [0, 28.05]], { color: p.roof, seg: 24 }); s.ball(0.32, { at: [0, 28.3, 0], color: p.glow, glow: 2 })
  for (let i = 0; i < 4; i++) s.group({ rot: [0, i * 1.7 + 0.4, 0] }, () => { s.box([1, 1.7, 0.5], { at: [0, 5.2 + i * 4, R(5 + i * 4) - 0.08], color: p.trim, round: 0.18 }); s.box([0.6, 1.2, 0.5], { at: [0, 5.2 + i * 4, R(5 + i * 4) + 0.03], color: p.pane, glow: 1.2, round: 0.14 }) })
  s.group({ at: [6.8, 0, -1] }, () => house(s, p, 3))
}

/** Tower of a windmill. The sails turn on their own, see scenery.js. Faces +Z. */
export function windmill(s, p) {
  s.lathe([[0, -2], [3.6, -2], [3.5, 0.5], [2.9, 4], [2.5, 8.2], [2.6, 8.5], [0, 8.5]], { color: p.trim, seg: 22, shade: 0.22 })
  s.lathe([[2.95, 8.4], [2.7, 9.2], [1.5, 11], [0.3, 11.9], [0, 12]], { color: p.roof, seg: 22, shade: 0.2 })
  s.torus(2.8, 0.16, { at: [0, 8.45, 0], color: p.main }); s.cylinder(0.4, 0.34, 1.6, { at: [0, 9.4, 2.2], rot: [Math.PI / 2, 0, 0], color: p.dark })
  s.box([1.5, 2.5, 0.5], { at: [0, 1.4, 3.15], color: p.main, round: 0.2 }); s.box([1.05, 2, 0.5], { at: [0, 1.25, 3.25], color: p.dark, round: 0.16 })
  for (const [a, y] of [[1.2, 3.4], [-1.2, 5.6], [0, 6.2], [2.7, 4.4]]) s.group({ rot: [0, a, 0] }, () => { s.box([0.95, 1.2, 0.4], { at: [0, y, 2.78 - y * 0.035], color: p.main, round: 0.14 }); s.box([0.6, 0.85, 0.4], { at: [0, y, 2.86 - y * 0.035], color: p.pane, glow: 1.3, round: 0.1 }) })
}

export function observatory(s, p) {
  s.lathe([[0, -3], [9, -3], [9.2, 0.6], [8.6, 1], [0, 1]], { color: shade(p.trim, -0.08), seg: 32 })
  s.lathe([[6.4, 0.9], [6.4, 5.4], [6.8, 5.7], [6.8, 6.3], [6.2, 6.5], [0, 6.5]], { color: p.trim, seg: 36, shade: 0.15 })
  s.ball([6, 6, 6], { at: [0, 6.4, 0], color: p.main, seg: 34, shade: 0.05, rough: 0.5 })
  for (const a of [-0.5, 0.5]) s.torus(6.02, 0.16, { at: [a * 3.1, 6.4, 0], rot: [0, 0, Math.PI / 2], color: p.trim, seg: 30 })
  s.group({ at: [0, 6.6, 0], rot: [0.72, 0, 0] }, () => { s.cylinder(1.25, 1.25, 7.4, { at: [0, 0.4, 3.6], rot: [Math.PI / 2, 0, 0], color: p.dark, seg: 20 }); s.torus(1.28, 0.16, { at: [0, 0.4, 7.2], rot: [Math.PI / 2, 0, 0], color: p.trim }); s.cylinder(1.02, 1.02, 0.2, { at: [0, 0.4, 7.25], rot: [Math.PI / 2, 0, 0], color: p.glow, glow: 2 }) })
  for (let i = 0; i < 9; i++) s.group({ rot: [0, (i / 9) * TAU + 0.35, 0] }, () => { s.box([1.5, 2.9, 0.5], { at: [0, 2.8, 6.3], color: shade(p.trim, 0.2), round: 0.3 }); s.box([1, 2.3, 0.5], { at: [0, 2.7, 6.42], color: p.pane, glow: 1.3, round: 0.24 }) })
}

/** White house with a door and lit windows. Faces +Z. seed picks one of four shapes. */
export function house(s, p, seed) {
  const r = new Rng(seed * 131 + 7), kind = seed % 4, w = r.range(4.6, 6), d = r.range(4.4, 5.4), h = kind === 1 ? r.range(5.8, 7) : r.range(3.7, 4.6), wall = shade(p.trim, r.range(-0.08, 0.06)), door = r.pick([p.main, p.dark, '#5a8fc4'])
  s.box([w, h + 2, d], { at: [0, h / 2 - 1, 0], color: wall, round: 0.25, seg: 1, shade: 0.1 })
  if (kind === 2) { s.box([w + 0.3, 0.4, d + 0.3], { at: [0, h, 0], color: wall, round: 0.16, seg: 1 }); s.ball([w * 0.36, w * 0.36, w * 0.36], { at: [0, h, 0], color: '#4f86c6', seg: 20 }); s.ball(0.2, { at: [0, h + w * 0.38, 0], color: p.glow, glow: 1.8, seg: 8 }) }
  else if (kind === 3) { s.box([w + 0.35, 0.45, d + 0.35], { at: [0, h, 0], color: wall, round: 0.16, seg: 1 }); s.box([w * 0.5, 1.8, d * 0.5], { at: [-w * 0.16, h + 0.9, -d * 0.1], color: wall, round: 0.2, seg: 1 }); s.box([w * 0.56, 0.3, d * 0.56], { at: [-w * 0.16, h + 1.8, -d * 0.1], color: p.roof, round: 0.12, seg: 1 }) }
  else { const g = new THREE.BufferGeometry(), a = w / 2 + 0.45, b = d / 2 + 0.4, t = h + 1.9, y = h - 0.1; g.setAttribute('position', new THREE.Float32BufferAttribute([-a, y, b, a, y, b, a * 0.55, t, 0, -a, y, b, a * 0.55, t, 0, -a * 0.55, t, 0, a, y, -b, -a, y, -b, -a * 0.55, t, 0, a, y, -b, -a * 0.55, t, 0, a * 0.55, t, 0, a, y, b, a, y, -b, a * 0.55, t, 0, -a, y, -b, -a, y, b, -a * 0.55, t, 0], 3)); s.geometry(g, { color: shade(p.roof, r.range(-0.08, 0.08)), shade: 0.05 }); s.box([w + 0.8, 0.22, d + 0.7], { at: [0, h - 0.12, 0], color: shade(p.trim, -0.15), round: 0.09, seg: 1 }); s.box([0.6, 1.3, 0.6], { at: [w * 0.28, h + 1.5, -0.7], color: wall, round: 0.1, seg: 1 }) }
  s.box([1.45, 2.5, 0.3], { at: [w * 0.12, 1.25, d / 2], color: shade(wall, 0.3), round: 0.1, seg: 1 }); s.box([1.05, 2.15, 0.3], { at: [w * 0.12, 1.1, d / 2 + 0.05], color: door, round: 0.1, seg: 1 })
  for (const [side, len, off] of [[0, w, d / 2], [1, d, w / 2], [2, w, d / 2], [3, d, w / 2]]) s.group({ rot: [0, side * Math.PI / 2, 0] }, () => {
    for (let y = side === 0 ? 3.4 : 1.9; y < h - 0.6; y += 2.1) for (const x of [-len * 0.27, len * 0.27]) { const on = r.chance(0.55); slab(s, [1.15, 1.25, 0.16], { at: [x, y, off], color: door }); slab(s, [0.68, 1, 0.2], { at: [x, y, off + 0.03], color: on ? p.pane : '#44526b', glow: on ? 1.5 : 0, rough: 0.3 }) }
  })
  if (kind !== 2) for (let i = 0; i < 4; i++) slab(s, [2.4 / 4, 0.09, 1.3], { at: [w * 0.12 + (i - 1.5) * 0.6, 2.95, d / 2 + 0.6], rot: [0.35, 0, 0], color: i % 2 ? p.main : p.trim })
}

export function balloon(s, p, i) {
  const a = [p.main, p.glow, '#f2b14c', p.main, '#7f6bb0'][i % 5], n = 14, prof = [[0.8, -3.4], [1.9, -1.8], [3.3, 0.4], [3.9, 2.4], [3.6, 4.4], [2.4, 6], [0.9, 6.7], [0.1, 6.8]]
  for (let k = 0; k < n; k++) {
    const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 2, (k / n) * TAU, TAU / n)
    s.geometry(g, { color: k % 2 ? p.trim : a, shade: 0.05, rough: 0.6, glow: 0.05 })
  }
  s.torus(0.82, 0.1, { at: [0, -3.4, 0], color: p.dark }); s.ball([0.3, 0.6, 0.3], { at: [0, -3.9, 0], color: '#ffb35c', glow: 3 })
  s.mirror((k) => s.mirror((q) => s.cylinder(0.03, 0.03, 2, { at: [k * 0.6, -4.5, q * 0.6], color: p.dark, seg: 4 })))
  s.box([1.5, 1, 1.5], { at: [0, -5.8, 0], color: '#a8764a', round: 0.18 }); s.box([1.65, 0.18, 1.65], { at: [0, -5.3, 0], color: a, round: 0.08 })
}

export function boat(s, p, sail, seed) {
  const c = Math.abs(seed) % 3 < 1 ? p.main : Math.abs(seed) % 3 < 2 ? '#4f86c6' : p.trim
  s.loft([{ at: [0, 0.35, -2.6], w: 0.75, d: 0.45, n: 2.6 }, { at: [0, 0.25, -1.4], w: 1.05, d: 0.6, n: 2.4 }, { at: [0, 0.25, 0.6], w: 1.05, d: 0.6, n: 2.2 }, { at: [0, 0.4, 2.2], w: 0.55, d: 0.45, n: 1.8 }, { at: [0, 0.65, 3.1], w: 0.08, d: 0.2 }], { color: c, seg: 16 })
  s.loft([{ at: [0, 0.86, -2.5], w: 0.78, d: 0.09, n: 3 }, { at: [0, 0.86, -1.2], w: 1.08, d: 0.09, n: 3 }, { at: [0, 0.86, 0.7], w: 1.04, d: 0.09, n: 3 }, { at: [0, 0.96, 2.3], w: 0.5, d: 0.08, n: 2 }], { color: p.trim, seg: 12 })
  s.box([1.1, 0.7, 1.3], { at: [0, 1.2, -1.2], color: p.trim, round: 0.16 }); s.box([1.2, 0.12, 1.5], { at: [0, 1.6, -1.2], color: c, round: 0.05 }); s.box([0.8, 0.3, 0.06], { at: [0, 1.25, -0.54], color: p.pane, glow: 1.4, round: 0.02 })
  s.cylinder(0.07, 0.04, 6.4, { at: [0, 4, 0.5], color: p.dark, seg: 7 })
  if (!sail) return
  for (const f of [1, -1]) { const g = new THREE.BufferGeometry(); const v = [[0, 1.5, 0.3], [0, 7, 0.45], [0.55 , 1.6, -2.7], [0, 1.6, 0.8], [0, 6.4, 0.6], [0.35, 1.5, 2.8]]; g.setAttribute('position', new THREE.Float32BufferAttribute((f > 0 ? [0, 1, 2, 3, 5, 4] : [0, 2, 1, 3, 4, 5]).flatMap((i) => v[i]), 3)); s.geometry(g, { color: Math.abs(seed) % 2 < 1 ? p.trim : shade(p.main, 0.25), shade: 0, rough: 0.9 }) }
}

export function seaArch(s, c, seed) {
  const o = (k) => ({ seed: seed + k, color: shade(c.rock, (k % 3) * 0.05 - 0.05), surface: 'rock', rugged: 1.2 })
  s.rock([13, 40, 14], { at: [-13, 8, 0], ...o(1) }); s.rock([11, 34, 12], { at: [13, 7, 1], ...o(2) }); s.rock([15, 14, 14], { at: [-9, 23, 0], ...o(3) }); s.rock([20, 11, 12], { at: [2, 26, 0], ...o(4) }); s.rock([13, 13, 12], { at: [11, 20, 0], ...o(5) }); s.rock([9, 10, 9], { at: [-22, 2, 3], ...o(6) }); s.rock([8, 7, 8], { at: [22, 1, -2], ...o(7) })
  s.puff([14, 3, 9], { at: [1, 31.5, 0], seed, color: c.moss ?? '#7f8f4a', surface: 'rock', detail: 2 }); s.puff([7, 2.4, 6], { at: [-11, 29.5, 0], seed: seed + 1, color: c.moss ?? '#7f8f4a', surface: 'rock', detail: 2 })
}

/** Stone sun around the big jump. Centre of the ring at the origin, you fly along Z. */
export function sunRing(s, p, r) {
  s.torus(r, 0.95, { rot: [Math.PI / 2, 0, 0], color: p.trim, seg: 48 })
  s.torus(r - 0.95, 0.16, { rot: [Math.PI / 2, 0, 0], color: p.glow, glow: 2.4, seg: 48 })
  for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU; if (Math.cos(a) < -0.75) continue; s.group({ rot: [0, 0, -a] }, () => s.loft([{ at: [0, r + 0.7, 0], w: 0.95, d: 0.5, n: 2.6 }, { at: [0, r + (i % 2 ? 2.2 : 3.4), 0], w: 0.16, d: 0.14, n: 2 }], { color: i % 2 ? p.main : p.roof, seg: 10 })) }
}
