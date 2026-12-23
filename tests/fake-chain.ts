import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import BN from 'bn.js'
import bs58 from 'bs58'
import { CpAmm, derivePositionAddress } from '@meteora-ag/cp-amm-sdk'
import { DAMM_V2_MIGRATION_FEE_ADDRESS, DynamicBondingCurveClient, deriveDammV2PoolAddress, deriveDbcPoolAddress } from '@meteora-ag/dynamic-bonding-curve-sdk'
import { AccountLayout, NATIVE_MINT, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from '@solana/spl-token'
import { Connection, Keypair, PublicKey, VersionedTransaction } from '@solana/web3.js'

// Answers like a Solana RPC, on this computer only. Its accounts are written with Meteora's own layouts, so the code that
// reads the real chain runs here unchanged. It keeps what is sent to it and executes nothing.

interface Account { owner: PublicKey; data: Buffer; lamports: number }
interface IdlType { name: string; type: { kind: string; fields?: { name: string; type: unknown }[]; variants?: { name: string }[] } }

const METADATA = new PublicKey('metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s')

/** Every field of an account set to nothing, from the program's own description. */
function blank(idl: { types: IdlType[] }, type: unknown): unknown {
  if (type === 'pubkey') return PublicKey.default
  if (type === 'bool') return false
  if (typeof type === 'string') return /^[ui](8|16|32)$/.test(type) ? 0 : new BN(0)
  const t = type as { array?: [unknown, number]; defined?: { name: string }; option?: unknown }
  if (t.array) return Array.from({ length: t.array[1] }, () => blank(idl, t.array![0]))
  if (!t.defined) return null
  const { type: shape } = idl.types.find((x) => x.name === t.defined!.name)!
  return Object.fromEntries((shape.fields ?? []).map((f) => [f.name, blank(idl, f.type)]))
}

type Coder = { idl: unknown; programId: PublicKey; coder: { accounts: { accountLayouts: Map<string, { discriminator: number[]; layout: { encode(value: unknown, to: Buffer): number } }> } } }
function encode(program: Coder, name: string, change: (v: Record<string, any>) => void): Account { // eslint-disable-line @typescript-eslint/no-explicit-any
  const v = blank(program.idl as { types: IdlType[] }, { defined: { name } }) as Record<string, unknown>
  change(v)
  // Not with the coder's own encode(): its buffer is only 1000 bytes, and some accounts are longer.
  const { discriminator, layout } = program.coder.accounts.accountLayouts.get(name)!
  const data = Buffer.alloc(20_000)
  return { owner: program.programId, data: Buffer.concat([Buffer.from(discriminator), data.subarray(0, layout.encode(v, data))]), lamports: 5_000_000 }
}

export async function fakeChain() {
  const accounts = new Map<string, Account>()
  const signatures = new Map<string, { signature: string; blockTime: number }[]>()
  const transactions = new Map<string, unknown>()
  const calls: string[] = []
  const sent: VersionedTransaction[] = []
  let landed: ((tx: VersionedTransaction) => void) | undefined
  const json = (a: Account) => ({ data: [a.data.toString('base64'), 'base64'], executable: false, lamports: a.lamports, owner: a.owner.toBase58(), rentEpoch: 0, space: a.data.length })
  const at = <T>(value: T) => ({ context: { slot: 1 }, value })

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function answer(method: string, p: any[]): unknown {
    const entries = () => [...accounts].map(([pubkey, a]) => ({ pubkey, a }))
    switch (method) {
      case 'getGenesisHash': return 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG'
      case 'getLatestBlockhash': return at({ blockhash: Keypair.generate().publicKey.toBase58(), lastValidBlockHeight: 1000 })
      case 'getBalance': return at(accounts.get(p[0])?.lamports ?? 0)
      case 'getMinimumBalanceForRentExemption': return 2_039_280
      case 'getAccountInfo': { const a = accounts.get(p[0]); return at(a ? json(a) : null) }
      case 'getMultipleAccounts': return at((p[0] as string[]).map((k) => { const a = accounts.get(k); return a ? json(a) : null }))
      case 'getProgramAccounts': {
        const filters = (p[1]?.filters ?? []) as { dataSize?: number; memcmp?: { offset: number; bytes: string; encoding?: string } }[]
        return entries().filter(({ a }) => a.owner.toBase58() === p[0] && filters.every((f) => {
          if (f.dataSize !== undefined) return a.data.length === f.dataSize
          const want = f.memcmp!.encoding === 'base64' ? Buffer.from(f.memcmp!.bytes, 'base64') : Buffer.from(bs58.decode(f.memcmp!.bytes))
          return a.data.subarray(f.memcmp!.offset, f.memcmp!.offset + want.length).equals(want)
        })).map(({ pubkey, a }) => ({ pubkey, account: json(a) }))
      }
      case 'getTokenAccountsByOwner': return at(entries().filter(({ a }) => {
        if (![TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID].some((t) => t.equals(a.owner)) || a.data.length !== 165) return false
        const t = AccountLayout.decode(a.data)
        return t.owner.toBase58() === p[0] && (p[1].mint ? t.mint.toBase58() === p[1].mint : a.owner.toBase58() === p[1].programId)
      }).map(({ pubkey, a }) => ({ pubkey, account: json(a) })))
      case 'getSignaturesForAddress': return (signatures.get(p[0]) ?? []).map((s) => ({ ...s, slot: 1, err: null, memo: null, confirmationStatus: 'finalized' }))
      case 'getTransaction': return transactions.get(p[0]) ?? null
      case 'getSignatureStatuses': return at((p[0] as string[]).map((s) => (transactions.has(s) ? { slot: 1, confirmations: null, err: null, confirmationStatus: 'finalized' } : null)))
      case 'getBlockHeight': return 1
      case 'sendTransaction': {
        const tx = VersionedTransaction.deserialize(Buffer.from(p[0] as string, 'base64'))
        const signature = bs58.encode(tx.signatures[0]!)
        if (!transactions.has(signature)) { landed?.(tx); sent.push(tx); transactions.set(signature, null) }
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
  const dbc = new DynamicBondingCurveClient(connection, 'confirmed').state as unknown as { program: Coder }
  const amm = new CpAmm(connection) as unknown as { _program: Coder }
  const put = (address: PublicKey, a: Account) => { accounts.set(address.toBase58(), a); return address }

  function token(owner: PublicKey, mint: PublicKey, amount: bigint, program = TOKEN_PROGRAM_ID, address = Keypair.generate().publicKey) {
    const data = Buffer.alloc(AccountLayout.span)
    AccountLayout.encode({ mint, owner, amount, delegateOption: 0, delegate: PublicKey.default, state: 1, isNativeOption: 0, isNative: 0n, delegatedAmount: 0n, closeAuthorityOption: 0, closeAuthority: PublicKey.default }, data)
    return put(address, { owner: program, data, lamports: 2_039_280 })
  }
  const text = (v: string, size: number) => { const b = Buffer.alloc(4 + size); b.writeUInt32LE(size); b.write(v, 4); return b }

  return {
    url, connection, calls, sent, accounts, token,
    close: () => server.close(),
    /** What a transaction does to the accounts, because no program runs here. Throwing is an answer too. */
    onSend: (fn: typeof landed) => { landed = fn },
    sol: (owner: PublicKey, lamports: number) => put(owner, { owner: PublicKey.default, data: Buffer.alloc(0), lamports }),
    curve: (feeClaimer: PublicKey) => put(Keypair.generate().publicKey, encode(dbc.program, 'poolConfig', (c) => {
      Object.assign(c, { quoteMint: NATIVE_MINT, feeClaimer, migrationQuoteThreshold: new BN(1_000_000), migrationFeeOption: 6, migrationOption: 1 })
    })),
    coin(o: { mint: PublicKey; config: PublicKey; creator: PublicKey; fees: number; wallet: PublicKey; at: number; name?: string; symbol?: string; uri?: string; bonded?: boolean }) {
      const pool = put(deriveDbcPoolAddress(NATIVE_MINT, o.mint, o.config), encode(dbc.program, 'virtualPool', (v) => {
        Object.assign(v.poolState, { config: o.config, creator: o.creator, baseMint: o.mint, creatorQuoteFee: new BN(o.fees), isMigrated: o.bonded ? 1 : 0 })
      }))
      const details = PublicKey.findProgramAddressSync([Buffer.from('metadata'), METADATA.toBuffer(), o.mint.toBuffer()], METADATA)[0]
      if (o.name !== undefined) put(details, { owner: METADATA, lamports: 1, data: Buffer.concat([Buffer.from([4]), Buffer.alloc(32), o.mint.toBuffer(), text(o.name, 32), text(o.symbol ?? '', 10), text(o.uri ?? '', 200), Buffer.alloc(20)]) })
      const signature = bs58.encode(Buffer.from(Keypair.generate().secretKey))
      signatures.set(details.toBase58(), [{ signature, blockTime: o.at }])
      transactions.set(signature, {
        slot: 1, blockTime: o.at, version: 0, meta: null,
        transaction: { signatures: [signature], message: { header: { numRequiredSignatures: 3, numReadonlySignedAccounts: 0, numReadonlyUnsignedAccounts: 0 }, accountKeys: [o.wallet, o.mint, o.creator].map((k) => k.toBase58()), recentBlockhash: PublicKey.default.toBase58(), instructions: [], addressTableLookups: [] } },
      })
      return { pool, signature }
    },
    /** The pool that takes over after bonding. fees: per unit of liquidity, as the program counts them. */
    damm: (mint: PublicKey, feePerLiquidity = 0) => put(deriveDammV2PoolAddress(DAMM_V2_MIGRATION_FEE_ADDRESS[6]!, mint, NATIVE_MINT), encode(amm._program, 'pool', (p) => {
      const perLiquidity = Buffer.alloc(32)
      perLiquidity.writeUInt32LE(feePerLiquidity, 8)
      Object.assign(p, { tokenAMint: mint, tokenBMint: NATIVE_MINT, feeBPerLiquidity: [...perLiquidity] })
    })),
    position(pool: PublicKey, owner: PublicKey, liquidity: bigint) {
      const nft = Keypair.generate().publicKey
      const account = token(owner, nft, 1n, TOKEN_2022_PROGRAM_ID)
      put(derivePositionAddress(nft), encode(amm._program, 'position', (p) => Object.assign(p, { pool, nftMint: nft, permanentLockedLiquidity: new BN(liquidity.toString()) })))
      return { nft, account }
    },
  }
}
