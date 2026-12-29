import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import bs58 from 'bs58'
import nacl from 'tweetnacl'
import { env } from '../src/lib/server/env'
import { keeperPath, keeperSecretKey, opsAddress } from '../src/lib/server/chain/keys'

// Run once before the first launch, and any time to check the setup.
// Safe to repeat: it never replaces a key and sends nothing.

/** Enough for a few hundred claims, and for prizes to about a hundred wallets that never held the coin. */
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
    console.log(`Created a keeper key at ${file}. Back it up. It pays the network fees and holds nothing else.`)
  }
  const keeper = bs58.encode(nacl.sign.keyPair.fromSecretKey(keeperSecretKey()).publicKey)

  const { pumpAdapter } = await import('../src/lib/server/chain/pump')
  const adapter = pumpAdapter()
  await adapter.rightNetwork()
  const sol = async (address: string) => Number(await adapter.quoteBalance(address)) / 1e9
  const balance = await sol(keeper), ops = await sol(opsAddress()), rent = Number(await adapter.rent(0)) / 1e9
  console.log(`
Network        ${mode} (${new URL(env().RPC_URL ?? 'https://api.devnet.solana.com').host})
Keeper wallet  ${keeper}
               ${balance.toFixed(4)} SOL. Pays network fees and nothing else.
Expenses to    ${opsAddress()}
               ${ops.toFixed(4)} SOL.`)

  if (balance < 0.02) {
    throw new Error(`The keeper needs SOL before it can do anything. Send ${WANT_SOL} SOL to ${keeper}${mode === 'devnet' ? ' (free at https://faucet.solana.com)' : ''} and run this again.`)
  }

  const price = await adapter.solUsd(), { launches } = await adapter.today(), t = await adapter.launchTerms()
  const percent = (bps: number) => `${(bps / 100).toFixed(2)}%`, usd = (n: number) => `$${Math.round(n * price).toLocaleString('en-US')}`
  const top = t.steps.reduce((x, y) => (y.creatorBps > x.creatorBps ? y : x)), last = t.steps.at(-1)!
  console.log(`
SOL price      $${price.toFixed(2)}
pump.fun       ${launches ? 'takes new coins.' : 'takes NO new coins right now, so nobody can launch.'}
Coins start at ${t.startCapSol.toFixed(2)} SOL (${usd(t.startCapSol)}) and move to PumpSwap at ${t.fullCapSol.toFixed(0)} SOL (${usd(t.fullCapSol)}).

Each trade on the curve pays ${percent(t.fees.totalBps)}, and ${percent(t.fees.creatorBps)} of it is for the game.
On PumpSwap the game gets ${percent(top.creatorBps)} from ${top.capSol.toLocaleString('en-US')} SOL on, falling to ${percent(last.creatorBps)} above ${last.capSol.toLocaleString('en-US')} SOL.
Until the AI has built the first version of a game all of that pays the AI. After that one half does, and the other half stays in the treasury.

Payouts        ${env().PAYOUTS_ENABLED ? 'on: treasuries pay prizes, burn coins and pay for building' : 'off: nothing leaves a treasury until PAYOUTS_ENABLED=true'}
${ops < rent ? `\nThe expenses address is empty. Send it ${Math.ceil(rent * 1e4) / 1e4} SOL once, because Solana refuses smaller first payments to it, and small claims would wait.\n` : ''}${balance < LOW_SOL ? `\nThe keeper is a little low. Top it up to ${WANT_SOL} SOL so claims keep running.\n` : launches ? '\nReady to launch.\n' : ''}`)
}

main().then(() => process.exit(0), (e: unknown) => {
  console.error(`\n${e instanceof Error ? e.message : String(e)}`)
  process.exit(1)
})
