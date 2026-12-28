import * as THREE from 'three'
import type { CarPaint } from './paint'

// The paint job of Ploot itself: butter yellow lacquer, satin black, the logo in its own colours.
//
// Its picture holds no colours but inks: red is black film, green is white, blue is nothing at all, the rest is the lacquer. The edge
// between two inks is found by the card, so it stays sharp when the camera comes close, and each ink has its
// own shine: the yellow is wet lacquer, the black is satin like the carbon beside it.

export type Pen = CanvasRenderingContext2D
/** The inks of the picture. */
export const INK = { base: '#000000', black: '#ff0000', white: '#00ff00', /** Nothing is there, only for the discs on the wing. */ none: '#0000ff' } as const
/** Butter yellow and satin black, as on the site. */
export const YELLOW = 0xffcf4a, BLACK = 0x17191f

const INK_HEAD = /* glsl */ `
uniform float uInks; const vec2 uHue = vec2(.52, .06); vec4 gInk = vec4(0.);
/** How much of each ink lies here. Close by the picture is read smoothly and its edge drawn one dot of the screen wide. */
vec3 inksAt(vec2 uv){
  vec2 n = vec2(textureSize(tSkin, 0)), gx = dFdx(uv) * n, gy = dFdy(uv) * n; float w = max(length(gx), length(gy)); vec3 far = texture2D(tSkin, uv).rgb;
  if (w > 1.6) return far;
  vec2 p = uv * n - .5, c = floor(p), f = p - c, f2 = f * f, f3 = f2 * f;
  vec2 a = (1. - f) * (1. - f) * (1. - f) / 6., b = (4. - 6. * f2 + 3. * f3) / 6., d = (1. + 3. * f + 3. * f2 - 3. * f3) / 6., e = f3 / 6., s0 = a + b, s1 = d + e;
  vec2 t0 = (c - .5 + b / s0) / n, t1 = (c + 1.5 + e / s1) / n;
  vec3 near = (textureLod(tSkin, t0, 0.).rgb * s0.x + textureLod(tSkin, vec2(t1.x, t0.y), 0.).rgb * s1.x) * s0.y + (textureLod(tSkin, vec2(t0.x, t1.y), 0.).rgb * s0.x + textureLod(tSkin, t1, 0.).rgb * s1.x) * s1.y;
  near = clamp((near - .5) * max(1., 1.7 / max(w, .02)) + .5, 0., 1.);
  return mix(near, far, smoothstep(.9, 1.6, w));
}
vec3 inked(vec2 uv){ if (uInks < .5) return texture2D(tSkin, uv).rgb; vec3 k = inksAt(uv); if (k.b > .99) discard; k.r += k.b; gInk = vec4(k, 1.); return uBase * (1. - min(k.r + k.g, 1.)) + vec3(.0032, .0033, .0034) * k.r + vec3(.74, .72, .66) * k.g; }`
/** After the lacquer has set its shine: fine pearl in the yellow, no metal and a satin skin on the black. */
const INK_SHINE = /* glsl */ `
if (gInk.a > .5) { float k = gInk.r, l = min(gInk.r + gInk.g, 1.); metal = .16 * (1. - l); gMetal = metal; diffuseColor.rgb = pig * mix(1., mix(.62, 1.06, face), .8 * (1. - l)); gRough = mix(.42, .5, k); gCoatRough = mix(gCoatRough, .045, k); }`
/** Yellow under a blue sky turns to lime and black to navy, and no paint shop would deliver that: its green stays below its red. A flat look over it finds colour, not a veil of sky. */
const INK_HUE = /* glsl */ `
if (gInk.a > .5) { float y = 1. - min(gInk.r + gInk.g, 1.); vec3 a = reflectedLight.indirectDiffuse, b = reflectedLight.indirectSpecular; a.g = min(a.g, a.r * uHue.x); a.b = min(a.b, a.r * uHue.y); b.g = min(b.g, b.r * uHue.x); reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, a, y); reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, b, y); reflectedLight.indirectDiffuse *= 1. + 1.15 * y + 4. * gInk.g; clearcoatSpecularIndirect = mix(clearcoatSpecularIndirect, dot(clearcoatSpecularIndirect, vec3(.3, .6, .1)) * vec3(1.06, .98, .8) * mix(.6, 1., smoothstep(.2, .7, vUp)), y); clearcoatSpecularIndirect = mix(clearcoatSpecularIndirect, dot(clearcoatSpecularIndirect, vec3(.3, .6, .1)) * vec3(1.12, 1.02, .84) * mix(.5, 1.25, smoothstep(.5, 1.7, gSeen)), gInk.r * .9); clearcoatSpecularIndirect *= mix(1., mix(.55, 1.4, saturate(dot(nonPerturbedNormal, geometryViewDir) * 1.6)), y); }
`

