import { PERSON, TAU, defineCreature, defineLook, shade } from '@coinop/engine'

// How the army looks: old armour with nobody in it, held up by a pale light.
// People are drawn with the tailor k (see defineLook), the kite with joints.

const IRON = '#8b949c', RUST = '#93603f', CLOTH = '#6f665a', DARK = '#17181b', LIGHT = '#a9e4ee'
const iron = { metal: 0.4, rough: 0.46 }, worn = { metal: 0.2, rough: 0.7 }
const colors = (more) => ({ main: IRON, trim: RUST, cloth: CLOTH, dark: DARK, skin: DARK, hair: DARK, metal: '#b3bac0', glow: LIGHT, ...more })
const look = (name, o, draw) => defineLook(name, { ...PERSON, heads: 6.3, height: 1.9, bulk: 1, hair: 'none', ownHead: true, ...o, colors: colors(o.colors), draw })

/** Torn cloth along a hem. */
function rags(k, color, y, wide, long, n = 11) {
  const { s } = k, r = (v) => k.r(v)
  for (let i = 0; i < n; i++) { const a = (i / n) * TAU, l = long * (0.7 + ((i * 7) % 5) * 0.13); s.spike([Math.sin(a) * r(wide), k.y(y), Math.cos(a) * r(wide * 0.86)], [Math.sin(a) * r(wide * 1.18), k.y(y) - r(l), Math.cos(a) * r(wide)], r(0.034), { color: i % 2 ? color : shade(color, -0.25), bone: 'hips', seg: 5 }) }
}
/** Breastplate, shoulder plates and shin plates. */
function plates(k, color, o = {}) {
  const { s, d } = k, r = (v) => k.r(v), big = o.shoulder ?? 1
  s.loft([{ at: [0, k.y(0.28), r(0.012)], w: r(0.108), d: r(0.088), n: 2.6 }, { at: [0, k.y(0.55), r(0.014)], w: r(0.136), d: r(0.108), n: 2.7 }, { at: [0, k.y(0.82), r(0.006)], w: k.wide * 0.98, d: r(0.092), n: 2.5 }], { color, bone: 'chest', seg: 14, ...iron })
  s.box([r(0.012), r(0.17), r(0.012)], { at: [0, k.y(0.56), r(0.122)], color: shade(color, 0.12), bone: 'chest', ...iron })
  s.mirror((q) => {
    const arm = q > 0 ? 'armL' : 'armR'
    // Three plates that overlap, the lowest first.
    for (let i = 2; i >= 0; i--) s.ball([r((0.066 - i * 0.006) * big), r(0.034 * big), r((0.074 - i * 0.007) * big)], { at: [q * (k.wide + r(0.004 + i * 0.012)), d.shY + r(0.03 - i * 0.032 * big), 0], rot: [0, 0, -q * (0.25 + i * 0.22)], color: shade(q > 0 || !o.odd ? color : k.C.trim, -i * 0.12), bone: arm, seg: 12, ...iron })
    s.loft([{ at: [q * d.hipX, d.kneeY - r(0.02), r(0.012)], w: r(0.055) }, { at: [q * d.hipX, d.ankle + r(0.03), r(0.008)], w: r(0.044) }], { color: shade(color, -0.1), bone: q > 0 ? 'shinL' : 'shinR', seg: 10, ...worn })
  })
}
/** Helmet with nothing inside but two lights. */
function helmet(k, color, o = {}) {
  const { C } = k
  k.onHead((s, h, w) => {
    s.ball([w * 0.82, h * 0.4, w * 0.8], { at: [0, -h * 0.02, 0], color: '#050506', rough: 1, seg: 12 })
    s.loft([{ at: [0, h * 0.02, -w * 0.05], w: w * 1.02, d: w * 1.08 }, { at: [0, h * 0.26, -w * 0.05], w: w * 1.04, d: w * 1.1 }, { at: [0, h * 0.44, -w * 0.05], w: w * 0.8, d: w * 0.86 }, { at: [0, h * 0.56, -w * 0.05], w: w * 0.3, d: w * 0.34 }], { color, seg: 14, ...iron })
    s.loft([{ at: [0, -h * 0.5, -w * 0.18], w: w * 0.94, d: w * 0.8 }, { at: [0, h * 0.06, -w * 0.16], w: w * 1.04, d: w * 0.92 }], { color: shade(color, -0.12), seg: 14, ...iron })
    s.box([w * 0.2, h * 0.5, w * 0.14], { at: [0, -h * 0.12, w * 1.02], color: shade(color, 0.1), ...iron })
    s.mirror((q) => { s.ball([w * 0.24, h * 0.062, w * 0.12], { at: [q * w * 0.42, -h * 0.06, w * 0.84], color: C.glow, glow: 7, seg: 8 }); s.box([w * 0.12, h * 0.42, w * 0.6], { at: [q * w * 0.98, -h * 0.24, w * 0.42], rot: [0, 0, -q * 0.08], color: shade(color, -0.08), ...iron }) })
    o.top?.(s, h, w)
  })
}
const hood = (k, color) => k.onHead((s, h, w) => {
  s.loft([{ at: [0, -h * 0.6, -w * 0.1], w: w * 1.3, d: w * 1.1 }, { at: [0, -h * 0.16, -w * 0.14], w: w * 0.98, d: w * 0.98 }, { at: [0, h * 0.24, -w * 0.12], w: w * 0.9, d: w * 0.98 }, { at: [0, h * 0.46, -w * 0.3], w: w * 0.52, d: w * 0.62 }, { at: [0, h * 0.55, -w * 0.66], w: w * 0.1 }], { color, seg: 14 })
  s.ball([w * 0.66, h * 0.36, w * 0.4], { at: [0, -h * 0.04, w * 0.62], color: '#050506', rough: 1, seg: 12 })
  s.mirror((q) => s.ball([w * 0.17, h * 0.062, w * 0.1], { at: [q * w * 0.3, -h * 0.02, w * 0.97], color: k.C.glow, glow: 7, seg: 8 }))
})
function spear(k, long, o = {}) { const { s, d } = k, r = (v) => k.r(v), x = -k.wide - r(0.02), y = d.shY - d.up - d.lo, b = o.bone ?? 'handR'; s.cylinder(r(0.011), r(0.013), long, { at: [x, y + long * 0.18, r(0.03)], color: '#5b4a3a', bone: b, seg: 6 }); s.loft([{ at: [x, y + long * 0.67, r(0.03)], w: r(0.012) }, { at: [x, y + long * 0.72, r(0.03)], w: r(0.034), d: r(0.01) }, { at: [x, y + long * 0.84, r(0.03)], w: r(0.003) }], { color: '#a7adb3', bone: b, seg: 8, ...iron }) }

