import { liveGame } from '@/lib/server/games'
import { readJson } from '@/lib/server/http'
import { updatePlugins } from '@/lib/server/plugins/settings'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../../../handler'

/** Replaces what the creator switched on. The body is Plugins itself, and an empty object switches everything off. */
export const PUT = route({ name: 'plugins', auth: 'wallet', limits: [{ per: 'wallet', max: 20, every: MINUTE }] },
  async ({ req, params, wallet }) => ({ plugins: updatePlugins(liveGame(params.slug!), wallet, await readJson(req)) }))
