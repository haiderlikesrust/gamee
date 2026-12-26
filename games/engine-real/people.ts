import * as THREE from 'three'
import { clamp, lerp, Rng, smooth, type Vec3 } from '../engine/math'
import { brick, egg, frame, over, rod, Shape, tube, type Field, type Skin, type Slice, type Tube } from './body'
import { Later, type Slices } from './later'
import { garment, garmentLooks, join, photoMaterial, sew, thinBody, type BareFace, type Fit, type Garment, type Look, type Photo, type Piece, type View } from './outfit'
import { RealBody, type Kit } from './soldier'

// People of a city. One head is modelled once and then bent to eight photographed
// faces: every landmark moves to where it is in the picture, the profile follows
// the silhouette, and hair is pushed out to the outline of the real hair.


type P2 = readonly [number, number]
export interface Face {
  w: number; h: number
  /** Pixels per metre in the front picture, and its middle column. */ s: number; cx: number
  /** Rows of crown, hairline, brow, eye, nose tip, nose base, mouth, chin dent and chin: front picture, then side picture. */
  front: readonly number[]; side: readonly number[]
  /** Half widths of the face at brow, eye, nose base, mouth, dent and just above the chin. */ wide: readonly number[]
  /** Middle and half height of the ear in the side picture. */ ear: readonly [number, number, number]
  /** Half widths of nose and mouth, metres. */ nose: number; mouth: number
  /** Outline of the skin of the face from ear to ear over the forehead. Everything outside is hair. */ skin: readonly P2[]
  /** Outline of the hair in the side picture. */ hair: readonly P2[]
  /** Row in the back picture where the hair ends. */ nape: number
  /** Every 14 rows: half width with hair, front and back edge of the side picture. */ half: string; face: string; back: string; bx: number
  /** How far hair stands off beside the ears, how rough its surface is, 0 straight to 1 curly. */ off: number; rough: number; curl: number
  neck: number; tone: Vec3; bun?: readonly [number, number, number]; covered?: boolean; backMax?: number
}
export const FACES: readonly Face[] = [
  { w: 804, h: 360, s: 1238, cx: 122, front: [4, 72, 136, 156, 193, 208, 246, 261, 308], side: [4, 86, 132, 153, 194, 207, 240, 256, 296], wide: [82, 84, 83, 76, 71, 52], ear: [424, 196, 37], nose: 0.0174, mouth: 0.0295, neck: 0.058, off: 0.009, rough: 0.005, curl: 0.7, tone: [0.94, 0.86, 0.85], nape: 280,
    skin: [[43, 170], [45, 120], [50, 98], [66, 76], [90, 66], [115, 62], [135, 72], [160, 80], [185, 98], [197, 118], [200, 170]], hair: [[285, 50], [300, 80], [318, 96], [335, 104], [345, 112], [355, 140], [362, 165], [366, 192], [384, 198], [392, 180], [402, 165], [420, 158], [440, 165], [450, 190], [448, 225], [446, 245], [460, 262], [480, 280], [600, 280], [600, -50], [285, -50]],
    half: '15 41 68 84 97 103 108 113 112 109 107 105 105 105 103 101 97 79 77 72 72 73 74 77 101 113', face: '396 357 309 278 274 289 295 291 286 280 281 275 264 254 249 269 268 272 271 274 273 285 339 343 352 360', back: '402 465 486 497 504 527 532 536 540 543 544 543 541 534 529 521 513 506 500 495 491 487 490 497 512 522', bx: 672 },
  { w: 780, h: 348, s: 1222, cx: 111, front: [4, 50, 128, 152, 190, 205, 238, 252, 292], side: [4, 50, 120, 146, 186, 198, 229, 245, 274], wide: [82, 83, 80, 72, 66, 50], ear: [407, 184, 34], nose: 0.0156, mouth: 0.027, neck: 0.05, off: 0.005, rough: 0.0012, curl: 0, tone: [1.04, 1.11, 1.21], nape: 252, bun: [514, 208, 31], backMax: 462,
    skin: [[27, 190], [31, 120], [45, 82], [70, 58], [100, 46], [115, 44], [140, 50], [165, 66], [183, 90], [194, 125], [198, 190]], hair: [[296, 46], [315, 72], [332, 98], [345, 125], [352, 145], [368, 158], [385, 162], [395, 152], [415, 150], [430, 165], [432, 195], [430, 225], [425, 240], [440, 252], [600, 252], [600, -50], [296, -50]],
    half: '1 37 57 75 84 92 98 101 102 102 106 108 105 102 97 90 76 74 70 65 64 65 66 73 96', face: '388 346 306 292 287 278 273 270 268 269 268 257 247 237 248 258 259 260 264 264 329 339 346 352 357', back: '402 440 463 479 492 501 507 512 515 516 514 512 523 537 541 540 536 532 509 455 455 458 464 472 485', bx: 666 },
  { w: 860, h: 352, s: 1333, cx: 142, front: [4, 44, 120, 142, 182, 198, 227, 245, 299], side: [4, 44, 112, 138, 174, 187, 218, 240, 278], wide: [85, 87, 87, 82, 77, 56], ear: [455, 168, 36], nose: 0.0214, mouth: 0.0274, neck: 0.062, off: 0.004, rough: 0.0022, curl: 1, tone: [0.41, 0.38, 0.32], nape: 222,
    skin: [[58, 200], [62, 110], [72, 70], [88, 48], [110, 40], [142, 40], [175, 42], [200, 52], [214, 75], [225, 110], [229, 200]], hair: [[355, 44], [375, 42], [392, 50], [398, 80], [403, 110], [410, 140], [425, 140], [440, 132], [458, 130], [475, 142], [480, 165], [488, 185], [500, 205], [515, 222], [620, 222], [620, -50], [355, -50]],
    half: '10 39 61 76 87 92 95 97 97 96 107 109 106 104 100 87 85 81 79 78 78 80 100 121 134 135', face: '443 395 366 352 341 332 326 320 317 319 313 302 290 292 296 295 295 301 304 307 338 380 387 395 398 397', back: '455 498 520 533 543 550 555 559 560 560 558 554 547 541 534 529 527 524 524 525 526 531 549 560 569 569', bx: 712 },
  { w: 868, h: 352, s: 1238, cx: 143, front: [4, 62, 122, 150, 190, 207, 240, 256, 296], side: [4, 60, 122, 148, 186, 202, 235, 250, 284], wide: [77, 80, 80, 78, 71, 56], ear: [425, 190, 33], nose: 0.019, mouth: 0.0262, neck: 0.05, off: 1, rough: 0.0014, curl: 0, tone: [0.93, 0.92, 0.83], nape: 290, covered: true,
    skin: [[66, 270], [66, 200], [70, 140], [80, 90], [105, 66], [140, 58], [165, 58], [190, 72], [208, 98], [220, 140], [230, 200], [226, 250], [220, 270]], hair: [[305, 48], [330, 62], [350, 62], [360, 90], [366, 130], [380, 165], [390, 200], [400, 230], [408, 255], [404, 280], [397, 292], [620, 292], [620, -50], [305, -50]],
    half: '2 41 64 79 90 98 105 111 115 120 123 127 130 133 134 134 134 131 127 120 111 82 61 67 87 102', face: '444 384 344 319 312 309 311 312 312 312 312 311 301 291 289 302 296 298 303 301 304 361 373 381 387 390', back: '448 486 509 524 536 545 552 559 564 568 572 575 577 579 579 577 575 572 565 556 535 494 499 508 522 528', bx: 729 },
  { w: 764, h: 332, s: 1238, cx: 122, front: [4, 72, 126, 147, 186, 203, 228, 242, 284], side: [4, 68, 122, 140, 182, 194, 217, 235, 263], wide: [78, 79, 79, 72, 66, 48], ear: [421, 170, 40], nose: 0.018, mouth: 0.0275, neck: 0.056, off: 0.007, rough: 0.003, curl: 0.2, tone: [0.99, 1, 0.85], nape: 256,
    skin: [[42, 190], [46, 110], [52, 85], [70, 72], [100, 72], [130, 68], [155, 64], [175, 70], [190, 90], [197, 120], [201, 190]], hair: [[280, 60], [300, 70], [325, 66], [338, 75], [345, 100], [358, 120], [366, 150], [370, 170], [384, 166], [395, 140], [410, 133], [430, 130], [447, 142], [450, 165], [447, 200], [445, 225], [458, 256], [600, 256], [600, -50], [280, -50]],
    half: '10 43 69 85 94 102 103 104 102 99 97 105 106 104 103 98 76 73 69 68 68 69 92 116', face: '400 326 304 290 282 286 293 287 280 276 279 265 254 250 265 262 262 270 267 278 327 332 340 344', back: '418 456 473 488 496 505 511 514 516 517 518 517 514 509 504 495 484 472 462 463 465 472 487 492', bx: 640 },
  { w: 844, h: 332, s: 1270, cx: 138, front: [4, 56, 128, 157, 193, 207, 238, 253, 298], side: [4, 56, 118, 148, 182, 195, 222, 240, 268], wide: [80, 80, 81, 76, 70, 50], ear: [435, 184, 33], nose: 0.0193, mouth: 0.0272, neck: 0.05, off: 0.03, rough: 0.006, curl: 1, tone: [0.75, 0.69, 0.57], nape: 266,
    skin: [[56, 190], [62, 130], [72, 95], [95, 66], [120, 56], [145, 54], [170, 62], [190, 80], [205, 105], [215, 140], [218, 190]], hair: [[345, 50], [352, 62], [355, 90], [370, 110], [385, 130], [395, 150], [402, 165], [420, 170], [435, 160], [450, 152], [460, 170], [458, 200], [450, 220], [450, 245], [465, 266], [640, 266], [640, -50], [345, -50]],
    half: '4 48 74 91 108 109 113 117 126 121 122 118 117 111 104 97 89 77 68 62 61 61 77 106', face: '423 364 354 339 337 324 311 305 300 300 302 295 281 272 284 274 275 281 281 286 352 359 364 368', back: '430 476 497 517 535 542 551 559 553 562 567 559 557 553 548 534 530 509 497 476 477 482 496 504', bx: 710 },
  { w: 772, h: 328, s: 1254, cx: 122, front: [4, 20, 120, 142, 183, 197, 231, 245, 293], side: [4, 20, 113, 134, 172, 184, 213, 232, 266], wide: [86, 86, 84, 78, 73, 56], ear: [420, 173, 43], nose: 0.0183, mouth: 0.03, neck: 0.058, off: 0.012, rough: 0.0025, curl: 0.1, tone: [0.86, 0.78, 0.79], nape: 232,
    skin: [[32, 190], [36, 110], [50, 70], [60, 50], [80, 30], [105, -30], [150, -30], [170, 30], [185, 45], [200, 70], [210, 110], [212, 190]], hair: [[395, 40], [430, 34], [600, 20], [600, 232], [485, 232], [460, 210], [450, 180], [447, 150], [435, 135], [410, 130], [398, 140], [385, 158], [365, 160], [358, 150], [365, 110], [372, 80], [380, 60]],
    half: '7 28 45 73 88 95 99 102 104 105 109 112 112 109 103 96 83 77 73 72 71 82 104 114', face: '408 350 337 318 305 297 290 281 277 279 266 255 248 257 268 270 269 271 268 276 325 333 346 349', back: '413 454 468 485 492 502 509 514 517 520 520 519 516 509 505 499 493 481 483 489 499 513 516 448', bx: 650 },
  { w: 832, h: 332, s: 1270, cx: 138, front: [4, 56, 128, 147, 180, 200, 231, 245, 289], side: [4, 60, 118, 138, 178, 189, 216, 232, 262], wide: [80, 82, 82, 77, 72, 54], ear: [432, 188, 30], nose: 0.0197, mouth: 0.0256, neck: 0.05, off: 0.03, rough: 0.004, curl: 0.1, tone: [0.95, 0.96, 0.92], nape: 264,
    skin: [[52, 200], [58, 140], [75, 118], [100, 98], [125, 75], [150, 58], [170, 56], [180, 70], [192, 95], [208, 120], [216, 150], [220, 200]], hair: [[300, 90], [320, 75], [335, 55], [350, 55], [360, 75], [375, 95], [385, 130], [395, 150], [412, 172], [430, 178], [450, 172], [458, 185], [455, 205], [455, 230], [465, 262], [640, 262], [640, -50], [300, -50]],
    half: '0 47 79 91 99 107 113 117 120 116 123 121 124 117 107 93 90 87 70 66 64 65 74 104', face: '442 396 341 314 304 299 298 303 308 310 303 291 279 285 297 296 297 299 295 305 351 361 370 373', back: '445 489 512 526 532 540 544 545 548 553 555 554 550 553 550 543 531 526 519 504 487 500 511 519', bx: 694 },
]