look('husk', {}, (k) => { const { C } = k; k.torso(C.cloth).arms({ sleeve: C.cloth, glove: DARK }).legs(shade(C.cloth, -0.2), { baggy: 0.3 }).boots(DARK, { high: 0.3 }).belt(C.trim, { buckle: C.metal }); rags(k, C.cloth, 0.06, 0.1, 0.17); plates(k, C.main, { odd: true }); helmet(k, C.main); spear(k, 1.75) })

look('dasher', { height: 1.78, bulk: 0.78, colors: { main: '#96795a', cloth: '#7d664c', glow: '#ffd98a' } }, (k) => {
  const { C, s } = k, r = (v) => k.r(v); k.torso(C.cloth).arms({ sleeve: C.cloth, glove: DARK }).legs('#4a443d', { thin: 0.9 }).boots('#4d3d30', { high: 0.6 }).belt(DARK); rags(k, C.main, 0.12, 0.1, 0.3, 9); hood(k, C.main)
  s.loft([{ at: [0, k.y(0.88), -r(0.07)], w: r(0.05), d: r(0.016) }, { at: [r(0.02), k.y(0.72), -r(0.26)], w: r(0.055), d: r(0.012) }, { at: [r(0.05), k.y(0.6), -r(0.46)], w: r(0.03), d: r(0.008) }], { color: '#c4522e', bone: 'chest', seg: 8 })
})

