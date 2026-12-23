// Every number that decides how far the explorer gets, and the maths that
// follows from it. The course asks this file how wide a gap may be, so the
// islands stay reachable when a param changes.

/** Falling is a little faster than rising, letting go of jump is faster still. */
export const FALL = 1.3, CUT = 2.1

export function readMoves(ctx) {
  const n = ctx.num
  return {
    run: n('runSpeed'), gravity: n('gravity'), jump: n('jumpPower'), airJump: n('airJumpPower'), airJumps: Math.max(0, Math.round(n('airJumps'))),
    coyote: n('coyoteSeconds'), buffer: n('bufferSeconds'), dashSpeed: n('dashSpeed'), dashSeconds: n('dashSeconds'),
    glideFall: n('glideFall'), glideSeconds: n('glideSeconds'), kickUp: n('wallKickUp'), kickAway: n('wallKickAway'), bounce: n('bouncePower'), updraft: n('updraftSpeed'),
  }
}

/** Highest point of a jump. how: 'hop' one jump, 'double' with an air jump, or a launch speed. */
export function peak(m, how) {
  const first = typeof how === 'number' ? how : m.jump, up = (first * first) / (2 * m.gravity)
  return how === 'double' && m.airJumps > 0 ? up + (m.airJump * m.airJump) / (2 * m.gravity) : up
}

/** Seconds in the air until the feet are dy metres above the start. 0 when that is too high. */
export function airTime(m, how, dy) {
  const h = peak(m, how)
  if (dy >= h) return 0
  const first = typeof how === 'number' ? how : m.jump, rise = first / m.gravity + (how === 'double' && m.airJumps > 0 ? m.airJump / m.gravity : 0)
  return rise + Math.sqrt((2 * (h - dy)) / (m.gravity * FALL))
}

/** Metres covered in that time. Dash, glide and speed items are left out, so they are always a bonus. */
export const reach = (m, how, dy) => airTime(m, how, dy) * m.run * 0.93
