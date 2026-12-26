import { GUN_STATS, loadout, prepareGuns } from '@ploot/engine'
import manifest from './manifest.json'

// The guns of the island, plain, good and rare. Numbers that are left out come from
// GUN_STATS in the engine. value is how much a computer likes to have it, often how
// many of it lie around.

export const GUNS = {
  pistol: { name: 'Pistol', damage: 29, value: 1, often: 18 },
  smg: { name: 'Compact gun', damage: 20, value: 2, often: 24 },
  shotgun: { name: 'Pump gun', damage: 13, pellets: 9, value: 1.9, often: 17 },
  rifle: { name: 'Carbine', damage: 27, value: 2.6, often: 23 },
  marksman: { name: 'Marksman rifle', damage: 60, aimFov: 34, value: 2.3, often: 11 },
  lmg: { name: 'Machine gun', damage: 28, value: 2.7, often: 7 },
}
export const KINDS = Object.keys(GUNS)
/** What a found gun is like. hits, rounds and calm multiply damage, magazine and spread, color is its light on the ground. */
export const GRADES = [
  { name: '', color: '#d5d9dc', hits: 1, rounds: 1, calm: 1 },
  { name: 'Good', color: '#62b4ee', hits: 1.12, rounds: 1.25, calm: 0.82 },
  { name: 'Rare', color: '#f0b54a', hits: 1.26, rounds: 1.5, calm: 0.64 },
]
export const nameOf = (kind, grade) => `${GRADES[grade].name} ${GUNS[kind].name}`.trim()
export const valueOf = (kind, grade) => (GUNS[kind] ? GUNS[kind].value + grade * 0.5 : 0)

const made = new Map()
/** The numbers of one gun in one grade. */
export function statsOf(kind, grade = 0) {
  const key = kind + grade; let s = made.get(key)
  if (!s && GUNS[kind]) {
    const g = GRADES[grade], b = { ...GUN_STATS[kind], ...GUNS[kind] }
    made.set(key, (s = { name: nameOf(kind, grade), damage: b.damage * g.hits, magazine: Math.round(b.magazine * g.rounds), spare: Math.round(b.magazine * g.rounds) * (kind === 'shotgun' ? 6 : kind === 'lmg' ? 3 : 5), spread: b.spread * g.calm, aimSpread: b.aimSpread * (kind === 'shotgun' ? (1 + g.calm) / 2 : g.calm), reload: b.reload, emptyReload: b.emptyReload, aimFov: b.aimFov }))
  }
  return s
}

/** Looks from the shop. The value of a `skin` item picks one, 0 is plain, 1 wears the colours of the game's theme. Gold is the unlock of the highest tier and goes over all of them. */
export const LOOKS = [
  {}, { coat: manifest.theme.accent, coatAmount: 0.75, sleeveColor: manifest.theme.primary }, { coat: '#8a7a5c', coatAmount: 0.75, sleeveColor: '#857555' }, { coat: '#3e4a55', coatAmount: 0.8, sleeveColor: '#3a4550' }, { coat: '#6a3a30', coatAmount: 0.6, sleeveColor: '#4a3a34' },
  { coat: '#c9c8c0', coatAmount: 0.75, sleeveColor: '#b5b4aa' }, { coat: '#2b2b29', coatAmount: 0.9, sleeveColor: '#2a2a28' }, { coat: '#4d5a3c', coatAmount: 0.8, sleeveColor: '#4b553b' }, { coat: '#7d5f86', coatAmount: 0.55, sleeveColor: '#494050' }, { coat: '#b08a3c', coatAmount: 0.5, sleeveColor: '#5a5040' },
]
const GOLD = { coat: '#c49a45', coatAmount: 0.92, wear: 0.15, dust: 0 }

export const prepare = (ctx) => prepareGuns(ctx, [...KINDS, 'knife'])

/** The hands of the player: a knife and room for two guns. hit(mob, damage, head) runs after every hit. */
export function createGuns(ctx, hit) {
  const { num, coin, input } = ctx, power = () => num('gunPower') * coin.effect('damage'), look = () => ({ ...LOOKS[Math.round(coin.bonus('skin')) % LOOKS.length], ...(coin.unlocked('gold') && GOLD) })
  // Gamepad: RB throws, a push on the right stick strikes, Y changes the gun, X takes things and reloads, B treats.
  input.bind('ability', { keys: ['KeyG'], pad: [5], touch: 'Grenade' }).bind('special', { keys: ['KeyV', 'KeyF'], pad: [11] }).bind('crouch', { keys: ['KeyC', 'ControlLeft'], touch: 'Duck' })
  input.bind('next', { pad: [3] }).bind('prev', { pad: [] }).bind('interact', { pad: [2] })
  const guns = loadout(ctx, ['knife'], { damage: power(), head: num('headshot'), grenades: 0, stats: Object.fromEntries(KINDS.map((k) => [k, statsOf(k)])), all: [...KINDS, 'knife'], hardest: GRADES.at(-1).hits, look: look(), onHit: hit })
  // What is bought at a post works at once.
  let worn = JSON.stringify(look())
  ctx.run.own({ dispose: coin.on('change', () => { guns.damage = power(); const now = JSON.stringify(look()); if (now !== worn) { worn = now; guns.dress(look()) } }) })
  return guns
}
/** How good the gun in that slot is, 0 to 2. */
export const gradeOf = (slot) => Number(slot?.note ?? 0)
