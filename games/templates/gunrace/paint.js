import { coloursOf, DESIGNS, PLOOT } from '@ploot/engine'

// What the car of the player wears, and how the coin gets onto things of our own: the car and the arch over the line.
// Only ctx.signs knows the coin. It paints a picture, and here that picture is put to use. Looks only.

/** Middle of the tail in the drawing of a car, seen from above with the nose to the left, 2048 dots wide. It is what the player looks at all race long. As wide as the gap between the two arms of the wing. */
const TAIL = { x: 1912, y: 1386, wide: 232, tall: 100 }
const PLATE = '#121317', INK = '#f1ebdc'

/** The coin on something of our own. new(): once after every change of it, also when the logo comes late. */
export function coinOf(ctx) {
  const pictures = { logo: ctx.signs.picture('logo'), name: ctx.signs.picture('name'), ticker: ctx.signs.picture('ticker') }
  return {
    pictures,
    /** A coin with a logo. While nobody has launched one there is none, and the car stays black and yellow. */
    get here() { return ctx.hud.root.classList.contains('coined') },
    /** Goes up with every change. 0: nothing is printed, as when a run is played again. */
    get version() { return pictures.logo.version },
    /** The words alone, cut out close, in one colour. null: nothing stands there, because the creator wants no signs. */
    words: (what, ink = INK) => cut(pictures[what].image, ink),
  }
}

/** Letters out of a picture with one ground and one ink: how far a dot is from the ground says how much ink is on it. */
function cut(image, ink) {
  const w = image?.width, h = image?.height; if (!w || !h) return null
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(image, 0, 0)
  const o = g.getImageData(0, 0, w, h), d = o.data, k = [d[0], d[1], d[2]]; let most = 0
  const off = (i) => Math.abs(d[i] - k[0]) + Math.abs(d[i + 1] - k[1]) + Math.abs(d[i + 2] - k[2]); for (let i = 0; i < d.length; i += 4) most = Math.max(most, off(i))
  if (most < 40) return null
  const [r, gr, b] = [1, 3, 5].map((i) => parseInt(ink.slice(i, i + 2), 16)); let x0 = w, x1 = 0, y0 = h, y1 = 0
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) { const a = Math.min(1, off(i) / most); if (a > 0.3) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) } d[i] = r; d[i + 1] = gr; d[i + 2] = b; d[i + 3] = a * 255 }
  g.putImageData(o, 0, 0); const out = document.createElement('canvas'); out.width = x1 - x0 + 3; out.height = y1 - y0 + 3; out.getContext('2d').drawImage(c, 1 - x0, 1 - y0); return out
}
/** As large as it fits into a box around x, y. Long words get narrower before they get small, so they can still be read and none is cut off. */
export function fitted(g, words, x, y, wide, tall, narrow = 1.7) { const k = Math.min(wide / words.width, tall / words.height), w = words.width * k, h = Math.min(tall, words.height * k * (words.width * tall > words.height * wide ? narrow : 1)); g.imageSmoothingQuality = 'high'; g.drawImage(words, x - w / 2, y - h / 2, w, h); return w }

/** Livery of the player: that of Ploot without a coin, the two colours of the logo with one, and gold for whoever holds enough. */
export function ownLivery(coin, gold = false) {
  if (!coin.here || !coin.version) return gold ? { ...PLOOT, band: DESIGNS.indexOf('race'), gold: true } : PLOOT
  return { ...coloursOf(coin.pictures.logo), band: DESIGNS.indexOf('race'), number: 0, logo: coin.pictures.logo, gold }
}

/** Puts the ticker on the tail of a car while its drawing is still on the canvas. It lies under the lacquer like all paint. */
export function signTail(hero, coin) {
  const paint = hero.paint.bind(hero)
  // The car paints itself again when the graphics card was reset, so the tail is part of painting.
  hero.paint = (o) => {
    paint(o); const skin = hero.job?.skin, c = skin?.image; if (!o.logo || !coin || !c?.getContext || c.width < 64) return
    const words = coin.words('ticker'); if (!words) return
    const g = c.getContext('2d'); g.save(); g.setTransform(c.width / 2048, 0, 0, c.width / 2048, 0, 0); g.translate(TAIL.x, TAIL.y); g.rotate(-Math.PI / 2)
    g.fillStyle = PLATE; g.beginPath(); g.roundRect(-TAIL.wide / 2 - 16, -TAIL.tall / 2 - 12, TAIL.wide + 32, TAIL.tall + 24, 18); g.fill(); fitted(g, words, 0, 0, TAIL.wide, TAIL.tall); g.restore(); skin.needsUpdate = true
  }
}
