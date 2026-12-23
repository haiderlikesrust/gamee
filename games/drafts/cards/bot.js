import { ponder } from './ai.js'

// Plays by itself for tests. It uses the same head as the rivals and the same moves as you: it
// lifts a card, waits a moment and puts it down.

const STYLE = { board: 1, fear: 1, face: 1, skin: 0.9, slip: 0.1 }

export function createBot(ctx, night) {
  let wait = 0.6, next = null, head = null
  return () => {
    const dt = 1 / 60
    wait -= dt
    if (wait > 0) return
    if (night.choice.open) { const i = night.choice.i; if (i < 0 || !next) { night.choice.look(ctx.rng.int(0, 2)); next = 'take'; wait = 0.7 } else { night.choice.take(i); next = null; wait = 1.2 } return }
    if (night.state === 'meet') { night.skip(); wait = 0.8; return }
    const { play, duel } = night
    if (!play.free) return
    if (next) { const m = next; next = null; play.cancel(); if (!play.act(m)) night.play.end(); wait = 0.35; return }
    head ??= ponder(duel, 0, STYLE, ctx.rng)
    const s = head.next()
    if (!s.done) return
    head = null; next = s.value
    if (!next) { play.end(); wait = 0.6; return }
    play.point(next); wait = 0.55
  }
}