const inks = new WeakMap<THREE.Material, { value: number }>()
/** Teaches a lacquer to read inks, once per car. Pictures with colours go on working. */
export function takeInks(m: CarPaint, on: boolean) {
  let u = inks.get(m)
  if (!u) {
    if (!on) return
    const mine = { value: 0 }, own = m.onBeforeCompile, key = m.customProgramCacheKey; u = mine; inks.set(m, mine)
    m.onBeforeCompile = (s, r) => {
      own.call(m, s, r); const read = /texture2D\(\s*tSkin\s*,\s*vPic\s*\)\.rgb/g, shine = /gCoatRough = [\d.]+;/, f = s.fragmentShader
      // Somebody rewrote the lacquer: better a plain yellow car than one in red and green.
      if (!read.test(f) || !shine.test(f)) { console.warn('ploot: the lacquer has changed, its inks are not drawn'); m.dress({ skin: null }); return }
      s.uniforms.uInks = mine; s.fragmentShader = f.replace(read, 'inked(vPic)').replace(shine, (q) => `${q}${INK_SHINE}`).replace('vec3 totalDiffuse =', `${INK_HUE}vec3 totalDiffuse =`).replace('void main() {', `${INK_HEAD}\nvoid main() {`)
    }
    m.customProgramCacheKey = () => `${key.call(m)}-inks`; m.needsUpdate = true
  }
  u.value = on ? 1 : 0
}

// ---- Logo -------------------------------------------------------------------

const circle = (x: number, y: number, r: number, k = r) => `M${x - r} ${y}a${r} ${k} 0 1 0 ${2 * r} 0a${r} ${k} 0 1 0 ${-2 * r} 0z`
/** The P with two eyes, from ploot-mark.svg. 64 x 64, what is drawn reaches from 11, 4 to 57, 61. */
function mark(x: Pen) {
  x.fillStyle = INK.base; x.fill(new Path2D('M34 4a23 23 0 0 0-23 23v27a7 7 0 0 0 14 0v-5.8A23 23 0 1 0 34 4z'))
  x.fillStyle = INK.white; x.fill(new Path2D(circle(31, 25.5, 7, 8.4) + circle(47, 25.5, 7, 8.4))); x.fillStyle = INK.black; x.fill(new Path2D(circle(33.4, 26.1, 4.5) + circle(49.4, 26.1, 4.5)))
}
/** The word for dark ground, from ploot-word-dark.svg. 311 x 135, what is drawn reaches from 1, 1 to 310, 134. */
function word(x: Pen) {
  x.lineWidth = 22; x.lineCap = x.lineJoin = 'round'; x.strokeStyle = INK.white; for (const d of ['M12 65V123', circle(37, 65, 25), 'M91 12V90', 'M279 18V73Q279 90 296 90H299', 'M267 41H299']) x.stroke(new Path2D(d))
  x.fillStyle = INK.base; x.fill(new Path2D(circle(143, 65, 36) + circle(218, 65, 36))); x.fillStyle = INK.black; x.fill(new Path2D(circle(154, 68, 15.5) + circle(229, 68, 15.5)))
}
const LOGO = { mark: { draw: mark, x: 34, y: 32.5, tall: 57 }, word: { draw: word, x: 155.5, y: 67.5, tall: 133 } } as const
/** A logo with its middle at a dot of the picture, so many dots tall, turned. Never mirrored, never stretched. */
export function logo(x: Pen, what: keyof typeof LOGO, at: readonly [number, number], tall: number, turn = 0) { const l = LOGO[what], k = tall / l.tall; x.save(); x.translate(at[0], at[1]); x.rotate(turn); x.scale(k, k); x.translate(-l.x, -l.y); l.draw(x); x.restore() }