look('shield', { height: 2, bulk: 1.2, colors: { main: '#7f8a96' } }, (k) => {
  const { C, s } = k, r = (v) => k.r(v); k.torso(C.cloth).arms({ sleeve: C.main, glove: DARK }).legs(C.cloth, { baggy: 0.4 }).boots(DARK, { high: 0.7 }).belt(C.trim, { buckle: C.metal }).skirt(shade(C.cloth, -0.1), 0.35); plates(k, C.main, { shoulder: 1.25 }); helmet(k, C.main)
  // A door-high shield in front of the chest, so it never swings away.
  s.box([r(0.36), r(0.66), r(0.03)], { at: [r(0.02), k.y(0.12), r(0.25)], rot: [-0.06, 0, 0], color: '#8a6a4c', bone: 'chest', round: 0.03, rough: 0.8 })
  for (const y of [0.76, 0.12, -0.52]) s.box([r(0.38), r(0.04), r(0.045)], { at: [r(0.02), k.y(y), r(0.255) + (0.12 - y) * r(0.012)], rot: [-0.06, 0, 0], color: C.metal, bone: 'chest', ...iron })
  s.ball([r(0.062), r(0.062), r(0.045)], { at: [r(0.02), k.y(0.34), r(0.272)], color: C.metal, bone: 'chest', seg: 12, ...iron }); s.ball([r(0.024), r(0.024), r(0.02)], { at: [r(0.02), k.y(0.34), r(0.315)], color: C.glow, glow: 4, bone: 'chest', seg: 8 })
})

look('lantern', { height: 2, bulk: 0.95, colors: { main: '#a89c62', cloth: '#7c7550', glow: '#ffd76b' } }, (k) => {
  const { C, s, d } = k, r = (v) => k.r(v), x = -k.wide - r(0.05); k.torso(C.cloth).arms({ sleeve: C.main, wide: 0.6, glove: DARK }).legs(DARK).boots(DARK).skirt(C.main, 0.95, { flare: 0.05, hem: shade(C.main, -0.3) }).belt(C.trim, { buckle: C.metal }); hood(k, C.main)
  s.tube([[x, 0.1, r(0.09)], [x, d.headY, r(0.09)], [x, d.headY + r(0.2), r(0.11)], [x, d.headY + r(0.27), r(0.2)], [x, d.headY + r(0.24), r(0.27)]], r(0.012), { color: '#5b4a3a', bone: 'chest', seg: 6 })
  s.ball([r(0.062), r(0.08), r(0.062)], { at: [x, d.headY + r(0.11), r(0.27)], color: C.glow, glow: 6, bone: 'chest', seg: 10 }); for (const y of [0.03, 0.195]) s.cylinder(r(0.05), r(0.064), r(0.02), { at: [x, d.headY + r(y), r(0.27)], color: C.metal, bone: 'chest', seg: 8, ...iron })
})

