import { blockHerd } from '@ploot/engine'
import { farmed, STOCK } from './animals.js'
import { MORE } from './crew.js'
import { wardens } from './wardens.js'
import { POINTS } from './points.js'

// Day and night, the creatures, and the last fight. When the creator of the game
// picked a light, it stands still: the clock still counts the nights, always night
// means creatures all the time, and always day means none above the ground.

/** A match takes half an hour at most. With others the beast comes so early that everybody sees the end. */
const MATCH = 27
/** So many creatures of the night and of the caves live at one time, also with six people. Animals have places of their own, see STOCK. */
const NIGHT = 12, CAVE = 6

export function createNights(ctx, land, { drops, beacons, points, crew = null, mine = false }) {
  const { sky, world } = land, { hud, audio, room } = ctx, num = (k) => ctx.num(k), last = crew ? Math.max(1, Math.min(num('nights'), Math.floor(MATCH / (num('dayMinutes') + num('nightMinutes'))))) : num('nights')
  let beast = null, far = 0, stuck = 0, close = Infinity, fast = 0, won = false, awake = false, gone = 0
  /** The night that is on, or the last one there was. */
  const nightOf = () => (sky.hour < 18.4 ? sky.day - 1 : sky.day)

  const opts = {
    sky, drops, day: num('animals'), night: 0, cave: num('caveCreatures'),
    power: () => num('creaturePower') + num('powerGrowth') * Math.max(0, Math.min(sky.day, last + 1) - 1),
    names: { mossback: 'Old Mossback' },
    onBeaten(kind, mob, hit) {
      const first = guards.beaten(kind), n = POINTS.beaten[kind]
      // The last bite was the wolf's: it counts for nobody, else a player could hide and earn. A hall is safe all the same.
      if (hit.cause === 'wolf') { if (crew && first) { drops.lay('opal', 1, mob.position); drops.lay('gold', 2, mob.position) } return }
      // Animals do not fight, and a guard counts once.
      if (!herd.fights(kind) || first === false) return
      if (kind !== 'mossback') ctx.moment('creature', kind)
      // Together everybody has beaten it and has won, not only whoever hit it last.
      if (kind === 'mossback' && crew) { crew().later.push(() => { points.tally.beaten++; points.add(n); win() }); return }
      if (n) { points.tally.beaten++; points.add(n, mob.center().setY(mob.position.y + mob.height + 0.4)) }
      if (kind === 'mossback') win()
    },
  }
  const herd = blockHerd(ctx, opts), guards = wardens(ctx, land, herd), until = () => (sky.still ? 'Last until the next day' : 'Last until the morning')
  // With the beast awake only two others are left.
  const count = () => { opts.night = Math.min(beast || awake ? 2 : 10, Math.round(num('nightCreatures') + num('nightGrowth') * Math.max(0, nightOf() - 1))) }

  function win() {
    const left = Math.min(7, Math.max(0, last - nightOf()))
    beast = null; won = true; points.add(POINTS.win + POINTS.nightLeft * left); ctx.moment('beast-beaten', nightOf())
    hud.banner('The frontier is safe', 'The old beast is gone', 4); audio.play('win')
    ctx.time.after(3.2, () => ctx.run.end({ title: 'You saved the frontier' }))
  }
  function wake(remaining = 0) {
    if (beast || won || awake) return
    awake = !!crew
    ctx.moment('beast', nightOf())
    const p = (ctx.player.dead && room.folk.find((q) => !q.dead) || ctx.player).position, at = world.spawnSpots({ min: 18, max: 30, cave: false, room: 4 })[0] ?? world.spawnSpots({ min: 10, max: 45, room: 3 })[0] ?? p
    // Together the host says where, and update() finds it on every screen.
    if (!crew || room.host) beast = herd.spawn('mossback', at, { health: ((remaining || num('beastHealth')) * (crew ? 1 + MORE.beast * (crew().most - 1) : 1)) / opts.power(), yaw: Math.atan2(p.x - at.x, p.z - at.z) })
    hud.banner('Old Mossback is here', beacons.all ? 'The light has softened its hide' : `Its hide is stone. ${until()}`, 4.5)
    audio.music('dark', 1); audio.play('explosion', { volume: 0.6, pitch: 0.5 }); ctx.fx.shake(0.6)
  }
  /** Makes a room for the beast right beside this place and puts it there, on the first side without old stone. Only its horns may touch some. */
  function breakOut(p) {
    const [x, y, z] = world.cellAt({ x: p.x, y: p.y + 0.1, z: p.z }), room = []
    for (let i = -1; i < 2; i++) for (let k = -1; k < 2; k++) for (let v = 0; v < 5; v++) room.push([i, v, k])
    for (const [a, b] of [[2, 0], [0, 2], [-2, 0], [0, -2]]) {
      const cells = room.map(([i, v, k]) => [x + a + i, y + v, z + b + k])
      if (!world.solid(x + a, y - 1, z + b) || cells.some((c) => c[1] < y + 4 && world.solid(...c) && world.blocks.of(world.get(...c)).hard === Infinity)) continue
      for (const c of cells) if (world.solid(...c)) world.breakAt(...c)
      beast.position.copy(world.center(x + a, y, z + b)).setY(world.origin.y + y)
      ctx.fx.dust(beast.position, 10); ctx.fx.shake(0.5); audio.play('explosion', { at: beast.position, volume: 0.7, pitch: 0.6 })
      return
    }
    // Old stone all around a hole: it stands right over it.
    if (beast.position.y > p.y) beast.position.set(p.x, beast.position.y + 2, p.z)
  }
  sky.onNight = () => {
    const n = nightOf()
    if (beast || won || awake) return
    count()
    if (fast) return
    ctx.moment('night', n)
    if (n >= last) { wake(); return }
    if (sky.still === 'day') return
    hud.banner(`Night ${n}`, n === 1 ? 'Stay near light or fight' : `${last - n} ${last - n === 1 ? 'night' : 'nights'} until the beast`, 3.4); audio.music('tense', 0.45 + n * 0.06)
  }
  sky.onDay = () => {
    const n = nightOf()
    if (n < 1 || won) return
    // Only the nights up to the last one pay: whoever leaves the beast alive gets nothing for waiting.
    const got = n <= last ? points.add(POINTS.night * n) : 0
    if (n <= last) { points.tally.nights = n; ctx.moment('morning', n) }
    // With all beacons lit it can be beaten, so that fight goes on by day.
    if (beast || awake) { if (n >= last && !beacons.all) { won = true; beast = null; ctx.run.end({ title: 'You lasted all the nights' }) }; return }
    hud.banner(sky.still ? `Day ${sky.day}` : 'Morning', mine ? 'The night is over' : `Night ${n} is over, ${got} points`, 3); if (!sky.night) audio.music('calm', 0.4)
  }
  count()
  // A run may begin after dark. When that is the last night, the beast is on its way.
  if (sky.late && Math.max(1, nightOf()) >= last) ctx.time.after(6, () => wake())

  return {
    herd, guards,
    resume(done, remaining) {
      won = done; count()
      if (!won && (remaining || beacons.lit.has('home') || (sky.late && nightOf() >= last))) wake(remaining)
    },
    /** The night in which the beast comes. */
    last,
    save(w) { w.u8((awake ? 1 : 0) | (won ? 2 : 0) | (fast ? 4 : 0) | guards.cleared << 3) },
    load(r) { const f = r.u8(); guards.cleared = f >> 3; awake = !!(f & 1); won = !!(f & 2); fast = f & 4 ? 1 : 0; count() },
    get beast() { return beast },
    get number() { return Math.max(1, nightOf()) },
    get called() { return fast > 0 },
    get won() { return won },
    /** What to do when the beast is here and cannot be beaten yet. */
    get until() { return until() },
    /** The player wakes the old beacon: evening comes at once and the beast with it. */
    call() { if (beast || fast || awake) return; fast = 1; hud.banner('The old beacon wakes', 'The beast has seen it', 3); if (!sky.late) sky.hour = Math.max(sky.hour, 18.25); ctx.time.after(4, () => wake()) },
    /** How much of a hit goes through. */
    share: (mob) => (mob.kind === 'mossback' && !beacons.all ? num('beastHide') : 1),
    update(dt) {
      // Animals, the flock and the wolf never take the place of a creature. Both sides have a limit, for a smooth picture.
      opts.day = ctx.mobs.list.filter(farmed).length >= Math.max(STOCK, num('animals')) ? 0 : num('animals')
      opts.cave = herd.many('cave') >= CAVE ? 0 : num('caveCreatures')
      count(); if (herd.many('night') >= NIGHT) opts.night = 0
      guards.update(dt, beast)
      // Days and nights have their own length. A blocky day has 12.65 hours of light.
      sky.minutes = sky.late ? (num('nightMinutes') * 24) / 11.35 : (num('dayMinutes') * 24) / 12.65
      if (crew) {
        beast = won ? null : ctx.mobs.list.find((m) => m.kind === 'mossback' && !m.dead) ?? null
        // Whoever came in while the old beacon was waking has only seen it arrive.
        if (beast && !awake) awake = true
        // Whoever should have brought it has left before he could.
        gone = awake && !won && !beast ? gone + dt : 0
        if (gone > 8 && room.host) { gone = 0; awake = false; wake() }
        if (!room.host) return
      }
      if (!beast) return
      // It finds the player again when he is far away.
      far = beast.distance() > 40 ? far + dt : 0
      if (far > 6) { far = 0; const at = world.spawnSpots({ min: 14, max: 26, cave: false, room: 4 })[0]; if (at) beast.position.copy(at) }
      // It digs its way to whoever is far above or below. When it gets no nearer, for example on old stone, it breaks out of the ground beside him.
      const p = beast.target?.position, high = p ? Math.abs(p.y - beast.position.y) : 0, way = p ? beast.position.distanceTo(p) : 0
      if (!(high > 2.5)) { stuck = 0; close = Infinity } else if (way < close - 0.6) { stuck = 0; close = way } else stuck += dt
      if (stuck > 14) { stuck = 0; breakOut(p) }
    },
  }
}
