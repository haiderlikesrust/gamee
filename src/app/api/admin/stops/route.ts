import { z } from 'zod'
import { issueNonce, verifySignIn } from '@/lib/server/auth'
import { fail } from '@/lib/server/http'
import { MINUTE } from '@/lib/server/rate'
import { BY_PAGE, go, payoutsHeld, stop, STOP_INFO, stopped, stoppedByPage, STOPS, stopStates, type StopId } from '@/lib/server/stops'
import { tellChat } from '@/lib/server/here'
import { route } from '../../handler'

const now = () => ({ stops: stopStates(), held: payoutsHeld() })

const names = (what: StopId[]) => what.map((id) => STOP_INFO[id].name.toLowerCase()).join(', ')

/**
 * The same switches as npm run stop and npm run go. They are files, so either side sees what the other did.
 * To stop, being signed in is enough. To go on, the wallet signs for it: {sign: {message, nonce}} comes back first, and the
 * same request with nonce and signature then does it. So a stolen session cannot end a stop.
 */
export const POST = route({ name: 'admin-stops', auth: 'admin', limits: [{ per: 'ip', max: 30, every: MINUTE }], body: z.object({
  what: z.array(z.enum(STOPS)).min(1).max(STOPS.length), on: z.boolean(), nonce: z.string().max(64).optional(), signature: z.string().max(100).optional(),
}) },
  async ({ body, wallet }) => {
    // The rooms hear it with the next question anyway. This way it is at once.
    const chat = async () => { if (body.what.includes('chat')) await tellChat() }
    if (!body.on) {
      for (const id of body.what) stop(id, `${BY_PAGE}, wallet ${wallet},`)
      await chat()
      return now()
    }
    const byHand = body.what.filter((id) => stopped(id) && !stoppedByPage(id))
    if (byHand.length) fail(409, 'by_hand', `This was stopped on the server, so it goes on only there: npm run go -- ${byHand.join(' ')}`)
    const goal = `Lets the site go on with: ${names(body.what)}.`
    if (!body.nonce || !body.signature) return { sign: issueNonce(wallet, goal) }
    verifySignIn(wallet, body.signature, body.nonce, goal)
    for (const id of body.what) go(id)
    await chat()
    return now()
  })