look('heap', { height: 2.35, heads: 7.4, bulk: 1.7, colors: { main: '#8a6350', trim: '#8b949c', glow: '#ff9d62' } }, (k) => {
  const { C, s } = k, r = (v) => k.r(v); k.torso(C.cloth, { belly: 0.03 }).arms({ sleeve: C.main, glove: DARK, wide: 0.3, big: 1.5 }).legs(C.cloth, { baggy: 0.7 }).boots(DARK, { high: 0.6, big: 1.2 }); plates(k, C.main, { shoulder: 1.5, odd: true }); helmet(k, C.trim)
  // Plates, blades and wheels of a whole battlefield on its back.
  for (const [x, y, z, a, b, c, w, h] of [[-0.09, 0.9, -0.13, 0.4, 0.3, 0.5, 0.16, 0.2], [0.1, 0.72, -0.15, 0.2, -0.4, -0.6, 0.18, 0.15], [0, 0.42, -0.16, -0.2, 0.1, 0.9, 0.2, 0.17], [0.13, 1.02, -0.05, 0.7, 0.2, -0.3, 0.13, 0.15], [-0.15, 0.6, -0.08, 0.1, 0.9, 0.2, 0.13, 0.19]]) s.box([r(w), r(h), r(0.022)], { at: [r(x), k.y(y), r(z)], rot: [a, b, c], color: (x * 100) % 2 > 0.5 ? C.trim : shade(C.main, x), bone: 'chest', round: 0.02, ...worn })
  for (const [x, y, lean] of [[-0.06, 1.2, -0.35], [0.05, 1.32, 0.25], [0.14, 1.12, 0.6]]) s.box([r(0.022), r(0.4), r(0.01)], { at: [r(x), k.y(y), -r(0.14)], rot: [-0.3, 0, -lean], color: '#9aa1a8', bone: 'chest', ...iron })
})
look('scrap', { height: 1.25, heads: 4.6, bulk: 1, colors: { main: '#8a6350', glow: '#ff9d62' } }, (k) => { const { C } = k; k.torso(C.cloth).arms({ sleeve: C.cloth, glove: DARK }).legs(C.cloth).boots(DARK, { high: 0.4 }); plates(k, C.main, { shoulder: 1.2 }); helmet(k, C.main) })

defineCreature('kite', {
  colors: { main: '#8a7a68', trim: '#c2a987', dark: '#1d1c1e', glow: '#a9e4ee' }, radius: 0.55, height: 2.3, gait: [3, 1], air: true, reach: 2.4,
  // Drawn above its own origin, so it flies higher than the posts it passes.
  draw(s, C) {
    const y = 1
    s.joint('body', [0, y, 0], null).joint('tail', [0, y, -0.4])
    s.loft([{ at: [0, y, -0.5], w: 0.05 }, { at: [0, y + 0.04, -0.15], w: 0.17, d: 0.15 }, { at: [0, y + 0.07, 0.2], w: 0.19, d: 0.17 }, { at: [0, y + 0.1, 0.46], w: 0.13, d: 0.14 }], { color: C.main, bone: 'body', seg: 12 })
    s.loft([{ at: [0, y + 0.12, 0.42], w: 0.15, d: 0.15 }, { at: [0, y + 0.13, 0.62], w: 0.14, d: 0.14 }, { at: [0, y + 0.06, 0.92], w: 0.02 }], { color: '#6d757d', bone: 'body', seg: 10, metal: 0.7, rough: 0.4 })
    s.mirror((q) => s.ball([0.05, 0.03, 0.06], { at: [q * 0.1, y + 0.14, 0.68], color: C.glow, glow: 7, bone: 'body', seg: 8 }))
    s.ball([0.1, 0.1, 0.1], { at: [0, y - 0.12, 0.1], color: C.glow, glow: 5, bone: 'body', seg: 10 })
    for (const q of [1, -1]) {
      const n = q > 0 ? 'L' : 'R'
      s.joint(`wing${n}`, [q * 0.14, y + 0.08, 0.1]).joint(`tip${n}`, [q * 0.85, y + 0.14, 0.06], `wing${n}`)
      s.tube([[q * 0.12, y + 0.08, 0.2], [q * 0.5, y + 0.15, 0.3], [q * 0.88, y + 0.15, 0.2]], 0.028, { color: C.dark, bone: `wing${n}`, seg: 6 })
      s.tube([[q * 0.86, y + 0.15, 0.2], [q * 1.25, y + 0.1, 0.05], [q * 1.62, y + 0.02, -0.35]], 0.02, { color: C.dark, bone: `tip${n}`, seg: 6 })
      s.slab([[q * 0.1, y + 0.07, -0.08, 0.3, 0.014], [q * 0.5, y + 0.13, -0.06, 0.36, 0.012], [q * 0.88, y + 0.14, -0.1, 0.32, 0.01]], { color: C.main, bone: `wing${n}`, seg: 8 })
      s.slab([[q * 0.86, y + 0.14, -0.1, 0.32, 0.01], [q * 1.2, y + 0.09, -0.18, 0.26, 0.009], [q * 1.6, y + 0.02, -0.42, 0.08, 0.008]], { color: C.trim, bone: `tip${n}`, seg: 8 })
      for (const [x, l] of [[0.35, 0.3], [0.62, 0.38], [1.02, 0.3], [1.3, 0.24]]) s.spike([q * x, y + 0.1, -0.34], [q * (x + 0.05), y + 0.06, -0.34 - l], 0.07, { color: C.main, bone: x < 0.85 ? `wing${n}` : `tip${n}`, seg: 5 })
    }
    for (let i = -1; i <= 1; i++) s.slab([[i * 0.05 - 0.05, y, -0.75, 0.32, 0.01], [i * 0.05 + 0.05, y, -0.8 - Math.abs(i) * 0.1, 0.3, 0.01]], { color: i ? C.trim : C.main, bone: 'tail', seg: 8 })
  },
  pose(m) {
    const w = m.t * 7 + m.seed, f = Math.sin(w), g = Math.sin(w - 0.9), D = m.dead
    for (const [n, q] of [['L', 1], ['R', -1]]) m.rot(`wing${n}`, 0, 0, q * (0.12 + f * 0.42) * (1 - D) + q * D * 1.2).rot(`tip${n}`, 0, 0, q * (-0.1 + g * 0.5) * (1 - D) - q * D)
    m.shift('body', 0, -f * 0.09 - D * 1.2, 0).rot('body', m.leanX * 0.4 + D * 1.4, 0, m.leanZ).rot('tail', g * 0.16, Math.sin(m.t * 2) * 0.12)
  },
})

