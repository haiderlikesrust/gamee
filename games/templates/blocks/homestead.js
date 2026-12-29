import { namesOf } from '@ploot/engine'
import { LANDS } from './land.js'

// Only the casual My world button opens this record. Ranked and room starts
// use neither its terrain nor its inventory, clock or flags.
const round = (v) => Math.round(v * 100) / 100
const limit = (n, max) => Number.isFinite(n) ? Math.min(Math.max(n, 0), max) : 0
const rows = (list, n) => Array.isArray(list) ? list.slice(0, n).filter(Array.isArray) : []
const position = (p) => [round(p.x), round(p.y), round(p.z)]
const flags = [...LANDS.map((l) => l.id), 'home']
const isPoint = (x, y, z) => [x, y, z].every(Number.isFinite) && Math.abs(x) < 80 && Math.abs(z) < 80 && y > 0 && y < 80

function restore(ctx, g, data) {
  const { hero, bag, beacons, land, nights, animals, drops } = g, { world } = land
  const known = namesOf(world), valid = (id) => typeof id === 'string' && id !== 'coin' && known.of(id) > 0
  if (!data || data.v !== 1 || data.seed !== world.seed || typeof data.land !== 'string') return false
  if (data.land && !world.unpack(data.land)) return false
  const loaded = bag.slots.map(() => null)
  for (const [i, id, count, wear] of rows(data.b, loaded.length)) {
    if (!Number.isInteger(i) || i < 0 || i >= loaded.length || !valid(id)) continue
    const info = bag.info(id), n = Math.floor(limit(count, info.stack))
    if (n) loaded[i] = [id, n, Math.floor(limit(wear, (info.uses ?? 1) - 1))]
  }
  bag.load(loaded); bag.select(Math.floor(limit(data.slot, bag.bar.length - 1)))
  for (const [i, id] of flags.entries()) if ((data.f & (1 << i)) && (i < 4 || beacons.all)) {
    beacons.lit.add(id)
    if (i < 4) hero.grow(ctx.num('beaconHealth'))
  }
  for (const key of land.chests.keys()) if (world.get(...key.split(',').map(Number)) !== 'chest') g.opened.add(key)
  const p = hero.p
  p.teleport(land.begin, land.start.yaw)
  if (Array.isArray(data.p)) {
    const [x, y, z, yaw, pitch, hp] = data.p
    if (isPoint(x, y, z) && Number.isFinite(yaw) && Number.isFinite(pitch)) {
      const pos = { x, y, z }, [u, v, w] = world.cellAt(pos)
      if (!world.solid(u, v, w) && !world.solid(u, v + 1, w)) { p.teleport(pos, yaw % 6.283185307179586); p.pitch = Math.min(1.45, Math.max(-1.45, pitch)) }
    }
    p.health = Math.max(1, limit(hp, hero.max)); p.safe = 2
  }
  for (const [key, age] of rows(data.c, 96)) {
    if (!Number.isInteger(key)) continue
    const x = key % 160, y = Math.floor(key / 25600), z = Math.floor(key / 160) % 160
    if (world.get(x, y, z) === 'wheat') g.farm.crops.set(key, [x, y, z, Math.floor(limit(age, ctx.num('cropSeconds')))])
  }
  for (const [id, count, x, y, z] of rows(data.d, 256)) {
    if (valid(id) && isPoint(x, y, z) && limit(count, 999) >= 1) drops.lay(id, Math.floor(limit(count, 999)), { x, y, z })
  }
  animals.tame = data.w === 1
  animals.resumed = true
  if (ctx.num('animals')) animals.takeFlock(rows(data.a, 20).filter(([, x, y, z]) => isPoint(x, y, z)))
  land.sky.start(limit(data.h, 23.9999), Math.max(1, Math.floor(limit(data.day, 65535))))
  nights.guards.cleared = limit(data.g, 7)
  nights.resume(data.end === 1, limit(data.beast, ctx.num('beastHealth')))
  return true
}

/** What a bag, a field and a flock need. The land leaves that much of its share free, so they can always be saved. */
const REST = 3300
/** What the display and the message say. blocks: the land did not fit any more, loose: what lies around did not. */
const LEFT_OUT = {
  blocks: ['New blocks', 'Your bag, health and place are saved, new blocks are not.'],
  loose: ['Loose things', 'All is saved but the things that lie around. Pick them up.'],
  all: ['Nothing new', 'What you do from now on is gone next time.'],
}

/** Opens the saved world and keeps it saved. Returns what tells the display what is not saved right now, or null. */
export function homestead(ctx, g) {
  const { land, bag, hero, nights, beacons, farm, animals, drops } = g, { world, sky } = land, { hud } = ctx
  // fitted: the last land that is in the save. One from before there were shares may be larger than its own.
  const most = land.share.island - REST
  let left = null, changed = true, packed = '', fitted = '', open = true
  if (land.saved('island')) {
    let data
    try { data = JSON.parse(land.saved('island')) } catch { data = null }
    if (restore(ctx, g, data)) fitted = data.land
    else {
      open = false
      const whole = data?.v === 1 && typeof data.land === 'string'
      land.ask('island', whole && (data.seed !== world.seed || land.elsewhere(data.land)), () => { open = true; land.saving?.() })
    }
  }
  world.onChange = () => { changed = true }
  land.saving = () => {
    if (!open) return
    const p = hero.p
    if (changed) { packed = world.pack(); changed = false }
    const loose = drops.list.map((d) => [d.name, d.count, ...position(d.mesh.position)]), record = {
      v: 1, seed: world.seed, day: sky.day, h: round(sky.hour),
      p: p.dead ? null : [...position(p.position), round(p.yaw), round(p.pitch), round(p.health)],
      slot: bag.selected, b: bag.save().flatMap((s, i) => s ? [[i, ...s]] : []),
      f: flags.reduce((n, id, i) => beacons.lit.has(id) ? n | (1 << i) : n, 0),
      g: nights.guards.cleared, w: animals.tame ? 1 : 0, end: nights.won ? 1 : 0,
      beast: nights.beast ? Math.ceil(nights.beast.health) : nights.called ? ctx.num('beastHealth') : 0,
      c: [...farm.crops].map(([key, cell]) => [key, cell[3]]), a: animals.flock(),
    }
    // Everything, and when that is too much first without what lies around, then with the land as it was when it last fitted.
    const lands = packed === fitted ? [packed] : [packed, fitted], was = left
    let why = null
    left = 'all'
    for (const [i, soil] of lands.entries()) for (const d of loose.length ? [loose, []] : [loose]) {
      if (left !== 'all') continue
      const no = soil.length > Math.max(fitted.length, most) ? 'own' : land.keep('island', JSON.stringify({ ...record, land: soil, d }), fitted.length <= most)
      why ??= no
      if (!no) { left = i ? 'blocks' : d === loose ? null : 'loose'; if (!i) fitted = packed }
    }
    if (left && left !== was) hud.toast(`My world is full. ${LEFT_OUT[left][1]}${left === 'loose' ? '' : ` ${land.advice('island', why)}`}`, { seconds: 10 })
    if (!left && was) hud.toast('My world fits again', { tone: 'good' })
  }
  return () => (open ? left && LEFT_OUT[left][0] : 'This visit')
}
