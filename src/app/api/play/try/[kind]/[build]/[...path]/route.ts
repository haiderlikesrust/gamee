import { siteOrigin } from '@/lib/server/http'
import { serveTry } from '@/lib/server/try'
import { route } from '../../../../../handler'

/** A base game without a coin, for /try/<kind>. No limit is counted: all of this is kept in memory like a file in public/. ?room=1: only this version, see serveTry(). */
export const GET = route({ name: 'try', limits: [] }, ({ req, params }) => serveTry(siteOrigin(req), params.kind!, params.build!, params.path as unknown as string[], new URL(req.url).searchParams.get('room') === '1'))
