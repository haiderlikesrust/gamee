import { createHash } from 'node:crypto'
import {
  AddressLookupTableAccount, PublicKey, VersionedMessage, VersionedTransaction, type Connection, type VersionedTransactionResponse,
} from '@solana/web3.js'
import { ASSOCIATED_TOKEN_PROGRAM_ID, AccountLayout, NATIVE_MINT, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from '@solana/spl-token'
import bs58 from 'bs58'
import nacl from 'tweetnacl'
import { all, tx as dbTx } from '../db'
import { CARD_COLLECTIONS, type Card, type CardList, type ForeignMoves, type ForeignPromise, type ForeignRequest, type ForeignState, type PackNetwork, type Received, type SwapEstimate } from './index'
import { ChainError, closeIntent, createIntent, extendIntent, getIntent, type Intent } from './intents'
import { isAddress } from './keys'
import { coinDelta, factsOf } from './meteora'
import { PLUGIN_INTENTS, STILL_OPEN } from './types'

// Transactions that another company built and a player pays with: a swap by
// Jupiter, a pack by Collector Crypt. Nothing here trusts what those servers
// say. Every program, amount and receiver is read from the bytes themselves,
// then our own rehearsal on the chain has to show the same thing. The wallet
// only signs. We keep the signed bytes before anything is sent, so the same
// payment can be sent again but never made twice.

const SYSTEM = '11111111111111111111111111111111'
const BUDGET = 'ComputeBudget111111111111111111111111111111'
const TABLES = 'AddressLookupTab1e1111111111111111111111111'
const MEMO = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'
const TOKEN = TOKEN_PROGRAM_ID.toBase58()
const TOKEN_2022 = TOKEN_2022_PROGRAM_ID.toBase58()
const ACCOUNTS = ASSOCIATED_TOKEN_PROGRAM_ID.toBase58()
const WSOL = NATIVE_MINT.toBase58()

const TX_LIMIT = 1232
/** The most a network fee may cost the player. Real ones on 2026-12-22: packs 0.0000116 SOL, swaps up to 0.0012 SOL. */
const MAX_FEE = { pay: 2_000_000n, swap: 5_000_000n }
/** After this the wallet's answer is not taken any more. Far longer than a transaction lives. */
const SIGN_MS = 120_000
/** Room for a network node that is a little behind the one that built the transaction. */
const SPARE_BLOCKS = 20
/** How far back a payment without an answer still matters. Far longer than one can land. */
const UNANSWERED_MS = 3 * 60 * 60_000
/** One look at a wallet's list: how many entries it asks for, and how many of them it reads. */
const LIST = 1000
const READS = 60
/** No transaction lands later than this after it was prepared. A blockhash lives for about 90 seconds. */
const LANDS_WITHIN = 10 * 60
const RAN_OUT = 'This offer ran out before you signed. Nothing was sent. Ask for a new one.'

const amount = (n: bigint, decimals: number) => (Number(n) / 10 ** decimals).toLocaleString('en-US', { maximumFractionDigits: decimals })
const sol = (n: bigint) => `${amount(n, 9)} SOL`
const usdc = (n: bigint) => `${amount(n, 6)} USDC`
/** unsafe: it does something it must not. unknown: it may be fine, but we cannot tell. Both are refused. */
const refuse = (why: string, code: 'unsafe' | 'unknown' = 'unsafe') => new ChainError(code, `We stopped this before it reached your wallet: ${why}.`)
const same = (a: Uint8Array, b: Uint8Array) => Buffer.compare(a, b) === 0
export const usdcAccount = (owner: string, mint: string) => getAssociatedTokenAddressSync(new PublicKey(mint), new PublicKey(owner), true).toBase58()

// ---- Swap estimate ---------------------------------------------------------------

/** What SOL brings at the market price, less the 0.02% that Jupiter keeps. */
export const usdcFor = (lamports: bigint, solUsd: number) => (lamports * BigInt(Math.round(solUsd * 1e6)) * 9998n) / (1_000_000_000n * 10_000n)

/** SOL to sell for at least this much USDC, with half a percent of room. extra: account rent and network fees. */
export function swapEstimate(need: bigint, solUsd: number, extra: bigint): SwapEstimate {
  if (need <= 0n) throw new ChainError('bad_amount', 'No swap is needed.')
  const solIn = (need * 1005n * 1_000_000_000n) / (1000n * BigInt(Math.round(solUsd * 1e6))) + 1n
  return { solIn, solMax: solIn + extra, usdcOut: usdcFor(solIn, solUsd), usdcMin: need }
}

// ---- Reading the bytes -------------------------------------------------------------

interface Instruction { program: string; accounts: string[]; data: Buffer }

interface Parts { signatures: Buffer[]; message: Buffer }

function split(raw: Buffer): Parts {
  const count = raw[0] ?? 0
  // One byte is enough for every transaction that fits, so a longer spelling of the same number is not accepted.
  if (count < 1 || count > 12 || raw.length > TX_LIMIT || raw.length < 1 + count * 64 + 100) throw refuse('it is not a complete Solana transaction')
  return { signatures: Array.from({ length: count }, (_, i) => raw.subarray(1 + i * 64, 65 + i * 64)), message: raw.subarray(1 + count * 64) }
}

function readMessage({ signatures, message }: Parts) {
  const first = message[0]!
  const version = first & 0x80 ? first & 0x7f : 'legacy'
  if (version !== 'legacy' && version !== 0) throw refuse('it uses a new kind of transaction that this site cannot check yet', 'unknown')
  let m: VersionedMessage
  try {
    m = VersionedMessage.deserialize(message)
  } catch {
    throw refuse('it cannot be read')
  }
  // web3.js is more forgiving than the network. If writing it back gives other bytes, we did not read what will run.
  if (!same(m.serialize(), message) || m.header.numRequiredSignatures !== signatures.length) throw refuse('it is written in an unusual way')
  return m
}

/** The address tables a transaction needs. Their contents have to come from the chain, never from the sender. */
export const tablesOf = (raw: Buffer): string[] => readMessage(split(raw)).addressTableLookups.map((t) => t.accountKey.toBase58())

export interface Checked {
  message: Buffer
  signatures: Buffer[]
  signers: string[]
  /** Every account it may change. */
  writable: string[]
  blockhash: string
  /** Highest network fee, in lamports, when the player pays it. 0 when somebody else does. */
  fee: bigint
}

function open(raw: Buffer, tables: AddressLookupTableAccount[]) {
  const parts = split(raw)
  const m = readMessage(parts)
  const fixed = m.staticAccountKeys.map((k) => k.toBase58())
  const loaded = { writable: [] as string[], readonly: [] as string[] }
  for (const t of m.addressTableLookups) {
    const table = tables.find((x) => x.key.equals(t.accountKey))
    if (!table) throw refuse('it uses an address table that does not exist')
    const at = (i: number) => {
      const key = table.state.addresses[i]
      if (!key) throw refuse('it points at an empty place in an address table')
      return key.toBase58()
    }
    loaded.writable.push(...t.writableIndexes.map(at))
    loaded.readonly.push(...t.readonlyIndexes.map(at))
  }
  const keys = [...fixed, ...loaded.writable, ...loaded.readonly]
  if (new Set(keys).size !== keys.length) throw refuse('it lists the same account twice')
  const instructions = m.compiledInstructions.map((i): Instruction => {
    const accounts = [...i.accountKeyIndexes].map((n) => keys[n])
    const program = fixed[i.programIdIndex]
    if (!program || accounts.some((a) => a === undefined)) throw refuse('it points at an account it does not list')
    return { program, accounts: accounts as string[], data: Buffer.from(i.data) }
  })
  return {
    ...parts, instructions, blockhash: m.recentBlockhash,
    signers: fixed.slice(0, m.header.numRequiredSignatures),
    writable: [...fixed.filter((_, i) => m.isAccountWritable(i)), ...loaded.writable],
  }
}

// ---- What it is allowed to do --------------------------------------------------------

const less = (quoted: bigint, bps: number) => (bps >= 10_000 ? 0n : (quoted * BigInt(10_000 - bps)) / 10_000n)

/**
 * The programs Jupiter's /order hands SOL to USDC swaps to, and where each one
 * keeps the amount it takes and the least it may pay out. Both are enforced by
 * the program itself. Every entry was read from real orders on 2026-12-22 and
 * gave the same numbers as the quote next to it. Anything else is refused: ask
 * for another order with excludeRouters, or read a new real one and add it.
 */
const ROUTERS: Record<string, Record<string, (d: Buffer) => { sells?: bigint; wraps?: bigint; least?: bigint }>> = {
  // Metis: route_v2 and shared_accounts_route_v2
  JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4: {
    bb64facc31c4af14: (d) => ({ sells: d.readBigUInt64LE(8), least: less(d.readBigUInt64LE(16), d.readUInt16LE(24)) }),
    d19853937cfed8e9: (d) => ({ sells: d.readBigUInt64LE(9), least: less(d.readBigUInt64LE(17), d.readUInt16LE(25)) }),
  },
  // JupiterZ: fill. A market maker pays exactly what it says.
  '61DFfeTKM7trxYcPQCM78bJ794ddZprZpAwAnLiwTpYH': {
    a860b7a35c0a28a0: (d) => ({ sells: d.readBigUInt64LE(8), least: d.readBigUInt64LE(16) }),
  },
  // DFlow: wrap_sol, then swap with its numbers at the end
  DF1ow4tspfHX9JwWJsAb9epbkA8hmpSEAtxXy1V27QBH: {
    '2f3e9bac83cd25c9': (d) => ({ wraps: d.readBigUInt64LE(8) }),
    f8c69e91e17587c8: (d) => ({ least: less(d.readBigUInt64LE(d.length - 12), d.readUInt16LE(d.length - 4)) }),
  },
  // OKX
  proVF4pMXVaYqmy4NjniPh4pqKNfMmsihgd4wdkCX3u: {
    aa2955b184501f35: (d) => ({ sells: d.readBigUInt64LE(16), least: less(d.readBigUInt64LE(24), d.readUInt16LE(32)) }),
  },
}

const TOKEN_ACTS: Record<number, string> = {
  3: 'it moves tokens on its own', 4: 'it lets somebody else spend your tokens', 5: 'it changes who may spend your tokens', 6: 'it changes who controls an account',
  7: 'it creates tokens', 8: 'it destroys tokens', 9: 'it closes an account', 10: 'it freezes an account', 12: 'it moves tokens on its own',
  13: 'it lets somebody else spend your tokens', 15: 'it destroys tokens',
}
const tokenAct = (d: Buffer) => refuse(TOKEN_ACTS[d[0] ?? -1] ?? 'it does something with tokens that does not belong here')
const unknownProgram = (program: string) => refuse(`it uses a program that does not belong here (${program})`, 'unknown')

/** Reads the fee settings. They can only raise the fee, never move anything. */
function budget(list: Instruction[], signatures: number): bigint {
  let units: bigint | null = null
  let price: bigint | null = null
  let others = 0
  for (const { program, data } of list) {
    if (program !== BUDGET) { others++; continue }
    if (data[0] === 2 && data.length === 5 && units === null) units = BigInt(data.readUInt32LE(1))
    else if (data[0] === 3 && data.length === 9 && price === null) price = data.readBigUInt64LE(1)
    else if (!((data[0] === 1 || data[0] === 4) && data.length === 5)) throw refuse('it asks for an unusual network fee')
  }
  const limit = units ?? BigInt(Math.min(others * 200_000, 1_400_000))
  return 5000n * BigInt(signatures) + (limit * (price ?? 0n) + 999_999n) / 1_000_000n
}

/**
 * Reads a transaction somebody else built and throws unless it does exactly
 * what the player was promised, and nothing next to it. Needs no network: the
 * caller brings the address tables from the chain.
 */
export function checkForeign(raw: Buffer, wallet: string, promise: ForeignPromise, net: PackNetwork, tables: AddressLookupTableAccount[] = []): Checked {
  const t = open(raw, tables)
  const me = t.signers.indexOf(wallet)
  if (me < 0) throw refuse('it is made for a different wallet')
  const nonce = t.instructions.find((i) => i.program === SYSTEM && i.data.length >= 4 && i.data.readUInt32LE(0) === 4)
  if (nonce) throw refuse('it has no time limit, so it could be used much later')

  const networkFee = budget(t.instructions, t.signers.length)
  const fee = me === 0 ? networkFee : 0n
  if (fee > MAX_FEE[promise.step]) throw refuse(`its network fee could be ${sol(fee)}`)

  if (promise.step === 'pay') checkPay(t, wallet, promise, net)
  else checkSwap(t, wallet, promise, net)

  t.signers.forEach((key, i) => {
    const signature = t.signatures[i]!
    const empty = signature.every((b) => b === 0)
    if (!empty && !nacl.sign.detached.verify(t.message, signature, new PublicKey(key).toBytes())) throw refuse('one of its signatures is wrong')
    // A market maker signs a swap last. A pack payment comes signed, so a missing signature there means something changed.
    if (empty && key !== wallet && promise.step === 'pay') throw refuse('it still needs a signature from somebody else')
  })
  return { message: t.message, signatures: t.signatures, signers: t.signers, writable: t.writable, blockhash: t.blockhash, fee }
}

function checkPay(t: ReturnType<typeof open>, wallet: string, p: Extract<ForeignPromise, { step: 'pay' }>, net: PackNetwork) {
  const receiver = usdcAccount(net.wallet, net.usdc)
  const allowed = [wallet, net.wallet]
  const stranger = t.signers.find((s) => !allowed.includes(s))
  if (stranger) throw refuse(`it also needs a signature from ${stranger}, who has nothing to do with this payment`)
  let paid = 0
  let memos = 0
  for (const { program, accounts, data } of t.instructions) {
    if (program === BUDGET) continue
    if (program === MEMO) {
      if (!same(data, Buffer.from(p.memo, 'utf8')) || accounts.some((a) => !allowed.includes(a))) throw refuse('its note does not belong to this pack')
      memos++
      continue
    }
    if (program !== TOKEN) throw unknownProgram(program)
    // 3 is a transfer, 12 the same with the token and its decimals written down.
    const checked = data[0] === 12
    if (!(checked && data.length === 10) && !(data[0] === 3 && data.length === 9)) throw tokenAct(data)
    if (paid++) throw refuse('it pays more than once')
    const [from, to, authority, ...more] = checked ? [accounts[0], ...accounts.slice(2)] : accounts
    if (checked && (accounts[1] !== net.usdc || data[9] !== 6)) throw refuse('it pays with a different token')
    if (from !== usdcAccount(wallet, net.usdc)) throw refuse('it takes the money from a different account')
    if (to !== receiver) throw refuse('it pays a different receiver')
    if (authority !== wallet || more.some((a) => a !== wallet)) throw refuse('it is approved by a different wallet')
    const amount = data.readBigUInt64LE(1)
    if (amount !== p.usdc) throw refuse(`it asks for ${usdc(amount)} instead of ${usdc(p.usdc)}`)
  }
  if (!paid) throw refuse('it contains no payment')
  if (memos !== 1) throw refuse(memos ? 'it carries more than one note' : 'it does not say which pack it pays for')
}

function checkSwap(t: ReturnType<typeof open>, wallet: string, p: Extract<ForeignPromise, { step: 'swap' }>, net: PackNetwork) {
  const wrapped = usdcAccount(wallet, WSOL)
  const mine: Record<string, string> = { [usdcAccount(wallet, net.usdc)]: net.usdc, [wrapped]: WSOL }
  let wraps = 0n
  let sells: bigint | null = null
  let least: bigint | null = null
  for (const { program, accounts, data } of t.instructions) {
    if (program === BUDGET || program === MEMO) continue
    if (program === ACCOUNTS) {
      // Opening the player's own USDC or wrapped SOL account.
      const [, account, owner, mint] = accounts
      if (data.length > 1 || (data[0] ?? 0) > 1 || owner !== wallet || !account || mine[account] !== mint) throw refuse('it opens an account that is not yours')
      continue
    }
    if (program === SYSTEM) {
      if (data.length !== 12 || data.readUInt32LE(0) !== 2) throw refuse('it changes your wallet itself')
      if (accounts[0] !== wallet) continue
      if (accounts[1] !== wrapped) throw refuse('it sends SOL to somebody else')
      wraps += data.readBigUInt64LE(4)
      continue
    }
    if (program === TOKEN) {
      if (data.length === 1 && data[0] === 17 && accounts[0] === wrapped) continue
      // Every swap from SOL ends by closing the wrapped SOL account. What is left in it goes back to the player.
      if (data.length === 1 && data[0] === 9 && accounts[0] === wrapped && accounts[1] === wallet && accounts.slice(2).every((a) => a === wallet)) continue
      throw tokenAct(data)
    }
    const ops = ROUTERS[program]
    if (!ops) throw unknownProgram(program)
    const op = ops[data.subarray(0, 8).toString('hex')]
    if (!op) throw refuse(`it uses a kind of swap that this site cannot check yet (${program})`, 'unknown')
    let terms: ReturnType<typeof op>
    try {
      terms = op(data)
    } catch {
      throw refuse('its amounts cannot be read', 'unknown')
    }
    wraps += terms.wraps ?? 0n
    if (terms.least === undefined) continue
    if (least !== null) throw refuse('it swaps more than once')
    least = terms.least
    sells = terms.sells ?? null
  }
  if (least === null) throw refuse('it contains no swap')
  const takes = sells !== null && sells > wraps ? sells : wraps
  if (takes <= 0n || takes > p.solIn) throw refuse(`it sells ${sol(takes)} instead of ${sol(p.solIn)}`)
  if (least < p.usdcMin) throw refuse(`it only guarantees ${usdc(least)}, and ${usdc(p.usdcMin)} were promised`)
}

// ---- What it would really do -----------------------------------------------------------

export type Snapshot = { owner: string; lamports: bigint; data: Uint8Array } | null
export type Snapshots = Record<string, Snapshot>

function tokenAccount(s: Snapshot | undefined) {
  if (!s || s.lamports === 0n || (s.owner !== TOKEN && s.owner !== TOKEN_2022) || s.data.length < 165 || (s.data.length > 165 && s.data[165] !== 2)) return null
  const a = AccountLayout.decode(s.data.subarray(0, 165))
  return {
    owner: a.owner.toBase58(), mint: a.mint.toBase58(), amount: a.amount, lamports: s.lamports, native: a.isNativeOption === 1,
    /** Everything about an account that says who controls it. */
    control: [a.owner.toBase58(), a.mint.toBase58(), s.owner, a.state, a.delegateOption && a.delegate.toBase58(), a.closeAuthorityOption && a.closeAuthority.toBase58()].join(),
    delegated: a.delegateOption ? a.delegatedAmount : 0n,
    free: a.state === 1 && !a.delegateOption && !a.closeAuthorityOption,
  }
}

/** Compares the accounts before and after our rehearsal. Only the promised SOL and USDC may have moved. */
export function checkEffect(c: Pick<Checked, 'writable' | 'fee'>, wallet: string, p: ForeignPromise, net: PackNetwork, before: Snapshots, after: Snapshots): ForeignMoves {
  const plain = (s: Snapshot | undefined) => !s || s.lamports === 0n || (s.owner === SYSTEM && s.data.length === 0)
  const [had, has] = [before[wallet], after[wallet]]
  // Not writable means the network itself keeps it as it is.
  if (c.writable.includes(wallet) && (!plain(had) || !plain(has))) throw refuse('it changes your wallet itself')
  const moves = { sol: (has?.lamports ?? 0n) - (had?.lamports ?? 0n), usdc: 0n }
  let rent = 0n
  for (const key of c.writable) {
    const old = tokenAccount(before[key])
    const now = tokenAccount(after[key])
    if (old?.owner !== wallet && now?.owner !== wallet) continue
    if (old && now && (old.control !== now.control || now.delegated > old.delegated)) throw refuse('it changes who controls one of your accounts')
    if (old && !now && !old.native) throw refuse('it closes one of your accounts')
    if (!old && now && !now.free) throw refuse('it opens an account that somebody else can use')
    const mint = (old ?? now)!.mint
    // Somebody can hand over an account and keep a right to it. Money in there would look like the player's and not be.
    const usual = key === usdcAccount(wallet, mint)
    // Wrapped SOL is SOL: count what the account holds, rent included, so opening and closing it changes nothing.
    if (mint === WSOL) {
      const change = (now?.lamports ?? 0n) - (old?.lamports ?? 0n)
      if (change > 0n && (!usual || !now!.free)) throw refuse('SOL would go to another account than your usual one')
      moves.sol += change
    } else {
      const change = (now?.amount ?? 0n) - (old?.amount ?? 0n)
      if (!old && now) rent += now.lamports
      if (mint === net.usdc) {
        if (change > 0n && !usual) throw refuse('the USDC would go to another account than your usual one')
        moves.usdc += change
      } else if (change < 0n) throw refuse('it takes another token out of your wallet')
    }
  }
  if (p.step === 'pay') {
    if (moves.usdc !== -p.usdc) throw refuse(`it takes ${usdc(-moves.usdc)} instead of ${usdc(p.usdc)}`)
    if (moves.sol < -c.fee) throw refuse(`it also takes ${sol(-moves.sol)}`)
    const till = usdcAccount(net.wallet, net.usdc)
    if ((tokenAccount(after[till])?.amount ?? 0n) - (tokenAccount(before[till])?.amount ?? 0n) !== p.usdc) throw refuse('the money does not arrive')
    return moves
  }
  if (moves.usdc < p.usdcMin) throw refuse(`only ${usdc(moves.usdc)} would arrive, and ${usdc(p.usdcMin)} were promised`)
  const adds = p.solIn + c.fee + rent
  const most = adds < p.solMax ? adds : p.solMax
  if (-moves.sol > most) throw refuse(`it takes ${sol(-moves.sol)}, and it should take ${sol(most)} at most`)
  return moves
}

/** Why the network did not run it, in a sentence for the player. */
function whyNot(err: unknown, playerPaysFee: boolean): ChainError {
  const text = typeof err === 'string' ? err : JSON.stringify(err) ?? ''
  if (/BlockhashNotFound/.test(text)) return new ChainError('expired', RAN_OUT)
  const custom = Number(/"Custom":\s*(\d+)/.exec(text)?.[1] ?? NaN)
  if (/InsufficientFundsForFee|AccountNotFound/.test(text) && playerPaysFee) return new ChainError('low_balance', 'There is not enough SOL in your wallet for the network fee.')
  if (custom === 1 || /InsufficientFundsForRent/.test(text)) return new ChainError('low_balance', 'There is not enough in your wallet for this.')
  if (custom === 6001) return new ChainError('failed', 'The price moved, so nothing was swapped. Ask for a new offer.')
  return new ChainError('failed', `The network refused this${Number.isNaN(custom) ? '' : ` (code ${custom})`}. Nothing was swapped or paid.`)
}

// ---- What comes back from the wallet ------------------------------------------------------

function whatChanged(mine: Buffer, theirs: Buffer) {
  try {
    const [a, b] = [VersionedMessage.deserialize(mine), VersionedMessage.deserialize(theirs)]
    if (a.recentBlockhash !== b.recentBlockhash) return 'its time limit'
    if (a.compiledInstructions.length !== b.compiledInstructions.length) return 'the number of steps in it'
  } catch { /* unreadable is just another change */ }
  return 'what is in it'
}

/**
 * Takes only the player's signature out of what the wallet returned and puts it
 * into the bytes we kept. The message must be the same to the last byte.
 */
export function addSignature(raw: Buffer, given: string, wallet: string): { signed: Buffer; txid: string | null } {
  const mine = split(raw)
  let theirs: Parts
  try {
    theirs = split(Buffer.from(given, 'base64'))
  } catch {
    throw new ChainError('bad_signature', 'That is not a signed transaction. Nothing was sent.')
  }
  if (!same(mine.message, theirs.message)) {
    throw new ChainError('changed', `Your wallet changed ${whatChanged(mine.message, theirs.message)} before signing, so nothing was sent. Try again, or use another wallet.`)
  }
  const signers = readMessage(mine).staticAccountKeys.slice(0, mine.signatures.length)
  const me = signers.findIndex((k) => k.toBase58() === wallet)
  const signature = theirs.signatures[me]
  if (!signature || signature.every((b) => b === 0)) throw new ChainError('unsigned', 'Your wallet did not sign this. Nothing was sent.')
  if (!nacl.sign.detached.verify(mine.message, signature, signers[me]!.toBytes())) throw new ChainError('bad_signature', 'The signature does not fit this transaction. Nothing was sent.')
  const signed = Buffer.from(raw)
  signature.copy(signed, 1 + me * 64)
  return { signed, txid: idOf(split(signed).signatures) }
}

/** The network names a transaction after its first signature. It is not known while that one is missing. */
const idOf = (signatures: Buffer[]) => (signatures[0]!.every((b) => b === 0) ? null : bs58.encode(signatures[0]!))

// ---- Shared by the real chain and demo mode --------------------------------------------------

const FINAL = ['landed', 'failed', 'expired'] as const
interface Kept extends Record<string, unknown> {
  order: string
  step: ForeignPromise['step']
  /** Base units as decimal strings. */
  terms: Record<string, string>
  /** sha256 of the message, base64 of what was sent to the wallet, and of what came back. */
  digest?: string
  transaction?: string
  signed?: string
  txid?: string | null
  /** Block height after which it can never land. */
  lastBlock?: number
  final?: (typeof FINAL)[number]
  moved?: { sol: string; usdc: string }
  why?: string
  /** How far back the wallet's list was read, for one that is too long for one look. */
  readTo?: string
}
export type ForeignIntent = Omit<Intent, 'data'> & { data: Kept }

const kinds: string[] = Object.values(PLUGIN_INTENTS)
export const isForeign = (kind: string) => kinds.includes(kind)

export function foreignIntent(id: string): ForeignIntent {
  const i = getIntent(id)
  if (!i || !isForeign(i.kind)) throw new ChainError('intent_missing', 'We could not find that request. Start again.')
  return i as ForeignIntent
}

/** The order side closes a payment itself when the seller has the money before our own node knows it. */
const arrived = (i: ForeignIntent) => i.status === 'done' || i.data.final === 'landed'

/** All steps of one order, oldest first. */
const stepsOf = (wallet: string, order: string, step: string): ForeignIntent[] =>
  all<{ id: string }>(`SELECT id FROM intents WHERE wallet = ? AND kind = ? AND json_extract(data, '$.order') = ? ORDER BY created_at`, wallet, step === 'pay' ? PLUGIN_INTENTS.pay : PLUGIN_INTENTS.swap, order).map((r) => foreignIntent(r.id))

/** Throws while another transaction of the same step is signed and can still land, or when the pack is paid already. */
export function assertAlone(wallet: string, order: string, step: ForeignPromise['step'], except?: string) {
  for (const i of stepsOf(wallet, order, step)) {
    if (i.id === except) continue
    if (step === 'pay' && arrived(i)) throw new ChainError('already_paid', 'This pack is already paid. Do not pay again.')
    if (i.data.signed && !i.data.final && !arrived(i)) throw new ChainError('pending', 'Still confirming. Do not pay again.')
  }
}

/** Payments this wallet was given in the last hours and never answered. It may have sent one on its own. */
const unanswered = (wallet: string): ForeignIntent[] => all<{ id: string }>(
  `SELECT id FROM intents WHERE wallet = ? AND kind = ? AND status = 'open' AND created_at > ? AND json_extract(data, '$.transaction') IS NOT NULL
     AND json_extract(data, '$.signed') IS NULL AND json_extract(data, '$.final') IS NULL ORDER BY created_at`,
  wallet, PLUGIN_INTENTS.pay, Date.now() - UNANSWERED_MS).map((r) => foreignIntent(r.id))

/**
 * Before anybody signs again, the chain is asked about everything this wallet was given before.
 * A payment whose id nobody knows yet could still be on its way without anybody seeing it, so there
 * is no other one until it was found or can not arrive any more. That takes a minute or two.
 */
export async function settleEarlier(r: ForeignRequest, digest: string | null, state: (id: string) => Promise<ForeignState>): Promise<void> {
  const { step } = r.promise
  const known = new Set<string>()
  for (const i of [...stepsOf(r.wallet, r.order, step), ...(step === 'pay' ? unanswered(r.wallet) : [])]) {
    if (known.has(i.id) || i.data.final || (digest !== null && i.data.digest === digest)) continue
    known.add(i.id)
    const { status } = await state(i.id)
    if (status === 'landed' && step === 'swap') throw new ChainError('already_swapped', 'Your swap has arrived. The USDC is in your wallet.')
    if (status === 'landed' && i.data.order !== r.order) throw new ChainError('already_paid', 'Your last payment arrived. Do not pay again. We are opening that pack.')
    if (step === 'swap' || i.data.signed) continue
    // On the chain already, only its details are missing.
    if (status === 'waiting') throw new ChainError('pending', 'Still confirming. Do not pay again.')
    if (status === 'unsigned' && !i.data.txid) throw new ChainError('still_open', STILL_OPEN)
  }
  assertAlone(r.wallet, r.order, step)
}

export function assertPromise({ wallet, promise: p }: ForeignRequest) {
  if (!isAddress(wallet)) throw new ChainError('bad_wallet', 'Connect a Solana wallet first.')
  const ok = p.step === 'pay' ? p.usdc > 0n && p.memo.length > 0 : p.solIn > 0n && p.solMax >= p.solIn && p.usdcMin > 0n
  if (!ok) throw new ChainError('bad_amount', 'There is nothing to pay for here.')
}

const termsOf = (p: ForeignPromise) => Object.fromEntries(Object.entries(p).filter(([k]) => k !== 'step').map(([k, v]) => [k, String(v)]))

export const keepForeign = (r: ForeignRequest, more: Partial<Kept> = {}) => createIntent({
  kind: PLUGIN_INTENTS[r.promise.step], gameId: r.gameId, wallet: r.wallet, ttlMs: SIGN_MS,
  data: { order: r.order, step: r.promise.step, terms: termsOf(r.promise), ...more } satisfies Kept,
})

/** Writes down how it ended. The first answer stays. */
export function finish(id: string, final: (typeof FINAL)[number], more: { txid?: string; moved?: ForeignMoves; why?: string } = {}): ForeignState {
  dbTx(() => {
    const i = foreignIntent(id)
    if (i.status === 'done' || i.data.final) return
    extendIntent(id, { final, ...more, moved: more.moved && { sol: String(more.moved.sol), usdc: String(more.moved.usdc) } })
    if (final === 'landed') closeIntent(id, more.txid!)
  })
  return savedState(foreignIntent(id))
}

export const savedState = (i: ForeignIntent, d = i.data): ForeignState => ({
  status: arrived(i) ? 'landed' : d.final ?? (d.signed ? 'waiting' : 'unsigned'),
  signature: d.txid ?? null, transaction: d.signed ?? null,
  moved: d.moved ? { sol: BigInt(d.moved.sol), usdc: BigInt(d.moved.usdc) } : null,
  why: d.why ?? null,
})

/** Stores the signature before anything is sent. The first one stays, and one step never has two that can still land. */
export function keepSignature(id: string, signed: string, txid: string | null): ForeignState {
  return dbTx(() => {
    const i = foreignIntent(id)
    if (i.data.signed || i.status === 'done') return savedState(i)
    if (i.data.final || i.expiresAt < Date.now()) throw new ChainError('expired', RAN_OUT)
    assertAlone(i.wallet, i.data.order, i.data.step, id)
    extendIntent(id, { signed, txid })
    return savedState(foreignIntent(id))
  })
}

// ---- The real chain -----------------------------------------------------------------------------

export function foreignChain({ connection, ready, net }: { connection: Connection; ready: () => Promise<void>; net: PackNetwork }) {
  async function accounts(keys: string[]): Promise<Snapshots> {
    const out: Snapshots = {}
    for (let i = 0; i < keys.length; i += 100) {
      const part = keys.slice(i, i + 100)
      const found = await connection.getMultipleAccountsInfo(part.map((k) => new PublicKey(k)), 'processed')
      part.forEach((k, n) => {
        const a = found[n]
        out[k] = a ? { owner: a.owner.toBase58(), lamports: BigInt(a.lamports), data: a.data } : null
      })
    }
    return out
  }

  async function tables(raw: Buffer): Promise<AddressLookupTableAccount[]> {
    const keys = tablesOf(raw)
    if (!keys.length) return []
    const found = await accounts(keys)
    return keys.map((key) => {
      const a = found[key]
      let table: AddressLookupTableAccount | null = null
      try {
        if (a?.owner === TABLES) table = new AddressLookupTableAccount({ key: new PublicKey(key), state: AddressLookupTableAccount.deserialize(a.data) })
      } catch { /* not a table */ }
      if (!table) throw refuse('it uses an address table that does not exist')
      if (!table.isActive()) throw refuse('it uses an address table that is being removed')
      return table
    })
  }

  /** The last block this can land in, or a little later. Refuses a time limit the network does not know. */
  async function lastBlock(blockhash: string): Promise<number> {
    const { context, value } = await connection.isBlockhashValid(blockhash, { commitment: 'processed' })
    if (!value) throw new ChainError('expired', RAN_OUT)
    // Asked after the check above, so its own limit is this late or later.
    const latest = await connection.getLatestBlockhash({ commitment: 'processed', minContextSlot: context.slot })
    return latest.lastValidBlockHeight + SPARE_BLOCKS
  }

  async function rehearse(raw: Buffer, c: Checked, wallet: string, p: ForeignPromise): Promise<ForeignMoves> {
    const before = await accounts([...new Set([wallet, ...c.writable])])
    const purse = tokenAccount(before[usdcAccount(wallet, net.usdc)])
    const lamports = before[wallet]?.lamports ?? 0n
    if (p.step === 'pay' && (purse?.amount ?? 0n) < p.usdc) throw new ChainError('low_balance', `This wallet holds ${usdc(purse?.amount ?? 0n)}. The pack costs ${usdc(p.usdc)}.`)
    if (p.step === 'swap' && lamports < p.solIn + c.fee) throw new ChainError('low_balance', `This wallet holds ${sol(lamports)}. The swap needs ${sol(p.solIn + c.fee)}.`)
    // Only accounts that are the player's, may become the player's, or belong to the receiver can matter.
    const till = usdcAccount(net.wallet, net.usdc)
    const watched = c.writable.filter((k) => k === wallet || k === till || !before[k] || tokenAccount(before[k])?.owner === wallet)
    const { value } = await connection.simulateTransaction(VersionedTransaction.deserialize(raw), {
      commitment: 'processed', sigVerify: false, replaceRecentBlockhash: false, accounts: { encoding: 'base64', addresses: watched },
    })
    if (value.err) throw whyNot(value.err, c.fee > 0n)
    const list = value.accounts
    if (!list || list.length !== watched.length) throw new ChainError('unavailable', 'We could not check this on the network right now. Nothing was sent. Try again in a minute.')
    const after: Snapshots = { ...before }
    watched.forEach((k, i) => {
      const a = list[i]
      after[k] = a ? { owner: a.owner, lamports: BigInt(a.lamports), data: Buffer.from(a.data[0] ?? '', 'base64') } : null
    })
    return checkEffect(c, wallet, p, net, before, after)
  }

  async function prepareForeign(r: ForeignRequest) {
    assertPromise(r)
    if (!r.transaction) throw new ChainError('bad_transaction', 'The other side sent no transaction. Nothing was sent. Try again.')
    await ready()
    const raw = Buffer.from(r.transaction, 'base64')
    const digest = createHash('sha256').update(split(raw).message).digest('hex')
    await settleEarlier(r, digest, foreignState)
    try {
      const c = checkForeign(raw, r.wallet, r.promise, net, await tables(raw))
      const until = await lastBlock(c.blockhash)
      let moves: ForeignMoves
      try {
        moves = await rehearse(raw, c, r.wallet, r.promise)
      } catch (e) {
        // The wallet may have received or sent something between the two readings. Look once more before saying no.
        if (!(e instanceof ChainError) || e.code !== 'unsafe') throw e
        moves = await rehearse(raw, c, r.wallet, r.promise)
      }
      const base64 = raw.toString('base64')
      // Asked twice for the same transaction: it stays one payment.
      const known = stepsOf(r.wallet, r.order, r.promise.step).find((i) => i.data.digest === digest && !i.data.final && i.expiresAt > Date.now())
      const intent = known?.id ?? keepForeign(r, { digest, transaction: base64, txid: idOf(c.signatures), lastBlock: until })
      return { signable: { kind: 'sign' as const, base64, intent }, moves }
    } catch (e) {
      if (e instanceof ChainError && (e.code === 'unsafe' || e.code === 'unknown')) console.warn(`[plugins] refused a ${r.promise.step} transaction for order ${r.order}: ${e.message}`)
      throw e
    }
  }

  async function acceptForeign(id: string, given: string): Promise<ForeignState> {
    const i = foreignIntent(id)
    if (i.data.signed || i.status === 'done') return savedState(i)
    if (!i.data.transaction) throw new ChainError('intent_missing', 'We could not find that request. Start again.')
    const { signed, txid } = addSignature(Buffer.from(i.data.transaction, 'base64'), given, i.wallet)
    return keepSignature(id, signed.toString('base64'), txid)
  }

  const messageOf = (i: ForeignIntent) => split(Buffer.from(i.data.transaction!, 'base64')).message
  const read = (signature: string) => connection.getTransaction(signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 })
  const isOurs = (i: ForeignIntent, t: VersionedTransactionResponse) => same(t.transaction.message.serialize(), messageOf(i))

  /**
   * Looks for a transaction whose id we do not know: a market maker signs first, and it signs last.
   * done is false when the wallet was so busy that the list does not reach back far enough.
   */
  async function search(i: ForeignIntent, minContextSlot?: number): Promise<{ found: string | null; done: boolean }> {
    const since = i.createdAt / 1000 - 120
    const over = minContextSlot !== undefined
    // Nothing new can come in front of what an earlier look has read, once the time for this one is over.
    const list = await connection.getSignaturesForAddress(new PublicKey(i.wallet), { limit: LIST, minContextSlot, before: over ? i.data.readTo : undefined }, 'confirmed')
    // Anybody can fill this list with transactions of their own. Only those from the right minutes are worth reading.
    const inTime = list.filter((s) => !s.blockTime || (s.blockTime >= since && s.blockTime <= since + LANDS_WITHIN))
    for (let at = 0; at < Math.min(inTime.length, READS); at += 10) {
      const part = inTime.slice(at, at + 10)
      const found = await Promise.all(part.map((s) => read(s.signature)))
      const mine = found.findIndex((t) => t && isOurs(i, t))
      if (mine >= 0) return { found: part[mine]!.signature, done: true }
      if (found.some((t) => !t)) return { found: null, done: false }
      if (over) keepReadTo(i.id, part.at(-1)!.signature)
    }
    if (inTime.length > READS) return { found: null, done: false }
    const last = list.at(-1)
    if (over && last) keepReadTo(i.id, last.signature)
    return { found: null, done: list.length < LIST || (!!last!.blockTime && last!.blockTime < since) }
  }

  /** Reads what a confirmed transaction did and writes it down. */
  async function land(i: ForeignIntent, signature: string): Promise<ForeignState> {
    const t = await read(signature)
    // Confirmed, but its details are not there yet. The next look finds them.
    if (!t) return { ...savedState(i), status: 'waiting', signature }
    if (!isOurs(i, t)) throw new ChainError('mismatch', 'That transaction does not belong to this order.')
    const f = factsOf(t)
    if (f.failed) return finish(i.id, 'failed', { txid: signature, why: whyNot(f.failed, true).message })
    const moved = { sol: f.lamports[i.wallet] ?? 0n, usdc: coinDelta(f, i.wallet, net.usdc) }
    if (i.data.step === 'pay' && moved.usdc !== -BigInt(i.data.terms.usdc!)) throw new ChainError('mismatch', 'The payment does not have the right amount.')
    return finish(i.id, 'landed', { txid: signature, moved })
  }

  /**
   * Where one signed step stands. Safe to call at any time and by both
   * processes: it looks, and at most sends the very same bytes again. It says
   * expired only when nothing can appear later.
   */
  async function foreignState(id: string, hint?: string): Promise<ForeignState> {
    const i = foreignIntent(id)
    if (i.status === 'done' || i.data.final) return savedState(i)
    await ready()
    // Height first. A node that has seen this slot has also seen everything up to it.
    const tip = await connection.getEpochInfo('finalized')
    const over = (tip.blockHeight ?? 0) > i.data.lastBlock!
    const txid = i.data.txid ?? null
    if (txid) {
      const { context, value } = await connection.getSignatureStatuses([txid], { searchTransactionHistory: true })
      const s = value[0]
      if (s?.confirmationStatus === 'confirmed' || s?.confirmationStatus === 'finalized') return land(i, txid)
      if (!s && over && context.slot >= tip.absoluteSlot) return finish(id, 'expired')
      // Everybody has signed, so we can send it ourselves. A copy the network already has is ignored.
      if (!s && !over && i.data.signed && i.data.step === 'pay') {
        await connection.sendRawTransaction(Buffer.from(i.data.signed, 'base64'), { skipPreflight: true, maxRetries: 0 }).catch(() => {})
      }
      return savedState(foreignIntent(id))
    }
    if (hint && isSignature(hint)) {
      const t = await read(hint)
      if (t && isOurs(i, t)) return land(i, hint)
    }
    // Without a signature of the player it cannot be on the chain, unless the wallet sent it on its own.
    // For a payment that matters at once. A swap shows in the balance, so there one look at the end is enough.
    if (!i.data.signed && !over && i.data.step === 'swap') return savedState(i)
    const { found, done } = await search(i, over ? tip.absoluteSlot : undefined)
    if (found) return land(i, found)
    return over && done ? finish(id, 'expired') : savedState(foreignIntent(id))
  }

  async function usdcBalance(owner: string): Promise<bigint> {
    // Packs and swaps only use the standard account, so USDC that sits anywhere else would not help.
    const a = await connection.getAccountInfo(new PublicKey(usdcAccount(owner, net.usdc)))
    return a && a.owner.equals(TOKEN_PROGRAM_ID) ? AccountLayout.decode(a.data).amount : 0n
  }

  /** Reads one confirmed transaction for somebody who claims that it brought the player money. */
  async function received(owner: string, signature: string): Promise<Received | null> {
    if (!isSignature(signature)) return null
    const t = await read(signature)
    if (!t) return null
    const f = factsOf(t)
    const place = f.accounts.indexOf(usdcAccount(owner, net.usdc))
    const held = (list: NonNullable<VersionedTransactionResponse['meta']>['preTokenBalances']) => BigInt(list?.find((b) => b.accountIndex === place && b.mint === net.usdc)?.uiTokenAmount.amount ?? 0)
    // What the player sent or swapped alone is nobody's refund.
    const usdc = f.failed || f.signers.includes(owner) ? 0n : held(t.meta?.postTokenBalances) - held(t.meta?.preTokenBalances)
    return { usdc, at: t.blockTime ? t.blockTime * 1000 : null }
  }

  return {
    prepareForeign, acceptForeign, foreignState, usdcBalance, received,
    cards: (owner: string) => cardsOf(connection, owner),
    gotCard: (owner: string, mint: string, signature: string | null) => gotCard(connection, read, owner, mint, signature),
  }
}

