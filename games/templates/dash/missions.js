// Three small goals at a time. When all three are done the score multiplier goes
// up by one, and three new goals come. A run that counts begins without a multiplier,
// and the goals come in the same order for everybody, so everybody has the same chance
// in a contest. Whoever presses "Continue" goes on with what he had.

/**
 * What a goal counts (a field of the run's stats), its words, and how far it goes each time it comes back.
 * They come in this order, three at a time, and then again from the top.
 */
export const GOALS = [
  { id: 'fuses', say: 'Collect fuses', of: [25, 60, 110, 180, 260] },
  { id: 'slides', say: 'Slide', of: [4, 9, 15, 22, 30] },
  { id: 'metres', say: 'Run metres', of: [450, 900, 1500, 2300, 3200] },
  { id: 'jumps', say: 'Jump', of: [6, 14, 24, 36, 50] },
  { id: 'powers', say: 'Use power-ups', of: [1, 3, 5, 7, 9] },
  { id: 'cells', say: 'Collect blue cells', of: [5, 14, 26, 40, 60] },
  { id: 'clean', say: 'Flawless metres', of: [300, 600, 1000, 1500, 2100] },
  { id: 'upper', say: 'High road metres', of: [40, 90, 160, 240, 340] },
  { id: 'walls', say: 'Run along walls', of: [1, 2, 4, 6, 8] },
  { id: 'close', say: 'Last moment dodges', of: [2, 5, 9, 14, 20] },
]
/** has: what the player goes on from, { sets, goals: id to how often it was done }. It is changed here and saved by the engine. stats: the counters of this run. on.goal(goal, last) and on.set() are called when something is reached. last: this goal completes the three. */
export function createMissions(stats, on, has = { sets: 0, goals: {} }) {
  const goal = (id) => GOALS.find((g) => g.id === id), level = (id) => Math.max(0, Math.floor(has.goals[id]) || 0)
  const fresh = (id, from) => ({ id, of: goal(id).of[Math.min(goal(id).of.length - 1, level(id))], from, done: false })
  let at = 0
  const deal = () => [0, 1, 2].map(() => GOALS[at++ % GOALS.length].id)
  let active = deal().map((id) => fresh(id, 0))
  const count = (a) => Math.max(0, Math.floor((stats[a.id] ?? 0) - a.from))
  return {
    /** How often all three were done, in this run and in those it goes on from. */
    get sets() { return Math.floor(has.sets) },
    get done() { return active.filter((a) => a.done).length },
    update() {
      for (const a of active) if (!a.done && count(a) >= a.of) { a.done = true; has.goals[a.id] = level(a.id) + 1; on.goal(goal(a.id), active.every((b) => b.done)) }
      if (!active.every((a) => a.done)) return
      has.sets++
      // Metres count from the start of the run, everything else from now.
      active = deal().map((id) => fresh(id, id === 'metres' ? 0 : stats[id] ?? 0))
      on.set()
    },
    /** For hud.objective. */
    list: () => active.map((a) => ({ text: goal(a.id).say, count: a.done ? a.of : Math.min(a.of, count(a)), of: a.of, done: a.done })),
  }
}
