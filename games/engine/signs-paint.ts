import type { Signs } from '../../src/lib/signs'
import { Rng } from './math'

// Paints what stands on the signs of a game: one sheet with every print on it, and one long strip for the
// running text of a lit band. Colours come from the logo. Only looks: nothing here knows about the game.

export type Look = 'soft' | 'blocky' | 'real'
/** Colours of all prints: the field, what is written on it, a second colour, the dark ground, and what is written on that. */
export interface Colors { field: string; ink: string; mark: string; dark: string; bright: string }

/** The sheet, in dots. x, y, width, height. Every part has a rim of its own colour around it, so that nothing of its neighbour shows from far away. */
export const SHEET = 1024
export const HIGH = 2048
export const PARTS = {
  board: [0, 0, 1024, 512], poster: [0, 520, 432, 648], second: [440, 520, 432, 648], flag: [0, 1176, 600, 400], logo: [612, 1176, 400, 400],
  wide: [0, 1584, 1024, 288], ticker: [0, 1880, 508, 160], name: [516, 1880, 508, 160], field: [884, 532, 40, 40], paper: [956, 532, 40, 40],
} as const satisfies Record<string, readonly [number, number, number, number]>
export type Part = keyof typeof PARTS

const HEAVY = '"Segoe UI Black", "Arial Black", "Helvetica Neue", Roboto, system-ui, sans-serif', PLAIN = '"Segoe UI", "Helvetica Neue", Roboto, system-ui, sans-serif'
const heavy = (px: number) => `900 ${px}px ${HEAVY}`, plain = (px: number) => `600 ${px}px ${PLAIN}`
type G = CanvasRenderingContext2D