// Bosses are whole figures with a skeleton, sent one at a time.
function cloak(k, color, len) { k.skirt(color, len, { flare: 0.05, hem: shade(color, -0.35), open: true }); rags(k, color, -0.1, 0.13, 0.3, 13) }
look('warden', { height: 3.5, heads: 7.6, bulk: 1.5, colors: { main: '#8d7162', trim: '#b5713f', glow: '#ff8a4c' } }, (k) => {
  const { C, s, d } = k, r = (v) => k.r(v), x = -k.wide - r(0.02), y = d.shY - d.up - d.lo; k.torso(C.cloth).arms({ sleeve: C.main, glove: DARK, big: 1.4 }).legs(C.cloth, { baggy: 0.4 }).boots(DARK, { high: 0.8, big: 1.1 }).belt(C.trim, { buckle: C.metal, big: 1.6 }); cloak(k, C.cloth, 0.6); plates(k, C.main, { shoulder: 1.25 })
  s.mirror((q) => { for (let i = 0; i < 3; i++) s.spike([q * (k.wide + r(0.02 + i * 0.03)), d.shY + r(0.07 - i * 0.02), 0], [q * (k.wide + r(0.06 + i * 0.06)), d.shY + r(0.2 - i * 0.05), -r(0.02)], r(0.022), { color: C.trim, bone: q > 0 ? 'armL' : 'armR', ...iron }) })
  helmet(k, C.main, { top: (t, h, w) => t.mirror((q) => t.loft([{ at: [q * w * 0.7, h * 0.25, 0], w: w * 0.24 }, { at: [q * w * 1.5, h * 0.42, 0], w: w * 0.18 }, { at: [q * w * 1.75, h * 0.95, w * 0.1], w: w * 0.03 }], { color: '#b8a78c', seg: 9 })) })
  s.box([r(0.05), r(0.5), r(0.02)], { at: [x, y - r(0.3), r(0.1)], rot: [0.35, 0, 0], color: '#8d949b', bone: 'handR', ...iron }); s.box([r(0.13), r(0.025), r(0.035)], { at: [x, y - r(0.045), r(0.01)], rot: [0.35, 0, 0], color: C.trim, bone: 'handR', ...iron })
})
look('bell', { height: 3.6, heads: 7.8, bulk: 1.55, colors: { main: '#84907f', trim: '#c08d46', cloth: '#5b6a5e', glow: '#8dffcf' } }, (k) => {
  const { C, s } = k, r = (v) => k.r(v); k.torso(C.cloth, { belly: 0.02 }).arms({ sleeve: C.cloth, glove: DARK, big: 1.4, wide: 0.4 }).legs(DARK, { baggy: 0.5 }).boots(DARK, { high: 0.7 }); cloak(k, C.cloth, 0.8); plates(k, C.main, { shoulder: 1.05 }); hood(k, C.cloth)
  // The bell hangs from a yoke across the shoulders, behind the head.
  s.tube([[-r(0.34), k.y(0.86), -r(0.12)], [0, k.y(1.02), -r(0.15)], [r(0.34), k.y(0.86), -r(0.12)]], r(0.022), { color: '#4e3b2a', bone: 'chest', seg: 8 })
  s.group({ at: [0, k.y(1.0), -r(0.3)], rot: [0.12, 0, 0] }, () => { s.paint({ bone: 'chest' }); s.lathe([[0, r(0.17)], [r(0.07), r(0.16)], [r(0.1), r(0.08)], [r(0.115), -r(0.06)], [r(0.17), -r(0.17)], [r(0.15), -r(0.18)], [r(0.09), -r(0.06)], [0, r(0.06)]], { color: C.trim, seg: 18, metal: 0.8, rough: 0.35 }); s.ball(r(0.04), { at: [0, -r(0.17), 0], color: C.glow, glow: 5, seg: 10 }) })
})
look('king', { height: 4, heads: 7.8, bulk: 1.4, colors: { main: '#6b6878', trim: '#d3a951', cloth: '#4c3a5e', glow: '#d2a8ff' } }, (k) => {
  const { C, s, d } = k, r = (v) => k.r(v), x = -k.wide - r(0.03), y = d.shY - d.up - d.lo; k.torso(C.cloth).arms({ sleeve: C.main, glove: DARK, big: 1.2 }).legs(DARK, { baggy: 0.3 }).boots(C.main, { high: 0.9 }).belt(C.trim, { buckle: C.glow, big: 1.5 }); cloak(k, C.cloth, 0.95); plates(k, C.main, { shoulder: 1.15 })
  helmet(k, C.main, { top: (t, h, w) => { t.torus(w * 1.06, h * 0.05, { at: [0, h * 0.24, -w * 0.05], color: C.trim, seg: 18, metal: 0.8, rough: 0.3 }); for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU; t.spike([Math.sin(a) * w * 1.05, h * 0.26, Math.cos(a) * w * 1.05 - w * 0.05], [Math.sin(a) * w * 1.2, h * (i % 3 ? 0.62 : 0.86), Math.cos(a) * w * 1.2 - w * 0.05], w * 0.12, { color: C.trim, metal: 0.8, rough: 0.3, seg: 6 }) } } })
  s.cylinder(r(0.014), r(0.014), r(0.95), { at: [x, y + r(0.18), r(0.03)], color: '#2a2527', bone: 'handR', seg: 8 }); s.torus(r(0.075), r(0.012), { at: [x, y + r(0.74), r(0.03)], rot: [Math.PI / 2, 0, 0], color: C.trim, bone: 'handR', seg: 16, metal: 0.8, rough: 0.3 }); s.ball(r(0.042), { at: [x, y + r(0.74), r(0.03)], color: C.glow, glow: 6, bone: 'handR', seg: 12 })
})
