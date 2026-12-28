import { z } from 'zod'
import { issueNonce, verifySignIn } from '@/lib/server/auth'
import { plain } from '@/lib/server/foreign-picture'
import { platformState } from '@/lib/server/platform'
import { MINUTE } from '@/lib/server/rate'
import { lookUp, readyForGame, readyToPin, readyToUnpin } from '@/lib/server/register'
import { draftSchema } from '@/lib/types'
import { route } from '../../handler'

const signed = { nonce: z.string().max(64).optional(), signature: z.string().max(100).optional() }
const address = z.string().trim().min(1).max(400), link = z.string().max(200).optional()

/**
 * The site's own coin. Being signed in is enough to look at one. Whatever changes something is signed by the wallet, in a
 * message with the whole address of the coin: {sign: {message, nonce}} comes back first, and the same request with nonce
 * and signature then does it. So a stolen session cannot put another coin in front of everybody.
 */
export const POST = route({ name: 'admin-platform', auth: 'admin', limits: [{ per: 'ip', max: 30, every: MINUTE }, { per: 'wallet', max: 20, every: MINUTE }], body: z.discriminatedUnion('do', [
  z.object({ do: z.literal('look'), mint: address }),
  z.object({ do: z.literal('pin'), mint: address, logo: z.string().max(200).optional(), description: z.string().max(500).optional(), links: z.object({ x: link, telegram: link, website: link }).optional(), ...signed }),
  z.object({ do: z.literal('unpin'), mint: address, ...signed }),
  z.object({ do: z.literal('game'), mint: address, prompt: draftSchema.shape.prompt, start: draftSchema.shape.start, ...signed }),
]) },
  async ({ body, wallet }) => {
    if (body.do === 'look') return { coin: await lookUp(body.mint) }
    const { mint, go } = body.do === 'pin' ? await readyToPin(body, wallet) : body.do === 'game' ? await readyForGame(body.mint, { prompt: body.prompt, start: body.start }, wallet) : readyToUnpin(body.mint)
    const goal = body.do === 'pin' ? `Makes ${mint} the own coin of this site.`
      : body.do === 'unpin' ? `Takes the place of the own coin of this site away from ${mint}.`
        : `Gives ${mint}, the own coin of this site, this game: ${plain(body.prompt, 300)}`
    if (!body.nonce || !body.signature) return { sign: issueNonce(wallet, goal) }
    verifySignIn(wallet, body.signature, body.nonce, goal)
    await go()
    console.log(`[platform] ${wallet} signed: ${goal}`)
    return { platform: platformState() }
  })
