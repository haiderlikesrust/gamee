import { canvas, CARD, fibres, flame, round } from './faces.js'

// The backs of the cards. 0 comes with the game, 1 to 9 are the looks a creator can sell in the shop,
// so each one has a colour, a pattern and a sign of its own. Gold lines belong to the top rank.

export const BACKS = [
  { base: '#5a1f1a', deep: '#2c0f0e', line: '#c08a4a', weave: 'lattice', sign: 'flame' },
  { base: '#1d2f4a', deep: '#0d1626', line: '#b9c4d6', weave: 'rays', sign: 'moon' },
  { base: '#2f4a28', deep: '#141f11', line: '#d0c070', weave: 'scales', sign: 'leaf' },
  { base: '#17191c', deep: '#08090a', line: '#d8d2c4', weave: 'bars', sign: 'key' },
  { base: '#7a4a14', deep: '#3a2208', line: '#f0dca8', weave: 'rays', sign: 'sun' },
  { base: '#0f4a4c', deep: '#062425', line: '#9fd8cc', weave: 'scales', sign: 'anchor' },
  { base: '#c9b78e', deep: '#a48d5c', line: '#5a3216', weave: 'lattice', sign: 'eye' },
  { base: '#4a1838', deep: '#220a1a', line: '#e2a3b4', weave: 'dots', sign: 'rose' },
  { base: '#5d6570', deep: '#2f353d', line: '#eef0ee', weave: 'bars', sign: 'crown' },
  { base: '#7d1420', deep: '#3a070d', line: '#f3ddd0', weave: 'dots', sign: 'star' },
]
/** What the people across the table play with. */
export const RIVAL = { base: '#2a2230', deep: '#120e16', line: '#c987a0', weave: 'lattice', sign: 'flame' }

const WEAVES = {
  lattice(g, w, h) { for (let i = -20; i < 40; i++) for (const s of [1, -1]) { g.beginPath(); g.moveTo(i * 38, 0); g.lineTo(i * 38 + s * h * 0.62, h); g.stroke() } },
  rays(g, w, h) { for (let i = 0; i < 72; i++) { const a = (i / 72) * Math.PI * 2; g.beginPath(); g.moveTo(w / 2 + Math.cos(a) * 140, h / 2 + Math.sin(a) * 180); g.lineTo(w / 2 + Math.cos(a) * w, h / 2 + Math.sin(a) * w); g.stroke() } },
  scales(g, w, h) { for (let y = 0; y < h + 40; y += 24) for (let x = (y / 24) % 2 ? 0 : 24; x < w + 48; x += 48) { g.beginPath(); g.arc(x, y - 24, 24, 0, Math.PI); g.stroke() } },
  bars(g, w, h) { for (let x = 8; x < w; x += 32) for (const d of [0, 8]) { g.beginPath(); g.moveTo(x + d, 0); g.lineTo(x + d, h); g.stroke() } },
  dots(g, w, h) { for (let y = 16; y < h; y += 30) for (let x = ((y - 16) / 30) % 2 ? 16 : 34; x < w; x += 36) { g.beginPath(); g.arc(x, y, 6, 0, 7); g.stroke() } },
}

