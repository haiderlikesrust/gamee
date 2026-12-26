// What happens behind the title: a few finished posts and an army that never gets far.

const SHOW = [['bolt', 'b', 2, -9, -1.5], ['stone', 'b', 1, -3.6, 0], ['ember', 'a', 1, 3.6, 0], ['storm', 'b', 2, 8.4, 2.4], ['spring', 'a', 1, -8.6, 2.6], ['bolt', 'a', 2, 1.2, 0], ['storm', 'a', 1, 1.2, -7.2], ['drum', 'a', 1, 8.4, -0.2]]
const MARCH = ['husk', 'husk', 'shield', 'husk', 'dasher', 'lantern', 'husk', 'heap', 'kite', 'husk']

export class Title {
  constructor(g) { this.g = g; this.wait = 0; this.i = 0; this.clock = 0 }
  open() {
    const { g } = this; g.army.show = true; g.posts.mute = true; g.army.wave = 7
    for (const [id, branch, steps, x, z] of SHOW) { const c = g.board.cellAt({ x, z }); if (!c || c.blocked) continue; const t = g.posts.build(id, c); for (let i = 0; i < steps; i++) g.posts.improve(t, branch) }
    for (let i = 0; i < 9; i++) g.army.send(MARCH[i], i % 2 ? 'upper' : 'lower', { start: 6 + i * 3.1, side: (i % 3) - 1 })
    this.up = true
  }
  /** The last second and a half of a run: the army and the posts go on, nothing counts any more. The engine moves the roads. */
  after(dt) { const { g } = this; g.army.step(dt); g.posts.step(dt, g.army, g.ctx.time.now); g.shots.step(dt); for (const c of g.posts.camps) (c.powers ?? g.powers).step(dt) }
  close() { if (!this.up) return; const { g } = this; this.up = false; g.army.show = false; g.posts.mute = false; for (const w of g.army.all) w.remove(); g.army.bosses = []; g.shots.reset(); g.posts.reset() }
  step(dt) {
    const { g } = this; if (!this.up) this.open()
    this.clock += dt
    if ((this.wait -= dt) <= 0) { this.wait = 2.1; const k = MARCH[this.i++ % MARCH.length]; g.army.send(k, this.i % 2 ? 'upper' : 'lower', { side: (this.i % 3) - 1 }) }
    for (const r of Object.values(g.roads)) r.step(dt)
    g.army.step(dt); g.posts.step(dt, g.army, this.clock); g.shots.step(dt)
  }
}
