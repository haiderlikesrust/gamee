import type { Source } from './room-kit'

// Small games as an AI would write them after reading games/docs/together.md, one for each kind the racer is not.

const sheet = (title: string, rooms: unknown[], more: Record<string, unknown> = {}) => ({
  engine: 1, template: 'fps', look: 'soft', title, tagline: 'A small game for tests.', controls: [{ keys: 'W A S D', action: 'Move' }],
  scoring: { label: 'Score', maxPerSecond: 500, maxPerRun: 100_000 },
  theme: { primary: '#e8553f', secondary: '#fff0da', accent: '#35e0d0', sky: '#6c97dc', ground: '#a9a44a', fog: '#ffc79a', time: 'day', weather: 'clear' },
  params: {}, dials: [], moments: [{ key: 'kill', label: 'an enemy falls' }], rooms, ...more,
})
/** Walks, aims and shoots like a person who holds a rifle. */
const GUN = `
function shoot(ctx, dt) {
  const { input, physics, fx } = ctx
  wait -= dt
  if (!player.dead && wait <= 0 && input.down('fire')) {
    wait = 0.12; gun.kick(0.8); ctx.audio.play('rifle')
    const hit = physics.raycast(player.eye, player.forward, 80, { layers: ['world', 'prop', 'enemy'] })
    if (hit?.owner instanceof Mob) hit.owner.hurt(14, { from: player.position, point: hit.point, crit: hit.tag === 'head' }); else if (hit) fx.impact(hit.point, hit.normal)
  }
  gun.update(dt, { speed: player.speed, grounded: player.grounded, aim: 0, lookX: player.turned.x, lookY: player.turned.y })
}
const yard = (ctx) => {
  ctx.world.ground({ size: 90 })
  for (const x of [-12, 0, 12]) ctx.world.box({ at: [x, 0, 4], size: [4, 1.2, 1] })
  ctx.nav({ area: [-36, -36, 36, 36], cell: 1, radius: 0.5 })
}`

/** Four people hold a yard against waves. Enemies bite and spit, some leave a heart, and a gate counts down at the host. */
export const YARD: Source = {
  manifest: sheet('Yard', [{ way: 'team', most: 4, line: 'Up to {n} hold the yard together.', bots: true }]),
  main: `import { creature, defineGame, Mob } from '@ploot/engine'
import manifest from './manifest.json'
let player, gun, waves, wait, seen
${GUN}
export const log = { kills: 0, drops: 0, waves: 0 }
export default defineGame({
  manifest, log,
  setup(ctx) { yard(ctx) },
  startRun(ctx) {
    const { room, rng, mobs, run } = ctx
    player = ctx.firstPerson({ at: [room.me.n * 2 - 3, 0, -20], health: 100, regen: 6 })
    gun = ctx.viewModel('rifle'); wait = 0; Object.assign(log, { kills: 0, drops: 0, waves: 0 })
    room.state.gate = 1000
    waves = ctx.waves({
      plan: (n) => ({ spawn: { crawler: 2 + n } }), rest: 2,
      spawn: (kind, n) => mobs.add({
        kind, body: creature({ kind, size: 1 }), at: [rng.range(-25, 25), 0, 30], health: 40 + n * 8, speed: 3.6, headshot: 1,
        think(m) {
          const p = m.target
          if (!p) return
          m.seek(undefined, { stop: 1.2 }); m.face(p.position)
          if (m.distance() < 1.7 && m.every('bite', 1)) m.body.attack(0.4, () => { if (m.distance() < 2.2) p.hurt(9, { from: m.position, knock: 3 }) })
          if (m.distance() > 8 && m.distance() < 24 && m.every('spit', 2.5)) ctx.fx.shoot({ from: m.center(), dir: p.eye.clone().sub(m.center()).normalize(), speed: 16, radius: 0.25, hits: ['player', 'world'], onHit: (h) => { if (h.owner === ctx.player || h.owner?.hurt) h.owner.hurt?.(6, { from: m.position }) } })
        },
        onDeath: (m) => { log.kills++; run.add(100); ctx.moment('kill'); if (rng.chance(0.4)) { log.drops++; ctx.pickups.add({ kind: 'heart', at: [m.position.x, 0, m.position.z], life: 20, onTake: () => player.heal(25) }) } },
      }),
      onClear: (n) => { log.waves = n; run.add(250) },
    })
  },
  update(dt, ctx) { waves.update(dt); shoot(ctx, dt); if (ctx.room.host) ctx.room.state.gate -= dt },
})`,
}

