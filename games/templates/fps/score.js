// Points for good shooting: a head shot is worth more, every man in a row makes the
// next one worth more, and moving toward the goal keeps the row alive. Sitting still ends it.

export function createScore(ctx, operation) {
  const { num, hud, run } = ctx
  const s = {
    kills: 0, heads: 0, row: 0, best: 1, left: 0, near: 1e9, shots: 0, hits: 0,
    get mult() { return Math.min(num('comboMost'), 1 + s.row * 0.5) },
    get aim() { return s.shots ? Math.min(1, s.hits / s.shots) : 0 },
    fall(mob, head) {
      s.kills++; s.row += head ? 2 : 1; s.left = 1; if (head) s.heads++
      s.best = Math.max(s.best, s.mult)
      run.add((num('killPoints') * (mob.data.points ?? 100)) / 100 * s.mult + (head ? num('headPoints') * s.mult : 0))
    },
    /** At the end of a stage: how precise and how fast. Returns the two lines for the player. */
    stage(stage, seconds, guns) {
      const shots = guns.shots - s.shots0, aim = shots > 4 ? Math.min(1, (guns.hits - s.hits0) / shots) : 0, par = stage.par ?? 0
      const a = Math.round(aim * num('precisionPoints')), t = Math.round(Math.max(0, par - seconds) * num('speedPoints'))
      run.add(num('stagePoints') + a + t); s.near = 1e9; s.mark(guns)
      return [shots > 4 ? `Precision ${Math.round(aim * 100)}%, ${a} points` : '', t ? `${Math.round(par - seconds)} s faster than planned, ${t} points` : ''].filter(Boolean)
    },
    mark(guns) { s.shots0 = guns.shots; s.hits0 = guns.hits },
    update(dt, guns) {
      s.shots = guns.shots; s.hits = guns.hits
      const st = operation.stage, d = st ? operation.left() : 0
      // Every metre won gives time back.
      if (st && st.kind !== 'hold') { if (s.near > 1e8) s.near = d; if (d < s.near - 1) { s.left = Math.min(1, s.left + (s.near - d) * num('advance')); s.near = d } }
      if (s.row > 0) { s.left -= dt / num('comboSeconds'); if (s.left <= 0) { s.row = 0; s.left = 0 } }
      hud.combo(s.mult, Math.max(0, s.left))
    },
  }
  s.shots0 = s.hits0 = 0
  return s
}
