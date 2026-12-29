import { PublicKey } from '@solana/web3.js'
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from '@solana/spl-token'

// What stands in the account of a coin: which token program it belongs to, how many there are, and its name. Coins of
// pump.fun carry their name in this account. Older ones have it in an account of Metaplex.

const METADATA = new PublicKey('metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s')
export const metadataAddress = (mint: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from('metadata'), METADATA.toBuffer(), mint.toBuffer()], METADATA)[0]

type Account = { owner: PublicKey; data: Buffer | Uint8Array } | null | undefined
export interface Words { name: string; symbol: string; uri: string }
export interface MintFacts {
  program: PublicKey
  supply: bigint
  decimals: number
  /** Somebody can still make more of it, or freeze it. */
  open: boolean
  /** Numbers of the extra powers a coin of the newer token program has. 18 and 19 are only its name. */
  extras: number[]
  words: Words | null
}

const TOKEN_METADATA = 19
/** Three strings of Borsh in a row. Programs fill them up with zeros. */
function words(b: Buffer, from: number): Words | null {
  let at = from
  const text = () => {
    const end = at + 4 + b.readUInt32LE(at)
    if (end > b.length) throw new RangeError('too short')
    const value = b.toString('utf8', at + 4, end)
    at = end
    // eslint-disable-next-line no-control-regex
    return value.replace(/[\0-\x1f\x7f]/g, '').trim()
  }
  try { return { name: text(), symbol: text(), uri: text() } } catch { return null }
}

/** Null for anything that is not a coin. */
export function readMint(a: Account): MintFacts | null {
  if (!a) return null
  const b = Buffer.from(a.data), newer = a.owner.equals(TOKEN_2022_PROGRAM_ID)
  if ((!newer && !a.owner.equals(TOKEN_PROGRAM_ID)) || b.length < 82 || (b.length > 82 && b[165] !== 1) || b[45] !== 1) return null
  const out: MintFacts = { program: a.owner, supply: b.readBigUInt64LE(36), decimals: b[44]!, open: b.readUInt32LE(0) !== 0 || b.readUInt32LE(46) !== 0, extras: [], words: null }
  for (let at = 166; newer && at + 4 <= b.length;) {
    const kind = b.readUInt16LE(at), size = b.readUInt16LE(at + 2)
    if (kind === 0) break
    out.extras.push(kind)
    // Who may change it and which coin it is for stand in front of the words.
    if (kind === TOKEN_METADATA) out.words = words(b.subarray(at + 4, at + 4 + size), 64)
    at += 4 + size
  }
  return out
}

/** Name, ticker and details address from the account of Metaplex. Null when it belongs to another coin. */
export function readMetaplex(a: Account, mint: PublicKey): Words | null {
  const b = a?.owner.equals(METADATA) ? Buffer.from(a.data) : null
  return b && b[0] === 4 && b.subarray(33, 65).equals(mint.toBuffer()) ? words(b, 65) : null
}

/** Powers that would let somebody take coins, stop transfers or keep a part of each one. */
export const isPlain = (m: MintFacts) => !m.open && m.extras.every((e) => e === 18 || e === TOKEN_METADATA)
