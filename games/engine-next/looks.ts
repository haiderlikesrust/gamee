import { lerp, shade, TAU, type ColorLike, type Vec3 } from './math'
import { defineLook, PERSON, type Tailor } from './looks-kit'

// The people behind humanoid({ look }). Each is a cut of clothes over the shared
// body: main is the big top colour, cloth the legs, trim the accent, dark leather.

const metal = { metal: 0.6, rough: 0.35 }

/** Two rows of buttons, or a zip, down the front. */
const lapels = (k: Tailor, color: ColorLike, w = 0.03) => k.s.mirror((q) => k.s.loft([{ at: [q * k.r(0.05), k.y(0.92), k.r(0.036)], w: k.r(w * 0.6), d: k.r(0.007), n: 3 }, { at: [q * k.r(0.052), k.y(0.72), k.r(0.088)], w: k.r(w), d: k.r(0.007), n: 3 }, { at: [q * k.r(0.02), k.y(0.42), k.r(0.099)], w: k.r(0.007), d: k.r(0.006), n: 3 }], { color, bone: 'chest', seg: 8 }))
const badge = (k: Tailor, color: ColorLike, x = 0.055, y = 0.62) => k.s.ball([k.r(0.017), k.r(0.02), k.r(0.007)], { at: [k.r(x), k.y(y), k.r(0.099)], color, ...metal, bone: 'chest', seg: 10 })
const pocket = (k: Tailor, color: ColorLike, x: number, y: number, w = 0.045, z = 0.09) => { k.s.box([k.r(w), k.r(w * 0.9), k.r(0.014)], { at: [k.r(x), k.y(y), k.r(z)], color, bone: k.at(y), round: k.r(0.005) }); k.s.box([k.r(w * 1.08), k.r(w * 0.3), k.r(0.018)], { at: [k.r(x), k.y(y) + k.r(w * 0.38), k.r(z)], color: shade(color, -0.12), bone: k.at(y), round: k.r(0.005) }) }

