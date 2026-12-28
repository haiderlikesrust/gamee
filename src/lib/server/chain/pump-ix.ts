import { PublicKey, SystemProgram, TransactionInstruction, type AccountMeta } from '@solana/web3.js'
import {
  ASSOCIATED_TOKEN_PROGRAM_ID, NATIVE_MINT, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, createCloseAccountInstruction,
  createSyncNativeInstruction, getAssociatedTokenAddressSync,
} from '@solana/spl-token'
import idl from './pump-idl.json'
import type { TxFacts } from './read'

// The instructions, accounts and events of pump.fun's three programs. pump-idl.json is the part of their official IDL that is
// used here, unchanged. Only this file knows the order of accounts and the layout of bytes.

type Which = 'pump' | 'amm' | 'fees'
type Type = string | { defined?: { name: string }; vec?: Type; array?: [Type, number]; option?: Type }
interface Part {
  program: string
  instructions: Record<string, { id: string; args: [string, Type][]; accounts: string }>
  accounts: Record<string, string>
  events: Record<string, string>
  types: Record<string, [string, Type][] | { enum: string[] }>
  errors: Record<string, string>
}
const IDL = idl as unknown as Record<Which, Part>

const key = (s: string) => new PublicKey(s)
export const PUMP = key(IDL.pump.program), AMM = key(IDL.amm.program), FEES = key(IDL.fees.program)
/** Takes part in every launch, also of coins that do not use it. */
const MAYHEM = key('MAyhSmzXzV1pTf7LsNkrNwkWKTo4ougAJ1PPg47MD4e')
export const SOL = NATIVE_MINT, COIN_PROGRAM = TOKEN_2022_PROGRAM_ID, SOL_PROGRAM = TOKEN_PROGRAM_ID
const SYSTEM = SystemProgram.programId

/** The name of an error of one of the programs, by its number. The programs use the same numbers, so the caller says which one. */
export const errorName = (program: string, code: number) => Object.values(IDL).find((p) => p.program === program)?.errors[code]

// ---- Addresses ---------------------------------------------------------------

const pda = (program: PublicKey, ...seeds: (string | PublicKey | Buffer)[]) =>
  PublicKey.findProgramAddressSync(seeds.map((s) => (typeof s === 'string' ? Buffer.from(s) : s instanceof PublicKey ? s.toBuffer() : s)), program)[0]

/** The standard account of a wallet for a coin. */
export const accountOf = (mint: PublicKey, owner: PublicKey, program: PublicKey) => getAssociatedTokenAddressSync(mint, owner, true, program)
export const solAccountOf = (owner: PublicKey) => accountOf(SOL, owner, SOL_PROGRAM)

export const curveOf = (mint: PublicKey) => pda(PUMP, 'bonding-curve', mint)
/** pump.fun opens exactly one pool for a coin of its own, always at this address. */
export const poolOf = (mint: PublicKey) => pda(AMM, 'pool', Buffer.from([0, 0]), pda(PUMP, 'pool-authority', mint), mint, SOL)
export const curveVaultOf = (creator: PublicKey) => pda(PUMP, 'creator-vault', creator)
export const poolVaultOf = (creator: PublicKey) => pda(AMM, 'creator_vault', creator)
export const sharingOf = (mint: PublicKey) => pda(FEES, 'sharing-config', mint)
/** Made with the coin and never touched again, so its oldest transaction is the launch. */
export const birthmarkOf = (mint: PublicKey) => pda(MAYHEM, 'mayhem-state', mint)
/** A small account that each program keeps for everybody who trades. The first trade pays its rent. VOLUME_SIZE: its length on 28 Dec 2026, for when nobody can show one. */
export const volumeOf = (at: 'curve' | 'pool', user: PublicKey) => pda(at === 'curve' ? PUMP : AMM, 'user_volume_accumulator', user)
export const VOLUME_SIZE = 137

const PUMP_ALL = { global: pda(PUMP, 'global'), event_authority: pda(PUMP, '__event_authority'), program: PUMP, fee_config: pda(FEES, 'fee_config', PUMP), system_program: SYSTEM, associated_token_program: ASSOCIATED_TOKEN_PROGRAM_ID }
const AMM_ALL = { global_config: pda(AMM, 'global_config'), event_authority: pda(AMM, '__event_authority'), program: AMM, fee_config: pda(FEES, 'fee_config', AMM), system_program: SYSTEM, associated_token_program: ASSOCIATED_TOKEN_PROGRAM_ID }
/** In this order: pump.fun's settings, its fees, PumpSwap's settings, its fees. */
export const SETTINGS = [PUMP_ALL.global, PUMP_ALL.fee_config, AMM_ALL.global_config, AMM_ALL.fee_config]

