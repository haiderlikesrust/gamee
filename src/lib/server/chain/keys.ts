import { createHmac } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import bs58 from 'bs58'
import nacl from 'tweetnacl'
import { env } from '../env'

// Every key the server can sign with. Secret keys leave this file only to be
// handed to a signer: never log, store or return them from an API.
// Uses tweetnacl so that addresses are available without loading web3.js.

const DEMO_SEED = 'coinop-demo-mode-only-not-a-secret'

function derive(label: string): nacl.SignKeyPair {
  const seed = env().TREASURY_SEED ?? (env().CHAIN_MODE === 'demo' ? DEMO_SEED : undefined)
  if (!seed) throw new Error('TREASURY_SEED is not set, so game treasuries cannot be opened. Add it to .env.local.')
  return nacl.sign.keyPair.fromSeed(createHmac('sha256', seed).update(label).digest())
}

/** Same seed and game id always give the same wallet. Changing this label orphans every treasury. */
const treasuryPair = (gameId: string) => derive(`coinop-treasury:v1:${gameId}`)

export const treasurySecretKey = (gameId: string): Uint8Array => treasuryPair(gameId).secretKey
export const treasuryAddress = (gameId: string): string => bs58.encode(treasuryPair(gameId).publicKey)

export function isAddress(value: string): boolean {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value)) return false
  return bs58.decode(value).length === 32
}

/** Where the expenses share goes. Only the address is known here, by design. */
export function opsAddress(): string {
  const configured = env().OPS_WALLET
  if (!configured) {
    if (env().CHAIN_MODE !== 'demo') throw new Error('OPS_WALLET is not set. It receives the expenses share of every trading fee.')
    return bs58.encode(derive('coinop-ops:demo').publicKey)
  }
  if (!isAddress(configured)) throw new Error('OPS_WALLET is not a valid Solana address.')
  return configured
}

export const keeperPath = () => path.resolve(/* turbopackIgnore: true */ process.cwd(), env().KEEPER_KEYPAIR_PATH)

/** The keeper pays network fees, creates curve configs and signs fee claims. */
export function keeperSecretKey(): Uint8Array {
  const file = keeperPath()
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
