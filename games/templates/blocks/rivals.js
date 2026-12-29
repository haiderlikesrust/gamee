import { THREE } from '@ploot/engine'

// Computers on the empty places. The host's screen thinks for them. They do what people do and at the pace of people:
// build a shell around their heart, dig and swim to another one, break it, come back when their own is attacked, and
// fight whoever stands near. In the end they go to the middle.

const SHELL = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [1, 0, 1], [-1, 0, -1], [1, 0, -1], [-1, 0, 1], [1, 1, 0], [-1, 1, 0], [0, 1, 1], [0, 1, -1]]
const A = new THREE.Vector3(), B = new THREE.Vector3()

export function createRivals(ctx, arena, duelOf) {
  const { room, physics, time } = ctx, { world, middle } = arena, num = (k) => ctx.num(k), all = new Set()
  let turn = 0
  /** What a computer digs away on its way, and how gladly. */
  const cost = (name) => (/^heart|^old_stone|^core/.test(name) ? Infinity : /leaves$|dirt$|grass$|sand$/.test(name) ? 3 : 5)

  class Rival {
    constructor(seat, me) {
      this.seat = seat; this.me = me; this.path = null; this.at = 0; this.plan = 0; this.to = new THREE.Vector3(); this.wait = 1 + seat.n * 0.13; this.dig = null; this.work = 0; this.hit = 0; this.laid = 0; this.goal = null; this.look = 0; this.stuck = 0; this.last = new THREE.Vector3(); this.side = seat.n % 2 ? 1 : -1
      // Some go at once, some guard their heart for a while first.
      this.late = [4, 26, 75, 14, 50, 8, 36, 62][seat.n % 8]; all.add(this)
    }
    get mine() { return duelOf()?.heartOf(this.seat) }
    step(dt) {
      const { me } = this, duel = duelOf(), p = me.position
      if (!duel || !this.mine) return
      this.wait -= dt; this.hit -= dt; this.works = false; this.dx = this.dz = 0; this.tool = 'stone_sword'; this.fast = 1
      const foe = duel.phase === 'build' ? null : this.foe(), home = this.mine
      if (foe && foe.d < 9 && (foe.d < 4.5 || !this.busy())) this.fight(foe)
      else if (duel.phase === 'build') this.shell(dt)
      // They come with the ring, not all at once, so the end is more than one short brawl.
      else if (duel.phase === 'dark') { if ((room.zone?.r ?? 0) > 38 + (this.seat.n % 3) * 3) this.shell(dt); else this.go(dt, this.spread(middle, 4), 2) }
      // Somebody is at the own heart: back to it, when it is not across the whole lake.
      else if (home.left > 0 && time.now - home.hitAt < 4 && p.distanceTo(home.plot.at) < 34 && p.distanceTo(home.plot.at) > 4) this.go(dt, home.plot.at, 3)
      else if (time.now < duel.times.open + this.late && home.left > 0) this.shell(dt)
      else this.attack(dt)
      this.move(dt); duel.company.as(this.seat, this.tool, this.works)
    }
    busy() { return !!this.goal && this.goal.left > 0 && this.me.position.distanceTo(this.goal.plot.at) < 4 }
    /** The nearest one who can be seen and is not a friend. */
    foe() {
      const { me } = this; let best = null
      for (const s of room.seats) { const q = s.player; if (!q || s.side === this.seat.side || s.gone || s.out || q.dead || q.safe > 0) continue; const d = q.position.distanceTo(me.position); if (d < (best?.d ?? 14) && Math.abs(q.position.y - me.position.y) < 4 && physics.sees(me.eye, q.eye)) best = { s, q, d } }
      return best
    }
    fight({ s, q, d }) {
      const { me } = this, x = q.position.x - me.position.x, z = q.position.z - me.position.z, l = Math.hypot(x, z) || 1
      this.path = null; this.face = Math.atan2(x, z); this.pitch = 0
      const k = d > 2.3 ? 1 : d < 1.4 ? -0.6 : 0, a = Math.sin(time.now * 1.3 + this.seat.n) * 0.7
      this.dx = (x / l) * k + (z / l) * a; this.dz = (z / l) * k - (x / l) * a
      if (d < 3 && this.hit <= 0) {
        this.hit = 0.62 + ctx.rng.next() * 0.3; duelOf().company.hits(this.seat)
        if (ctx.rng.chance(num('rivalSkill'))) room.blow(s, 13 * num('hitDamage'), { from: { x: me.position.x, z: me.position.z }, knock: 5, by: this.seat.n })
      }
    }
    /** One block after the other around the own heart. What was dug away is put there again. */
    shell(dt) {
      const { cell, at } = this.mine.plot, far = this.me.position.distanceTo(at)
      if (far > 3.6) { this.go(dt, at, 3); return }
      const free = this.wait <= 0 && this.mine.left > 0 && SHELL.find(([i, j, k]) => !world.solid(cell[0] + i, cell[1] + j, cell[2] + k) && !world.taken(cell[0] + i, cell[1] + j, cell[2] + k))
      this.tool = 'cobble'
      if (free) { const c = [cell[0] + free[0], cell[1] + free[1], cell[2] + free[2]]; this.wait = 1.5 + ctx.rng.next() * 1.4; world.center(...c, A); this.turnTo(A); duelOf().share.builds(this.seat, ...c, (this.laid += 1) % 3 ? 'cobble' : 'plank'); duelOf().company.hits(this.seat) } else {
        // Around the heart, with an eye on the lake.
        const a = time.now * 0.25 + this.seat.n, x = at.x + Math.sin(a) * 3 - this.me.position.x, z = at.z + Math.cos(a) * 3 - this.me.position.z, l = Math.hypot(x, z)
        if (l > 0.7) { this.dx = x / l; this.dz = z / l; this.fast = 0.45 }
      }
    }
    attack(dt) {
      const { me } = this, duel = duelOf(), p = me.position
      if (!this.goal || this.goal.left <= 0 || time.now > this.look) {
        this.look = time.now + 25
        const open = duel.hearts.filter((h) => h.left > 0 && h.side !== this.seat.side)
        // The nearest one, but where one is at work already the next one goes elsewhere. Three against one heart is no fun for whoever sits there.
        const way = (h) => h.plot.at.distanceTo(p) + ((h.k * 7 + this.seat.n * 5) % 4) * 9 + [...all].filter((r) => r !== this && r.goal === h && !r.me.dead && !r.seat.out).length * 45
        this.goal = open.sort((a, b) => way(a) - way(b))[0] ?? null
      }
      const h = this.goal
      if (!h) { const q = room.seats.filter((s) => s.player && s.side !== this.seat.side && !s.out && !s.gone && !s.player.dead).map((s) => s.player.position).sort((a, b) => a.distanceTo(p) - b.distanceTo(p))[0]; this.go(dt, q ?? middle, 2); return }
      const eye = me.eye, at = h.plot.at
      if (at.distanceTo(eye) < 3.1) {
        // What stands between the eye and the heart goes first.
        this.path = null; this.turnTo(at); this.tool = 'stone_pick'; this.works = true
        const l = at.distanceTo(eye)
        for (let t = 0.4; t < l; t += 0.2) { const c = world.cellAt(A.copy(eye).lerp(at, t / l)); if (world.solid(...c) && !world.get(...c).startsWith('heart')) { this.digs(dt, c); return } }
        if (this.hit <= 0) { this.hit = 0.55 + ctx.rng.next() * 0.2; duel.blow(this.seat, h); duel.company.hits(this.seat) }
        return
      }
      this.go(dt, at, 2.2)
    }
    /** A place of its own near a point, so they do not all stand on each other. */
    spread(at, r) { const a = this.seat.n * 2.4 + Math.floor(time.now / 7), x = at.x + Math.sin(a) * r, z = at.z + Math.cos(a) * r; return world.top(x, z, B) }
    turnTo(at) { const e = this.me.eye; this.face = Math.atan2(at.x - e.x, at.z - e.z); this.pitch = Math.atan2(at.y - e.y, Math.hypot(at.x - e.x, at.z - e.z)) }
    /** Digs one cell, as fast as a person with a stone pick. */
    digs(dt, c) {
      const key = c.join(), name = world.get(...c)
      if (!name || cost(name) === Infinity) { this.path = null; return }
      if (this.dig !== key) { this.dig = key; this.work = 0 }
      this.works = true; this.tool = /plank|wood/.test(name) ? 'stone_axe' : 'stone_pick'; world.center(...c, A); this.turnTo(A)
      if ((this.work += dt * num('digSpeed') * 0.8) < world.digTime(name, this.tool)) return
      this.work = -0.5; duelOf().share.digs(this.seat, ...c)
    }
    /** Along a way that may lead through blocks and water. */
    go(dt, to, near) {
      const p = this.me.position
      if (p.distanceTo(to) < near) { this.path = null; return true }
      if ((!this.path || this.to.distanceTo(to) > 3 || time.now > this.plan || this.stuck > 1.6) && time.now > turn) {
        turn = time.now + 0.12; this.to.copy(to); this.plan = time.now + 7; this.at = 0; this.stuck = 0; this.path = world.route(p, to, near) ?? world.route(p, to, near, cost)
        if (!this.path) this.plan = time.now + 1.5
      }
      const { path } = this
      if (!path) { const x = to.x - p.x, z = to.z - p.z, l = Math.hypot(x, z) || 1; this.dx = x / l; this.dz = z / l; this.face = Math.atan2(x, z); this.pitch = 0; return false }
      while (this.at < path.length - 1 && Math.hypot(path[this.at].x - p.x, path[this.at].z - p.z) < 0.45 && Math.abs(path[this.at].y - p.y) < 1.3) this.at++
      const next = path[this.at], [x, y, z] = world.cellAt(next), [px, py, pz] = world.cellAt(A.set(p.x, p.y + 0.1, p.z)), dx = next.x - p.x, dz = next.z - p.z, l = Math.hypot(dx, dz)
      if (l > 3 || (this.at === path.length - 1 && l < 0.4)) { this.path = null; return false }
      if (y > py && world.solid(px, py + 2, pz)) { this.digs(dt, [px, py + 2, pz]); return false }
      for (let j = Math.max(y, py) + 1; j >= y; j--) if (world.solid(x, j, z) && !(x === px && z === pz)) { this.digs(dt, [x, j, z]); return false }
      this.dx = dx / (l || 1); this.dz = dz / (l || 1); this.face = Math.atan2(dx, dz); this.pitch = 0; this.up = y > py
      return false
    }
    move(dt) {
      const { me } = this, p = me.position, v = me.velocity, duel = duelOf(), wet = world.inLiquid(p), deep = world.inLiquid(me.eye), speed = (wet ? 2.6 : num('runSpeed') * 0.78) * this.fast * me.speedScale, x = p.x, z = p.z, k = 1 - Math.exp(-9 * dt)
      v.x += (this.dx * speed - v.x) * k; v.z += (this.dz * speed - v.z) * k
      if (wet) v.y += ((deep ? 3 : this.dx || this.dz ? 0.9 : 0) - v.y) * Math.min(1, dt * 6); else v.y -= physics.gravity * dt
      const blocked = Math.hypot(p.x - this.last.x, p.z - this.last.z) < speed * dt * 0.3 && (this.dx || this.dz)
      if ((this.up || blocked) && (me.grounded || wet) && (this.dx || this.dz)) { v.y = wet ? 5.4 : num('jumpPower'); this.up = false }
      this.stuck = blocked ? this.stuck + dt : Math.max(0, this.stuck - dt)
      this.last.copy(p)
      me.grounded = physics.moveCharacter(p, v, dt, { radius: me.radius, height: me.height, step: 0.5, grounded: me.grounded }).grounded
      if (duel.phase === 'build') { const c = this.mine.plot.at, d = Math.hypot(p.x - c.x, p.z - c.z), most = 8.6; if (d > most) { p.x = c.x + ((p.x - c.x) * most) / d; p.z = c.z + ((p.z - c.z) * most) / d } }
      if (p.y < world.origin.y - 6) me.teleport(this.mine.plot.spot(0))
      if (this.face !== undefined) { const off = ((this.face - me.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI; me.yaw += off * Math.min(1, dt * 9); me.pitch += ((this.pitch ?? 0) - me.pitch) * Math.min(1, dt * 9) }
      void x; void z
    }
  }
  room.brain((seat, me) => new Rival(seat, me))
  return { update() {} }
}
