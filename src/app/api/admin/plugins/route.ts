import { z } from 'zod'
import { packKeyCheck, siteStates, switchedOff, switchPlugin } from '@/lib/server/plugins/settings'
import { MINUTE } from '@/lib/server/rate'
import { PLUGIN_IDS } from '@/lib/types'
import { route } from '../../handler'

const now = () => ({ plugins: siteStates(), off: switchedOff(), key: packKeyCheck() })

export const GET = route({ name: 'admin-plugins', auth: 'admin', limits: [{ per: 'ip', max: 60, every: MINUTE }] }, now)

/** The off switch. It stops new orders. Paid ones are always finished. */
export const POST = route({ name: 'admin-plugins-switch', auth: 'admin', limits: [{ per: 'ip', max: 30, every: MINUTE }], body: z.object({ plugin: z.enum(PLUGIN_IDS), on: z.boolean() }) },
  ({ body }) => {
    switchPlugin(body.plugin, body.on)
    return now()
  })
