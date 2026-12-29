import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import bs58 from 'bs58'
import { AccountLayout, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from '@solana/spl-token'
import { ComputeBudgetProgram, Connection, Keypair, PublicKey, SystemProgram, TransactionInstruction, VersionedTransaction } from '@solana/web3.js'
import idl from '../src/lib/server/chain/pump-idl.json'
import { AMM, COIN_PROGRAM, FEES, PUMP, SETTINGS, SOL, accountOf, birthmarkOf, curveOf, curveVaultOf, poolOf, sharingOf, sweepCurve } from '../src/lib/server/chain/pump-ix'
import { SEEN_RULES, type Step } from '../src/lib/server/chain/pump-math'

// Answers like a Solana RPC, on this computer only. Its accounts are written by the programs' own description, so the code
// that reads the real chain runs here unchanged. It keeps what is sent to it and executes nothing.

interface Account { owner: PublicKey; data: Buffer; lamports: number }
type Type = string | { array?: [Type, number]; vec?: Type; defined?: { name: string } }
type Which = keyof typeof idl
const TYPES = (w: Which) => idl[w].types as unknown as Record<string, [string, Type][] | { enum: string[] }>
const PROGRAMS = { pump: PUMP, amm: AMM, fees: FEES }
const MEMO = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'
/** What a wallet, and what a coin account has to hold. */
const RENT = 329_600, COIN_RENT = 2_074_080

/** Bytes of a value. What is not given is nothing. */
function bytes(w: Which, type: Type, v: unknown): Buffer {
  if (type === 'pubkey') return ((v as PublicKey | undefined) ?? PublicKey.default).toBuffer()
  if (type === 'bool') return Buffer.from([v ? 1 : 0])
  if (type === 'string') { const t = Buffer.from((v as string | undefined) ?? ''), n = Buffer.alloc(4); n.writeUInt32LE(t.length); return Buffer.concat([n, t]) }
  if (typeof type === 'string') { const size = Number(type.slice(1)) / 8, hex = BigInt.asUintN(size * 8, BigInt((v as bigint | undefined) ?? 0)).toString(16).padStart(size * 2, '0'); return Buffer.from(hex, 'hex').reverse() }
  if (type.array) return Buffer.concat(Array.from({ length: type.array[1] }, (_, i) => bytes(w, type.array![0], (v as unknown[] | undefined)?.[i])))
  if (type.vec) { const list = (v as unknown[] | undefined) ?? [], n = Buffer.alloc(4); n.writeUInt32LE(list.length); return Buffer.concat([n, ...list.map((x) => bytes(w, type.vec!, x))]) }
  const t = TYPES(w)[type.defined!.name]!
  return Array.isArray(t) ? Buffer.concat(t.map(([name, of]) => bytes(w, of, (v as Record<string, unknown> | undefined)?.[name]))) : Buffer.from([Math.max(0, t.enum.indexOf(v as string))])
}
function account(w: Which, kind: string, v: Record<string, unknown>): Account {
  return { owner: PROGRAMS[w], data: Buffer.concat([Buffer.from((idl[w].accounts as Record<string, string>)[kind]!, 'hex'), bytes(w, { defined: { name: kind } }, v)]), lamports: 5_000_000 }
}
/** An event the way a program tells it to itself. */
export function eventStep(w: Which, name: string, v: Record<string, unknown>) {
  return { program: PROGRAMS[w].toBase58(), accounts: [], data: Buffer.concat([Buffer.from('e445a52e51cb9a1d', 'hex'), Buffer.from((idl[w].events as Record<string, string>)[name]!, 'hex'), bytes(w, { defined: { name } }, v)]), outer: 0 }
}
const text = (v: string) => bytes('pump', 'string', v)
const u16 = (n: number) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b }

/** The instructions of a transaction, without the two about its price. */
export const steps = (tx: VersionedTransaction) => {
  const keys = tx.message.staticAccountKeys
  return tx.message.compiledInstructions.filter((i) => !keys[i.programIdIndex]!.equals(ComputeBudgetProgram.programId)).map((i) => new TransactionInstruction({
    programId: keys[i.programIdIndex]!, data: Buffer.from(i.data),
    keys: i.accountKeyIndexes.map((n) => ({ pubkey: keys[n]!, isSigner: tx.message.isAccountSigner(n), isWritable: tx.message.isAccountWritable(n) })),
  }))
}
const NAMES = new Map(Object.entries(idl).flatMap(([which, p]) => Object.entries(p.instructions).map(([name, i]) => [`${p.program}:${i.id}`, `${which}.${name}`])))
const TOKEN: Record<number, string> = { 1: 'open', 9: 'close', 12: 'send coins' }
/** What each instruction is called, in order. */
export const names = (tx: VersionedTransaction) => steps(tx).map((i) => {
  const p = i.programId.toBase58()
  return NAMES.get(`${p}:${i.data.subarray(0, 8).toString('hex')}`) ?? (i.programId.equals(SystemProgram.programId) ? 'send SOL' : p.startsWith('Memo') ? i.data.toString() : TOKEN[i.data[0]!] ?? p)
})