// ---- One head for all -------------------------------------------------------

/** Heights above the chin of the landmarks in the model, same order as the rows of a face. */
const MARKS = [0.226, 0.178, 0.138, 0.118, 0.084, 0.073, 0.048, 0.034, 0], CHIN = 1.572, FWD = 0.012, EAR = -0.022
const SKIN = 0, EYE = 1
let solids: [Shape, Shape] | null = null
/** A plain head and a left ear, chin at zero. */
function bust(): [Shape, Shape] {
  if (solids) return solids
  const s = new Shape(), F = (y: number, w: number, f: number, k: number, sq = 0): Slice => [0, y, (f + k) / 2, w, (f - k) / 2, (f - k) / 2, sq]
  s.join(tube([F(-0.004, 0.024, 0.07, 0.03), F(0.006, 0.036, 0.079, 0.0, 0.1), F(0.024, 0.05, 0.081, -0.03, 0.15), F(0.046, 0.06, 0.082, -0.055, 0.15), F(0.072, 0.0665, 0.083, -0.075, 0.12), F(0.1, 0.0705, 0.085, -0.092, 0.1), F(0.122, 0.0725, 0.087, -0.1, 0.12), F(0.146, 0.0745, 0.0945, -0.103, 0.12), F(0.172, 0.074, 0.092, -0.101, 0.05), F(0.196, 0.063, 0.077, -0.088), F(0.214, 0.042, 0.048, -0.06), F(0.226, 0.016, 0.01, -0.024)]), SKIN)
  s.join(tube([[0, -0.15, -0.036, 0.062, 0.058], [0, -0.09, -0.026, 0.055, 0.054], [0, -0.03, -0.018, 0.053, 0.053], [0, 0.05, -0.02, 0.05, 0.05]]), SKIN, 0.022)
  for (const q of [1, -1]) {
    // Cheekbone, jaw, brow, the hollow of the eye and the eye in it.
    s.join(egg([q * 0.046, 0.094, 0.052], [0.02, 0.016, 0.024]), SKIN, 0.02).join(egg([q * 0.03, 0.139, 0.0815], [0.026, 0.0085, 0.011], [0, q * 0.35, q * -0.08]), SKIN, 0.014)
    s.cut(egg([q * 0.034, 0.1195, 0.1015], [0.02, 0.0125, 0.0135]), 0.016)
    s.join(egg([q * 0.0315, 0.1178, 0.0702], [0.0165, 0.0112, 0.0142]), EYE, 0.009)
    s.join(egg([q * 0.0128, 0.0775, 0.0895], [0.0078, 0.0085, 0.0115]), SKIN, 0.006)
  }
  s.join(rod([0, 0.124, 0.083], [0, 0.088, 0.104], 0.0068, 0.0088), SKIN, 0.011).join(egg([0, 0.0835, 0.1045], [0.0112, 0.0098, 0.0112]), SKIN, 0.007)
  for (const q of [1, -1]) s.cut(egg([q * 0.0062, 0.0735, 0.1015], [0.0036, 0.0032, 0.0062]), 0.003)
  s.join(egg([0, 0.0535, 0.0785], [0.0255, 0.0062, 0.0135]), SKIN, 0.006).join(egg([0, 0.0425, 0.0775], [0.0215, 0.0068, 0.0135]), SKIN, 0.005)
  s.cut(tube([[-0.027, 0.0472, 0.078, 0.001, 0.004], [-0.012, 0.0484, 0.0925, 0.0012, 0.004], [0.012, 0.0484, 0.0925, 0.0012, 0.004], [0.027, 0.0472, 0.078, 0.001, 0.004]]), 0.0026)
  s.join(egg([0, 0.014, 0.0735], [0.02, 0.0135, 0.0125]), SKIN, 0.014)
  // A left ear at the origin, laid against the head.
  const e = new Shape(), tilt: Vec3 = [0.12, 0.32, 0]
  e.join(egg([0.004, 0, 0], [0.0065, 0.031, 0.0175], tilt), 0).cut(egg([0.0125, 0.003, 0.0035], [0.0075, 0.0165, 0.0095], tilt), 0.004).join(egg([0.007, 0.0, 0.0125], [0.004, 0.0065, 0.0045]), 0, 0.004).join(egg([0.0035, -0.025, 0.004], [0.0055, 0.0085, 0.0075]), 0, 0.006)
  return (solids = [s, e])
}
const plain = [0.0046, 0.0088, 0.0165].map((cell, i) => new Later(function* (): Slices<{ face: Skin; ear: Skin; line: Float32Array }> {
    const [s, e] = bust(), face = yield* s.skinning(cell), ear = yield* e.skinning([0.0034, 0.0062, 0.011][i]!), line = new Float32Array(80).fill(-1)
    for (let v = 0; v < face.look.length; v++) { const x = face.pos[v * 3]!, k = Math.round((face.pos[v * 3 + 1]! + 0.15) / 0.005); if (Math.abs(x) < 0.006 && k >= 0 && k < 80) line[k] = Math.max(line[k]!, face.pos[v * 3 + 2]!) }
    for (let k = 1; k < 80; k++) if (line[k]! < 0) line[k] = line[k - 1]!
    return { face, ear, line }
}))