defineLook('farmer', {
  ...PERSON, bulk: 1.08, wear: ['strawhat'], colors: { main: '#ece0c6', trim: '#a8412f', cloth: '#5a7ba6', dark: '#5f4029', skin: '#d99c72', hair: '#8a5230', glow: '#f2c037' },
  draw(k) {
    const { C, s } = k
    k.torso(C.main, { belly: 0.02, tuck: C.cloth }).arms({ sleeve: C.main, len: 0.62, cuff: shade(C.main, -0.14) }).legs(C.cloth, { baggy: 0.7 }).boots(C.dark, { high: 0.35, big: 1.12 }); s.torus(k.r(0.054), k.r(0.019), { at: [0, k.y(0.9), k.r(0.004)], rot: [0.16, 0, 0], color: C.trim, bone: 'chest', seg: 16 }); s.spike([0, k.y(0.88), k.r(0.066)], [0, k.y(0.7), k.r(0.1)], k.r(0.03), { color: C.trim, bone: 'chest' })
    s.loft([{ at: [0, k.y(-0.06), 0], w: k.r(0.1), d: k.r(0.086), n: 2.4 }, { at: [0, k.y(0.12), k.r(0.006)], w: k.r(0.108), d: k.r(0.096), n: 2.4 }, { at: [0, k.y(0.24), k.r(0.008)], w: k.r(0.108), d: k.r(0.098), n: 2.4 }], { color: C.cloth, bone: 'hips', seg: 18 })
    k.panel(C.cloth, 0.2, 0.7, 0.078, 0.062, { z: 0.02 }).straps(C.cloth, { x: 0.46, w: 0.015, low: 0.6 }); pocket(k, shade(C.cloth, 0.1), 0, 0.5, 0.062, 0.114)
    s.mirror((q) => s.ball(k.r(0.012), { at: [q * k.r(0.052), k.y(0.66), k.r(0.11)], color: C.glow, ...metal, bone: 'chest', seg: 8 })); s.box([k.r(0.05), k.r(0.05), k.r(0.012)], { at: [k.d.hipX * 1.1, k.d.kneeY + k.r(0.02), k.r(0.06)], color: shade(C.cloth, 0.18), bone: [['legL', 0.5], ['shinL', 0.5]], round: k.r(0.005) })
  },
})
defineLook('chef', {
  ...PERSON, bulk: 1.2, heads: 4.1, wear: ['chefhat', 'moustache', { item: 'apron', color: '#ffffff' }], colors: { main: '#f6f1e6', trim: '#d8432f', cloth: '#3f434f', dark: '#2c2a30', skin: '#eab592', hair: '#4a2c1e', glow: '#d8432f' },
  draw(k) { const { C } = k; k.torso(C.main, { belly: 0.045 }).arms({ sleeve: C.main, cuff: shade(C.main, -0.12), wide: 0.45 }).legs(C.cloth, { baggy: 0.5 }).boots(C.dark).skirt(C.main, 0.26, { flare: 0.02 }); k.buttons(C.dark, 0.66, 0.84, 2, 0.032, 0.014).buttons(C.dark, 0.66, 0.84, 2, -0.032, 0.014); k.s.torus(k.r(0.056), k.r(0.02), { at: [0, k.y(0.9), k.r(0.004)], rot: [0.16, 0, 0], color: C.trim, bone: 'chest', seg: 16 }); k.s.mirror((q) => k.s.spike([q * k.r(0.012), k.y(0.86), k.r(0.066)], [q * k.r(0.044), k.y(0.72), k.r(0.105)], k.r(0.02), { color: C.trim, bone: 'chest' })) },
})
defineLook('wizard', {
  ...PERSON, hair: 'long', beard: true, wear: ['wizardhat'], colors: { main: '#4b459c', trim: '#d9a53f', cloth: '#3a3580', dark: '#5c3d28', skin: '#edbf9d', hair: '#eceaf0', glow: '#ffd45e' },
  draw(k) {
    const { C, s, d } = k; k.torso(C.main).arms({ sleeve: C.main, cuff: C.trim, wide: 1.5 }).legs(C.cloth, { thin: 0.8 }).boots(C.dark, { point: 1 }).skirt(C.main, 0.98, { flare: 0.05, hem: C.trim }).belt(C.trim, { big: 0.7 })
    s.loft([{ at: [0, k.y(0.68), 0], w: k.wide * 1.12, d: k.r(0.11), n: 2.4 }, { at: [0, k.y(0.84), 0], w: k.wide * 1.04, d: k.r(0.096), n: 2.4 }, { at: [0, k.y(0.96), 0], w: k.wide * 0.52, d: k.r(0.066) }], { color: shade(C.main, -0.12), bone: 'chest', seg: 18 }); s.torus(1, 0.09, { at: [0, k.y(0.68), 0], scale: [k.wide * 1.12, k.r(0.09), k.r(0.112)], color: C.trim, bone: 'chest', seg: 20 })
    s.loft([{ at: [0, k.y(0.12), k.r(0.108)], w: k.r(0.026), d: k.r(0.007), n: 3, bone: 'hips' }, { at: [0, lerp(d.hipY, d.kneeY, 0.55), k.r(0.142)], w: k.r(0.03), d: k.r(0.007), n: 3, bone: [['hips', 0.5], ['legL', 0.25], ['legR', 0.25]] }, { at: [0, lerp(d.hipY, d.ankle, 0.86), k.r(0.178)], w: k.r(0.034), d: k.r(0.007), n: 3, bone: [['legL', 0.25], ['legR', 0.25], ['shinL', 0.25], ['shinR', 0.25]] }], { color: C.trim, seg: 8 }); s.box([k.r(0.05), k.r(0.056), k.r(0.034)], { at: [k.r(0.092), k.y(0.04), k.r(0.05)], color: C.dark, bone: 'hips', round: k.r(0.012) })
  },
})
defineLook('stealth', {
  ...PERSON, bulk: 0.95, hair: 'none', scarf: '#d8432f', colors: { main: '#2f3550', trim: '#d8432f', cloth: '#262b42', dark: '#1a1d2b', skin: '#e3b08a', hair: '#1a1d2b', glow: '#ff5a3c', metal: '#aab3c2' },
  draw(k) {
    const { C, s, d } = k; k.torso(C.main).arms({ sleeve: C.main, glove: C.dark, wide: 0.1 }).legs(C.cloth, { baggy: 0.8 }).boots(C.dark, { high: 0.45, sole: '#11131c' }).belt(C.trim, { big: 1.5 }).skirt(C.main, 0.3, { flare: 0.01, from: 0.08 })
    // Crossed jacket front, wrapped forearms and shins, a short blade on the back.
    s.mirror((q) => { s.loft([{ at: [q * k.r(0.056), k.y(0.9), k.r(0.044)], w: k.r(0.018), d: k.r(0.007), n: 3 }, { at: [q * k.r(0.026), k.y(0.66), k.r(0.093)], w: k.r(0.018), d: k.r(0.007), n: 3 }, { at: [-q * k.r(0.04), k.y(0.36), k.r(0.093)], w: k.r(0.018), d: k.r(0.007), n: 3 }], { color: shade(C.main, 0.14), bone: 'chest', seg: 8 }); const F = q > 0 ? 'foreL' : 'foreR', S = q > 0 ? 'shinL' : 'shinR', el = d.shY - d.up; for (let i = 0; i < 4; i++) { s.torus(k.r(0.041 - i * 0.002), k.r(0.0085), { at: [q * k.wide, el - d.lo * (0.35 + i * 0.16), 0], rot: [0, 0, 0.14], color: shade(C.dark, 0.16), bone: F, seg: 12 }); s.torus(k.r(0.053 - i * 0.002), k.r(0.0085), { at: [q * d.hipX, lerp(d.kneeY, d.ankle, 0.52 + i * 0.13), 0], rot: [0, 0, 0.14], color: shade(C.dark, 0.16), bone: S, seg: 12 }) } })
    s.group({ at: [0, k.y(0.55), -k.r(0.105)], rot: [0, 0, 0.7] }, () => { s.paint({ bone: 'chest' }); s.capsule(k.r(0.02), k.r(0.36), { color: C.dark, seg: 10 }); s.cylinder(k.r(0.034), k.r(0.034), k.r(0.012), { at: [0, k.r(0.19), 0], color: C.metal, ...metal, seg: 12 }); s.capsule(k.r(0.014), k.r(0.13), { at: [0, k.r(0.25), 0], color: C.trim, seg: 8 }) })
    // Hood with a slot: only the eyes show.
    k.onHead((s2, h, w) => { s2.loft([{ at: [0, -h * 0.5, -w * 0.02], w: w * 0.72, d: w * 0.8 }, { at: [0, -h * 0.38, h * 0.03], w: w * 0.92, d: w * 0.99, n: 2.2 }, { at: [0, -h * 0.13, h * 0.015], w: w * 1.08, d: w * 1.1, n: 2.3 }], { color: C.main, seg: 20 }); s2.loft([{ at: [0, h * 0.07, 0], w: w * 1.1, d: w * 1.1, n: 2.2 }, { at: [0, h * 0.3, -h * 0.01], w: w * 0.98, d: w * 1.02 }, { at: [0, h * 0.46, -h * 0.015], w: w * 0.62, d: w * 0.68 }], { color: C.main, seg: 20 }); s2.loft([{ at: [0, -h * 0.16, -w * 0.32], w: w * 1.07, d: w * 0.8 }, { at: [0, h * 0.12, -w * 0.32], w: w * 1.09, d: w * 0.82 }], { color: C.main, seg: 16 }); s2.torus(w * 1.09, h * 0.035, { at: [0, h * 0.13, 0], scale: [1, 1.5, 1.01], color: C.trim, seg: 22 }); s2.box([w * 0.5, h * 0.12, w * 0.08], { at: [0, h * 0.14, w * 1.09], color: C.metal, ...metal, round: h * 0.015 }) })
  },
})
defineLook('pirate', {
  ...PERSON, bulk: 1.12, hair: 'long', beard: true, wear: ['piratehat', 'eyepatch'], colors: { main: '#8e2f3b', trim: '#e0b04a', cloth: '#3c3a4a', dark: '#4a2f20', skin: '#d99a6f', hair: '#2f211c', glow: '#e0b04a' },
  draw(k) {
    const { C, s, d } = k; k.torso(C.main, { belly: 0.015, tuck: C.cloth }).arms({ sleeve: C.main, cuff: C.trim, wide: 0.9 }).legs(C.cloth, { baggy: 0.4 }).boots(C.dark, { high: 0.8, fold: shade(C.dark, 0.14), big: 1.08 })
    k.panel('#f4ecdc', 0.1, 0.88, 0.054, 0.046, { z: 0.001, thick: 0.013 }); for (let i = 0; i < 5; i++) { const t = 0.26 + i * 0.125; s.box([k.r(0.098), k.r(0.021), k.r(0.01)], { at: [0, k.y(t), k.r(k.front(t) + 0.0125)], color: '#4a6a9a', bone: k.at(t), round: k.r(0.004) }) } k.skirt(C.main, 0.72, { open: true, flare: 0.035, hem: C.trim })
    s.mirror((q) => s.loft([{ at: [q * k.r(0.044), k.y(0.92), k.r(0.044)], w: k.r(0.014), d: k.r(0.012), n: 3 }, { at: [q * k.r(0.058), k.y(0.6), k.r(0.098)], w: k.r(0.013), d: k.r(0.009), n: 3 }, { at: [q * k.r(0.056), k.y(0.1), k.r(0.095)], w: k.r(0.012), d: k.r(0.009), n: 3 }], { color: C.trim, bone: 'chest', seg: 8 }))
    k.belt(C.dark, { buckle: C.trim, big: 1.6 }); s.loft([{ at: [k.wide * 0.6, k.y(0.94), k.r(0.036)], w: k.r(0.02), d: k.r(0.01), n: 3 }, { at: [k.r(0.02), k.y(0.6), k.r(0.108)], w: k.r(0.02), d: k.r(0.007), n: 3 }, { at: [-k.r(0.085), k.y(0.2), k.r(0.082)], w: k.r(0.02), d: k.r(0.008), n: 3 }], { color: C.dark, bone: 'chest', seg: 8 })
  },
})
defineLook('astronaut', {
  ...PERSON, bulk: 1.12, heads: 3.9, hair: 'none', colors: { main: '#f4f1ea', trim: '#e8732c', cloth: '#f4f1ea', dark: '#4a5060', skin: '#e8b48c', hair: '#5a3a28', glow: '#5fd0ff', metal: '#cfd5dd' },
  draw(k) {
    const { C, s, d } = k, r = (v: number) => k.r(v)
    k.torso(C.main, { belly: 0.03 }).arms({ sleeve: C.main, cuff: C.trim, wide: 0.9, glove: C.dark, big: 1.2 }).legs(C.cloth, { baggy: 1.1 }).boots(C.dark, { high: 0.4, big: 1.3, fold: C.trim })
    s.mirror((q) => { const F = q > 0 ? 'foreL' : 'foreR', A = q > 0 ? 'armL' : 'armR', L = q > 0 ? 'legL' : 'legR'; s.torus(r(0.056), r(0.012), { at: [q * k.wide, d.shY - d.up * 0.55, 0], color: C.trim, bone: A, seg: 16 }); s.torus(r(0.05), r(0.013), { at: [q * k.wide, d.shY - d.up, 0], color: shade(C.main, -0.12), bone: F, seg: 14 }); s.torus(r(0.078), r(0.012), { at: [q * d.hipX, lerp(d.hipY, d.kneeY, 0.5), 0], color: C.trim, bone: L, seg: 16 }) })
    s.box([r(0.13), r(0.09), r(0.04)], { at: [0, k.y(0.5), r(0.108)], color: C.metal, rough: 0.5, bone: 'chest', round: r(0.014) }); for (let i = 0; i < 3; i++) s.cylinder(r(0.013), r(0.013), r(0.012), { at: [(i - 1) * r(0.036), k.y(0.55), r(0.132)], rot: [Math.PI / 2, 0, 0], color: i === 1 ? C.glow : C.trim, glow: i === 1 ? 2.5 : 0.4, bone: 'chest', seg: 10 }); s.box([r(0.09), r(0.014), r(0.01)], { at: [0, k.y(0.44), r(0.13)], color: C.dark, bone: 'chest', round: r(0.004) })
    s.box([r(0.2), k.T * 0.62, r(0.1)], { at: [0, k.y(0.6), -r(0.135)], color: C.main, bone: 'chest', round: r(0.035), seg: 2 }); s.box([r(0.13), k.T * 0.2, r(0.03)], { at: [0, k.y(0.7), -r(0.19)], color: C.trim, bone: 'chest', round: r(0.01) }); s.mirror((q) => s.tube([[q * r(0.07), k.y(0.4), -r(0.12)], [q * r(0.125), k.y(0.42), -r(0.03)], [q * r(0.1), k.y(0.48), r(0.07)], [q * r(0.055), k.y(0.48), r(0.115)]], r(0.012), { color: C.dark, bone: 'chest', seg: 8 })); k.belt(shade(C.main, -0.16), { buckle: C.metal })
    // Bubble helmet: white shell open in front, gold visor pushed up, so the face still reads.
    k.onHead((s2, h, w) => { s2.torus(w * 1.0, h * 0.07, { at: [0, -h * 0.5, 0], color: C.metal, ...metal, seg: 22 }); s2.ball([w * 1.42, h * 0.62, w * 1.36], { at: [0, h * 0.04, -w * 0.3], color: C.main, rough: 0.35, seg: 24 }); s2.torus(1, 0.09, { at: [0, h * 0.0, w * 0.34], rot: [Math.PI / 2, 0, 0], scale: [w * 1.22, w * 1.3, h * 0.53], color: C.trim, seg: 26 }); s2.ball([w * 1.16, h * 0.5, w * 0.82], { at: [0, h * 0.0, w * 0.4], color: '#f0b04a', rough: 0.12, metal: 0.55, shade: 0, seg: 24 }); s2.ball([w * 0.3, h * 0.07, w * 0.05], { at: [-w * 0.42, h * 0.22, w * 1.08], rot: [-0.4, -0.35, 0.25], color: '#fff6dc', glow: 0.7, shade: 0, seg: 10 }); s2.mirror((q) => { s2.cylinder(w * 0.3, w * 0.3, w * 0.18, { at: [q * w * 1.4, 0, -w * 0.2], rot: [0, 0, Math.PI / 2], color: C.trim, seg: 14 }) }); s2.capsule(w * 0.035, h * 0.3, { at: [w * 1.35, h * 0.38, -w * 0.3], color: C.metal, seg: 8 }); s2.ball(w * 0.09, { at: [w * 1.35, h * 0.55, -w * 0.3], color: C.glow, glow: 3, seg: 8 }) })
  },
})
defineLook('soldier', {
  ...PERSON, bulk: 1.12, heads: 4.5, wear: ['helmet', 'goggles'], colors: { main: '#76845a', trim: '#b79a63', cloth: '#6c7a52', dark: '#3b3f35', skin: '#d69a70', hair: '#3a2a20', glow: '#ffb14a', metal: '#8a917f' },
  draw(k) {
    const { C, s, d } = k, r = (v: number) => k.r(v); k.torso(C.main).arms({ sleeve: C.main, cuff: shade(C.main, -0.16), wide: 0.25, glove: C.dark }).legs(C.cloth, { baggy: 0.6 }).boots('#4a3a2c', { high: 0.4, big: 1.1 }).belt(C.dark, { buckle: C.metal })
    s.loft([{ at: [0, k.y(0.24), r(0.004)], w: r(0.106), d: r(0.089), n: 3 }, { at: [0, k.y(0.5), r(0.012)], w: Math.max(r(0.122), k.wide * 0.88), d: r(0.1), n: 3 }, { at: [0, k.y(0.74), r(0.01)], w: k.wide * 0.86, d: r(0.096), n: 3 }, { at: [0, k.y(0.86), 0], w: k.wide * 0.6, d: r(0.074), n: 2.6 }], { color: C.trim, bone: 'chest', seg: 18 })
    for (let i = 0; i < 3; i++) pocket(k, shade(C.trim, -0.1), (i - 1) * 0.062, 0.36, 0.05, 0.112); s.box([r(0.05), r(0.034), r(0.012)], { at: [-r(0.05), k.y(0.64), r(0.112)], color: C.main, bone: 'chest', round: r(0.004) }); s.capsule(r(0.014), r(0.07), { at: [r(0.06), k.y(0.66), r(0.112)], color: C.dark, bone: 'chest', seg: 8 }); s.box([r(0.15), k.T * 0.42, r(0.07)], { at: [0, k.y(0.55), -r(0.125)], color: shade(C.main, -0.14), bone: 'chest', round: r(0.026) }); s.capsule(r(0.034), r(0.2), { at: [0, k.y(0.84), -r(0.125)], rot: [0, 0, Math.PI / 2], color: C.trim, bone: 'chest', seg: 10 })
    s.mirror((q) => { s.ball([r(0.046), r(0.052), r(0.03)], { at: [q * d.hipX, d.kneeY, r(0.036)], color: C.dark, bone: [[q > 0 ? 'legL' : 'legR', 0.5], [q > 0 ? 'shinL' : 'shinR', 0.5]], seg: 12 }); s.box([r(0.034), r(0.06), r(0.05)], { at: [q * (d.hipX + r(0.074)), lerp(d.hipY, d.kneeY, 0.4), 0], color: shade(C.cloth, -0.12), bone: q > 0 ? 'legL' : 'legR', round: r(0.01) }) })
  },
})
defineLook('brawler', {
  ...PERSON, bulk: 1.38, heads: 4.7, height: 1.85, hair: 'topknot', wear: ['headband'], colors: { main: '#d9a06e', trim: '#d8432f', cloth: '#2f5fa8', dark: '#efe6d2', skin: '#c98a5e', hair: '#2b1d18', glow: '#f2c037' },
  draw(k) {
    const { C, s, d } = k, r = (v: number) => k.r(v); k.torso(C.skin, { tuck: C.cloth }).arms({}).legs(C.cloth, { short: 0.72 })
    // Bare chest and shoulders, wrapped hands and feet, a wide sash.
    s.mirror((q) => { const A = q > 0 ? 'armL' : 'armR', F = q > 0 ? 'foreL' : 'foreR', S = q > 0 ? 'shinL' : 'shinR', h = q > 0 ? 'handL' : 'handR', el = d.shY - d.up, wr = el - d.lo; s.ball([r(0.054), r(0.036), r(0.028)], { at: [q * r(0.052), k.y(0.64), r(0.076)], color: C.skin, bone: 'chest', seg: 12 }); s.ball([r(0.066), r(0.056), r(0.062)], { at: [q * k.wide, d.shY + r(0.006), 0], color: C.skin, bone: [['chest', 0.25], [A, 0.75]], seg: 12 }); s.ball([r(0.05), r(0.06), r(0.056)], { at: [q * k.wide, d.shY - d.up * 0.52, r(0.008)], color: C.skin, bone: A, seg: 12 }); for (let i = 0; i < 4; i++) s.torus(r(0.0405 - i * 0.002), r(0.0105), { at: [q * k.wide, lerp(el, wr, 0.55 + i * 0.13), 0], rot: [0, 0, i % 2 ? 0.12 : -0.12], color: C.dark, bone: F, seg: 12 }); s.torus(r(0.043), r(0.014), { at: [q * k.wide, wr - r(0.034), r(0.004)], color: C.dark, bone: h, seg: 12 }); for (let i = 0; i < 4; i++) s.torus(r(0.046 - i * 0.0025), r(0.01), { at: [q * d.hipX, lerp(d.kneeY, d.ankle, 0.55 + i * 0.13), 0], color: C.dark, bone: S, seg: 12 }) })
    for (let i = 0; i < 2; i++) s.mirror((q) => s.ball([r(0.026), r(0.018), r(0.012)], { at: [q * r(0.03), k.y(0.24 + i * 0.12), r(0.076)], color: shade(C.skin, 0.03), bone: i ? 'chest' : 'spine', seg: 8 })); k.boots(shade(C.cloth, -0.3), { sole: '#e8dcc2' }).belt(C.trim, { big: 1.7 }); s.mirror((q) => s.loft([{ at: [r(0.05), k.y(0.12), r(0.1)], w: r(0.022), d: r(0.008), n: 3 }, { at: [r(0.05 + q * 0.022), k.y(-0.16), r(0.122)], w: r(0.024), d: r(0.007), n: 3 }, { at: [r(0.05 + q * 0.034), k.y(-0.36), r(0.118)], w: r(0.02), d: r(0.006), n: 3 }], { color: shade(C.trim, -0.06), bone: 'hips', seg: 8 }))
  },
})
defineLook('footballer', {
  ...PERSON, bulk: 0.98, colors: { main: '#d8432f', trim: '#ffffff', cloth: '#ffffff', dark: '#22242e', skin: '#a56a45', hair: '#231814', glow: '#f2c037' },
  draw(k) {
    const { C, s } = k, r = (v: number) => k.r(v); k.torso(C.main).arms({ sleeve: C.main, len: 0.42, cuff: C.trim }).legs(C.cloth, { short: 0.62, sock: C.main }).boots(C.dark, { sole: C.glow, toe: shade(C.dark, 0.1) }).skirt(C.main, 0.16, { flare: 0.004, from: 0.1 })
    s.torus(r(0.05), r(0.012), { at: [0, k.y(0.9), 0], rot: [0.14, 0, 0], color: C.trim, bone: 'chest', seg: 16 }); k.panel(C.trim, 0.12, 0.8, 0.021, 0.021, { z: 0.008, thick: 0.008 })
    // Number 7 on the back, two bars.
    s.box([r(0.082), r(0.022), r(0.01)], { at: [0, k.y(0.7), -r(0.086)], color: C.trim, bone: 'chest', round: r(0.004) }); s.box([r(0.022), r(0.12), r(0.01)], { at: [-r(0.013), k.y(0.52), -r(0.084)], rot: [0, 0, 0.3], color: C.trim, bone: 'chest', round: r(0.004) })
    s.mirror((q) => { s.box([r(0.012), r(0.09), r(0.05)], { at: [q * (k.d.hipX + r(0.068)), lerp(k.d.hipY, k.d.kneeY, 0.36), 0], color: C.main, bone: q > 0 ? 'legL' : 'legR', round: r(0.005) }) })
  },
})
defineLook('golfer', {
  ...PERSON, wear: ['cap'], colors: { main: '#79b8a4', trim: '#f6f1e4', cloth: '#d9bd8c', dark: '#6b4a34', skin: '#eab38a', hair: '#8a5a34', glow: '#f2c037' },
  draw(k) {
    const { C, s, d } = k, r = (v: number) => k.r(v); k.torso(C.main, { belly: 0.012, tuck: C.cloth }).arm(1, { sleeve: C.main, len: 0.45, cuff: C.trim, glove: C.trim }).arm(-1, { sleeve: C.main, len: 0.45, cuff: C.trim }).legs(C.cloth, { baggy: 0.45 }).boots(C.trim, { toe: C.dark, sole: '#7a5a40' }).collar(C.trim).belt(C.dark, { buckle: C.glow, at: 0.1 })
    k.buttons(C.trim, 0.6, 0.76, 2, 0, 0.012)
    // Diamonds across the chest and a crease of checks on the trousers.
    for (let i = -1; i <= 1; i++) s.box([r(0.044), r(0.044), r(0.008)], { at: [i * r(0.062), k.y(0.42), r(i ? 0.084 : 0.091)], rot: [0, i * 0.34, Math.PI / 4], color: i ? C.trim : shade(C.main, -0.25), bone: 'chest', round: r(0.003) }); s.mirror((q) => { for (let i = 0; i < 3; i++) s.torus(r(0.066 - i * 0.004), r(0.0045), { at: [q * d.hipX, lerp(d.hipY, d.kneeY, 0.3 + i * 0.26), 0], color: shade(C.cloth, -0.18), bone: q > 0 ? 'legL' : 'legR', seg: 14 }) })
  },
})
defineLook('dj', {
  ...PERSON, bulk: 1.02, heads: 3.8, hair: 'none', ownHead: true, colors: { main: '#4a3f8a', trim: '#ff5fa2', cloth: '#2c2a3e', dark: '#22202f', skin: '#3a3a4a', hair: '#22202f', glow: '#46e0f5', metal: '#cfd5e6' },
  draw(k) {
    const { C, s, d } = k, r = (v: number) => k.r(v); k.torso(C.metal, { tuck: C.cloth }).arms({ sleeve: C.main, cuff: C.trim, wide: 0.7, glove: C.dark, big: 1.12 }).legs(C.cloth, { baggy: 0.4 }).boots(C.metal, { big: 1.2, sole: C.glow, high: 0.25 })
    // Short open jacket with a lit equaliser on the chest.
    s.mirror((q) => s.loft([{ at: [q * r(0.074), k.y(0.93), r(0.004)], w: r(0.034), d: r(0.05), n: 3 }, { at: [q * r(0.088), k.y(0.6), r(0.012)], w: r(0.04), d: r(0.09), n: 3 }, { at: [q * r(0.084), k.y(0.22), r(0.008)], w: r(0.04), d: r(0.09), n: 3 }], { color: C.main, bone: 'chest', seg: 12 })); s.loft([{ at: [0, k.y(0.94), -r(0.034)], w: r(0.08), d: r(0.032), n: 3 }, { at: [0, k.y(0.8), -r(0.052)], w: r(0.1), d: r(0.036), n: 3 }, { at: [0, k.y(0.6), -r(0.062)], w: r(0.11), d: r(0.03), n: 3 }, { at: [0, k.y(0.22), -r(0.058)], w: r(0.1), d: r(0.034), n: 3 }], { color: C.main, bone: 'chest', seg: 12 })
    for (let i = 0; i < 4; i++) { const hgt = [0.05, 0.09, 0.066, 0.036][i]!; s.box([r(0.014), r(hgt), r(0.01)], { at: [(i - 1.5) * r(0.021), k.y(0.42) + r(hgt / 2), r(0.092)], color: i % 2 ? C.trim : C.glow, glow: 2.6, bone: 'chest', round: r(0.004) }) } k.belt(C.trim, { buckle: C.glow, big: 0.8 }); s.mirror((q) => s.torus(r(0.052), r(0.008), { at: [q * k.wide, d.shY - d.up * 0.6, 0], color: C.glow, glow: 2.2, bone: q > 0 ? 'armL' : 'armR', seg: 14 })); s.cylinder(r(0.034), r(0.034), k.T * 0.16, { at: [0, k.y(0.98), 0], color: C.dark, bone: 'neck', seg: 12 })
    // A screen for a face, smiling, under big headphones.
    k.onHead((s2, h, w) => { s2.box([w * 2.0, h * 0.86, w * 1.8], { at: [0, h * 0.0, 0], color: C.metal, rough: 0.4, round: w * 0.52, seg: 3 }); s2.box([w * 1.64, h * 0.56, w * 0.2], { at: [0, h * 0.0, w * 0.86], color: '#171525', rough: 0.15, round: w * 0.09, seg: 2 }); s2.mirror((q) => { s2.tube([[q * w * 0.24, h * 0.03, w * 0.98], [q * w * 0.4, h * 0.13, w * 0.98], [q * w * 0.56, h * 0.03, w * 0.98]], w * 0.055, { color: C.glow, glow: 4, seg: 7 }) }); s2.tube([[-w * 0.3, -h * 0.1, w * 0.98], [0, -h * 0.17, w * 0.98], [w * 0.3, -h * 0.1, w * 0.98]], w * 0.045, { color: C.trim, glow: 4, seg: 7 }); s2.torus(w * 1.16, w * 0.13, { at: [0, h * 0.04, -w * 0.02], rot: [Math.PI / 2, 0, 0], arc: 0.5, color: C.trim, seg: 24 }); s2.mirror((q) => { s2.cylinder(w * 0.5, w * 0.5, w * 0.36, { at: [q * w * 1.18, 0, 0], rot: [0, 0, Math.PI / 2], color: C.trim, seg: 18 }); s2.cylinder(w * 0.32, w * 0.32, w * 0.08, { at: [q * w * 1.38, 0, 0], rot: [0, 0, Math.PI / 2], color: C.glow, glow: 3, seg: 14 }) }); s2.capsule(w * 0.04, h * 0.26, { at: [0, h * 0.56, 0], color: C.dark, seg: 8 }); s2.ball(w * 0.12, { at: [0, h * 0.72, 0], color: C.trim, glow: 3, seg: 10 }) })
  },
})
defineLook('shopkeeper', {
  ...PERSON, bulk: 1.16, heads: 4.1, hair: 'none', wear: ['glasses', 'moustache', 'bowtie', { item: 'apron', color: '#7a9a5c' }], colors: { main: '#fbf3e2', trim: '#c8452f', cloth: '#6b4a38', dark: '#4a3020', skin: '#efbd98', hair: '#b9b0a6', glow: '#f2c037' },
  draw(k) { const { C } = k; k.torso(C.main, { belly: 0.055, tuck: C.cloth }).arms({ sleeve: C.main, len: 0.62, cuff: shade(C.main, -0.14), wide: 0.3 }).legs(C.cloth, { baggy: 0.4 }).boots(C.dark).collar(C.main); k.onHead((s, h, w) => { for (let i = 0; i < 7; i++) { const a = (i / 6 - 0.5) * 3.7 + Math.PI; s.ball([w * 0.3, h * 0.14, w * 0.2], { at: [Math.sin(a) * w * 0.92, h * 0.0, Math.cos(a) * w * 0.9], rot: [0, a, 0], color: shade(C.hair, i % 2 ? 0.06 : 0), seg: 10 }) } }) },
})
defineLook('guard', {
  ...PERSON, bulk: 1.15, heads: 4.5, height: 1.85, wear: ['tie'], colors: { main: '#5b7ba6', trim: '#22273a', cloth: '#2b3148', dark: '#1e2130', skin: '#c98a62', hair: '#2a1d18', glow: '#f2c037', metal: '#d5dbe4' },
  draw(k) {
    const { C, s } = k, r = (v: number) => k.r(v); k.torso(C.main, { belly: 0.012, tuck: C.cloth }).arms({ sleeve: C.main, cuff: C.cloth, wide: 0.15 }).legs(C.cloth, { baggy: 0.35 }).boots(C.dark, { high: 0.2 }).collar(shade(C.main, 0.1)).belt(C.dark, { buckle: C.metal, big: 1.2 }); badge(k, C.glow); pocket(k, shade(C.main, 0.08), -0.052, 0.58, 0.044, 0.09); s.box([r(0.03), r(0.06), r(0.04)], { at: [r(0.104), k.y(0.1), r(0.03)], color: C.dark, bone: 'hips', round: r(0.008) }); s.capsule(r(0.016), r(0.11), { at: [-r(0.11), k.y(0.02), r(0.02)], color: C.dark, bone: 'hips', seg: 8 }); s.torus(r(0.018), r(0.005), { at: [-r(0.06), k.y(0.02), r(0.096)], rot: [Math.PI / 2, 0, 0], color: C.metal, ...metal, bone: 'hips', seg: 12 })
    s.mirror((q) => s.box([r(0.05), r(0.014), r(0.05)], { at: [q * k.wide * 0.86, k.d.shY + r(0.05), 0], rot: [0, 0, -q * 0.35], color: C.trim, bone: 'chest', round: r(0.005) }))
    k.onHead((s2, h, w) => { s2.loft([{ at: [0, h * 0.17, 0], w: w * 1.08 }, { at: [0, h * 0.32, 0], w: w * 1.1 }], { color: C.trim, seg: 20 }); s2.loft([{ at: [0, h * 0.3, 0], w: w * 1.1 }, { at: [0, h * 0.44, -w * 0.02], w: w * 1.42 }, { at: [0, h * 0.52, -w * 0.06], w: w * 1.36 }, { at: [0, h * 0.56, -w * 0.08], w: w * 0.9 }], { color: C.cloth, seg: 20 }); s2.loft([{ at: [0, h * 0.18, w * 0.85], w: w * 0.84, d: h * 0.03, n: 2.4 }, { at: [0, h * 0.13, w * 1.35], w: w * 0.72, d: h * 0.025, n: 2.4 }, { at: [0, h * 0.09, w * 1.5], w: w * 0.45, d: h * 0.02, n: 2.4 }], { color: C.dark, rough: 0.2, seg: 14 }); s2.ball([w * 0.2, h * 0.1, w * 0.07], { at: [0, h * 0.36, w * 1.2], color: C.glow, ...metal, seg: 10 }) })
  },
})
defineLook('zombie', {
  ...PERSON, heads: 4.2, hair: 'none', manner: 'shamble', colors: { main: '#8d8f7c', trim: '#7a3b34', cloth: '#55607a', dark: '#4a3a30', skin: '#8fb06c', hair: '#3a3a2c', glow: '#ffe14a' },
  draw(k) {
    const { C, s, d } = k, r = (v: number) => k.r(v), dirt = shade(C.main, -0.2); k.torso(C.main, { tuck: C.cloth }).arm(1, { sleeve: C.main, len: 0.5, cuff: dirt }).arm(-1, { sleeve: C.main, len: 0.85, cuff: dirt }).legs(C.cloth, { baggy: 0.3 }).boots(C.dark)
    // Torn hems, a rip that shows ribs, and one bare shin.
    for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU; s.spike([Math.sin(a) * r(0.092), k.y(0.04), Math.cos(a) * r(0.078)], [Math.sin(a) * r(0.112), k.y(-0.16 - (i % 3) * 0.05), Math.cos(a) * r(0.096)], r(0.034), { color: i % 2 ? C.main : dirt, bone: 'hips', seg: 6 }) } s.ball([r(0.044), r(0.052), r(0.018)], { at: [-r(0.045), k.y(0.46), r(0.079)], color: C.trim, bone: 'chest', seg: 12 }); for (let i = 0; i < 3; i++) s.capsule(r(0.0065), r(0.07), { at: [-r(0.045), k.y(0.4 + i * 0.065), r(0.098)], rot: [0, 0, Math.PI / 2 + 0.12], color: '#e9e2cc', bone: 'chest', seg: 8 })
    s.loft([{ at: [d.hipX, lerp(d.kneeY, d.ankle, 0.2), r(0.004)], w: r(0.057), bone: 'shinL' }, { at: [d.hipX, lerp(d.kneeY, d.ankle, 0.85), 0], w: r(0.046), bone: 'shinL' }], { color: C.skin, seg: 12 }); s.mirror((q) => { for (let i = 0; i < 3; i++) s.spike([q * k.wide, d.shY - d.up - d.lo - r(0.082), r(0.02 * (i - 1) + 0.004)], [q * (k.wide - r(0.012)), d.shY - d.up - d.lo - r(0.118), r(0.02 * (i - 1) + 0.01)], r(0.008), { color: '#dcd6bc', bone: q > 0 ? 'handL' : 'handR', seg: 5 }) })
    k.onHead((s2, h, w) => { s2.mirror((q) => { s2.ball([w * 0.26, h * 0.135, w * 0.1], { at: [q * w * 0.4, -h * 0.03, w * 0.9], rot: [0, q * 0.4, 0], color: shade(C.skin, -0.35), seg: 12 }); s2.ball([w * (q > 0 ? 0.17 : 0.13), h * (q > 0 ? 0.085 : 0.065), w * 0.08], { at: [q * w * 0.4, -h * 0.03, w * 0.98], color: C.glow, glow: 2.4, seg: 12 }); s2.ball([w * 0.05, h * 0.024, w * 0.03], { at: [q * w * 0.39, -h * 0.03, w * 1.06], color: '#2a2018', seg: 8 }) }); s2.ball([w * 0.38, h * 0.085, w * 0.12], { at: [0, -h * 0.28, w * 0.84], color: '#3a1f1e', seg: 12 }); for (let i = 0; i < 4; i++) s2.box([w * 0.1, h * 0.05, w * 0.06], { at: [(i - 1.5) * w * 0.17, -h * (i % 2 ? 0.225 : 0.33), w * 0.95], color: '#e9e2cc', round: h * 0.01 }); for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU + 0.3; s2.spike([Math.sin(a) * w * 0.55, h * 0.33, Math.cos(a) * w * 0.5 - w * 0.1], [Math.sin(a) * w * 1.05, h * (0.42 + (i % 3) * 0.1), Math.cos(a) * w * 0.9 - w * 0.12], w * 0.26, { color: shade(C.hair, (i % 3) * 0.05), seg: 6 }) } s2.ball([w * 0.9, h * 0.19, w * 0.88], { at: [0, h * 0.32, -w * 0.14], color: C.hair, seg: 14 }); s2.loft([{ at: [w * 0.1, -h * 0.2, -w * 0.56], w: w * 0.5, d: w * 0.42 }, { at: [0, h * 0.05, -w * 0.4], w: w * 0.92, d: w * 0.68 }, { at: [0, h * 0.28, -w * 0.28], w: w * 0.94, d: w * 0.74 }], { color: C.hair, seg: 12 }) })
  },
})
defineLook('noble', {
  ...PERSON, bulk: 0.96, heads: 4.5, height: 1.85, hair: 'none', cape: '#241c2c', wear: ['medal'], colors: { main: '#a82a3c', trim: '#a82a3c', cloth: '#241f2e', dark: '#17141d', skin: '#ddd6e2', hair: '#1d1822', glow: '#ff4a3c', metal: '#d9b25a' },
  draw(k) {
    const { C, s } = k, r = (v: number) => k.r(v); k.torso('#f7f2ec', { tuck: C.cloth }).arms({ sleeve: C.cloth, cuff: '#f7f2ec', wide: 0.35 }).legs(C.cloth, { baggy: 0.1 }).boots(C.dark, { point: 0.8, high: 0.3 }).belt(C.dark, { buckle: C.metal, big: 0.9 })
    s.loft([{ at: [0, k.y(0.1), r(0.002)], w: r(0.104), d: r(0.09), n: 2.4 }, { at: [0, k.y(0.4), r(0.006)], w: r(0.112), d: r(0.096), n: 2.4 }, { at: [0, k.y(0.62), r(0.008)], w: k.wide * 0.93, d: r(0.097), n: 2.5 }], { color: C.main, bone: 'chest', seg: 18 }); k.buttons(C.metal, 0.22, 0.56, 4, 0, 0.018); s.ball([r(0.03), r(0.04), r(0.026)], { at: [0, k.y(0.78), r(0.076)], color: '#ffffff', bone: 'chest', seg: 10 }); s.ball([r(0.036), r(0.03), r(0.022)], { at: [0, k.y(0.68), r(0.09)], color: '#f7f2ec', bone: 'chest', seg: 10 })
    // The collar stands behind the head like an open fan.
    const fan = (grow: number, color: ColorLike) => s.loft([-1, -0.75, -0.4, 0, 0.4, 0.75, 1].map((u) => { const a = u * 1.95; return { at: [Math.sin(a) * r(0.094) * grow, k.y(1.14) + r(0.03) * Math.abs(u), -Math.cos(a) * r(0.094) * grow - r(0.006)] as Vec3, w: r(0.008), d: r(0.1 + 0.016 * Math.abs(u)), n: 3 } }), { color, bone: 'chest', seg: 8 }); fan(1.12, C.cloth); fan(1.0, C.main)
    k.onHead((s2, h, w) => { s2.loft([{ at: [0, h * 0.02, -w * 0.36], w: w * 0.96, d: w * 0.76 }, { at: [0, h * 0.24, -w * 0.18], w: w * 1.0, d: w * 0.95 }, { at: [0, h * 0.4, -w * 0.14], w: w * 0.82, d: w * 0.86 }, { at: [0, h * 0.5, -w * 0.18], w: w * 0.42, d: w * 0.46 }], { color: C.hair, rough: 0.3, seg: 18 }); s2.spike([0, h * 0.35, w * 0.6], [0, h * 0.17, w * 0.97], w * 0.3, { color: C.hair, rough: 0.3, seg: 8 }); s2.mirror((q) => { s2.ball([w * 0.09, h * 0.055, w * 0.05], { at: [q * w * 0.39, -h * 0.04, w * 1.0], color: C.glow, glow: 1.6, seg: 8 }); s2.spike([q * w * 0.14, -h * 0.262, w * 0.9], [q * w * 0.14, -h * 0.345, w * 0.93], w * 0.052, { color: '#ffffff', seg: 6 }); s2.spike([q * w * 0.98, -h * 0.02, -w * 0.02], [q * w * 1.3, h * 0.13, -w * 0.12], w * 0.13, { color: C.skin, seg: 7 }); s2.loft([{ at: [q * w * 0.92, h * 0.05, w * 0.2], w: w * 0.07, d: w * 0.14 }, { at: [q * w * 0.95, -h * 0.16, w * 0.24], w: w * 0.04, d: w * 0.08 }], { color: C.hair, seg: 8 }) }) })
  },
})
defineLook('villager', {
  ...PERSON, height: 1.15, heads: 3.05, bulk: 0.86, colors: { main: '#e0a23c', trim: '#c8553d', cloth: '#6a8a5a', dark: '#7a5236', skin: '#efbd98', hair: '#a8622f', glow: '#f2c037' },
  draw(k) { const { C } = k; k.torso(C.main).arms({ sleeve: C.main, len: 0.5, cuff: shade(C.main, 0.14), big: 1.2 }).legs(C.cloth, { short: 0.85, sock: '#f4ead6' }).boots(C.dark, { big: 1.25 }).skirt(C.main, 0.42, { flare: 0.035, hem: shade(C.main, 0.14) }).belt(C.dark, { buckle: C.glow }).collar(C.trim, { big: 1.3 }) },
})
defineLook('miner', {
  ...PERSON, bulk: 1.18, heads: 4.1, beard: true, wear: ['hardhat', 'backpack'], colors: { main: '#e08a3a', trim: '#f2d23c', cloth: '#5a5f70', dark: '#4f3a2a', skin: '#dca07a', hair: '#8a4a26', glow: '#ffd45e' },
  draw(k) { const { C, s, d } = k; k.torso(C.main, { belly: 0.03, tuck: C.cloth }).arms({ sleeve: C.main, cuff: C.trim, wide: 0.35, glove: '#8a6a48', big: 1.15 }).legs(C.cloth, { baggy: 0.7 }).boots(C.dark, { high: 0.5, big: 1.2, fold: shade(C.dark, 0.12) }).belt(C.dark, { buckle: C.trim, big: 1.3 }); s.mirror((q) => { s.torus(k.r(0.057), k.r(0.0095), { at: [q * k.wide, d.shY - d.up * 0.6, 0], color: C.trim, bone: q > 0 ? 'armL' : 'armR', seg: 14 }) }) },
})
defineLook('medic', {
  ...PERSON, wear: [], colors: { main: '#f6f4ee', trim: '#d8432f', cloth: '#6aa6b8', dark: '#e8e4da', skin: '#8a5638', hair: '#2a1b16', glow: '#5fe0b0' },
  draw(k) {
    const { C, s } = k, r = (v: number) => k.r(v); k.torso(C.cloth).arms({ sleeve: C.main, cuff: shade(C.main, -0.08), wide: 0.4 }).legs(C.cloth, { baggy: 0.4 }).boots(C.dark, { sole: '#9aa3ac' }).skirt(C.main, 0.72, { flare: 0.012, open: true }); s.mirror((q) => s.loft([{ at: [q * r(0.072), k.y(0.93), r(0.006)], w: r(0.036), d: r(0.046), n: 3 }, { at: [q * r(0.084), k.y(0.6), r(0.014)], w: r(0.044), d: r(0.088), n: 3 }, { at: [q * r(0.074), k.y(0.12), r(0.01)], w: r(0.05), d: r(0.094), n: 3 }], { color: C.main, bone: 'chest', seg: 12 })); s.loft([{ at: [0, k.y(0.94), -r(0.034)], w: r(0.08), d: r(0.032), n: 3 }, { at: [0, k.y(0.8), -r(0.052)], w: r(0.1), d: r(0.036), n: 3 }, { at: [0, k.y(0.6), -r(0.062)], w: r(0.11), d: r(0.028), n: 3 }, { at: [0, k.y(0.14), -r(0.06)], w: r(0.1), d: r(0.034), n: 3 }], { color: C.main, bone: 'chest', seg: 12 }); lapels(k, shade(C.main, -0.07))
    // A listening tube around the neck and a small heart instead of a cross.
    s.tube([[r(0.05), k.y(0.93), r(0.03)], [r(0.05), k.y(0.68), r(0.108)], [0, k.y(0.5), r(0.116)], [-r(0.05), k.y(0.68), r(0.108)], [-r(0.05), k.y(0.93), r(0.03)]], r(0.0075), { color: '#3a3f4c', bone: 'chest', seg: 7 }); s.cylinder(r(0.018), r(0.018), r(0.01), { at: [0, k.y(0.47), r(0.118)], rot: [Math.PI / 2, 0, 0], color: '#cfd5dd', ...metal, bone: 'chest', seg: 12 }); s.group({ at: [r(0.09), k.y(0.6), r(0.1)], scale: r(0.02) }, () => { s.paint({ bone: 'chest', color: C.trim }); s.mirror((q) => s.ball([0.55, 0.55, 0.3], { at: [q * 0.42, 0.3, 0], seg: 10 })); s.spike([0, 0.15, 0], [0, -1.05, 0], 0.85, { seg: 8 }) })
  },
})
defineLook('king', {
  ...PERSON, bulk: 1.24, heads: 4, beard: true, hair: 'long', cape: '#8e2f3b', wear: ['crown'], colors: { main: '#3f5aa8', trim: '#e0b04a', cloth: '#34406e', dark: '#4a2f20', skin: '#e8b48c', hair: '#b98a4a', glow: '#ff6a5c' },
  draw(k) {
    const { C, s } = k, r = (v: number) => k.r(v); k.torso(C.main, { belly: 0.05 }).arms({ sleeve: C.main, cuff: '#f7f2e6', wide: 0.9 }).legs(C.cloth).boots(C.dark, { high: 0.5, fold: '#f7f2e6' }).skirt(C.main, 0.55, { flare: 0.03, hem: C.trim }).belt(C.dark, { buckle: C.trim, big: 1.4 }).buttons(C.trim, 0.3, 0.7, 4, 0, 0.026)
    // White fur over the shoulders with dark flecks.
    for (let i = 0; i < 11; i++) { const a = (i / 11) * TAU; s.puff([r(0.085), r(0.075), r(0.085)], { at: [Math.sin(a) * k.wide * 0.9, k.y(0.84), Math.cos(a) * r(0.07)], seed: i + 3, color: '#fbf6ea', bone: 'chest', detail: 2, shade: 0.12 }); if (i % 2) s.ball([r(0.007), r(0.013), r(0.007)], { at: [Math.sin(a) * (k.wide * 0.9 + r(0.036)), k.y(0.82), Math.cos(a) * r(0.112)], color: '#2a2430', bone: 'chest', seg: 8 }) }
  },
})
export type LookName = 'farmer' | 'chef' | 'wizard' | 'stealth' | 'pirate' | 'astronaut' | 'soldier' | 'brawler' | 'footballer' | 'golfer' | 'dj' | 'shopkeeper' | 'guard' | 'zombie' | 'noble' | 'villager' | 'miner' | 'medic' | 'king'
