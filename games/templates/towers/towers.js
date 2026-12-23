// The six posts and their two branches. Numbers only: change them freely.
// A branch step replaces the values it names, everything else stays.
//
// damage per hit, every: seconds between hits, reach: metres, air: can hit kites,
// pierce: share of armour ignored, splash: metres, cost: supplies for each step.

export const TOWERS = [
  {
    id: 'bolt', name: 'Bolt tower', icon: 'bow', cost: 70, color: '#c9b48a', good: 'runners and kites', weak: 'armour',
    base: { damage: 13, every: 0.75, reach: 7.4, air: true },
    a: { name: 'Twin bows', icon: 'bow', text: 'Twice the bolts', good: 'crowds and kites', cost: [75, 130, 230], steps: [{ damage: 13, every: 0.4 }, { damage: 20, every: 0.37, reach: 7.8 }, { damage: 32, every: 0.33, reach: 8.2 }] },
    b: { name: 'Long lance', icon: 'target', text: 'Goes through armour', good: 'armour and bosses', cost: [85, 145, 250], steps: [{ damage: 48, every: 1.5, reach: 9.6, pierce: 0.7 }, { damage: 92, every: 1.45, reach: 10.4, pierce: 0.85 }, { damage: 170, every: 1.4, reach: 11.4, pierce: 1 }] },
  },
  {
    id: 'stone', name: 'Stone thrower', icon: 'stone', cost: 100, color: '#a89c8a', good: 'crowds on the road', weak: 'kites',
    base: { damage: 30, every: 2.1, reach: 8, splash: 1.8 },
    a: { name: 'Fire pots', icon: 'fire', text: 'The road keeps burning', good: 'crowds and lanterns', cost: [90, 155, 270], steps: [{ damage: 30, burn: 16, splash: 2 }, { damage: 46, burn: 32, splash: 2.2 }, { damage: 74, burn: 62, splash: 2.5, reach: 8.8 }] },
    b: { name: 'Quarry sling', icon: 'hammer', text: 'Huge stones that stun', good: 'heaps and shields', cost: [100, 170, 290], steps: [{ damage: 72, every: 2.5, stun: 0.5, splash: 1.8 }, { damage: 130, every: 2.4, stun: 0.7, splash: 2 }, { damage: 230, every: 2.3, stun: 0.9, splash: 2.3 }] },
  },
  {
    id: 'spring', name: 'Cold spring', icon: 'snow', cost: 80, color: '#9cc7d6', good: 'runners', weak: 'low damage',
    base: { damage: 5, every: 0.9, reach: 5.6, slow: 0.62, hold: 1.5, splash: 1.4, air: true },
    a: { name: 'Deep frost', icon: 'snow', text: 'Freezes, and frozen foes take 30% more', good: 'bosses and shields', cost: [85, 140, 230], steps: [{ damage: 16, every: 2.4, freeze: 0.9, brittle: 2, splash: 1.6 }, { damage: 30, every: 2.2, freeze: 1.1, brittle: 2.4, splash: 1.9, reach: 6 }, { damage: 56, every: 2, freeze: 1.3, brittle: 3, splash: 2.2, reach: 6.4 }] },
    b: { name: 'Wide mist', icon: 'drop', text: 'Slows everybody in reach', good: 'whole waves', cost: [80, 130, 215], steps: [{ damage: 5, aura: true, slow: 0.6, reach: 5.6 }, { damage: 9, aura: true, slow: 0.52, reach: 6.2 }, { damage: 16, aura: true, slow: 0.44, reach: 7 }] },
  },
  {
    id: 'ember', name: 'Ember bowl', icon: 'fire', cost: 110, color: '#e08a48', good: 'lanterns, fire stops healing', weak: 'its short reach',
    base: { damage: 10, every: 0.25, reach: 4.2, pierce: 0.4, mute: 3, air: true },
    a: { name: 'White heat', icon: 'sun', text: 'Hotter the longer it burns, melts armour', good: 'bosses and shields', cost: [110, 185, 320], steps: [{ damage: 12, ramp: 2, melt: 3 }, { damage: 19, ramp: 2.4, melt: 5 }, { damage: 32, ramp: 3, melt: 9, reach: 4.6 }] },
    b: { name: 'Fire wheel', icon: 'refresh', text: 'Burns everybody around it', good: 'crowds', cost: [105, 175, 300], steps: [{ damage: 9, wheel: true, reach: 4 }, { damage: 15, wheel: true, reach: 4.3 }, { damage: 26, wheel: true, reach: 4.7 }] },
  },
  {
    id: 'storm', name: 'Storm mast', icon: 'bolt', cost: 150, color: '#b6a2ee', good: 'shields, armour is no help', weak: 'its slow pace',
    base: { damage: 32, every: 1.7, reach: 6.8, chain: 3, pierce: 1, air: true },
    a: { name: 'Long chain', icon: 'bolt', text: 'Jumps from foe to foe', good: 'crowds and kites', cost: [120, 200, 340], steps: [{ damage: 34, chain: 6, every: 1.5 }, { damage: 54, chain: 8, every: 1.4, reach: 7.2 }, { damage: 88, chain: 11, every: 1.3, reach: 7.6 }] },
    b: { name: 'Thunderhead', icon: 'gem', text: 'One great strike', good: 'bosses and heaps', cost: [130, 215, 360], steps: [{ damage: 170, every: 3, chain: 1, stun: 0.4, reach: 7.4 }, { damage: 310, every: 2.9, chain: 1, stun: 0.5, reach: 8 }, { damage: 560, every: 2.8, chain: 1, stun: 0.6, reach: 8.6 }] },
  },
  {
    id: 'drum', name: 'Drum house', icon: 'note', cost: 120, color: '#c9824e', good: 'any group of towers', weak: 'standing alone',
    base: { reach: 5.2, haste: 0.2 },
    a: { name: 'War drum', icon: 'hammer', text: 'Towers in reach also hit harder', good: 'a tight group', cost: [110, 180, 300], steps: [{ haste: 0.22, power: 0.15 }, { haste: 0.26, power: 0.25, reach: 5.6 }, { haste: 0.32, power: 0.4, reach: 6.2 }] },
    b: { name: 'Supply bell', icon: 'box', text: 'Supplies after every wave', good: 'long plans', cost: [100, 150, 220], steps: [{ supplies: 28 }, { supplies: 55, reach: 5.6 }, { supplies: 95, reach: 6 }] },
  },
]
export const towerOf = (id) => TOWERS.find((t) => t.id === id)

