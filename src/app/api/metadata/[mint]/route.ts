import { get, type GameRow } from '@/lib/server/db'
import { fail, json, siteOrigin } from '@/lib/server/http'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../../handler'

/** Metaplex fungible standard. Every coin's on-chain metadata points here. */
export const GET = route({ name: 'metadata', limits: [{ per: 'ip', max: 600, every: MINUTE }] }, ({ params }) => {
  const row = get<GameRow>('SELECT * FROM games WHERE mint = ?', params.mint!)
  if (!row) fail(404, 'not_found', 'There is no coin with this address.')
  const origin = siteOrigin(), off = row.off_at !== null
  const image = `${origin}${off ? '/brand/empty.png' : row.logo}`
  const links = off ? {} : JSON.parse(row.links) as Record<string, string>
  return json({
    name: row.name,
    symbol: row.symbol,
    description: off ? 'This game is no longer on the site it was made on.' : row.description,
    image,
    external_url: `${origin}/g/${row.mint}`,
    attributes: [],
    properties: { category: 'image', files: [{ uri: image, type: off ? 'image/png' : 'image/webp' }] },
    // Not part of the standard, but wallets and token lists read these.
    extensions: { website: links.website ?? `${origin}/g/${row.mint}`, ...(links.x ? { twitter: links.x } : {}), ...(links.telegram ? { telegram: links.telegram } : {}) },
  }, { headers: { 'Cache-Control': 'public, max-age=300', 'Access-Control-Allow-Origin': '*' } })
})
