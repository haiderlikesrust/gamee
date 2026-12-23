import { createHash, createHmac } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import bs58 from 'bs58'
import nacl from 'tweetnacl'
import { env } from '../env'

// Every key the server can sign with. Secret keys leave this file only to be
// handed to a signer: never log, store or return them from an API.
// Uses tweetnacl so that addresses are available without loading web3.js.

const DEMO_SEED = 'coinop-demo-mode-only-not-a-secret'

const derive = (seed: string, label: string) => nacl.sign.keyPair.fromSeed(createHmac('sha256', seed).update(label).digest())

/**
 * The wallet of one coin's game. It needs nothing but the seed and the coin's address, and that address is on the chain
 * for good, so no database is needed to open a treasury. Changing this label orphans every treasury.
 * Nobody can pick an address that leads to somebody else's treasury: the server makes the coin's key, and another
 * address always leads to another wallet.
 */
export const treasuryPair = (seed: string, mint: string): nacl.SignKeyPair => derive(seed, `coinop-treasury:v2:${mint}`)

/** Newest first. The second one only exists while games move away from a seed that somebody else has seen. npm run keys asks without the rest of the settings. */
export function seeds({ TREASURY_SEED, TREASURY_SEED_OLD, CHAIN_MODE }: { TREASURY_SEED?: string; TREASURY_SEED_OLD?: string; CHAIN_MODE?: string } = env()): string[] {
  const newest = TREASURY_SEED ?? (CHAIN_MODE === 'demo' ? DEMO_SEED : undefined)
  if (!newest) throw new Error('TREASURY_SEED is not set, so game treasuries cannot be opened. Add it to .env.local.')
  return TREASURY_SEED_OLD ? [newest, TREASURY_SEED_OLD] : [newest]
}

const addressOf = (pair: nacl.SignKeyPair) => bs58.encode(pair.publicKey)

/** Where the treasury of a coin is that launches now. The one of a coin that exists stands in games.treasury and in GameRef. */
export const treasuryAddress = (mint: string): string => addressOf(treasuryPair(seeds()[0]!, mint))

/** Every wallet that could be the treasury of this coin, newest seed first. */
export const treasuryAddresses = (mint: string, from = seeds()): string[] => from.map((s) => addressOf(treasuryPair(s, mint)))

/** The key of exactly this wallet, whichever seed made it. */
export function treasurySecretKey(mint: string, treasury: string): Uint8Array {
  const pair = seeds().map((s) => treasuryPair(s, mint)).find((p) => addressOf(p) === treasury)
  if (!pair) throw new Error(`TREASURY_SEED does not open the treasury ${treasury} of the coin ${mint}. It was made with another seed.`)
  return pair.secretKey
}

/** A coin that does not exist yet. Its key signs the launch once and is worth nothing after that. */
export interface NewCoin { mint: string; secretKey: Uint8Array }
export function newCoin(): NewCoin {
  const pair = nacl.sign.keyPair()
  return { mint: addressOf(pair), secretKey: pair.secretKey }
}

/**
 * What we call the game of a coin. It follows from the coin, so a database that is made again from the chain gives every
 * game the name that its folder in data/games and its payments on the chain already have.
 * Lowercase only: it is also a folder name, and Windows ignores case.
 */
export const gameIdOf = (mint: string): string =>
  BigInt(`0x${createHash('sha256').update(`coinop-game:v1:${mint}`).digest('hex')}`).toString(36).padStart(50, '0').slice(-16)

export function isAddress(value: string): boolean {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value)) return false
  return bs58.decode(value).length === 32
}

/** Where the expenses share goes. Only the address is known here, by design. */
export function opsAddress(): string {
  const configured = env().OPS_WALLET
  if (!configured) {
    if (env().CHAIN_MODE !== 'demo') throw new Error('OPS_WALLET is not set. It receives the expenses share of every trading fee.')
    return addressOf(derive(DEMO_SEED, 'coinop-ops:demo'))
  }
  if (!isAddress(configured)) throw new Error('OPS_WALLET is not a valid Solana address.')
  return configured
}

export const keeperPath = () => path.resolve(/* turbopackIgnore: true */ process.cwd(), env().KEEPER_KEYPAIR_PATH)

/** The keeper pays network fees, creates curve configs and signs fee claims. */
export function keeperSecretKey(file = keeperPath()): Uint8Array {
  if (!existsSync(/* turbopackIgnore: true */ file)) throw new Error(`No keeper key at ${file}. Run "npm run chain:setup" to create one.`)
  let bytes: unknown
  try {
    bytes = JSON.parse(readFileSync(/* turbopackIgnore: true */ file, 'utf8'))
  } catch {
    bytes = null
  }
  if (!Array.isArray(bytes) || bytes.length !== 64 || !bytes.every((b) => Number.isInteger(b) && b >= 0 && b <= 255)) {
    throw new Error(`The keeper key at ${file} is not a Solana keypair file (a JSON list of 64 numbers).`)
  }
  return Uint8Array.from(bytes as number[])
}