/** The most units a transaction may use. */
export const unitsOf = (tx: VersionedTransaction) => Buffer.from(tx.message.compiledInstructions.find((i) => tx.message.staticAccountKeys[i.programIdIndex]!.equals(ComputeBudgetProgram.programId) && i.data[0] === 2)!.data).readUInt32LE(1)

/** What a transaction that was sent changed: SOL and coins by wallet, and the events in it. */
export interface Effect { sol?: Record<string, bigint | number>; coin?: { owner: string; mint: string; delta: bigint }[]; events?: ReturnType<typeof eventStep>[] }

export async function fakeChain(genesis = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG') {
  const accounts = new Map<string, Account>()
  const signatures = new Map<string, { signature: string; blockTime: number; memo: string | null }[]>()
  const transactions = new Map<string, unknown>()
  const calls: string[] = []
  const sent: VersionedTransaction[] = [], simulated: VersionedTransaction[] = []
  /** Rent of accounts of other sizes, and signatures that landed and failed. */
  const rents = new Map<number, number>(), failed = new Map<string, unknown>()
  /** Accounts that were read in a list, in their order. */
  const asked: string[] = []
  let landed: ((tx: VersionedTransaction) => Effect | void) | undefined, height = 1, judged: (tx: VersionedTransaction) => { err: unknown; logs?: string[] } = () => ({ err: null })
  const json = (a: Account) => ({ data: [a.data.toString('base64'), 'base64'], executable: false, lamports: a.lamports, owner: a.owner.toBase58(), rentEpoch: 0, space: a.data.length })
  const at = <T>(value: T) => ({ context: { slot: 1 }, value })

  function told(tx: VersionedTransaction, signature: string, e: Effect) {
    const { message } = tx, own = message.staticAccountKeys.map((k) => k.toBase58()), readonly = [...new Set([...Object.keys(e.sol ?? {}), ...(e.events ?? []).map((x) => x.program)])].filter((k) => !own.includes(k)), keys = [...own, ...readonly]
    const step = (program: string, list: number[], data: Uint8Array) => ({ programIdIndex: keys.indexOf(program), accounts: list, data: bs58.encode(data) })
    const token = (after: boolean) => (e.coin ?? []).map((c, i) => ({ accountIndex: i, mint: c.mint, owner: c.owner, uiTokenAmount: { amount: String(10n ** 15n + (after ? c.delta : 0n)) } }))
    return {
      slot: 1, blockTime: 1_800_000_000, version: 0,
      transaction: { signatures: [signature], message: { header: message.header, accountKeys: own, recentBlockhash: message.recentBlockhash, addressTableLookups: [], instructions: message.compiledInstructions.map((i) => step(own[i.programIdIndex]!, i.accountKeyIndexes, i.data)) } },
      meta: {
        err: null, fee: 5000, loadedAddresses: { writable: [], readonly }, innerInstructions: [{ index: 0, instructions: (e.events ?? []).map((x) => step(x.program, [], x.data)) }],
        preBalances: keys.map(() => 10 ** 12), postBalances: keys.map((k) => 10 ** 12 + Number(e.sol?.[k] ?? 0)), preTokenBalances: token(false), postTokenBalances: token(true),
      },
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function answer(method: string, p: any[]): unknown {
    switch (method) {
      case 'getGenesisHash': return genesis
      case 'getLatestBlockhash': return at({ blockhash: Keypair.generate().publicKey.toBase58(), lastValidBlockHeight: 1000 })
      case 'getBalance': return at(accounts.get(p[0])?.lamports ?? 0)
      case 'getMinimumBalanceForRentExemption': return p[0] === 0 ? RENT : rents.get(p[0] as number) ?? COIN_RENT
      case 'getAccountInfo': { const a = accounts.get(p[0]); return at(a ? json(a) : null) }
      case 'getMultipleAccounts': asked.push(...(p[0] as string[])); return at((p[0] as string[]).map((k) => { const a = accounts.get(k); return a ? json(a) : null }))
      case 'getTokenAccountsByOwner': return at([...accounts].filter(([, a]) => {
        if (![TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID].some((t) => t.equals(a.owner)) || a.data.length !== 165) return false
        const t = AccountLayout.decode(a.data)
        return t.owner.toBase58() === p[0] && (p[1].mint ? t.mint.toBase58() === p[1].mint : a.owner.toBase58() === p[1].programId)
      }).map(([pubkey, a]) => ({ pubkey, account: json(a) })))
      case 'getSignaturesForAddress': return [...(signatures.get(p[0]) ?? [])].reverse().map((s) => ({ ...s, slot: 1, err: null, confirmationStatus: 'finalized' }))
      case 'getTransaction': return transactions.get(p[0]) ?? null
      case 'getSignatureStatuses': return at((p[0] as string[]).map((s) => (transactions.has(s) || failed.has(s) ? { slot: 1, confirmations: null, err: failed.get(s) ?? null, confirmationStatus: 'finalized' } : null)))
      case 'getBlockHeight': return height
      case 'simulateTransaction': { const tx = VersionedTransaction.deserialize(Buffer.from(p[0] as string, 'base64')); simulated.push(tx); return at({ logs: [], unitsConsumed: 1, ...judged(tx) }) }
      case 'sendTransaction': {
        const tx = VersionedTransaction.deserialize(Buffer.from(p[0] as string, 'base64'))
        const signature = bs58.encode(tx.signatures[0]!)
        if (!transactions.has(signature)) { const e = landed?.(tx); sent.push(tx); transactions.set(signature, e ? told(tx, signature, e) : null) }
        return signature
      }
      default: return null
    }
  }
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', (d: Buffer) => { body += d })
    req.on('end', () => {
      const one = ({ id, method, params }: { id: string; method: string; params: unknown[] }) => {
        calls.push(method)
        try { return { jsonrpc: '2.0', id, result: answer(method, params) } } catch (e) { return { jsonrpc: '2.0', id, error: { code: -32002, message: (e as Error).message } } }
      }
      const ask = JSON.parse(body) as Parameters<typeof one>[0] | Parameters<typeof one>[0][]
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify(Array.isArray(ask) ? ask.map(one) : one(ask)))
    })
  })
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const connection = new Connection(url, 'confirmed')
  const put = (address: PublicKey, a: Account) => { accounts.set(address.toBase58(), a); return address }

  /** What pump.fun has set for everybody. */
  const receivers = Array.from({ length: 8 }, () => Keypair.generate().publicKey), { start } = SEEN_RULES
  const steps = (list: Step[]) => ({ fee_tiers: list.map((s) => ({ market_cap_lamports_threshold: s.cap, fees: { lp_fee_bps: s.rates.lp, protocol_fee_bps: s.rates.protocol, creator_fee_bps: s.rates.creator } })) })
  const rules = (launches = true) => {
    put(SETTINGS[0]!, account('pump', 'Global', {
      initialized: true, initial_virtual_token_reserves: start.vToken, initial_virtual_sol_reserves: start.vQuote, initial_real_token_reserves: start.realToken, token_total_supply: start.supply, pool_migration_fee: SEEN_RULES.moveCost,
      create_v2_enabled: launches, buyback_fee_recipients: receivers, block0_tax_bps: SEEN_RULES.firstSlotTax,
    }))
    put(SETTINGS[1]!, account('fees', 'FeeConfig', steps(SEEN_RULES.curve)))
    put(SETTINGS[2]!, account('amm', 'GlobalConfig', { buyback_fee_recipients: receivers }))
    put(SETTINGS[3]!, account('fees', 'FeeConfig', steps(SEEN_RULES.pool)))
  }
  rules()

  /** address: the standard account of the owner, unless another one is named. */
  function token(owner: PublicKey, mint: PublicKey, amount: bigint, program = mint.equals(SOL) ? TOKEN_PROGRAM_ID : COIN_PROGRAM, address = accountOf(mint, owner, program)) {
    const data = Buffer.alloc(AccountLayout.span)
    AccountLayout.encode({ mint, owner, amount, delegateOption: 0, delegate: PublicKey.default, state: 1, isNativeOption: 0, isNative: 0n, delegatedAmount: 0n, closeAuthorityOption: 0, closeAuthority: PublicKey.default }, data)
    return put(address, { owner: program, data, lamports: COIN_RENT + (mint.equals(SOL) ? Number(amount) : 0) })
  }
  const sol = (owner: PublicKey, lamports: number) => put(owner, { owner: PublicKey.default, data: Buffer.alloc(0), lamports })

  /** A finished transaction, in the lists of these accounts. */
  function wrote(o: { signers: PublicKey[]; in: PublicKey[]; at: number; memo?: string; steps?: TransactionInstruction[] }) {
    const signature = bs58.encode(Buffer.from(Keypair.generate().secretKey)), all = [...(o.steps ?? [])]
    const keys = [...new Set([...o.signers.map(String), ...all.flatMap((s) => [...s.keys.map((k) => k.pubkey.toBase58()), s.programId.toBase58()]), MEMO])]
    const instructions = all.map((s) => ({ programIdIndex: keys.indexOf(s.programId.toBase58()), accounts: s.keys.map((k) => keys.indexOf(k.pubkey.toBase58())), data: bs58.encode(s.data) }))
    if (o.memo) instructions.push({ programIdIndex: keys.indexOf(MEMO), accounts: [], data: bs58.encode(Buffer.from(o.memo)) })
    for (const a of o.in) signatures.set(a.toBase58(), [...(signatures.get(a.toBase58()) ?? []), { signature, blockTime: o.at, memo: o.memo ? `[${o.memo.length}] ${o.memo}` : null }])
    transactions.set(signature, {
      slot: 1, blockTime: o.at, version: 0, meta: { err: null, fee: 5000, preBalances: keys.map(() => 0), postBalances: keys.map(() => 0), innerInstructions: [] },
      transaction: { signatures: [signature], message: { header: { numRequiredSignatures: o.signers.length, numReadonlySignedAccounts: 0, numReadonlyUnsignedAccounts: 0 }, accountKeys: keys, recentBlockhash: PublicKey.default.toBase58(), instructions } },
    })
    return signature
  }

  return {
    url, connection, calls, asked, sent, simulated, rents, failed, accounts, token, sol, rules, wrote, receivers,
    close: () => server.close(),
    /** What a transaction does to the accounts, because no program runs here. Throwing is an answer too. */
    onSend: (fn: typeof landed) => { landed = fn },
    /** Puts a transaction that was sent into the list of an account. */
    listed: (a: PublicKey, signature: string) => { signatures.set(a.toBase58(), [...(signatures.get(a.toBase58()) ?? []), { signature, blockTime: 1, memo: null }]) },
    /** What the network answers to a transaction that is only rehearsed. */
    onSimulate: (fn: typeof judged) => { judged = fn },
    /** The height of the chain. A transaction made here can land until block 1,000. */
    block: (n: number) => { height = n },
    /**
     * A coin of pump.fun. creator: who the chain says earns. fees: creator fees that wait in the curve, or in the pool when it
     * has moved. moved: the curve is full, and its pool is open unless it is 'waiting'.
     */
    coin(o: { mint: PublicKey; creator: PublicKey; wallet: PublicKey; at: number; fees?: number; name?: string; symbol?: string; uri?: string; moved?: boolean | 'waiting'; curve?: Record<string, unknown> }) {
      const { mint, creator } = o, pool = curveOf(mint), place = poolOf(mint), fees = BigInt(o.fees ?? 0), named = [text(o.name ?? ''), text(o.symbol ?? ''), text(o.uri ?? ''), Buffer.alloc(4)]
      const words = Buffer.concat([PublicKey.default.toBuffer(), mint.toBuffer(), ...named]), base = Buffer.alloc(166)
      base.writeBigUInt64LE(start.supply, 36); base[44] = 6; base[45] = 1; base[165] = 1
      put(mint, { owner: COIN_PROGRAM, lamports: 4_000_000, data: Buffer.concat([base, u16(18), u16(64), PublicKey.default.toBuffer(), mint.toBuffer(), u16(19), u16(words.length), words]) })
      put(pool, account('pump', 'BondingCurve', {
        token_total_supply: start.supply, initial_virtual_quote_reserves: start.vQuote, creator,
        ...(o.moved ? { complete: true } : { virtual_token_reserves: start.vToken, virtual_quote_reserves: start.vQuote, real_token_reserves: start.realToken, creator_fee: fees }), ...o.curve,
      }))
      token(pool, mint, o.moved ? 0n : start.base)
      if (o.moved === true) {
        put(place, account('amm', 'Pool', { base_mint: mint, quote_mint: SOL, coin_creator: creator, creator_fees: fees }))
        token(place, mint, 206_900_000_000_000n)
        token(place, SOL, 84_990_360_000n)
      }
      return { pool, signature: wrote({ signers: [o.wallet, mint], in: [birthmarkOf(mint)], at: o.at }) }
    },
    /** Creator fees that somebody has already taken out of the curve. */
    vault: (creator: PublicKey, lamports: number) => sol(curveVaultOf(creator), RENT + lamports),
    /** The coin hands its fees to a fee sharing that names one wallet. */
    share(mint: PublicKey, admin: PublicKey, to: PublicKey, revoked: boolean) {
      put(sharingOf(mint), account('fees', 'SharingConfig', { status: 'Active', mint, admin, admin_revoked: revoked, shareholders: [{ address: to, share_bps: 10_000 }] }))
    },
    /** A claim that the keeper once made for this coin. */
    claimed: (keeper: PublicKey, mint: PublicKey, treasury: PublicKey, at: number, side: 'b' | 's' = 'b', signers = [keeper, treasury]) =>
      wrote({ signers, in: [keeper, treasury], at, memo: `ploot:claim:${crypto.randomUUID()}:${side}`, steps: [sweepCurve(mint, keeper, treasury)] }),
  }
}
