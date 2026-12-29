import { defineBeast, defineMind, THREE } from '@ploot/engine'

const food = { woolly: 'wheat', rootling: 'apple', clucker: 'seeds', longear: 'wheat' }
const danger = /^(trudger|springer|lampling|lurker|briar|kiln|chime)$/
/** The last beast is left to the players: the wolf only helps whoever fights it himself, and never bites last. */
const fair = (q) => danger.test(q.kind) || (q.kind === 'mossback' && q.data.struck > q.age - 6)
/** So many farm animals live at one time, and so many belong to the players. nights.js keeps the wild ones below it too. */
export const STOCK = 12
export const farmed = (m) => !m.dead && !!food[m.kind]
/** Seconds the wolf lies down when it has had enough, seconds until it is back after a death, seconds until an animal is grown. */
const NAP = 40, BACK = 30, GROWN = 50
/** Blocks that do something with Use. In front of them the wolf keeps quiet about the meat. */
const USEFUL = /^(chest|door|workbench|furnace|campfire|wheat|old_stone)$|_(cold|fire)$/
const legs = { fl: ['root', 3, 9, 6], fr: ['root', -3, 9, 6], bl: ['root', 3, 9, -6], br: ['root', -3, 9, -6] }
defineBeast('wolf', {
  px: 1 / 16, height: 1.18, radius: 0.38, stride: 0.58,
  bones: { root: [null, 0, 0, 0], body: ['root', 0, 12, 0], head: ['body', 0, 15, 8], tail: ['body', 0, 14, -8], ...legs },
  legs: [['fl', 0], ['br', 0.04], ['fr', 0.5], ['bl', 0.54]],
  skin(rng, add) {
    const gray = '#8b8a88', ash = '#403e42', cream = '#eee1ca'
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
    b.rot('tail', b.mood ? 0.8 : -0.5, Math.sin(b.time * 8) * (b.mood ? 0.45 : 0.08))
    // Tired: down on its belly, legs to the front, head low.
    const lie = b.lie = (b.lie ?? 0) + ((b.down ? 1 : 0) - (b.lie ?? 0)) * Math.min(1, b.dt * 4)
    if (lie < 0.01) return
    b.shift('body', 0, -6 * lie); b.rot('head', 0.4 * lie + b.lookX * (1 - lie), b.lookY)
    for (const key in legs) { b.shift(key, 0, -6 * lie); b.rot(key, -1.4 * lie) }
  },
})
defineMind('wolf', {
  like: 'longear', group: 'friend', health: 60, speed: 5.4, loot: [], voice: [220, 145, 0.4, 0.55],
  think(h, m, b, dt) {
    const d = m.data, { ctx } = h, p = d.friend ? d.friend() : m.target
    b.mood = d.tame ? 1 : 0
    if (d.tired || !p) { b.look(null); return }
    if (b.striking) return
    b.look(p.eye)
    if (!d.tame) { m.face(p.position); return }
    d.grit ??= m.maxHealth
    const enemy = ctx.mobs.nearest(m.position, 7, (q) => fair(q) && q.distance(p.position) < 10 && Math.abs(q.position.y - m.position.y) < 2 && ctx.physics.sees(m.eye(), q.center()))
    d.busy = !!enemy
    if (!enemy) {
      d.grit = Math.min(m.maxHealth, d.grit + dt)
      const far = m.distance(p.position)
      if (far > 3) h.chase(m, far > 9 ? 1.35 : 1, p)
      return
    }
    m.face(enemy.position)
    if (m.distance(enemy.position) > 1.6 + enemy.radius) { h.go(m, enemy.position.x, enemy.position.z, 1); return }
    // What somebody has just hit himself is left to him: the last blow counts, and the wolf's pays nothing.
    const bite = ctx.num('wolfDamage') * (d.share?.(enemy) ?? 1), his = () => (enemy.kind === 'mossback' || enemy.data.struck > enemy.age - 6) && enemy.health <= bite * ctx.run.boost('damage')
    if (!his() && m.every('bite', 1.25)) b.attack(0.65, () => {
      // Asked again: he may have hit it while the wolf jumped.
      if (m.dead || d.tired || enemy.dead || his() || m.distance(enemy.position) > 2 + enemy.radius || !ctx.physics.sees(m.eye(), enemy.center())) return
      enemy.hurt(bite, { from: m.position, knock: 1, cause: 'wolf' })
      // They hit back. When it has had enough it lies down, so it cannot fight for ever for somebody who hides.
      d.grit -= Math.min(8, h.damage(enemy) * 0.5)
      b.flash('#ff8a7a', 0.15, 0.5)
    })
  },
})

