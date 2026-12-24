import { z } from 'zod'
import { issueNonce, verifySignIn } from '@/lib/server/auth'
import { fail } from '@/lib/server/http'
import { namedGame, offGames, putOn, takeOff } from '@/lib/server/off'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../../handler'

/**
 * Takes one game off the site or puts it back, the same as npm run off. Like with the switches: being signed in is enough to
 * take it off, and the wallet signs to put it back, so a stolen session cannot bring something back that had to go.
 */
export const POST = route({ name: 'admin-games', auth: 'admin', limits: [{ per: 'ip', max: 30, every: MINUTE }], body: z.object({
  game: z.string().trim().min(1).max(200), on: z.boolean(), why: z.string().trim().max(300).optional(), nonce: z.string().max(64).optional(), signature: z.string().max(100).optional(),
}) },
  ({ body, wallet }) => {
    const row = namedGame(body.game)
    if (!row) fail(404, 'not_found', 'There is no game with this address. Copy it from the address bar of its page.')
    if (!body.on) {
      if (!body.why || body.why.length < 3) fail(400, 'no_reason', 'Say why, in a few words. Everybody who opens the page of the coin reads it.')
      if (!takeOff(row, body.why)) fail(409, 'off_already', `${row.name} is off the site already.`)
      return { off: offGames() }
    }
    const goal = `Puts ${row.name} back on the site.`
    if (!body.nonce || !body.signature) return { sign: issueNonce(wallet, goal) }
    verifySignIn(wallet, body.signature, body.nonce, goal)
    putOn(row)
    return { off: offGames() }
  })
