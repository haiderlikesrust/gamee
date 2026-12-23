// Three small goals at a time. When all three are done the score multiplier goes
// up by one for the rest of this run, and three new goals come. Nothing of it stays
// for the next run: every run begins with the same three goals and without a
// multiplier, so everybody has the same chance in a contest.

/** What a goal counts (a field of the run's stats), its words, and how far it goes each time it comes back. */
export const GOALS = [
  { id: 'fuses', say: 'Collect fuses', of: [25, 60, 110, 180, 260] },
  { id: 'metres', say: 'Run metres', of: [450, 900, 1500, 2300, 3200] },
  { id: 'slides', say: 'Slide', of: [4, 9, 15, 22, 30] },
  { id: 'jumps', say: 'Jump', of: [6, 14, 24, 36, 50] },
  { id: 'clean', say: 'Flawless metres', of: [300, 600, 1000, 1500, 2100] },
  { id: 'upper', say: 'High road metres', of: [40, 90, 160, 240, 340] },
  { id: 'powers', say: 'Use power-ups', of: [1, 3, 5, 7, 9] },
  { id: 'walls', say: 'Run along walls', of: [1, 2, 4, 6, 8] },
  { id: 'cells', say: 'Collect blue cells', of: [5, 14, 26, 40, 60] },
  { id: 'close', say: 'Last moment dodges', of: [2, 5, 9, 14, 20] },
]
/** The first three of every run. */
const FIRST = ['fuses', 'slides', 'metres']

/** stats: the counters of this run. rng: the one the course is made with. on.goal(goal, last) and on.set() are called when something is reached. last: this goal completes the three. */
export function createMissions(rng, stats, on) {
  const goal = (id) => GOALS.find((g) => g.id === id), level = {}
  const fresh = (id, from) => ({ id, of: goal(id).of[Math.min(goal(id).of.length - 1, level[id] ?? 0)], from, done: false })
  let active = FIRST.map((id) => fresh(id, 0)), sets = 0
  const count = (a) => Math.max(0, Math.floor((stats[a.id] ?? 0) - a.from))
  return {
    /** How often all three were done in this run. */
    get sets() { return sets },
    get done() { return active.filter((a) => a.done).length },
    update() {
      for (const a of active) if (!a.done && count(a) >= a.of) { a.done = true; level[a.id] = (level[a.id] ?? 0) + 1; on.goal(goal(a.id), active.every((b) => b.done)) }
      if (!active.every((a) => a.done)) return
      sets++
      const last = active.map((a) => a.id)
      // Metres count from the start of the run, everything else from now.
      active = rng.shuffle(GOALS.filter((g) => !last.includes(g.id))).slice(0, 3).map((g) => fresh(g.id, g.id === 'metres' ? 0 : stats[g.id] ?? 0))
      on.set()
    },
    /** For hud.objective. */
    list: () => active.map((a) => ({ text: goal(a.id).say, count: a.done ? a.of : Math.min(a.of, count(a)), of: a.of, done: a.done })),
  }
}