// The host decides who comes, who goes and which pair has young. Animals that were fed or born here belong to the
// players: they are in the flock, which every screen knows. Far from everybody they are only a line in that list.
export function animals(ctx, land, bag, nights, drops) {
  const { room, hud, mobs } = ctx, { herd } = nights, { world } = land, flock = new Map(), asks = []
  let tame = false, owner = -1, nap = 0, wait = 0, litter = 0, home = false, next = 0, ids = 0, pending = null
  const spot = (x, z) => world.top(land.start.at.x + x, land.start.at.z + z)
  const stock = () => mobs.list.filter(farmed)
  const folk = () => (room.together ? room.folk : [ctx.player]).filter((p) => p && !p.dead)
  const within = (at, r) => folk().some((p) => Math.hypot(p.position.x - at.x, p.position.z - at.z) < r)
  const refund = (id, n) => { const left = bag.add(id, n); if (left) drops.pop(id, ctx.player.position, left) }
  /** What the host says runs on every screen. Never call one of these inside room.on: there it stays on the own screen. */
  const tell = (name, fn) => (room.together ? room.shared(name, fn, { brief: true }) : fn)

  // ---- The flock.
  const arrive = tell('flock-in', (id, kind, x, y, z, yaw, seed, age) => {
    const e = flock.get(id)
    ids = Math.max(ids, id)
    if (e?.mob) return
    const at = new THREE.Vector3(x, y, z), mob = herd.spawn(kind, at, { seed, yaw })
    mob.data.own = id; flock.set(id, { kind, at, seed, age, mob, wait: 0 })
    if (!age) { litter = 16; ctx.fx.heal(at); hud.toast('A young animal was born', { tone: 'good' }) }
  })
  const leave = tell('flock-out', (id, x, y, z) => {
    const e = flock.get(id), mob = e?.mob
    if (!mob) return
    e.at.set(x, y, z); e.mob = null; mob.remove()
  })
  /** Whoever was fed belongs to the players from then on. */
  const adopt = tell('flock-own', (id, net) => {
    const m = mobs.list.find((q) => q.net === net && !q.dead && food[q.kind] && !q.data.own)
    ids = Math.max(ids, id)
    if (m) { m.data.own = id; flock.set(id, { kind: m.kind, at: m.position.clone(), seed: m.data.seed, age: GROWN, mob: m, wait: 0 }) }
  })
  const young = (m) => !!m.data.own && flock.get(m.data.own)?.age < GROWN
  /** Puts one of the list back into the land. Somebody may have built there. */
  function bring(id, e) {
    const [x, y, z] = world.cellAt({ x: e.at.x, y: e.at.y + 0.2, z: e.at.z })
    let up = 0
    while (up < 8 && (world.solid(x, y + up, z) || world.solid(x, y + up + 1, z))) up++
    e.wait = ctx.time.now + 3
    arrive(id, e.kind, e.at.x, e.at.y + up, e.at.z, 0, e.seed, Math.max(1, e.age))
  }

  // ---- Feeding. The host answers. Whoever hears nothing for a while has his food back.
  const answer = tell('fed', (seat, ok) => {
    if (!pending || (room.together && room.me.n !== seat)) return
    if (!ok) { refund(food[pending.kind], 2); hud.toast('The pair moved apart') }
    pending = null
  })
  function judge([a, b, kind], seat) {
    const pair = stock().filter((m) => m.kind === kind && (m.net === a || m.net === b) && !young(m)), [first, mate] = pair
    const ok = pair.length === 2 && first.position.distanceTo(mate.position) <= 9 && litter <= 0 && flock.size < STOCK
    answer(seat, ok ? 1 : 0)
    if (!ok) return
    litter = 16
    const { x, y, z } = first.position
    let n = flock.size + 1
    arrive(++ids, kind, x, y, z, first.yaw, 101, 0)
    for (const m of pair) if (!m.data.own && n++ < STOCK) adopt(++ids, m.net)
  }
  function befriend(id, from) {
    if (id !== 'meat' && id !== 'roast') return
    if (tame) { if (from.me) refund(id, 1); return }
    tame = true; owner = from.n
    hud.toast('The wolf is on your side', { tone: 'good' })
  }
  if (room.together) {
    room.on('befriend', befriend)
    // Worked off in update(): what the host says in here would not reach the others.
    room.on('feed', (pair, from) => { if (room.host && asks.length < 12 && Array.isArray(pair) && pair.length === 3 && Object.hasOwn(food, pair[2])) asks.push([pair, from.n]) })
  }

  // ---- The wolf.
  /** Whom it follows: who tamed it. When he has left, the nearest. While he is down it waits. */
  function friend(m) {
    const s = tame && room.together && room.seats.find((q) => q.n === owner && !q.gone)
    return s ? (s.player && !s.player.dead ? s.player : null) : m.target
  }
  const open = (x, y, z) => { const b = world.block(x, y, z), u = world.block(x, y - 1, z); return (!b || !(b.solid || b.hurts || b.liquid)) && !world.solid(x, y + 1, z) && !!u?.solid && !u.hurts && u.shape !== 'fence' }
  /** Free floor a few steps from somebody, about as high as he stands and in his sight, best behind him. Null on a ladder or on the water. */
  function beside(p) {
    const [x, y, z] = world.cellAt({ x: p.position.x, y: p.position.y + 0.2, z: p.position.z }), s = Math.sin(p.yaw), c = Math.cos(p.yaw), list = []
    for (let i = -4; i <= 4; i++) for (let k = -4; k <= 4; k++) { const r = Math.hypot(i, k); if (r > 1.6 && r < 4.6) list.push([i, k, i * s + k * c]) }
    list.sort((a, b) => a[2] - b[2])
    for (const [i, k] of list) for (let v = y + 1; v > y - 3; v--) if (open(x + i, v, z + k)) {
      const at = world.center(x + i, v, z + k)
      if (ctx.physics.sees(p.eye, at)) return at.setY(world.origin.y + v)
    }
    return null
  }
  const rest = tell('wolf-rest', () => { nap = NAP; hud.toast('The wolf is tired and lies down for a while') })
  function tend(wolf, host) {
    const d = wolf.data
    if (nap > 0 && (nap -= 0.25) <= 0) d.grit = wolf.maxHealth
    d.tame = tame; d.tired = wolf.body.down = nap > 0; d.friend = () => friend(wolf); d.share = nights.share
    if (!host) return
    next = ctx.time.now + (tame ? BACK : 3)
    if (d.grit <= 0 && !d.tired) { d.grit = wolf.maxHealth; rest() }
    // Somebody has put a block where it stood. It gives way.
    if (world.solid(...world.cellAt({ x: wolf.position.x, y: wolf.position.y + 0.2, z: wolf.position.z }))) { const q = friend(wolf), at = q && beside(q); if (at) { wolf.position.copy(at); wolf.velocity.set(0, 0, 0); return } }
    const p = tame && !d.tired && friend(wolf)
    if (!p) return
    // Too far, on another floor, or behind a wall for a while: it finds a way of its own.
    const far = wolf.distance(p.position), away = far > 22 || Math.abs(wolf.position.y - p.position.y) > 4 || (far > 6 && !d.busy && Math.hypot(wolf.velocity.x, wolf.velocity.z) < 0.6)
    d.lost = away ? (d.lost ?? 0) + 0.25 : 0
    if (d.lost < 2) return
    const at = beside(p)
    if (at) { wolf.position.copy(at); wolf.velocity.set(0, 0, 0); d.lost = 0 }
  }

  /** An animal he holds food for, else the wolf as long as it is wild. The wolf never hides an animal behind it. */
  const aimed = () => herd.ahead(3.6, 0.55, (m) => !!food[m.kind] && bag.held === food[m.kind] && !young(m)) ?? (tame ? null : herd.ahead(3.6, 0.55, (m) => m.kind === 'wolf'))
  const meat = () => bag.held === 'meat' || bag.held === 'roast'
  /** Nothing else to use here, so there is room for a hint about the wolf. */
  const quiet = () => !USEFUL.test(world.aimed?.name ?? '') && !Object.values(land.sites).some((s) => s.at.distanceTo(ctx.player.position) < 6)
  function prompt() {
    const m = aimed()
    if (!m) return null
    if (m.kind === 'wolf') return meat() || quiet() ? 'Tame with meat' : null
    return 'Feed a pair'
  }
  return {
    prompt,
    set resumed(on) { home = on },
    get tame() { return tame },
    set tame(on) { tame = !!on },
    /** The animals of the players as a small list for a save: kind, place, seed and age. */
    flock: () => [...flock.values()].filter((e) => !e.mob?.dead).map((e) => { const p = e.mob?.position ?? e.at; return [e.kind, ...[p.x, p.y, p.z].map((v) => Math.round(v * 100) / 100), e.seed, Math.min(GROWN, Math.floor(e.age))] }),
    /** Takes such a list back, in startRun. Who is near stands there at once, the others when somebody comes. */
    takeFlock(list) {
      for (const row of Array.isArray(list) ? list.slice(0, 20) : []) {
        if (!Array.isArray(row) || !Object.hasOwn(food, row[0]) || !row.slice(1, 6).every(Number.isFinite)) continue
        const [kind, x, y, z, seed, age] = row, e = { kind, at: new THREE.Vector3(x, y, z), seed: Math.min(255, Math.max(1, Math.floor(seed))), age: Math.min(GROWN, Math.max(1, age)), mob: null, wait: 0 }
        flock.set(++ids, e)
        if (within(e.at, 44)) bring(ids, e)
      }
    },
    /** For somebody who comes late, after the herd: the flock points at its animals. */
    save(w) {
      w.u8(tame ? 1 : 0).u8(owner + 1).u8(Math.max(0, Math.ceil(nap))).u8(flock.size)
      for (const [id, e] of flock) { const p = e.mob?.position ?? e.at; w.u32(id).word(e.kind).u8(e.seed).f32(p.x).f32(p.y).f32(p.z).f32(e.age).u32(e.mob && !e.mob.dead ? e.mob.net : 0) }
    },
    load(r) {
      tame = r.u8() === 1; owner = r.u8() - 1; nap = r.u8(); flock.clear()
      for (let n = r.u8(); n > 0 && !r.bad; n--) {
        const id = r.u32(), kind = r.word(), seed = r.u8(), at = new THREE.Vector3(r.f32(), r.f32(), r.f32()), age = r.f32(), net = r.u32(), mob = (net && mobs.list.find((m) => m.net === net)) || null
        if (r.bad || !Object.hasOwn(food, kind)) return
        flock.set(id, { kind, at, seed, age, mob, wait: 0 }); ids = Math.max(ids, id)
        if (mob) mob.data.own = id
      }
    },
    use() {
      const m = aimed()
      if (!m) return false
      if (m.kind === 'wolf') {
        // Without meat the key goes on to whatever stands there.
        if (!meat()) { if (quiet() && ctx.input.pressed('interact')) hud.toast('Hold meat to tame the wolf'); return false }
        const id = bag.held
        bag.take(id)
        if (room.together) room.send('befriend', id, { brief: true })
        else befriend(id, { me: true, n: -1 })
        return true
      }
      const id = bag.held, mate = stock().find((q) => q !== m && q.kind === m.kind && !young(q) && q.position.distanceTo(m.position) <= 8)
      if (!mate) hud.toast('Find a pair of the same kind')
      else if (flock.size >= STOCK) hud.toast('The herd is large enough')
      else if (pending || litter > 0) hud.toast('Let the animals rest')
      else if (!bag.take(id, 2)) hud.toast('Bring two to feed a pair')
      else {
        const pair = [m.net, mate.net, m.kind]
        pending = { kind: m.kind, until: ctx.time.now + 6 }
        if (room.together) room.send('feed', pair, { brief: true })
        else judge(pair, 0)
      }
      return true
    },
    update(dt) {
      if (!ctx.num('animals')) return
      const host = !room.together || room.host, now = ctx.time.now
      if (host) for (const [pair, seat] of asks.splice(0)) judge(pair, seat)
      if (pending && now > pending.until) { refund(food[pending.kind], 2); hud.toast('They did not want to eat'); pending = null }
      litter -= dt
      if ((wait -= dt) > 0) return
      wait += 0.25
      if (!home && host && now < 3 && ctx.num('animals') >= 3) {
        home = true
        for (const x of [-4, -7]) herd.spawn('woolly', spot(x, 3), { seed: 14 + x, yaw: 0 })
      }
      const wolf = mobs.list.find((m) => m.kind === 'wolf' && !m.dead)
      if (wolf) tend(wolf, host)
      else if (host && now > next && (tame || within(land.start.at, 28))) {
        const who = folk(), p = tame && (who.find((q) => q === room.seats?.find((s) => s.n === owner)?.player) ?? who[0]), at = tame ? p && beside(p) : spot(-5, -4)
        if (at) { herd.spawn('wolf', at, { seed: 7, yaw: 0 }); next = now + 3 }
      }
      for (const [id, e] of flock) {
        e.age += 0.25
        if (e.mob?.dead) { flock.delete(id); continue }
        if (e.mob && !mobs.list.includes(e.mob)) { e.at.copy(e.mob.position); e.mob = null }
        if (e.mob) e.mob.body.object.scale.setScalar(e.age < GROWN ? 0.56 + 0.44 * e.age / GROWN : 1)
        if (!host || now < e.wait || !folk().length) continue
        if (!e.mob) { if (within(e.at, 44)) { bring(id, e); break } } else if (!within(e.mob.position, 56)) { const p = e.mob.position; e.wait = now + 3; leave(id, p.x, p.y, p.z) }
      }
      // Wild ones make room for the flock, out of sight.
      const all = stock()
      if (host && all.length > Math.max(STOCK, ctx.num('animals'))) all.find((m) => !m.data.own && !within(m.position, 26))?.remove()
    },
  }
}
