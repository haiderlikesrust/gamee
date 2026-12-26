import { bestCell } from './spots.js'
import { TOWERS, towerOf } from './towers.js'

// Plays the way a decent player would: through the bar and the grass, not behind the scenes.

const PLAN = ['bolt', 'bolt', 'stone', 'bolt+b', 'spring', 'stone+a', 'ember', 'storm', 'bolt+a', 'storm+a', 'ember+a', 'drum', 'spring+a', 'stone+b', 'storm+b', 'drum+a']
let wait = 0, at = 0, press = null
export function resetBot() { wait = 0.6; at = 0; press = null }

export function bot(ctx, g, dt = 1 / 60) {
  if (g.over || g.crew?.waits || (wait -= dt) > 0) return
  wait = 0.3
  const { hud, pointer } = ctx, foes = g.army.all
  // Finishes what it has begun: the second press pays.
  if (press) { const id = press; press = null; g.panel.pay(id); return }
  if (g.panel.aiming) { const w = foes.filter((f) => !f.data.foe.air).sort((a, b) => crowd(foes, b) - crowd(foes, a))[0]; if (w) pointer.tapAt({ x: w.position.x + w.velocity.x * 0.7, y: w.position.y, z: w.position.z + w.velocity.z * 0.7 }); else g.panel.letGo(); return }
  if (g.powers.rockCool === 0 && (foes.some((f) => crowd(foes, f) >= 5 && !f.data.foe.air) || g.army.bosses.some((b) => b.progress > 0.35))) { g.panel.rock(); return }
  if (g.powers.hornCool === 0 && (foes.length > 14 || g.army.bosses.some((b) => b.progress > 0.3))) { g.panel.horn(); return }
  if (spend(g, hud, pointer)) return
  if (g.waves.callable && !g.waves.fighting && g.gate > g.gateMax * 0.6 && g.waves.wait > 2 && g.waves.wait < ctx.params.wavePause - 2) ctx.bot.press('early')
}
const crowd = (foes, w) => foes.filter((f) => !f.data.foe.air && Math.hypot(f.position.x - w.position.x, f.position.z - w.position.z) < 2.6).length

/** Follows the plan, then builds and improves whatever it can pay. */
function spend(g, hud, pointer) {
  if (g.panel.post) { const t = g.panel.post, b = g.wish; g.wish = null; if (b && !g.panel.foreign(t) && (g.posts.stepPrice(t, b) ?? Infinity) <= g.supplies) { hud.select(b); press = b } else g.panel.letGo(); return true }
  const want = PLAN[at]
  if (want) {
    const [id, branch] = want.split('+')
    if (!branch) { if (g.posts.price(towerOf(id)) > g.supplies) return false; at++; return place(g, hud, pointer, id) }
    const mine = (x) => !g.crew || x.owner === g.posts.mine
    const t = g.posts.list.find((x) => mine(x) && x.type.id === id && !x.branch) ?? g.posts.list.find((x) => mine(x) && x.type.id === id && x.branch === branch && x.step < 3)
    if (!t) { at++; return false }
    if (g.posts.stepPrice(t, branch) > g.supplies) return false
    at++; return open(g, pointer, t, branch)
  }
  // With others there are towers that belong to somebody else.
  const own = g.crew ? g.posts.list.filter((t) => t.owner === g.posts.mine) : g.posts.list
  const steps = own.filter((t) => t.branch && t.step < 3 && g.posts.stepPrice(t, t.branch) <= g.supplies).sort((a, b) => a.step - b.step)
  if (steps[0]) return open(g, pointer, steps[0], steps[0].branch)
  const raw = own.find((t) => !t.branch && g.posts.stepPrice(t, 'b') <= g.supplies)
  if (raw) return open(g, pointer, raw, g.posts.list.length % 2 ? 'a' : 'b')
  if (g.posts.list.length < 34 && g.supplies > 260) return place(g, hud, pointer, TOWERS[g.posts.list.length % 5].id)
  return false
}
function open(g, pointer, t, branch) { g.wish = branch; pointer.tapAt(t.cell); return true }
let chosen = null
function place(g, hud, pointer, id) { const c = g.crew ? bestCell(g, id, [-3, 4, -9, 9][g.posts.mine.n % 4]) : bestCell(g, id); if (!c) return false; chosen = c; hud.select(id); g.ctx.time.after(0.12, () => pointer.tapAt(chosen)); return true }