// ---- Bytes -------------------------------------------------------------------

function write(which: Which, type: Type, v: unknown): Buffer {
  const num = (bytes: number) => { const b = Buffer.alloc(bytes); let n = BigInt.asUintN(bytes * 8, BigInt(v as bigint)); for (let i = 0; i < bytes; i++) { b[i] = Number(n & 255n); n >>= 8n } return b }
  if (type === 'string') { const t = Buffer.from(v as string, 'utf8'), n = Buffer.alloc(4); n.writeUInt32LE(t.length); return Buffer.concat([n, t]) }
  if (type === 'pubkey') return (v as PublicKey).toBuffer()
  if (type === 'bool') return Buffer.from([v ? 1 : 0])
  if (typeof type === 'string') return num(Number(type.slice(1)) / 8)
  if (type.vec) { const n = Buffer.alloc(4); n.writeUInt32LE((v as unknown[]).length); return Buffer.concat([n, ...(v as unknown[]).map((x) => write(which, type.vec!, x))]) }
  const fields = IDL[which].types[type.defined!.name] as [string, Type][]
  return Buffer.concat(fields.map(([name, t]) => write(which, t, (v as Record<string, unknown>)[name])))
}

interface Cursor { at: number }
/** Accounts from before a field was added are shorter. What is missing counts as zero, as it does for the programs. */
function readAs(which: Which, type: Type, b: Buffer, c: Cursor): unknown {
  const take = (n: number) => { const from = c.at; c.at += n; return b.subarray(from, from + n) }
  const count = () => { const n = take(4); return n.length === 4 ? n.readUInt32LE() : 0 }
  if (type === 'string') return take(count()).toString('utf8')
  if (type === 'pubkey') { const k = take(32); return k.length === 32 ? new PublicKey(k).toBase58() : SYSTEM.toBase58() }
  if (type === 'bool') return take(1)[0] === 1
  if (typeof type === 'string') {
    const bits = Number(type.slice(1)), raw = take(bits / 8)
    let v = 0n
    for (let i = raw.length - 1; i >= 0; i--) v = (v << 8n) | BigInt(raw[i]!)
    return type[0] === 'i' ? BigInt.asIntN(bits, v) : v
  }
  if (type.array) return Array.from({ length: type.array[1] }, () => readAs(which, type.array![0], b, c))
  if (type.vec) { const n = count(); return n > b.length ? [] : Array.from({ length: n }, () => readAs(which, type.vec!, b, c)) }
  if (type.option) return take(1)[0] ? readAs(which, type.option, b, c) : null
  const d = IDL[which].types[type.defined!.name]!
  return Array.isArray(d) ? Object.fromEntries(d.map(([name, t]) => [name, readAs(which, t, b, c)])) : (d.enum[take(1)[0] ?? 0] ?? null)
}

export interface CurveAccount {
  virtual_token_reserves: bigint; virtual_quote_reserves: bigint; real_token_reserves: bigint; real_quote_reserves: bigint; token_total_supply: bigint; complete: boolean; creator: string
  is_mayhem_mode: boolean; is_cashback_coin: boolean; quote_mint: string; is_holder_reward: boolean; creator_fee: bigint; initial_virtual_quote_reserves: bigint
}
export interface PoolAccount {
  base_mint: string; quote_mint: string; coin_creator: string; is_mayhem_mode: boolean; is_cashback_coin: boolean; is_holder_reward: boolean; virtual_quote_reserves: bigint; creator_fees: bigint
}
interface RawRates { lp_fee_bps: bigint; protocol_fee_bps: bigint; creator_fee_bps: bigint }
export interface FeeAccount { fee_tiers: { market_cap_lamports_threshold: bigint; fees: RawRates }[] }
export interface GlobalAccount {
  initial_virtual_token_reserves: bigint; initial_virtual_sol_reserves: bigint; initial_real_token_reserves: bigint; token_total_supply: bigint; pool_migration_fee: bigint
  create_v2_enabled: boolean; buyback_fee_recipients: string[]; block0_tax_bps: bigint
}
export interface SharingAccount { status: 'Paused' | 'Active'; mint: string; admin: string; admin_revoked: boolean; shareholders: { address: string; share_bps: bigint }[] }
interface Accounts { BondingCurve: CurveAccount; Pool: PoolAccount; Global: GlobalAccount; GlobalConfig: { buyback_fee_recipients: string[] }; FeeConfig: FeeAccount; SharingConfig: SharingAccount }
const HOME: Record<keyof Accounts, Which> = { BondingCurve: 'pump', Global: 'pump', Pool: 'amm', GlobalConfig: 'amm', FeeConfig: 'fees', SharingConfig: 'fees' }

