import { defineGame, THREE } from '@coinop/engine'
import manifest from './manifest.json'

const TOWERS = [
  { id: 'bolt', name: 'Bolt tower', icon: 'bow', cost: 60, range: 7, every: 0.45, damage: 9, text: 'Fast' },
  { id: 'frost', name: 'Frost tower', icon: 'snow', cost: 90, range: 6, every: 0.8, damage: 4, color: '#8fd8ff' },
  { id: 'blast', name: 'Mortar', icon: 'bomb', cost: 140, range: 9, every: 2, damage: 30, color: '#ff7a3c' },
]
const FOES = {
  wolf: { speed: 2.6, health: 26, gold: 7, points: 20 },
  hound: { speed: 4.2, health: 18, gold: 7, points: 25 },
  bear: { speed: 1.5, health: 130, gold: 22, points: 80 },
  bat: { speed: 3.2, health: 30, gold: 9, points: 30 },
}
const ROAD = [[-19, 0, -7], [-8, 0, -7], [-8, 0, 3], [2, 0, 3], [2, 0, -5], [10, 0, -5], [10, 0, 6], [19, 0, 6]]
let map, road, copies, towers, gold, lives, wave, queue, gap, rest

export default defineGame({
  manifest,
  view: { from: [-16, 15, 22], look: [3, 0, -1] },
  setup(ctx) {
    const { world, theme } = ctx
    world.ground({ size: 160, surface: 'grass' })
    road = ctx.path(ROAD, { width: 2, kinds: Object.keys(FOES) })
    map = ctx.board({ cols: 15, rows: 9, cell: 2, look: 'none' })
    for (const c of map.cells) c.blocked = road.nearest(c.x, c.z).distance < 2
    world.prop('farm/windmill', { at: [21, 0, 9], turn: -0.8 }); world.prop('farm/house', { at: [24, 0, 1], turn: -1.4 })
    world.prop('nature/cave', { at: [-22, 0, -7], turn: Math.PI / 2 })
    world.scatter('tree', { count: 90, area: [-44, -34, 44, 30], gap: 3, avoid: (x, z) => Math.abs(x) < 26 && Math.abs(z) < 12 })
    world.scatter('flower', { count: 60, area: [-16, -9, 16, 9], avoid: (x, z) => road.nearest(x, z).distance < 1.6 })
    world.horizon({ kind: 'hills' })
    const base = (s) => s.cylinder(0.85, 0.65, 1.5, { at: [0, 0.75, 0], color: '#cfc3ad', surface: 'rock', round: 0.1 }).cylinder(0.8, 0.8, 0.25, { at: [0, 1.6, 0], color: theme.primary, round: 0.08 })
    copies = {
      bolt: ctx.copies((s) => { base(s); s.cylinder(0.5, 0, 0.8, { at: [0, 2.9, 0], color: theme.primary }); for (const x of [-0.4, 0.4]) s.cylinder(0.07, 0.07, 0.9, { at: [x, 2.15, 0], color: '#7a5238' }); s.capsule(0.12, 0.7, { at: [0, 2.1, 0.35], rot: [Math.PI / 2, 0, 0], color: theme.accent, glow: 0.6 }) }),
      frost: ctx.copies((s) => { base(s); s.loft([{ at: [0, 1.7, 0], w: 0.2 }, { at: [0, 2.4, 0], w: 0.45, n: 1.2 }, { at: [0, 3.3, 0], w: 0.05 }], { seg: 6, color: '#9fe0ff', glow: 1.1 }) }),
      blast: ctx.copies((s) => { base(s); s.cylinder(0.36, 0.46, 1.1, { at: [0, 2.1, 0.2], rot: [0.7, 0, 0], color: '#3c3f47', metal: 0.5 }).torus(0.44, 0.09, { at: [0, 2.5, 0.52], rot: [0.7 - Math.PI / 2, 0, 0], color: '#ff7a3c' }) }),
    }
    ctx.audio.music('cosy', 0.5)
  },
  startRun(ctx) {
    // A phone held upright sees the road from its end.
    ctx.commander({ fit: [40, 20], yaw: ctx.renderer.height > ctx.renderer.width ? Math.PI / 2 : Math.PI })
    towers = []; gold = ctx.num('gold') + ctx.coin.bonus('health'); lives = ctx.num('lives'); wave = 0; queue = []; gap = 0; rest = 8
    ctx.input.bind('jump', { touch: 'Next wave' })
    ctx.hud.objective(['Pick a tower below', 'Tap beside the road'], 'First steps')
    ctx.time.after(12, () => ctx.hud.objective(null))
  },
  update(dt, ctx) {
    const { hud, pointer } = ctx
    // Waves: the next one starts when the clock runs out, or earlier for extra gold.
    if (!queue.length && !road.walkers.length && rest > 4) rest = Math.min(rest, 4)
    if (!queue.length && (rest -= dt) > 0 && ctx.input.pressed('jump')) { gold += Math.round(rest * 3); rest = 0 }
    if (!queue.length && rest <= 0) startWave(ctx)
    if (queue.length && (gap -= dt) <= 0) { gap = Math.max(0.35, 1 - wave * 0.03); send(ctx, queue.shift()) }

    const pick = hud.bar(TOWERS, { money: gold }), cell = map.hover, own = cell?.piece && towers.find((t) => t.cell === cell)
    if (pointer.alt) hud.select(null)
    const free = map.preview(pick && !own ? cell : null)
    map.mark('range', own ? map.range(cell, own.range / 2) : pick && free ? map.range(cell, pick.range / 2) : null, { color: '#ffffff', alpha: 0.35 })
    hud.marker('up', own ? own.model.position.clone().setY(3.9) : null, { icon: 'up', label: `${own?.price}` })
    if (map.tapped && own && gold >= own.price) improve(ctx, own)
    else if (map.tapped && pick && free) { gold -= pick.cost; build(ctx, pick, cell) }

    for (const t of towers) work(ctx, t, dt)
    hud.stat('gold', 'Gold', gold); hud.stat('lives', 'Mill', lives)
    hud.wave(wave ? `Wave ${wave}` : 'Get ready', queue.length || road.walkers.length ? 1 - queue.length / queue.total : 1 - rest / ctx.num('waveRest'))
  },
  endRun: () => ({ Waves: Math.max(0, wave - 1), Towers: towers.length }),
  bot(ctx) {
    if (ctx.time.now % 0.8 > 0.017) return
    const pick = TOWERS[towers.length % 3], best = map.cells.filter((c) => map.fits(c) && towers.every((t) => map.distance(t.cell, c) > 2)).sort((a, b) => road.nearest(a.x, a.z).distance + Math.abs(a.x) * 0.1 - road.nearest(b.x, b.z).distance - Math.abs(b.x) * 0.1)[0]
    if (towers.length < 5 && gold < pick.cost) return
    if (gold >= pick.cost && best) { ctx.hud.select(pick.id); ctx.pointer.tapAt(best) } else { const t = towers.find((q) => gold >= q.price); if (t) ctx.pointer.tapAt(t.cell) }
  },
})

