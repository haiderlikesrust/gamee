import { copy, doMove, glimpse, hero, moves, other, strength } from './rules.js'

// The rival's head, and the test bot's. It tries every move on a copy of what it can
// see and keeps the best one. It never gets the real duel, only glimpse(): your hand and
// both decks are blank there. Each opponent has a style, a few weights in ladder.js:
//   board  how much its own creatures are worth to it
//   fear   how much it wants yours gone
//   face   how much it wants to hurt you directly
//   skin   how much it cares about its own health
//   slip   how often it picks its second best idea, 0 to 1

const EXTRA = { guard: (a, h) => 2 + h * 0.25, winged: (a) => a * 0.35, drain: (a) => a * 0.35, venom: () => 9, swift: () => 0 }

function worth(d, side, u) {
  const a = strength(d, side, u)
  let v = 4 + a + u.health * 0.8
  for (const w of u.words) v += EXTRA[w]?.(a, u.health) ?? 0
  if (u.asleep) v -= a * 0.45
  return v
}

/** How good the table looks to one side. */
export function judge(d, side, style) {
  const me = d.sides[side], foe = d.sides[other(side)]
  if (d.winner === side) return 1e6
  if (d.winner >= 0) return -1e6
  let v = 0, threat = 0, wall = false
  for (const u of me.board) { v += worth(d, side, u) * style.board; if (u.words.includes('guard') && !u.asleep) wall = true }
  for (const u of foe.board) { v -= worth(d, other(side), u) * style.fear; if (!u.asleep) threat += wall && !u.words.includes('winged') ? 0 : strength(d, other(side), u) }
  v += me.hp * 0.35 * style.skin - (foe.hp * 0.35 + Math.sqrt(Math.max(0, foe.hp)) * 2.4) * style.face
  v += me.hand.length * 7 - foe.hand.length * 6
  // Being one turn from defeat matters more than anything on the table.
  if (threat >= me.hp) v -= 60 * style.skin
  else v -= Math.max(0, 35 - (me.hp - threat)) * 0.7 * style.skin
  return v
}

/**
 * One creature alone often gains nothing against a big guard, three together do. Tries every target
 * with everything that can still strike and returns the first blow of the best plan, or null.
 */
function* together(seen, side, style, now) {
  const all = moves(seen, side).filter((m) => m.strike), foe = other(side), unit = (d, s, uid) => d.sides[s].board.find((u) => u.uid === uid)
  // Whoever has more creatures on the table can afford to lose some.
  let best = null, top = now + 1 - Math.max(0, seen.sides[side].board.length - seen.sides[foe].board.length) * 6
  for (const target of new Set(all.map((m) => m.target))) {
    const back = unit(seen, foe, target), who = all.filter((m) => m.target === target).map((m) => unit(seen, side, m.strike))
    if (!back || who.length < 2) continue
    const hurt = strength(seen, foe, back), hard = (a, b) => strength(seen, side, b) - strength(seen, side, a)
    // Those first that live through it, then the strongest first, then the weakest first.
    for (const order of [(a, b) => (b.health > hurt) - (a.health > hurt) || hard(a, b), hard, (a, b) => hard(b, a)]) {
      const trial = copy(seen), line = [...who].sort(order)
      for (const u of line) if (unit(trial, foe, target)) doMove(trial, side, { strike: u.uid, target }, [])
      for (const u of line) if (trial.winner < 0) doMove(trial, side, { strike: u.uid, target: hero(foe) }, [])
      const v = judge(trial, side, style)
      if (v > top) { top = v; best = { strike: line[0].uid, target } }
      yield
    }
  }
  return best
}

/**
 * Finds the next move for a side, a few ideas per step so that no frame waits for it. The value it
 * returns at the end is the move, or null to end the turn. `d` is the real duel; only a glimpse of
 * it is used.
 */
export function* ponder(d, side, style, rng) {
  const seen = glimpse(d, side), now = judge(seen, side, style), ideas = []
  let n = 0
  for (const m of moves(seen, side)) {
    const trial = copy(seen)
    if (!doMove(trial, side, m, [])) continue
    ideas.push({ m, v: judge(trial, side, style) })
    if (++n % 3 === 0) yield
  }
  ideas.sort((a, b) => b.v - a.v)
  const good = ideas.filter((i) => i.v > now + 0.4)
  // A swing at the rival is never worse than doing nothing.
  if (!good.length) return (yield* together(seen, side, style, now)) ?? ideas.find((i) => i.m.strike && i.m.target === hero(other(side)) && i.v > now - 12)?.m ?? null
  const second = good[0].v < 1e5 && good.length > 1 && rng.next() < style.slip
  return good[second ? 1 : 0].m
}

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
    // Shows the move first, without doing it.
    play.focus = null; if (play.pick(next.play ? 'card' : 'unit', next.play ?? next.strike, false)) play.lift.show = next.target ?? 0
    wait = 0.55
  }
}