const via = (x: number, from: readonly number[], to: readonly number[]) => { let i = 0; const n = from.length; while (i < n - 2 && (from[0]! > from[1]! ? x < from[i + 1]! : x > from[i + 1]!)) i++; return to[i]! + ((x - from[i]!) / (from[i + 1]! - from[i]!)) * (to[i + 1]! - to[i]!) }
const list = (s: string) => s.split(' ').map(Number)
const row14 = (t: readonly number[], y: number) => { const k = clamp(y / 14, 0, t.length - 1.001), i = k | 0; return lerp(t[i]!, t[i + 1]!, k - i) }
/** Signed distance to an outline: negative inside. */
function within(p: readonly P2[], x: number, y: number) {
  let d = 1e9, inside = false
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [ax, ay] = p[j]!, [bx, by] = p[i]!, ex = bx - ax, ey = by - ay, t = clamp(((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1)); d = Math.min(d, Math.hypot(x - ax - ex * t, y - ay - ey * t)); if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside }
  return inside ? -d : d
}
const hash = (x: number, y: number, z: number) => { const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return n - Math.floor(n) }
const noise = (x: number, y: number, z: number) => { const a = Math.floor(x), b = Math.floor(y), c = Math.floor(z), u = smooth(x - a), v = smooth(y - b), w = smooth(z - c), l = (i: number, j: number) => lerp(hash(a + i, b + j, c), hash(a + i, b + j, c + 1), w); return lerp(lerp(l(0, 0), l(1, 0), u), lerp(l(0, 1), l(1, 1), u), v) * 2 - 1 }
function turned(s: Skin) {
  const { pos, idx } = s, n: number[] = new Array(pos.length).fill(0)
  for (let t = 0; t < idx.length; t += 3) { const a = idx[t]! * 3, b = idx[t + 1]! * 3, c = idx[t + 2]! * 3, ux = pos[b]! - pos[a]!, uy = pos[b + 1]! - pos[a + 1]!, uz = pos[b + 2]! - pos[a + 2]!, vx = pos[c]! - pos[a]!, vy = pos[c + 1]! - pos[a + 1]!, vz = pos[c + 2]! - pos[a + 2]!, x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const i of [a, b, c]) { n[i]! += x; n[i + 1]! += y; n[i + 2]! += z } }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i]!, n[i + 1]!, n[i + 2]!) || 1; n[i]! /= l; n[i + 1]! /= l; n[i + 2]! /= l }
  return n
}

