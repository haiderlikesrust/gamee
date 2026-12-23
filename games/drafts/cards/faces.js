import { THREE } from '@coinop/engine'
import { describe, meaning, printed, TEMPERS, WORDS } from './words.js'

// Everything that is printed: card faces, card backs and the small board face with the big
// numbers. All of it is drawn on 2D canvases. SERIF is on every phone and computer.

export const SERIF = '"Palatino Linotype", Palatino, "Book Antiqua", "Times New Roman", "Noto Serif", serif'
export const PAPER = '#dccaa2'
const INK = '#1d140e'
export const CARD = { w: 512, h: 716 }
const ART = { x: 38, y: 104, w: 436, h: 316 }
export const TILE = { w: 256, h: 358 }

export function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c }
export function texture(c) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t }

/** Same speckles every time. */
const rand = (s) => () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 }

function fibres(g, w, h, n, seed, light = '255,248,225', dark = '70,45,20') {
  const r = rand(seed)
  for (let i = 0; i < n; i++) { const x = r() * w, y = r() * h, a = r() * 6.3, l = 3 + r() * 11; g.strokeStyle = `rgba(${r() > 0.5 ? dark : light},${0.04 + r() * 0.1})`; g.lineWidth = 0.6 + r() * 0.8; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke() }
  for (let i = 0; i < n / 5; i++) { g.fillStyle = `rgba(${dark},${0.05 + r() * 0.12})`; g.fillRect(r() * w, r() * h, 1 + r() * 1.6, 1 + r() * 1.6) }
}
function paper(g, w, h, seed) {
  g.fillStyle = PAPER; g.fillRect(0, 0, w, h)
  const r = rand(seed)
  for (let i = 0; i < 5; i++) { const x = r() * w, y = r() * h, s = w * (0.2 + r() * 0.4), f = g.createRadialGradient(x, y, 0, x, y, s); f.addColorStop(0, `rgba(150,105,50,${0.05 + r() * 0.07})`); f.addColorStop(1, 'rgba(150,105,50,0)'); g.fillStyle = f; g.fillRect(0, 0, w, h) }
  fibres(g, w, h, (w * h) / 420, seed)
  const e = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.42, w / 2, h / 2, Math.hypot(w, h) * 0.56); e.addColorStop(0, 'rgba(84,50,18,0)'); e.addColorStop(1, 'rgba(84,50,18,.5)'); g.fillStyle = e; g.fillRect(0, 0, w, h)
}
export const round = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r) }

/** Text that shrinks until it fits. Returns the size it used. */
export function fit(g, text, x, y, wide, size, weight = 700, style = '') {
  let s = size
  do { g.font = `${style} ${weight} ${s}px ${SERIF}`; if (g.measureText(text).width <= wide) break; s -= 1 } while (s > 10)
  g.fillText(text, x, y)
  return s
}

/** Breaks [{ text, bold }] into lines no wider than wide. */
function wrap(g, parts, wide, size, style) {
  const lines = [[]]; let x = 0
  for (const p of parts) for (const word of p.text.split(' ')) {
    if (!word) continue
    const font = `${style} ${p.bold ? 700 : 500} ${size}px ${SERIF}`; g.font = font
    const w = g.measureText(`${word} `).width
    if (x + w > wide + size * 0.25 && lines.at(-1).length) { lines.push([]); x = 0 }
    lines.at(-1).push({ word, bold: p.bold, w, font }); x += w
  }
  return lines.filter((l) => l.length).map((words) => ({ words, size, wide: words.reduce((m, p) => m + p.w, 0) - size * 0.25 }))
}
/** Rules as large as they fit: one paragraph each, small print below single words when there is room. */
function rules(g, c, wide, high) {
  if (!describe(c).length) { const lines = wrap(g, [{ text: c.tale ?? '' }], wide * 0.86, 33, 'italic').map((x) => ({ ...x, soft: true })); return { lines, tall: lines.length * 33 * 1.14 } }
  const list = describe(c), roomy = c.words.length === 0 ? list.length < 2 : printed(c).length > 0
  for (let size = roomy ? 42 : 38; ; size--) {
    const out = []
    for (const l of list) {
      const words = l.text ? [] : c.words
      if (words.length && roomy) for (const w of words) out.push(...wrap(g, [{ text: WORDS[w].name, bold: true }], wide, size, ''), ...wrap(g, [{ text: meaning(w, c) }], wide, Math.round(size * 0.74), 'italic').map((x) => ({ ...x, soft: true })))
      else out.push(...wrap(g, [{ text: l.word ? (l.text ? `${l.word}:` : l.word) : '', bold: true }, { text: l.text }], wide, size, ''))
      out.at(-1).gap = size * 0.3
    }
    if (out.length) out.at(-1).gap = 0
    const tall = out.reduce((m, l) => m + l.size * 1.14 + (l.gap ?? 0), 0)
    if (tall <= high || size <= 22) return { lines: out, tall }
  }
}
function writeLines(g, lines, cx, y, color, accent) {
  for (const l of lines) {
    let x = cx - l.wide / 2
    y += l.size * 0.92; g.textAlign = 'left'
    for (const p of l.words) { g.font = p.font; g.fillStyle = p.bold ? accent : l.soft ? 'rgba(29,20,14,.78)' : color; g.fillText(p.word, x, y); x += p.w }
    y += l.size * 0.22 + (l.gap ?? 0)
  }
}

