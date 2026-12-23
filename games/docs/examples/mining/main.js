import { defineGame, THREE } from '@coinop/engine'
import manifest from './manifest.json'

const VALUE = { ore: 30, ruby: 90, azure: 160, star: 400 }
const CARDS = [
  { name: 'Sharp pick', text: 'Dig 35% faster.', icon: 'pickaxe', take: () => (dig *= 1.35) },
  { name: 'Bigger bag', text: 'Carry 8 more.', icon: 'bag', take: () => (room += 8) },
  { name: 'Fresh oil', text: '40 more seconds of light.', icon: 'sun', take: () => (lampMax += 40, lamp = lampMax) },
  { name: 'Powder', text: 'Three bombs.', icon: 'bomb', take: () => (things[2].count += 3) },
  { name: 'Spring boots', text: 'Jump higher.', icon: 'boot', take: (p) => (p.jump += 1.6) },
]
let land, cart, p, hands, bag, room, lamp, lampMax, dig, things, trips, light, swing

export default defineGame({
  manifest,
  view: { from: [10, 26, 19], look: [2, 20, 2] },
  setup(ctx) {
    land = ctx.voxels({
      size: [64, 40, 64], seed: 12, trees: 1.6, sea: 17, hills: 7,
      palette: { ruby: { color: '#ff4f6a', glow: 0.9, hard: 1 }, azure: { color: '#4fb8ff', glow: 1, hard: 1.3 }, star: { color: '#ffd84a', glow: 1.5, hard: 2 } },
    })
    // A level floor for the cart and its shed.
    const floor = land.top(3, 4), [x, y, z] = land.cellAt(floor)
    land.fill([x - 3, y - 1, z - 2], [x + 3, y - 1, z + 3], 'plank'); land.fill([x - 3, y, z - 2], [x + 3, y + 5, z + 3], null)
    for (const [a, b] of [[-3, -2], [3, -2], [-3, 3], [3, 3]]) land.fill([x + a, y, z + b], [x + a, y + 2, z + b], 'wood')
    land.fill([x - 3, y + 3, z - 2], [x + 3, y + 3, z + 3], 'brick')
    cart = ctx.world.prop('farm/cart', { at: floor.toArray(), turn: 0.6 })
    // Better stones lie deeper. What setup builds is there again in every run.
    const { rng } = ctx
    for (let n = 0; n < ctx.num('gems'); n++) {
      const x = rng.int(1, 61), y = rng.int(1, 17), z = rng.int(1, 61)
      for (let k = 0; k < 3; k++) { const c = [x + rng.int(0, 1), y + rng.int(0, 1), z + rng.int(0, 1)]; if (['stone', 'dirt'].includes(land.get(...c))) land.set(...c, y < 5 ? 'star' : y < 11 ? 'azure' : 'ruby') }
    }
    light = new THREE.PointLight('#ffd9a0', 0, 12, 1.1); ctx.scene.add(light)
    ctx.audio.music('calm', 0.4)
  },
  startRun(ctx) {
    const { coin, input } = ctx
    p = ctx.firstPerson({ at: land.top(0, -2).toArray(), walk: 5, health: 100 + coin.bonus('health') })
    p.speedScale = coin.effect('speed')
    hands = ctx.viewModel('pickaxe', { sleeve: ['#c8553d', '#3f7de0', '#3aa76d', '#5a4a8a'][coin.bonus('skin') % 4] })
    bag = {}; room = ctx.num('bag'); lamp = lampMax = ctx.num('lampSeconds'); dig = ctx.num('digPower') * coin.effect('damage'); trips = 0; swing = 0
    things = [{ id: 'plank', name: 'Plank', icon: 'wood', count: 20 }, { id: 'lamp', name: 'Lamp', icon: 'light', count: 6 }, { id: 'bomb', name: 'Bomb', icon: 'bomb', count: 2 }]

    input.bind('fire', { touch: 'Dig', big: true }).bind('build', { keys: ['Mouse2', 'KeyF'], pad: [6], touch: 'Place' }).bind('jump', { touch: 'Jump' }).bind('interact', { touch: 'Sell' })
    ctx.hud.crosshair('dot'); ctx.hud.banner('Down you go', 'Gems glow. The best lie deep', 3)
  },
  update(dt, ctx) {
    const { input, hud } = ctx, full = held() >= room, found = land.dig(input.down('fire') ? dt * dig : 0)
    if (input.down('fire') && (swing -= dt) <= 0) swing = hands.attack({ seconds: 0.32 })
    if (found && VALUE[found]) {
      if (full) hud.toast('The bag is full', { tone: 'bad' })
      else { bag[found] = (bag[found] ?? 0) + 1; ctx.audio.combo(held() % 8); ctx.fx.number(p.eye.clone().addScaledVector(p.forward, 1.8), `+${VALUE[found]}`, { color: ctx.theme.accent, big: found === 'star' }) }
    }
    const thing = hud.bar(things, { keep: true, wheel: true })
    if (input.pressed('build') && thing?.count) use(ctx, thing)

    const deep = Math.max(0, cart.position.y - p.position.y), dark = Math.min(1, deep / 7), near = cart.position.distanceTo(p.position) < 4
    lamp -= dt * (dark > 0.2 ? 1 : 0.35)
    light.position.copy(p.eye); light.intensity = dark * 2.6 * Math.min(1, lamp / 8 + 0.15)
    ctx.renderer.post.exposure = 0.82 - dark * 0.4
    hud.meter('lamp', 'Lamp', lamp / lampMax, { icon: 'light', color: lamp < 20 ? '#ff5a3c' : ctx.theme.accent })
    hud.stat('bag', 'Bag', `${held()} of ${room}`); hud.stat('deep', 'Depth', `${Math.round(deep)} m`)
    hud.marker('cart', cart.position.clone().setY(cart.position.y + 2.6), { icon: 'cart', label: 'Cart' })
    hud.prompt(near && held() ? 'E' : null, 'Sell')
    if (near && input.pressed('interact') && held()) sell(ctx)
    if (lamp <= 0) ctx.run.end({ title: 'The lamp went out' })
    hands.update(dt, { speed: p.speed, grounded: p.grounded, aim: 0, lookX: p.turned.x, lookY: p.turned.y })
  },
  endRun: () => ({ Trips: trips }),
  bot(ctx) {
    // Digs a slanting tunnel and jumps home when it has something to sell.
    const t = ctx.time.now % 12, home = held() >= 2 || lamp < 25
    ctx.bot.hold('fire', !home); ctx.bot.move(0, t % 1.2 < 0.5 ? 1 : 0); ctx.bot.look(t % 3 < 0.5 ? 0.02 : 0, (ctx.time.now % 9 < 6 ? -0.9 : -0.15) - p.pitch)
    if (home) { p.teleport(land.top(0, 0).toArray()); ctx.bot.press('interact') } else if (t < 0.02) ctx.bot.press('build')
  },
})