/** Null unless the program that owns this kind of account really made it. */
export function readAccount<K extends keyof Accounts>(kind: K, a: { owner: PublicKey; data: Buffer | Uint8Array } | null | undefined): Accounts[K] | null {
  const which = HOME[kind]
  if (!a || a.owner.toBase58() !== IDL[which].program) return null
  const data = Buffer.from(a.data)
  return data.subarray(0, 8).toString('hex') === IDL[which].accounts[kind] ? (readAs(which, { defined: { name: kind } }, data, { at: 8 }) as Accounts[K]) : null
}

// ---- Events --------------------------------------------------------------------

export interface CurveTrade { mint: string; is_buy: boolean; user: string; quote_amount: bigint; token_amount: bigint; fee: bigint; creator_fee: bigint; virtual_token_reserves: bigint; virtual_quote_reserves: bigint; real_token_reserves: bigint; creator_fee_unclaimed: bigint }
/** The second part of a buy that filled the curve. */
export interface CurveEnd { mint: string; base_out: bigint; quote_in: bigint; fee: bigint; creator_fee: bigint; pool_base_reserves_after: bigint; pool_quote_reserves_after: bigint }
interface PoolTrade { pool: string; user: string; pool_base_token_reserves: bigint; pool_quote_token_reserves: bigint; virtual_quote_reserves: bigint; lp_fee: bigint; protocol_fee: bigint; coin_creator_fee: bigint; creator_fee_unclaimed: bigint }
export type ProgramEvent =
  | { name: 'TradeEvent'; data: CurveTrade } | { name: 'PostCompleteBuyEvent'; data: CurveEnd }
  | { name: 'BuyEvent'; data: PoolTrade & { base_amount_out: bigint; quote_amount_in: bigint; user_quote_amount_in: bigint } }
  | { name: 'SellEvent'; data: PoolTrade & { base_amount_in: bigint; quote_amount_out: bigint; user_quote_amount_out: bigint } }
  | { name: 'CreateEvent'; data: { mint: string; user: string; creator: string; name: string; symbol: string; uri: string } }
  | { name: 'CollectCreatorFeeEvent'; data: { creator: string; creator_fee: bigint; quote_mint: string } }
  | { name: 'CollectCoinCreatorFeeEvent'; data: { coin_creator: string; coin_creator_fee: bigint; /** Where it was paid to. The event does not name the coin it was paid in, and anybody can ask for any coin. */ coin_creator_token_account: string } }
  | { name: 'DistributeCreatorFeesEvent'; data: { mint: string; shareholders: { address: string; share_bps: bigint }[]; distributed: bigint; quote_mint: string } }

/** What Anchor puts in front of an event that a program sends to itself. */
const EVENT = 'e445a52e51cb9a1d'
/**
 * The events in a transaction, in the order in which they happened. Only the program itself can call itself with an event, it
 * checks a signature that nobody else can make. So a stranger's program cannot invent a trade or a payment.
 */
export function eventsIn(steps: TxFacts['inner']): ProgramEvent[] {
  const out: ProgramEvent[] = []
  for (const s of steps) {
    const which = s.program === IDL.pump.program ? 'pump' : s.program === IDL.amm.program ? 'amm' : null
    if (!which || s.data.subarray(0, 8).toString('hex') !== EVENT) continue
    const id = s.data.subarray(8, 16).toString('hex'), name = Object.keys(IDL[which].events).find((n) => IDL[which].events[n] === id)
    if (name) out.push({ name, data: readAs(which, { defined: { name } }, s.data, { at: 16 }) } as ProgramEvent)
  }
  return out
}