function startWave(ctx) {
  wave++; rest = ctx.num('waveRest')
  const n = Math.round(ctx.num('waveSize') + wave * ctx.num('waveGrowth'))
  queue = Array.from({ length: n }, () => ctx.rng.weighted({ wolf: 6, hound: wave > 1 ? 3 : 0, bat: wave > 2 ? 2 : 0, bear: wave > 3 ? 1 : 0 }))
  if (wave % 5 === 0) queue.push('bear', 'bear', 'bear')
  queue.total = queue.length
  ctx.hud.banner(`Wave ${wave}`, '', 1.5); ctx.audio.play('horn'); ctx.audio.intensity(Math.min(1, 0.3 + wave * 0.06))
}
function send(ctx, kind) {
  const f = FOES[kind]
  road.send(kind, {
    speed: f.speed * ctx.rng.range(0.9, 1.1), health: f.health * (1 + (wave - 1) * ctx.num('healthGrowth')), side: ctx.rng.range(-0.5, 0.5),
    onDeath: () => { gold += f.gold; ctx.run.add(f.points * (1 + wave * 0.1)) },
    onEnd: () => { lives--; ctx.fx.tint('#ff3b2f', 0.4, 0.4); ctx.audio.play('hurt'); if (lives <= 0) ctx.run.end({ title: 'The mill is lost' }) },
  })
}
function build(ctx, kind, cell) {
  const model = map.put(copies[kind.id].add(), cell)
  towers.push({ ...kind, cell, model, wait: 0, level: 1, price: Math.round(kind.cost * 0.8) })
  ctx.audio.play('buy'); ctx.fx.dust(model.position, 2); ctx.hud.objective(null)
}
function improve(ctx, t) {
  gold -= t.price; t.level++; t.damage *= 1.6; t.range += 0.5; t.price = Math.round(t.price * 1.7); t.model.scale.setScalar(1 + t.level * 0.07)
  ctx.audio.play('powerup'); ctx.fx.ring(t.model.position.clone().setY(0.1), { radius: 2, color: ctx.theme.accent }); ctx.fx.number(t.model.position.clone().setY(3.5), `Level ${t.level}`, { color: ctx.theme.accent })
}
function work(ctx, t, dt) {
  const w = road.pick(t.cell, t.range)
  t.wait -= dt
  if (!w) return
  t.model.rotation.y = Math.atan2(w.position.x - t.cell.x, w.position.z - t.cell.z)
  if (t.wait > 0) return
  t.wait = t.every
  const from = new THREE.Vector3(t.cell.x, 2.3, t.cell.z), damage = t.damage * ctx.coin.effect('damage'), to = w.center(new THREE.Vector3())
  if (t.id === 'bolt') { ctx.fx.tracer(from, to, ctx.theme.accent); w.hurt(damage); ctx.audio.play('bow', { at: from, volume: 0.35 }) }
  if (t.id === 'frost') { ctx.fx.beam(from, to, { color: t.color, width: 0.1, life: 0.15 }); w.hurt(damage); w.slow(0.45, 1.6); ctx.audio.play('freeze', { at: from, volume: 0.3 }) }
  if (t.id === 'blast') ctx.fx.shoot({ from, dir: to.clone().sub(from).normalize(), speed: 26, radius: 0.25, color: t.color, trail: true, life: from.distanceTo(to) / 26, onEnd: (at) => { ctx.fx.explosion(at, { size: 0.7, shake: 0.05 }); road.blast(at, 2.4, damage) } })
}
