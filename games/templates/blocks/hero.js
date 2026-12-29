import { blockHand, blockTool, boxBody, THREE } from '@ploot/engine'
import { armor } from './armor.js'
import { quiver } from './bow.js'
import { NEEDS, TIERS, tierOf } from './make.js'
import { POINTS } from './points.js'

// The player: walking, both views, and the two buttons that do everything with the
// thing in the hand: dig or hit, place or eat.

/** Skins of the shop, by the value of the item: 1, 2, 3 and so on. 0 is the free one. */
export const LOOKS = ['miner', 'scout', 'pilot', 'smith', 'farmer', 'polar', 'clockwork']
const SLEEVES = ['#5f7488', '#4d7a45', '#7b4a2c', '#8c8f98', '#c8453b', '#5fa8c4', '#b5763a']
/** Words at the end of the run, by what hurt the player last. */
const ENDS = { briar: 'Briar Bell caught you', kiln: 'Kiln Eye got you', chime: 'Glass Chime got you', trap: 'A trap caught you', trudger: 'A trudger got you', springer: 'A springer got you', lampling: 'A lampling burned you', lurker: 'A lurker got you', mossback: 'Old Mossback was too strong', fall: 'You fell too deep', lava: 'The lava got you', cactus: 'A cactus was too sharp', water: 'You ran out of air' }
const SOFT = /leaves$|grass$|flower$|torch$|bush$|mushroom$|snow$|sand$|dirt$|gravel$/