const keepReadTo = (id: string, readTo: string) => dbTx(() => { if (foreignIntent(id).status === 'open') extendIntent(id, { readTo }) })
const isSignature = (v: string) => /^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(v) && bs58.decode(v).length === 64

// ---- Cards -----------------------------------------------------------------------------------------

const METADATA = new PublicKey('metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s')
const CORE = new PublicKey('CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d')
const clean = (name: string) => name.replace(/[\0-\x1f\x7f]/g, '').trim().slice(0, 120)

interface DasAsset {
  id: string
  burnt?: boolean
  content?: { metadata?: { name?: string } }
  grouping?: { group_key: string; group_value: string; verified?: boolean }[]
  ownership?: { owner?: string }
}

/** Asks for every kind of card at once. Null when this RPC has no asset index: most paid ones do, Solana's public one does not. */
async function indexedCards(endpoint: string, owner: string): Promise<Card[] | null> {
  const out: Card[] = []
  for (const collection of CARD_COLLECTIONS) {
    for (let page = 1; page <= 5; page++) {
      const res = await fetch(endpoint, {
        method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({ jsonrpc: '2.0', id: 'cards', method: 'searchAssets', params: { ownerAddress: owner, grouping: ['collection', collection], burnt: false, page, limit: 1000 } }),
      })
      const { result } = (await res.json().catch(() => ({}))) as { result?: { items?: DasAsset[] } }
      if (!Array.isArray(result?.items)) return null
      for (const a of result.items) {
        const group = a.grouping?.find((g) => g.group_key === 'collection')
        if (a.burnt || a.ownership?.owner !== owner || group?.group_value !== collection || group.verified === false) continue
        out.push({ mint: a.id, name: clean(a.content?.metadata?.name ?? '') || 'Card', collection })
      }
      if (result.items.length < 1000) break
    }
  }
  return out
}

