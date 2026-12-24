import { z } from 'zod'
import { sessionCookie, verifySignIn } from '@/lib/server/auth'
import { json } from '@/lib/server/http'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../../handler'

const body = z.object({ wallet: z.string().max(44), nonce: z.string().max(64), signature: z.string().max(100) })

export const POST = route({ name: 'auth-verify', limits: [{ per: 'ip', max: 240, every: MINUTE }], body }, ({ body: b }) => {
  verifySignIn(b.wallet, b.signature, b.nonce)
  return json({ wallet: b.wallet }, { headers: { 'Set-Cookie': sessionCookie(b.wallet) } })
})
