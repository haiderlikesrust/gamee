import type { Economy, Group, Item, Perks, PlayerState, Tier } from '../types'
import { all, get, type GameRow } from './db'
import { logError } from './http'
import { COIN_UNIT, coinBalance, economyOf, findGame, utcDay } from './lookup'
import { DAY } from './rate'

// Who somebody is in a game: how many coins they hold, which kinds of player they are, and what they have.

// ---- Tiers and groups --------------------------------------------------------

export function tierFor(economy: Economy, wholeCoins: number): Tier {
  return economy.tiers.findLast((t) => wholeCoins >= t.minHold) ?? economy.tiers[0]!
}

/** The best of every kind. */
export function mergePerks(list: Perks[]): Perks {
  const most = (pick: (p: Perks) => number) => Math.max(...list.map(pick))
  const every = (pick: (p: Perks) => string[]) => [...new Set(list.flatMap(pick))]
  return { scoreMultiplier: most((p) => p.scoreMultiplier), extraLives: most((p) => p.extraLives), discount: most((p) => p.discount), unlocks: every((p) => p.unlocks), items: every((p) => p.items) }
}

const holder = globalThis as unknown as { __plootEarly?: Map<string, number> }
/** When the last early place was taken. That never changes any more, so it is asked once per process. */
const early = (holder.__plootEarly ??= new Map())

function earlyUntil(gameId: string, places: number): number {
  const key = `${gameId}/${places}`
  const known = early.get(key)
  if (known !== undefined) return known
  const last = get<{ at: number }>(
    `SELECT MIN(ended_at) at FROM runs WHERE game_id = ? AND accepted = 1 AND wallet IS NOT NULL GROUP BY wallet ORDER BY at LIMIT 1 OFFSET ?`, gameId, places - 1)
  if (!last) return Infinity
  if (early.size > 5000) early.clear()
  early.set(key, last.at)
  return last.at
}

/** Days of the last 30 on which this wallet finished a run that counts. */
const daysPlayed = (gameId: string, wallet: string, from: number) => all<{ day: number }>(
  `SELECT DISTINCT ended_at / ${DAY} day FROM runs WHERE game_id = ? AND wallet = ? AND ended_at >= ? AND accepted = 1 ORDER BY day DESC`, gameId, wallet, from).map((d) => d.day)

/** How many days in a row this wallet has played, up to and including today. */
export function streakOf(gameId: string, wallet: string, now = Date.now()): number {
  const days = daysPlayed(gameId, wallet, utcDay(now) - 60 * DAY)
  const today = utcDay(now) / DAY
  let n = 0
  while (days[n] === today - n) n++
  return n
}

async function belongs(row: GameRow, { who: w }: Group, wallet: string): Promise<boolean> {
  switch (w.kind) {
    case 'days': return daysPlayed(row.id, wallet, utcDay(Date.now()) - 29 * DAY).length >= w.days
    case 'spent': return BigInt(get<{ n: string }>('SELECT CAST(COALESCE(SUM(CAST(coin AS INTEGER)), 0) AS TEXT) n FROM purchases WHERE game_id = ? AND wallet = ?', row.id, wallet)!.n) >= BigInt(w.coins) * COIN_UNIT
    case 'early': {
      const first = get<{ at: number | null }>('SELECT MIN(ended_at) at FROM runs WHERE game_id = ? AND wallet = ? AND accepted = 1', row.id, wallet)?.at
      return first != null && first <= earlyUntil(row.id, w.first)
    }
    // Rank 0 are coins from rules, which nobody won.
    case 'won': return get<{ n: number }>('SELECT COUNT(*) n FROM rewards WHERE game_id = ? AND wallet = ? AND rank > 0 AND status <> \'back\'', row.id, wallet)!.n >= w.times
    case 'holds': {
      const mint = findGame(w.game)?.mint
      // The other coin must not be able to close this game's page, so without an answer nobody is in the group for now.
      return !!mint && (await coinBalance(wallet, mint).catch((e: unknown) => { logError(`group of ${row.slug}`, e); return 0n })) >= BigInt(w.coins) * COIN_UNIT
    }
    case 'wallets': return w.wallets.includes(wallet)
  }
}

export interface Standing { balance: number; /** The holder tier with the perks of the groups merged in. */ tier: Tier; groups: Group[] }

/** The score boost without the groups whose wallets the creator picked by hand. */
export const fairBoost = (who: Standing, economy: Economy): number =>
  mergePerks([tierFor(economy, who.balance).perks, ...who.groups.filter((g) => g.who.kind !== 'wallets').map((g) => g.perks)]).scoreMultiplier

export async function standingOf(row: GameRow, wallet: string | null, economy = economyOf(row)): Promise<Standing> {
  if (!wallet || !row.mint) return { balance: 0, tier: economy.tiers[0]!, groups: [] }
  const balance = Number((await coinBalance(wallet, row.mint)) / COIN_UNIT)
  const member = await Promise.all(economy.groups.map((g) => belongs(row, g, wallet)))
  const groups = economy.groups.filter((_, i) => member[i])
  const tier = tierFor(economy, balance)
  return { balance, groups, tier: { ...tier, perks: mergePerks([tier.perks, ...groups.map((g) => g.perks)]) } }
}

// ---- What they have ------------------------------------------------------------

/** What a wallet bought or was given for good, minus what it used up. Items kept for good count once. */
export function ownedBy(row: GameRow, wallet: string, economy = economyOf(row)): Record<string, number> {
  const stack = new Set(economy.items.filter((i) => i.kind === 'consumable').map((i) => i.id))
  const owned: Record<string, number> = {}
  for (const p of all<{ item: string; n: number }>(
    `SELECT item_id item, SUM(n) n FROM (
       SELECT item_id, 1 n FROM purchases WHERE game_id = ?1 AND wallet = ?2
       UNION ALL SELECT what, 1 FROM gifts WHERE game_id = ?1 AND wallet = ?2 AND kind = 'item'
       UNION ALL SELECT item_id, -1 FROM item_uses WHERE game_id = ?1 AND wallet = ?2
     ) GROUP BY item_id HAVING SUM(n) > 0`, row.id, wallet)) {
    owned[p.item] = stack.has(p.item) ? p.n : 1
  }
  return owned
}

export const owns = (row: GameRow, wallet: string, item: Pick<Item, 'id'>) => (ownedBy(row, wallet)[item.id] ?? 0) > 0

/** Everything they may use now, with the items their tier and groups lend them. */
export const inventoryOf = (row: GameRow, wallet: string | null, perks: Perks, economy = economyOf(row)): PlayerState['inventory'] =>
  ({ ...Object.fromEntries(perks.items.map((id) => [id, 1])), ...(wallet ? ownedBy(row, wallet, economy) : {}) })

/** Newest first. */
export const badgesOf = (gameId: string, wallet: string) =>
  all<{ what: string }>(`SELECT what FROM gifts WHERE game_id = ? AND wallet = ? AND kind = 'badge' GROUP BY what ORDER BY MAX(id) DESC`, gameId, wallet).map((b) => b.what)
