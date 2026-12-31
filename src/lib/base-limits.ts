// What one of our games cannot take although every other one can. The pages do not offer it, and the server does not accept it.

import type { Perks, Without } from './types'

/** They need the keys of a computer or a gamepad. Whoever opens one with only fingers sees that before anything of the game is loaded, see components/computer-only.tsx. */
const COMPUTER_ONLY: readonly string[] = ['motorsport', 'gunrace', 'boatrace', 'planerace', 'bikerace', 'hunt']
/** They sell nothing yet: every car, boat, plane and bike drives the same, every hunter has the same rifle, and looks to buy come later. An item would be paid for and do nothing. */
const NO_SHOP: readonly string[] = ['motorsport', 'gunrace', 'boatrace', 'planerace', 'bikerace', 'hunt']
/** They end by themselves, and a limit of minutes would stop everybody before the finish. */
const OWN_END: readonly string[] = ['motorsport', 'gunrace', 'boatrace', 'planerace', 'bikerace', 'hunt']

const has = (list: readonly string[], template: string | null | undefined) => !!template && list.includes(template)
export const needsComputer = (template?: string | null) => has(COMPUTER_ONLY, template)
export const sellsNothing = (template?: string | null) => has(NO_SHOP, template)
export const endsItself = (template?: string | null) => has(OWN_END, template)

export const COMPUTER_LINE = 'This game is played on a computer, with a keyboard or a gamepad. On a phone people can see your coin, the chart and the rules, and a card tells them that they need a computer to play.'
export const NO_SHOP_LINE = 'This game sells nothing yet. Everybody drives the same car, so nobody can buy a better one.'

/** The perks of a tier or a group without what this game does not have. One that is left with nothing gives a little more score instead. */
export function fitPerks(p: Perks, template: string | null | undefined, without: readonly Without[] = []): Perks {
  const next = { ...p, ...(without.includes('life') && { extraLives: 0 }), ...(sellsNothing(template) && { discount: 0, items: [] }) }
  return next.scoreMultiplier === 1 && !next.extraLives && !next.discount && !next.unlocks.length && !next.items.length && (p.extraLives || p.discount) ? { ...next, scoreMultiplier: 1.1 } : next
}
