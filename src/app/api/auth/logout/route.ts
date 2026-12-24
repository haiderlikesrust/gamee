import { clearedCookie, endSessions } from '@/lib/server/auth'
import { json } from '@/lib/server/http'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../../handler'

export const POST = route({ name: 'auth-logout', limits: [{ per: 'ip', max: 30, every: MINUTE }] }, ({ wallet }) => {
  endSessions(wallet)
  return json({ ok: true }, { headers: { 'Set-Cookie': clearedCookie() } })
})