const light = (r: number, g: number, b: number) => { const f = (v: number) => (v / 255) ** 2.2; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
const rgb = (r: number, g: number, b: number) => `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)})`
const DARK = '#14161c', WHITE = '#f7f5ef'

/** The strongest colour of the logo and the next one that is different. A grey logo gives a dark field. */
export function colorsOf(picture: CanvasImageSource | null, theme: { primary: string; accent: string }): Colors {
  const small = document.createElement('canvas'); small.width = small.height = 32
  const g = small.getContext('2d', { willReadFrequently: true })!
  if (picture) g.drawImage(picture, 0, 0, 32, 32); else { g.fillStyle = theme.primary; g.fillRect(0, 0, 32, 32); g.fillStyle = theme.accent; g.fillRect(0, 0, 32, 9) }
  const { data } = g.getImageData(0, 0, 32, 32)
  const hues = Array.from({ length: 12 }, () => ({ n: 0, r: 0, g: 0, b: 0 }))
  for (let i = 0; i < data.length; i += 4) {
    const [r, gr, b, a] = [data[i]!, data[i + 1]!, data[i + 2]!, data[i + 3]!], hi = Math.max(r, gr, b), lo = Math.min(r, gr, b), much = hi - lo
    if (a < 128 || much < 36) continue
    const h = (hi === r ? ((gr - b) / much + 6) % 6 : hi === gr ? (b - r) / much + 2 : (r - gr) / much + 4) * 2, x = hues[Math.floor(h) % 12]!, n = much / 255
    x.n += n; x.r += r * n; x.g += gr * n; x.b += b * n
  }
  const order = hues.map((h, at) => ({ ...h, at })).filter((h) => h.n > 12).sort((a, b) => b.n - a.n), one = order[0], two = order.find((h) => one && Math.min(Math.abs(h.at - one.at), 12 - Math.abs(h.at - one.at)) > 1)
  if (!one) return { field: '#1d212b', ink: WHITE, mark: '#c9ccd4', dark: DARK, bright: '#c9ccd4' }
  // A print is never as loud as a screen, and white has to be readable on most of them.
  const of = (h: typeof one, k: number) => [h.r / h.n * k, h.g / h.n * k, h.b / h.n * k] as const, [r, gr, b] = of(one, 0.92), l = light(r, gr, b)
  // A colour of the logo, unless it is as dark as the ground.
  const on = [two && of(two, 1), of(one, 0.92)].find((c) => c && light(...c) > 0.13), bright = on ? rgb(...on) : WHITE
  return { field: rgb(r, gr, b), ink: l > 0.36 ? DARK : WHITE, mark: two ? rgb(...of(two, 1)) : l > 0.36 ? DARK : '#ffd766', dark: DARK, bright }
}

/** One line of text, as large as it fits. Long ones get a little narrower before they get smaller. */
function fit(g: G, text: string, x: number, y: number, w: number, h: number, font: (px: number) => string, align: 'left' | 'center' = 'center') {
  if (!text) return
  g.font = font(100); g.textBaseline = 'alphabetic'; g.textAlign = align
  const m = g.measureText(text), up = m.actualBoundingBoxAscent || 72, down = m.actualBoundingBoxDescent || 0, wide = m.width || 1
  const k = Math.min(h / (up + Math.min(down, 24)), w / (wide * 0.84)), narrow = Math.min(1, w / (wide * k))
  g.save(); g.translate(x, y + (h + up * k) / 2 - (down > 12 ? (down * k) / 2 : 0)); g.scale(k * narrow, k); g.fillText(text, 0, 0); g.restore()
}

/** Where words are cut to stand in two rows, or undefined. */
const middle = (text: string) => (text.length > 22 ? [...text.matchAll(/ /g)].map((m) => m.index).sort((a, b) => Math.abs(a - text.length / 2) - Math.abs(b - text.length / 2))[0] : undefined)
/** The small words under the ticker, in two rows when they are many. h is the height of one row. */
function small(g: G, text: string, x: number, y: number, w: number, h: number, align: 'left' | 'center' = 'center') {
  const mid = middle(text)
  if (mid === undefined) return fit(g, text, x, y, w, h, plain, align)
  // Both rows in one size, so the longer one decides.
  const rows = [text.slice(0, mid), text.slice(mid + 1)]; g.font = plain(100); const k = Math.min(1, ...rows.map((t) => w / ((g.measureText(t).width || 1) * h * 0.0118)))
  rows.forEach((t, i) => fit(g, t, x, y + (i - 0.12) * h * 1.3 * k, w * 4, h * k * (/[gjpqy]/.test(t) ? 1 : 0.84), plain, align))
}

/** The logo as a round coin with a rim. Without a picture the ticker stands in it. */
function coin(g: G, s: Signs, logo: CanvasImageSource | null, c: Colors, x: number, y: number, r: number, rim = 0.06) {
  g.save()
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = WHITE; g.fill()
  g.beginPath(); g.arc(x, y, r * (1 - rim), 0, Math.PI * 2); g.clip()
  if (logo) { g.fillStyle = WHITE; g.fillRect(x - r, y - r, r * 2, r * 2); const d = r * (1 - rim); g.drawImage(logo, x - d, y - d, d * 2, d * 2) } else {
    g.fillStyle = c.field; g.fillRect(x - r, y - r, r * 2, r * 2); g.fillStyle = c.ink; const t = s.ticker
    fit(g, t.length > 5 ? t.slice(0, 1) : t, x, y - r * 0.4, r * 1.45, r * 0.8, heavy)
  }
  g.restore()
}

/** Paint, wear and dirt of something that hangs outside. The same every time. seams: sheets a large print is put together from. */
function weather(g: G, x: number, y: number, w: number, h: number, seed: number, paper: boolean, seams = 0) {
  const rng = new Rng(seed), some = (a: number) => a.toFixed(3)
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip()
  // Ink that stood in the sun for a year: paler, and more so at the top.
  g.globalCompositeOperation = 'saturation'; g.fillStyle = 'rgb(128 128 128 / .3)'; g.fillRect(x, y, w, h); g.globalCompositeOperation = 'source-over'
  const pale = g.createLinearGradient(0, y, 0, y + h); pale.addColorStop(0, 'rgb(196 190 176 / .26)'); pale.addColorStop(1, 'rgb(136 129 116 / .16)'); g.fillStyle = pale; g.fillRect(x, y, w, h)
  // Damp spots, large and soft.
  for (let i = 0; i < 9; i++) { const px = x + rng.next() * w, py = y + rng.next() * h, r = h * (0.12 + rng.next() * 0.3), spot = g.createRadialGradient(px, py, 0, px, py, r), c = i % 3 ? '52 45 35' : '228 222 208'; spot.addColorStop(0, `rgb(${c} / ${some(0.05 + rng.next() * 0.09)})`); spot.addColorStop(1, `rgb(${c} / 0)`); g.fillStyle = spot; g.fillRect(px - r, py - r, r * 2, r * 2) }
  // Water that ran down from the edge above.
  for (let i = 0; i < w / 15; i++) { const at = x + rng.next() * w, long = h * (0.08 + rng.next() ** 3 * 0.9), run = g.createLinearGradient(0, y, 0, y + long); run.addColorStop(0, `rgb(34 29 22 / ${some(0.05 + rng.next() * 0.16)})`); run.addColorStop(1, 'rgb(34 29 22 / 0)'); g.fillStyle = run; g.fillRect(at, y, 1.5 + rng.next() * 9, long) }
  // Splashed dirt below.
  const mud = g.createLinearGradient(0, y + h * 0.72, 0, y + h); mud.addColorStop(0, 'rgb(46 39 30 / 0)'); mud.addColorStop(1, 'rgb(46 39 30 / .46)'); g.fillStyle = mud; g.fillRect(x, y + h * 0.72, w, h * 0.28)
  for (let i = 0; i < (w * h) / 420; i++) { const k = rng.next(); g.fillStyle = k > 0.62 ? `rgb(232 226 212 / ${some(k * 0.26)})` : `rgb(34 30 24 / ${some(k * 0.4)})`; const d = 0.5 + rng.next() ** 3 * 3; g.fillRect(x + rng.next() * w, y + rng.next() * h, d, d) }
  for (let i = 1; i < seams; i++) { const at = x + (w * i) / seams; g.fillStyle = 'rgb(20 17 13 / .3)'; g.fillRect(at, y, 1.6, h); g.fillStyle = 'rgb(255 252 244 / .12)'; g.fillRect(at + 1.6, y, 1.4, h) }
  if (paper) {
    // It came folded, and the wall behind it is not even.
    for (const at of [1 / 3, 2 / 3]) { const fy = y + h * at + rng.range(-3, 3); g.fillStyle = 'rgb(255 252 244 / .3)'; g.fillRect(x, fy, w, 1.6); g.fillStyle = 'rgb(28 24 18 / .3)'; g.fillRect(x, fy + 1.6, w, 2) }
    const fx = x + w / 2 + rng.range(-3, 3); g.fillStyle = 'rgb(255 252 244 / .24)'; g.fillRect(fx, y, 1.6, h); g.fillStyle = 'rgb(28 24 18 / .24)'; g.fillRect(fx + 1.6, y, 2, h)
    for (let i = 0; i < 34; i++) { const a = rng.next() * 6.28, px = x + rng.next() * w, py = y + rng.next() * h, l = 18 + rng.next() * 90; g.strokeStyle = i % 2 ? 'rgb(255 251 240 / .2)' : 'rgb(30 26 20 / .2)'; g.lineWidth = 0.8 + rng.next() * 1.8; g.beginPath(); g.moveTo(px, py); g.quadraticCurveTo(px + Math.cos(a) * l * 0.5 + 6, py + Math.sin(a) * l * 0.5 - 5, px + Math.cos(a) * l, py + Math.sin(a) * l); g.stroke() }
  }
  g.restore()
}
/** Paint on a floor or a crate: rubbed through where people walk and things scrape. */
function scratch(g: G, x: number, y: number, w: number, h: number, seed: number) {
  const rng = new Rng(seed), off = (a: number) => `rgb(0 0 0 / ${a.toFixed(2)})`
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip()
  g.globalCompositeOperation = 'source-atop'; g.fillStyle = 'rgb(96 90 80 / .22)'; g.fillRect(x, y, w, h)
  g.globalCompositeOperation = 'destination-out'; g.fillStyle = off(0.12); g.fillRect(x, y, w, h)
  for (let i = 0; i < 7; i++) { const px = x + rng.next() * w, py = y + rng.next() * h, r = h * (0.15 + rng.next() * 0.25), worn = g.createRadialGradient(px, py, 0, px, py, r); worn.addColorStop(0, off(0.45)); worn.addColorStop(1, off(0)); g.fillStyle = worn; g.fillRect(px - r, py - r, r * 2, r * 2) }
  for (let i = 0; i < (w * h) / 60; i++) { const d = 0.5 + rng.next() ** 5 * 5; g.fillStyle = off(0.2 + rng.next() * 0.7); g.fillRect(x + rng.next() * w, y + rng.next() * h, d, d * (0.4 + rng.next() * 0.6)) }
  for (let i = 0; i < 44; i++) { g.strokeStyle = off(0.2 + rng.next() * 0.5); g.lineWidth = 0.5 + rng.next() * 1.4; const px = x + rng.next() * w, py = y + rng.next() * h; g.beginPath(); g.moveTo(px, py); g.lineTo(px + rng.range(-110, 110), py + rng.range(-34, 34)); g.stroke() }
  g.restore()
}

/** Everything that is printed. signs is null while nothing shall stand there, and then the shapes keep plain colours. */
export function paintSheet(canvas: HTMLCanvasElement, s: Signs | null, logo: CanvasImageSource | null, c: Colors, look: Look) {
  const k = canvas.width / SHEET, coarse = look === 'blocky', g0 = canvas.getContext('2d')!
  // Blocks have large dots. Painted fine and made small, letters stay letters.
  const fine = coarse ? Object.assign(document.createElement('canvas'), { width: SHEET, height: HIGH }) : canvas, g = coarse ? fine.getContext('2d')! : g0, f = coarse ? 1 : k
  g.setTransform(f, 0, 0, f, 0, 0); g.clearRect(0, 0, SHEET, HIGH)
  const part = (name: Part, back: string, draw: (w: number, h: number) => void) => {
    const [x, y, w, h] = PARTS[name]
    g.fillStyle = back; g.fillRect(Math.max(0, x - 4), Math.max(0, y - 4), Math.min(w + 8, SHEET - Math.max(0, x - 4)), Math.min(h + 8, HIGH - Math.max(0, y - 4)))
    if (s) { g.save(); g.translate(x, y); g.beginPath(); g.rect(0, 0, w, h); g.clip(); draw(w, h); g.restore() }
  }
  const t = s ? `$${s.ticker}` : '', under = s ? s.line || s.name : ''
  part('field', c.field, () => {}); part('paper', '#e9e5da', () => {})
  part('board', c.field, (w, h) => {
    // A second, darker field behind the coin gives the surface depth without another colour.
    g.fillStyle = 'rgb(0 0 0 / .16)'; g.beginPath(); g.moveTo(0, 0); g.lineTo(w * 0.46, 0); g.lineTo(w * 0.36, h); g.lineTo(0, h); g.fill()
    coin(g, s!, logo, c, h * 0.41, h / 2, h * 0.35)
    g.fillStyle = c.ink; fit(g, t, w * 0.445, h * 0.2, w * 0.515, h * 0.36, heavy, 'left'); small(g, under, w * 0.45, h * 0.63, w * 0.505, h * 0.13, 'left')
  })
  part('wide', c.dark, (w, h) => { coin(g, s!, logo, c, h * 0.55, h / 2, h * 0.38); g.fillStyle = WHITE; fit(g, t, h * 1.12, h * 0.19, w - h * 1.3, h * 0.62, heavy, 'left') })
  part('poster', '#ece8dd', (w, h) => {
    const e = 16, side = w - e * 2
    if (logo) { g.fillStyle = WHITE; g.fillRect(e, e, side, side); g.drawImage(logo, e, e, side, side) } else { g.fillStyle = c.dark; g.fillRect(e, e, side, side); coin(g, s!, null, c, w / 2, e + side / 2, side * 0.36) }
    g.fillStyle = c.field; g.fillRect(e, e + side, side, h - side - e * 2)
    g.fillStyle = c.ink; fit(g, t, w / 2, side + e + 34, side - 48, 94, heavy); middle(under) === undefined ? small(g, under, w / 2, side + e + 146, side - 48, 34) : small(g, under, w / 2, side + e + 140, side - 48, 31)
  })
  part('second', c.dark, (w, h) => {
    g.save(); g.translate(w * 0.43, h - 36); g.rotate(-Math.PI / 2); g.fillStyle = c.bright; fit(g, t, 0, -w * 0.35, h - 72, w * 0.7, heavy, 'left'); g.restore()
    g.fillStyle = c.field; g.fillRect(w * 0.86, 0, w * 0.14, h)
    coin(g, s!, logo, c, w * 0.86, h - 92, 58)
  })
  part('flag', c.field, (w, h) => { g.fillStyle = 'rgb(0 0 0 / .18)'; g.fillRect(0, 0, 46, h); g.fillStyle = c.mark; g.fillRect(0, h - 44, w, 14); coin(g, s!, logo, c, w / 2 + 14, h * 0.47, h * 0.33) })
  // The last three are paint on something else, so there is nothing behind them.
  for (const [name, draw] of [
    ['logo', (w: number) => coin(g, s!, logo, c, w / 2, w / 2, w / 2 - 6, 0.05)],
    ['ticker', (w: number, h: number) => { g.fillStyle = '#ffffff'; fit(g, t, w / 2, 14, w - 24, h - 28, heavy) }],
    ['name', (w: number, h: number) => { g.fillStyle = '#ffffff'; fit(g, s!.name, w / 2, 22, w - 24, h - 44, heavy) }],
  ] as const) { const [x, y, w, h] = PARTS[name]; g.clearRect(x, y, w, h); if (s) { g.save(); g.translate(x, y); draw(w, h); g.restore() } }
  if (look === 'real') {
    for (const [i, name] of (['board', 'wide', 'poster', 'second', 'flag'] as const).entries()) { const [x, y, w, h] = PARTS[name]; weather(g, x, y, w, h, 11 + i, name === 'poster' || name === 'second', name === 'board' ? 6 : name === 'wide' ? 4 : 0) }
    for (const [i, name] of (['logo', 'ticker', 'name'] as const).entries()) { const [x, y, w, h] = PARTS[name]; scratch(g, x, y, w, h, 31 + i) }
  }
  if (coarse) { g0.imageSmoothingEnabled = true; g0.imageSmoothingQuality = 'high'; g0.clearRect(0, 0, canvas.width, canvas.height); g0.drawImage(fine, 0, 0, canvas.width, canvas.height) }
}

/** Rows of lamps in a lit band, and dots of the picture for each. */
const ROWS = 24, DOT = 4
export const STRIP_HIGH = ROWS * DOT
const LONGEST = 4096
/** The running text of a lit band, or, with lit off, the same as a print. The end fits to the beginning. */
export function paintStrip(canvas: HTMLCanvasElement, s: Signs | null, logo: CanvasImageSource | null, c: Colors, look: Look, lit: boolean) {
  const h = STRIP_HIGH, probe = document.createElement('canvas').getContext('2d')!, gap = h * 0.62, words = s ? [`$${s.ticker}`, s.name, s.line].filter((x, i, all) => x && (i === 0 || x.toLowerCase() !== s.ticker.toLowerCase()) && all.indexOf(x) === i) : []
  const px = h * 0.66; probe.font = heavy(px)
  // Phones take no picture that is longer. Words that need more get narrower, so that none is cut off.
  const full = words.map((w) => probe.measureText(w).width || px * w.length * 0.6), rest = h * 0.84 + gap * (words.length + 1), narrow = Math.min(1, (LONGEST - DOT - rest) / full.reduce((a, w) => a + w, 1)), wide = full.map((w) => w * narrow)
  const length = Math.ceil((rest + wide.reduce((a, w) => a + w, 0)) / DOT) * DOT
  canvas.width = Math.max(length, 256); canvas.height = h
  const g = canvas.getContext('2d')!
  g.fillStyle = lit ? '#050608' : c.field; g.fillRect(0, 0, canvas.width, h)
  if (!s) return
  let x = gap / 2
  coin(g, s, logo, c, x + h * 0.42, h / 2, h * 0.42, lit ? 0 : 0.06); x += h * 0.84 + gap
  g.textBaseline = 'middle'; g.textAlign = 'left'; g.font = heavy(px)
  words.forEach((w, i) => { g.fillStyle = lit ? (i === 0 ? '#ffd76a' : '#f2f5ff') : i === 0 ? c.ink : c.ink; if (narrow < 1) g.fillText(w, x, h * 0.53, wide[i]); else g.fillText(w, x, h * 0.53); x += wide[i]! + gap })
  if (lit) { // The dark between the lamps.
    g.fillStyle = 'rgb(2 3 5 / .82)'
    if (look !== 'blocky') { for (let i = 0; i < canvas.width; i += DOT) g.fillRect(i + DOT - 1, 0, 1, h); for (let i = 0; i < h; i += DOT) g.fillRect(0, i + DOT - 1, canvas.width, 1) }
  } else if (look === 'real') weather(g, 0, 0, canvas.width, h, 77, false)
}

/** For a mesh of the game's own: the logo, the ticker or the name on the colour of the coin, always with something to see. */
export function paintPicture(canvas: HTMLCanvasElement, what: 'logo' | 'ticker' | 'name', s: Signs | null, logo: CanvasImageSource | null, c: Colors) {
  const g = canvas.getContext('2d')!, { width: w, height: h } = canvas
  g.fillStyle = what === 'logo' && logo && s ? WHITE : c.field; g.fillRect(0, 0, w, h)
  if (!s) return
  if (what === 'logo' && logo) g.drawImage(logo, 0, 0, w, h); else { g.fillStyle = c.ink; fit(g, what === 'name' ? s.name : `$${s.ticker}`, w / 2, h * 0.2, w * 0.86, h * 0.6, heavy) }
}
