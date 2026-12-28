import bs58 from 'bs58'
import { VersionedTransaction } from '@solana/web3.js'
import { offerMemo, MEMO } from './history'
import { ChainError, createIntent, extendIntent, getIntent, type Intent } from './intents'
import { AMM, FEES, PUMP, errorName, readCreate } from './pump-ix'
import { coinDelta, type TxFacts } from './read'
import type { Rehearsed } from './rehearsal'
import type { GameRef } from './types'

// What both chains agree on: what a request may ask for, what the wallet has to sign for it, and what a transaction must
// have done before it counts.

/** Dollars of trading fees that are worth a transaction. */
export const MIN_CLAIM_USD = 0.5
const U64_MAX = (1n << 64n) - 1n

export const isAmount = (v: bigint) => v > 0n && v <= U64_MAX
export function assertTrade(amountIn: bigint, slippageBps: number) {
  if (!isAmount(amountIn)) throw new ChainError('bad_amount', 'Enter an amount above zero.')
  if (!Number.isInteger(slippageBps) || slippageBps < 0 || slippageBps > 5000) throw new ChainError('bad_slippage', 'Slippage must be between 0% and 50%.')
}

/** People read this when pump.fun wants something of a transaction that this site does not give it yet. */
export const CHANGED = 'pump.fun changed something. Nothing was moved. We are working on it.'
/** Errors of pump.fun about receivers and accounts that a transaction has to name. */
const NAMED = /RemainingAccounts|FeeRecipient|BondingCurveV2|PoolV2|FeeConfigTooShort|FeeTiersEmpty/
/**
 * Whether one of pump.fun's programs refused a transaction for the way it is built: an instruction that is gone (101), another
 * argument (102), an account that does not fit (2000 and more) or is missing (3005), or an error that nobody knew when
 * pump-idl.json was made. Amounts, prices and empty wallets are none of that.
 */
export function changedBy(program: string, code: number): boolean {
  if (![PUMP, AMM, FEES].some((p) => p.toBase58() === program) || Number.isNaN(code)) return false
  const known = errorName(program, code)
  return code >= 6000 ? !known || NAMED.test(known) : [101, 102, 3005].includes(code) || (code >= 2000 && code < 3000)
}

export const MOVING = 'The coin is moving to its open market. This usually takes a moment.'

export const memoFor = (intentId: string) => `${MEMO}${intentId}`
/** A purchase says more after the id, see history.ts. */
export const carries = (memos: string[], intentId: string) => memos.some((m) => m.split(' ')[0] === memoFor(intentId))

/** Throws unless the confirmed transaction did exactly what the intent said. */
export function checkIntent(intent: Pick<Intent, 'id' | 'kind' | 'wallet' | 'data'>, f: TxFacts) {
  const wrong = (why: string) => new ChainError('mismatch', `That transaction does not match this request: ${why}.`)
  const d = intent.data as Record<string, string>
  if (f.failed) throw new ChainError('failed', explain(f.failed, f))
  if (!f.signers.includes(intent.wallet)) throw wrong('it was signed by a different wallet')

  if (intent.kind === 'launch') {
    // The mint is a fresh key that signs once, so it ties the transaction to this launch.
    if (!f.signers.includes(d.mint!)) throw wrong('it launches a different coin')
    const made = f.steps.flatMap((s) => readCreate(s) ?? []).find((c) => c.mint === d.mint)
    if (!made || made.curve !== d.pool) throw wrong('it uses a different pool')
    if (made.creator !== d.treasury) throw wrong('its trading fees would go somewhere else')
    if (made.payer !== intent.wallet || made.name !== d.name || made.symbol !== d.symbol || made.uri !== d.uri) throw wrong('the coin has other details')
    if (BigInt(d.firstBuy!) > 0n && coinDelta(f, intent.wallet, d.mint!) < BigInt(d.minOut!)) throw wrong('the first buy is missing')
    return
  }

  if (!carries(f.memos, intent.id)) throw wrong('it belongs to another request')
  const mine = coinDelta(f, intent.wallet, d.mint!)
  if (intent.kind === 'swap') {
    if (!f.accounts.includes(d.pool!)) throw wrong('it traded somewhere else')
    if (d.side === 'buy' ? mine < BigInt(d.minOut!) : mine !== -BigInt(d.amountIn!)) throw wrong('the amounts are different')
    return
  }
  if (intent.kind === 'purchase') {
    const coin = BigInt(d.coin!)
    if (coin <= 0n || coinDelta(f, d.treasury!, d.mint!) !== coin) throw wrong('the game treasury did not receive the right amount')
    if (mine !== -coin) throw wrong('the coins came from a different wallet')
    return
  }
  throw wrong('unknown request type')
}