const heads = new Map<string, Later<Piece[]>>()
/** The head of one photographed person, standing on the neck of a body. */
export function headPieces(which: number, level: number): Later<Piece[]> { const key = `${which} ${level}`; let h = heads.get(key); if (!h) heads.set(key, (h = new Later(() => bent(which, level)))); return h }
function* bent(which: number, level: number): Slices<Piece[]> {
  const f = FACES[which]!, chinF = f.front[8]!, even = (r: readonly number[]) => r.map((v, i) => (i === 1 ? lerp(r[2]!, r[0]!, 0.4545) : v)), front = even(f.front), aside = even(f.side), up = front.map((r) => (chinF - r) / f.s), low = [...up, -0.15], marks = [...MARKS, -0.15], sideRows = [...aside, f.side[8]! + 0.15 * f.s]
  // The side picture is a little larger or smaller than the front one.
  const sS = (f.s * (f.side[8]! - f.side[3]!)) / (f.front[8]! - f.front[3]!), half = list(f.half), edge = list(f.face), rear = list(f.back), depth = (col: number) => EAR + (f.ear[0] - col) / sS
  const toRow = (y: number) => chinF - y * f.s, toSide = (y: number) => via(y, low, sideRows), levels = [MARKS[2]!, MARKS[3]!, MARKS[5]!, MARKS[6]!, MARKS[7]!, 0.016], own = [0.0742, 0.0722, 0.0672, 0.0605, 0.0555, 0.0445]
  const ratio = levels.map((_, i) => f.wide[i]! / f.s / own[i]!), profile = (y: number) => depth(row14(edge, Math.min(toSide(y), f.side[8]! - 6)))
  const { face, ear, line } = yield* plain[level]!.wait()
  const n = face.look.length, pos = Array.from(face.pos), centre = (y: number) => row14(line as unknown as number[], ((y + 0.15) / 0.005) * 14), hairy = new Uint8Array(n), stick = new Float32Array(n)
    const low2 = centre(0.03), high = centre(0.155), dLow = profile(via(0.03, marks, low)) - low2, dHigh = profile(via(0.155, marks, low)) - high
    for (let i = 0; i < n; i++) {
      if (i % 1024 === 0) yield
      const x = face.pos[i * 3]!, y = face.pos[i * 3 + 1]!, z = face.pos[i * 3 + 2]!, ax = Math.abs(x), Y = via(y, marks, low), chin = smooth((y + 0.03) / 0.035)
      const kFace = lerp(f.neck / 0.055, y > MARKS[2]! ? ratio[0]! : y < 0.016 ? ratio[5]! : via(y, levels, ratio), chin), feature = y > 0.062 && y < 0.1 ? f.nose / 0.0205 : y > 0.03 && y <= 0.062 ? f.mouth / 0.0265 : 1
      let px = x * lerp(feature, kFace, smooth((ax - 0.018) / 0.026)), pz = z
      // The broad shift bends the whole face, the fine one only the nose, lips and chin.
      const broad = lerp(dLow, dHigh, clamp((y - 0.03) / 0.125)), fine = (y > -0.012 ? profile(Y) - centre(y) : 0) - broad, ahead = smooth(z / 0.075)
      pz += (broad * ahead + clamp(fine, -0.02, 0.02) * ahead * Math.exp(-((ax / 0.0155) ** 2))) * chin
      // Hair or skin? The front picture knows the forehead, the side picture the rest.
      const nz = face.nor[i * 3 + 2]!, colS = f.ear[0] - (pz - EAR) * sS, rowS = toSide(Y), rowF = toRow(Y), view = smooth((nz - 0.38) / 0.3) * (z > 0.01 ? 1 : 0)
      const a = within(f.skin, f.cx + px * f.s, Math.min(rowF, f.skin[0]![1] - 1)), b = -within(f.hair, colS, rowS) - (f.covered ? 6 : 0), nape = f.nape - (rowF - f.front[0]!) - 4
      let hair = lerp(smooth(b / 7 + 0.5) * (nz < -0.5 ? smooth(nape / 8 + 0.5) : 1), smooth(a / 7 + 0.9) * (rowF < f.skin[0]![1] ? 1 : 0), view)
      // Hair grows out of the skin: thin at its edge, full a finger's width further in.
      const thick = f.covered ? hair : Math.min(hair, lerp(smooth((b + 2) / 20), smooth((a + 2) / 20), view))
      if (hair > 0.01) {
        const w = Math.min(row14(half, rowF) / f.s, rowF > f.front[2]! ? f.wide[rowF < f.front[5]! ? 1 : 3]! / f.s + f.off : 1), zf = Math.max(0.03, profile(Y) + 0.012), zb = Math.max(0.03, -0.01 - depth(f.backMax && rowS > 140 ? Math.min(row14(rear, rowS), lerp(514, f.backMax, (rowS - 140) / 110)) : row14(rear, rowS))), dx = px, dz = pz + 0.01, l = Math.hypot(dx, dz) || 1e-4, d = dz > 0 ? zf : zb, R = 1 / Math.hypot(dx / l / w, dz / l / d)
        const far = Math.max(l, R - 0.002)
        px = lerp(px, (dx / l) * far, thick); pz = lerp(pz, (dz / l) * far - 0.01, thick)
        const fine2 = level > 1 ? 0 : f.rough, c = f.curl, wave = lerp(noise(px * 210, Y * 26, pz * 210) * 0.8 + noise(px * 90, Y * 16, pz * 90), noise(px * 120, Y * 120, pz * 120) + noise(px * 55, Y * 55, pz * 55) * 0.8, c)
        stick[i] = wave * fine2 * thick
      }
      hairy[i] = hair > 0.5 ? 1 : 0
      pos[i * 3] = px; pos[i * 3 + 1] = Y + CHIN; pos[i * 3 + 2] = pz + FWD
    }
    const skin: Skin = { ...face, pos, look: face.look.map((k, i) => (hairy[i] ? 2 : k)) as Skin['look'] }
    let nor = turned(skin)
    for (let i = 0; i < n; i++) if (stick[i]) for (let k = 0; k < 3; k++) pos[i * 3 + k]! += nor[i * 3 + k]! * stick[i]!
    nor = turned(skin)
    skin.nor = nor
    // Pictures: rows by landmarks, columns by size.
    const photo: Photo = { url: '', w: f.w, h: f.h, front: [f.cx, chinF + CHIN * f.s, f.s], back: [f.bx, chinF + CHIN * f.s, f.s], side: [f.ear[0] + (EAR + FWD) * sS, chinF + CHIN * f.s, sS] }
    const lastF = chinF + 14, lastS = f.side[8]! + 20, lastB = f.nape + 21
    const wrap = { wrap: (x: number, y: number, z: number, out: Float32Array) => { const Y = y - CHIN, end = z < -0.02 ? lastB : lastF, r = Math.min(toRow(Y), end + Math.max(0, toRow(Y) - end) * 0.1), q = Math.min(toSide(Y), lastS); out[0] = x; out[1] = (photo.front[1] - r) / f.s; out[2] = z; out[3] = (photo.side![1] - q) / sS }, behind: (p: ArrayLike<number>, a: number, b: number, c: number) => p[a * 3 + 2]! + p[b * 3 + 2]! + p[c * 3 + 2]! < -0.09 }
    const side = (x: number, y: number, z: number) => (z > -0.1 && y > CHIN - 0.06 ? Math.max(smooth((0.076 - z) / 0.022), smooth((Math.abs(x) - 0.044) / 0.012)) : 0), look = (o: Partial<Look>): Look => ({ photo, layer: 1, tint: 3, hold: 'column', wrap, side, rough: 0.55, bump: 0.35, ...o })
    const looks = [look({}), look({ rough: 0.42, bump: 0 }), look({ rough: f.curl > 0.8 ? 0.9 : 0.68, bump: 1.2 }), look({ rough: 0.5, side: 1 })], out: Piece[] = [{ skin, looks, cell: 1, dark: 0.4 }]
    if (!f.covered) {
      const Y = via(f.ear[1], sideRows, low), k = f.ear[2] / sS / 0.032, m = ear.look.length, W = via(clamp(via(Y, low, marks), 0.02, 0.137), levels, f.wide) / f.s
      for (const q of [1, -1]) {
        const p = Array.from(ear.pos), o = Array.from(ear.nor)
        for (let i = 0; i < m; i++) { p[i * 3] = q * (ear.pos[i * 3]! * 1.15 + W - 0.0075); p[i * 3 + 1] = ear.pos[i * 3 + 1]! * k + Y + CHIN; p[i * 3 + 2] = ear.pos[i * 3 + 2]! * k + EAR + FWD; o[i * 3]! *= q }
        const idx = Array.from(ear.idx); if (q < 0) for (let t = 0; t < idx.length; t += 3) { const a = idx[t]!; idx[t] = idx[t + 1]!; idx[t + 1] = a }
        out.push({ skin: { ...ear, pos: p, nor: o, idx, look: ear.look.map(() => 0) as Skin['look'] }, looks: [looks[3]!], cell: 1, dark: 0.8 })
      }
    }
    if (f.bun) {
      const c: Vec3 = [0, via(f.bun[1], sideRows, low) + CHIN, depth(f.bun[0]) + FWD], r = f.bun[2] / sS, b = new Shape().join(egg(c, [r * 1.12, r * 1.2, r]), 0), s = b.skin([0.0055, 0.01, 0.018][level]!)
      if (level < 2) for (let i = 0; i < s.look.length; i++) { const x = s.pos[i * 3]!, y = s.pos[i * 3 + 1]! - c[1], a = Math.atan2(y, x), t = Math.sin(a * 3 + Math.hypot(x, y) * 240) * 0.0022; for (let k = 0; k < 3; k++) s.pos[i * 3 + k]! += s.nor[i * 3 + k]! * t }
      out.push({ skin: s, looks: [look({ rough: 0.7, bump: 1.2, side: 1 })], cell: 1 })
    }
    return out
}