/** One asset from the index. undefined: this RPC has none. */
async function indexed(endpoint: string, id: string): Promise<DasAsset | null | undefined> {
  const res = await fetch(endpoint, {
    method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(10_000),
    body: JSON.stringify({ jsonrpc: '2.0', id: 'card', method: 'getAsset', params: { id } }),
  })
  const { result, error } = (await res.json().catch(() => ({}))) as { result?: DasAsset; error?: { message?: string } }
  if (result) return result
  // Any other error, like a method it does not have, says nothing about the card.
  return /asset not found|recordnotfound/i.test(error?.message ?? '') ? null : undefined
}

/**
 * Whether a card really reached this wallet. True also when the player has passed it on since, if the
 * transaction that brought it shows that. Null when this RPC cannot tell: a compressed card needs an asset index.
 */
async function gotCard(connection: Connection, read: (signature: string) => Promise<VersionedTransactionResponse | null>, owner: string, mint: string, signature: string | null): Promise<boolean | null> {
  if (signature && isSignature(signature)) {
    const t = await read(signature)
    if (t) {
      const f = factsOf(t)
      if (!f.failed && coinDelta(f, owner, mint) > 0n) return true
    }
  }
  const account = await connection.getAccountInfo(new PublicKey(mint))
  if (account?.owner.equals(CORE)) return account.data[0] === 1 && bs58.encode(account.data.subarray(1, 33)) === owner
  if (account && (account.owner.equals(TOKEN_PROGRAM_ID) || account.owner.equals(TOKEN_2022_PROGRAM_ID))) {
    const { value } = await connection.getTokenAccountsByOwner(new PublicKey(owner), { mint: new PublicKey(mint) })
    return value.some((a) => AccountLayout.decode(a.account.data.subarray(0, 165)).amount > 0n)
  }
  const asset = await indexed(connection.rpcEndpoint, mint).catch(() => undefined)
  return asset === undefined ? null : asset !== null && !asset.burnt && asset.ownership?.owner === owner
}

