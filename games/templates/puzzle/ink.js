import { THREE } from '@coinop/engine'
import { DONE, FOIL, INK, PAPER } from './colors.js'
import { CUTS } from './cuts.js'
import { sparkColor } from './gems.js'
import { TYPE } from './tray.js'

// Drawing on paper: the small pictures and the letters of the order card and of the slips.

export const font = (px, weight = 600) => `${weight} ${Math.round(px)}px ${TYPE}`

/** A canvas that is also a texture. k is how many dots one unit has. */
export class Sheet {
  constructor(w, h, k) {
    this.c = document.createElement('canvas'); this.g = this.c.getContext('2d'); this.w = w; this.h = h; this.k = k
    this.c.width = Math.round(w * k); this.c.height = Math.round(h * k)
    this.texture = new THREE.CanvasTexture(this.c); this.texture.colorSpace = THREE.SRGBColorSpace; this.texture.anisotropy = 8
  }
  /** Clears to paper and draws in units, with 0, 0 at the top left. */
  draw(fn) { const { g } = this; g.setTransform(1, 0, 0, 1, 0, 0); paper(g, this.c.width, this.c.height); g.setTransform(this.k, 0, 0, this.k, 0, 0); fn(g, this.w, this.h); this.texture.needsUpdate = true }
}

let grain
function paper(g, w, h) {
  if (!grain) {
    grain = document.createElement('canvas'); grain.width = grain.height = 256
    const q = grain.getContext('2d'), im = q.createImageData(256, 256)
    for (let i = 0; i < im.data.length; i += 4) { const v = 118 + Math.random() * 20; im.data[i] = v; im.data[i + 1] = v * 0.94; im.data[i + 2] = v * 0.8; im.data[i + 3] = 22 }
    q.putImageData(im, 0, 0)
  }
  g.fillStyle = PAPER; g.fillRect(0, 0, w, h); g.fillStyle = g.createPattern(grain, 'repeat'); g.fillRect(0, 0, w, h)
  const e = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.hypot(w, h) * 0.55); e.addColorStop(0, 'rgba(120,86,40,0)'); e.addColorStop(1, 'rgba(120,86,40,.3)'); g.fillStyle = e; g.fillRect(0, 0, w, h)
}

/** Text no wider than `max`. */
export function write(g, text, x, y, px, { max = 99, color = INK, align = 'center', weight = 600 } = {}) {
  // Sizes below one unit are drawn large and scaled, because fonts need whole pixels.
  g.save(); g.translate(x, y); g.scale(0.01, 0.01); g.textAlign = align; g.textBaseline = 'middle'; g.fillStyle = color
  let size = px * 100; g.font = font(size, weight)
  const w = g.measureText(text).width; if (w > max * 100) { size *= (max * 100) / w; g.font = font(size, weight) }
  g.fillText(text, 0, size * 0.04); g.restore()
  return Math.min(max, w / 100)
}
/** Breaks a sentence into `most` lines or fewer. A long one is written smaller. Returns { lines, px, height }. */
export function fit(g, text, px, max, most = 2, weight = 500) {
  let lines
  for (;; px *= 0.92) {
    g.save(); g.font = font(px * 100, weight); lines = ['']
    for (const word of text.split(' ')) {
      const next = `${lines.at(-1)} ${word}`.trim()
      if (g.measureText(next).width > max * 100 && lines.at(-1)) lines.push(word); else lines[lines.length - 1] = next
    }
    g.restore()
    // A short word left alone on the last line looks like a mistake.
    if (px < 0.24 || (lines.length <= most && !(lines.length > 1 && lines.at(-1).length < 6))) break
  }
  return { lines, px, height: lines.length * px * 1.25 }
}
/** Writes what fit() has laid out, with its middle at y. */
export const say = (g, { lines, px }, x, y, o = {}) => lines.forEach((l, i) => write(g, l, x, y + (i - (lines.length - 1) / 2) * px * 1.25, px, { weight: 500, ...o }))
export const wrap = (g, text, x, y, px, max, o = {}) => say(g, fit(g, text, px, max, o.most, o.weight), x, y, o)

const poly = (g, points, k = 1) => { g.beginPath(); points.forEach(([x, y], i) => (i ? g.lineTo(x * k, y * k) : g.moveTo(x * k, y * k))); g.closePath() }

