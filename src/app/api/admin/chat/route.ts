import { z } from 'zod'
import { dropReport } from '@/lib/server/chat-reports'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../../handler'

/** Throws one report away before its 14 days are over. */
export const POST = route({ name: 'admin-chat', auth: 'admin', limits: [{ per: 'wallet', max: 120, every: MINUTE }], body: z.object({ id: z.string().max(40) }) }, ({ body }) => { dropReport(body.id); return { ok: true } })