/** A small flame, the sign of the cost. */
export function flame(g, x, y, s, color) {
  g.fillStyle = color; g.beginPath(); g.moveTo(x, y - s)
  g.bezierCurveTo(x + s * 0.18, y - s * 0.45, x + s * 0.62, y - s * 0.2, x + s * 0.52, y + s * 0.32)
  g.bezierCurveTo(x + s * 0.44, y + s * 0.72, x - s * 0.44, y + s * 0.72, x - s * 0.52, y + s * 0.32)
  g.bezierCurveTo(x - s * 0.58, y - s * 0.02, x - s * 0.16, y - s * 0.3, x, y - s); g.fill()
}
/** Attack is a claw mark, health a drop. They sit behind the numbers. */
export function badge(g, kind, x, y, r, fill, line) {
  g.beginPath()
  if (kind === 'attack') { g.moveTo(x, y - r * 1.12); g.lineTo(x + r * 1.02, y - r * 0.42); g.lineTo(x + r * 0.72, y + r * 0.86); g.lineTo(x, y + r * 1.12); g.lineTo(x - r * 0.72, y + r * 0.86); g.lineTo(x - r * 1.02, y - r * 0.42); g.closePath() }
  else { g.moveTo(x, y + r * 1.14); g.bezierCurveTo(x - r * 0.5, y + r * 0.76, x - r * 1.16, y + r * 0.3, x - r * 1.08, y - r * 0.36); g.bezierCurveTo(x - r, y - r * 1.06, x - r * 0.28, y - r * 1.14, x, y - r * 0.6); g.bezierCurveTo(x + r * 0.28, y - r * 1.14, x + r, y - r * 1.06, x + r * 1.08, y - r * 0.36); g.bezierCurveTo(x + r * 1.16, y + r * 0.3, x + r * 0.5, y + r * 0.76, x, y + r * 1.14) }
  g.fillStyle = fill; g.fill(); g.lineWidth = r * 0.12; g.strokeStyle = line; g.stroke()
}
export function number(g, n, x, y, size, color, edge = 'rgba(10,6,3,.85)') {
  g.font = `700 ${size}px ${SERIF}`; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.lineJoin = 'round'
  g.lineWidth = size * 0.14; g.strokeStyle = edge; g.strokeText(n, x, y + size * 0.34); g.fillStyle = color; g.fillText(n, x, y + size * 0.34)
}