// ---- Clothes ----------------------------------------------------------------

interface Wear {
  url: string; w: number; front: View; back: View; woman: boolean
  /** Height of the chin and of the edge of the collar in the photograph, metres. */ chin: number; collar: number
  /** Left middle, left half, right middle, right half, every 5 cm from 2 cm up. */ legs: readonly number[]
  /** Middle and half width of each arm every 5 cm from 98 cm up. */ arms: readonly [readonly number[], readonly number[]]
  /** Height and half width of the jacket from the hem up, millimetres. The first row is the hem. */ coat: readonly P2[]
  /** Short sleeves end here, metres. */ sleeve?: number
  vest?: boolean; rough: number; faces: readonly number[]
  /** Colours it also comes in, multiplied over the photograph. */ dyes: readonly Vec3[]
}
export const STYLES = ['hoodie', 'leather', 'suit', 'blazer', 'tshirt', 'sporty', 'worker', 'denim', 'flannel', 'coat'] as const
export type Style = (typeof STYLES)[number]
const CLOTHES: Record<Style, Wear> = {
  hoodie: { url: 'civ1a', w: 720, chin: 1.56, collar: 1.497, front: [183.5, 989, 530.56], back: [542, 989, 530], woman: false, rough: 0.95, faces: [0, 4, 2], dyes: [[1, 1, 1], [1.5, 1.35, 1.2], [0.75, 0.9, 1.2], [1.25, 0.8, 0.72]], coat: [[928, 184], [955, 179], [990, 175], [1020, 178], [1080, 175], [1140, 164], [1200, 163]],
    legs: [163, 51, -158, 50, 147, 54, -147, 48, 138, 52, -138, 54, 137, 64, -137, 64, 125, 60, -132, 59, 130, 65, -127, 57, 130, 65, -131, 60, 127, 64, -132, 63, 127, 64, -132, 61, 122, 62, -125, 58, 115, 59, -116, 60, 110, 62, -112, 62, 109, 67, -108, 66, 106, 74, -108, 75, 102, 80, -103, 81, 97, 85, -97, 87], arms: [[271, 40, 266, 45, 253, 49, 241, 51, 230, 52, 220, 53, 209, 51, 197, 53, 186, 54, 175, 49], [283, 39, 273, 43, 261, 47, 248, 49, 236, 50, 221, 49, 209, 51, 196, 54, 182, 58, 169, 54]] },
  leather: { url: 'civ1b', w: 728, chin: 1.463, collar: 1.42, front: [184, 976, 545.88], back: [542, 978, 548.82], woman: true, rough: 0.5, faces: [1, 5, 3], dyes: [[1, 1, 1], [0.45, 0.48, 0.55], [1.25, 0.8, 0.75]], coat: [[943, 172], [965, 170], [990, 167], [1020, 157], [1080, 143], [1140, 138], [1200, 143]],
    legs: [136, 44, -132, 44, 125, 38, -125, 38, 120, 34, -121, 35, 120, 41, -123, 40, 119, 46, -122, 45, 120, 50, -122, 50, 117, 51, -120, 54, 115, 53, -118, 56, 114, 55, -114, 57, 105, 54, -104, 57, 99, 55, -97, 55, 99, 60, -96, 61, 96, 61, -93, 63, 95, 68, -93, 69, 94, 76, -92, 77, 94, 85, -92, 86], arms: [[241, 42, 229, 44, 215, 45, 203, 46, 191, 45, 177, 48, 165, 48, 152, 48, 144, 46, 137, 46], [246, 41, 233, 44, 216, 44, 204, 45, 189, 44, 174, 44, 159, 44, 148, 46, 140, 45, 134, 46]] },
  suit: { url: 'civ2a', w: 712, chin: 1.535, collar: 1.478, front: [173.5, 959, 497.22], back: [529, 960, 498.33], woman: false, rough: 0.85, faces: [2, 6, 4, 0], dyes: [[1, 1, 1], [1.9, 1.75, 1.5], [0.7, 0.6, 0.5], [1.5, 1.3, 1.25]], coat: [[807, 197], [870, 201], [930, 198], [990, 193], [1050, 183], [1110, 171], [1200, 172]],
    legs: [178, 50, -160, 50, 145, 53, -138, 50, 136, 50, -130, 46, 137, 57, -125, 51, 137, 55, -127, 57, 133, 59, -130, 62, 134, 64, -129, 67, 132, 64, -126, 68, 129, 61, -122, 66, 122, 60, -117, 65, 119, 65, -110, 66, 113, 71, -103, 67, 109, 75, -101, 77, 106, 80, -96, 82, 103, 89, -93, 89], arms: [[284, 42, 274, 46, 262, 49, 248, 51, 237, 48, 225, 56, 213, 56, 201, 60, 189, 60, 177, 58], [275, 43, 263, 46, 252, 49, 238, 51, 223, 50, 212, 57, 199, 56, 190, 60, 180, 60, 170, 58]] },
  blazer: { url: 'civ2b', w: 664, chin: 1.456, collar: 1.4, front: [169, 942, 509.47], back: [499, 943, 510.06], woman: true, rough: 0.86, faces: [3, 7, 5, 1], dyes: [[1, 1, 1], [0.35, 0.38, 0.46], [0.95, 0.72, 0.55], [0.6, 0.72, 0.78]], coat: [[852, 192], [880, 190], [930, 174], [990, 157], [1050, 141], [1110, 133], [1200, 146]],
    legs: [123, 42, -122, 43, 103, 38, -102, 39, 112, 53, -111, 56, 107, 58, -107, 58, 106, 59, -107, 60, 106, 59, -107, 60, 106, 59, -107, 60, 104, 59, -105, 60, 103, 60, -102, 61, 101, 64, -101, 64, 98, 67, -97, 68, 97, 72, -95, 72, 97, 78, -95, 78, 96, 82, -94, 82, 95, 87, -93, 89], arms: [[237, 39, 224, 42, 212, 44, 198, 44, 188, 47, 176, 45, 163, 49, 153, 49, 145, 46, 138, 46], [242, 39, 228, 40, 213, 42, 199, 44, 185, 41, 171, 45, 159, 47, 150, 47, 142, 46, 136, 46]] },
  tshirt: { url: 'civ3a', w: 664, chin: 1.573, collar: 1.49, front: [168, 962, 495.05], back: [494, 964, 496.7], woman: false, rough: 0.92, sleeve: 1.262, faces: [4, 0, 2], dyes: [[1, 1, 1], [0.35, 0.8, 1.2], [0.5, 0.95, 0.6], [1.6, 3.2, 2.6]], coat: [[923, 192], [945, 188], [990, 172], [1050, 163], [1110, 157], [1170, 152], [1200, 155]],
    legs: [182, 53, -197, 54, 163, 49, -177, 52, 151, 53, -165, 49, 149, 67, -160, 69, 145, 71, -159, 74, 141, 67, -153, 72, 142, 66, -146, 66, 141, 67, -144, 66, 138, 66, -139, 67, 132, 66, -132, 66, 128, 66, -127, 65, 123, 71, -123, 71, 128, 84, -123, 83, 124, 90, -118, 90, 113, 92, -107, 92], arms: [[273, 28, 264, 37, 256, 42, 246, 45, 236, 43, 223, 42, 213, 47, 202, 52, 191, 55, 180, 54], [272, 28, 260, 36, 248, 43, 237, 46, 226, 43, 211, 42, 203, 47, 194, 52, 184, 55, 174, 54]] },
  sporty: { url: 'civ3b', w: 680, chin: 1.506, collar: 1.45, front: [168, 949, 508.72], back: [510, 953, 512.79], woman: true, rough: 0.7, faces: [5, 1, 3], dyes: [[1, 1, 1], [3.2, 0.7, 0.8], [1.3, 0.75, 1.5], [1.7, 1.5, 1.35]], coat: [[932, 172], [950, 167], [990, 156], [1050, 141], [1110, 127], [1170, 132], [1200, 138]],
    legs: [147, 51, -147, 51, 143, 42, -143, 41, 138, 33, -140, 33, 137, 27, -140, 26, 136, 33, -139, 34, 133, 42, -136, 41, 129, 50, -132, 51, 128, 55, -129, 54, 125, 52, -126, 53, 116, 51, -115, 52, 105, 56, -104, 57, 102, 59, -99, 60, 102, 65, -99, 66, 103, 72, -99, 72, 101, 80, -96, 81, 100, 86, -94, 88], arms: [[243, 34, 227, 39, 212, 42, 203, 43, 194, 45, 181, 47, 171, 48, 160, 49, 150, 47, 142, 46], [240, 34, 223, 39, 206, 42, 195, 42, 182, 48, 169, 51, 159, 51, 151, 50, 144, 47, 138, 46]] },
  worker: { url: 'civ4a', w: 720, chin: 1.565, collar: 1.5, front: [181.5, 959, 494.48], back: [535, 959, 494.48], woman: false, rough: 0.88, vest: true, faces: [2, 6, 0], dyes: [[1, 1, 1]], coat: [[887, 206], [930, 205], [990, 202], [1050, 197], [1110, 194], [1160, 188], [1200, 186]],
    legs: [184, 58, -174, 60, 161, 61, -156, 58, 156, 56, -153, 55, 155, 69, -151, 69, 150, 62, -142, 66, 150, 72, -149, 75, 143, 75, -144, 76, 141, 73, -140, 74, 138, 70, -135, 70, 131, 68, -131, 68, 126, 69, -124, 67, 125, 82, -122, 77, 126, 93, -121, 92, 121, 94, -118, 95, 119, 98, -114, 98], arms: [[298, 39, 289, 52, 279, 58, 266, 57, 255, 54, 243, 52, 231, 50, 220, 50, 208, 52, 196, 52], [300, 45, 290, 53, 279, 56, 261, 58, 251, 56, 237, 55, 224, 52, 211, 52, 198, 53, 186, 52]] },
  denim: { url: 'civ4b', w: 664, chin: 1.508, collar: 1.45, front: [164, 945, 509.41], back: [495.5, 945, 510], woman: true, rough: 0.9, faces: [5, 1, 3], dyes: [[1, 1, 1], [0.55, 0.5, 0.45], [1.5, 1.35, 1.15]], coat: [[904, 182], [930, 172], [990, 163], [1050, 149], [1110, 140], [1150, 142], [1200, 148]],
    legs: [141, 47, -141, 47, 129, 42, -134, 42, 120, 43, -126, 43, 119, 54, -122, 55, 120, 63, -124, 61, 119, 64, -123, 62, 119, 62, -120, 63, 116, 61, -119, 62, 115, 60, -114, 61, 110, 63, -109, 64, 109, 68, -110, 69, 108, 75, -107, 74, 107, 80, -102, 79, 105, 83, -99, 83, 101, 87, -95, 89], arms: [[244, 43, 233, 47, 222, 50, 213, 49, 203, 48, 193, 46, 183, 44, 173, 44, 162, 45, 150, 46], [238, 44, 221, 47, 209, 51, 198, 52, 186, 52, 174, 51, 163, 49, 154, 48, 147, 47, 140, 46]] },
  flannel: { url: 'civ5a', w: 712, chin: 1.531, collar: 1.485, front: [179.5, 981, 526.97], back: [526.5, 980, 526.4], woman: false, rough: 0.93, faces: [6, 2, 0], dyes: [[1, 1, 1], [0.6, 0.9, 1.5], [0.7, 1.4, 0.8]], coat: [[861, 197], [900, 193], [930, 191], [990, 185], [1050, 173], [1110, 167], [1200, 166]],
    legs: [155, 53, -154, 52, 134, 53, -136, 51, 126, 53, -129, 52, 128, 63, -127, 64, 125, 65, -126, 68, 121, 66, -126, 68, 119, 66, -125, 67, 118, 65, -123, 65, 118, 64, -122, 63, 116, 64, -119, 59, 109, 63, -112, 62, 103, 66, -106, 64, 104, 77, -103, 76, 103, 83, -103, 83, 103, 87, -100, 91], arms: [[276, 41, 267, 48, 256, 49, 245, 49, 231, 53, 220, 51, 208, 50, 196, 50, 185, 52, 173, 52], [273, 45, 266, 50, 250, 51, 235, 52, 222, 54, 208, 53, 196, 53, 185, 54, 175, 54, 165, 53]] },
  coat: { url: 'civ5b', w: 720, chin: 1.457, collar: 1.405, front: [177, 974, 553.29], back: [536.5, 972, 550.9], woman: true, rough: 0.96, faces: [7, 3, 1, 5], dyes: [[1, 1, 1], [0.3, 0.38, 0.6], [0.5, 0.62, 0.8], [0.75, 0.42, 0.4]], coat: [[633, 201], [700, 199], [780, 194], [840, 189], [900, 181], [960, 170], [1020, 156], [1080, 142], [1140, 142], [1200, 148]],
    legs: [127, 43, -123, 43, 115, 41, -116, 40, 106, 42, -107, 38, 105, 52, -111, 53, 103, 60, -108, 59, 102, 62, -108, 61, 101, 61, -106, 61, 100, 61, -105, 58, 99, 59, -101, 58, 95, 62, -96, 61, 94, 67, -92, 67, 92, 72, -89, 70, 94, 76, -88, 75, 94, 80, -90, 80, 94, 84, -91, 84], arms: [[238, 43, 224, 46, 211, 46, 201, 46, 186, 42, 173, 46, 163, 48, 153, 48, 144, 47, 137, 46], [228, 43, 215, 45, 202, 46, 184, 42, 172, 46, 160, 45, 150, 47, 142, 47, 136, 46, 130, 46]] },
}
// Depth of a trunk that a picture from the front cannot show: height, middle, front, back.
const MAN = [[0.62, 0.022, 0.1, 0.1], [0.8, 0.023, 0.095, 0.115], [0.87, 0.022, 0.098, 0.124], [0.94, 0.021, 0.1, 0.122], [1.05, 0.019, 0.104, 0.096], [1.2, 0.011, 0.113, 0.1], [1.3, 0.002, 0.113, 0.107], [1.4, -0.01, 0.093, 0.104], [1.46, -0.018, 0.074, 0.088], [1.495, -0.018, 0.066, 0.074], [1.52, -0.014, 0.061, 0.063], [1.54, -0.01, 0.056, 0.058]]
const WOMAN = [[0.62, 0.022, 0.13, 0.12], [0.74, 0.022, 0.118, 0.122], [0.8, 0.021, 0.1, 0.122], [0.87, 0.019, 0.09, 0.128], [0.94, 0.019, 0.088, 0.122], [1.05, 0.018, 0.083, 0.084], [1.15, 0.012, 0.092, 0.084], [1.25, 0.005, 0.122, 0.09], [1.32, 0.0, 0.112, 0.093], [1.4, -0.01, 0.084, 0.092], [1.46, -0.018, 0.067, 0.08], [1.495, -0.018, 0.06, 0.068], [1.52, -0.014, 0.055, 0.058], [1.54, -0.01, 0.05, 0.053]]
const TOP_M: readonly P2[] = [[1.3, 0.172], [1.4, 0.164], [1.46, 0.134], [1.495, 0.092], [1.52, 0.068], [1.54, 0.06]], TOP_W: readonly P2[] = [[1.25, 0.15], [1.32, 0.148], [1.4, 0.14], [1.46, 0.114], [1.495, 0.08], [1.52, 0.06], [1.54, 0.053]]
const deep = (t: readonly number[][], y: number, k: number) => via(y, t.map((r) => r[0]!), t.map((r) => r[k]!))

