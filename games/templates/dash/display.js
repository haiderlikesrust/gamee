import { clamp } from '@ploot/engine'

// What stands on the screen during a run: goals, bars and the hints of the first
// roofs. The engine draws the pieces. This file says what is in them, and where a
// few of them stand, so that nothing covers the runner or the way ahead of him.

/** Shares of the height, from the top. Upright phones have room for words below the runner, wide screens above the horizon. */
const PLACES = {
  wide: { banner: 0.11, prompt: 0.27, messages: 0.86 },
  tall: { banner: 0.31, prompt: 0.74, messages: 0.84 },
  flat: { banner: 0.24, prompt: 0.16, messages: 0.8 },
}

/** The hints for a new player. key: keyboard, pad: gamepad, touch: phone. move: said while the runner is still in another lane. done: the move was made, so the hint is no longer needed. */
const TIPS = {
  side: { key: 'A D', pad: 'Stick', touch: 'Swipe sideways', text: 'Too tall: change lane', done: (s) => s.shifts > 0 },
  jump: { key: 'Space', pad: 'A', touch: 'Swipe up', text: 'Red bar: jump over it', done: (s) => s.jumps > 1 },
  slide: { key: 'S', pad: 'B', touch: 'Swipe down', text: 'White frame: slide under it', done: (s) => s.slides > 0 },
  gap: { key: 'Space', pad: 'A', touch: 'Swipe up', text: 'Jump to the next roof', done: (s) => s.jumps > 1 && s.metres > 100 },
  wall: { key: 'Space', pad: 'A', touch: 'Swipe up', text: 'Jump at the lit wall', move: 'Get to the lit wall', done: (s) => s.walls > 0 },
  up: { key: '', pad: '', touch: '', text: 'The high road pays more', move: 'Take the ramp up', done: (s) => s.upper > 12 },
}
const TURN = { '-1': { key: 'A', pad: 'Left', touch: 'Swipe left' }, 1: { key: 'D', pad: 'Right', touch: 'Swipe right' } }

/** keep: what is saved for the player. */
export function createDisplay(ctx, keep) {
  const { hud, input, audio, renderer } = ctx
  /** Hints this player no longer needs. They are words only and change nothing about a run. */
  const known = new Set(keep.hints)
  let listT = 0, waitT = 0

  /** The hint for this place, or null. */
  function hint(course, runner) {
    const z = runner.position.z, t = course.tips.find((q) => z > q.z && z < q.until && !known.has(q.id))
    if (!t || !ctx.params.teach || runner.jetting || runner.wall || runner.climb || runner.position.y < -0.3) return null
    const say = TIPS[t.id], turn = t.lane !== undefined && TURN[Math.sign(t.lane - runner.lane)]
    return { key: (turn || say)[{ keys: 'key', pad: 'pad', touch: 'touch' }[input.device]], text: turn ? say.move : say.text }
  }

  return {
    /** Shows the list of goals for a while, on phones after a wait, so it does not stand behind a banner. On wide screens it always stays. */
    goals(seconds, wait = 0) { listT = Math.max(listT, seconds + wait); waitT = wait },
    begin() { listT = 6; waitT = 0 },
    /** After a run: a move that was made needs no hint next time. */
    learn(stats) { for (const id in TIPS) if (TIPS[id].done(stats)) known.add(id); keep.hints = Object.keys(TIPS).filter((id) => known.has(id)) },
    /** Call every update. multiplier: what points are multiplied with now. next: what the goals bring, or 0 when there is nothing more to win. */
    update(dt, { course, runner, powers, missions, chaser, metres, multiplier, next, match }) {
      const small = renderer.width < 700 || input.touch, { width, height } = renderer
      hud.layout(PLACES[height < 520 ? 'flat' : width < height ? 'tall' : 'wide'])
      hud.combo(multiplier, powers.double ? powers.share('double') : 1)
      // In a race match.js says how far it still is, and the goals belong to a game for points.
      const race = match?.kind === 'race', goals = !match || match.kind === 'points'
      // On a phone the place stands here in a match for points: in the middle it would stand on the time that is left.
      if (!race && !(match?.kind === 'points' && input.touch)) hud.stat('metres', 'Distance', `${metres} m`)
      hud.meter('lead', 'Lead', match?.home ? null : runner.lead / runner.leadFull, { icon: 'boot', color: '#e9f1f8', low: 0.45 })
      powers.show(hud)
      listT -= dt; waitT -= dt; hud.objective(goals && (!small || (listT > 0 && waitT <= 0)) ? missions.list() : null, next ? `Goals for x${next}` : 'Goals')
      const tip = hint(course, runner)
      hud.prompt(tip ? tip.key : null, tip ? tip.text : '')
      audio.intensity(clamp(0.3 + (runner.speed - 11) / 22 + chaser.near * 0.35))
    },
  }
}