export function createHero(ctx, land, { bag, drops, herd, calm = false, onUse, onHit, share, points, crew = null, begin = null, onHeart = null }) {
  const { world } = land, { input, coin, hud, audio, fx, room } = ctx, num = (k) => ctx.num(k), skin = Math.round(coin.bonus('skin')) % LOOKS.length, look = !skin && room.together ? room.me.n % LOOKS.length : skin, gold = coin.unlocked('gold'), power = coin.effect('damage')
  let p, hand = null, body = null, held, next = 0, build = 0, note = 0, warned = '', gloom = 0, weak = false, max = num('playerHealth') + coin.bonus('health')
  const suit = share && armor(ctx, bag), bow = share && quiver(ctx, world, bag, share)
  const spot = new THREE.Vector3()

  /** Takes over in the first person or from behind. Place, view and health go along. */
  function stand(first) {
    const was = ctx.player, o = { at: was ? was.position.toArray() : (begin?.at ?? land.begin).toArray(), yaw: was ? was.yaw : begin?.yaw ?? land.start.yaw, walk: num('walkSpeed'), jump: num('jumpPower'), health: max, regen: calm ? 50 : num('playerRegen'), grace: 0.5, airJumps: calm ? 99 : 0 }, v = was?.velocity.clone(), pitch = was?.pitch ?? 0, health = was?.health ?? max, safe = was?.safe ?? 0
    hand?.dispose(); hand = body = null; held = undefined
    if (first) { p = ctx.firstPerson({ ...o, sprint: num('runSpeed'), slide: false, fov: 74 }); hand = blockHand(ctx, { sleeve: gold ? '#f2b632' : SLEEVES[look] }) } else { body = boxBody({ look: gold && !look ? 'gold' : LOOKS[look] }); p = ctx.thirdPerson({ ...o, body, run: num('runSpeed'), distance: 4.6, shoulder: 0.7, strafe: true, dodge: false }) }
    p.pitch = pitch; p.health = health; p.safe = safe; if (v) p.velocity.copy(v)
    p.speedScale = coin.effect('speed')
    suit?.protect(p)
    if (calm) p.onHurt = () => false
    p.onLand = (speed) => { if (calm || speed <= 14.5) return; world.hurtBy = 'fall'; p.hurt((speed - 14.5) * num('fallDamage'), { always: true }) }
    // With others the room says what comes next.
    if (room.together) { hero.first = first; hero.p = p; return }
    p.onDeath = () => ctx.run.end({ title: ENDS[world.hurtBy] ?? 'Your run is over' })
    // A spare life gives room to breathe.
    p.onRevive = () => { for (const m of ctx.mobs.list) if (!m.dead && m.kind !== 'mossback' && herd.fights(m.kind) && m.distance(p.position) < 14) m.remove() }
    hero.first = first; hero.p = p
  }
  const swing = (seconds) => { crew?.().company.swing(); if (hand) hand.swing(seconds); else body.play('slash') }
  /** One line under the middle of the screen, not more often than needed. */
  const tell = (text) => { if (text === warned && note > 0) return; warned = text; note = 2.4; hud.toast(text) }

  /** Digs what the player looks at. Some ores need a better tool. */
  function dig(dt, on) {
    const h = world.aim(num('reach')), tool = bag.held, tier = tierOf(tool), need = h && !calm ? NEEDS[h.name] ?? 0 : 0
    if (on && h && onHeart && h.name.startsWith('heart')) { world.dig(0, num('reach')); onHeart(h, tool); return }
    if (on && h && need > tier) { world.dig(0, num('reach')); tell(`This needs a pick of ${TIERS[need]}`); return }
    if (on && h && !/_sword$/.test(tool ?? '')) { if (h.name === 'old_stone') tell('The old stones do not break'); else if (!calm && !world.yields(h.name, tool)) tell('Without a pick only dust is left') }
    const x = h?.x, y = h?.y, z = h?.z, name = world.dig(on ? dt * (calm ? 8 : num('digSpeed') * power * ctx.run.boost('damage')) : 0, num('reach'))
    if (!name) return
    if (calm) return
    // With others a block is his who had it first. Then crew.js calls dug().
    if (!crew) { dug(name, x, y, z, tool); return }
    if (!SOFT.test(name)) bag.wear()
  }
  /** What a block leaves and what it is worth. */
  function dug(name, x, y, z, tool) {
    spot.copy(world.center(x, y, z))
    if (name === 'wheat' && !onHeart) { drops.pop('seeds', spot); return }
    if (crew) { if (world.yields(name, tool)) for (const i of world.items(name)) drops.pop(i.name, spot, i.count) } else {
      if (world.yields(name, tool)) drops.dug(name)
      if (!SOFT.test(name)) bag.wear()
    }
    if (POINTS.ore[name]) { points.tally.ore++; points.add(POINTS.ore[name], spot); ctx.moment('ore', name); if (name === 'gold_ore') ctx.moment('gold'); if (name === 'opal_ore') ctx.moment('opal') }
    if (name.endsWith('wood')) ctx.moment('wood', name)
    if (name.endsWith('leaves') && ctx.rng.chance(num('appleChance'))) drops.pop('apple', spot)
    if (name === 'tall_grass' && share) drops.pop('seeds', spot)
    if (name === 'tall_grass' && ctx.rng.chance(num('wheatChance'))) drops.pop('wheat', spot)
  }
  /** Torches in the bag give a little light too. In the dark one hint says how to get more. */
  function belt(dt) {
    const any = bag.count('torch') > 0, own = bag.held && world.blocks.has(bag.held) ? world.blocks.of(bag.held).light : 0, l = world.lightAt(p.eye)
    world.carried = Math.max(own, any ? 7 : 0)
    if (gloom < 0) return
    gloom = l.sky < 0.2 && l.block < 0.5 ? gloom + dt : 0
    if (gloom > 2.5) { gloom = -1; tell(any ? 'Take a torch in your hand and put it up' : 'Coal and sticks make torches') }
  }
  function hit(foe) {
    next = ctx.time.now + 1 / num('hitRate')
    swing(0.3)
    const info = bag.held ? bag.info(bag.held) : null, n = (info?.damage ?? 4) * num('hitDamage') * power
    onHit(foe, n); if (info?.uses) bag.wear()
  }
  /** The other button: use the block, eat, or place what is in the hand. */
  function place(again) {
    const name = bag.held, seen = world.aim(num('reach'))?.name
    if (!again && (seen || name === 'boat') && onUse(seen ?? '')) return
    if (!name || again > 0 && !world.blocks.has(name)) return
    const info = bag.info(name)
    if (info.food) { if (bag.eat()) { swing(0.4); audio.play('pickup', { volume: 0.7, pitch: 0.6 }) } else if (!again) tell('You are well already'); return }
    if (!world.blocks.has(name)) { if (!again && !info.damage) tell('This is for making things'); return }
    if (share && name === 'wheat') { tell('Plant seeds instead'); return }
    if (world.build(name, num('reach'))) { swing(0.22); hero.placed++; if (!calm) { bag.take(name); ctx.moment('build', name) } }
  }

  const hero = {
    p: null, first: true, placed: 0, dug, swing, tell, look: gold && !skin ? 'gold' : LOOKS[look],
    get max() { return max },
    grow(n) { max += n; p.maxHealth = max; p.heal(max); fx.heal(p.position) },
    turnView() { stand(!hero.first) },
    /** A creature in reach right in front, else null. Friends like the wolf are never in the way. A block that is nearer goes first when the creature stands aside. */
    foe() { if (calm) return null; const h = world.aimed; return herd.ahead(3.3, 0.36) ?? (h && h.distance < 2.6 ? null : herd.ahead(3.3, 0.7)) },
    update(dt) {
      note -= dt
      suit?.update(body, hand)
      const shooting = bow?.update(dt, hero, !p.dead && input.down('fire'))
      if (p.dead) return
      if (input.pressed('view')) stand(!hero.first)
      const name = bag.held
      if (name !== held) { held = name; if (hand) hand.hold(name); else { world.tool = name; world.carried = name && world.blocks.has(name) ? world.blocks.of(name).light : 0; body.hold(name ? blockTool(name) : null) } }
      if (!calm) belt(dt)
      // Told once, and again after the player has recovered.
      if (weak !== p.health < p.maxHealth * (weak ? 0.5 : 0.25)) { weak = !weak; if (weak) ctx.moment('low-health') }
      const fire = !shooting && input.down('fire'), foe = hero.foe()
      if (fire && foe) { if (ctx.time.now > next) hit(foe) } else if (!hand && fire && ctx.time.now > next) { next = ctx.time.now + 0.42; body.play('slash') }
      hand?.work(fire && !foe)
      dig(dt, fire && !foe)
      if (input.pressed('build')) { place(false); build = 0.34 } else if (input.down('build')) { build -= dt; if (build <= 0) { place(1); build = 0.2 } }
      if (input.pressed('interact')) { const h = world.aim(num('reach')); if (!onUse(h?.name ?? '', true)) swing(0.25) }
    },
  }
  stand(true)
  return hero
}
/** Keys, gamepad and thumb buttons. Six buttons fit on a phone. */
export function bindKeys(input, calm) {
  input.bind('fire', { touch: 'Dig', big: true }).bind('build', { keys: ['Mouse2', 'KeyR'], pad: [6], touch: 'Place' }).bind('jump', { touch: 'Jump' }).bind('interact', { keys: ['KeyE'], pad: [3], touch: 'Use' }).bind('view', { keys: ['KeyV'], pad: [11] })
  if (!calm) input.bind('make', { keys: ['KeyF'], pad: [12], touch: 'Make' })
}
