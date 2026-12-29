import { RECIPES } from '@ploot/engine'

import { skiff } from './boat.js'
import { coats, tailoring } from './armor.js'
import { archery, bowItems } from './bow.js'

// Things to make. The list of the bag, and the quick button that makes the next
// useful thing with everything it needs on the way: planks, sticks, then the tool.

/** Left out: what has no use in this game. Add your own recipes at the end. */
const NO_USE = /_hoe$|^bucket$|^chest$/
const basic = RECIPES.filter((r) => !NO_USE.test(r.make))
export const recipes = [...basic, ...archery, ...tailoring, { make: 'boat', from: { plank: 5 } }, { make: 'campfire', from: { cobble: 3, coal: 1 } }]
/** Your own things: { ruby: { name: 'Ruby', text: 'Shines.', paint: (p) => p.rect(5, 5, 6, 6, '#e03050') } } */
export const items = { ...bowItems, ...coats, boat: skiff }
export const heartRecipes = [...basic, ...RECIPES.filter((r) => r.make === 'chest')]

/** How good a tool has to be for a block. 0 is the bare hand. */
export const TIERS = ['', 'wood', 'stone', 'copper', 'iron', 'opal']
export const NEEDS = { coal_ore: 1, copper_ore: 2, iron_ore: 2, gold_ore: 4, opal_ore: 4 }
export const tierOf = (tool) => (/_pick$/.test(tool ?? '') ? TIERS.indexOf(tool.split('_')[0]) : 0)

const KINDS = ['plank', 'wood', 'wool'], recipe = (id) => recipes.find((r) => r.make === id)
/** How many the player has, with every kind of plank and wood. */
export function stock(bag, id) { let n = 0; for (const s of bag.slots) if (s && (s.id === id || (KINDS.includes(id) && s.id.endsWith(`_${id}`)))) n += s.count; return n }
/** Wood in the bag, counted in planks. */
export const planks = (bag) => stock(bag, 'plank') + stock(bag, 'wood') * recipe('plank').count
/** How many of a thing a recipe takes. */
export const takes = (make, id) => recipe(make)?.from[id] ?? 0
export const hasTool = (bag, kind, tier) => bag.slots.some((s) => s && s.id.endsWith(`_${kind}`) && TIERS.indexOf(s.id.split('_')[0]) >= tier)

/** The steps to make a thing from what is in the bag, or null. near(station) says if a workbench or furnace stands close. */
export function plan(bag, id, near) {
  const have = {}, steps = [], count = (k) => (have[k] ??= stock(bag, k))
  const get = (k, n) => {
    const r = recipe(k)
    while (count(k) < n) { if (!r || (r.at && !near(r.at))) return false; for (const [i, q] of Object.entries(r.from)) if (!get(i, q)) return false; steps.push(k); have[k] += r.count ?? 1 }
    have[k] -= n
    return true
  }
  const r = recipe(id)
  if (!r || (r.at && !near(r.at))) return null
  for (const [i, q] of Object.entries(r.from)) if (!get(i, q)) return null
  steps.push(id)
  return steps
}
export function makeAll(bag, steps) { for (const s of steps) if (!bag.make(s)) return false; return true }

/** What the quick button offers, the most useful first. */
export function wanted(bag, near, beacons) {
  const list = [], pick = (n) => hasTool(bag, 'pick', n), sword = (n) => hasTool(bag, 'sword', n), need = beacons.next ? beacons.open(beacons.next.id) : [], of = (name) => need.find((n) => n.name === name)?.of ?? 0, coal = of('coal') ? 4 : 1
  // What the next beacon asks for is not turned into swords and axes.
  const spare = (id) => need.every((n) => !takes(id, n.name) || bag.count(n.name) - takes(id, n.name) >= n.of), good = (...ids) => list.push(...ids.filter(spare))
  if (!pick(1)) list.push('wood_pick')
  if (pick(1) && !near('workbench') && !bag.count('workbench')) list.push('workbench')
  if (!pick(2)) list.push('stone_pick')
  if (bag.count('torch') < 4 && bag.count('coal') >= Math.min(2, coal)) list.push('torch')
  if (!pick(4)) list.push('iron_pick')
  if (!sword(1) && pick(1)) good('iron_sword', 'copper_sword', 'stone_sword')
  if (pick(4) && !sword(4)) good('iron_sword')
  if (!hasTool(bag, 'axe', 2) && pick(2)) good('stone_axe')
  if (bag.count('meat') >= 2) list.push('roast')
  if (bag.count('wheat') >= 2) list.push('bread')
  if (bag.count('meat') >= 2 && !near('furnace') && !bag.count('furnace')) list.push('furnace')
  return list
}