/** steps: what the transaction asked for, when it is known. logs: what the RPC said about it. Both tell which program refused. */
export function errorIn(err: unknown, from: { steps?: { program: string }[]; logs?: string[] } = {}): { text: string; code: number; step: number; program: string; name: string | undefined } {
  const text = [typeof err === 'string' ? err : JSON.stringify(err, (_, v) => (typeof v === 'bigint' ? v.toString() : v)) ?? '', ...(from.logs ?? [])].join('\n')
  const hex = /custom program error: 0x([0-9a-f]+)/i.exec(text)?.[1]
  const code = hex ? parseInt(hex, 16) : Number(/"Custom":\s*(\d+)/.exec(text)?.[1] ?? NaN)
  const step = Number(/"InstructionError":\s*\[\s*(\d+)/.exec(text)?.[1] ?? NaN)
  const program = /Program (\w+) failed: custom program error/.exec(text)?.[1] ?? from.steps?.[step]?.program ?? ''
  return { text, code, step, program, name: errorName(program, code) }
}

export function explain(err: unknown, from: Parameters<typeof errorIn>[1] = {}): string {
  const { text, code, program, name } = errorIn(err, from)
  if (changedBy(program, code)) return CHANGED
  if (/slippage|TooMuchSolRequired|TooLittleSolReceived/i.test(name ?? '') || /slippage/i.test(text)) return 'The price moved past your slippage limit, so nothing was traded. Try again.'
  if (name === 'BondingCurveComplete') return `${MOVING} Nothing was traded.`
  if (/InsufficientFundsForRent/i.test(text) || name === 'BuyNotEnoughSolToCoverRent') return 'A wallet in this transaction would be left with too little SOL. Add a little SOL and try again.'
  if ((code === 1 && program !== PUMP.toBase58() && program !== AMM.toBase58()) || /insufficient (lamports|funds)/i.test(text)) return 'There is not enough balance in the wallet for this.'
  if (/BlockhashNotFound|block height exceeded/i.test(text)) return 'This request expired before it was signed. Start again.'
  return `The transaction failed on-chain${name ? ` (${name})` : Number.isNaN(code) ? '' : ` (code ${code})`}. Nothing was moved.`
}

/** What a rehearsal says. steps, programs: what each instruction is for, and the program it asks. */
export function judge(err: unknown, logs: string[], steps: string[], programs: string[]): Rehearsed {
  if (!err) return { ok: true }
  const e = errorIn(err, { logs, steps: programs.map((program) => ({ program })) })
  const changed = changedBy(e.program, e.code)
  if (!changed && (/InsufficientFunds|AccountNotFound|InvalidAccountForFee|insufficient (lamports|funds)/i.test(e.text) || e.name === 'BuyNotEnoughSolToCoverRent' || e.name === 'BuyNotEnoughSolToCoverFees')) return { ok: null, why: 'The keeper wallet has too little SOL to rehearse a trade.' }
  return { ok: false, step: steps[e.step] || 'a transaction', why: e.name ?? (Number.isNaN(e.code) ? JSON.stringify(err).slice(0, 200) : `error ${e.code}`), changed }
}

/**
 * The mint is only known here, so callers can pass "{mint}" (or end the
 * address with a slash) and it is filled in.
 */
export function metadataUriFor(uri: string, mint: string): string {
  const full = uri.includes('{mint}') ? uri.replace('{mint}', mint) : uri.endsWith('/') ? uri + mint : uri
  if (Buffer.byteLength(full) > 200) throw new ChainError('bad_uri', 'The metadata address is longer than Solana allows (200 bytes). Use a shorter SITE_URL.')
  return full
}

/** note may be free text, or the id of an intent the caller already opened for this purchase. */
export function purchaseIntent(ref: GameRef, owner: string, coin: bigint, treasury: string, note: string): string {
  const data = { mint: ref.mint, treasury, coin: coin.toString() }
  const open = getIntent(note)
  if (open) {
    if (open.wallet !== owner || open.kind !== 'purchase' || (open.gameId ?? ref.gameId) !== ref.gameId) throw new ChainError('mismatch', 'That purchase belongs to someone else.')
    extendIntent(open.id, data)
    return open.id
  }
  return createIntent({ kind: 'purchase', gameId: ref.gameId, wallet: owner, ttlMs: 5 * 60_000, data: { ...data, memo: note } })
}

/** What the payment for this intent says after "ploot:". Only the shop's own purchases are for an item. */
export function purchaseMemo(intentId: string): string {
  const { wallet, data } = getIntent(intentId)!
  const item = (data.purchase as { itemId: string } | undefined)?.itemId
  return item ? offerMemo({ id: intentId, mint: String(data.mint), wallet, item, coin: BigInt(String(data.coin)) }) : intentId
}

/** Accepts a signature, or a fully signed transaction in base64 for wallets that sign without sending. */
export function parseSigned(given: string): { signature: string; raw?: Uint8Array; tx?: VersionedTransaction } {
  if (/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(given) && bs58.decode(given).length === 64) return { signature: given }
  let tx: VersionedTransaction
  try {
    tx = VersionedTransaction.deserialize(Buffer.from(given, 'base64'))
  } catch {
    throw new ChainError('bad_signature', 'That is not a transaction signature.')
  }
  if (tx.signatures.some((s) => s.every((b) => b === 0))) throw new ChainError('unsigned', 'The transaction is not fully signed yet. Sign it in your wallet first.')
  return { signature: bs58.encode(tx.signatures[0]!), raw: tx.serialize(), tx }
}