/** The full face. attack is what the card will really have on the table, better than printed is gold. */
export function drawFace(c, engraver, attack = c.attack) {
  const { w, h } = CARD, k = canvas(w, h), g = k.getContext('2d'), T = TEMPERS[c.temper], seed = [...c.id].reduce((a, x) => a * 31 + x.charCodeAt(0), 7) >>> 0
  paper(g, w, h, seed)
  g.strokeStyle = T.ink; g.lineWidth = 9; round(g, 15, 15, w - 30, h - 30, 24); g.stroke()
  g.lineWidth = 2.5; round(g, 26, 26, w - 52, h - 52, 15); g.stroke()
  // Name on a band in the temper's colour.
  g.fillStyle = T.ink; round(g, 30, 34, w - 60, 62, 8); g.fill(); fibres(g, w, 96, 60, seed + 3)
  g.fillStyle = '#f3e6c4'; g.textBaseline = 'middle'; g.textAlign = 'center'; fit(g, c.name, 292, 67, 330, 43)
  engraver.draw(c, g, ART.x, ART.y, ART.w, ART.h)
  g.strokeStyle = INK; g.lineWidth = 4; g.strokeRect(ART.x, ART.y, ART.w, ART.h)
  g.strokeStyle = 'rgba(29,20,14,.5)'; g.lineWidth = 1.5; g.strokeRect(ART.x + 7, ART.y + 7, ART.w - 14, ART.h - 14)
  // Cost in the corner: a dark disc with a flame.
  g.fillStyle = T.dark; g.beginPath(); g.arc(74, 74, 53, 0, 7); g.fill(); g.lineWidth = 6; g.strokeStyle = '#c99b4e'; g.stroke()
  flame(g, 74, 72, 44, 'rgba(255,170,70,.42)'); number(g, c.cost, 74, 78, 70, '#ffe2a6')
  // Rules, set as large as they fit.
  const top = ART.y + ART.h + 10, low = c.spell ? h - 62 : h - 128, text = rules(g, c, w - 84, low - top - 8)
  g.textBaseline = 'alphabetic'
  writeLines(g, text.lines, w / 2, top + (low - top - text.tall) / 2, INK, T.ink === '#5d6b2c' ? '#46521c' : T.ink)
  if (!c.spell) {
    badge(g, 'attack', 78, h - 76, 50, '#2c211b', '#c99b4e'); badge(g, 'health', w - 78, h - 74, 50, '#6e1f1a', '#c99b4e')
    number(g, attack, 78, h - 76, 62, attack > c.attack ? '#ffd76a' : '#f6ead0'); number(g, c.health, w - 78, h - 82, 62, '#f6ead0')
    g.fillStyle = T.ink; g.textAlign = 'center'; g.font = `italic 500 25px ${SERIF}`; g.fillText(T.name, w / 2, h - 58)
  } else { g.fillStyle = T.ink; g.textAlign = 'center'; g.font = `italic 500 25px ${SERIF}`; g.fillText(`${T.name} spell`, w / 2, h - 34 - 4) }
  return k
}

/**
 * The card as it lies on the table under its figure: bare paper where the picture was, big
 * numbers in front. Drawn again when a number changes. v: { attack, health, full, base, words, asleep, mine }.
 */
export function drawTile(k, c, v) {
  const { w, h } = TILE, g = k.getContext('2d'), T = TEMPERS[c.temper], front = h - 112
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; paper(g, w, h, 11 + c.cost)
  g.fillStyle = T.dark; round(g, 9, 9, w - 18, front - 14, 12); g.fill()
  const f = g.createRadialGradient(w / 2, front * 0.55, 8, w / 2, front * 0.55, w * 0.62); f.addColorStop(0, `${T.glow}66`); f.addColorStop(1, `${T.glow}00`); g.fillStyle = f; round(g, 9, 9, w - 18, front - 14, 12); g.fill()
  g.strokeStyle = T.ink; g.lineWidth = 5; round(g, 9, 9, w - 18, front - 14, 12); g.stroke()
  if (v.words.includes('guard')) { g.strokeStyle = '#d9b25c'; g.lineWidth = 9; round(g, 15, 15, w - 30, front - 26, 9); g.stroke() }
  g.fillStyle = INK; g.textAlign = 'center'; g.textBaseline = 'middle'
  badge(g, 'attack', 62, h - 54, 45, '#2c211b', '#c99b4e'); badge(g, 'health', w - 62, h - 52, 45, v.health < v.full ? '#b5281c' : '#6e1f1a', '#c99b4e')
  number(g, v.attack, 62, h - 54, 62, v.attack > c.attack ? '#ffd76a' : '#f6ead0'); number(g, v.health, w - 62, h - 60, 62, v.health > c.health ? '#ffd76a' : v.health < v.full ? '#ffb9a6' : '#f6ead0')
  // Words as single letters would be a riddle, so they get small signs above the numbers.
  const marks = v.words.filter((x) => x !== 'guard'); marks.forEach((m, i) => sign(g, m, w / 2, h - 54 - (marks.length - 1) * 21 + i * 42, 19, T.dark))
  if (v.asleep) { g.fillStyle = '#e9f1ff'; g.font = `italic 700 60px ${SERIF}`; g.fillText('z z z', w / 2, front * 0.2) }
}
/** Small signs for words on the table. */
export function sign(g, word, x, y, r, color) {
  g.fillStyle = g.strokeStyle = color; g.lineWidth = r * 0.3; g.lineCap = 'round'; g.beginPath()
  if (word === 'winged') { for (const k of [-1, 1]) { g.moveTo(x, y + r * 0.5); g.quadraticCurveTo(x + k * r * 0.5, y - r * 1.1, x + k * r * 1.2, y - r * 0.5); g.quadraticCurveTo(x + k * r * 0.8, y + r * 0.1, x, y + r * 0.5) } g.fill() }
  else if (word === 'swift') { for (const d of [-0.5, 0.35]) { g.moveTo(x + r * (d - 0.35), y - r * 0.7); g.lineTo(x + r * (d + 0.4), y); g.lineTo(x + r * (d - 0.35), y + r * 0.7) } g.stroke() }
  else if (word === 'drain') { g.moveTo(x, y - r); g.bezierCurveTo(x + r * 1.1, y + r * 0.2, x + r * 0.7, y + r, x, y + r); g.bezierCurveTo(x - r * 0.7, y + r, x - r * 1.1, y + r * 0.2, x, y - r); g.fill() }
  else if (word === 'venom') { for (const k of [-1, 1]) { g.moveTo(x + k * r * 0.85, y - r * 0.8); g.quadraticCurveTo(x + k * r * 0.7, y + r * 0.5, x + k * r * 0.25, y + r); g.quadraticCurveTo(x + k * r * 0.2, y, x + k * r * 0.2, y - r * 0.7); g.closePath() } g.fill() }
  else { g.arc(x, y, r * 0.5, 0, 7); g.fill() }
}