const isSol = (quote: string) => quote === SYSTEM.toBase58() || quote === SOL.toBase58()
/** Pairs with SOL say so with an empty address in some places and with wrapped SOL in others. */
export { isSol }

/** Creator fees of pump.fun that these events brought to a wallet, whoever asked for it. */
export function collectedFor(wallet: string, events: ProgramEvent[]): bigint {
  return events.reduce((sum, e) => {
    if (e.name === 'CollectCreatorFeeEvent') return e.data.creator === wallet && isSol(e.data.quote_mint) ? sum + e.data.creator_fee : sum
    if (e.name === 'CollectCoinCreatorFeeEvent') return e.data.coin_creator === wallet && e.data.coin_creator_token_account === solAccountOf(key(wallet)).toBase58() ? sum + e.data.coin_creator_fee : sum
    if (e.name !== 'DistributeCreatorFeesEvent' || !isSol(e.data.quote_mint)) return sum
    return e.data.shareholders.reduce((n, s) => (s.address === wallet ? n + (e.data.distributed * s.share_bps) / 10_000n : n), sum)
  }, 0n)
}

// ---- Instructions ----------------------------------------------------------------

/** args left off at the end keep the program's own default. */
function make(which: Which, name: string, args: unknown[], accounts: Record<string, PublicKey>, more: AccountMeta[] = []): TransactionInstruction {
  const d = IDL[which].instructions[name]!
  const keys = d.accounts.split(' ').map((a) => {
    const [, field, flags] = /^(\w+)([*!]*)$/.exec(a)!, pubkey = accounts[field!]
    if (!pubkey) throw new Error(`${name} needs ${field}`)
    return { pubkey, isWritable: flags!.includes('*'), isSigner: flags!.includes('!') }
  })
  return new TransactionInstruction({ programId: key(IDL[which].program), keys: [...keys, ...more], data: Buffer.concat([Buffer.from(d.id, 'hex'), ...args.map((v, i) => write(which, d.args[i]![1], v))]) })
}

export interface CreateWords { name: string; symbol: string; uri: string }
export function createCoin(mint: PublicKey, payer: PublicKey, creator: PublicKey, w: CreateWords): TransactionInstruction {
  const bonding_curve = curveOf(mint), sol_vault = pda(MAYHEM, 'sol-vault')
  return make('pump', 'create_v2', [w.name, w.symbol, w.uri, creator, false], {
    ...PUMP_ALL, mint, mint_authority: pda(PUMP, 'mint-authority'), bonding_curve, associated_bonding_curve: accountOf(mint, bonding_curve, COIN_PROGRAM), user: payer, token_program: COIN_PROGRAM,
    mayhem_program_id: MAYHEM, global_params: pda(MAYHEM, 'global-params'), sol_vault, mayhem_state: birthmarkOf(mint), mayhem_token_vault: accountOf(mint, sol_vault, COIN_PROGRAM),
  })
}

/** What a launch says, read back from its bytes. Null when it is anything but a plain launch of today's kind. */
export function readCreate(s: { program: string; accounts: string[]; data: Buffer }): (CreateWords & { mint: string; payer: string; curve: string; creator: string }) | null {
  const d = IDL.pump.instructions.create_v2!
  if (s.program !== IDL.pump.program || s.data.subarray(0, 8).toString('hex') !== d.id) return null
  const c = { at: 8 }, [name, symbol, uri, creator, mayhem] = d.args.slice(0, 5).map(([, t]) => readAs('pump', t, s.data, c)) as [string, string, string, string, boolean]
  if (mayhem || c.at !== s.data.length) return null
  const names = d.accounts.split(' ').map((a) => a.replace(/[*!]/g, '')), at = (n: string) => s.accounts[names.indexOf(n)]!
  return { name, symbol, uri, creator, mint: at('mint'), payer: at('user'), curve: at('bonding_curve') }
}

/** The coin that an instruction is about, or the pool where it says only that. Null for one that is not used here. */
export function subjectOf(s: { program: string; accounts: string[]; data: Buffer }): { mint: string } | { pool: string } | null {
  const id = s.data.subarray(0, 8).toString('hex'), d = Object.values(IDL).filter((p) => p.program === s.program).flatMap((p) => Object.values(p.instructions)).find((i) => i.id === id)
  if (!d) return null
  const names = d.accounts.split(' ').map((a) => a.replace(/[*!]/g, '')), at = (n: string) => s.accounts[names.indexOf(n)], mint = at('base_mint') ?? at('mint'), pool = at('pool')
  return mint ? { mint } : pool ? { pool } : null
}

