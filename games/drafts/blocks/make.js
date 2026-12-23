import { RECIPES } from '@coinop/engine'

// Things to make. The list of the bag, and the quick button that makes the next
// useful thing with everything it needs on the way: planks, sticks, then the tool.

/** Left out: what has no use in this game. Add your own recipes at the end. */
const NO_USE = /_hoe$|^gold_|^bucket$|^chest$/
export const recipes = [...RECIPES.filter((r) => !NO_USE.test(r.make))]
/** Your own things: { ruby: { name: 'Ruby', text: 'Shines.', paint: (p) => p.rect(5, 5, 6, 6, '#e03050') } } */
export const items = {}

/** How good a tool has to be for a block. 0 is the bare hand. */
export const TIERS = ['', 'wood', 'stone', 'copper', 'iron', 'azure']
export const NEEDS = { coal_ore: 1, copper_ore: 2, iron_ore: 2, gold_ore: 4, azure_ore: 4 }
export const tierOf = (tool) => (/_pick$/.test(tool ?? '') ? TIERS.indexOf(tool.split('_')[0]) : 0)

const KINDS = ['plank', 'wood', 'wool'], recipe = (id) => recipes.find((r) => r.make === id)
/** How many the player has, with every kind of plank and wood. */
export function stock(bag, id) { let n = 0; for (const s of bag.slots) if (s && (s.id === id || (KINDS.includes(id) && s.id.endsWith(`_${id}`)))) n += s.count; return n }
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
  const list = [], pick = (n) => hasTool(bag, 'pick', n), sword = (n) => hasTool(bag, 'sword', n), coal = beacons.next?.need.coal ? 4 : 1
  if (!pick(1)) list.push('wood_pick')
  if (pick(1) && !near('workbench') && !bag.count('workbench')) list.push('workbench')
  if (!pick(2)) list.push('stone_pick')
  if (bag.count('torch') < 4 && bag.count('coal') >= Math.min(2, coal)) list.push('torch')
  if (!pick(4)) list.push('iron_pick')
  if (!sword(1) && pick(1)) list.push('iron_sword', 'copper_sword', 'stone_sword')
  if (pick(4) && !sword(4)) list.push('iron_sword')
  if (!hasTool(bag, 'axe', 2) && pick(2)) list.push('stone_axe')
  if (bag.count('meat') >= 2) list.push('roast')
  if (bag.count('wheat') >= 3) list.push('bread')
  if (bag.count('meat') >= 2 && !near('furnace') && !bag.count('furnace')) list.push('furnace')
  return list
}
