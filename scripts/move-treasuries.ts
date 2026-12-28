import { existsSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { finder } from '../src/lib/server/chain/find'
import { isAddress } from '../src/lib/server/chain/keys'
import { mover } from '../src/lib/server/chain/move'
import { dataPath, env } from '../src/lib/server/env'
import { bothSeeds, moveOne, tasks, workerRuns, type Task } from '../src/lib/server/move-treasuries'
import { payoutsHeld } from '../src/lib/server/stops'
import { terminal } from './keys/terminal'

// Somebody else has seen the seed: takes every treasury to the wallet of a new one. docs/EMERGENCY.md has the steps
// around it, because the site has to stand still meanwhile.
//
//   npm run move-treasuries              shows what would move, and changes nothing
//   npm run move-treasuries -- --really  moves it, after you typed a word. Safe to run again: it does what is left
//   npm run move-treasuries -- --coin <address>  also a coin that never had a claim. Can be there many times
//
// pump.fun lets the right to the creator fees of a coin move one time only. A second new seed gets the money, not the right.

const { values: o } = parseArgs({ options: { really: { type: 'boolean', default: false }, keeper: { type: 'string' }, coin: { type: 'string', multiple: true } } })
const sol = (n: bigint) => `${(Number(n) / 1e9).toFixed(4)} SOL`
const holds = ({ old }: Task) => `${sol(old.quote)}, ${(Number(old.coin) / 1e6).toLocaleString('en-US')} coins and ${sol(old.unclaimed)} of fees that wait`

async function main() {
  for (const v of [o.keeper ?? [], o.coin ?? []].flat()) if (!isAddress(v)) throw new Error('--keeper and --coin need a Solana address.')
  bothSeeds()
  if (!existsSync(dataPath('ploot.db'))) console.log(`There is no database at ${dataPath('ploot.db')}. The treasuries can move without one.`)
  const f = await finder({ keeper: o.keeper, coins: o.coin })
  console.log(`Looking for all treasuries on the ${env().CHAIN_MODE} chain ...`)
  const all = await tasks(f)
  const open = all.filter((t) => !t.done)
  for (const t of open) console.log(`\n${t.name}\n  from  ${t.old.address}\n  to    ${t.now.address}\n  ${t.moved ? 'The fees go to the new wallet already. Left behind: ' : 'Moves '}${holds(t)}`)
  console.log(`\n${all.length} treasuries, ${open.length} of them still to move.`)
  if (!open.length) return console.log('Everything is in the wallets of the new seed. Run this once more in ten minutes: a player may have paid the old wallet in the last moment. After that TREASURY_SEED_OLD can go from .env.local. Keep it on paper all the same.')

  if (!o.really) return console.log('Nothing was changed. To move them: npm run move-treasuries -- --really')
  if (workerRuns()) throw new Error('The site is still running. It signs with the old seed, so it has to be off first: press Ctrl+C where it runs, wait half a minute and try again.')
  if (!payoutsHeld()) throw new Error('Payouts are not stopped. First type: npm run stop -- all')
  if (!terminal.real) throw new Error('This needs a terminal window, because you have to type a word before anything moves.')
  if ((await terminal.ask(`\nType MOVE to send all of this to the wallets of the new seed: `)).trim() !== 'MOVE') throw new Error('Nothing was moved.')

  const m = await mover()
  let trouble = 0
  for (const t of open) {
    const r = await moveOne(f, m, t)
    if (!r.task.done) trouble++
    console.log(`${r.task.done ? 'moved    ' : 'NOT DONE '} ${t.name}${r.error ? `: ${r.error}` : ''}${r.left ? `: ${r.left}` : ''}${r.signatures.length ? `\n          ${r.signatures.join('\n          ')}` : ''}`)
  }
  console.log(trouble ? `\n${trouble} are not finished. Run the same command again. It does only what is left.` : '\nAll of them have moved. Run this once more in ten minutes, in case a player paid the old wallet in the last moment.')
}

main().then(() => process.exit(0), (e: unknown) => {
  console.error(`\n${e instanceof Error ? e.message : String(e)}`)
  process.exit(1)
})
