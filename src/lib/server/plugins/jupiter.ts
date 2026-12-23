import { z } from 'zod'
import { env } from '../env'
import { fail, logError, redact } from '../http'
import { hit, MINUTE, SECOND } from '../rate'
import { NoAnswer } from './packs'

// Jupiter's Swap API V2 (developers.jup.ag/docs/swap, read 2026-12-22): SOL into
// exactly enough USDC for a pack. Mainnet only, there is no test network.
//
// Always exact input, so the most that can leave the wallet is known before it
// signs. /build is not used: it reads an amount of USDC as lamports without a word.

const API = 'https://api.jup.ag/swap/v2'
const SOL = 'So11111111111111111111111111111111111111112'
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const TRIES = 3

async function ask(path: string, init: RequestInit, timeout: number): Promise<{ status: number; data: Record<string, unknown> }> {
  try {
    const res = await fetch(API + path, { ...init, headers: { accept: 'application/json', 'content-type': 'application/json', 'x-api-key': env().JUPITER_API_KEY! }, signal: AbortSignal.timeout(timeout), cache: 'no-store' })
    const data: unknown = await res.json()
    return { status: res.status, data: (typeof data === 'object' && data ? data : {}) as Record<string, unknown> }
  } catch (e) {
    throw new NoAnswer(`${path.split('?')[0]}: ${e instanceof Error ? redact(e.message) : 'no answer'}`)
  }
}

const units = z.string().regex(/^\d{1,19}$/).transform(BigInt)
const orderSchema = z.object({
  inputMint: z.literal(SOL), outputMint: z.literal(USDC), swapMode: z.literal('ExactIn'), inAmount: units, otherAmountThreshold: units,
  transaction: z.string().nullish(), requestId: z.string().min(1).max(100), router: z.string().nullish(),
  signatureFeeLamports: z.number().min(0).nullish(), signatureFeePayer: z.string().nullish(),
  prioritizationFeeLamports: z.number().min(0).nullish(), prioritizationFeePayer: z.string().nullish(),
  rentFeeLamports: z.number().min(0).nullish(), rentFeePayer: z.string().nullish(),
  lastValidBlockHeight: z.union([z.string(), z.number()]).transform(String).nullish(),
  /** Seconds. Market makers only. */
  expireAt: z.coerce.number().nullish(),
  errorCode: z.number().nullish(), errorMessage: z.string().nullish(),
})

export interface SwapOrder {
  base64: string
  /** Who fills it: metis, jupiterz, dflow or okx. */
  router: string | null
  /** Lamports it sells. */
  solIn: bigint
  requestId: string
  lastValidBlockHeight: string | null
  /** After this time the market maker does not sign any more. Null for the other routes. */
  expiresAt: number | null
  /** The most lamports that leave the player's wallet, network fees and account rent included. */
  solMax: bigint
  /** The least USDC base units that arrive. */
  usdcMin: bigint
}

const crowded = () => fail(503, 'busy', 'Many people are swapping right now. Nothing was sent. Try again in a few seconds.')

/** Swaps one wallet may ask for in a minute, whatever order they are for. */
const PER_WALLET = 4
/**
 * One free key allows 60 quotes a minute for the whole site, shared by every process. Half of them are kept
 * for wallets that did not ask in the last minute, so a few that keep asking cannot stop everybody else.
 */
function takeTurn(again: boolean) {
  if (again && hit('jupiter:again', 4, 10 * SECOND) > 0) crowded()
  if (hit('jupiter:order', 8, 10 * SECOND) > 0) crowded()
}

/**
 * A swap that brings at least `need` and sells at most `most`, starting with `first` lamports. The transaction is built for this wallet and lives for about a minute.
 * Nothing moves until the player signs it and execute() sends it. `without` leaves out routers.
 */
export async function swapOrder(wallet: string, need: bigint, first: bigint, most: bigint, without: string[] = []): Promise<SwapOrder> {
  if (hit(`jupiter:wallet:${wallet}`, PER_WALLET, MINUTE) > 0) fail(429, 'busy', 'You asked for several swaps in a row. Nothing was sent. Try again in a minute.')
  const again = hit(`jupiter:seen:${wallet}`, 1, MINUTE) > 0
  let amount = first
  for (let i = 0; i < TRIES && amount <= most; i++) {
    takeTurn(again)
    const { status, data } = await ask(`/order?${new URLSearchParams({ inputMint: SOL, outputMint: USDC, amount: String(amount), taker: wallet, maxSupportedTransactionVersion: '0', ...(without.length && { excludeRouters: without.join(',') }) })}`, {}, 10 * SECOND)
    if (status === 429) crowded()
    // Our key or our plan is wrong. The player cannot do anything about that.
    if (status === 401 || status === 403) throw new Error(`Jupiter refused this site's key (${status}).`)
    if (status !== 200) return noSwap(`${status} ${String(data.error ?? '')}`)
    const o = orderSchema.safeParse(data)
    if (!o.success || o.data.inAmount !== amount) return noSwap(`an order in an unknown form: ${JSON.stringify(data).slice(0, 200)}`)
    const { transaction, otherAmountThreshold: least, errorCode, router } = o.data
    if (!transaction) {
      if (errorCode === 1 || (errorCode === 2 && router !== 'jupiterz')) fail(409, 'low_sol', 'There is not enough SOL in this wallet for the swap. Nothing was sent.')
      return noSwap(`no transaction from ${router}: ${errorCode} ${o.data.errorMessage ?? ''}`)
    }
    if (least >= need) {
      const own = (lamports?: number | null, payer?: string | null) => (lamports && (!payer || payer === wallet) ? BigInt(Math.ceil(lamports)) : 0n)
      const d = o.data
      return {
        base64: transaction, router: router ?? null, solIn: amount, requestId: d.requestId, lastValidBlockHeight: d.lastValidBlockHeight ?? null, expiresAt: d.expireAt ? d.expireAt * 1000 : null, usdcMin: least,
        solMax: amount + own(d.signatureFeeLamports, d.signatureFeePayer) + own(d.prioritizationFeeLamports, d.prioritizationFeePayer) + own(d.rentFeeLamports, d.rentFeePayer),
      }
    }
    if (least === 0n) break
    // Raise it by what was missing plus a tenth of a percent.
    amount = (amount * need * 1001n) / (least * 1000n) + 1n
  }
  return noSwap('too little was guaranteed for a fair amount of SOL')
}

function noSwap(why: string): never {
  logError('jupiter order', redact(why))
  return fail(503, 'no_swap', 'Nobody offers a good swap right now. Nothing was sent. Try again in a moment, or bring your own USDC.')
}

/**
 * Sends the signed swap and returns its transaction id, if Jupiter names one. Sending the same one
 * again is safe: it is one transaction, and it cannot run twice. "Failed" is what Jupiter saw, not
 * proof that nothing happened. The chain and the balance decide.
 */
export async function execute(t: { signed: string; requestId: string; lastValidBlockHeight: string | null }): Promise<string | null> {
  const { status, data } = await ask('/execute', {
    method: 'POST', body: JSON.stringify({ signedTransaction: t.signed, requestId: t.requestId, ...(t.lastValidBlockHeight && { lastValidBlockHeight: t.lastValidBlockHeight }) }),
  }, 40 * SECOND)
  if (data.status !== 'Success') logError('jupiter execute', redact(`${status} ${String(data.status ?? '')} ${String(data.code ?? '')} ${String(data.error ?? '')}`))
  return typeof data.signature === 'string' && data.signature ? data.signature : null
}
