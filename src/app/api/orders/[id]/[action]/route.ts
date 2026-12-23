import { z } from 'zod'
import { countryOf } from '@/lib/server/env'
import { fail, json, readJson, parse } from '@/lib/server/http'
import { cardsFor, closeOrder, consent, markSeen, orderSigned, prepareOrder } from '@/lib/server/plugins'
import { NewOffer, view } from '@/lib/server/plugins/orders'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../../../handler'

/** A Solana transaction has at most 1232 bytes, which is 1644 characters in base64. */
const signedSchema = z.object({ intent: z.string().min(1).max(40), tx: z.string().min(1).max(2000) })

/**
 * consent, close, seen: {order}. swap, pay: {signable}. signed: {order}, after the wallet signed.
 * seen: the player has seen the card or the refund, so it is not shown again.
 * cards: {cards, complete}, the genuine ones in the wallet by name, in link mode.
 * When price or odds moved, swap and pay answer 409 "changed" and carry the order with the new numbers.
 */
export const POST = route({ name: 'order-action', auth: 'wallet', limits: [{ per: 'ip', max: 90, every: MINUTE }, { per: 'wallet', max: 40, every: MINUTE }] },
  async ({ req, params, wallet }) => {
    const id = params.id!
    const country = countryOf(req.headers)
    switch (params.action) {
      case 'consent': return { order: consent(id, wallet, country) }
      case 'close': return { order: await closeOrder(id, wallet) }
      case 'seen': return { order: markSeen(id, wallet) }
      case 'cards': return await cardsFor(id, wallet)
      case 'swap':
      case 'pay':
        try {
          return { signable: await prepareOrder(id, wallet, params.action, country) }
        } catch (e) {
          if (!(e instanceof NewOffer)) throw e
          return json({ error: e.message, code: e.code, order: view(e.order) }, { status: e.status })
        }
      case 'signed': {
        const b = parse(signedSchema, await readJson(req, 4096))
        return { order: await orderSigned(id, wallet, b.intent, b.tx, country) }
      }
      default: return fail(404, 'not_found', 'There is nothing here.')
    }
  })
