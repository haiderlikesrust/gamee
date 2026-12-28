import { get, run, type GameRow } from './db'
import { isAdmin } from './env'

// The site's own coin. One row of the database names it by its address, and only a fresh signature of an owner writes that
// row, see register.ts. No name, no picture, no creator and no setting can. It is an ordinary coin that lists show first and
// in gold.

interface Pin { mint: string; game_id: string; by_wallet: string; at: number }
// Read each time and not kept: it is one short row, and the website, its readers and the worker all have to see a change at once.
const pin = () => get<Pin>('SELECT mint, game_id, by_wallet, at FROM platform_coin')

/** For ORDER BY. No coin has an empty address. */
export const platformMint = () => pin()?.mint ?? ''

export const isPlatform = (row: Pick<GameRow, 'mint' | 'status' | 'off_at'>) => row.status === 'live' && row.off_at === null && row.mint !== null && row.mint === platformMint()

/** Only for register.ts, which has the signature. There is one place, so a coin that had it before gives way. */
export const pinCoin = (row: Pick<GameRow, 'id' | 'mint'>, wallet: string) =>
  void run('INSERT OR REPLACE INTO platform_coin(one, mint, game_id, by_wallet, at) VALUES(1,?,?,?,?)', row.mint!, row.id, wallet, Date.now())
/** The coin, its page and its money stay as they are. */
export const unpinCoin = () => void run('DELETE FROM platform_coin')

/** What the owner has to know about it. `why` is a sentence for the admin page and the log. */
export type PlatformState =
  | { is: 'unset' }
  | {
    is: 'works'; mint: string; name: string; symbol: string; logo: string
    /** Who earns its creator fees on pump.fun, or launched it here. */
    creator: string
    /** That wallet is in ADMIN_WALLETS. */
    ours: boolean
    origin: GameRow['origin']; hasGame: boolean; treasury: string; at: number
  }
  | { is: 'broken'; mint: string; name: string; why: string }

export function platformState(): PlatformState {
  const p = pin(), row = p && get<GameRow>('SELECT * FROM games WHERE id = ?', p.game_id)
  if (!p || !row) return { is: 'unset' }
  if (row.off_at !== null) return { is: 'broken', mint: p.mint, name: row.name, why: `${row.name} was taken off the site. Put it back below, or take the pin off.` }
  if (!isPlatform(row)) return { is: 'broken', mint: p.mint, name: row.name, why: `${row.name} is not live.` }
  return {
    is: 'works', mint: p.mint, name: row.name, symbol: row.symbol, logo: row.logo, creator: row.creator, ours: isAdmin(row.creator),
    origin: row.origin, hasGame: row.version_n !== null, treasury: row.treasury, at: p.at,
  }
}

/** One line for the server log when no coin is shown although one was chosen. */
export function platformWarning(): string | null {
  const s = platformState()
  return s.is === 'broken' ? `[platform] No coin is pinned, although ${s.mint} was chosen on the admin page. ${s.why}` : null
}