/** recipient: one of the wallets that pump.fun names in its settings for its own buybacks. program: the token program of the coin. */
export interface Trader { mint: PublicKey; user: PublicKey; program: PublicKey; recipient: PublicKey }
const curveTrade = ({ mint, user, program, recipient }: Trader) => {
  const bonding_curve = curveOf(mint)
  return {
    ...PUMP_ALL, base_mint: mint, quote_mint: SOL, base_token_program: program, quote_token_program: SOL_PROGRAM, bonding_curve, associated_base_bonding_curve: accountOf(mint, bonding_curve, program),
    associated_quote_bonding_curve: solAccountOf(bonding_curve), user, associated_base_user: accountOf(mint, user, program), associated_quote_user: solAccountOf(user),
    user_volume_accumulator: volumeOf('curve', user), buyback_fee_recipient: recipient,
  }
}
/** Pays plain SOL. The coin account of the buyer has to exist. */
export const curveBuyIx = (t: Trader, quoteIn: bigint, minOut: bigint) => make('pump', 'buy_exact_quote_in_v3', [quoteIn, minOut], curveTrade(t))
export const curveSellIx = (t: Trader, coin: bigint, minOut: bigint) => make('pump', 'sell_v3', [coin, minOut], curveTrade(t))

const poolTrade = ({ mint, user, program, recipient }: Trader) => {
  const pool = poolOf(mint)
  return {
    ...AMM_ALL, pool, user, base_mint: mint, quote_mint: SOL, user_base_token_account: accountOf(mint, user, program), user_quote_token_account: solAccountOf(user), pool_base_token_account: accountOf(mint, pool, program),
    pool_quote_token_account: solAccountOf(pool), base_token_program: program, quote_token_program: SOL_PROGRAM, user_volume_accumulator: volumeOf('pool', user), buyback_fee_recipient: solAccountOf(recipient),
  }
}
/** Pays wrapped SOL, so it needs that account too. */
export const poolBuyIx = (t: Trader, quoteIn: bigint, minOut: bigint) => make('amm', 'buy_exact_quote_in_v2', [quoteIn, minOut], poolTrade(t))
export const poolSellIx = (t: Trader, coin: bigint, minOut: bigint) => make('amm', 'sell_v2', [coin, minOut], poolTrade(t))

export const openAccount = (payer: PublicKey, owner: PublicKey, mint: PublicKey, program: PublicKey) => createAssociatedTokenAccountIdempotentInstruction(payer, accountOf(mint, owner, program), owner, mint, program)
/** Puts plain SOL of the owner into its wrapped account, which has to exist. */
export const wrap = (owner: PublicKey, lamports: bigint) => [SystemProgram.transfer({ fromPubkey: owner, toPubkey: solAccountOf(owner), lamports }), createSyncNativeInstruction(solAccountOf(owner))]
/** All wrapped SOL of the owner becomes plain SOL again, with the rent of the account. */
export const unwrap = (owner: PublicKey) => createCloseAccountInstruction(solAccountOf(owner), owner, owner)

// Creator fees wait in the curve and in the pool. A sweep takes them to a vault of the creator, and from there they are paid
// out. earner: the creator on the chain, which is the treasury, or the fee sharing of the coin.

