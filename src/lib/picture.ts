// Where the picture starts. Finding out by playing takes ten seconds or more, and on a weak laptop those are the first
// ten seconds of the game. So it starts from what this computer did last time, or else from the name of its graphics
// card. From there pace.ts goes on. No three.js and no browser in here, so a test can ask about any card.

/** quality: 2 high, 1 medium, 0 low. scale: share of full resolution. most: a higher quality was too much here. chosen: the player picked the quality. */
export interface Picture { quality: number; scale: number; most?: number; chosen?: boolean }
/** What the page keeps for us: one picture for the realistic look, one for the light ones. */
export interface Pictures { real?: Picture; light?: Picture }

const LOW: Picture = { quality: 0, scale: 0.85 }, WEAK: Picture = { quality: 0, scale: 0.7 }, MIDDLE: Picture = { quality: 1, scale: 1 }, HIGH: Picture = { quality: 2, scale: 1 }

/** By the name a browser gives for the card. An unknown one gets the full picture, as nothing speaks against it. */
export function byName(name: string): Picture {
  const n = name.replace(/\((?:tm|r|c)\)/gi, '').replace(/\s+/g, ' ')
  let m: RegExpExecArray | null
  if (/Intel/i.test(n) && !/NVIDIA|GeForce|Radeon/i.test(n)) return /Arc [AB]\d{3}/i.test(n) ? (/Arc A3\d\d/i.test(n) ? MIDDLE : HIGH) : /\bArc\b/i.test(n) ? MIDDLE : /Iris (Xe|Plus)/i.test(n) ? LOW : WEAK
  if (/Apple/i.test(n)) return /M\d+ (Pro|Max|Ultra)/i.test(n) ? HIGH : MIDDLE
  if (/Adreno|Mali|PowerVR|Xclipse/i.test(n)) return MIDDLE
  if (/GeForce|NVIDIA|Quadro/i.test(n)) {
    if ((m = /RTX (?:A)?(\d{4})/i.exec(n))) return /^(2050|3050|500|1000)$/.test(m[1]!) ? MIDDLE : HIGH
    if ((m = /GTX (\d{3,4})(M?)/i.exec(n))) { const g = Number(m[1]); return g >= 1600 || g >= 1060 && g < 1100 ? (g >= 1070 && g < 1100 ? HIGH : MIDDLE) : g === 1050 ? LOW : g >= 970 && g < 1000 && !m[2] ? MIDDLE : LOW }
    if (/\b(MX ?\d{3}|GT ?\d{3,4}M?|\d{3}M(X)?|Quadro [KMP]?\d{3,4})\b/i.test(n)) return LOW
    return HIGH
  }
  if (/Radeon|AMD|ATI/i.test(n)) {
    if ((m = /RX (\d{3,4})/i.exec(n))) { const g = Number(m[1]); return g >= 5500 ? (/^(5500|6400|6500)$/.test(m[1]!) ? MIDDLE : HIGH) : g >= 470 && g < 600 && g !== 550 && g !== 560 ? MIDDLE : LOW }
    if (/(6[68]0M|7[4678]0M|8[4-9]0M|890M|80[456]0S)/i.test(n)) return MIDDLE
    if (/Vega (56|64)|Radeon VII|Radeon Pro W/i.test(n)) return HIGH
    // "AMD Radeon Graphics" without a number is the small part inside a processor.
    return LOW
  }
  return HIGH
}

/** The first picture. kept: what this computer had last time. */
export function firstPicture(o: { card: string; cores: number; touch: boolean; real: boolean }, kept?: Picture | null): Picture {
  if (kept) return { ...kept }
  let p = { ...byName(o.card) }
  // The light looks need about a third of the work.
  if (!o.real) p = p.quality === 2 ? p : p.scale < 0.8 ? { quality: 1, scale: 0.85 } : { quality: Math.min(2, p.quality + 1), scale: 1 }
  // Few cores mean an old or a very small processor, whatever the card is.
  if (o.cores > 0 && o.cores <= 4 && p.quality > 0 && o.real) p = { quality: p.quality - 1, scale: 1 }
  if (o.touch) p = { quality: Math.min(1, p.quality), scale: p.scale }
  return p
}

export function readPictures(v: unknown): Pictures {
  const p = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>, real = readPicture(p.real), light = readPicture(p.light)
  return { ...(real && { real }), ...(light && { light }) }
}

/** Reads what the page sent. Anything odd counts as nothing. */
export function readPicture(v: unknown): Picture | null {
  if (typeof v !== 'object' || v === null) return null
  const p = v as Record<string, unknown>, step = (x: unknown) => x === 0 || x === 1 || x === 2
  if (!step(p.quality) || typeof p.scale !== 'number' || !(p.scale >= 0.4 && p.scale <= 1)) return null
  return { quality: p.quality as number, scale: p.scale, ...(step(p.most) && { most: p.most as number }), ...(p.chosen === true && { chosen: true }) }
}
