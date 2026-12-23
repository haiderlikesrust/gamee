import { toColor } from '@coinop/engine'
import manifest from './manifest.json'

// The colours of the theme, ready for lamps, cloth, steel and floors. Everything
// that should change with the theme takes its colour from here.

const { theme } = manifest, hsl = { h: 0, s: 0, l: 0 }
/** The same colour, with its lightness kept between two limits. */
const between = (hex, low, high) => { const c = toColor(hex); c.getHSL(hsl); return `#${c.setHSL(hsl.h, hsl.s, Math.min(high, Math.max(low, hsl.l))).getHexString()}` }

/** Street lamps, fuses, lit edges of the upper route and of the walls. */
export const LAMP = between(theme.accent, 0.4, 0.8)
/** The jacket everybody starts with. A dark one is lifted, or the runner would be lost in the night. */
export const JACKET = between(theme.primary, 0.1, 0.6)
/** Painted steel: cranes, shunters, conveyors. */
export const STEEL = between(theme.secondary, 0.02, 0.4)
/** Floors: tar as it is, slabs and concrete with a touch of it. */
export const GROUND = between(theme.ground, 0.02, 0.35)
export const touched = (hex, much = 0.35) => `#${toColor(hex).lerp(toColor(GROUND), much).getHexString()}`
