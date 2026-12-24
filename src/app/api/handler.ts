import type { z } from 'zod'
import { sessionWallet } from '@/lib/server/auth'
import { ChainError } from '@/lib/server/chain/intents'
import { env, isAdmin } from '@/lib/server/env'
import { checkOrigin, clientIp, fail, HttpError, json, logError, parse, readJson } from '@/lib/server/http'
import { limit } from '@/lib/server/rate'
import { share } from '@/lib/share'

/**
 * Requests allowed per window, counted per address, per wallet, or for the whole site. Behind one address there can be a whole
 * school or half a phone company, so that limit is meant for programs. What one person may do is counted by wallet.
 */
export interface Limit { per: 'ip' | 'wallet' | 'site'; max: number; every: number }

interface Options<W, B, Q> {
  /** Names the rate limit counters and the log lines. */
  name: string
  limits: Limit[]
  auth?: W
  body?: z.ZodType<B>
  query?: z.ZodType<Q>
  /** For so many seconds the answer is the same for everybody who is not signed in, so one is made for all of them. See lib/share.ts. */
  same?: number
}

interface Context<W, B, Q> {
  req: Request
  params: Record<string, string>
  wallet: W extends 'wallet' | 'admin' ? string : string | null
  body: B
  query: Q
}

/** Chain answers that may still turn out fine. A 5xx tells the page to ask again instead of starting a second payment. */
const UNDECIDED = new Set(['pending', 'busy', 'no_price', 'not_ready'])

/** Wraps every route: origin check, rate limits, sign-in, validation, and errors as `{error, code}`. */
export function route<W extends 'wallet' | 'admin' | undefined = undefined, B = undefined, Q = undefined>(
  options: Options<W, B, Q>,
  fn: (c: Context<W, B, Q>) => unknown,
) {
  // Next checks this second parameter per route, so it has to accept any params shape.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return async (req: Request, { params }: { params: Promise<any> }): Promise<Response> => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') checkOrigin(req)
      // With a pretend chain and a scripted builder nothing costs money, and everyone testing shares one address.
      const ease = env().CHAIN_MODE === 'demo' && env().AI_MODE === 'demo' ? 10 : 1
      const spend = (per: Limit['per'], who: string) => {
        for (const l of options.limits) if (l.per === per) limit(`${options.name}:${l.every}:${per}:${who}`, l.max * ease, l.every)
      }
      spend('ip', clientIp(req))
      const wallet = sessionWallet(req)
      if (options.auth && !wallet) fail(401, 'signed_out', 'Connect your wallet and sign in first.')
      if (options.auth === 'admin' && !isAdmin(wallet)) fail(403, 'not_admin', 'This page is only for Ploot admins.')
      if (wallet) spend('wallet', wallet)
      const query = options.query ? parse(options.query, Object.fromEntries(new URL(req.url).searchParams)) : undefined
      const body = options.body ? parse(options.body, await readJson(req)) : undefined
      // Last, so malformed requests cannot use up an allowance everybody shares.
      spend('site', 'all')
      const out = await fn({ req, params: await params, wallet, body, query } as Context<W, B, Q>)
      if (out instanceof Response) return out
      return json(out, options.same && !wallet ? { headers: share(options.same) } : {})
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message, code: e.code }, { status: e.status, headers: e.headers })
      // The chain layer writes its own sentences for people.
      if (e instanceof ChainError) return json({ error: e.message, code: e.code }, { status: UNDECIDED.has(e.code) ? 503 : 409 })
      logError(options.name, e)
      return json({ error: 'Something went wrong on our side. Try again in a moment.', code: 'internal' }, { status: 500 })
    }
  }
}
