import { mix, toColor } from '@coinop/engine'
import manifest from './manifest.json'

// The materials of the room, worked out from the theme in manifest.json. Change the theme and the
// bench, the tray, the metal, the paper and the ink follow. The stones have colours of their own in gems.js.

const { theme } = manifest
const css = (c) => `#${c.getHexString()}`
const level = ({ r, g, b }) => 0.2126 * r + 0.7152 * g + 0.0722 * b
/**
 * One lamp in a dark room makes the stones shine, so a loud theme is brought down to that: c with k of `like` in it,
 * and never brighter than `most`. For a bright table raise the numbers of leather, wood and wall, or use the colours of the theme as they are.
 */
const settle = (c, like, k, most = 1) => { const out = mix(c, like, k), l = level(out); return css(l > most ? out.multiplyScalar(most / l) : out) }
const dark = (c) => level(toColor(c)) < 0.18
/** 0 for grey, 1 for a colour without any white in it. */
const loud = (c) => { const { r, g, b } = toColor(c), top = Math.max(r, g, b, 0.0001); return (top - Math.min(r, g, b)) / top }
const primary = settle(theme.primary, theme.primary, 0, 0.052), ground = settle(theme.ground, '#1c1310', 0.5, 0.012), fog = settle(theme.fog, '#07090a', 0.5, 0.004)
const accent = settle(theme.accent, '#d8a652', 0.5), sky = theme.sky
/** Dark paper stays dark, coloured paper becomes paper with a little of that colour. */
const secondary = settle(theme.secondary, '#e9e0ca', dark(theme.secondary) ? 0 : Math.min(0.85, Math.max(0, loud(theme.secondary) - 0.3) * 1.3))
/** a with some of b in it, as text for canvas and models. */
const blend = (a, b, k) => css(mix(a, b, k))

export const LEATHER = primary, PAPER = secondary
/** Pieces are drawn with { color, metal, rough }. */
export const BRASS = { color: blend(accent, '#000000', 0.3), metal: 0.95, rough: 0.27 }
export const BRIGHT = { ...BRASS, color: blend(accent, '#fff0c8', 0.12) }
/** Cast blocks that close a cell, their sunk middle, and screws. */
export const CAST = { color: blend(accent, '#000000', 0.53), metal: 0.85, rough: 0.55 }
export const SUNK = { color: blend(accent, '#000000', 0.78), metal: 0.8, rough: 0.62 }
export const SCREW = { color: blend(accent, '#000000', 0.61), metal: 0.9, rough: 0.35 }
export const GOLD = { color: '#e6ad3f', metal: 0.95, rough: 0.3 }
export const STEEL = { color: '#c3c8cc', metal: 0.95, rough: 0.22 }
export const EBONY = { color: ground, rough: 0.58 }
/** The cabinet is the wood of the tray in a lighter tone, the wall behind it is `fog`. */
export const DRAWER = [blend(ground, accent, 0.055), blend(ground, accent, 0.075)], WALL = blend(fog, accent, 0.012)

/** Colour of the lamp and of the light in a stone that goes off. */
export const LAMPLIGHT = '#ffdcae'
/** Light from a window outside the picture: `sky`, as bright as a colour can be. */
export const WINDOW = (() => { const c = toColor(sky), top = Math.max(c.r, c.g, c.b, 0.0001); c.multiplyScalar(1 / top); return css(c.multiply(c)) })()

// Ink. On dark paper it is light, so the card can be read in every theme.
const night = dark(PAPER)
export const INK = night ? '#f8eedb' : '#2a2219'
export const NOTE = blend(INK, PAPER, night ? 0.25 : 0.07), FAINT = blend(INK, PAPER, night ? 0.45 : 0.14)
export const ALARM = night ? '#ff9c80' : '#a3271c', DONE = night ? '#8fe0b0' : '#2f6b45'
/** Thin lines, and a mark that is not reached yet: its inside and its edge. */
export const RULE = night ? 'rgba(244,228,196,.4)' : 'rgba(110,80,42,.48)', EMPTY = [blend(PAPER, INK, 0.12), night ? '#e2c78f' : '#6b4d1c']
export const FOIL = blend(accent, '#000000', night ? 0.1 : 0.44)

/** Engraved plates and buttons: three tones from top to bottom, when lit and when not, and what is cut into them. */
export const PLATE = { lit: [blend(accent, '#fff0c8', 0.38), accent, blend(accent, '#000000', 0.33)], calm: [accent, blend(accent, '#000000', 0.32), blend(accent, '#000000', 0.62)], letters: dark(accent) ? '#fff4dc' : '#231503', small: dark(accent) ? '#f0dfbd' : '#36230a', shine: dark(accent) ? 'rgba(0,0,0,.55)' : 'rgba(255,240,200,.7)', face: blend(accent, '#fff0c8', 0.14) }
