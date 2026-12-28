import bs58 from 'bs58'
import { ChainError } from './intents'

// Reading finished transactions. web3.js refuses the ones of version 1, which are common on mainnet, and anybody can name one
// of our wallets in such a transaction. So they are asked for and read here, as plain JSON.

export interface Step { program: string; accounts: string[]; data: Buffer }
export interface TxFacts {
  signature: string
  slot: number
  /** Block time in milliseconds. */
  at: number | null
  /** Of a version that did not exist when this was written. Only its balances can be trusted. */
  strange: boolean
  failed: unknown
  signers: string[]
  accounts: string[]
  memos: string[]
  steps: Step[]
  /** What the programs called themselves, in the order in which it happened. outer: which of the steps began it. */
  inner: (Step & { outer: number })[]
  /** Change in every token balance the transaction touched. account: where it is kept. */
  coins: { account: string; owner: string; mint: string; delta: bigint }[]
  lamports: Record<string, bigint>
}

export const MEMO_ADDRESS = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'

interface RawStep { programIdIndex: number; accounts?: number[]; data: string }
interface RawBalance { accountIndex: number; mint: string; owner?: string; uiTokenAmount: { amount: string } }
export interface RawTx {
  slot: number; blockTime?: number | null; version?: number | 'legacy'
  transaction: { signatures: string[]; message: { accountKeys: string[]; header: { numRequiredSignatures: number }; instructions: RawStep[] } }
  meta: {
    err: unknown; preBalances: number[]; postBalances: number[]; preTokenBalances?: RawBalance[] | null; postTokenBalances?: RawBalance[] | null
    innerInstructions?: { index: number; instructions: RawStep[] }[] | null; loadedAddresses?: { writable: string[]; readonly: string[] } | null
  } | null
}

/** The newest version this file understands. */
const NEWEST = 1

export function factsOf(t: RawTx): TxFacts {
  const { message, signatures } = t.transaction, meta = t.meta
  const keys = [...message.accountKeys, ...(meta?.loadedAddresses?.writable ?? []), ...(meta?.loadedAddresses?.readonly ?? [])]
  const lamports: Record<string, bigint> = {}
  keys.forEach((k, i) => { lamports[k] = BigInt(meta?.postBalances[i] ?? 0) - BigInt(meta?.preBalances[i] ?? 0) })
  const coins = new Map<string, TxFacts['coins'][number]>()
  const count = (list: RawBalance[] | null | undefined, sign: bigint) => {
    for (const b of list ?? []) {
      const key = `${b.accountIndex}:${b.mint}:${b.owner ?? ''}`, row = coins.get(key) ?? { account: keys[b.accountIndex] ?? '', owner: b.owner ?? '', mint: b.mint, delta: 0n }
      row.delta += sign * BigInt(b.uiTokenAmount.amount)
      coins.set(key, row)
    }
  }
  count(meta?.preTokenBalances, -1n)
  count(meta?.postTokenBalances, 1n)
  const step = (i: RawStep): Step => ({ program: keys[i.programIdIndex] ?? '', accounts: (i.accounts ?? []).map((n) => keys[n] ?? ''), data: Buffer.from(bs58.decode(i.data)) })
  const strange = typeof t.version === 'number' && t.version > NEWEST
  const steps = strange ? [] : message.instructions.map(step)
  return {
    signature: signatures[0]!, slot: t.slot, at: t.blockTime ? t.blockTime * 1000 : null, strange,
    // No metadata means nothing can be proven, so treat it as failed.
    failed: meta ? meta.err : 'no metadata',
    signers: keys.slice(0, message.header.numRequiredSignatures), accounts: keys,
    memos: steps.filter((s) => s.program === MEMO_ADDRESS).map((s) => s.data.toString('utf8')), steps,
    inner: strange ? [] : [...(meta?.innerInstructions ?? [])].sort((a, b) => a.index - b.index).flatMap((g) => g.instructions.map((i) => ({ ...step(i), outer: g.index }))),
    coins: [...coins.values()], lamports,
  }
}

export const coinDelta = (f: { coins: Omit<TxFacts['coins'][number], 'account'>[] }, owner: string, mint: string) =>
  f.coins.reduce((sum, c) => (c.owner === owner && c.mint === mint ? sum + c.delta : sum), 0n)

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
/** What an RPC says about a transaction that is newer than what was asked for. */
const TOO_NEW = -32015

/** The address of an RPC can carry its key, so no error in here names it. */
export function transactionReader(endpoint: string) {
  async function ask(signature: string, newest: number): Promise<RawTx | null | 'too new'> {
    for (let i = 1; ; i++) {
      const res = await fetch(endpoint, {
        method: 'POST', headers: { 'content-type': 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(20_000),
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getTransaction', params: [signature, { encoding: 'json', commitment: 'confirmed', maxSupportedTransactionVersion: newest }] }),
      }).catch(() => null)
      if (res?.ok) {
        const answer = (await res.json()) as { result?: RawTx | null; error?: { code: number; message: string } }
        if (!answer.error) return answer.result ?? null
        if (answer.error.code === TOO_NEW) return 'too new'
        if (i === 4) throw new Error(`The RPC could not read a transaction: ${answer.error.message}`)
      } else if (i === 4) throw new Error(`The RPC did not answer${res ? ` (status ${res.status})` : ''}.`)
      await sleep(500 * 2 ** i)
    }
  }
  /** Null while the chain does not know it. */
  return async (signature: string): Promise<TxFacts | null> => {
    const t = await ask(signature, NEWEST)
    if (t !== 'too new') return t && factsOf(t)
    // Later versions may be built in another way, but what an account had before and after is told the same.
    const later = await ask(signature, 255)
    if (later === 'too new') throw new ChainError('unknown_version', 'A transaction is of a kind that this version of the site cannot read yet.')
    return later && factsOf(later)
  }
}
