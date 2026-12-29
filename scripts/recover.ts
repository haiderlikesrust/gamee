import { existsSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { dataPath, env } from '../src/lib/server/env'
import { isAddress } from '../src/lib/server/chain/keys'
import { finder } from '../src/lib/server/chain/find'
import { lookOnChain, putBack } from '../src/lib/server/recover'

// Finds every coin of this site on the chain, with nothing but the settings. It never moves money.
//
//   npm run recover                        lists them, with treasury, balance and fees that nobody has collected yet
//   npm run recover -- --write             also puts the games that are missing into the database in DATA_DIR
//   npm run recover -- --keeper <address>  when the keeper's key file is gone
//   npm run recover -- --coin <address>    a coin that never had a claim, which nothing on the chain leads to. Can be there many times

const { values: o } = parseArgs({ options: { write: { type: 'boolean', default: false }, keeper: { type: 'string' }, coin: { type: 'string', multiple: true } } })
const sol = (n: bigint) => (Number(n) / 1e9).toFixed(4)

async function main() {
  for (const v of [o.keeper ?? [], o.coin ?? []].flat()) if (!isAddress(v)) throw new Error('--keeper and --coin need a Solana address.')
  const chain = await finder({ keeper: o.keeper, coins: o.coin })
  console.log(`Looking on the ${env().CHAIN_MODE} chain. This can take a few minutes with many coins.`)
  const { ours, strangers } = await lookOnChain(chain)
  if (strangers) console.log(`${strangers} coins do not pay a treasury of ours. They are from somebody else, or TREASURY_SEED is not the seed they were made with.`)
  if (!ours.length) return console.log('No coin of this site was found. If there should be some, check TREASURY_SEED, CHAIN_MODE and the keeper in .env.local. A coin that never had a claim is only found by its address: add --coin with it.')

  // A list must not create a database.
  const known = existsSync(dataPath('ploot.db')) ? new Set((await import('../src/lib/server/db')).all<{ mint: string }>('SELECT mint FROM games WHERE mint IS NOT NULL').map((g) => g.mint)) : new Set<string>()
  for (const { coin, treasury: t } of ours) {
    console.log(`
${coin.symbol ?? '?'}  ${coin.name ?? 'no name on the chain'}${known.has(coin.mint) ? '' : '   (missing in the database)'}
  coin      ${coin.mint}
  treasury  ${t.address}
  holds     ${sol(t.quote)} SOL and ${(Number(t.coin) / 1e6).toLocaleString('en-US')} coins, and ${sol(t.unclaimed)} SOL of creator fees are waiting`)
  }
  const missing = ours.filter((g) => !known.has(g.coin.mint)).length
  console.log(`\n${ours.length} coins, ${missing} of them missing in ${dataPath('ploot.db')}.`)
  if (!missing) return
  if (!o.write) return console.log('Nothing was changed. To put them back: npm run recover -- --write')

  const done = await putBack(ours, chain)
  for (const g of done) console.log(`Put back ${g.slug} at /g/${g.mint}${g.version ? '' : '  (no game files were found, so it starts again from a base)'}${g.creator ? '' : '  (the chain no longer says who launched it)'}`)
  console.log(`
${done.length} games are back. Start the site now: npm start
It compares the books with the chain by itself, and payouts wait until that is done. The admin page shows it.
The chain does not know contests, shops, rules, briefs, scores or who bought what. Creators have to set their rules and write their brief again. Prizes that were won and not sent yet are not on it either. Only a copy knows those.`)
}

main().then(() => process.exit(0), (e: unknown) => {
  console.error(`\n${e instanceof Error ? e.message : String(e)}`)
  process.exit(1)
})
