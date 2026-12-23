import { creature, defineGame, humanoid, THREE, weapon } from '@coinop/engine'
import manifest from './manifest.json'

const card = (name, icon, cost, text, o) => ({ name, icon, cost, text, ...o })
const STRIKE = card('Strike', 'blade', 1, 'Deal 6 damage.', { hit: 6 }), GUARD = card('Guard', 'shield', 1, 'Block 5.', { block: 5, color: '#4f8fd0' })
const REWARDS = [
  card('Cleave', 'axe', 2, 'Deal 8 to everyone.', { hit: 8, all: true }), card('Heavy blow', 'hammer', 2, 'Deal 15 damage.', { hit: 15 }),
  card('Twin cut', 'blade', 1, 'Deal 4 damage twice.', { hit: 4, times: 2 }), card('Shield wall', 'wall', 2, 'Block 14.', { block: 14, color: '#4f8fd0' }),
  card('Quick step', 'boot', 0, 'Block 3. Draw a card.', { block: 3, draw: 1, color: '#4f8fd0' }), card('Bitter tea', 'potion', 1, 'Heal 7.', { heal: 7, color: '#3aa76d' }),
  card('War cry', 'horn', 1, 'Every hit this fight does 2 more.', { icon: 'flag', rage: 2, color: '#d08a2f' }), card('Focus', 'eye', 0, 'Gain 2 energy.', { energy: 2, color: '#d08a2f' }),
]
const FIGHTS = [
  [['slime', 14, 5], ['slime', 14, 4]], [['wolf', 24, 8], ['bat', 12, 5]], [['skeleton', 38, 11]],
  [['spider', 18, 6], ['spider', 18, 6], ['mushroom', 28, 9]], [['golem', 80, 16]],
]
const PEOPLE = ['skeleton', 'golem']
let hero, foes, deck, pile, hand, energy, block, health, max, rage, turn, mine, fight, busy, glow

export default defineGame({
  manifest,
  view: { from: [6, 3.4, 10.5], look: [-0.4, 1.4, -1] },
  setup(ctx) {
    const { world } = ctx
    world.ground({ size: 160, surface: 'grass' })
    world.box({ at: [0, -0.05, 0], size: [70, 0.09, 6.4], surface: 'cobble', color: '#b7a58c' })
    world.arch({ at: [7.6, 0, 0], width: 7, height: 5.4, turn: Math.PI / 2 })
    for (const x of [-9, -3, 3]) world.prop('dungeon/torch', { at: [x, 0, -3.7], light: x !== -3 })
    world.ruin({ at: [-6, 0, -7], kind: 'columns', size: 5 }); world.ruin({ at: [2, 0, -9], kind: 'wall', size: 6 }); world.prop('nature/bigtree', { at: [-12, 0, -9] })
    world.scatter('pine', { count: 110, area: [-45, -50, 45, -11], gap: 2.6 }); world.scatter('bush', { count: 26, area: [-22, -10, 22, -4.4], gap: 2 })
    world.horizon({ kind: 'mountains' })
    ctx.audio.music('epic', 0.35)
  },
  startRun(ctx) {
    const { coin } = ctx
    ctx.commander({ at: [0.2, 1.1, 0], pitch: 0.24, fov: 36, fit: innerFit, fixed: true })
    hero = ctx.add(humanoid({ look: 'knight', colors: [{}, { main: '#3f7de0' }, { main: '#3a3a46', trim: '#ffbe45' }][coin.bonus('skin') % 3] }).hold(weapon('sword')).holdLeft(weapon('shield')), { at: [-3.6, 0, 0], turn: Math.PI / 2 })
    max = health = ctx.num('playerHealth') + Math.round(coin.bonus('health') / 4)
    deck = [STRIKE, STRIKE, STRIKE, STRIKE, STRIKE, GUARD, GUARD, GUARD, GUARD, REWARDS[1]].map((c) => ({ ...c }))
    fight = -1; foes = []; hand = []; mine = false; busy = 0; glow = new THREE.Vector3()
    nextFight(ctx)
  },
  update(dt, ctx) {
    const { hud } = ctx
    busy -= dt
    const ready = mine && busy <= 0 && alive().length > 0
    hud.versus({ name: 'You', health: health / max, power: Math.min(1, block / 20), color: ctx.theme.primary }, { name: `Fight ${fight + 1}`, health: sum(foes, 'health') / Math.max(1, sum(foes, 'max')), color: '#e8554a' }, {})
    hud.marker('hero', hero.object.position.clone().setY(2.3), { icon: block ? 'shield' : 'heart', label: block ? `${health} and ${block}` : `${health}` })
    foes.forEach((f, i) => hud.marker(`foe${i}`, f.dead ? null : glow.clone().set(f.x, f.top, 0), { icon: f.guard ? 'shield' : 'blade', label: `${f.guard ? 'Guards' : f.damage}`, bar: f.health / f.max, color: '#e8554a' }))
    const played = hud.hand(hand, { energy, locked: !ready })
    if (played) play(ctx, played.card, played.i)
    if (hud.turn({ n: turn, points: energy, max: ctx.num('energy'), mine: ready })) endTurn(ctx)
  },
  endRun: () => ({ Fights: fight, Cards: deck.length }),
  bot(ctx) {
    if (!mine || busy > 0 || ctx.time.now % 0.5 > 0.017 || ctx.time.now < 1) return
    const i = hand.findIndex((c) => c.cost <= energy && (c.hit || block < 8))
    if (i >= 0) ctx.hud.playCard(i); else ctx.bot.press('endTurn')
  },
})

