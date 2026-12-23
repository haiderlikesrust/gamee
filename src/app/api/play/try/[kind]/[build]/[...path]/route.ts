import { siteOrigin } from '@/lib/server/http'
import { serveTry } from '@/lib/server/try'
import { route } from '../../../../../handler'

/** A base game without a coin, for /try/<kind>. No limit is counted: that would be a row in the database, and all of this is kept in memory like a file in public/. */
export const GET = route({ name: 'try', limits: [] }, ({ req, params }) => serveTry(siteOrigin(req), params.kind!, params.build!, params.path as unknown as string[]))
