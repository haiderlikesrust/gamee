import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import bs58 from 'bs58'
import nacl from 'tweetnacl'
import { env } from '../src/lib/server/env'
import { keeperPath, keeperSecretKey, opsAddress } from '../src/lib/server/chain/keys'

// Run once before the first launch, and any time to check the setup.
// Safe to repeat: it never replaces a key and only creates a curve config when none fits.

/** Enough for a curve config and a few hundred claims and prizes. */
const WANT_SOL = 0.1
const LOW_SOL = 0.05

async function main() {
  const { CHAIN_MODE: mode } = env()
  if (mode === 'demo') {
    console.log('CHAIN_MODE is demo, which needs no setup. To use real wallets, set CHAIN_MODE=devnet in .env.local and run this again.')
    return
  }

  const file = keeperPath()
  if (!existsSync(file)) {
    mkdirSync(path.dirname(file), { recursive: true })
    // "wx" fails instead of overwriting if another run created it a moment ago.
    writeFileSync(file, JSON.stringify([...nacl.sign.keyPair().secretKey]), { flag: 'wx', mode: 0o600 })
    console.log(`Created a keeper key at ${file}. Back it up: half of every trading fee is claimed with it.`)
  }
  const keeper = bs58.encode(nacl.sign.keyPair.fromSecretKey(keeperSecretKey()).publicKey)

  const { meteoraAdapter } = await import('../src/lib/server/chain/meteora')
  const adapter = meteoraAdapter()
  await adapter.rightNetwork()
  const balance = Number(await adapter.quoteBalance(keeper)) / 1e9
  console.log(`
Network        ${mode} (${new URL(env().RPC_URL ?? 'https://api.devnet.solana.com').host})
Keeper wallet  ${keeper}
               ${balance.toFixed(4)} SOL. Pays network fees and signs fee claims.
Expenses to    ${opsAddress()}`)

  if (balance < 0.02) {
    throw new Error(`The keeper needs SOL before it can do anything. Send ${WANT_SOL} SOL to ${keeper}${mode === 'devnet' ? ' (free at https://faucet.solana.com)' : ''} and run this again.`)
  }

  const price = await adapter.solUsd()
  const started = Date.now()
  const config = await adapter.ensureConfig(price)
  const raise = Number(config.quoteTarget) / 1e9
  const percent = (bps: number) => `${(bps / 100).toFixed(2)}%`
  console.log(`
SOL price      $${price.toFixed(2)}
Curve config   ${config.address}
               ${config.createdAt >= started ? 'Created now.' : `Reused. Made ${new Date(config.createdAt).toISOString().slice(0, 16).replace('T', ' ')} UTC at $${config.solUsd.toFixed(2)}.`}
Coins start at $${config.startCapUsd.toLocaleString('en-US')} and bond at $${config.bondCapUsd.toLocaleString('en-US')}, after ${raise.toFixed(2)} SOL ($${Math.round(raise * price).toLocaleString('en-US')}) of buys.

Each trade pays ${percent(config.feeBps)}
  ${percent(config.feeBps * 0.4)} to the expenses wallet
  ${percent(config.feeBps * 0.4)} to the game's own treasury
  ${percent(config.feeBps * 0.2)} to Meteora

Payouts        ${env().PAYOUTS_ENABLED ? 'on: treasuries pay prizes, burn coins and pay for building' : 'off: nothing leaves a treasury until PAYOUTS_ENABLED=true'}
${balance < LOW_SOL ? `\nThe keeper is a little low. Top it up to ${WANT_SOL} SOL so claims keep running.\n` : '\nReady to launch.\n'}`)
}

main().then(() => process.exit(0), (e: unknown) => {
  console.error(`\n${e instanceof Error ? e.message : String(e)}`)
  process.exit(1)
})
