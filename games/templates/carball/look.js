import { THREE } from '@ploot/engine'

// The colours of the two ends. Boards, goals, paint on the ground, crowd and sparks all take them from here,
// so that a new opponent changes the whole hall at once.

/** Strong enough to be a light, however pale or dark the paint of the cars is. */
function lit(color) {
  const c = new THREE.Color(color), h = {}; c.getHSL(h)
  return c.setHSL(h.h, Math.min(1, h.s * 1.25 + (h.s > 0.08 ? 0.12 : 0)), Math.min(0.62, Math.max(0.5, h.l)))
}

export function createLook(theme) {
  const zero = () => ({ value: new THREE.Vector4(0, 0, 0, 0) })
  const look = {
    uniforms: { uHome: { value: lit(theme.primary) }, uAway: { value: lit(theme.secondary) }, uBlink: zero(), uClock: { value: 0 }, uFuel: { value: new THREE.Color(theme.accent) }, uBallGlow: zero() },
    /** How far the cords of each goal are pushed out: place and metres. */ nets: [zero(), zero()],
    /** The lines of light at the two goals. */ sides: [0, 1].map(() => new THREE.MeshBasicMaterial({ toneMapped: false })),
    /** White line on top of the boards. */ tube: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.15, 2.05), toneMapped: false }),
    black: new THREE.MeshBasicMaterial({ color: '#07080a' }), goals: [], flash: 0,
    paint(colors) { look.uniforms.uHome.value.copy(lit(colors[0])); look.uniforms.uAway.value.copy(lit(colors[1])); tint() },
    /** Everything lit takes this colour for a moment. */
    blink(side, how = 1) { look.uniforms.uBlink.value.set(...look.uniforms[side ? 'uAway' : 'uHome'].value, how); look.flash = how },
    frame(dt) {
      look.flash = Math.max(0, look.flash - dt * 0.36); look.uniforms.uBlink.value.w = Math.min(1, look.flash * 1.6)
      for (const n of look.nets) n.value.w *= Math.exp(-dt * 3.2)
    },
  }
  function tint() { [look.uniforms.uHome, look.uniforms.uAway].forEach((u, i) => { look.sides[i].color.copy(u.value).multiplyScalar(3.2); const l = look.goals[i]?.lamp; if (l) l.color.copy(u.value) }) }
  tint()
  return look
}
