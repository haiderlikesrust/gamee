import { get, type GameRow } from './db'
import { env, isAdmin } from './env'
import { gameByAddress, looksLikeAddress } from './lookup'

// The site's own coin. The setting PLATFORM_MINT names it by its address and nothing else decides: no name, no
// picture and no creator can. It is an ordinary coin that lists show first and in gold.

/** For ORDER BY. No coin has an empty address. */
export const platformMint = () => env().PLATFORM_MINT ?? ''

export const isPlatform = (row: Pick<GameRow, 'mint' | 'status' | 'off_at'>) => row.status === 'live' && row.off_at === null && row.mint !== null && row.mint === platformMint()

/** What the owner has to know about the setting. `why` is a sentence for the admin page and the log. */
export type PlatformState =
  | { is: 'unset' }
  | { is: 'works'; mint: string; name: string; symbol: string; launchedBy: string; /** Launched by a wallet from ADMIN_WALLETS. */ ours: boolean }
  | { is: 'broken'; mint: string; why: string }

export function platformState(): PlatformState {
  const mint = platformMint()
  if (!mint) return { is: 'unset' }
  const broken = (why: string): PlatformState => ({ is: 'broken', mint, why })
  const row = get<GameRow>('SELECT * FROM games WHERE mint = ?', mint)
  if (row && isPlatform(row)) return { is: 'works', mint, name: row.name, symbol: row.symbol, launchedBy: row.creator, ours: isAdmin(row.creator) }
  if (row?.off_at) return broken(`${row.name} was taken off the site. Put it back below, or take the setting out.`)
  if (row) return broken(`${row.name} is not live. Its launch did not finish.`)
  if (!looksLikeAddress(mint)) return broken('This is not the address of a coin. It has 32 to 44 letters and numbers and nothing else.')
  return broken(gameByAddress(mint) ? 'A coin here has the same letters, but some capitals are different. Copy the address from its page again.' : 'No coin with this address was launched on this site.')
}

/** One line for the server log when the setting does not work. */
export function platformWarning(): string | null {
  const s = platformState()
  if (s.is === 'broken') return `[platform] PLATFORM_MINT is set to ${s.mint.slice(0, 60)}, but no coin is pinned. ${s.why}`
  if (s.is === 'works' && !s.ours) return `[platform] ${s.name} (${s.mint}) is pinned as the coin of this site, but ${s.launchedBy} launched it, and that wallet is not in ADMIN_WALLETS.`
  return null
}