/** A picture `size` units big around x, y: a gem by its shape number, or 'ice', 'rough', 'keys', 'score'. */
export function picture(g, what, x, y, size, set = 0) {
  g.save(); g.translate(x, y); g.scale(size, size); g.lineJoin = 'round'
  if (typeof what === 'number') {
    const { outline } = CUTS[what], c = sparkColor(set, what), css = (k, a = 1) => { const q = c.clone().multiplyScalar(k); return `rgba(${[q.r, q.g, q.b].map((v) => Math.round(Math.min(1, v) ** 0.4545 * 255)).join()},${a})` }
    const f = g.createLinearGradient(-0.4, -0.5, 0.4, 0.5); f.addColorStop(0, css(1.5)); f.addColorStop(0.5, css(0.7)); f.addColorStop(1, css(0.22))
    poly(g, outline); g.fillStyle = f; g.fill(); g.strokeStyle = css(0.1); g.lineWidth = 0.035; g.stroke()
    g.lineWidth = 0.014; g.strokeStyle = 'rgba(255,255,255,.55)'; for (const [a, b] of outline) { g.beginPath(); g.moveTo(a, b); g.lineTo(a * 0.55, b * 0.55); g.stroke() }
    poly(g, outline, 0.55); g.fillStyle = css(1.6, 0.75); g.fill(); g.stroke()
  } else if (what === 'ice') {
    const f = g.createLinearGradient(-0.4, -0.4, 0.4, 0.4); f.addColorStop(0, '#e6f4fb'); f.addColorStop(1, '#7fb2cf'); g.beginPath(); g.roundRect(-0.42, -0.42, 0.84, 0.84, 0.1); g.fillStyle = f; g.fill(); g.strokeStyle = '#4d7f9c'; g.lineWidth = 0.035; g.stroke()
    g.strokeStyle = 'rgba(255,255,255,.95)'; g.lineWidth = 0.03; for (let i = 0; i < 6; i++) { g.save(); g.rotate((i * Math.PI) / 3); g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -0.31); g.moveTo(0, -0.18); g.lineTo(0.09, -0.27); g.moveTo(0, -0.18); g.lineTo(-0.09, -0.27); g.stroke(); g.restore() }
  } else if (what === 'rough') {
    poly(g, [[-0.4, 0.12], [-0.34, -0.2], [-0.08, -0.36], [0.22, -0.3], [0.42, -0.02], [0.32, 0.28], [0, 0.36], [-0.28, 0.32]]); const f = g.createLinearGradient(-0.3, -0.3, 0.3, 0.3); f.addColorStop(0, '#a29a8f'); f.addColorStop(1, '#4c4741'); g.fillStyle = f; g.fill(); g.strokeStyle = '#2f2b27'; g.lineWidth = 0.035; g.stroke()
    poly(g, [[-0.06, -0.14], [0.12, -0.06], [0.04, 0.16], [-0.14, 0.06]]); g.fillStyle = '#7a62c0'; g.fill(); g.stroke()
  } else if (what === 'keys') {
    g.rotate(0.6); g.strokeStyle = '#5a3d10'; g.fillStyle = '#c8963e'; g.lineWidth = 0.1; g.beginPath(); g.arc(0, -0.26, 0.15, 0, 7); g.stroke(); g.strokeStyle = '#c8963e'; g.lineWidth = 0.06; g.stroke()
    for (const [c, w] of [['#5a3d10', 0.12], ['#c8963e', 0.075]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(0, -0.1); g.lineTo(0, 0.44); g.moveTo(0, 0.24); g.lineTo(0.17, 0.24); g.moveTo(0, 0.39); g.lineTo(0.14, 0.39); g.stroke() }
  } else { g.beginPath(); g.arc(0, 0, 0.36, 0, 7); g.fillStyle = FOIL; g.fill(); g.lineWidth = 0.03; g.strokeStyle = '#5a3d10'; g.stroke(); star(g, 0, 0, 0.24, '#f7e3b0') }
  g.restore()
}

export function star(g, x, y, r, fill, line) {
  g.beginPath(); for (let i = 0; i < 10; i++) { const a = (i * Math.PI) / 5 - Math.PI / 2, k = i % 2 ? r * 0.44 : r; g.lineTo(x + Math.cos(a) * k, y + Math.sin(a) * k) } g.closePath()
  if (fill) { g.fillStyle = fill; g.fill() } if (line) { g.strokeStyle = line; g.lineWidth = r * 0.09; g.lineJoin = 'round'; g.stroke() }
}
export function tick(g, x, y, s) { g.strokeStyle = DONE; g.lineWidth = s * 0.17; g.lineCap = g.lineJoin = 'round'; g.beginPath(); g.moveTo(x - s * 0.36, y + s * 0.02); g.lineTo(x - s * 0.08, y + s * 0.3); g.lineTo(x + s * 0.4, y - s * 0.32); g.stroke(); g.lineCap = 'butt' }
/** Thousands apart, so long numbers can be read at a glance. */
export const count = (n) => Math.round(n).toLocaleString('en-US')
