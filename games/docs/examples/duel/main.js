import { defineGame, humanoid } from '@coinop/engine'
import manifest from './manifest.json'

const RIVALS = [
  { name: 'Dockhand Bo', look: 'miner', special: 'rush', words: 'You are standing on my pier.' },
  { name: 'Madame Teal', look: 'pirate', special: 'bolt', words: 'I bet my best hat on this.' },
  { name: 'Brother Ash', look: 'stealth', special: 'rise', words: '...' },
  { name: 'Granite', look: 'golem', special: 'rush', words: 'Small. Loud. Soon quiet.', power: 1.15 },
  { name: 'The Champion', look: 'king', special: 'bolt', words: 'The belt stays here.', power: 1.2 },
]
const SKINS = [{}, { main: '#3f7de0', trim: '#f4ecdd' }, { main: '#2f2f3a', trim: '#ffc457' }, { main: '#3aa76d' }]
let d, beaten

export default defineGame({
  manifest,
  view: { from: [3.4, 2.1, 6.5], look: [-0.6, 1.5, -2] },
  setup(ctx) {
    const { world } = ctx
    world.box({ at: [0, -1, -1], size: [34, 1, 12], surface: 'planks' })
    for (let x = -16; x <= 16; x += 4) for (const z of [-6.8, 4.8]) world.pillar({ at: [x, -5, z], height: 5.6, radius: 0.3 })
    for (const x of [-12, -6, 6, 12]) world.lamp({ at: [x, 0, -5.4], height: 3.8, light: Math.abs(x) === 6 })
    for (const x of [-9, 0, 9]) world.banner({ at: [x, 0, -6.2], height: 4.6 })
    world.prop('nature/hut', { at: [-14, 0, -4], turn: 0.7 }); world.prop('dungeon/barrels', { at: [13.5, 0, -3.6], amount: 5 })
    world.prop('farm/boat', { at: [6, -1.7, -14], turn: 0.8, scale: 1.6 }); world.prop('farm/boat', { at: [-9, -1.7, -18], turn: -0.5, scale: 1.8 })
    world.water({ size: 500, at: [0, -1.8, 0] })
    world.horizon({ kind: 'city', distance: 120 })
    // The audience stays for all runs, so it is made here.
    const crowd = ctx.crowd('villager', 40, { colors: { main: '#ffffff' } })
    for (let i = 0; i < 40; i++) crowd.add({ at: [(i % 20) - 9.5 + Math.sin(i * 7) * 0.3, 0, -4.1 - Math.floor(i / 20) * 0.9], yaw: 0, scale: 0.95 + (i % 5) * 0.07, tint: ['#ffd9a0', '#9fd0c8', '#e8938a', '#a8b8e8', '#f2ead8'][i % 5] })

    ctx.audio.music('funky', 0.5)
    ctx.cheer = () => { for (const w of crowd.list) if (Math.random() < 0.5) w.attack(0.7 + Math.random() * 0.4) }
  },
  startRun(ctx) {
    const { coin } = ctx
    beaten = 0
    d = ctx.duel({
      left: { body: humanoid({ look: 'brawler', colors: SKINS[coin.bonus('skin') % SKINS.length] }), name: 'You', special: 'rise', health: ctx.num('playerHealth') + coin.bonus('health'), power: coin.effect('damage'), speed: coin.effect('speed') },
      right: rival(ctx, 0), time: ctx.num('roundSeconds'),
    })
    d.onHit = (e) => {
      if (e.by !== d.left) return
      ctx.run.add(Math.round(e.damage * 10 * (1 + (e.combo - 1) * 0.25)))
      if (e.combo >= 3) { ctx.hud.toast(`${e.combo} hits in a row`, { tone: 'good' }); ctx.cheer() }
    }
    d.onRound = (won) => { if (won) { ctx.run.add(300); ctx.audio.play('crowd') } ctx.cheer() }
    d.onMatch = (won) => {
      if (!won) return ctx.run.end({ title: 'Knocked out', facts: { Beaten: beaten } })
      ctx.run.add(1000 * ++beaten)
      if (beaten === RIVALS.length) return ctx.run.end({ title: 'The belt is yours', facts: { Beaten: beaten } })
      d.next(rival(ctx, beaten))
      ctx.hud.dialog([RIVALS[beaten].words], { who: RIVALS[beaten].name, icon: 'person' })
    }
  },
  update() {},
  bot() { d.play(0.7) },
})

function rival(ctx, i) {
  const r = RIVALS[i]
  return { body: humanoid({ look: r.look }), name: r.name, special: r.special, power: r.power ?? 1, skill: Math.min(1, ctx.num('firstSkill') + i * ctx.num('skillStep')) }
}