// ---- Design -----------------------------------------------------------------

/**
 * Folds and shut lines of the body as they lie in the paint picture (2048 dots, see livery.ts), x and y in turn. Left side and upper view, the other half is their mirror image.
 * Taken from assets-source/hero/wild/lines.ts with paintUv() of body.ts, then moved by up to 1 cm to where the normals of the finished car really turn. When the unfolding of the body changes, take them again.
 */
const FOLD = {
  /** Fold beside the middle of the bonnet, nose to windscreen. */ bonnet: [97.1, 1443.6, 132.2, 1451.8, 149.3, 1456.1, 177.4, 1462, 220.2, 1469.6, 269.9, 1476.9, 297.6, 1481.8, 325.4, 1487, 352.8, 1492.4, 379.9, 1498, 410.5, 1504.5, 437.6, 1510.6, 467.8, 1517.7, 498.3, 1525.2, 541.5, 1536.2, 585, 1547.5],
  /** Inner edge of the front wing's flat top. */ wing: [115.3, 108.8, 140.5, 110.9, 165.7, 113.6, 203.7, 114.7, 248, 118.8, 267, 121, 305, 126.1, 323.9, 128.8, 368.1, 135.3, 399.6, 139.7, 437.4, 144.5, 462.6, 147, 481.4, 148.6, 493.8, 149.3, 519.1, 149.9, 544.3, 149.4, 569.6, 147.6, 588.5, 145.6, 613.9, 142.6, 639.6, 139.7, 665.9, 137.7, 692.5, 137, 730, 137.5, 768.2, 143.4],
  /** Gap beside the painted roof. */ roof: [997.9, 1601.9, 1008.1, 1597.5, 1017.8, 1594.4, 1037.3, 1589.7, 1063.4, 1585.6, 1096.4, 1582, 1119.5, 1581.2, 1142.6, 1581.1, 1165.6, 1581.2, 1195.3, 1581.8, 1218.3, 1583.8, 1241.4, 1584.5, 1260.9, 1584, 1280.5, 1581.4, 1309.5, 1576.6, 1338.7, 1572, 1364.4, 1566.6, 1389.8, 1559.7],
  /** Crease along the side, from the black point on the door to the intake, over it, and the gap down to the rear wheel. */ side: [1083.7, 238.1, 1112.1, 233.4, 1144.1, 228.2, 1172.4, 223.7, 1204.4, 218.8, 1239.9, 214, 1278.7, 209.2, 1322, 200.4, 1331, 199.6, 1350.2, 203.7, 1374.6, 205.2, 1399.1, 206.7, 1442.8, 211.3, 1471.7, 215.3, 1500.6, 218.9, 1519.9, 221.6, 1558.6, 228.3, 1578.2, 232.9, 1592.3, 235.4, 1621.9, 243.2, 1644.7, 253.1],
  /** Ridge of the rear wing. */ haunch: [1547.2, 157.7, 1573.6, 156.1, 1603.3, 154.3, 1622.8, 153.2, 1655.7, 151.9, 1675.1, 151.3, 1687.9, 151, 1706.9, 150.7, 1732.2, 150.5, 1757.4, 150.4, 1788.9, 150.6, 1814.2, 150.7, 1839.7, 151, 1865.8, 151.4, 1898.8, 152.2, 1922.5, 152.9, 1961.5, 154.6, 1983, 155.6, 1994, 156],
} as const
const TOP = 1386.5, DOWN = 524.288
type Run = readonly number[]
const over = (l: Run): number[] => l.map((v, i) => (i % 2 ? 2 * TOP - v : v)), back = (l: Run): number[] => { const o: number[] = []; for (let i = l.length - 2; i >= 0; i -= 2) o.push(l[i]!, l[i + 1]!); return o }
/** An area between runs of points: every run is one smooth line, between runs there is a corner. */
export function area(...runs: Run[]): Path2D {
  const q = new Path2D(); let first = true
  for (const r of runs) for (let i = 0; i < r.length; i += 2) {
    const c = r[i]!, d = r[i + 1]!; if (!i) { if (first) q.moveTo(c, d); else q.lineTo(c, d); first = false; continue }
    const at = (k: number) => [r[Math.max(0, Math.min(r.length - 2, k))]!, r[Math.max(0, Math.min(r.length - 2, k)) + 1]!] as const, [px, py] = at(i - 4), [ax, ay] = at(i - 2), [nx, ny] = at(i + 2)
    q.bezierCurveTo(ax + (c - px) / 6, ay + (d - py) / 6, c - (nx - ax) / 6, d - (ny - ay) / 6, c, d)
  }
  q.closePath(); return q
}
/** Draws on the left flank, then its mirror image on the right one. Not for logos. */
export function flanks(x: Pen, f: () => void) { for (const right of [false, true]) { x.save(); if (right) { x.translate(2048, DOWN); x.scale(-1, 1) } x.beginPath(); x.rect(0, 0, 2048, DOWN - 6); x.clip(); f(); x.restore() } }