/** The same measurements at the size of the common skeleton. */
function grown(c: Wear): Wear & { legs: number[] } {
  const K = CHIN / c.chin, view = (v: View): View => [v[0], v[1], v[2] / K], again = (t: readonly number[], cols: number, y0: number) => { const n = t.length / cols, out: number[] = []; for (let i = 0; i < n; i++) { const p = clamp(((y0 + i * 0.05) / K - y0) / 0.05, 0, n - 1.001), j = p | 0; for (let k = 0; k < cols; k++) out.push(lerp(t[j * cols + k]!, t[(j + 1) * cols + k]!, p - j) * K) } return out }
  return { ...c, front: view(c.front), back: view(c.back), legs: again(c.legs, 4, 0.02), arms: [again(c.arms[0], 2, 0.98), again(c.arms[1], 2, 0.98)], coat: c.coat.map(([y, w]): P2 => [y * K, w * K]), collar: c.collar * K - 0.006, ...(c.sleeve ? { sleeve: c.sleeve * K } : {}) }
}

/** On top of a shoulder a photograph from the front has already reached the background. Look a little further in. */
const inward = (t: Tube): Pick<Tube, 'wrap' | 'behind'> => ({ behind: t.behind, wrap: (x, y, z, out) => { t.wrap(x, y, z, out); const k = smooth((y - 1.33) / 0.12); out[0]! *= 1 - 0.07 * k; out[1]! -= 0.03 * k } })