/** Backs. skin 0 comes with the game, others belong to things sold in the shop, gold to the top rank. */
export const BACKS = [
  { base: '#5a1f1a', deep: '#2c0f0e', line: '#c08a4a' },
  { base: '#1d2f4a', deep: '#0d1626', line: '#b9c4d6' },
  { base: '#2f4028', deep: '#141d11', line: '#c2b06a' },
  { base: '#2a2230', deep: '#120e16', line: '#c987a0' },
]
export function drawBack(skin, gold) {
  const { w, h } = CARD, k = canvas(w, h), g = k.getContext('2d'), B = BACKS[((skin % BACKS.length) + BACKS.length) % BACKS.length], line = gold ? '#f0c04e' : B.line
  g.fillStyle = B.base; g.fillRect(0, 0, w, h)
  const f = g.createRadialGradient(w / 2, h / 2, 40, w / 2, h / 2, h * 0.62); f.addColorStop(0, B.base); f.addColorStop(1, B.deep); g.fillStyle = f; g.fillRect(0, 0, w, h)
  g.strokeStyle = line; g.globalAlpha = 0.34; g.lineWidth = 2
  for (let i = -20; i < 40; i++) for (const s of [1, -1]) { g.beginPath(); g.moveTo(i * 38, 0); g.lineTo(i * 38 + s * h * 0.62, h); g.stroke() }
  g.globalAlpha = 1
  for (const [d, t] of [[17, 7], [31, 2.5], [40, 2.5]]) { g.lineWidth = t; round(g, d, d, w - d * 2, h - d * 2, 26 - d * 0.4); g.stroke() }
  // A lamp in an oval, the sign of the house.
  const cx = w / 2, cy = h / 2
  g.fillStyle = B.deep; g.beginPath(); g.ellipse(cx, cy, 122, 164, 0, 0, 7); g.fill(); g.lineWidth = 6; g.stroke(); g.lineWidth = 2; g.beginPath(); g.ellipse(cx, cy, 110, 152, 0, 0, 7); g.stroke()
  for (let i = 0; i < 28; i++) { const a = (i / 28) * Math.PI * 2; g.beginPath(); g.moveTo(cx + Math.cos(a) * 50, cy - 8 + Math.sin(a) * 60); g.lineTo(cx + Math.cos(a) * (i % 2 ? 84 : 98), cy - 8 + Math.sin(a) * (i % 2 ? 104 : 128)); g.stroke() }
  flame(g, cx, cy, 50, line); flame(g, cx, cy + 10, 25, B.deep)
  fibres(g, w, h, 500, 5, '255,220,170', '0,0,0')
  return k
}
