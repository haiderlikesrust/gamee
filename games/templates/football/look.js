import { THREE } from '@ploot/engine'

// The colours of the evening. Boards, goals, fans and shirts all take them from here, so that a new opponent changes the
// whole ground at once.

/** Strong enough to be a light, however pale or dark the shirt is. */
export function lit(color) {
  const c = new THREE.Color(color), h = {}; c.getHSL(h)
  return c.setHSL(h.h, Math.min(1, h.s * 1.2 + (h.s > 0.08 ? 0.1 : 0)), Math.min(0.6, Math.max(0.42, h.l)))
}
const tone = (c) => { const k = new THREE.Color(c); return k.r * 0.3 + k.g * 0.55 + k.b * 0.15 }
const apart = (a, b) => { const x = new THREE.Color(a), y = new THREE.Color(b); return Math.hypot(x.r - y.r, x.g - y.g, x.b - y.b) }

/** What a side wears. The colour of the side is always the shirt, so that friend and rival can be told apart. */
export function kitOf(color, second, pattern = 'plain', badge = null) {
  const pale = tone(color) > 0.45, trim = second ?? (pale ? '#14171d' : '#f4f4f0')
  return { shirt: color, trim, shorts: pattern === 'halves' || pattern === 'hoops' ? color : trim, socks: color, pattern, badge }
}
/** Keepers wear what nobody else on the pitch does. */
export function keeperKit(colors, i, badge = null) {
  const list = ['#d7e021', '#1c1f26', '#ff8a1e', '#7ad0e8', '#8a5bd6'], best = list.map((c) => [Math.min(...colors.map((o) => apart(c, o))) + (i ? 0 : 0.001), c]).sort((a, b) => b[0] - a[0])
  const c = best[i % best.length][1]; return { shirt: c, trim: tone(c) > 0.45 ? '#14171d' : '#d9dde3', shorts: tone(c) > 0.45 ? '#14171d' : c, socks: c, badge }
}

export function createLook(theme) {
  const zero = () => ({ value: new THREE.Vector4(0, 0, 0, 0) })
  const look = {
    uniforms: { uHome: { value: lit(theme.primary) }, uAway: { value: lit(theme.secondary) }, uBlink: zero(), uClock: { value: 0 } },
    /** How far the cords of each goal are pushed out: place and metres. */ nets: [zero(), zero()],
    flash: 0,
    paint(colors) { look.uniforms.uHome.value.copy(lit(colors[0])); look.uniforms.uAway.value.copy(lit(colors[1])) },
    /** The boards take this colour for a moment. */
    blink(side, how = 1) { const c = look.uniforms[side ? 'uAway' : 'uHome'].value; look.uniforms.uBlink.value.set(c.r, c.g, c.b, how); look.flash = how },
    frame(dt) { look.flash = Math.max(0, look.flash - dt * 0.3); look.uniforms.uBlink.value.w = Math.min(1, look.flash * 1.6); for (const n of look.nets) n.value.w *= Math.exp(-dt * 2.4) },
  }
  return look
}
