import { randomInt } from 'node:crypto'
import { USDC_DECIMALS, type PackInfo, type PackOdds } from '../../types'
import type { Card } from './packs'

// Packs for demo mode: sample odds and cards that do not exist. Nothing in here
// may look like a real card, so no real name, picture or value.

/** Two per tier, from the least to the most special. Their pictures are in src/components/game/spot-art, so a new name needs one too. */
const CREATURES = [['Moss Golem', 'Pebble Snail'], ['Lantern Moth', 'Teapot Crab'], ['Cloud Ram', 'Thimble Owl'], ['Star Whale', 'Moon Jelly']] as const

/**
 * Chance and value range per tier. The values are multiples of the price. On average a card is worth
 * about 0.88 of it, because a demo that pays out more than it costs would teach players the wrong thing.
 */
const SAMPLE = [['Common', 0.75, 0.4, 0.9], ['Uncommon', 0.2, 0.9, 1.5], ['Rare', 0.04, 1.5, 3], ['Epic', 0.01, 3, 10]] as const

/** Pack codes end in their price, for example pokemon_25. Zero when one does not. */
export const priceIn = (code: string) => Number(/_(\d{1,5})$/.exec(code)?.[1] ?? 0)
const units = (dollars: number) => String(BigInt(dollars) * 10n ** BigInt(USDC_DECIMALS))

export function samplePack(code: string): PackInfo {
  const price = priceIn(code) || 25
  return {
    id: code, name: `Sample pack ${price}`, usdc: units(price),
    odds: SAMPLE.map(([tier, chance, from, to]): PackOdds => ({ tier, chance, from: Math.round(price * from), to: Math.round(price * to) })),
  }
}

/** What is known about a pack without asking its seller: the code and the price in it. */
export const linkedPack = (code: string): PackInfo => ({
  id: code, name: code.split('_').filter(Boolean).map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' '), usdc: units(priceIn(code)), odds: [],
})

/** Draws with exactly the odds that were shown. */
export function drawCard(odds: PackOdds[], roll = randomInt(1_000_000) / 1_000_000): Card {
  let left = roll
  const won = odds.find((o) => (left -= o.chance) < 0) ?? odds[0]!
  const pair = CREATURES[Math.min(odds.indexOf(won), CREATURES.length - 1)]!
  return {
    mint: null, image: null, name: pair[randomInt(pair.length)]!, grade: `Sample grade ${randomInt(7, 11)}`, tier: won.tier, rarity: won.tier,
    valueUsd: randomInt(Math.round(won.from * 100), Math.round(won.to * 100) + 1) / 100,
  }
}
