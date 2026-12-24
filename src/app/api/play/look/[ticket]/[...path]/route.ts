import { siteOrigin } from '@/lib/server/http'
import { serveLook } from '@/lib/server/look'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../../../../handler'

/** A version that only its creator can play. The frame has no cookie, so the ticket in the address says who asks. */
export const GET = route({ name: 'look', limits: [{ per: 'ip', max: 900, every: MINUTE }] }, ({ req, params }) =>
  serveLook(siteOrigin(req), params.ticket!, params.path as unknown as string[], req.headers.get('sec-fetch-dest')))
