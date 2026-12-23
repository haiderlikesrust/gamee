import { THREE, clamp } from '@coinop/engine'

// The colours of the valley are chosen for its photographs, so the theme is not painted over them.
// It moves them: as far as a theme colour is from the one this game came with, so far goes the valley.

const SHIPPED = { sky: '#6f8aa6', ground: '#5d6540', fog: '#c9b697' }
const NOW = new THREE.Color(), WAS = new THREE.Color()

/** How a theme colour changed, as a colour to multiply with. White for the shipped theme. */
export function shift(theme, key) {
  NOW.set(theme[key]); WAS.set(SHIPPED[key])
  const k = (a, b) => clamp((a + 0.03) / (b + 0.03), 0.2, 3.2) ** 0.85
  return new THREE.Color(k(NOW.r, WAS.r), k(NOW.g, WAS.g), k(NOW.b, WAS.b))
}
/** base, moved the way theme[key] was moved. */
export function toned(theme, key, base) {
  const c = new THREE.Color(base).multiply(shift(theme, key)), top = Math.max(c.r, c.g, c.b)
  return top > 0.8 ? c.multiplyScalar(0.8 / top) : c
}
/** Colour of a picture on the bar. By day the panels are white, so pale colours get darker there. */
export function ink(theme, color) {
  if (theme.time === 'dusk' || theme.time === 'night') return color
  const c = new THREE.Color(color), light = c.r * 0.3 + c.g * 0.6 + c.b * 0.1
  return `#${(light > 0.17 ? c.multiplyScalar(0.17 / light) : c).getHexString()}`
}
