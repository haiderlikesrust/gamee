import { isAdmin } from '@/lib/server/env'
import { fail, json } from '@/lib/server/http'
import { productionView } from '@/lib/server/production'
import { MINUTE } from '@/lib/server/rate'
import { createPass } from '@/lib/site-pass'
import { route } from '../handler'

export const dynamic = 'force-dynamic'

/** The cookie that the lock in front of the site gives. Null while the site is not locked. */
const pass = createPass(process.env.SITE_PASSWORD, process.env.SESSION_SECRET)

/**
 * What is still missing in the settings of the site and the worker before it goes into production. Names and sentences, never a
 * value. Before the opening whoever has typed the password of the site may read it, and afterwards only the wallets of the admin page.
 */
export const GET = route({ name: 'production', limits: [{ per: 'ip', max: 60, every: MINUTE }] }, ({ req, wallet }) => {
  if (!isAdmin(wallet) && !pass?.(req.headers.get('cookie') ?? '') && process.env.NODE_ENV !== 'development') fail(401, 'not_admin', 'Only for the owner of this site. Sign in with an admin wallet first.')
  const { headers } = json(null)
  headers.set('Content-Type', 'application/json; charset=utf-8')
  // People open this in a browser, so it has lines.
  return new Response(`${JSON.stringify(productionView(), null, 2)}\n`, { headers })
})
