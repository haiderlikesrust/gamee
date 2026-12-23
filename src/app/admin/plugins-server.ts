import { all, get, type PluginOrderRow } from '@/lib/server/db'
import { env, pluginStates } from '@/lib/server/env'
import type { Shown } from '@/lib/server/plugins/orders'
import { OPEN_WITHIN } from '@/lib/server/plugins/packs'
import { packKeyCheck, switchedOff } from '@/lib/server/plugins/settings'
import { DAY, MINUTE } from '@/lib/server/rate'
import { PLUGIN_IDS, type PluginId } from '@/lib/types'
import type { Need, PluginView } from './plugins'

/** A step that takes longer than this is worth a look. Most are done within a minute. */
const SLOW = 10 * MINUTE

/** env.ts has the last word on what counts as an approval. This only says whether one with a day is there. */
const dated = (note: string | undefined) => !!note && /\b20\d\d-\d\d-\d\d\b/.test(note)

/** What each plugin needs before it works with real money. Names of settings only, never what is in them. */
function needs(): Record<PluginId, Need[]> {
  const e = env()
  const real = e.CHAIN_MODE === 'mainnet'
  const packsLive = real && e.COLLECTOR_CRYPT_MODE === 'live'
  return {
    'collector-crypt': [
      { done: dated(e.COLLECTOR_CRYPT_APPROVAL), what: 'Written approval from Collector Crypt', how: 'COLLECTOR_CRYPT_APPROVAL: who agreed, and the day' },
      packKeyCheck()?.ok === false
        ? { done: false, what: 'A key that works', how: 'They refused the one in COLLECTOR_CRYPT_API_KEY' }
        : { done: !!e.COLLECTOR_CRYPT_API_KEY, what: 'Their key', how: 'COLLECTOR_CRYPT_API_KEY' },
      { done: !!e.COUNTRY_HEADER, what: 'A country for every visitor', how: 'COUNTRY_HEADER: the header your proxy sets' },
      { done: real, what: 'Real coins on this site', how: 'CHAIN_MODE=mainnet' },
      { done: e.COLLECTOR_CRYPT_MODE === 'live', what: 'The switch to live', how: 'COLLECTOR_CRYPT_MODE=live' },
    ],
    jupiter: [
      { done: dated(e.JUPITER_APPROVAL), what: 'A written answer from Jupiter', how: 'JUPITER_APPROVAL: who agreed, and the day' },
      { done: !!e.JUPITER_API_KEY, what: 'Their key', how: 'JUPITER_API_KEY' },
      { done: packsLive, what: 'Live card packs', how: 'See Collector Crypt' },
    ],
  }
}

/** Only runs for admins. The page re-renders on a timer, so this stays current. */
export function pluginView(): PluginView {
  const now = Date.now()
  // Without the off switch, so the card still says what the plugin would do.
  const states = pluginStates()
  const off = switchedOff()
  const missing = needs()
  // The same 24 hours the limit counts. Only a payment sets deadline_at. One that was sent back was still paid for.
  const day = get<{ packs: number; usdc: number; players: number }>(
    `SELECT COUNT(*) packs, COALESCE(SUM(CAST(usdc AS INTEGER)), 0) usdc, COUNT(DISTINCT wallet) players FROM plugin_orders
     WHERE status IN ('paid','opened','refund_due','refunded') AND deadline_at > ?`, now - DAY + OPEN_WITHIN)!
  const going = get<{ n: number }>(`SELECT COUNT(*) n FROM plugin_orders WHERE status IN ('swapping','paying','paid')`)!.n
  const rows = all<PluginOrderRow & { slug: string; game: string; since: number }>(
    `SELECT * FROM (
       SELECT o.*, g.slug, g.name game, CASE WHEN o.status IN ('paid','refund_due') THEN COALESCE(o.deadline_at - ?, o.created_at) WHEN o.status = 'opened' THEN json_extract(o.result, '$.openedAt') ELSE COALESCE(i.created_at, o.created_at) END since
       FROM plugin_orders o JOIN games g ON g.id = o.game_id LEFT JOIN intents i ON i.id = o.intent
       WHERE o.status IN ('swapping','paying','paid','refund_due') OR (o.status = 'opened' AND o.mode = 'live' AND json_extract(o.result, '$.arrived') = 0))
     WHERE status = 'refund_due' OR since < ? ORDER BY status = 'refund_due' DESC, since LIMIT 40`, OPEN_WITHIN, now - SLOW)
  return {
    // Packs first, because the swap is only there for them.
    plugins: PLUGIN_IDS.toReversed().map((id) => ({ id, state: states[id], stopped: off[id] !== undefined, needs: missing[id] })),
    limits: { packs: env().PACKS_PER_DAY, usd: env().PACK_USD_PER_DAY, countries: env().BLOCKED_COUNTRIES.length },
    day: { packs: day.packs, usdc: String(day.usdc), players: day.players, going },
    attention: rows.map((o) => ({
      id: o.id, slug: o.slug, game: o.game, wallet: o.wallet, mode: o.mode, status: o.status, usdc: o.usdc, memo: o.memo, error: o.error, at: o.since,
      pack: (JSON.parse(o.shown) as Shown).pack.name,
    })),
  }
}