const held = () => Object.values(bag).reduce((a, b) => a + b, 0)

function use(ctx, t) {
  if (t.id !== 'bomb') { if (land.build(t.id)) t.count--; return }
  t.count--; ctx.audio.play('swing')
  ctx.fx.shoot({ from: p.eye, dir: p.forward, speed: 14, gravity: 16, radius: 0.18, color: '#ff7a3c', trail: true, onEnd(at) { ctx.fx.explosion(at, { size: 1.4 }); land.blast(at, 3) } })
}
function sell(ctx) {
  const n = held(), sum = Object.entries(bag).reduce((a, [k, c]) => a + VALUE[k] * c, 0), bonus = n >= room ? 1.5 : 1
  ctx.run.add(sum * bonus); bag = {}; trips++; lamp = Math.min(lampMax, lamp + ctx.num('refill'))
  ctx.audio.play('coin'); ctx.fx.burst({ at: cart.position.clone().setY(cart.position.y + 1.5), count: 24, color: ctx.theme.accent, speed: 5, gravity: 9, shape: 'star', glow: 2 })
  ctx.hud.toast(bonus > 1 ? 'Full bag, half as much again' : `Sold ${n}`, { tone: 'good' })
  ctx.hud.choose({ title: 'The smith owes you one', cards: ctx.rng.shuffle([...CARDS]).slice(0, 3), onPick: (c) => c.take(p) })
}