/** Signs are drawn around 0, 0 and about a hundred pixels high. */
const petals = (g, n, r, wide, turn = 0) => { for (let i = 0; i < n; i++) { g.save(); g.rotate((i / n) * Math.PI * 2 + turn); g.beginPath(); g.ellipse(0, -r, wide, r * 0.62, 0, 0, 7); g.fill(); g.restore() } }
const SIGNS = {
  flame(g, line, deep) { flame(g, 0, 0, 50, line); flame(g, 0, 10, 25, deep) },
  moon(g, line, deep) { g.beginPath(); g.arc(0, 0, 52, 0, 7); g.fill(); g.fillStyle = deep; g.beginPath(); g.arc(24, -10, 46, 0, 7); g.fill(); g.fillStyle = line; g.beginPath(); g.arc(30, 4, 6, 0, 7); g.fill() },
  leaf(g, line, deep) { g.beginPath(); g.moveTo(0, -66); g.quadraticCurveTo(54, -10, 0, 56); g.quadraticCurveTo(-54, -10, 0, -66); g.fill(); g.strokeStyle = deep; g.lineWidth = 5; g.beginPath(); g.moveTo(0, -44); g.lineTo(0, 74); for (const y of [-14, 10, 32]) for (const k of [-1, 1]) { g.moveTo(0, y); g.lineTo(k * 24, y - 18) } g.stroke(); g.strokeStyle = line; g.beginPath(); g.moveTo(0, 54); g.lineTo(0, 76); g.stroke() },
  key(g) { g.lineWidth = 13; g.beginPath(); g.arc(0, -36, 25, 0, 7); g.moveTo(0, -10); g.lineTo(0, 70); g.moveTo(0, 62); g.lineTo(27, 62); g.moveTo(0, 36); g.lineTo(21, 36); g.stroke() },
  sun(g) { petals(g, 12, 50, 5); g.beginPath(); g.arc(0, 0, 27, 0, 7); g.fill() },
  anchor(g) { g.lineWidth = 11; g.beginPath(); g.arc(0, -52, 13, 0, 7); g.moveTo(0, -38); g.lineTo(0, 62); g.moveTo(-30, -20); g.lineTo(30, -20); g.stroke(); g.beginPath(); g.arc(0, 12, 50, 0.25, Math.PI - 0.25); g.stroke() },
  eye(g, line, deep) { g.beginPath(); g.moveTo(-72, 0); g.quadraticCurveTo(0, -66, 72, 0); g.quadraticCurveTo(0, 66, -72, 0); g.fill(); g.fillStyle = deep; g.beginPath(); g.arc(0, 0, 25, 0, 7); g.fill(); g.fillStyle = line; g.beginPath(); g.arc(0, 0, 11, 0, 7); g.fill() },
  rose(g, line, deep) { petals(g, 6, 34, 25); g.fillStyle = deep; petals(g, 5, 19, 13, 0.4); g.fillStyle = line; g.beginPath(); g.arc(0, 0, 11, 0, 7); g.fill() },
  crown(g) { g.beginPath(); g.moveTo(-58, 40); g.lineTo(-66, -34); g.lineTo(-30, 2); g.lineTo(0, -56); g.lineTo(30, 2); g.lineTo(66, -34); g.lineTo(58, 40); g.closePath(); g.fill(); g.fillRect(-58, 49, 116, 13) },
  star(g) { g.beginPath(); for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 - Math.PI / 2, r = i % 2 ? 25 : 64; g.lineTo(Math.cos(a) * r, Math.sin(a) * r) } g.closePath(); g.fill() },
}

/** back is a line of BACKS or RIVAL. */
export function drawBack(back, gold = false) {
  const { w, h } = CARD, k = canvas(w, h), g = k.getContext('2d'), { base, deep } = back, line = gold ? '#f0c04e' : back.line
  g.fillStyle = base; g.fillRect(0, 0, w, h)
  const f = g.createRadialGradient(w / 2, h / 2, 40, w / 2, h / 2, h * 0.62); f.addColorStop(0, base); f.addColorStop(1, deep); g.fillStyle = f; g.fillRect(0, 0, w, h)
  g.strokeStyle = line; g.globalAlpha = 0.34; g.lineWidth = 2; WEAVES[back.weave](g, w, h); g.globalAlpha = 1
  for (const [d, t] of [[17, 7], [31, 2.5], [40, 2.5]]) { g.lineWidth = t; round(g, d, d, w - d * 2, h - d * 2, 26 - d * 0.4); g.stroke() }
  // The sign stands in an oval with short rays around it.
  const cx = w / 2, cy = h / 2
  g.fillStyle = deep; g.beginPath(); g.ellipse(cx, cy, 122, 164, 0, 0, 7); g.fill(); g.lineWidth = 6; g.stroke(); g.lineWidth = 2; g.beginPath(); g.ellipse(cx, cy, 110, 152, 0, 0, 7); g.stroke()
  for (let i = 0; i < 28; i++) { const a = (i / 28) * Math.PI * 2; g.beginPath(); g.moveTo(cx + Math.cos(a) * 84, cy + Math.sin(a) * 104); g.lineTo(cx + Math.cos(a) * (i % 2 ? 94 : 103), cy + Math.sin(a) * (i % 2 ? 122 : 140)); g.stroke() }
  g.save(); g.translate(cx, cy); g.fillStyle = g.strokeStyle = line; g.lineCap = g.lineJoin = 'round'; SIGNS[back.sign](g, line, deep); g.restore()
  fibres(g, w, h, 500, 5, '255,220,170', '0,0,0')
  return k
}
/** The back for a number from the shop. */
export const backOf = (skin) => BACKS[((Math.round(skin) % BACKS.length) + BACKS.length) % BACKS.length]