/** Everybody against everybody on foot. Whoever beats somebody gets a point. */
export const ARENA: Source = {
  manifest: sheet('Arena', [{ way: 'versus', as: 'fight', most: 8, line: 'Up to {n} fight for points.', bots: true }, { way: 'versus', as: 'last', side: 1, most: 8, line: 'Up to {n} fight until one is left.', bots: true }].map(({ side, ...r }) => ({ ...r, ...((side ?? 1) > 1 && { side }) }))),
  main: `import { defineGame, Mob } from '@ploot/engine'
import manifest from './manifest.json'
let player, gun, wait
${GUN}
export const log = { beaten: [] }
export default defineGame({
  manifest, log,
  setup(ctx) { yard(ctx) },
  startRun(ctx) {
    const { room } = ctx, seats = room.fill(6), a = (room.me.n / 8) * Math.PI * 2
    room.ground(0, 0, 38)
    player = ctx.firstPerson({ at: [Math.sin(a) * 26, 0, Math.cos(a) * 26], yaw: a + Math.PI, health: 100 })
    gun = ctx.viewModel('rifle'); wait = 0; log.beaten = []
    room.on('beaten', (by, who) => { log.beaten.push([by, who.n]); if (by === room.me.n) ctx.run.add(100) })
  },
  update(dt, ctx) { shoot(ctx, dt) },
  bot(ctx) {
    // The nearest person who can be seen, else around the middle.
    let best = null, d = 60
    for (const m of ctx.mobs.list) { const e = m.position.distanceTo(player.position); if (!m.dead && e < d && ctx.physics.sees(player.eye, m.center())) { d = e; best = m } }
    if (best) { ctx.bot.aimAt(best.center(), 0.3); ctx.bot.hold('fire', ctx.time.now % 1 < 0.6); ctx.bot.move(Math.sin(ctx.time.now * 1.3) * 0.7, d > 12 ? 1 : 0) } else { ctx.bot.hold('fire', false); ctx.bot.goTo({ x: Math.sin(ctx.time.now * 0.2) * 6, y: 0, z: Math.cos(ctx.time.now * 0.2) * 6 }) }
  },
})`,
}

/** Two people, two hidden hands. */
export const DUEL: Source = {
  manifest: sheet('Duel', [{ way: 'versus', as: 'turns', most: 2, line: 'Two people at one table.', bots: true }]),
  main: `import { defineGame } from '@ploot/engine'
import manifest from './manifest.json'
const DECK = ['1', '1', '2', '2', '3', '3', '4', '4', '5', '5', '6', '7']
let g, think
const play = (ctx, seat, i) => ctx.room.send('play', i, { open: i, as: seat })
export const log = { get g() { return g } }
export default defineGame({
  manifest, log,
  setup(ctx) { ctx.world.ground({ size: 20 }); ctx.camera.position.set(0, 5, 5) },
  startRun(ctx) {
    const { room, run } = ctx, seats = room.fill(2)
    g = null; think = 0
    room.on('dealt', (piles) => { g = { piles, hands: [[0, 1, 2], [0, 1, 2]], next: [3, 3], life: [12, 12], turn: 0, wait: 1.2, played: [] }; room.turn(seats[0], 30) })
    room.on('play', (i, seat, card) => {
      const me = seat.n, foe = 1 - me, hand = g.hands[me], at = hand.indexOf(i)
      if (g.turn !== me || at < 0) return
      hand.splice(at, 1); g.life[foe] -= Number(card); g.played.push([me, card])
      if (seat.me) run.add(Number(card) * 50)
      if (g.next[me] < DECK.length) hand.push(g.next[me]++)
      g.turn = foe; g.wait = 1.2
      if (g.life[foe] <= 0 || !g.hands[foe].length) { room.turn(null); run.end({ title: seat.me ? 'You win' : 'You lose', won: seat.me }) } else room.turn(seats[foe], 30)
    })
    room.on('timeup', () => play(ctx, room.me, g.hands[room.me.n][0]))
    room.deal([DECK, DECK], { cards: 3, least: 1, of: ['1', '2'] })
  },
  update(dt, ctx) {
    if (!g) return
    const { room } = ctx, foe = room.seats[1 - room.me.n]
    if (foe.bot && room.host && g.turn === foe.n && (g.wait -= dt) <= 0) { g.wait = 1.2; play(ctx, foe, ctx.rng.pick(g.hands[foe.n])) }
  },
  bot(ctx) { if (g && g.turn === ctx.room.me.n && (think += 1 / 60) > 1) { think = 0; play(ctx, ctx.room.me, g.hands[g.turn][0]) } },
})`,
}