/** The same face on a soldier: under a helmet or a cap, with its own picture. */
export function bareFace(which: number): BareFace {
  const face = clamp(Math.round(which), 0, FACES.length - 1)
  return { key: `face${face}`, url: `head${face + 1}`, pieces: function* (level, up, ahead) { return (yield* headPieces(face, level).wait()).map((p): Piece => {
    const s = p.skin!, pos = s.pos.slice(); for (let i = 0; i < pos.length; i += 3) { pos[i + 1]! += up; pos[i + 2]! += ahead }
    return { ...p, skin: { ...s, pos }, looks: p.looks.map((q): Look => { const w = q.wrap!, side = q.side; return { ...q, layer: 3, tint: 2, wrap: { behind: (v, a, b, c) => v[a * 3 + 2]! + v[b * 3 + 2]! + v[c * 3 + 2]! < -0.09 + ahead * 3, wrap: (x, y, z, out) => w.wrap(x, y - up, z - ahead, out) }, side: typeof side === 'function' ? (x, y, z) => side(x, y - up, z - ahead) : side } }) }
  }) } }
}

const wardrobe = new Map<Style, { pieces: Piece[]; g: Garment; photo: Photo }>()
function dress(style: Style) {
  const known = wardrobe.get(style)
  if (known) return known
  // Every photograph is measured as if its person were 1.8 m tall. The body is scaled to its real height at the end.
  const c = grown(CLOTHES[style]), D = c.woman ? WOMAN : MAN, photo: Photo = { url: c.url, w: c.w, h: 1024, front: c.front, back: c.back }, rows = c.legs.length / 4, legZ: number[] = []
  for (let k = 0; k < rows; k++) { const y = 0.02 + k * 0.05, half = (c.legs[k * 4 + 1]! + c.legs[k * 4 + 3]!) / 2, mid = 1000 * via(y, [0.05, 0.17, 0.33, 0.5, 0.75, 1], [0, -0.004, -0.012, 0.006, 0.019, 0.022]); const slim = c.coat[0]![0] < 750 ? lerp(1, 0.86, smooth((y - 0.5) / 0.15)) : 1; legZ.push(mid + half * 1.08 * slim, mid - half * 1.12 * slim); if (slim < 1) for (const k2 of [1, 3]) c.legs[k * 4 + k2]! *= slim }
  const cut = (y: number, w: number, more = 0): Slice => [0, y, deep(D, y, 1), w + more, deep(D, y, 2) + more, deep(D, y, 3) + more]
  const tops = c.woman ? TOP_W : TOP_M
  // The jacket is its own shape from the hem to the waist, so it hangs over the trousers instead of growing out of them.
  const upper = c.coat.filter(([y]) => y > 1010).map(([y, w]) => cut(y / 1000, w / 1000)), hips = [cut(0.8, 0.15), cut(0.88, c.woman ? 0.172 : 0.17), cut(0.95, c.woman ? 0.163 : 0.166)]
  const fit: Fit = { photo, toes: 0.18, crotch: 0.82, shoulder: c.woman ? 0.163 : 0.178, legs: c.legs, legZ, arms: c.arms, armZ: [-0.012, 0.045], torso: [...hips, ...upper, ...(c.woman ? TOP_W : TOP_M).filter(([y]) => y < c.collar - 0.012).map(([y, w]) => cut(y, w)), cut(c.collar, via(c.collar, tops.map((t) => t[0]), tops.map((t) => t[1])))] }
  const g = garment(fit, { folds: 0.0024, shoe: 'shoe', bunch: 0.35, wrist: 0.895 }), looks = garmentLooks(fit, g, { rough: c.rough }).map((l, i): Look => (i > 2 ? { ...l, tint: i > 4 ? 3 : 1 } : i ? { ...l, wrap: inward(g.arms[i - 1]!) } : l)), skirt = new Shape()
  const wide = tube([...c.coat.filter(([y]) => y < 1100).map(([y, w]) => cut(y / 1000, w / 1000, 0.005)), cut(1.13, via(1130, c.coat.map((r) => r[0]), c.coat.map((r) => r[1])) / 1000, 0.001)], { round: 0, fold: (t, a, b) => (0.0035 * Math.sin(Math.atan2(b, a) * 7 + t * 9) + 0.002 * Math.sin(Math.atan2(b, a) * 13 - t * 20)) * smooth(1 - t / 0.3) })
  skirt.join(wide, 0)
  const hem = c.coat[0]![0] / 1000, bodyLooks = looks.map((l, i): Look => (i < 3 ? { ...l, hold: 'trunk', from: hem + 0.03 } : l)), dressed: Field = (_x, y) => (y > hem + 0.012 && y < 1.02 ? -1 : 1)
  const pieces: Piece[] = [{ shape: g.shape, looks: bodyLooks, cell: 0.0145, near: [skirt], hide: dressed }, ...g.sleeves.map((shape, i): Piece => ({ shape, cell: 0.0125, near: [g.shape], looks: [{ ...looks[1 + i]!, hold: i ? 'sleeveR' : 'sleeveL' }] })), { shape: skirt, cell: 0.0135, hide: (x, y, z) => (y > 1.03 ? g.torso.f(x, y, z) : 1), near: [g.shape], looks: [{ photo, layer: 0, hold: 'skirt', wrap: wide, rough: c.rough }] }]
  if (c.sleeve) {
    // Bare arms take the colour of the face. The sleeve is a wider ring over them.
    const cuff = new Shape(), y0 = c.sleeve
    g.arms.forEach((arm, i) => { cuff.join(over(arm.f, brick([(i ? -1 : 1) * 0.2, y0 + 0.075, 0], [0.25, 0.15, 0.4], 0.004), 0.0075, 0.004), i) })
    for (const i of [1, 2]) pieces[i]!.looks = [{ ...pieces[i]!.looks[0]!, tint: 2, rough: 0.55 }]
    pieces.push({ shape: cuff, cell: 0.0125, hide: (_x, y) => (y > y0 + 0.14 ? -1 : 1), looks: [0, 1].map((i): Look => ({ photo, layer: 0, hold: i ? 'sleeveR' : 'sleeveL', wrap: inward(g.arms[i]!), rough: c.rough })) })
  }
  if (c.vest) { const v = new Shape(); v.join(over(g.torso.f, brick([0, 1.2, 0], [0.42, 0.62, 0.6], 0.02), 0.011, 0.004), 0); pieces.push({ shape: v, cell: 0.0135, hide: g.torso.f, looks: [{ photo, layer: 0, hold: 'torso', wrap: g.torso, rough: 0.55 }] }) }
  // The edge of the collar stands around the neck instead of growing out of it.
  const ringed = new Shape(), rim = (y: number, more: number): Slice => { const [, , z, w, a, b] = cut(y, via(y, tops.map((t) => t[0]), tops.map((t) => t[1])), more); return [0, y, z, w, a, b!] }, top = c.collar + 0.006
  ringed.join(tube([rim(top - 0.05, 0.002), rim(top - 0.02, 0.003), rim(top, 0.0045)], { round: 0 }), 0).cut(tube([rim(top - 0.06, -0.016), rim(top - 0.02, -0.007), rim(top + 0.03, -0.002)], { round: 0 }), 0.002)
  pieces.push({ shape: ringed, cell: 0.0062, dark: 0.9, looks: [{ photo, layer: 0, hold: 'torso', wrap: g.torso, rough: c.rough }] })
  const out = { pieces, g, photo }
  wardrobe.set(style, out)
  return out
}

