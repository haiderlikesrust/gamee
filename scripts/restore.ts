import { existsSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { backupPlaces } from '../src/lib/server/backup-state'
import { listCopies, openCopy, restoreCopy, type Copy } from '../src/lib/server/backups'
import { finder } from '../src/lib/server/chain/find'
import { dataPath } from '../src/lib/server/env'
import { redact } from '../src/lib/server/http'
import { lookOnChain, putBack } from '../src/lib/server/recover'

// Puts a copy of the data back. Stop the site and the worker first.
//
//   npm run restore                     lists the copies there are
//   npm run restore -- newest           the newest one
//   npm run restore -- 2027-01-13_...   one from the list, or the path of any folder with a copy
//
// What is there now is moved into a folder beside it, never deleted. Coins that launched after the copy was made are
// found on the chain and put back too.

const { values, positionals } = parseArgs({ allowPositionals: true, options: { from: { type: 'string', multiple: true }, 'site-is-off': { type: 'boolean' } } })
const known = backupPlaces()
/** The folder that holds the copies, also when somebody names one of the copies in it. */
const folderOf = (p: string) => (/_(hour|day|hand)$/.test(path.basename(path.resolve(p))) ? path.dirname(path.resolve(p)) : path.resolve(p))
const places = [...new Set([...(values.from ?? []).map(folderOf), ...[known?.dir ?? './backups', ...(known?.mirror ? [known.mirror] : [])].map((p) => path.resolve(p))])]
const when = (ms: number) => new Date(ms).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })

function age(ms: number) {
  const hours = (Date.now() - ms) / 3_600_000
  return hours < 1 ? `${Math.max(1, Math.round(hours * 60))} min ago` : hours < 48 ? `${Math.round(hours)} hours ago` : `${Math.round(hours / 24)} days ago`
}

/** Made while the clock of the computer was wrong. It may be old, so it is never taken for the newest. */
const wrongClock = (c: Copy) => c.paper.madeAt > Date.now() + 3_600_000

/** Coins that the copy does not know, because they launched after it was made. */
async function newerCoins() {
  console.log('\nLooking on the chain for coins that launched after this copy was made. This can take a few minutes.')
  try {
    const chain = await finder()
    const back = await putBack((await lookOnChain(chain)).ours, chain)
    for (const g of back) console.log(`Put back ${g.slug} at /g/${g.mint}${g.version ? '' : '  (no game files were found, so it starts again from a base)'}. Its creator has to set its rules again.`)
    if (!back.length) console.log('There are none.')
  } catch (e) {
    console.log(`That did not work: ${redact((e as Error).message.split('\n')[0]!)}\nEverything else is back. For those coins, type this once the reason is gone: npm run recover -- --write`)
  }
}

async function main(): Promise<void> {
  // Without quotes a folder with a space in its name arrives as two words, and "newest" would look somewhere else.
  if (positionals.length > 1) throw new Error(`One copy at a time, and a path with a space in it needs quotes: npm run restore -- newest --from "D:\\my copies". Nothing was changed.`)
  const missing = (values.from ?? []).filter((p) => !existsSync(p))
  if (missing.length) throw new Error(`There is no folder ${path.resolve(missing[0]!)}. Nothing was changed.`)
  const copies = (await Promise.all(places.map((p) => listCopies(p)))).flat().sort((a, b) => Number(wrongClock(a)) - Number(wrongClock(b)) || b.paper.madeAt - a.paper.madeAt)
  const [wanted] = positionals
  if (!wanted) {
    if (!copies.length) return console.log(`There are no copies in ${places.join(' or ')}.\nLook on another disk and run: npm run restore -- <folder of the copy>`)
    console.log(`The newest copies in ${places.join(' and ')}:\n`)
    for (const c of copies.slice(0, 20)) console.log(`  ${c.name.padEnd(26)} ${wrongClock(c) ? 'made while the clock was wrong' : `${when(c.paper.madeAt)}, ${age(c.paper.madeAt)}`}, ${c.paper.db!.games} games`)
    return console.log(`\nPut one back with: npm run restore -- ${copies[0]!.name}\nor the newest with: npm run restore -- newest`)
  }
  const copy: Copy | undefined = wanted === 'newest' ? copies.find((c) => !wrongClock(c)) : copies.find((c) => c.name === wanted) ?? (existsSync(wanted) ? await openCopy(wanted) : undefined)
  if (!copy) throw new Error(wanted === 'newest' ? `There are no copies in ${places.join(' or ')}.` : `There is no copy called ${wanted}. Run "npm run restore" to see them all.`)

  console.log(`Checking and putting back ${copy.dir} ...`)
  const done = await restoreCopy({ copy, others: places, surelyOff: values['site-is-off'] })
  console.log(`\nDone. ${dataPath()} is as it was on ${when(done.madeAt)}, with ${done.games} games.`)
  if (done.aside) console.log(`What was there before is in ${done.aside}. Delete it only when everything is fine.`)
  if (done.older.length) console.log(`These games went back to an older version, because the newer one was in no copy: ${done.older.join(', ')}.`)
  if (done.bare.length) console.log(`No files were found for these games. They start again from their first version: ${done.bare.join(', ')}.`)
  console.log(done.saves === 'kept' ? 'What players have saved in the games is the newest there is, so it stayed.' : done.saves === 'back' ? 'What players have saved in the games came back from a copy.' : 'There is no copy of what players have saved in the games, so everybody begins from the start there.')
  await newerCoins()
  console.log(`\nWhat happens next:
  1. Start the site: npm start
  2. No game treasury pays anything yet. The worker first compares every treasury with the chain and writes down what was
     paid after this copy was made, so that nobody is paid twice. Then payouts go on by themselves.
  3. Watch it on the admin page under "Books and backups".`)
}

main().then(() => process.exit(0), (e: unknown) => {
  const text = e instanceof Error ? e.message : String(e)
  console.error(`\n${text}${text.includes('cannot be read') ? '\nIf you are sure that both are off, run the same command with --site-is-off at the end.' : ''}`)
  process.exit(1)
})
