import { defineBeast, defineMind } from '@ploot/engine'

const food = { woolly: 'wheat', rootling: 'apple', clucker: 'seeds', longear: 'wheat' }
const danger = /^(trudger|springer|lampling|lurker|mossback|briar|kiln|chime)$/
const legs = { fl: ['root', 3, 9, 6], fr: ['root', -3, 9, 6], bl: ['root', 3, 9, -6], br: ['root', -3, 9, -6] }
defineBeast('wolf', {
  px: 1 / 16, height: 1.18, radius: 0.38, stride: 0.58,
  bones: { root: [null, 0, 0, 0], body: ['root', 0, 12, 0], head: ['body', 0, 15, 8], tail: ['body', 0, 14, -8], ...legs },
  legs: [['fl', 0], ['br', 0.04], ['fr', 0.5], ['bl', 0.54]],
  skin(rng, add) {
    const gray = '#7c899c', ash = '#394057', cream = '#eee1ca'
    add('body', [0, 12, 0], [9, 8, 17], gray)
    add('body', [0, 13, 6], [11, 10, 6], cream)
    add('head', [0, 17, 10], [10, 9, 8], gray)
    add('head', [0, 15, 16], [6, 4, 5], cream)
    add('head', [0, 16, 19], [3, 2, 1], ash)
    for (const s of [-1, 1]) {
      add('head', [s * 3, 22, 9], [3, 5, 3], ash)
      add('head', [s * 3, 18, 14], [2, 2, 1], '#ffcc52')
    }
    for (const [key, [, x, , z]] of Object.entries(legs)) {
      add(key, [x, 5, z], [3, 9, 4], gray); add(key, [x, 1, z], [3, 2, 5], ash)
    }
    add('tail', [0, 13, -13], [4, 4, 10], gray)
    add('tail', [0, 13, -19], [4, 4, 3], cream)
  },
  pose(b) {
    b.rot('head', b.lookX + b.strike * 0.5, b.lookY)
    b.rot('tail', b.mood ? 0.8 : -0.5, Math.sin(b.clock * 8) * (b.mood ? 0.45 : 0.08))
  },
})
defineMind('wolf', {
  like: 'longear', health: 60, speed: 5.4, loot: [], voice: [220, 145, 0.4, 0.55],
  think(h, m, b) {
    const p = m.target, { ctx } = h
    if (!p || b.striking) return
    b.look(p.eye)
    if (!m.data.tame) { m.face(p.position); return }
    b.mood = 1
    const enemy = ctx.mobs.nearest(m.position, 7, (q) => danger.test(q.kind) && q.distance(p.position) < 10 && Math.abs(q.position.y - m.position.y) < 2)
    if (!enemy) {
      if (m.distance() > 3) h.chase(m, 1)
      return
    }
    m.face(enemy.position)
    if (m.distance(enemy.position) > 1.6 + enemy.radius) { h.go(m, enemy.position.x, enemy.position.z, 1); return }
    if (m.every('bite', 1.25)) b.attack(0.65, () => {
      if (!m.dead && !enemy.dead && m.distance(enemy.position) < 2 + enemy.radius && ctx.physics.sees(m.eye(), enemy.center())) {
        enemy.hurt(ctx.num('wolfDamage') * m.data.share(enemy), { from: m.position, knock: 1 })
      }
    })
  },
})