const merged = new Map<string, Later<THREE.BufferGeometry>>(), COARSE = [1, 1.8, 3.2]
const once = (key: string, make: () => Slices<THREE.BufferGeometry>) => { let g = merged.get(key); if (!g) merged.set(key, (g = new Later(make))); return g }
/** The outfit and the head as one mesh. Outfits and heads are made once and mixed. */
export function personGeometry(style: Style, face: number, level: number): Later<THREE.BufferGeometry> {
  const whole = function* (level: number, shade: THREE.BufferGeometry | null): Slices<THREE.BufferGeometry> {
    const d = dress(style), f = frames(style)
    const body = once(`${style} ${level}`, () => sew(d.pieces, f, d.g.mass, COARSE[level]!, { thick: -0.0004, tint: 2, bare: true }))
    const head = once(`head ${face} ${level}`, function* () { return yield* sew(yield* headPieces(face, level).wait(), f, d.g.mass, 1, null) })
    return yield* join([yield* body.wait(), yield* head.wait()], shade)
  }
  return once(`${style} ${face} ${level}`, function* () { return level > 2 ? yield* thinBody(yield* whole(2, null)) : yield* whole(level, yield* personGeometry(style, face, level + 1).wait()) })
}
const framed = new Map<Style, Kit['frame']>()
function frames(style: Style) { let f = framed.get(style); if (!f) { const { g } = dress(style); f = frame({ ...g.stand, neck: [0, 1.505, -0.012], head: [0, 1.592, 0.004] }, 1.8); f.rest.neck!.at.y -= 0.02; f.rest.neck!.at.z += 0.01; f.rest.head!.at.y -= 0.018; for (const n of ['armL', 'shoulderL', 'armR', 'shoulderR']) { f.rest[n]!.at.x *= 0.9; f.rest[n]!.at.y -= 0.018 } framed.set(style, f) } return f }

export interface PersonOptions {
  /** hoodie, leather, suit, blazer, tshirt, sporty, worker, denim, flannel, coat. Left out: a mix. */ style?: Style
  /** 0 to 7. Left out: one that suits the clothes. */ face?: number
  height?: number
  /** Same seed, same person. */ seed?: number
}
/** Somebody in everyday clothes. No seed gives a different person every time. */
export function person(o: PersonOptions = {}): RealBody {
  const r = new Rng((o.seed ?? Math.floor(Math.random() * 1e6)) * 7919 + 13), any = <T>(a: readonly T[]) => a[Math.floor(r.next() * a.length)]!, style = o.style ?? any(STYLES), c = CLOTHES[style]
  if (!c) throw new Error(`Unknown style "${style}". Styles: ${STYLES.join(', ')}`)
  const face = o.face === undefined ? any(c.faces) : clamp(Math.round(o.face), 0, FACES.length - 1), F = FACES[face]!, dye = any(c.dyes), m = photoMaterial(c.url, `head${face + 1}`), shade = lerp(0.9, 1.08, r.next()), [t0, t1, t2] = m.tint.value
  t0!.set(dye[0] * shade, dye[1] * shade, dye[2] * shade); t1!.setScalar(lerp(0.75, 1.12, r.next())); t2!.set(...F.tone)
  return new RealBody({ frame: frames(style), levels: [0, 1, 2, 3].map((l) => personGeometry(style, face, l)), material: m, height: o.height ?? (c.woman ? lerp(1.6, 1.74, r.next()) : lerp(1.7, 1.87, r.next())), wide: 0.075 })
}

