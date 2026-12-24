import { loadout, prepareGuns } from '@ploot/engine'
import manifest from './manifest.json'

// What the player carries. Every gun has its own job; numbers that are left out come
// from GUN_STATS in the engine.

export const GUNS = {
  rifle: { name: 'Carbine', damage: 32, spare: 150 },
  shotgun: { name: 'Pump gun', damage: 15, pellets: 9, spare: 30 },
  marksman: { name: 'Marksman rifle', damage: 74, spare: 50, aimFov: 34 },
  // These lie on the ground next to whoever had them.
  smg: { name: 'Compact gun', damage: 24, spare: 96 }, lmg: { name: 'Machine gun', damage: 34, spare: 200 },
  // What everybody has in the hand when the last one standing wins.
  pistol: { name: 'Pistol', damage: 30, spare: 60 },
}
export const START = ['rifle', 'shotgun', 'marksman']

/** Looks from the shop. The value of a `skin` item picks one, 0 is plain, 1 wears the colours of the game's theme. Gold is the unlock of the highest tier and goes over all of them. */
export const LOOKS = [
  {}, { coat: manifest.theme.accent, coatAmount: 0.75, sleeveColor: manifest.theme.primary }, { coat: '#8a7a5c', coatAmount: 0.75, sleeveColor: '#857555' }, { coat: '#3e4a55', coatAmount: 0.8, sleeveColor: '#3a4550' }, { coat: '#6a3a30', coatAmount: 0.6, sleeveColor: '#4a3a34' },
  { coat: '#c9c8c0', coatAmount: 0.75, sleeveColor: '#b5b4aa' }, { coat: '#2b2b29', coatAmount: 0.9, sleeveColor: '#2a2a28' }, { coat: '#4d5a3c', coatAmount: 0.8, sleeveColor: '#4b553b' }, { coat: '#7d5f86', coatAmount: 0.55, sleeveColor: '#494050' }, { coat: '#b08a3c', coatAmount: 0.5, sleeveColor: '#5a5040' },
]
const GOLD = { coat: '#c49a45', coatAmount: 0.92, wear: 0.15, dust: 0 }

export const prepare = (ctx, kinds = Object.keys(GUNS)) => prepareGuns(ctx, kinds)

/** hit(mob, damage, head) runs after every hit. own: another start than the one of the operation, for versus.js. */
export function createGuns(ctx, hit, own = {}) {
  const { num, coin, input } = ctx, power = () => (own.power ?? num('gunPower')) * coin.effect('damage'), look = () => ({ ...LOOKS[Math.round(coin.bonus('skin')) % LOOKS.length], ...(coin.unlocked('gold') && GOLD) })
  // Gamepad: RB throws, a push on the right stick strikes, Y changes the gun, X reloads and takes things.
  input.bind('ability', { keys: ['KeyG'], pad: [5], touch: 'Grenade' }).bind('special', { keys: ['KeyV', 'KeyF'], pad: [11] }).bind('crouch', { touch: 'Duck' })
  input.bind('next', { pad: [3] }).bind('prev', { pad: [] }).bind('interact', { pad: [2] })
  const guns = loadout(ctx, own.kinds ?? START, {
    damage: power(), head: num('headshot'), spare: num('ammoShare'), grenades: own.grenades ?? num('grenades'), stats: GUNS, all: own.all ?? Object.keys(GUNS),
    look: look(), onHit: hit,
  })
  // What is bought at the field store works at once.
  let worn = JSON.stringify(look())
  ctx.run.own({ dispose: coin.on('change', () => { guns.damage = power(); const now = JSON.stringify(look()); if (now !== worn) { worn = now; guns.dress(look()) } }) })
  return guns
}
