import { THREE } from '@ploot/engine'
import { at } from './tray.js'

// Plays by itself for tests. It thinks with the same numbers as the hint, then uses the pointer
// like a person: it drags most swaps and taps the others.

export function createBot(ctx, game) {
  let wait = 0.8, turn = 0
  return () => {
    wait -= 1 / 60
    if (wait > 0) return
    const { slip, round } = game, { pointer } = ctx
    if (slip.open) { const s = slip.spots[0]; if (s && slip.t > 1.3) { pointer.tapAt(new THREE.Vector3(s.x + s.w / 2 - slip.sheet.w / 2, slip.root.position.y, s.y + s.h / 2 - slip.sheet.h / 2)); wait = 0.8 } return }
    if (!round?.ready || round.quiet < 0.25) return
    const move = round.hint()
    if (!move) return
    const [a, b] = move.map((i) => at(i, 0.34)), flip = turn++ % 2
    if (turn % 5 === 0) { pointer.tapAt(a); ctx.time.after(0.3, () => pointer.tapAt(b)); wait = 0.7 } else { pointer.dragAt(flip ? b : a, flip ? a : b, 0.16); wait = 0.4 }
  }
}
