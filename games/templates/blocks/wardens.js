import { defineBeast, defineMind } from '@ploot/engine'
import { HALLS } from './vaults.js'

// The three wardens share a rig. Each carries the shape of its warning tile.
for (const [i, h] of HALLS.entries()) {
  const shell = ['#54733c', '#c16438', '#588cca'][i], dark = ['#523b33', '#652e37', '#393665'][i]
  const shine = (p) => p.rect(0, 0, p.w, p.h, h.color, 1)
  defineBeast(h.kind, {
    px: 1 / 16, radius: 0.72, height: 2.6, stride: 0.86,
    bones: { root: [null, 0, 0, 0], body: ['root', 0, 13, 0], head: ['body', 0, 28, 2],
      left: ['root', 5, 13, 0], right: ['root', -5, 13, 0], armL: ['body', 13, 26, 0], armR: ['body', -13, 26, 0] },
    legs: [['left', 0], ['right', 0.5]],
    skin(rng, add) {
      add('body', [0, 21, 0], [19, 16, 13], shell)
      add('head', [0, 33, 2], [16, 11, 14], dark)
      add('head', [0, 33, 9], [i === 1 ? 7 : 12, i === 1 ? 7 : 3, 1], shine)
      add('head', [0, 33, 10], [2, 5, 1], dark)
      for (const s of [-1, 1]) {
        const arm = s === 1 ? 'armL' : 'armR'
        add(s === 1 ? 'left' : 'right', [5 * s, 7, 0], [8, 14, 9], dark)
        add(arm, [14 * s, 20, 0], [8, 15, 10], shell)
        add(arm, [14 * s, 13, 0], [9, 4, 11], shine)
        if (!i) {
          add('head', [9 * s, 39, 0], [4, 12, 5], dark)
          add('head', [13 * s, 43, 0], [7, 6, 8], shell)
          add('head', [15 * s, 47, 0], [2, 4, 3], shine)
        } else if (i === 1) {
          add('body', [s * 8, 23, 0], [4, 15, 16], dark)
          for (let k = 0; k < 3; k++) add('body', [s * 4, 17 + k * 4, 7], [6, 2, 1], shine)
        } else {
          for (let k = 0; k < 3; k++) add('body', [s * (11 + k * 3), 29 + k * 2, -1], [3, 10 + 4 * k, 4], k === 1 ? shine : '#b5dbff')
        }
      }
    },
    pose(b) {
      b.rot('head', b.lookX, b.lookY)
      b.rot('body', b.strike * 0.46)
      for (const side of ['armL', 'armR']) b.rot(side, -0.3 + b.strike * 1.7, 0, (side === 'armL' ? 1 : -1) * (0.14 - b.strike * 0.5))
    },
  })
  defineMind(h.kind, {
    like: 'lurker', group: 'cave', speed: [2.6, 1.6, 2][i], health: [135, 175, 215][i], weight: 0.88,
    damage: [19, 14, 22][i], color: h.color, loot: [['opal', 1, 1], ['gold', 2, 2]],
    think(herd, m, b) {
      const p = m.target, { fx } = herd.ctx
      if (!p || !herd.level(m, 4) || b.striking || m.distance() > 16) return
      m.face(p.position); b.look(p.eye)
      if (m.distance() > [3.7, 10, 9][i] || !herd.reaches(m)) { herd.chase(m, 1); return }
      if (!m.every('strike', [2.9, 3.6, 3.1][i])) return
      const at = (i ? p : m).position.clone()
      herd.say(m, 0.7)
      fx.warn(at, [4, 1.6, 2.5][i], 0.9)
      b.attack(1.7, () => {
        if (m.dead) return
        // A sweep around the trunk, a fan of embers, or ice under the old target.
        if (i === 1) {
          for (const dx of [-2, 0, 2]) herd.lob(m, at.clone().setX(at.x + dx), { speed: 12, size: 0.22, color: h.color, splash: 1.2 })
          return
        }
        const r = i ? 2.5 : 4
        fx.ring(at, { radius: r, color: h.color, life: 0.36 })
        fx.burst({ at, color: h.color, count: 18, radius: r * 0.72, speed: 4, life: 0.4 })
        for (const q of herd.near(m, 16)) if (at.distanceTo(q.position) < r && herd.open(at, m, q)) herd.harm(m, 1, at, i ? 3 : 9, q)
      })
    },
  })
}

export function wardens(ctx, land, herd) {
  const { hud, room, fx } = ctx, { halls, world } = land
  let poll = 0, trap = 0, shown = false, cleared = 0
  const pending = [0, 0, 0]
  return {
    get cleared() { return cleared },
    set cleared(n) { cleared = n & 7 },
    /** Null when it is no guard, else whether this was the first time. */
    beaten(kind) {
      const h = halls.find((q) => q.kind === kind)
      if (!h) return null
      if (cleared & (1 << h.n)) return false
      cleared |= 1 << h.n
      hud.toast(h.name + ' is safe', { tone: 'good' })
      return true
    },
    update(dt, beast) {
      if ((poll -= dt) > 0) return
      poll = 0.1
      const p = ctx.player, now = ctx.time.now
      let bar = false
      for (const h of halls) {
        const i = h.n, dist = h.at.distanceTo(p.position), near = h.entry.distanceTo(p.position)
        if (near < 14 && !beast && dist > 10) hud.marker('vault', h.entry, { icon: 'skull', label: h.name, color: h.color })
        if (dist < 11 && !p.dead && now >= trap) {
          const [x, y, z] = world.cellAt(p.position)
          if (world.get(x, y - 1, z) === h.kind + '_tile' && p.grounded) {
            trap = now + 1.7
            const at = world.center(x, y, z).setY(y)
            hud.toast(h.trap + '! Move')
            fx.warn(at, 1.2, 0.55)
            ctx.time.after(0.55, () => {
              fx.ring(at, { color: h.color, radius: 1.2, life: 0.32 })
              const q = ctx.player
              if (q.dead || q.position.distanceTo(at) > 1.2 || world.get(x, y - 1, z) !== h.kind + '_tile') return
              world.hurtBy = 'trap'
              if (q.hurt([7, 14, 6][i], { from: at })) {
                if (!i) q.rooted = 0.8
                if (i === 2) q.push(0, 8, 0)
              }
            })
          }
        }
        if (!h.enabled || (cleared & (1 << i)) || beast) continue
        const boss = ctx.mobs.list.find((m) => !m.dead && m.kind === h.kind)
        if (boss) {
          if (boss.distance(p.position) < 15 && Math.abs(boss.position.y - p.position.y) < 6) {
            hud.boss(h.boss, boss.health / boss.maxHealth); bar = true
          }
        } else if (now >= pending[i] && (!room.together || room.host) &&
          (room.together ? room.folk : [p]).some((q) => !q.dead && q.position.distanceTo(h.at) < 8)) {
          pending[i] = now + 3
          herd.spawn(h.kind, h.at, { seed: i + 1, yaw: h.side * 1.57 })
        }
      }
      if (shown && !bar && !beast) hud.boss(null)
      shown = bar
    },
  }
}
