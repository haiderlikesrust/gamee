import { describePerks } from '@/lib/rules'
import { COIN_DECIMALS, type GameDetail, type Item, type PlayerState, type Tier } from '@/lib/types'

const UNIT = 10n ** BigInt(COIN_DECIMALS)

/** What an item costs in this tier, in base units, for showing. The server works out what is really paid. */
export const priceIn = (item: Pick<Item, 'price'>, tier: Tier | undefined) => (BigInt(item.price) * UNIT * BigInt(100 - (tier?.perks.discount ?? 0)) + 99n) / 100n

const GOALS = 3

/** What the next coins are good for: the next tiers first, then what the shop sells to this player and they do not have, at their price. coins is in base units. */
export function goalsOf(game: GameDetail, player: PlayerState | null): { name: string; what: string; coins: bigint }[] {
  const balance = player?.balance ?? 0
  const tier = player?.wallet ? player.tier : undefined
  const reached = (id: string) => (game.economy.tiers.find((t) => t.id === id)?.minHold ?? 0) <= balance
  const tiers = game.economy.tiers.filter((t) => t.minHold > balance).map((t) => ({ name: t.name, what: describePerks(t.perks, game), coins: BigInt(t.minHold - balance) * UNIT }))
  const items = game.shop.filter((i) => !i.closed && (!i.tier || reached(i.tier)) && !player?.inventory[i.id])
    .map((i) => ({ name: i.name, what: i.description || 'In the shop', coins: priceIn(i, tier) }))
    .sort((a, b) => (a.coins < b.coins ? -1 : 1))
  return [...tiers.slice(0, items.length ? GOALS - 1 : GOALS), ...items].slice(0, GOALS)
}
