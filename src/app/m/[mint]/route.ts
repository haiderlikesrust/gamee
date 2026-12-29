import { route } from '@/app/api/handler'
import { get, type GameRow } from '@/lib/server/db'
import { fail, json, siteOrigin } from '@/lib/server/http'
import { MINUTE } from '@/lib/server/rate'

/**
 * What a coin says about itself. Every coin's account on the chain points here for good, so this address must never change.
 * It is this short because a launch has to fit in one transaction, and the address is part of it.
 * pump.fun reads the words on top, wallets and token lists read properties and extensions.
 */
export const GET = route({ name: 'metadata', limits: [{ per: 'ip', max: 600, every: MINUTE }] }, ({ params }) => {
  const row = get<GameRow>('SELECT * FROM games WHERE mint = ?', params.mint!)
  if (!row) fail(404, 'not_found', 'There is no coin with this address.')
  const origin = siteOrigin(), off = row.off_at !== null, page = `${origin}/g/${row.mint}`
  const image = `${origin}${off ? '/brand/empty.png' : row.logo}`
  const links = off ? {} : JSON.parse(row.links) as Record<string, string>
  const places = { website: links.website ?? page, ...(links.x ? { twitter: links.x } : {}), ...(links.telegram ? { telegram: links.telegram } : {}) }
  return json({
    name: row.name,
    symbol: row.symbol,
    description: off ? 'This game is no longer on the site it was made on.' : row.description,
    image, showName: true, createdOn: origin, ...places,
    external_url: page,
    attributes: [],
    properties: { category: 'image', files: [{ uri: image, type: off ? 'image/png' : 'image/webp' }] },
    extensions: places,
  }, { headers: { 'Cache-Control': 'public, max-age=300', 'Access-Control-Allow-Origin': '*' } })
})