const innerFit = [10, 5]
const alive = () => foes.filter((f) => !f.dead)
const sum = (list, key) => list.reduce((a, x) => a + Math.max(0, x[key]), 0)

function nextFight(ctx) {
  fight++; rage = 0; turn = 0; block = 0
  for (const f of foes) f.body.dispose()
  const plan = FIGHTS[fight % FIGHTS.length], hard = 1 + Math.floor(fight / FIGHTS.length) * 0.8 + fight * ctx.num('healthGrowth') * 0.2
  foes = plan.map(([kind, hp, damage], i) => {
    const body = ctx.add(PEOPLE.includes(kind) ? humanoid({ look: kind }) : creature({ kind, size: 1.25 }), { at: [1.6 + i * 2 - (plan.length - 1) * 0.3, kind === 'bat' ? 1.6 : 0, i % 2 ? 0.9 : -0.3], turn: -Math.PI / 2 })
    return { body, x: body.object.position.x, top: (kind === 'bat' ? 2.6 : body.height + 0.5), health: Math.round(hp * hard), max: Math.round(hp * hard), damage: Math.round(damage * (1 + fight * ctx.num('damageGrowth') * 0.5)), base: damage, dead: false, guard: false, shield: 0 }
  })
  pile = ctx.rng.shuffle([...deck]); hand = []
  ctx.hud.banner(`Fight ${fight + 1}`, '', 1.4); ctx.audio.play('horn')
  startTurn(ctx)
}
function startTurn(ctx) { turn++; mine = true; block = 0; energy = ctx.num('energy'); draw(ctx, ctx.num('draw')); for (const f of foes) f.guard = turn > 1 && ctx.rng.chance(0.25) }
function draw(ctx, n) { for (let i = 0; i < n && hand.length < 9; i++) { if (!pile.length) pile = ctx.rng.shuffle(deck.filter((c) => !hand.includes(c))); const c = pile.pop(); if (c) hand.push(c) } ctx.audio.play('card') }

function play(ctx, c, i) {
  hand.splice(i, 1); energy -= c.cost; busy = 0.45
  if (c.block) { block += c.block; hero.play('block', { seconds: 0.5 }); ctx.time.after(0.5, () => hero.stop()); ctx.audio.play('shield') }
  if (c.heal) { health = Math.min(max, health + c.heal); ctx.fx.heal(hero.object.position); ctx.audio.play('heal') }
  if (c.energy) energy += c.energy
  if (c.rage) { rage += c.rage; hero.play('cheer'); ctx.audio.play('growl') }
  if (c.draw) draw(ctx, c.draw)
  for (let k = 0; c.hit && k < (c.times ?? 1); k++) ctx.time.after(k * 0.4, () => {
    busy = 0.7; ctx.audio.play('swing')
    hero.play(k ? 'slash2' : c.hit > 10 ? 'overhead' : 'slash', { seconds: 0.6, onHit() { for (const f of c.all ? alive() : alive().slice(0, 1)) strike(ctx, f, Math.round((c.hit + rage) * ctx.coin.effect('damage'))) } })
  })
}
function strike(ctx, f, n) {
  const at = f.body.object.position.clone().setY(f.top * 0.55), left = Math.max(0, n - f.shield)
  f.shield = Math.max(0, f.shield - n); f.health -= left; ctx.run.add(left * 5)
  ctx.fx.number(at, `${left}`, { big: n > 10, color: ctx.theme.accent }); ctx.fx.sparks(at, ctx.theme.accent, 12); f.body.flash('#ffffff'); ctx.audio.play('hit', { at }); ctx.time.hitStop(0.05)
  if (f.health > 0 || f.dead) return
  f.dead = true; f.body.die ? f.body.die() : f.body.play('death'); ctx.audio.play('kill')
  if (!alive().length) win(ctx)
}
function win(ctx) {
  mine = false; ctx.run.add(500 * (fight + 1)); ctx.time.slow(0.4, 0.6)
  ctx.time.after(1.3, () => ctx.hud.choose({ title: 'The way is clear', sub: 'Take one card', cards: ctx.rng.shuffle([...REWARDS]).slice(0, 3), skip: 'Rest and heal 15', onPick: (c) => { deck.push({ ...c }); nextFight(ctx) }, onSkip: () => { health = Math.min(max, health + 15); nextFight(ctx) } }))
}
function endTurn(ctx) {
  mine = false; hand = []
  alive().forEach((f, i) => ctx.time.after(0.4 + i * 0.9, () => {
    if (f.guard) { f.shield = 6 + fight; ctx.audio.play('shield'); return void ctx.fx.ring(f.body.object.position, { radius: 1.2, color: '#7fc4ff' }) }
    const hit = () => { const n = Math.max(0, f.damage - block); block = Math.max(0, block - f.damage); health -= n; hero.play(n ? 'hit' : 'block', { seconds: 0.4 }); ctx.audio.play(n ? 'hurt' : 'clang'); if (n) { ctx.fx.tint('#ff3b2f', 0.3, 0.3); ctx.fx.shake(0.2) } ctx.fx.number(hero.object.position.clone().setY(2), n ? `-${n}` : 'Blocked', { color: n ? '#ff6a5a' : '#9fd0ff' }); if (health <= 0) { hero.play('death'); ctx.time.after(1.2, () => ctx.run.end({ title: 'The gate holds' })) } }
    if (f.body.attack) f.body.attack(0.6, hit); else f.body.play('smash', { onHit: hit })
  }))
  ctx.time.after(0.8 + alive().length * 0.9, () => { if (health > 0) { hero.stop(); startTurn(ctx) } })
}