// The host spawns all newcomers. A high seed marks a youngster, so the
// smaller body is visible everywhere without sending a second spawn message.
export function animals(ctx, land, bag, nights, drops) {
  const { room, hud, mobs } = ctx, { herd } = nights, { world } = land
  let tame = false, wait = 0, litter = 0, home = false, next = 0
  const spot = (x, z) => world.top(land.start.at.x + x, land.start.at.z + z)
  const stock = () => mobs.list.filter((m) => !m.dead && food[m.kind])
  const refund = (id, n) => { const left = bag.add(id, n); if (left) drops.pop(id, ctx.player.position, left) }
  let pending = null
  const answer = room.together && room.shared('fed', (seat, ok) => {
    if (room.me.n !== seat || !pending) return
    if (!ok) { refund(pending, 2); hud.toast('The pair moved apart') }
    pending = null
  }, { brief: true })
  function feed(pair, from) {
    if (!Array.isArray(pair) || pair.length !== 3 || !Object.hasOwn(food, pair[2])) return
    const [a, b, kind] = pair
    if (room.together && !room.host) return
    const adults = stock().filter((m) => m.kind === kind && !m.data.young)
    const first = room.together ? adults.find((m) => m.net === a) : a
    const mate = room.together ? adults.find((m) => m.net === b) : b
    if (!first || !mate || first === mate || first.position.distanceTo(mate.position) > 9 || litter > 0 || mobs.count() >= 20) {
      if (room.together) answer(from.n, 0)
      else refund(food[kind], 2)
      return
    }
    if (room.together) answer(from.n, 1)
    litter = 16
    herd.spawn(kind, first.position, { seed: 101, yaw: first.yaw })
  }
  function befriend(id, from) {
    if (id !== 'meat' && id !== 'roast') return
    if (tame) { if (from.me) refund(id, 1); return }
    tame = true
    hud.toast('The wolf is on your side', { tone: 'good' })
  }
  if (room.together) {
    room.on('befriend', befriend)
    room.on('feed', feed)
  }
  function aimed() {
    const m = herd.ahead(3.6, 0.55)
    return m && (m.kind === 'wolf' || food[m.kind]) ? m : null
  }
  function prompt() {
    const m = aimed()
    if (!m) return null
    if (m.kind === 'wolf') return tame ? null : 'Tame with meat'
    if (m.data.young || bag.held !== food[m.kind]) return null
    return 'Feed a pair'
  }
  return {
    prompt,
    set resumed(on) { home = on },
    get tame() { return tame },
    set tame(on) { tame = !!on },
    use() {
      if (!prompt()) return false
      const m = aimed(), id = bag.held
      if (m.kind === 'wolf') {
        if (id !== 'meat' && id !== 'roast') { hud.toast('Hold meat to tame the wolf'); return true }
        bag.take(id)
        if (room.together) room.send('befriend', id, { brief: true })
        else befriend(id, { me: true })
        return true
      }
      const mate = stock().find((q) => q !== m && q.kind === m.kind && !q.data.young && q.position.distanceTo(m.position) <= 8)
      if (!mate) hud.toast('Find a pair of the same kind')
      else if (pending || litter > 0 || mobs.count() >= 20) hud.toast('Let the animals rest')
      else if (!bag.take(id, 2)) hud.toast('Bring two to feed a pair')
      else {
        if (room.together) { pending = id; room.send('feed', [m.net, mate.net, m.kind], { brief: true }) }
        else feed([m, mate, m.kind], { me: true })
      }
      return true
    },
    update(dt) {
      if (!ctx.num('animals')) return
      litter -= dt
      if ((wait -= dt) > 0) return
      wait = 0.25
      const host = !room.together || room.host
      if (!home && host && ctx.time.now < 3 && ctx.num('animals') >= 3) {
        home = true
        for (const x of [-4, -7]) herd.spawn('woolly', spot(x, 3), { seed: 14 + x, yaw: 0 })
      }
      const wolf = mobs.list.find((m) => m.kind === 'wolf' && !m.dead)
      if (wolf) {
        wolf.data.tame = tame; wolf.data.friendly = true; wolf.data.share = nights.share
        if (tame && host && wolf.target && wolf.distance() > 24) {
          const at = world.spawnSpots({ min: 2, max: 6, count: 1 })[0]
          if (at) wolf.position.copy(at)
        }
      } else if (host && ctx.time.now > next && (tame || ctx.player.position.distanceTo(land.start.at) < 28)) {
        const at = tame ? world.spawnSpots({ min: 2, max: 5, count: 1 })[0] : spot(-5, -4)
        if (at) { herd.spawn('wolf', at, { seed: 7, yaw: 0 }); next = ctx.time.now + 3 }
      }
      for (const m of stock()) if (m.data.seed === 101) {
        const age = m.age + (m.data.grown ?? 0), young = age < 50
        if (m.data.young === undefined && m.data.grown === undefined) { ctx.fx.heal(m.position); hud.toast('A young animal was born', { tone: 'good' }) }
        m.data.young = young; m.body.object.scale.setScalar(young ? 0.56 + 0.44 * age / 50 : 1)
      }
    },
  }
}