/** Plain numbers of a post with a branch and a step, before shop items and drums. */
export function valuesOf(type, branch, step) {
  const v = { every: 1, damage: 0, pierce: 0, splash: 0, ...type.base }
  if (branch) for (let i = 0; i < step; i++) Object.assign(v, type[branch].steps[i])
  return v
}
/** Damage in one second against one foe without armour. */
export const perSecond = (v) => (v.damage / v.every) * (v.ramp ? (1 + v.ramp) / 2 : 1) + (v.burn ?? 0) * 0.6

const n = (x, digits = 0) => String(Number(x.toFixed(digits)))
/** What the player reads before paying. short: for phones, one line on a phone on its side. */
export function describe(type, branch, step, v, short, line) {
  const b = branch ? type[branch] : null
  if (short) {
    const does = v.haste ? `${n(v.haste * 100)}% faster` : `${n(perSecond(v))} a second`, start = `${b ? `${b.name} ${step}. ${b.text}` : type.name}, ${does}, ${n(v.reach, 1)} m`
    if (b) return line ? start : `${start}. Good: ${b.good}`
    return `${start}. Good: ${type.good}. Weak: ${type.weak}`
  }
  const out = [b ? `${b.name}${step > 1 ? ` ${step}` : ''}. ${b.text}` : type.name]
  if (v.haste) out.push(`towers ${n(v.haste * 100)}% faster${v.power ? `, ${n(v.power * 100)}% stronger` : ''}${v.supplies ? `, ${v.supplies} supplies a wave` : ''}`)
  else out.push(`${n(perSecond(v))} damage a second`)
  out.push(`reach ${n(v.reach, 1)} m`)
  return `${out.join(', ')}. Good against ${b?.good ?? type.good}${b ? '' : `. Weak: ${type.weak}`}`.replace('Good against any', 'Good for any').replace('Good against a tight', 'Good for a tight').replace('Good against long', 'Good for long')
}