/**
 * The Ploot car. One black shape per side: a point at the lower corner of the door, up to the crease, into the carbon of the intake and out again over the haunch to the tail lamp.
 * On top a black wedge from the nose to the windscreen on both sides of a yellow bonnet, black roof, black middle of the tail with the word for whoever drives behind.
 */
function drawPloot(x: Pen) {
  x.fillStyle = INK.black
  for (const m of [(l: Run) => l, over]) x.fill(area(m(FOLD.bonnet), m([650, 1566]), m([764, 1668]), m([700, 1690]), m([90, 1560])))
  x.fill(area([930, 1660, ...FOLD.roof, 1420, 1552], [1420, 2 * TOP - 1552, ...back(over(FOLD.roof)), 930, 2 * TOP - 1660]))
  x.fillRect(1740, TOP - 137, 300, 274)
  flanks(x, () => {
    x.fillStyle = INK.black; x.fill(area([90, 60], FOLD.wing, [790, 150], [790, 60]))
    x.fill(area([740, 484], [793.6, 480.4], [800.5, 467], [1034, 245.3], FOLD.side, [1668, 263], [1668, 540], [740, 540]))
    x.fill(area([1330, 202, ...FOLD.haunch, 2010, 150], [2010, 200, 1951, 199, 1905, 199], [1760, 193, 1650, 205, 1562, 230]))
  })
  logo(x, 'word', [1094, 339], 114, -0.15); logo(x, 'word', [2048 - 1094, 339 + DOWN], 114, 0.15); logo(x, 'word', [1912, TOP], 98, -Math.PI / 2)
  // The end plates of the wing take their mark from here: it lies straight on the carbon.
  x.fillStyle = INK.none; x.fillRect(150, 1740, 300, 300); logo(x, 'mark', [306, 1890], 176)
}

/** The picture of a design. */
export function inkPicture(draw: (x: Pen) => void = drawPloot, dots = 2048): THREE.Texture {
  // Drawn by the processor at twice the size, then halved: a graphics card knows only a few steps between inside and outside of a shape, and close by its edge would wave.
  const sheet = (n: number) => { const c = document.createElement('canvas'); c.width = c.height = n; return [c, c.getContext('2d', { alpha: false, willReadFrequently: true })!] as const }
  const [big, x] = sheet(dots * 2), [c, y] = sheet(dots)
  x.scale(dots / 1024, dots / 1024); x.fillStyle = INK.base; x.fillRect(0, 0, 2048, 2048); draw(x); y.imageSmoothingQuality = 'high'; y.drawImage(big, 0, 0, dots, dots); big.width = big.height = 1
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; t.anisotropy = 16; t.name = 'livery ploot'; t.onUpdate = () => { c.width = c.height = 1; t.onUpdate = null }; return t
}
