// Three small goals at a time. A goal counts within one run. When all three are
// done the score multiplier goes up by one for good and three new goals come.
// The whole progress is one plain object, so it is easy to save or to change.

/** What a goal counts (a field of the run's stats), its words, and how far it goes each time it comes back. */
export const GOALS = [
  { id: 'fuses', say: 'Collect fuses', of: [25, 60, 110, 180, 260] },
  { id: 'metres', say: 'Run metres', of: [450, 900, 1500, 2300, 3200] },
  { id: 'slides', say: 'Slide', of: [4, 9, 15, 22, 30] },
  { id: 'jumps', say: 'Jump', of: [6, 14, 24, 36, 50] },
  { id: 'clean', say: 'Metres without a mistake', of: [300, 600, 1000, 1500, 2100] },
  { id: 'upper', say: 'Metres on the high road', of: [40, 90, 160, 240, 340] },
  { id: 'powers', say: 'Use power-ups', of: [1, 3, 5, 7, 9] },
  { id: 'walls', say: 'Run along walls', of: [1, 2, 4, 6, 8] },
  { id: 'cells', say: 'Collect blue cells', of: [5, 14, 26, 40, 60] },
]
const FIRST = ['fuses', 'slides', 'metres']

export const freshProgress = () => ({ sets: 0, best: 0, level: {}, active: FIRST.map((id) => ({ id, of: GOALS.find((g) => g.id === id).of[0], done: false })) })

/** stats: the counters of this run. on.goal and on.set are called when something is reached. */
export function createMissions(progress, rng, stats, on) {
  const goal = (id) => GOALS.find((g) => g.id === id)
  function next() {
    const last = progress.active.map((a) => a.id), pool = rng.shuffle(GOALS.filter((g) => !last.includes(g.id)))
    progress.active = pool.slice(0, 3).map((g) => ({ id: g.id, of: g.of[Math.min(g.of.length - 1, progress.level[g.id] ?? 0)], done: false, from: g.id === 'metres' ? 0 : stats[g.id] ?? 0 }))
  }
  // A new run counts from zero, done goals stay done.
  for (const a of progress.active) a.from = 0
  const count = (a) => Math.max(0, Math.floor((stats[a.id] ?? 0) - (a.from ?? 0)))
  return {
    update() {
      for (const a of progress.active) if (!a.done && count(a) >= a.of) { a.done = true; progress.level[a.id] = (progress.level[a.id] ?? 0) + 1; on.goal(goal(a.id)) }
      if (progress.active.every((a) => a.done)) { progress.sets++; next(); on.set(progress.sets) }
    },
    /** For hud.objective. */
    list: () => progress.active.map((a) => ({ text: goal(a.id).say, count: a.done ? a.of : Math.min(a.of, count(a)), of: a.of, done: a.done })),
  }
}