/** Reads one string of Borsh: four bytes of length, then the text. */
function text(b: Buffer, at: number): [value: string, next: number] {
  const end = at + 4 + b.readUInt32LE(at)
  if (end > b.length) throw new RangeError('too short')
  return [b.toString('utf8', at + 4, end), end]
}

/** Name and verified collection of a card with a metadata account. Null for anything we cannot read. */
export function readMetadata(b: Buffer): { mint: string; name: string; collection: string | null } | null {
  try {
    if (b[0] !== 4) return null
    const mint = bs58.encode(b.subarray(33, 65))
    const [name, a] = text(b, 65)
    const [, c] = text(b, a)
    let at = text(b, c)[1] + 2
    at += b[at] ? 5 + b.readUInt32LE(at + 1) * 34 : 1
    at += 2
    at += b[at] ? 2 : 1
    at += b[at] ? 2 : 1
    // The flag after the first byte says the collection's owner really accepted the card.
    const collection = b[at] === 1 && b[at + 1] === 1 && b.length >= at + 34 ? bs58.encode(b.subarray(at + 2, at + 34)) : null
    return { mint, name: clean(name), collection }
  } catch {
    return null
  }
}

/** The same without an index, from plain accounts. Compressed cards have no account, so they are missing here. */
async function plainCards(connection: Connection, owner: string): Promise<Card[]> {
  const me = new PublicKey(owner)
  const genuine = (c: string | null): c is string => c !== null && (CARD_COLLECTIONS as readonly string[]).includes(c)
  const held = (await Promise.all([TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID].map((programId) => connection.getTokenAccountsByOwner(me, { programId }))))
    .flatMap((r) => r.value).map((a) => AccountLayout.decode(a.account.data.subarray(0, 165))).filter((a) => a.amount === 1n).map((a) => a.mint)
  const out: Card[] = []
  for (let i = 0; i < held.length; i += 100) {
    const part = held.slice(i, i + 100)
    const found = await connection.getMultipleAccountsInfo(part.map((m) => PublicKey.findProgramAddressSync([Buffer.from('metadata'), METADATA.toBuffer(), m.toBuffer()], METADATA)[0]))
    found.forEach((a, n) => {
      const m = a && a.owner.equals(METADATA) ? readMetadata(a.data) : null
      if (m && m.mint === part[n]!.toBase58() && genuine(m.collection)) out.push({ mint: m.mint, name: m.name || 'Card', collection: m.collection })
    })
  }
  // Core cards: one account each, with owner and collection at fixed places.
  const core = await Promise.all(CARD_COLLECTIONS.map(async (collection) => (await connection.getProgramAccounts(CORE, {
    filters: [
      { memcmp: { offset: 0, bytes: bs58.encode(Buffer.concat([Buffer.from([1]), me.toBuffer()])) } },
      { memcmp: { offset: 33, bytes: bs58.encode(Buffer.concat([Buffer.from([2]), new PublicKey(collection).toBuffer()])) } },
    ],
  })).map((a): Card => {
    let name = ''
    try { name = clean(text(a.account.data, 66)[0]) } catch { /* no name */ }
    return { mint: a.pubkey.toBase58(), name: name || 'Card', collection }
  })))
  return [...out, ...core.flat()]
}

export async function cardsOf(connection: Connection, owner: string): Promise<CardList> {
  if (!isAddress(owner)) throw new ChainError('bad_wallet', 'Connect a Solana wallet first.')
  const all = await indexedCards(connection.rpcEndpoint, owner).catch(() => null)
  const cards = all ?? (await plainCards(connection, owner))
  return { cards: [...new Map(cards.map((c) => [c.mint, c])).values()], complete: all !== null }
}