const curveVaults = (earner: PublicKey) => { const v = curveVaultOf(earner); return [v, solAccountOf(v)] as const }
export function sweepCurve(mint: PublicKey, payer: PublicKey, earner: PublicKey): TransactionInstruction {
  const bonding_curve = curveOf(mint), [recipient, associated_quote_recipient] = curveVaults(earner)
  return make('pump', 'sweep_creator_fee', [], { ...PUMP_ALL, payer, base_mint: mint, quote_mint: SOL, quote_token_program: SOL_PROGRAM, bonding_curve, associated_quote_bonding_curve: solAccountOf(bonding_curve), recipient, associated_quote_recipient })
}
export function sweepPool(mint: PublicKey, payer: PublicKey, earner: PublicKey): TransactionInstruction {
  const pool = poolOf(mint), recipient = poolVaultOf(earner)
  return make('amm', 'sweep_creator_fee', [], { ...AMM_ALL, payer, pool, quote_mint: SOL, quote_token_program: SOL_PROGRAM, pool_quote_token_account: solAccountOf(pool), recipient, recipient_token_account: solAccountOf(recipient) })
}
/** From the vault of the pool to that of the curve, so that one payment brings both. */
export function joinVaults(payer: PublicKey, earner: PublicKey): TransactionInstruction {
  const authority = poolVaultOf(earner), [pump_creator_vault, pump_creator_vault_ata] = curveVaults(earner)
  return make('amm', 'transfer_creator_fees_to_pump_v2', [], { ...AMM_ALL, payer, quote_mint: SOL, token_program: SOL_PROGRAM, coin_creator: earner, coin_creator_vault_authority: authority, coin_creator_vault_ata: solAccountOf(authority), pump_creator_vault, pump_creator_vault_ata })
}
/** Pays the vault out to the creator, all but the rent the vault keeps. */
export function collect(creator: PublicKey): TransactionInstruction {
  const [creator_vault, creator_vault_token_account] = curveVaults(creator)
  return make('pump', 'collect_creator_fee_v2', [], { ...PUMP_ALL, creator, creator_token_account: solAccountOf(creator), creator_vault, creator_vault_token_account, quote_mint: SOL, quote_token_program: SOL_PROGRAM })
}
/** The same for a coin with fee sharing. to: everybody who has a share, in the order of the account. */
export function distribute(mint: PublicKey, payer: PublicKey, to: PublicKey[]): TransactionInstruction {
  const sharing_config = sharingOf(mint), [creator_vault, creator_vault_quote_token_account] = curveVaults(sharing_config)
  return make('pump', 'distribute_creator_fees_v2', [false], { ...PUMP_ALL, payer, mint, bonding_curve: curveOf(mint), sharing_config, creator_vault, creator_vault_quote_token_account, quote_mint: SOL, quote_token_program: SOL_PROGRAM },
    to.map((pubkey) => ({ pubkey, isSigner: false, isWritable: true })))
}

/** The creator hands its fees to a fee sharing of the coin, which at first names only the creator itself. */
export function shareFees(mint: PublicKey, creator: PublicKey, moved: boolean): TransactionInstruction {
  return make('fees', 'create_fee_sharing_config', [], {
    event_authority: pda(FEES, '__event_authority'), program: FEES, payer: creator, global: PUMP_ALL.global, mint, sharing_config: sharingOf(mint), system_program: SYSTEM, bonding_curve: curveOf(mint), pump_program: PUMP,
    pump_event_authority: PUMP_ALL.event_authority,
    // An account that is not needed is named by the program itself, as Anchor wants it.
    pool: moved ? poolOf(mint) : FEES, pump_amm_program: moved ? AMM : FEES, pump_amm_event_authority: moved ? AMM_ALL.event_authority : FEES,
  })
}
/** Everything to one other wallet, and for good: pump.fun allows this once for each coin. */
export function giveShares(mint: PublicKey, creator: PublicKey, to: PublicKey, moved: boolean): TransactionInstruction {
  const sharing_config = sharingOf(mint), [pump_creator_vault, pump_creator_vault_ata] = curveVaults(sharing_config), coin_creator_vault_authority = poolVaultOf(sharing_config)
  return make('fees', 'update_fee_shares_v2', [[{ address: to, share_bps: 10_000 }]], {
    event_authority: pda(FEES, '__event_authority'), program: FEES, authority: creator, global: PUMP_ALL.global, mint, sharing_config, bonding_curve: curveOf(mint), pump_creator_vault, pump_creator_vault_ata,
    system_program: SYSTEM, pump_program: PUMP, pump_event_authority: PUMP_ALL.event_authority, pump_amm_program: AMM, amm_event_authority: AMM_ALL.event_authority, quote_mint: SOL, token_program: SOL_PROGRAM,
    associated_token_program: ASSOCIATED_TOKEN_PROGRAM_ID, coin_creator_vault_authority, coin_creator_vault_ata: solAccountOf(coin_creator_vault_authority),
  // The IDL does not name these two: whoever has a share so far, and the pool.
  }, [creator, ...(moved ? [poolOf(mint)] : [])].map((pubkey) => ({ pubkey, isSigner: false, isWritable: true })))
}
